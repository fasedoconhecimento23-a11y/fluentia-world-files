/** Fixtures partilhadas pelos testes do validador de conteúdos. */
import { readFileSync } from 'node:fs';

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function loadJson(relativePath) {
  return JSON.parse(readFileSync(new URL(relativePath, import.meta.url), 'utf8'));
}

export function loadDemo() {
  return loadJson('../../data/content/lote-demo.json');
}

export function loadBase() {
  return loadJson('../../data/content/lote-anterior.json');
}

/** Lote pequeno e válido: 1 palavra, 2 aceções, 4 cartões (2 direções por aceção). */
export function minimalBatch() {
  return {
    format: 'fluentia-world.content',
    formatVersion: 1,
    batchId: 'mini-valido',
    title: 'Mini lote válido',
    locale: 'pt-PT',
    description: 'Lote fictício para testes unitários.',
    words: [
      {
        id: 'w-bank',
        en: 'bank',
        senses: [
          {
            id: 'bank-institution',
            pt: 'banco',
            definition: {
              en: 'institution that keeps and lends money',
              pt: 'instituição que guarda e empresta dinheiro',
            },
          },
          {
            id: 'bank-river',
            pt: 'margem',
            definition: {
              en: 'the land along the side of a river',
              pt: 'terra junto à beira de um rio',
            },
          },
        ],
      },
    ],
    examples: [
      {
        id: 'ex-bank-institution-1',
        senseId: 'bank-institution',
        en: 'I keep my savings at that bank.',
        pt: 'Guardo as poupanças naquele banco.',
      },
      {
        id: 'ex-bank-river-1',
        senseId: 'bank-river',
        en: 'We sat on the bank of the river.',
        pt: 'Sentámo-nos na margem do rio.',
      },
    ],
    questions: [
      {
        id: 'card-bank-institution-en-pt',
        senseId: 'bank-institution',
        direction: 'en-pt',
        prompt: 'I keep my savings at that ___.',
        options: ['banco', 'margem', 'cofre'],
        acceptedAnswers: ['banco'],
        exampleIds: ['ex-bank-institution-1'],
        explanation: '“Bank” traduz-se por “banco” quando se fala da instituição financeira.',
      },
      {
        id: 'card-bank-institution-pt-en',
        senseId: 'bank-institution',
        direction: 'pt-en',
        prompt: 'Guardo as poupanças naquele ___.',
        options: ['bank', 'bench', 'shore'],
        acceptedAnswers: ['bank'],
        exampleIds: ['ex-bank-institution-1'],
        explanation: '“Banco”, neste sentido, traduz-se por “bank”.',
      },
      {
        id: 'card-bank-river-en-pt',
        senseId: 'bank-river',
        direction: 'en-pt',
        prompt: 'We sat on the ___ of the river.',
        options: ['margem', 'banco', 'ponte'],
        acceptedAnswers: ['margem'],
        exampleIds: ['ex-bank-river-1'],
        explanation: '“Bank” traduz-se por “margem” quando se fala da terra junto ao rio.',
      },
      {
        id: 'card-bank-river-pt-en',
        senseId: 'bank-river',
        direction: 'pt-en',
        prompt: 'Sentámo-nos na ___ do rio.',
        options: ['bank', 'bench', 'building'],
        acceptedAnswers: ['bank'],
        exampleIds: ['ex-bank-river-1'],
        explanation: '“Margem”, neste sentido, traduz-se por “bank”.',
      },
    ],
  };
}

/**
 * Lote sintético válido com `senseCount` aceções e 2 × senseCount cartões.
 * Cada palavra tem uma aceção; IDs e respostas são únicos.
 */
export function createSyntheticBatch(senseCount) {
  const words = [];
  const examples = [];
  const questions = [];
  for (let i = 0; i < senseCount; i += 1) {
    const tag = String(i).padStart(6, '0');
    const wordEn = `word${tag}`;
    const pt = `palavra ${tag}`;
    const senseId = `syn-sense-${tag}`;
    const exampleId = `ex-${senseId}-1`;
    words.push({
      id: `w-syn-${tag}`,
      en: wordEn,
      senses: [
        {
          id: senseId,
          pt,
          definition: { en: `fictional sense number ${tag}`, pt: `sentido fictício número ${tag}` },
        },
      ],
    });
    examples.push({
      id: exampleId,
      senseId,
      en: `This synthetic example uses ${wordEn}.`,
      pt: `Este exemplo sintético usa ${pt}.`,
    });
    questions.push(
      {
        id: `card-${senseId}-en-pt`,
        senseId,
        direction: 'en-pt',
        prompt: `Choose the translation of ${wordEn} in synthetic context ${tag}: ___.`,
        options: [pt, `${pt} errada`, `${pt} outra`],
        acceptedAnswers: [pt],
        exampleIds: [exampleId],
        explanation: `Explicação sintética para ${wordEn} → ${pt}.`,
      },
      {
        id: `card-${senseId}-pt-en`,
        senseId,
        direction: 'pt-en',
        prompt: `Escolha o termo inglês para ${pt} no contexto sintético ${tag}: ___.`,
        options: [wordEn, `other${tag}`, `third${tag}`],
        acceptedAnswers: [wordEn],
        exampleIds: [exampleId],
        explanation: `Explicação sintética para ${pt} → ${wordEn}.`,
      },
    );
  }
  return {
    format: 'fluentia-world.content',
    formatVersion: 1,
    batchId: `sintetico-${senseCount}x2`,
    title: `Lote sintético — ${senseCount * 2} cartões`,
    locale: 'pt-PT',
    description: 'Lote sintético gerado para testes de escala.',
    words,
    examples,
    questions,
  };
}
