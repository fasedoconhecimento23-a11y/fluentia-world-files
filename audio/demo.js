/**
 * Interface da demonstração web de audição offline.
 * Liga o leitor (src/audio), o adaptador HTMLAudioElement e o controlador da demo.
 * Não há serviços externos, voz de sistema nem gravações alternativas.
 */
import { loadCatalog } from '../src/audio/catalog.js';
import { createAudioPlayer } from '../src/audio/player.js';
import { createWebAudioBackend } from '../src/audio/web-backend.js';
import { createDemoController, DEMO_POINTS_PER_CORRECT } from './demo-controller.js';

const CACHE_PREFIX = 'fluentia-audio-demo-';

const byId = (id) => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Elemento da demonstração em falta: #${id}`);
  return node;
};

const dom = {
  offlineBadge: byId('offline-badge'),
  catalogWarning: byId('catalog-warning'),
  loading: byId('loading'),
  exercise: byId('exercise'),
  progressText: byId('progress-text'),
  progressExtra: byId('progress-extra'),
  progressBar: byId('progress-bar'),
  hudAttempts: byId('hud-attempts'),
  hudCorrect: byId('hud-correct'),
  hudSkipped: byId('hud-skipped'),
  hudPoints: byId('hud-points'),
  flash: byId('flash'),
  qNumber: byId('q-number'),
  qRecording: byId('q-recording'),
  questionPrompt: byId('question-prompt'),
  audioBox: byId('audio-box'),
  audioStatus: byId('audio-status'),
  audioSub: byId('audio-sub'),
  btnListen: byId('btn-listen'),
  btnListenLabel: byId('btn-listen-label'),
  audioError: byId('audio-error'),
  audioErrorTitle: byId('audio-error-title'),
  audioErrorMessage: byId('audio-error-message'),
  optionsHint: byId('options-hint'),
  options: byId('options'),
  feedback: byId('feedback'),
  btnSkip: byId('btn-skip'),
  btnNext: byId('btn-next'),
  summary: byId('summary'),
};

let controller = null;
let renderedQuestionId = null;
let lastQuestionKey = null;
const optionButtons = new Map();

