/**
 * FLUENTIA WORLD — Camada de interface (DOM). Toda a lógica está no controlador.
 */

import { ALL_DIRECTIONS, DIRECTION_LABELS, buildDeck } from '../src/engine.js';
import { createStorage, detectBackend } from '../src/storage.js';
import { createController } from './controller.js';

const main = document.getElementById('main');
const warningBox = document.getElementById('warning');

let controller = null;
let flash = null;
let busy = false;
let pendingFocus = null;

function appendChildren(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) node.append(child);
    else node.append(document.createTextNode(String(child)));
  }
}

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'value' || key === 'disabled' || key === 'hidden' || key === 'checked' || key === 'selected') node[key] = value;
    else if (key === 'htmlFor') node.htmlFor = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  appendChildren(node, children);
  return node;
}

function directionName(direction) {
  if (direction === ALL_DIRECTIONS) return 'Mista (EN → PT e PT → EN)';
  return DIRECTION_LABELS[direction] ?? String(direction);
}

function renderWarning(warning) {
  if (!warning) {
    warningBox.hidden = true;
    warningBox.textContent = '';
    return;
  }
  warningBox.hidden = false;
  warningBox.textContent = warning;
}

function refreshWarning() {
  if (controller) renderWarning(controller.warning);
}

function renderFlash() {
  const box = h(
    'div',
    { class: `flash flash-${flash.kind}`, role: flash.kind === 'error' ? 'alert' : 'status' },
    h('p', {}, flash.text),
  );
  if (Array.isArray(flash.details) && flash.details.length > 0) {
    box.append(h('ul', { class: 'flash-details' }, flash.details.map((d) => h('li', {}, d))));
  }
  return box;
}

/* ---------------------------------------------------------------- ações */

function submitCurrent(text) {
  if (busy || !controller) return;
  busy = true;
  try {
    flash = null;
    const result = controller.submitAnswer(text);
    if (!result.ok) {
      flash = { kind: 'info', text: 'Não foi possível registar a resposta. Tenta novamente.' };
    }
    render();
  } finally {
    busy = false;
  }
}

function startSession() {
  flash = null;
  const result = controller.start();
  if (!result.started && result.reason === 'NO_CARDS') {
    flash = { kind: 'info', text: 'Não há cartões a rever agora.' };
  }
  render();
}

function finishSession() {
  flash = null;
  controller.finish();
  render();
}

function nextQuestion() {
  flash = null;
  controller.next();
  render();
}

function changeDirection(value) {
  pendingFocus = 'direction';
  flash = null;
  controller.setDirection(value);
  render();
}

function exportProgress() {
  let file;
  try {
    file = controller.exportData();
  } catch {
    flash = { kind: 'error', text: 'Não foi possível preparar a exportação.' };
    render();
    return;
  }
  const blob = new Blob([file.json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: file.filename, hidden: true });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  const count = file.payload.attempts.length;
  flash = {
    kind: 'ok',
    text: `Progresso exportado: ${count} ${count === 1 ? 'tentativa' : 'tentativas'} (${file.filename}).`,
  };
  render();
}

async function handleImportFile(event) {
  const input = event.currentTarget;
  const file = input.files && input.files[0];
  if (!file) return;
  let text;
  try {
    text = await file.text();
  } catch {
    flash = { kind: 'error', text: 'Não foi possível ler o ficheiro escolhido.' };
    render();
    return;
  }
  const result = controller.importData(text);
  if (result.ok) {
    const added = `${result.added} ${result.added === 1 ? 'tentativa nova' : 'tentativas novas'}`;
    const duplicates = `${result.duplicates} ${result.duplicates === 1 ? 'já existente' : 'já existentes'}`;
    const total = `${result.total} ${result.total === 1 ? 'tentativa' : 'tentativas'}`;
    flash = {
      kind: 'ok',
      text: `Progresso importado: ${added}, ${duplicates}. Total: ${total}.${result.saved ? '' : ' Atenção: não foi possível guardar no dispositivo.'}`,
    };
  } else {
    flash = {
      kind: 'error',
      text: 'Importação recusada. Os dados atuais não foram alterados.',
      details: result.errors.slice(0, 8).map((e) => (e.path ? `${e.path}: ${e.message}` : e.message)),
    };
  }
  render();
  input.value = '';
}

/* ---------------------------------------------------------------- ecrãs */

function renderTopbar(directionLabel, count) {
  return h(
    'div',
    { class: 'topbar' },
    h('span', { class: 'badge' }, directionLabel),
    h('span', { class: 'remaining' }, `${count} ${count === 1 ? 'cartão a rever' : 'cartões a rever'}`),
    h('button', { type: 'button', class: 'btn-link', onclick: finishSession }, 'Terminar sessão'),
  );
}

