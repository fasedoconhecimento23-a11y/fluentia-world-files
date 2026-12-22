#!/usr/bin/env node
/**
 * Gera os dados fictícios de demonstração (60 cartões) e o lote anterior.
 * Uso: node tools/build-demo-content.js
 */
import { writeFileSync } from 'node:fs';

const S = [
  { wordId: 'w-interest', wordEn: 'interest', senseId: 'interest-finance', pt: 'juros',
    defEn: 'money paid for borrowing money or earned on savings', defPt: 'rendimento do capital ou preço pago por um empréstimo',
    exEn: 'The bank charges interest on the loan.', exPt: 'O banco cobra juros sobre o empréstimo.',
    note: 'Não confundir com «interesse» (curiosidade ou atenção).',
    enQ: { prompt: 'The bank charges ___ on the loan.', options: ['juros', 'juro', 'interesse', 'casca'], accepted: ['juros', 'juro'], examples: ['ex-interest-curiosity-1', 'ex-interest-finance-1'] },
    ptQ: { prompt: 'O banco cobra ___ sobre o empréstimo.', options: ['interest', 'curiosity', 'hobby'] } },
  { wordId: 'w-interest', wordEn: 'interest', senseId: 'interest-curiosity', pt: 'interesse',
    defEn: 'curiosity or attention that someone or something receives', defPt: 'curiosidade ou atenção por alguém ou por algo',
    exEn: 'She showed no interest in the film.', exPt: 'Ela não mostrou interesse pelo filme.',
    note: 'Para o preço do dinheiro, a tradução é «juros».',
    enQ: { prompt: 'She showed no ___ in the film.', options: ['interesse', 'juros', 'casca', 'margem'] },
    ptQ: { prompt: 'Ela não mostrou ___ pelo filme.', options: ['interest', 'money', 'bark'] } },
  { wordId: 'w-bank', wordEn: 'bank', senseId: 'bank-institution', pt: 'banco',
    defEn: 'institution that keeps and lends money', defPt: 'instituição que guarda e empresta dinheiro',
    exEn: 'I keep my savings at that bank.', exPt: 'Guardo as poupanças naquele banco.',
    note: 'O outro sentido, «margem», é a terra junto ao rio.',
    enQ: { prompt: 'I keep my savings at that ___.', options: ['banco', 'margem', 'cofre', 'bolsa'] },
    ptQ: { prompt: 'Guardo as poupanças naquele ___.', options: ['bank', 'bench', 'shore'] } },
  { wordId: 'w-bank', wordEn: 'bank', senseId: 'bank-river', pt: 'margem',
    defEn: 'the land along the side of a river', defPt: 'terra junto à beira de um rio',
    exEn: 'We sat on the bank of the river.', exPt: 'Sentámo-nos na margem do rio.',
    note: 'Para a instituição financeira, a tradução é «banco».',
    enQ: { prompt: 'We sat on the ___ of the river.', options: ['margem', 'banco', 'ponte', 'areia'] },
    ptQ: { prompt: 'Sentámo-nos na ___ do rio.', options: ['bank', 'bench', 'building'] } },
  { wordId: 'w-spring', wordEn: 'spring', senseId: 'spring-season', pt: 'primavera',
    defEn: 'the season between winter and summer', defPt: 'estação do ano entre o inverno e o verão',
    exEn: 'The flowers open in spring.', exPt: 'As flores abrem na primavera.',
    note: 'O outro sentido, «mola», é a peça elástica.',
    enQ: { prompt: 'The flowers open in ___.', options: ['primavera', 'mola', 'verão', 'outono'] },
    ptQ: { prompt: 'As flores abrem na ___.', options: ['spring', 'summer', 'coil'] } },
  { wordId: 'w-spring', wordEn: 'spring', senseId: 'spring-coil', pt: 'mola',
    defEn: 'a piece of metal that bends and returns to its shape', defPt: 'peça de metal que se comprime e volta à forma',
    exEn: 'The spring inside the pen is broken.', exPt: 'A mola dentro da caneta está partida.',
    note: 'Para a estação do ano, a tradução é «primavera».',
    enQ: { prompt: 'The ___ inside the pen is broken.', options: ['mola', 'primavera', 'roda', 'chave'] },
    ptQ: { prompt: 'A ___ dentro da caneta está partida.', options: ['spring', 'season', 'ring'] } },
  { wordId: 'w-match', wordEn: 'match', senseId: 'match-game', pt: 'partida',
    defEn: 'a game or contest between two sides', defPt: 'jogo ou confronto entre dois lados',
    exEn: 'The football match starts at five.', exPt: 'A partida de futebol começa às cinco.',
    note: 'O outro sentido, «fósforo», é o pau que faz lume.',
    enQ: { prompt: 'The football ___ starts at five.', options: ['partida', 'fósforo', 'equipa', 'bola'] },
    ptQ: { prompt: 'A ___ de futebol começa às cinco.', options: ['match', 'fire', 'field'] } },
  { wordId: 'w-match', wordEn: 'match', senseId: 'match-fire', pt: 'fósforo',
    defEn: 'a small stick that is struck to make a flame', defPt: 'pequeno pau que se acende para fazer lume',
    exEn: 'He lit a match to see the path.', exPt: 'Acendeu um fósforo para ver o caminho.',
    note: 'Para um jogo ou confronto, a tradução é «partida».',
    enQ: { prompt: 'He lit a ___ to see the path.', options: ['fósforo', 'fosforo', 'partida', 'fogueira'] },
    ptQ: { prompt: 'Acendeu um ___ para ver o caminho.', options: ['match', 'game', 'candle'] } },
  { wordId: 'w-light', wordEn: 'light', senseId: 'light-illumination', pt: 'luz',
    defEn: 'brightness that lets you see things', defPt: 'claridade que permite ver os objetos',
    exEn: 'Turn on the light, please.', exPt: 'Acenda a luz, por favor.',
    note: 'O outro sentido, «leve», significa que tem pouco peso.',
    enQ: { prompt: 'Turn on the ___, please.', options: ['luz', 'leve', 'lâmpada', 'sombra'] },
    ptQ: { prompt: 'Acenda a ___, por favor.', options: ['light', 'heavy', 'lamp'] } },
  { wordId: 'w-light', wordEn: 'light', senseId: 'light-weight', pt: 'leve',
    defEn: 'not heavy; easy to carry', defPt: 'que tem pouco peso e é fácil de transportar',
    exEn: 'This box is light enough to carry.', exPt: 'Esta caixa é leve o suficiente para transportar.',
    note: 'Para a claridade, a tradução é «luz».',
    enQ: { prompt: 'This box is ___ enough to carry.', options: ['leve', 'luz', 'pesado', 'frágil'] },
    ptQ: { prompt: 'Esta caixa é ___ o suficiente para transportar.', options: ['light', 'bright', 'loose'] } },
  { wordId: 'w-bark', wordEn: 'bark', senseId: 'bark-tree', pt: 'casca',
    defEn: 'the outer covering of a tree trunk', defPt: 'camada exterior do tronco de uma árvore',
    exEn: 'The bark of the oak is rough.', exPt: 'A casca do carvalho é rugosa.',
    note: 'O outro sentido, «ladrar», é o som do cão.',
    enQ: { prompt: 'The ___ of the oak is rough.', options: ['casca', 'ladrar', 'folha', 'raiz'] },
    ptQ: { prompt: 'A ___ do carvalho é rugosa.', options: ['bark', 'leaf', 'root'] } },
  { wordId: 'w-bark', wordEn: 'bark', senseId: 'bark-dog', pt: 'ladrar',
    defEn: 'to make the short loud sound of a dog', defPt: 'emitir o som curto e forte de um cão',
    exEn: 'The dog barks at the postman.', exPt: 'O cão ladra ao carteiro.',
    note: 'Para a camada da árvore, a tradução é «casca».',
    enQ: { prompt: 'The dog will ___ at strangers.', options: ['ladrar', 'casca', 'correr', 'morder'] },
    ptQ: { prompt: 'O cão vai ___ aos estranhos.', options: ['bark', 'bite', 'run'] } },
  { wordId: 'w-queue', wordEn: 'queue', senseId: 'queue-line', pt: 'fila',
    defEn: 'a line of people waiting for their turn', defPt: 'linha de pessoas à espera da sua vez',
    exEn: 'The queue at the bakery is long.', exPt: 'A fila na padaria é longa.',
    note: 'Em PT-PT, «bicha» também é uma forma corrente para este sentido.',
    enQ: { prompt: 'The ___ at the bakery is long.', options: ['fila', 'bicha', 'linha', 'casa'], accepted: ['fila'] },
    ptQ: { prompt: 'A ___ na padaria é longa.', options: ['queue', 'tail', 'row'] } },
  { wordId: 'w-lift', wordEn: 'elevator', senseId: 'lift-device', pt: 'elevador',
    defEn: 'a machine that carries people between floors', defPt: 'máquina que transporta pessoas entre andares',
    exEn: 'Take the lift to the third floor.', exPt: 'Use o elevador até ao terceiro andar.',
    note: '«Ascensor» é outra forma PT-PT para este sentido.',
    enQ: { prompt: 'Take the ___ to the third floor.', options: ['elevador', 'ascensor', 'escada', 'degrau'], accepted: ['elevador', 'ascensor'] },
    ptQ: { prompt: 'Use o ___ até ao terceiro andar.', options: ['elevator', 'stairs', 'step'] } },
  { wordId: 'w-ice-cream', wordEn: 'ice cream', senseId: 'icecream-dessert', pt: 'gelado',
    defEn: 'a sweet frozen food made with cream or fruit', defPt: 'doce gelado feito com natas ou fruta',
    exEn: 'Would you like a bowl of ice cream?', exPt: 'Quer uma taça de gelado?',
    note: '«Sorvete» também é usado em PT-PT, sobretudo para gelados de fruta.',
    enQ: { prompt: 'Would you like a bowl of ___?', options: ['gelado', 'sorvete', 'bolo', 'bebida'], accepted: ['gelado', 'sorvete'] },
    ptQ: { prompt: 'Quer uma taça de ___?', options: ['ice cream', 'cake', 'drink'] } },
  { wordId: 'w-toilet', wordEn: 'toilet', senseId: 'toilet-room', pt: 'casa de banho',
    defEn: 'a room with a toilet and a washbasin', defPt: 'divisão com sanita e lavatório',
    exEn: 'Excuse me, where is the toilet?', exPt: 'Com licença, onde fica a casa de banho?',
    note: '«Banheiro» é a forma mais comum no português do Brasil.',
    enQ: { prompt: 'Excuse me, where is the ___?', options: ['casa de banho', 'banheiro', 'cozinha', 'sala'] },
    ptQ: { prompt: 'Com licença, onde fica a ___?', options: ['toilet', 'kitchen', 'bedroom'] } },
  { wordId: 'w-breakfast', wordEn: 'breakfast', senseId: 'breakfast-meal', pt: 'pequeno-almoço',
    defEn: 'the first meal of the day', defPt: 'primeira refeição do dia',
    exEn: 'We had breakfast on the terrace.', exPt: 'Tomámos o pequeno-almoço no terraço.', note: '',
    enQ: { prompt: 'We had ___ on the terrace.', options: ['pequeno-almoço', 'almoço', 'jantar', 'lanche'] },
    ptQ: { prompt: 'Tomámos o ___ no terraço.', options: ['breakfast', 'lunch', 'dinner'] } },
  { wordId: 'w-ticket', wordEn: 'ticket', senseId: 'ticket-pass', pt: 'bilhete',
    defEn: 'a piece of paper that lets you travel or enter a place', defPt: 'documento que permite viajar ou entrar num lugar',
    exEn: 'I bought a ticket for the concert.', exPt: 'Comprei um bilhete para o concerto.',
    note: 'Não confundir com «recibo», que prova um pagamento.',
    enQ: { prompt: 'I bought a ___ for the concert.', options: ['bilhete', 'multa', 'recibo', 'mapa'] },
    ptQ: { prompt: 'Comprei um ___ para o concerto.', options: ['ticket', 'fine', 'receipt'] } },
  { wordId: 'w-clock', wordEn: 'clock', senseId: 'clock-device', pt: 'relógio',
    defEn: 'an instrument that shows the time', defPt: 'instrumento que indica as horas',
    exEn: 'The clock in the hall is five minutes fast.', exPt: 'O relógio do corredor está cinco minutos adiantado.', note: '',
    enQ: { prompt: 'The ___ in the hall is five minutes fast.', options: ['relógio', 'campainha', 'espelho', 'quadro'] },
    ptQ: { prompt: 'O ___ do corredor está cinco minutos adiantado.', options: ['clock', 'bell', 'watch'], questionSenseId: 'clock-time' } },
  { wordId: 'w-peach', wordEn: 'peach', senseId: 'peach-fruit', pt: 'pêssego',
    defEn: 'a round fruit with soft skin and a large stone', defPt: 'fruto redondo de pele macia e caroço grande',
    exEn: 'This peach is sweet and juicy.', exPt: 'Este pêssego é doce e suculento.', note: '',
    enQ: { prompt: 'This ___ is sweet and juicy.', options: ['pêssego', 'maçã', 'ameixa', 'pera'] },
    ptQ: { prompt: 'Este ___ é doce e suculento.', options: ['peach', 'apple', 'plum'], examples: [] } },
  { wordId: 'w-coffee', wordEn: 'coffee', senseId: 'coffee-drink', pt: 'café',
    defEn: 'a hot drink made from roasted beans', defPt: 'bebida quente feita com grãos torrados',
    exEn: 'She drinks coffee without sugar.', exPt: 'Ela bebe café sem açúcar.', note: '',
    enQ: { prompt: 'She drinks ___ without sugar.', options: ['café', 'chá', 'leite', 'sumo'] },
    ptQ: { prompt: 'Ela bebe ___ sem açúcar.', options: ['coffee', 'tea', 'milk'] } },
  { wordId: 'w-lawyer', wordEn: 'lawyer', senseId: 'lawyer-profession', pt: 'advogado',
    defEn: 'a person qualified to advise on law and represent clients', defPt: 'pessoa habilitada para aconselhar em direito e representar clientes',
    exEn: 'The lawyer explained the contract.', exPt: 'O advogado explicou o contrato.',
    note: '«Advogada» é a forma feminina e também é aceite.',
    enQ: { prompt: 'The ___ explained the contract.', options: ['advogado', 'advogada', 'juiz', 'testemunha'], accepted: ['advogado', 'advogada'] },
    ptQ: { prompt: 'A ___ apresentou o processo no tribunal.', options: ['lawyer', 'judge', 'witness'] } },
  { wordId: 'w-library', wordEn: 'library', senseId: 'library-building', pt: 'biblioteca',
    defEn: 'a place where books are kept for reading or borrowing', defPt: 'local onde se guardam livros para leitura ou empréstimo',
    exEn: 'I studied at the library until six.', exPt: 'Estudei na biblioteca até às seis.',
    note: 'Não confundir com «livraria», que vende livros.',
    enQ: { prompt: 'I studied at the ___ until six.', options: ['biblioteca', 'livraria', 'papelaria', 'cantina'] },
    ptQ: { prompt: 'Estudei na ___ municipal até às seis.', options: ['library', 'bookshop', 'office'] } },
  { wordId: 'w-actually', wordEn: 'actually', senseId: 'actually-really', pt: 'na verdade',
    defEn: 'used to say what is really true, often correcting an idea', defPt: 'usado para dizer o que é realmente verdade, muitas vezes corrigindo uma ideia',
    exEn: 'Actually, the shop closed at noon.', exPt: 'Na verdade, a loja fechou ao meio-dia.',
    note: '«Realmente» também é aceite neste sentido; não confundir com «atualmente» (currently).',
    enQ: { prompt: 'I thought the shop was open. ___, it had closed at noon.', options: ['na verdade', 'realmente', 'atualmente', 'finalmente'], accepted: ['na verdade', 'realmente'] },
    ptQ: { prompt: 'Pensei que a loja estava aberta. ___, tinha fechado ao meio-dia.', options: ['Actually', 'Currently', 'Eventually'] } },
  { wordId: 'w-sensitive', wordEn: 'sensitive', senseId: 'sensitive-responsive', pt: 'sensível',
    defEn: 'quick to notice or react to something', defPt: 'que nota ou reage facilmente a algo',
    exEn: 'He is sensitive to loud noises.', exPt: 'Ele é sensível a ruídos altos.',
    note: 'Não confundir com «sensato» (sensible).',
    enQ: { prompt: 'He is ___ to loud noises.', options: ['sensível', 'sensato', 'sentimental', 'insensível'] },
    ptQ: { prompt: 'Ele é ___ a ruídos altos.', options: ['sensitive', 'sensible', 'sensory'] } },
  { wordId: 'w-recipe', wordEn: 'recipe', senseId: 'recipe-instructions', pt: 'receita',
    defEn: 'a set of instructions for cooking a dish', defPt: 'conjunto de instruções para preparar um prato',
    exEn: 'My grandmother gave me her cake recipe.', exPt: 'A minha avó deu-me a receita do bolo dela.',
    note: 'Não confundir com «receita médica» (prescription).',
    enQ: { prompt: 'My grandmother gave me her cake ___.', options: ['receita', 'prescrição', 'recibo', 'embalagem'] },
    ptQ: { prompt: 'A minha avó deu-me a ___ do bolo dela.', options: ['recipe', 'prescription', 'receipt'] } },
  { wordId: 'w-receipt', wordEn: 'receipt', senseId: 'receipt-proof', pt: 'recibo',
    defEn: 'a document that proves that something was paid for', defPt: 'documento que prova que algo foi pago',
    exEn: 'Keep the receipt in case you return the shoes.', exPt: 'Guarde o recibo para o caso de devolver os sapatos.',
    note: 'Não confundir com «receita» (recipe) nem com «fatura» (invoice).',
    enQ: { prompt: 'Keep the ___ in case you return the shoes.', options: ['recibo', 'receita', 'fatura', 'etiqueta'] },
    ptQ: { prompt: 'Guarde o ___ para o caso de devolver os sapatos.', options: ['receipt', 'recipe', 'invoice'] } },
  { wordId: 'w-journey', wordEn: 'journey', senseId: 'journey-trip', pt: 'viagem',
    defEn: 'an act of travelling from one place to another', defPt: 'ato de viajar de um lugar para outro',
    exEn: 'The journey to Porto took three hours.', exPt: 'A viagem até ao Porto demorou três horas.',
    note: '«Jornada» também pode traduzir «journey» nalguns contextos.',
    enQ: { prompt: 'The ___ to Porto took three hours.', options: ['viagem', 'dia', 'jornal'], accepted: ['viagem', 'jornada'] },
    ptQ: { prompt: 'A ___ até ao Porto demorou três horas.', options: ['journey', 'day', 'journal'] } },
  { wordId: 'w-meeting', wordEn: 'meeting', senseId: 'meeting-session', pt: 'reunião',
    defEn: 'an organized gathering of people to discuss something', defPt: 'encontro organizado de pessoas para discutir algo',
    exEn: 'The team meeting begins at ten.', exPt: 'A reunião da equipa começa às dez.', note: '',
    enQ: { prompt: 'The team ___ begins at ten.', options: ['reunião', 'encontro', 'manifestação', 'consulta'] },
    ptQ: { prompt: 'A ___ da equipa começa às dez.', options: ['meeting', 'match', 'gathering'] } },
  { wordId: 'w-lend', wordEn: 'lend', senseId: 'lend-money', pt: 'emprestar',
    defEn: 'to give something to someone for a short time and get it back', defPt: 'dar algo a alguém por pouco tempo para o receber de volta',
    exEn: 'Can you lend me your pencil?', exPt: 'Podes emprestar-me o teu lápis?',
    note: 'Não confundir com «pedir emprestado» (to borrow).',
    enQ: { prompt: 'Can you ___ me your pencil?', options: ['emprestar', 'pedir emprestado', 'gastar', 'devolver'] },
    ptQ: { prompt: 'Podes ___ dinheiro ao teu irmão?', options: ['lend', 'borrow', 'spend'] } },
];

