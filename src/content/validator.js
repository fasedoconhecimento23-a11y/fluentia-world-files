/**
 * Validador de conteúdos FLUENTIA WORLD — sem dependências.
 *
 * Separa:
 *  - bloqueios objetivos (estrutura, IDs, referências, coerência de opções);
 *  - avisos para revisão humana (naturalidade, variantes, formas marcadas).
 *
 * Passar nas verificações automáticas NÃO valida a naturalidade das traduções.
 */

export const CONTENT_FORMAT = 'fluentia-world.content';
export const CONTENT_FORMAT_VERSION = 1;
export const CONTENT_LOCALE = 'pt-PT';
export const CARD_DIRECTIONS = Object.freeze(['en-pt', 'pt-en']);
export const DIRECTION_LABELS = Object.freeze({
  'en-pt': 'EN → PT',
  'pt-en': 'PT → EN',
  lote: 'Lote inteiro',
});
export const BATCH_CARD = '(lote)';
export const SEVERITIES = Object.freeze(['bloqueio', 'aviso']);

export const NATURALNESS_DISCLAIMER =
  'As verificações automáticas confirmam estrutura, IDs e referências. ' +
  'Não avaliam a naturalidade nem a adequação PT-PT das traduções. ' +
  'Um lote sem bloqueios não é uma aprovação linguística: os avisos exigem revisão humana.';

/** Formas que costumam ser associadas ao português do Brasil. Heurística, não regra linguística. */
export const PT_BR_MARKERS = Object.freeze([
  'banheiro',
  'onibus',
  'geladeira',
  'celular',
  'cafe da manha',
  'bilhete de onibus',
]);

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const SEVERITY_ORDER = { bloqueio: 0, aviso: 1 };
const DIRECTION_ORDER = { 'en-pt': 0, 'pt-en': 1, lote: 2 };

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isValidId(value) {
  return typeof value === 'string' && ID_RE.test(value);
}

/** Normaliza texto para comparar respostas/opções (maiúsculas, acentos e pontuação ignorados). */
export function normalizeContentText(text) {
  return String(text)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function cleanDirection(direction) {
  return CARD_DIRECTIONS.includes(direction) ? direction : 'lote';
}

function makeFinding({ severity, code, cardId, field, direction = 'lote', reason, before, after }) {
  const finding = {
    severity,
    code,
    cardId: cardId || BATCH_CARD,
    field: field || '(geral)',
    direction: cleanDirection(direction),
    reason,
  };
  if (before !== undefined) finding.before = before;
  if (after !== undefined) finding.after = after;
  return finding;
}

export function sortFindings(findings) {
  return findings
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => {
      const sev = (SEVERITY_ORDER[a.finding.severity] ?? 9) - (SEVERITY_ORDER[b.finding.severity] ?? 9);
      if (sev !== 0) return sev;
      const dir = (DIRECTION_ORDER[a.finding.direction] ?? 9) - (DIRECTION_ORDER[b.finding.direction] ?? 9);
      if (dir !== 0) return dir;
      const byCard = a.finding.cardId.localeCompare(b.finding.cardId);
      if (byCard !== 0) return byCard;
      const byField = a.finding.field.localeCompare(b.finding.field);
      if (byField !== 0) return byField;
      const byCode = a.finding.code.localeCompare(b.finding.code);
      if (byCode !== 0) return byCode;
      return a.index - b.index;
    })
    .map(({ finding }) => finding);
}

/** Extrai referências de IDs de um lote anterior (para detetar alterações a IDs já distribuídos). */
export function distributedRefsFromBatch(batchOrList) {
  const questions = Array.isArray(batchOrList)
    ? batchOrList
    : isPlainObject(batchOrList) && Array.isArray(batchOrList.questions)
      ? batchOrList.questions
      : [];
  const refs = [];
  for (const question of questions) {
    if (!isPlainObject(question) || !isValidId(question.id)) continue;
    refs.push({ id: question.id, senseId: question.senseId, direction: question.direction });
  }
  return refs;
}

