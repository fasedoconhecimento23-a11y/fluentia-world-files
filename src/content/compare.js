/**
 * Comparação entre dois lotes de conteúdos FLUENTIA WORLD.
 * Função pura: não corrige nem altera os objetos recebidos.
 */
import {
  BATCH_CARD,
  CARD_DIRECTIONS,
  normalizeContentText,
  sortFindings,
  isPlainObject,
  isValidId,
} from './validator.js';

const QUESTION_FIELDS = Object.freeze([
  'senseId',
  'direction',
  'prompt',
  'options',
  'acceptedAnswers',
  'exampleIds',
  'explanation',
]);

function clone(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function sameValue(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function safeDirection(...candidates) {
  for (const candidate of candidates) {
    if (CARD_DIRECTIONS.includes(candidate)) return candidate;
  }
  return 'lote';
}

function questionsOf(batch, label) {
  if (!isPlainObject(batch) || !Array.isArray(batch.questions)) {
    throw new TypeError(`compareBatches: o lote ${label} tem de ser um objeto com uma lista "questions".`);
  }
  return batch.questions.filter(isPlainObject);
}

function indexById(questions) {
  const map = new Map();
  for (const question of questions) {
    if (isValidId(question.id) && !map.has(question.id)) map.set(question.id, question);
  }
  return map;
}

function indexExamples(batch) {
  const map = new Map();
  if (isPlainObject(batch) && Array.isArray(batch.examples)) {
    for (const example of batch.examples) {
      if (isPlainObject(example) && isValidId(example.id) && !map.has(example.id)) map.set(example.id, example);
    }
  }
  return map;
}

function makeFinding({ severity, code, cardId, field, direction = 'lote', reason, before, after }) {
  const finding = {
    severity,
    code,
    cardId: cardId || BATCH_CARD,
    field: field || '(geral)',
    direction: safeDirection(direction),
    reason,
  };
  if (before !== undefined) finding.before = clone(before);
  if (after !== undefined) finding.after = clone(after);
  return finding;
}

function quoteList(values) {
  return values.map((value) => `«${value}»`).join(', ');
}

/**
 * @param {object} baseBatch lote anterior
 * @param {object} nextBatch lote novo
 */
export function compareBatches(baseBatch, nextBatch) {
  const baseQuestions = questionsOf(baseBatch, 'anterior');
  const nextQuestions = questionsOf(nextBatch, 'novo');
  const baseById = indexById(baseQuestions);
  const nextById = indexById(nextQuestions);
  const baseExamples = indexExamples(baseBatch);
  const nextExamples = indexExamples(nextBatch);

  const findings = [];
  const addedIds = [...nextById.keys()].filter((id) => !baseById.has(id)).sort();
  const removedIds = [...baseById.keys()].filter((id) => !nextById.has(id)).sort();

  // Pares prováveis de renomeação: mesmo senseId + direção.
  const addedByIdentity = new Map();
  for (const id of addedIds) {
    const q = nextById.get(id);
    const key = `${String(q.senseId)}\u0000${String(q.direction)}`;
    if (!addedByIdentity.has(key)) addedByIdentity.set(key, []);
    addedByIdentity.get(key).push(id);
  }
  const pairedAdded = new Map(); // oldId -> newId
  const pairedNewIds = new Set();
  for (const oldId of removedIds) {
    const oldQ = baseById.get(oldId);
    const key = `${String(oldQ.senseId)}\u0000${String(oldQ.direction)}`;
    const candidate = (addedByIdentity.get(key) ?? []).find((id) => !pairedNewIds.has(id));
    if (candidate) {
      pairedAdded.set(oldId, candidate);
      pairedNewIds.add(candidate);
    }
  }

  // Retirados / renomeados
  const renamed = [];
  for (const oldId of removedIds) {
    const oldQ = baseById.get(oldId);
    const direction = safeDirection(oldQ.direction);
    const newId = pairedAdded.get(oldId);
    if (newId) {
      renamed.push({
        from: oldId,
        to: newId,
        senseId: oldQ.senseId,
        direction,
      });
      findings.push(
        makeFinding({
          severity: 'bloqueio',
          code: 'ID_RENAMED_SUSPECTED',
          cardId: oldId,
          field: 'id',
          direction,
          reason: `O ID «${oldId}» desapareceu e «${newId}» ocupa a mesma aceção («${String(oldQ.senseId)}») e direção (${String(oldQ.direction)}). Se o cartão foi renomeado, o progresso dos alunos fica associado ao ID antigo. Alteração de ID já distribuído.`,
          before: oldId,
          after: newId,
        }),
      );
    } else {
      findings.push(
        makeFinding({
          severity: 'bloqueio',
          code: 'ID_REMOVED',
          cardId: oldId,
          field: 'id',
          direction,
          reason: `O ID «${oldId}» (aceção «${String(oldQ.senseId)}», direção ${String(oldQ.direction)}) foi retirado do lote. O progresso dos alunos neste cartão pode perder-se.`,
          before: oldId,
          after: null,
        }),
      );
    }
  }

  // Acrescentados (os que não são renomeações prováveis)
  for (const id of addedIds) {
    if (pairedNewIds.has(id)) continue;
    const q = nextById.get(id);
    findings.push(
      makeFinding({
        severity: 'aviso',
        code: 'CARD_ADDED',
        cardId: id,
        field: 'id',
        direction: safeDirection(q.direction),
        reason: `Cartão novo «${id}» (aceção «${String(q.senseId)}», direção ${String(q.direction)}), sem correspondência no lote anterior. Confirmar revisão humana do conteúdo.`,
        before: null,
        after: id,
      }),
    );
  }

  // Alterados
  const changed = [];
  const commonIds = [...baseById.keys()].filter((id) => nextById.has(id)).sort();
  let acceptedAnswerChanges = 0;

  for (const id of commonIds) {
    const baseQ = baseById.get(id);
    const nextQ = nextById.get(id);
    const direction = safeDirection(nextQ.direction, baseQ.direction);
    const fields = [];

    for (const field of QUESTION_FIELDS) {
      if (!sameValue(baseQ[field], nextQ[field])) {
        fields.push({
          field,
          before: clone(baseQ[field] === undefined ? null : baseQ[field]),
          after: clone(nextQ[field] === undefined ? null : nextQ[field]),
        });
      }
    }

    // Conteúdo dos exemplos referenciados que existem nos dois lotes.
    const baseRefs = Array.isArray(baseQ.exampleIds) ? baseQ.exampleIds : [];
    const nextRefs = Array.isArray(nextQ.exampleIds) ? nextQ.exampleIds : [];
    const sharedRefs = [...new Set(baseRefs.filter((ref) => typeof ref === 'string' && nextRefs.includes(ref)))];
    for (const ref of sharedRefs) {
      const baseEx = baseExamples.get(ref);
      const nextEx = nextExamples.get(ref);
      if (!baseEx || !nextEx) continue;
      for (const prop of ['senseId', 'en', 'pt']) {
        if (!sameValue(baseEx[prop], nextEx[prop])) {
          const field = `examples[${ref}].${prop}`;
          fields.push({ field, before: clone(baseEx[prop] ?? null), after: clone(nextEx[prop] ?? null) });
          findings.push(
            makeFinding({
              severity: 'aviso',
              code: 'EXAMPLE_CONTENT_CHANGED',
              cardId: id,
              field,
              direction,
              reason: `O exemplo «${ref}» mostrado por este cartão mudou em "${prop}". Confirmar que continua a corresponder à aceção «${String(nextQ.senseId)}».`,
              before: baseEx[prop] ?? null,
              after: nextEx[prop] ?? null,
            }),
          );
        }
      }
    }

    if (fields.length === 0) continue;
    changed.push({
      id,
      cardId: id,
      senseId: nextQ.senseId,
      direction,
      fields,
    });

    // Identidade do cartão
    if (!sameValue(baseQ.senseId, nextQ.senseId)) {
      findings.push(
        makeFinding({
          severity: 'bloqueio',
          code: 'ID_IDENTITY_CHANGED',
          cardId: id,
          field: 'senseId',
          direction,
          reason: `O ID «${id}» passou a apontar para a aceção «${String(nextQ.senseId)}» em vez de «${String(baseQ.senseId)}». O progresso pode ser atribuído ao cartão errado.`,
          before: baseQ.senseId,
          after: nextQ.senseId,
        }),
      );
    }
    if (!sameValue(baseQ.direction, nextQ.direction)) {
      findings.push(
        makeFinding({
          severity: 'bloqueio',
          code: 'ID_IDENTITY_CHANGED',
          cardId: id,
          field: 'direction',
          direction,
          reason: `O ID «${id}» passou da direção «${String(baseQ.direction)}» para «${String(nextQ.direction)}». O progresso pode ser atribuído à direção errada.`,
          before: baseQ.direction,
          after: nextQ.direction,
        }),
      );
    }

    // Respostas aceites: conjunto normalizado (maiúsculas, acentos e pontuação ignorados)
    const baseAccepted = Array.isArray(baseQ.acceptedAnswers) ? baseQ.acceptedAnswers.filter((a) => typeof a === 'string') : [];
    const nextAccepted = Array.isArray(nextQ.acceptedAnswers) ? nextQ.acceptedAnswers.filter((a) => typeof a === 'string') : [];
    const baseNorm = new Set(baseAccepted.map(normalizeContentText));
    const nextNorm = new Set(nextAccepted.map(normalizeContentText));
    const removedAnswers = baseAccepted.filter((a) => !nextNorm.has(normalizeContentText(a)));
    const addedAnswers = nextAccepted.filter((a) => !baseNorm.has(normalizeContentText(a)));
    const promptUnchanged = sameValue(baseQ.prompt, nextQ.prompt);
    const optionsUnchanged = sameValue(baseQ.options, nextQ.options);

    if (removedAnswers.length > 0) {
      acceptedAnswerChanges += 1;
      const remainsAsOption = Array.isArray(nextQ.options)
        ? removedAnswers.filter((a) => nextQ.options.some((o) => typeof o === 'string' && normalizeContentText(o) === normalizeContentText(a)))
        : [];
      let reason = `A resposta aceite ${quoteList(removedAnswers)} deixou de ser aceite; quem a escrever passa a receber erro.`;
      if (promptUnchanged && optionsUnchanged) {
        reason += ' A pergunta e as opções não mudaram.';
      } else if (promptUnchanged) {
        reason += ' A pergunta não mudou.';
      }
      if (remainsAsOption.length > 0) {
        reason += ` A opção ${quoteList(remainsAsOption)} continua a ser apresentada, mas já não é aceite.`;
      }
      findings.push(
        makeFinding({
          severity: 'bloqueio',
          code: 'ACCEPTED_ANSWER_REMOVED',
          cardId: id,
          field: 'acceptedAnswers',
          direction,
          reason,
          before: baseAccepted,
          after: nextAccepted,
        }),
      );
    }
    if (addedAnswers.length > 0) {
      acceptedAnswerChanges += 1;
      findings.push(
        makeFinding({
          severity: 'aviso',
          code: 'ACCEPTED_ANSWER_ADDED',
          cardId: id,
          field: 'acceptedAnswers',
          direction,
          reason: `A resposta aceite ${quoteList(addedAnswers)} foi acrescentada. Confirmar manualmente que é uma tradução válida e natural antes de a aceitar.`,
          before: baseAccepted,
          after: nextAccepted,
        }),
      );
    }

    // Outros campos alterados
    if (!sameValue(baseQ.prompt, nextQ.prompt)) {
      findings.push(
        makeFinding({
          severity: 'aviso',
          code: 'PROMPT_CHANGED',
          cardId: id,
          field: 'prompt',
          direction,
          reason: `O enunciado mudou. Confirmar que a nova pergunta continua a corresponder à aceção «${String(nextQ.senseId)}» e que não revela a resposta.`,
          before: baseQ.prompt ?? null,
          after: nextQ.prompt ?? null,
        }),
      );
    }
    if (!sameValue(baseQ.options, nextQ.options)) {
      findings.push(
        makeFinding({
          severity: 'aviso',
          code: 'OPTIONS_CHANGED',
          cardId: id,
          field: 'options',
          direction,
          reason: 'As opções mudaram. Confirmar que a resposta correcta e os distratores continuam adequados ao sentido e à direção.',
          before: baseQ.options ?? null,
          after: nextQ.options ?? null,
        }),
      );
    }
    if (!sameValue(baseQ.exampleIds, nextQ.exampleIds)) {
      const firstChanged = !sameValue((baseQ.exampleIds ?? [])[0], (nextQ.exampleIds ?? [])[0]);
      findings.push(
        makeFinding({
          severity: 'aviso',
          code: 'EXAMPLES_CHANGED',
          cardId: id,
          field: 'exampleIds',
          direction,
          reason: `${firstChanged ? 'O primeiro exemplo mostrado (o que aparece depois do acerto) mudou. ' : 'As referências de exemplos mudaram. '}Confirmar que todos os exemplos pertencem à aceção «${String(nextQ.senseId)}».`,
          before: baseQ.exampleIds ?? null,
          after: nextQ.exampleIds ?? null,
        }),
      );
    }
    if (!sameValue(baseQ.explanation, nextQ.explanation)) {
      findings.push(
        makeFinding({
          severity: 'aviso',
          code: 'EXPLANATION_CHANGED',
          cardId: id,
          field: 'explanation',
          direction,
          reason: 'A explicação mostrada depois da resposta mudou. Confirmar que continua a explicar esta aceção e não outra.',
          before: baseQ.explanation ?? null,
          after: nextQ.explanation ?? null,
        }),
      );
    }
  }

  const sortedFindings = sortFindings(findings);
  const blockers = sortedFindings.filter((f) => f.severity === 'bloqueio');
  const warnings = sortedFindings.filter((f) => f.severity === 'aviso');

  const added = addedIds.map((id) => {
    const q = nextById.get(id);
    return { id, senseId: q.senseId, direction: safeDirection(q.direction) };
  });
  const removed = removedIds.map((id) => {
    const q = baseById.get(id);
    return { id, senseId: q.senseId, direction: safeDirection(q.direction), replacedBy: pairedAdded.get(id) ?? null };
  });

  return {
    summary: {
      baseCards: baseById.size,
      nextCards: nextById.size,
      added: added.length,
      removed: removed.length,
      changed: changed.length,
      unchanged: commonIds.length - changed.length,
      renamedSuspects: renamed.length,
      acceptedAnswerChanges,
      blockers: blockers.length,
      warnings: warnings.length,
    },
    added,
    removed,
    changed,
    renamed,
    findings: sortedFindings,
    blockers,
    warnings,
  };
}

export { QUESTION_FIELDS };
