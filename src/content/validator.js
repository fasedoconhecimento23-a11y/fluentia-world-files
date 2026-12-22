/**
 * Validador de conteúdos Fluentia World.
 * Sem dependências. Valida lotes JSON e devolve bloqueios e avisos.
 */

export const CONTENT_FORMAT = 'fluentia-world.content';
export const CONTENT_FORMAT_VERSION = 1;

const MAX_TEXT_LENGTH = 5000;
const MAX_ITEMS = 100000;

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function addError(errors, code, path, message) {
  errors.push({ code, path, message });
}

export function validateContent(raw, { distributedIds = new Set() } = {}) {
  const errors = [];
  const warnings = [];
  const addBlock = (code, path, message) => errors.push({ code, path, message, severity: 'bloqueio' });
  const addWarn = (code, path, message) => warnings.push({ code, path, message, severity: 'aviso' });

  if (!isPlainObject(raw)) {
    addError(errors, 'INVALID_DOCUMENT', '', 'O documento tem de ser um objeto JSON.');
    return { ok: false, errors, warnings, naturalness: 'NATURALNESS_UNVERIFIED', requiresHumanReview: true };
  }
  if (raw.format !== CONTENT_FORMAT) {
    addBlock('INVALID_FORMAT', 'format', `Formato desconhecido. Esperado: "${CONTENT_FORMAT}".`);
  }
  if (raw.formatVersion !== CONTENT_FORMAT_VERSION) {
    addBlock('INVALID_VERSION', 'formatVersion', `Versão não suportada: ${JSON.stringify(raw.formatVersion)}.`);
  }
  if (!Array.isArray(raw.words)) {
    addBlock('MISSING_WORDS', 'words', 'Falta a lista de palavras.');
    return { ok: false, errors, warnings, naturalness: 'NATURALNESS_UNVERIFIED', requiresHumanReview: true };
  }
  if (raw.words.length > MAX_ITEMS) {
    addBlock('TOO_MANY_ITEMS', 'words', `Demasiadas palavras (máx. ${MAX_ITEMS}).`);
  }

  const wordIds = new Set();
  const senseIds = new Set();
  const exampleIds = new Set();
  const cardIds = new Set();
  const wordMap = new Map();
  const senseMap = new Map();

  // Validate words
  for (let wi = 0; wi < raw.words.length; wi++) {
    const word = raw.words[wi];
    const wPrefix = `words[${wi}]`;
    if (!isPlainObject(word)) {
      addBlock('INVALID_WORD', wPrefix, 'A palavra tem de ser um objeto.');
      continue;
    }
    if (!isNonEmptyString(word.id)) {
      addBlock('INVALID_WORD_ID', `${wPrefix}.id`, 'O id da palavra tem de ser texto não vazio.');
    } else if (wordIds.has(word.id)) {
      addBlock('DUPLICATE_WORD_ID', `${wPrefix}.id`, `Id de palavra duplicado: "${word.id}".`);
    } else {
      wordIds.add(word.id);
    }
    if (!isNonEmptyString(word.word)) {
      addBlock('INVALID_WORD_TEXT', `${wPrefix}.word`, 'O texto da palavra tem de ser não vazio.');
    }
    if (!isPlainObject(word.senses) || Object.keys(word.senses).length === 0) {
      addBlock('MISSING_SENSES', `${wPrefix}.senses`, 'A palavra tem de ter pelo menos uma aceção.');
      continue;
    }
    wordMap.set(word.id, word);
    for (const [senseKey, sense] of Object.entries(word.senses)) {
      const sPrefix = `${wPrefix}.senses.${senseKey}`;
      if (!isPlainObject(sense)) {
        addBlock('INVALID_SENSE', sPrefix, 'A aceção tem de ser um objeto.');
        continue;
      }
      const senseId = sense.id ?? `${word.id}-${senseKey}`;
      if (senseIds.has(senseId)) {
        addBlock('DUPLICATE_SENSE_ID', `${sPrefix}.id`, `Id de aceção duplicado: "${senseId}".`);
      } else {
        senseIds.add(senseId);
      }
      if (!isNonEmptyString(sense.en)) addBlock('MISSING_SENSE_EN', `${sPrefix}.en`, 'Falta a definição em inglês.');
      if (!isNonEmptyString(sense.pt)) addBlock('MISSING_SENSE_PT', `${sPrefix}.pt`, 'Falta a definição em português.');
      senseMap.set(senseId, { wordId: word.id, senseKey, sense });
    }
  }

  // Validate examples
  if (Array.isArray(raw.examples)) {
    for (let ei = 0; ei < raw.examples.length; ei++) {
      const ex = raw.examples[ei];
      const ePrefix = `examples[${ei}]`;
      if (!isPlainObject(ex)) {
        addBlock('INVALID_EXAMPLE', ePrefix, 'O exemplo tem de ser um objeto.');
        continue;
      }
      if (!isNonEmptyString(ex.id)) {
        addBlock('INVALID_EXAMPLE_ID', `${ePrefix}.id`, 'O id do exemplo tem de ser texto não vazio.');
      } else if (exampleIds.has(ex.id)) {
        addBlock('DUPLICATE_EXAMPLE_ID', `${ePrefix}.id`, `Id de exemplo duplicado: "${ex.id}".`);
      } else {
        exampleIds.add(ex.id);
      }
      if (!isNonEmptyString(ex.senseId)) {
        addBlock('MISSING_EXAMPLE_SENSE', `${ePrefix}.senseId`, 'O exemplo tem de referir uma aceção (senseId).');
      } else if (!senseIds.has(ex.senseId)) {
        addBlock('UNKNOWN_EXAMPLE_SENSE', `${ePrefix}.senseId`, `A aceção "${ex.senseId}" não existe.`);
      }
      if (!isNonEmptyString(ex.en)) addBlock('MISSING_EXAMPLE_EN', `${ePrefix}.en`, 'Falta o texto em inglês do exemplo.');
      if (!isNonEmptyString(ex.pt)) addBlock('MISSING_EXAMPLE_PT', `${ePrefix}.pt`, 'Falta o texto em português do exemplo.');
    }
  }

  // Validate cards
  if (!Array.isArray(raw.cards)) {
    addBlock('MISSING_CARDS', 'cards', 'Falta a lista de cartões.');
    return { ok: errors.length === 0, errors, warnings, naturalness: 'NATURALNESS_UNVERIFIED', requiresHumanReview: true };
  }

  const exampleToSense = new Map();
  if (Array.isArray(raw.examples)) {
    for (const ex of raw.examples) {
      if (isPlainObject(ex) && isNonEmptyString(ex.id) && isNonEmptyString(ex.senseId)) {
        exampleToSense.set(ex.id, ex.senseId);
      }
    }
  }

  for (let ci = 0; ci < raw.cards.length; ci++) {
    const card = raw.cards[ci];
    const cPrefix = `cards[${ci}]`;
    if (!isPlainObject(card)) {
      addBlock('INVALID_CARD', cPrefix, 'O cartão tem de ser um objeto.');
      continue;
    }
    if (!isNonEmptyString(card.id)) {
      addBlock('INVALID_CARD_ID', `${cPrefix}.id`, 'O id do cartão tem de ser texto não vazio.');
    } else if (cardIds.has(card.id)) {
      addBlock('DUPLICATE_CARD_ID', `${cPrefix}.id`, `Id de cartão duplicado: "${card.id}".`);
    } else {
      cardIds.add(card.id);
    }
    if (!isNonEmptyString(card.senseId)) {
      addBlock('MISSING_CARD_SENSE', `${cPrefix}.senseId`, 'O cartão tem de referir uma aceção (senseId).');
    } else if (!senseIds.has(card.senseId)) {
      addBlock('UNKNOWN_CARD_SENSE', `${cPrefix}.senseId`, `A aceção "${card.senseId}" não existe.`);
    }
    const dir = card.direction;
    if (dir !== 'en-pt' && dir !== 'pt-en') {
      addBlock('INVALID_DIRECTION', `${cPrefix}.direction`, 'A direção tem de ser "en-pt" ou "pt-en".');
    }
    if (!isNonEmptyString(card.term)) addBlock('MISSING_TERM', `${cPrefix}.term`, 'Falta o termo.');
    if (!Array.isArray(card.options) || card.options.length < 2) {
      addBlock('INVALID_OPTIONS', `${cPrefix}.options`, 'As opções têm de ser uma lista com pelo menos 2 elementos.');
    } else {
      const optionSet = new Set(card.options.map((o) => String(o).trim().toLowerCase()));
      if (optionSet.size !== card.options.length) {
        addBlock('DUPLICATE_OPTION', `${cPrefix}.options`, 'As opções não podem ter duplicados (ignorando maiúsculas).');
      }
      if (!Array.isArray(card.acceptedAnswers) || card.acceptedAnswers.length === 0) {
        addBlock('MISSING_ACCEPTED', `${cPrefix}.acceptedAnswers`, 'Falta a lista de respostas aceites.');
      } else {
        for (const ans of card.acceptedAnswers) {
          if (!card.options.includes(ans)) {
            addBlock('ACCEPTED_NOT_IN_OPTIONS', `${cPrefix}.acceptedAnswers`, `A resposta aceite "${ans}" não está nas opções.`);
          }
        }
        // Check accepted answer present in two options
        const acceptedNormalized = new Set(card.acceptedAnswers.map((a) => String(a).trim().toLowerCase()));
        const optionNormalized = card.options.map((o) => String(o).trim().toLowerCase());
        for (const ans of acceptedNormalized) {
          const count = optionNormalized.filter((o) => o === ans).length;
          if (count > 1) {
            addBlock('ACCEPTED_IN_TWO_OPTIONS', `${cPrefix}.acceptedAnswers`, `A resposta aceite "${ans}" aparece em mais do que uma opção.`);
          }
        }
      }
    }
    if (!Array.isArray(card.exampleIds) || card.exampleIds.length === 0) {
      addBlock('MISSING_EXAMPLES', `${cPrefix}.exampleIds`, 'O cartão tem de ter pelo menos um exemplo associado (exampleIds).');
    } else {
      for (const eid of card.exampleIds) {
        if (!exampleIds.has(eid)) {
          addBlock('UNKNOWN_EXAMPLE', `${cPrefix}.exampleIds`, `O exemplo "${eid}" não existe.`);
        } else if (exampleToSense.get(eid) !== card.senseId) {
          addBlock('EXAMPLE_SENSE_MISMATCH', `${cPrefix}.exampleIds`, `O exemplo "${eid}" pertence a outra aceção.`);
        }
      }
    }
    if (!isNonEmptyString(card.canonicalAnswer)) {
      addBlock('MISSING_CANONICAL', `${cPrefix}.canonicalAnswer`, 'Falta a resposta canónica.');
    } else if (Array.isArray(card.acceptedAnswers) && !card.acceptedAnswers.includes(card.canonicalAnswer)) {
      addBlock('CANONICAL_NOT_ACCEPTED', `${cPrefix}.canonicalAnswer`, 'A resposta canónica tem de estar nas respostas aceites.');
    }
    if (!isNonEmptyString(card.explanation)) {
      addBlock('MISSING_EXPLANATION', `${cPrefix}.explanation`, 'Falta a explicação.');
    }
    // Distributed IDs check
    if (distributedIds instanceof Set && distributedIds.has(card.id)) {
      // ID exists in distributed set — that's expected, not an error
    } else if (distributedIds instanceof Set && distributedIds.size > 0) {
      // If distributedIds provided and card.id not in it, check if it was renamed
    }
    // Naturalness warning for every card
    addWarn('NATURALNESS_UNVERIFIED', cPrefix, 'A naturalidade da tradução não foi verificada automaticamente.');
  }

  // Distributed IDs: detect removed or renamed
  if (distributedIds instanceof Set && distributedIds.size > 0) {
    for (const did of distributedIds) {
      if (!cardIds.has(did)) {
        addBlock('ID_REMOVED', 'cards', `O id distribuído "${did}" foi removido.`);
      }
    }
  }

  // Check for renamed IDs (same sense, different card id)
  // (handled in compare module)

  const ok = errors.length === 0;
  return { ok, errors, warnings, naturalness: 'NATURALNESS_UNVERIFIED', requiresHumanReview: true };
}