function prefersReducedMotion() {
  return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function makeElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/* ---------------------------------------------------------------- textos do estado do áudio */

function describeAudio(audio) {
  switch (audio.status) {
    case 'starting':
      return {
        status: 'A preparar o áudio…',
        sub: 'Ainda não conta como tentativa. As respostas ativam-se quando o áudio começar.',
        button: 'A preparar…',
      };
    case 'playing':
      return {
        status: 'A tocar…',
        sub: 'Ouça até ao fim ou escolha a resposta quando quiser.',
        button: 'A tocar…',
      };
    case 'ended':
      return {
        status: 'Áudio terminado.',
        sub: 'Pode ouvir novamente ou escolher uma resposta.',
        button: 'Ouvir novamente',
      };
    case 'error': {
      const hasRecording = Boolean(audio.recording);
      const recordingId = audio.recording?.id ?? audio.question?.recordingId ?? 'desconhecida';
      return {
        status: hasRecording ? 'O áudio não tocou.' : 'Sem gravação disponível.',
        sub:
          hasRecording || recordingId === 'desconhecida'
            ? 'Tente novamente ou salte a pergunta sem penalização.'
            : `A gravação «${recordingId}» não está no catálogo local. Salte a pergunta sem penalização.`,
        button: hasRecording ? 'Tentar novamente' : 'Ouvir',
      };
    }
    case 'ready':
    default:
      return {
        status: 'Pronto para ouvir.',
        sub: 'Toque em «Ouvir» para iniciar a gravação local.',
        button: 'Ouvir',
      };
  }
}

/* ---------------------------------------------------------------- opções de resposta */

function ensureOptions(question) {
  if (renderedQuestionId === question.id) return;
  renderedQuestionId = question.id;
  optionButtons.clear();
  dom.options.replaceChildren();
  question.options.forEach((option, position) => {
    const button = makeElement('button', 'option');
    button.type = 'button';
    button.dataset.optionId = option.id;
    button.dataset.locked = 'true';
    button.disabled = true;

    const index = makeElement('span', 'option-index', String.fromCharCode(65 + position));
    index.setAttribute('aria-hidden', 'true');
    const text = makeElement('span', 'option-text', option.text);
    const mark = makeElement('span', 'option-mark');
    mark.setAttribute('aria-hidden', 'true');
    button.append(index, text, mark);
    button.addEventListener('click', () => {
      if (controller) controller.answer(option.id);
    });

    dom.options.append(button);
    optionButtons.set(option.id, { button, mark, text: option.text });
  });
}

function updateOptions(view) {
  const inFeedback = view.phase === 'feedback' && view.feedback;
  const locked = view.phase === 'listening' && !view.canAnswer;
  for (const option of view.question.options) {
    const item = optionButtons.get(option.id);
    if (!item) continue;
    const { button, mark } = item;
    button.classList.remove('is-correct', 'is-wrong', 'is-dimmed');
    mark.textContent = '';
    button.dataset.optionId = option.id;

    if (inFeedback) {
      const isCorrect = option.id === view.feedback.correctOptionId;
      const isSelected = option.id === view.feedback.selectedOptionId;
      button.disabled = true;
      button.dataset.locked = 'false';
      if (isCorrect) {
        button.classList.add('is-correct');
        mark.textContent = '✓';
        button.setAttribute('aria-label', `${option.text} — resposta certa`);
      } else if (isSelected) {
        button.classList.add('is-wrong');
        mark.textContent = '✕';
        button.setAttribute('aria-label', `${option.text} — resposta escolhida, errada`);
      } else {
        button.classList.add('is-dimmed');
        button.setAttribute('aria-label', option.text);
      }
    } else {
      button.disabled = !view.canAnswer;
      button.dataset.locked = String(locked);
      button.setAttribute('aria-label', option.text);
    }
  }
}

/* ---------------------------------------------------------------- blocos principais */

function renderAudio(view) {
  const { audio } = view;
  dom.audioBox.dataset.status = audio.status;
  const copy = describeAudio(audio);
  dom.audioStatus.textContent = copy.status;
  dom.audioSub.textContent = copy.sub;
  dom.btnListenLabel.textContent = copy.button;
  dom.btnListen.disabled = !audio.canPlay;
  dom.btnListen.setAttribute('aria-label', copy.button);

  if (audio.error) {
    dom.audioError.hidden = false;
    dom.audioErrorTitle.textContent = audio.error.title ?? 'Não foi possível tocar o áudio';
    dom.audioErrorMessage.textContent = audio.error.message ?? 'Tente novamente ou salte a pergunta sem penalização.';
  } else {
    dom.audioError.hidden = true;
    dom.audioErrorTitle.textContent = '';
    dom.audioErrorMessage.textContent = '';
  }
}

function updateOptionsHint(view) {
  if (view.phase === 'feedback') {
    dom.optionsHint.hidden = true;
    dom.optionsHint.textContent = '';
    return;
  }
  dom.optionsHint.hidden = false;
  if (view.canAnswer) {
    dom.optionsHint.textContent = 'Escolha a descrição que ouviu.';
  } else if (view.audio.status === 'error') {
    dom.optionsHint.textContent = 'Sem áudio não é possível responder. Repita ou salte a pergunta sem penalização.';
  } else {
    dom.optionsHint.textContent = 'As respostas são ativadas depois de o áudio começar a tocar.';
  }
}

function renderFeedback(view) {
  if (view.phase !== 'feedback' || !view.feedback) {
    dom.feedback.hidden = true;
    dom.feedback.className = 'feedback';
    dom.feedback.replaceChildren();
    return;
  }
  const { isCorrect, correctOptionId, explanation } = view.feedback;
  dom.feedback.hidden = false;
  dom.feedback.className = `feedback ${isCorrect ? 'correct' : 'wrong'}`;
  const title = makeElement(
    'strong',
    '',
    isCorrect ? `Certo! +${DEMO_POINTS_PER_CORRECT} pontos` : 'Ainda não.',
  );
  const correctText = view.question.options.find((option) => option.id === correctOptionId)?.text ?? '';
  const detail = isCorrect
    ? explanation
    : `A resposta certa era «${correctText}». ${explanation}`.trim();
  const paragraph = makeElement('p', '', detail);
  dom.feedback.replaceChildren(title, paragraph);
}

function renderExercise(view) {
  dom.loading.hidden = true;
  dom.summary.hidden = true;
  dom.exercise.hidden = false;

  dom.progressText.textContent = `Pergunta ${view.index + 1} de ${view.total}`;
  dom.progressExtra.textContent = view.phase === 'feedback' ? 'Resposta registada' : 'Audição offline';
  dom.progressBar.style.width = `${((view.index + 1) / view.total) * 100}%`;

  dom.hudAttempts.textContent = String(view.attempts);
  dom.hudCorrect.textContent = String(view.correct);
  dom.hudSkipped.textContent = String(view.skipped);
  dom.hudPoints.textContent = String(view.points);

  const showFlash = Boolean(view.flash) && view.phase !== 'feedback';
  dom.flash.hidden = !showFlash;
  dom.flash.textContent = showFlash ? view.flash : '';

  const question = view.question;
  dom.qNumber.textContent = `Pergunta ${view.index + 1} de ${view.total}`;
  dom.qRecording.textContent = view.audio.recording?.title ?? 'Gravação local';
  dom.questionPrompt.textContent = question.prompt;

  ensureOptions(question);
  updateOptions(view);
  updateOptionsHint(view);
  renderAudio(view);
  renderFeedback(view);

  const listening = view.phase === 'listening';
  const feedback = view.phase === 'feedback';
  dom.btnSkip.hidden = !listening;
  dom.btnSkip.disabled = !listening;
  dom.btnNext.hidden = !feedback;
  dom.btnNext.disabled = !feedback;
  dom.btnNext.textContent = view.isLast ? 'Ver resumo' : 'Próxima pergunta';
}

function renderSummary(view) {
  dom.loading.hidden = true;
  dom.exercise.hidden = true;
  dom.summary.hidden = false;
  dom.summary.replaceChildren();

  const heading = makeElement('h2', '', 'Demonstração concluída');
  heading.tabIndex = -1;
  const allSkipped = view.skipped === view.total;
  const lead = makeElement(
    'p',
    'summary-lead',
    allSkipped
      ? 'Saltou todas as perguntas. Nenhuma tentativa gasta e nenhum ponto perdido.'
      : 'Ronda terminada. Estes pontos existem só nesta demonstração.',
  );

  const grid = makeElement('div', 'summary-grid');
  const stats = [
    ['Tentativas', view.attempts],
    ['Acertos', view.correct],
    ['Saltos', view.skipped],
    ['Pontos', view.points],
  ];
  for (const [label, value] of stats) {
    const item = makeElement('div', 'summary-stat');
    item.append(makeElement('span', '', label), makeElement('strong', '', String(value)));
    grid.append(item);
  }

  const skipText = view.skipped
    ? ` Saltou ${view.skipped} ${view.skipped === 1 ? 'pergunta' : 'perguntas'}; saltar não conta como acerto nem gasta tentativa.`
    : '';
  const message = makeElement(
    'p',
    'summary-message',
    allSkipped
      ? 'Saltar nunca conta como acerto. Pode recomeçar e ouvir os três sons locais quando quiser.'
      : `Cada resposta gasta uma tentativa e uma resposta certa vale ${DEMO_POINTS_PER_CORRECT} pontos. Repetir ou falhar o áudio nunca tira pontos nem gasta tentativas.${skipText}`,
  );

  const restart = makeElement('button', 'btn btn-primary', 'Recomeçar demonstração');
  restart.type = 'button';
  restart.addEventListener('click', () => {
    if (controller) controller.start();
  });

  dom.summary.append(heading, lead, grid, message, restart);
  heading.focus({ preventScroll: true });
}

function trackQuestionChange(view) {
  const key = view.phase === 'summary' ? 'summary' : view.question?.id ?? view.phase;
  const changed = lastQuestionKey !== null && key !== lastQuestionKey;
  lastQuestionKey = key;
  if (view.phase !== 'listening' || !changed) return;
  if (typeof dom.exercise.scrollIntoView === 'function') {
    dom.exercise.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }
  dom.btnListen.focus({ preventScroll: true });
}

function render(view) {
  if (!view || view.phase === 'idle') return;
  trackQuestionChange(view);
  if (view.phase === 'summary') {
    renderSummary(view);
    return;
  }
  renderExercise(view);
}

/* ---------------------------------------------------------------- offline (service worker) */

function setOfflineBadge(state, text, title) {
  dom.offlineBadge.dataset.state = state;
  dom.offlineBadge.textContent = text;
  if (title) dom.offlineBadge.title = title;
}

async function setupOffline() {
  if (!('serviceWorker' in navigator)) {
    setOfflineBadge(
      'unavailable',
      'Offline: não suportado',
      'Este browser não suporta service workers. O áudio local continua a funcionar, mas recarregar a página sem rede pode não ser possível.',
    );
    return;
  }
  try {
    await navigator.serviceWorker.register('./sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    if (!keys.some((key) => key.startsWith(CACHE_PREFIX))) {
      setOfflineBadge(
        'unavailable',
        'Offline: indisponível',
        'O service worker foi registado, mas a cópia local ainda não está pronta. Recarregue a página com rede.',
      );
      return;
    }
    setOfflineBadge(
      'ready',
      'Offline pronto',
      'A página, o catálogo, o leitor e os três sons estão guardados neste dispositivo. Pode recarregar sem rede.',
    );
  } catch (error) {
    console.warn('[demo] Service worker não registado:', error);
    setOfflineBadge(
      'unavailable',
      'Offline: indisponível',
      'O browser não registou o service worker (por exemplo, sem HTTPS ou em HTTP na rede local). O áudio local continua a tocar enquanto a página estiver aberta.',
    );
  }
}

/* ---------------------------------------------------------------- arranque */

function showCatalogWarning(errors) {
  const detail = errors?.[0]?.message ?? 'erro desconhecido';
  dom.catalogWarning.hidden = false;
  dom.catalogWarning.textContent = `Não foi possível carregar o catálogo local de áudio. A demonstração abre em modo seguro: pode saltar as perguntas sem penalização. Detalhe: ${detail}`;
}

function showFatalStartupError(error) {
  console.error('[demo] Falha ao iniciar a demonstração:', error);
  dom.loading.replaceChildren();
  const text = makeElement('p', '', 'Não foi possível iniciar a demonstração. Recarregue a página para tentar novamente.');
  const button = makeElement('button', 'btn btn-primary', 'Recarregar');
  button.type = 'button';
  button.addEventListener('click', () => globalThis.location.reload());
  dom.loading.append(text, button);
}

function wireControls() {
  dom.btnListen.addEventListener('click', () => {
    if (controller) controller.listen();
  });
  dom.btnSkip.addEventListener('click', () => {
    if (controller) controller.skip();
  });
  dom.btnNext.addEventListener('click', () => {
    if (controller) controller.next();
  });
}

async function init() {
  wireControls();
  const catalogUrl = new URL('./catalog.json', import.meta.url).href;
  const baseUrl = new URL('./', catalogUrl).href;
  const loaded = await loadCatalog(catalogUrl, {
    fetchImpl: (url, options) => globalThis.fetch(url, options),
    baseUrl,
  });
  if (!loaded.ok) showCatalogWarning(loaded.errors);

  const backend = createWebAudioBackend({
    fetchImpl: (url, options) => globalThis.fetch(url, options),
  });
  const player = createAudioPlayer({ catalog: loaded.catalog, backend });
  controller = createDemoController({ player });
  controller.subscribe(render);
  controller.start();
  setupOffline();
}

init().catch(showFatalStartupError);