function renderDataTools() {
  const fileInput = h('input', {
    type: 'file',
    accept: '.json,application/json',
    class: 'visually-hidden',
    tabindex: '-1',
    'aria-hidden': 'true',
    onchange: handleImportFile,
  });
  return h(
    'section',
    { class: 'data-tools', 'aria-labelledby': 'data-title' },
    h('h3', { id: 'data-title' }, 'Cópia de segurança'),
    h(
      'p',
      { class: 'small' },
      'O progresso fica só neste dispositivo. Exporta um ficheiro JSON para o guardar ou passar para outro dispositivo.',
    ),
    h(
      'div',
      { class: 'actions' },
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: exportProgress }, 'Exportar progresso'),
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => fileInput.click() }, 'Importar progresso'),
    ),
    fileInput,
  );
}

function renderHome(view) {
  const frag = document.createDocumentFragment();
  frag.append(h('h2', { id: 'home-title' }, 'Pronto para rever?'));

  frag.append(
    h(
      'div',
      { class: 'due-card' },
      h(
        'p',
        { class: 'due-line' },
        h('strong', { class: 'due-number' }, String(view.dueCount)),
        h('span', {}, view.dueCount === 1 ? 'cartão a rever' : 'cartões a rever'),
      ),
      h('p', { class: 'due-direction' }, 'Direção: ', h('strong', {}, directionName(view.direction))),
    ),
  );
  if (view.dueCount === 0) {
    frag.append(
      h('p', { class: 'empty' }, 'Não há cartões a rever nesta direção agora. Escolhe outra direção ou volta mais tarde.'),
    );
  }

  const fieldset = h('fieldset', { class: 'direction-picker' }, h('legend', {}, 'Escolhe a direção'));
  const options = [
    [ALL_DIRECTIONS, 'Mista'],
    ['en-pt', 'EN → PT'],
    ['pt-en', 'PT → EN'],
  ];
  for (const [value, label] of options) {
    fieldset.append(
      h(
        'label',
        { class: 'chip' },
        h('input', {
          type: 'radio',
          name: 'direction',
          value,
          checked: view.direction === value,
          onchange: () => changeDirection(value),
        }),
        h('span', { class: 'chip-label' }, label),
        h('span', { class: 'chip-count' }, String(view.dueCounts[value] ?? 0)),
      ),
    );
  }
  frag.append(fieldset);

  frag.append(
    h(
      'button',
      { type: 'button', class: 'btn btn-primary btn-block', disabled: view.dueCount === 0, onclick: startSession },
      'Começar revisão',
    ),
  );

  frag.append(
    h(
      'p',
      { class: 'stats-line' },
      h('strong', {}, String(view.mastered)),
      ` de ${view.totalCards} cartões dominados. Um cartão fica dominado depois de 5 acertos seguidos (1, 3, 7, 14 e 30 dias).`,
    ),
  );
  frag.append(renderDataTools());
  return frag;
}

function renderQuestion(view) {
  const q = view.question;
  const frag = document.createDocumentFragment();
  frag.append(renderTopbar(q.directionLabel, view.session.remainingToAnswer));

  const input = h('input', {
    id: 'answer',
    name: 'answer',
    type: 'text',
    class: 'answer-input',
    value: view.draft,
    placeholder: q.direction === 'en-pt' ? 'Escreve em português…' : 'Escreve em inglês…',
    autocomplete: 'off',
    autocapitalize: 'none',
    autocorrect: 'off',
    spellcheck: 'false',
    enterkeyhint: 'done',
    maxlength: '200',
    'aria-describedby': 'answer-help',
    oninput: (event) => {
      controller.typeDraft(event.currentTarget.value);
      refreshWarning();
    },
  });

  const form = h('form', {
    class: 'answer-form',
    onsubmit: (event) => {
      event.preventDefault();
      submitCurrent(input.value);
    },
  });
  form.append(
    h('label', { class: 'field-label', for: 'answer' }, 'A tua resposta'),
    input,
    h(
      'div',
      { class: 'actions' },
      h('button', { type: 'submit', class: 'btn btn-primary' }, 'Responder'),
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => submitCurrent('') }, 'Não sei'),
    ),
  );

  const card = h(
    'article',
    { class: 'card', 'aria-labelledby': 'term' },
    h('p', { class: 'instruction' }, q.instruction),
    h('h2', { id: 'term', class: 'term', lang: q.termLang }, q.term),
    h('p', { class: 'hint', lang: q.hintLang }, h('span', { class: 'hint-label' }, 'Sentido: '), q.hint),
    form,
  );
  frag.append(card);
  frag.append(h('p', { class: 'key-tip', id: 'answer-help' }, 'Enter envia a resposta. O rascunho fica guardado.'));
  return { node: frag, input };
}