function normalizeDistributed(distributed) {
  if (distributed === null || distributed === undefined) return [];
  const list = Array.isArray(distributed)
    ? distributed
    : isPlainObject(distributed) && Array.isArray(distributed.questions)
      ? distributedRefsFromBatch(distributed)
      : [];
  const seen = new Set();
  const refs = [];
  for (const item of list) {
    if (!isPlainObject(item) || !isNonEmptyString(item.id)) continue;
    const ref = { id: item.id, senseId: item.senseId, direction: item.direction };
    const key = JSON.stringify(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }
  return refs;
}

function resultOf(findings, stats, extra = {}) {
  const sorted = sortFindings(findings);
  const blockers = sorted.filter((f) => f.severity === 'bloqueio');
  const warnings = sorted.filter((f) => f.severity === 'aviso');
  return {
    ok: blockers.length === 0,
    requiresHumanReview: true,
    disclaimer: NATURALNESS_DISCLAIMER,
    findings: sorted,
    blockers,
    warnings,
    counts: { total: sorted.length, blockers: blockers.length, warnings: warnings.length },
    stats,
    ...extra,
  };
}

/**
 * Valida um lote inteiro. Nunca lança por causa de dados malformados: devolve bloqueios.
 *
 * @param {unknown} batch
 * @param {{ distributed?: unknown }} [options] lote anterior, lista de referências ou null
 */
export function validateBatch(batch, options = {}) {
  const findings = [];
  const add = (finding) => findings.push(makeFinding(finding));
  const addBatch = (code, field, reason) =>
    add({ severity: 'bloqueio', code, cardId: BATCH_CARD, field, direction: 'lote', reason });

  const stats = {
    words: 0,
    senses: 0,
    examples: 0,
    questions: 0,
    byDirection: { 'en-pt': 0, 'pt-en': 0 },
    acceptedAnswers: 0,
  };

  const distributed = normalizeDistributed(options.distributed);

  if (!isPlainObject(batch)) {
    addBatch('INVALID_BATCH', '(raiz)', 'O lote tem de ser um objeto JSON.');
    return resultOf(findings, stats);
  }

  if (batch.format !== CONTENT_FORMAT) {
    addBatch(
      'INVALID_FORMAT',
      'format',
      `O campo "format" tem de ser "${CONTENT_FORMAT}".`,
    );
  }
  if (batch.formatVersion !== CONTENT_FORMAT_VERSION) {
    addBatch(
      'UNSUPPORTED_FORMAT_VERSION',
      'formatVersion',
      `A versão de formato "${String(batch.formatVersion)}" não é suportada; esta ferramenta lê a versão ${CONTENT_FORMAT_VERSION}.`,
    );
  }
  if (!isNonEmptyString(batch.batchId)) {
    addBatch('INVALID_FIELD', 'batchId', 'O lote precisa de um "batchId" em texto.');
  }
  if (!isNonEmptyString(batch.title)) {
    addBatch('INVALID_FIELD', 'title', 'O lote precisa de um "title" em texto.');
  }
  if (batch.locale !== CONTENT_LOCALE) {
    addBatch(
      'UNSUPPORTED_LOCALE',
      'locale',
      `O lote tem de declarar "locale": "${CONTENT_LOCALE}" (traduções PT-PT).`,
    );
  }

  const words = Array.isArray(batch.words) ? batch.words : [];
  const examples = Array.isArray(batch.examples) ? batch.examples : [];
  const questions = Array.isArray(batch.questions) ? batch.questions : [];
  if (!Array.isArray(batch.words)) addBatch('INVALID_FIELD', 'words', '"words" tem de ser uma lista.');
  else if (words.length === 0) addBatch('EMPTY_COLLECTION', 'words', 'O lote não tem palavras.');
  if (!Array.isArray(batch.examples)) addBatch('INVALID_FIELD', 'examples', '"examples" tem de ser uma lista.');
  else if (examples.length === 0) addBatch('EMPTY_COLLECTION', 'examples', 'O lote não tem exemplos.');
  if (!Array.isArray(batch.questions)) addBatch('INVALID_FIELD', 'questions', '"questions" tem de ser uma lista.');
  else if (questions.length === 0) addBatch('EMPTY_COLLECTION', 'questions', 'O lote não tem perguntas.');

  stats.words = words.length;
  stats.senses = 0;
  stats.examples = examples.length;
  stats.questions = questions.length;

  /* ------------------------------------------------------------ palavras e aceções */
  const wordIds = new Map();
  const senseById = new Map();
  const duplicateSenseIds = new Set();

  words.forEach((word, wi) => {
    const wf = `words[${wi}]`;
    if (!isPlainObject(word)) {
      addBatch('INVALID_WORD', wf, 'A palavra tem de ser um objeto.');
      return;
    }
    if (!isValidId(word.id)) {
      addBatch('INVALID_ID', `${wf}.id`, `O ID de palavra "${String(word.id)}" não é válido (use letras, números, "_" ou "-").`);
    } else if (wordIds.has(word.id)) {
      addBatch('DUPLICATE_ID', `${wf}.id`, `ID de palavra duplicado: "${word.id}" já foi usado em words[${wordIds.get(word.id)}].`);
    } else {
      wordIds.set(word.id, wi);
    }
    if (!isNonEmptyString(word.en)) {
      addBatch('INVALID_FIELD', `${wf}.en`, 'A palavra precisa do termo inglês em "en".');
    }
    if (!Array.isArray(word.senses) || word.senses.length === 0) {
      addBatch('INVALID_FIELD', `${wf}.senses`, 'A palavra precisa de pelo menos uma aceção em "senses".');
      return;
    }
    word.senses.forEach((sense, si) => {
      const sf = `${wf}.senses[${si}]`;
      stats.senses += 1;
      if (!isPlainObject(sense)) {
        addBatch('INVALID_SENSE', sf, 'A aceção tem de ser um objeto.');
        return;
      }
      if (!isValidId(sense.id)) {
        addBatch('INVALID_ID', `${sf}.id`, `O ID de aceção "${String(sense.id)}" não é válido (use letras, números, "_" ou "-").`);
      } else if (senseById.has(sense.id) || duplicateSenseIds.has(sense.id)) {
        duplicateSenseIds.add(sense.id);
        const first = senseById.get(sense.id);
        addBatch(
          'DUPLICATE_ID',
          `${sf}.id`,
          `ID de aceção duplicado: "${sense.id}"${first ? ` já foi usado em ${first.source}` : ''}.`,
        );
      }
      if (!isNonEmptyString(sense.pt)) {
        addBatch('INVALID_FIELD', `${sf}.pt`, 'A aceção precisa da tradução PT-PT em "pt".');
      }
      if (!isPlainObject(sense.definition)) {
        addBatch('INVALID_FIELD', `${sf}.definition`, 'A aceção precisa de "definition" com os textos "en" e "pt".');
      } else {
        if (!isNonEmptyString(sense.definition.en)) {
          addBatch('INVALID_FIELD', `${sf}.definition.en`, 'A definição inglesa está em falta.');
        }
        if (!isNonEmptyString(sense.definition.pt)) {
          addBatch('INVALID_FIELD', `${sf}.definition.pt`, 'A definição portuguesa está em falta.');
        }
      }
      if (isValidId(sense.id) && !senseById.has(sense.id)) {
        senseById.set(sense.id, {
          id: sense.id,
          pt: typeof sense.pt === 'string' ? sense.pt : '',
          wordId: isValidId(word.id) ? word.id : null,
          wordEn: typeof word.en === 'string' ? word.en : '',
          source: sf,
        });
      }
    });
  });

  /* ------------------------------------------------------------ exemplos */
  const exampleById = new Map();
  const exampleDuplicateIds = new Set();

  examples.forEach((example, ei) => {
    const ef = `examples[${ei}]`;
    const label = isPlainObject(example) && isNonEmptyString(example.id) ? example.id : ef;
    if (!isPlainObject(example)) {
      addBatch('INVALID_EXAMPLE', ef, 'O exemplo tem de ser um objeto.');
      return;
    }
    if (!isValidId(example.id)) {
      addBatch('INVALID_ID', `${ef}.id`, `O ID de exemplo "${String(example.id)}" não é válido.`);
    } else if (exampleById.has(example.id)) {
      exampleDuplicateIds.add(example.id);
      addBatch(
        'DUPLICATE_ID',
        `${ef}.id`,
        `ID de exemplo duplicado: "${example.id}" já foi usado em ${exampleById.get(example.id).source}.`,
      );
    }
    if (!isNonEmptyString(example.senseId)) {
      addBatch('INVALID_FIELD', `${ef}.senseId`, `O exemplo "${label}" não indica a aceção em "senseId".`);
    } else if (!senseById.has(example.senseId)) {
      addBatch(
        'EXAMPLE_UNKNOWN_SENSE',
        `${ef}.senseId`,
        `O exemplo "${label}" refere a aceção "${example.senseId}", que não existe no lote.`,
      );
    }
    if (!isNonEmptyString(example.en)) {
      addBatch('INVALID_FIELD', `${ef}.en`, `O exemplo "${label}" não tem frase inglesa em "en".`);
    }
    if (!isNonEmptyString(example.pt)) {
      addBatch('INVALID_FIELD', `${ef}.pt`, `O exemplo "${label}" não tem frase portuguesa em "pt".`);
    }
    if (isValidId(example.id) && !exampleById.has(example.id)) {
      exampleById.set(example.id, {
        id: example.id,
        senseId: typeof example.senseId === 'string' ? example.senseId : null,
        en: typeof example.en === 'string' ? example.en : '',
        pt: typeof example.pt === 'string' ? example.pt : '',
        source: ef,
      });
    }
  });

  /* ------------------------------------------------------------ perguntas (cartões) */
  const questionIdFirst = new Map();
  const firstBySenseDirection = new Map();

  questions.forEach((q, qi) => {
    const fallbackCard = isPlainObject(q) && isNonEmptyString(q.id) ? q.id.trim() : BATCH_CARD;
    const direction = isPlainObject(q) ? cleanDirection(q.direction) : 'lote';
    const addQ = (severity, code, field, reason, extra = {}) =>
      add({ severity, code, cardId: fallbackCard, field, direction, reason, ...extra });

    if (!isPlainObject(q)) {
      add({ severity: 'bloqueio', code: 'INVALID_QUESTION', cardId: BATCH_CARD, field: `questions[${qi}]`, direction: 'lote', reason: 'A pergunta tem de ser um objeto.' });
      return;
    }

    // ID do cartão
    let cardIdValid = false;
    if (!isValidId(q.id)) {
      addQ('bloqueio', 'INVALID_ID', 'id', `O ID de cartão "${String(q.id)}" não é válido (use letras, números, "_" ou "-").`);
    } else if (questionIdFirst.has(q.id)) {
      addQ(
        'bloqueio',
        'DUPLICATE_ID',
        'id',
        `ID de cartão duplicado: "${q.id}" já foi usado em questions[${questionIdFirst.get(q.id)}].`,
      );
    } else {
      questionIdFirst.set(q.id, qi);
      cardIdValid = true;
    }
    // Direção
    if (!CARD_DIRECTIONS.includes(q.direction)) {
      addQ('bloqueio', 'INVALID_DIRECTION', 'direction', `A direção "${String(q.direction)}" não é válida; use "en-pt" ou "pt-en".`);
    } else {
      stats.byDirection[q.direction] += 1;
    }
    if (!isNonEmptyString(q.prompt)) {
      addQ('bloqueio', 'INVALID_FIELD', 'prompt', 'O cartão não tem enunciado em "prompt".');
    }
    if (!isNonEmptyString(q.explanation)) {
      addQ('bloqueio', 'INVALID_FIELD', 'explanation', 'O cartão não tem explicação em "explanation".');
    }

    // Aceção
    const sense = isNonEmptyString(q.senseId) ? senseById.get(q.senseId) : null;
    if (!isNonEmptyString(q.senseId)) {
      addQ('bloqueio', 'QUESTION_WITHOUT_SENSE', 'senseId', 'A pergunta não indica a aceção em "senseId".');
    } else if (!sense) {
      addQ('bloqueio', 'QUESTION_WITHOUT_SENSE', 'senseId', `A pergunta refere a aceção "${q.senseId}", que não existe no lote.`);
    }

    if (cardIdValid && sense && CARD_DIRECTIONS.includes(q.direction)) {
      const pairKey = `${sense.id}\u0000${q.direction}`;
      if (firstBySenseDirection.has(pairKey)) {
        addQ(
          'bloqueio',
          'DUPLICATE_SENSE_DIRECTION',
          'senseId',
          `Já existe o cartão "${firstBySenseDirection.get(pairKey)}" para a aceção "${sense.id}" na direção ${q.direction}.`,
        );
      } else {
        firstBySenseDirection.set(pairKey, q.id);
      }
    }

    // Opções e respostas aceites
    const optionsOk =
      Array.isArray(q.options) &&
      q.options.length >= 2 &&
      q.options.every((option) => isNonEmptyString(option));
    if (!optionsOk) {
      addQ('bloqueio', 'INVALID_OPTIONS', 'options', 'As opções têm de ser uma lista de pelo menos duas respostas em texto.');
    }

    let acceptedOk = false;
    if (!Array.isArray(q.acceptedAnswers) || q.acceptedAnswers.length === 0) {
      addQ('bloqueio', 'MISSING_ACCEPTED_ANSWERS', 'acceptedAnswers', 'O cartão não tem respostas aceites em "acceptedAnswers".');
    } else if (!q.acceptedAnswers.every((answer) => isNonEmptyString(answer))) {
      addQ('bloqueio', 'INVALID_FIELD', 'acceptedAnswers', 'Todas as respostas aceites têm de ser texto não vazio.');
    } else {
      acceptedOk = true;
    }

    let acceptedNorm = [];
    let optionNorm = [];
    if (acceptedOk) {
      stats.acceptedAnswers += q.acceptedAnswers.length;
      acceptedNorm = q.acceptedAnswers.map((answer) => ({ raw: answer, norm: normalizeContentText(answer) }));
      const uniqueAccepted = new Set(acceptedNorm.map((a) => a.norm));
      if (uniqueAccepted.size > 1) {
        const list = q.acceptedAnswers.map((a) => `«${a}»`).join(', ');
        addQ(
          'aviso',
          'ACCEPTED_ANSWER_VARIANT_REVIEW',
          'acceptedAnswers',
          `Respostas aceites alternativas: ${list}. A ferramenta não avalia se são variantes naturais em PT-PT, se o registo é adequado ou se alguma deve ser rejeitada; revisão humana necessária.`,
        );
      }
    }

    if (optionsOk && acceptedOk) {
      optionNorm = q.options.map((option, oi) => ({ raw: option, norm: normalizeContentText(option), index: oi }));
      const groups = new Map();
      for (const item of optionNorm) {
        if (!groups.has(item.norm)) groups.set(item.norm, []);
        groups.get(item.norm).push(item);
      }
      const acceptedSet = new Set(acceptedNorm.map((a) => a.norm));

      for (const [norm, group] of groups) {
        if (group.length < 2) continue;
        const labels = group.map((g) => `«${g.raw}» (options[${g.index}])`).join(', ');
        if (acceptedSet.has(norm)) {
          const acceptedRaw = acceptedNorm.find((a) => a.norm === norm).raw;
          addQ(
            'bloqueio',
            'ANSWER_IN_MULTIPLE_OPTIONS',
            'options',
            `A resposta aceite «${acceptedRaw}» está presente em duas ou mais opções: ${labels}. O jogador não distingue a opção correta.`,
          );
        } else {
          addQ(
            'bloqueio',
            'DUPLICATE_OPTION',
            'options',
            `As opções ${labels} são iguais depois de ignorar maiúsculas, acentos e pontuação.`,
          );
        }
      }

      for (const answer of acceptedNorm) {
        const occurrences = optionNorm.filter((o) => o.norm === answer.norm);
        if (occurrences.length === 0) {
          addQ(
            'bloqueio',
            'ACCEPTED_ANSWER_NOT_IN_OPTIONS',
            'options',
            `A resposta aceite «${answer.raw}» não aparece em nenhuma opção; o jogador não a pode escolher.`,
          );
        }
      }
    }

    // Tradução canónica da aceção / termo inglês
    if (sense && acceptedOk && CARD_DIRECTIONS.includes(q.direction)) {
      const acceptedSet = new Set(acceptedNorm.map((a) => a.norm));
      if (q.direction === 'en-pt') {
        if (isNonEmptyString(sense.pt) && !acceptedSet.has(normalizeContentText(sense.pt))) {
          addQ(
            'bloqueio',
            'SENSE_TRANSLATION_NOT_ACCEPTED',
            'acceptedAnswers',
            `A tradução PT-PT da aceção («${sense.pt}») não está nas respostas aceites; o cartão rejeita a sua própria tradução.`,
          );
        }
      } else if (isNonEmptyString(sense.wordEn) && !acceptedSet.has(normalizeContentText(sense.wordEn))) {
        addQ(
          'bloqueio',
          'WORD_NOT_ACCEPTED',
          'acceptedAnswers',
          `O termo inglês da palavra («${sense.wordEn}») não está nas respostas aceites; o cartão rejeita a sua própria palavra.`,
        );
      }
    }

    // Heurística PT-PT: formas marcadas em opções
    if (optionsOk) {
      q.options.forEach((option, oi) => {
        const norm = normalizeContentText(option);
        if (PT_BR_MARKERS.includes(norm)) {
          addQ(
            'aviso',
            'PT_VARIANT_REVIEW',
            `options[${oi}]`,
            `A opção «${option}» é uma forma marcada do português do Brasil. Confirmar se é um distrator intencional neste lote PT-PT.`,
          );
        }
      });
    }

    // Exemplos por referência
    let exampleIdsOk = false;
    if (!Array.isArray(q.exampleIds) || q.exampleIds.length === 0) {
      addQ('bloqueio', 'MISSING_EXAMPLE', 'exampleIds', 'O cartão não tem exemplo associado em "exampleIds".');
    } else {
      exampleIdsOk = true;
      q.exampleIds.forEach((ref, ri) => {
        const field = `exampleIds[${ri}]`;
        if (!isNonEmptyString(ref)) {
          addQ('bloqueio', 'INVALID_FIELD', field, 'A referência de exemplo tem de ser texto não vazio.');
          return;
        }
        const example = exampleById.get(ref);
        if (!example) {
          addQ('bloqueio', 'EXAMPLE_NOT_FOUND', field, `O exemplo referenciado "${ref}" não existe em "examples".`);
          return;
        }
        if (sense && example.senseId !== sense.id) {
          const primary = ri === 0;
          addQ(
            'bloqueio',
            primary ? 'PRIMARY_EXAMPLE_WRONG_SENSE' : 'EXAMPLE_WRONG_SENSE',
            field,
            `${primary ? 'O primeiro exemplo mostrado' : 'O exemplo'} "${ref}" pertence à aceção "${example.senseId}", mas o cartão é da aceção "${sense.id}".`,
          );
        }
      });
    }
    void exampleIdsOk;

    // Aviso sistemático de revisão humana: a ferramenta não certifica naturalidade.
    addQ(
      'aviso',
      'NATURALNESS_UNVERIFIED',
      'acceptedAnswers',
      'A naturalidade e a adequação PT-PT das traduções, opções, exemplos e explicação não são verificadas automaticamente. Este cartão precisa de revisão humana.',
    );
  });

  /* ------------------------------------------------------------ IDs já distribuídos */
  for (const ref of distributed) {
    const firstIndex = questionIdFirst.get(ref.id);
    const candidate = firstIndex === undefined ? null : questions[firstIndex];
    const current = isPlainObject(candidate) ? candidate : null;
    const dir = cleanDirection(ref.direction);
    if (!current) {
      add({
        severity: 'bloqueio',
        code: 'DISTRIBUTED_ID_MISSING',
        cardId: ref.id,
        field: 'id',
        direction: dir,
        reason: `O ID já distribuído "${ref.id}" (aceção "${String(ref.senseId)}", direção ${dir}) desapareceu do lote. O progresso dos alunos associado a este cartão pode perder-se.`,
      });
      continue;
    }
    if (current.senseId !== ref.senseId) {
      add({
        severity: 'bloqueio',
        code: 'DISTRIBUTED_ID_CHANGED',
        cardId: ref.id,
        field: 'senseId',
        direction: cleanDirection(current.direction) === 'lote' ? dir : cleanDirection(current.direction),
        reason: `O ID já distribuído "${ref.id}" passou a apontar para a aceção "${String(current.senseId)}" em vez de "${String(ref.senseId)}". O progresso pode ser atribuído ao cartão errado.`,
      });
    }
    if (current.direction !== ref.direction) {
      add({
        severity: 'bloqueio',
        code: 'DISTRIBUTED_ID_CHANGED',
        cardId: ref.id,
        field: 'direction',
        direction: cleanDirection(current.direction),
        reason: `O ID já distribuído "${ref.id}" passou da direção "${String(ref.direction)}" para "${String(current.direction)}". O progresso pode ser atribuído à direção errada.`,
      });
    }
  }

  return resultOf(findings, stats, {
    duplicateExampleIds: [...exampleDuplicateIds],
  });
}
