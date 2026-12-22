/**
 * Comparação de lotes de conteúdos.
 * Detecta acrescentados, alterados e retirados.
 */

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cardKey(card) {
  return card?.id ?? '';
}

function compareCards(oldCard, newCard) {
  const changes = [];
  const fields = ['term', 'direction', 'senseId', 'canonicalAnswer', 'explanation'];
  for (const field of fields) {
    if (JSON.stringify(oldCard?.[field]) !== JSON.stringify(newCard?.[field])) {
      changes.push({ field, before: oldCard?.[field], after: newCard?.[field] });
    }
  }
  // Options changes
  if (JSON.stringify(oldCard?.options) !== JSON.stringify(newCard?.options)) {
    changes.push({ field: 'options', before: oldCard?.options, after: newCard?.options });
  }
  // Accepted answers changes
  const oldAccepted = new Set(oldCard?.acceptedAnswers ?? []);
  const newAccepted = new Set(newCard?.acceptedAnswers ?? []);
  const addedAccepted = [...newAccepted].filter((a) => !oldAccepted.has(a));
  const removedAccepted = [...oldAccepted].filter((a) => !newAccepted.has(a));
  if (addedAccepted.length > 0 || removedAccepted.length > 0) {
    changes.push({ field: 'acceptedAnswers', added: addedAccepted, removed: removedAccepted });
  }
  // Example IDs changes
  if (JSON.stringify(oldCard?.exampleIds) !== JSON.stringify(newCard?.exampleIds)) {
    changes.push({ field: 'exampleIds', before: oldCard?.exampleIds, after: newCard?.exampleIds });
  }
  return changes;
}

export function compareContent(oldBatch, newBatch) {
  const result = {
    added: [],
    changed: [],
    removed: [],
    blocks: [],
    summary: { added: 0, changed: 0, removed: 0, blocks: 0 },
  };

  const oldCards = new Map();
  const newCards = new Map();
  if (Array.isArray(oldBatch?.cards)) {
    for (const c of oldBatch.cards) oldCards.set(cardKey(c), c);
  }
  if (Array.isArray(newBatch?.cards)) {
    for (const c of newBatch.cards) newCards.set(cardKey(c), c);
  }

  // Added
  for (const [id, card] of newCards) {
    if (!oldCards.has(id)) {
      result.added.push({ id, card });
    }
  }
  // Removed
  for (const [id, card] of oldCards) {
    if (!newCards.has(id)) {
      result.removed.push({ id, card });
    }
  }
  // Changed
  for (const [id, newCard] of newCards) {
    const oldCard = oldCards.get(id);
    if (oldCard) {
      const changes = compareCards(oldCard, newCard);
      if (changes.length > 0) {
        result.changed.push({ id, changes, before: oldCard, after: newCard });
      }
    }
  }

  // Detect renamed IDs (same senseId, different card id)
  const oldBySense = new Map();
  const newBySense = new Map();
  for (const [id, card] of oldCards) {
    if (!oldBySense.has(card.senseId)) oldBySense.set(card.senseId, []);
    oldBySense.get(card.senseId).push(id);
  }
  for (const [id, card] of newCards) {
    if (!newBySense.has(card.senseId)) newBySense.set(card.senseId, []);
    newBySense.get(card.senseId).push(id);
  }
  for (const [senseId, oldIds] of oldBySense) {
    const newIds = newBySense.get(senseId) ?? [];
    for (const oid of oldIds) {
      if (!newCards.has(oid) && newIds.length > 0 && !oldIds.some((id) => newCards.has(id))) {
        // Potential rename
        for (const nid of newIds) {
          if (!oldCards.has(nid)) {
            result.blocks.push({ code: 'ID_RENAMED_SUSPECTED', path: `cards`, message: `Possível renomeação de ID: "${oid}" → "${nid}" (mesma aceção "${senseId}").` });
          }
        }
      }
    }
  }

  // Detect removed accepted answers
  for (const { id, changes } of result.changed) {
    for (const change of changes) {
      if (change.field === 'acceptedAnswers' && change.removed?.length > 0) {
        result.blocks.push({ code: 'ACCEPTED_ANSWER_REMOVED', path: `cards[${id}]`, message: `Resposta aceite removida em "${id}": ${change.removed.join(', ')}.` });
      }
    }
  }

  // Detect removed IDs (distributed)
  // (handled by caller with distributedIds set)

  result.summary = {
    added: result.added.length,
    changed: result.changed.length,
    removed: result.removed.length,
    blocks: result.blocks.length,
  };
  return result;
}