const words = [];
const wordMap = new Map();
for (const s of S) {
  if (!wordMap.has(s.wordId)) {
    const w = { id: s.wordId, en: s.wordEn, senses: [] };
    wordMap.set(s.wordId, w);
    words.push(w);
  }
  wordMap.get(s.wordId).senses.push({
    id: s.senseId,
    pt: s.pt,
    definition: { en: s.defEn, pt: s.defPt },
  });
}

const examples = S.map((s) => ({ id: `ex-${s.senseId}-1`, senseId: s.senseId, en: s.exEn, pt: s.exPt }));
// Erro intencional: ID de exemplo duplicado.
examples.push({ ...examples.find((e) => e.id === 'ex-bank-river-1') });

function explanation(s, direction) {
  const base = direction === 'en-pt'
    ? `Em inglês, “${s.wordEn}” traduz-se por “${s.pt}” neste sentido: ${s.defPt}.`
    : `Em português, “${s.pt}” traduz-se por “${s.wordEn}” neste sentido: ${s.defPt}.`;
  return s.note ? `${base} ${s.note}` : base;
}

function buildQuestions(version) {
  const out = [];
  for (const s of S) {
    for (const direction of ['en-pt', 'pt-en']) {
      const spec = direction === 'en-pt' ? s.enQ : s.ptQ;
      let id = `card-${s.senseId}-${direction}`;
      // Erro/risco de comparação: ID antigo substituído por um novo ID para o mesmo cartão.
      if (version === 'base' && s.senseId === 'ticket-pass' && direction === 'en-pt') id = 'card-ticket-old-en-pt';
      let accepted = spec.accepted ?? (direction === 'en-pt' ? [s.pt] : [s.wordEn]);
      // Edição que muda a resposta sem mudar a pergunta: no lote anterior «bicha» também era aceite.
      if (version === 'base' && s.senseId === 'queue-line' && direction === 'en-pt') accepted = ['fila', 'bicha'];
      out.push({
        id,
        // Erro intencional: a pergunta do relógio em PT → EN aponta para uma aceção inexistente.
        senseId: spec.questionSenseId ?? s.senseId,
        direction,
        prompt: spec.prompt,
        options: spec.options,
        acceptedAnswers: accepted,
        exampleIds: spec.examples ?? [`ex-${s.senseId}-1`],
        explanation: explanation(s, direction),
      });
    }
  }
  return out;
}

function makeBatch(version) {
  return {
    format: 'fluentia-world.content',
    formatVersion: 1,
    batchId: version === 'base' ? 'demo-60-anterior' : 'demo-60',
    title: version === 'base'
      ? 'Lote de demonstração — versão anterior (60 cartões)'
      : 'Lote de demonstração — 60 cartões',
    locale: 'pt-PT',
    description: 'Dados fictícios para demonstrar o validador: 30 aceções (24 palavras, incluindo palavras com vários sentidos) × 2 direções = 60 cartões, com casos bons e erros intencionais.',
    words,
    examples,
    questions: buildQuestions(version),
  };
}

const demo = makeBatch('demo');
const base = makeBatch('base');
writeFileSync('data/content/lote-demo.json', `${JSON.stringify(demo, null, 2)}\n`);
writeFileSync('data/content/lote-anterior.json', `${JSON.stringify(base, null, 2)}\n`);
console.log(`Demo: ${demo.questions.length} cartões, ${new Set(demo.questions.map((q) => q.id)).size} IDs únicos, ${S.length} aceções, ${words.length} palavras, ${examples.length} exemplos.`);
console.log(`Anterior: ${base.questions.length} cartões, ${new Set(base.questions.map((q) => q.id)).size} IDs únicos.`);