function renderFeedback(view) {
  const fb = view.feedback;
  const frag = document.createDocumentFragment();
  frag.append(renderTopbar(fb.directionLabel, view.session.remaining));

  const responseText = fb.response.trim() === '' ? 'Sem resposta' : `“${fb.response}”`;
  const panel = h(
    'section',
    { class: `feedback ${fb.correct ? 'is-correct' : 'is-wrong'}`, role: 'status', 'aria-live': 'polite' },
    h('p', { class: 'verdict' }, fb.correct ? 'Certo!' : 'Ainda não.'),
    h(
      'p',
      { class: 'answer-line' },
      h('span', { class: 'label' }, 'Resposta certa: '),
      h('strong', { lang: fb.answerLang }, fb.expected),
    ),
    h('p', { class: 'response-line' }, h('span', { class: 'label' }, 'A tua resposta: '), responseText),
    h('div', { class: 'explanation' }, h('p', { class: 'explanation-title' }, 'Porquê'), h('p', {}, fb.explanation)),
    h('p', { class: 'schedule' }, fb.dueLabel),
  );
  if (fb.master) {
    panel.append(
      h(
        'p',
        { class: 'master' },
        'Cartão dominado: cumpriu os cinco intervalos e continua a ser revisto a cada 30 dias.',
      ),
    );
  }
  frag.append(panel);

  const button = h(
    'button',
    { type: 'button', class: 'btn btn-primary btn-block', onclick: nextQuestion },
    view.session.remaining > 0 ? 'Continuar' : 'Ver resumo',
  );
  frag.append(button);
  return { node: frag, button };
}

function renderSummary(view) {
  const s = view.session;
  const frag = document.createDocumentFragment();
  frag.append(h('h2', {}, 'Sessão concluída'));
  const summaryText =
    s.answered === 0
      ? 'Não respondeste a nenhum cartão nesta sessão.'
      : `Respondeste a ${s.answered} ${s.answered === 1 ? 'cartão' : 'cartões'}: ${s.correct} ${s.correct === 1 ? 'certo' : 'certos'} e ${s.wrong} ${s.wrong === 1 ? 'errado' : 'errados'}.`;
  frag.append(
    h(
      'div',
      { class: 'summary-card' },
      h('p', { class: 'summary-big' }, summaryText),
      h('p', {}, `Direção: ${s.directionLabel}. Dominados: ${view.mastered} de ${view.totalCards} cartões.`),
    ),
  );
  const totalDue = view.dueCounts.all;
  frag.append(
    h(
      'p',
      { class: 'empty' },
      totalDue === 0
        ? 'Não há cartões a rever agora. Volta quando o próximo prazo vencer.'
        : `Há ${totalDue} ${totalDue === 1 ? 'cartão' : 'cartões'} a rever agora. Podes começar uma nova sessão.`,
    ),
  );
  frag.append(
    h(
      'div',
      { class: 'actions actions-stack' },
      h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: startSession }, 'Nova sessão'),
      h('button', { type: 'button', class: 'btn btn-secondary btn-block', onclick: finishSession }, 'Mudar direção'),
    ),
  );
  frag.append(renderDataTools());
  return frag;
}

function renderMissingCard() {
  return h(
    'section',
    { class: 'screen' },
    h('h2', {}, 'Cartão indisponível'),
    h('p', {}, 'A pergunta em curso já não existe neste baralho. Termina a sessão para continuares.'),
    h('button', { type: 'button', class: 'btn btn-primary btn-block', onclick: finishSession }, 'Terminar sessão'),
  );
}

/* ---------------------------------------------------------------- render */

function render() {
  const view = controller.getView();
  renderWarning(view.warning);
  main.replaceChildren();
  if (flash) main.append(renderFlash());

  let focusEl = null;
  if (view.screen === 'home') {
    main.append(renderHome(view));
  } else if (view.screen === 'question') {
    const built = renderQuestion(view);
    main.append(built.node);
    focusEl = built.input;
  } else if (view.screen === 'feedback') {
    const built = renderFeedback(view);
    main.append(built.node);
    focusEl = built.button;
  } else if (view.screen === 'summary') {
    main.append(renderSummary(view));
  } else {
    main.append(renderMissingCard(view));
  }

  if (pendingFocus === 'direction') {
    focusEl = main.querySelector('input[name="direction"]:checked');
  }
  pendingFocus = null;

  if (focusEl && typeof focusEl.focus === 'function') {
    focusEl.focus();
    if (focusEl.tagName === 'INPUT' && focusEl.type === 'text') {
      const end = focusEl.value.length;
      try {
        focusEl.setSelectionRange(end, end);
      } catch {
        /* alguns browsers não suportam setSelectionRange neste tipo */
      }
    }
  }
}

/* ---------------------------------------------------------------- arranque */

async function boot() {
  let raw;
  try {
    const response = await fetch(new URL('../data/demo-deck.json', import.meta.url));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    raw = await response.json();
  } catch {
    main.replaceChildren(
      h(
        'div',
        { class: 'flash flash-error', role: 'alert' },
        h('p', {}, 'Não foi possível carregar o baralho de demonstração. Abre a aplicação através do servidor local (node tools/serve.js).'),
      ),
    );
    return;
  }
  let deck;
  try {
    deck = buildDeck(raw.senses);
  } catch (error) {
    main.replaceChildren(
      h('div', { class: 'flash flash-error', role: 'alert' }, h('p', {}, `O baralho tem dados inválidos: ${error.message}`)),
    );
    return;
  }
  const storage = createStorage(detectBackend());
  controller = createController({ deck, storage });
  render();
}

boot();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(new URL('../sw.js', import.meta.url)).catch(() => {
      /* sem service worker a aplicação continua a funcionar quando aberta */
    });
  });
}
