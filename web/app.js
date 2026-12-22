import { createController } from './controller.js';
import { buildDeck } from '../src/engine.js';

async function init() {
  const response = await fetch('../data/demo-deck.json');
  const data = await response.json();
  const deck = buildDeck(data.senses);
  const controller = createController({ deck });

  const app = document.getElementById('app');
  function render() {
    const view = controller.getView();
    app.innerHTML = `<div class="screen ${view.screen}">
      <h1>FLUENTIA WORLD</h1>
      <p>Direção: ${view.direction}</p>
      <p>Cartões a rever: ${view.dueCount}</p>
      <p>Dominados: ${view.mastered}/${view.totalCards}</p>
      ${view.warning ? `<p class="warning">${view.warning}</p>` : ''}
      ${view.screen === 'home' ? `<button onclick="window._start()">Começar</button>` : ''}
      ${view.screen === 'question' && view.question ? `
        <div class="question">
          <p>${view.question.term}</p>
          <p class="hint">${view.question.hint}</p>
          <input id="answer" type="text" value="${view.draft}" />
          <button onclick="window._submit()">Responder</button>
        </div>
      ` : ''}
      ${view.screen === 'feedback' && view.feedback ? `
        <div class="feedback ${view.feedback.correct ? 'correct' : 'wrong'}">
          <p>${view.feedback.correct ? 'Certo!' : 'Ainda não.'}</p>
          <p>Resposta: ${view.feedback.expected}</p>
          <p>${view.feedback.explanation}</p>
          <button onclick="window._next()">Continuar</button>
        </div>
      ` : ''}
      ${view.screen === 'summary' ? `
        <div class="summary">
          <p>Respondidos: ${view.session?.answered ?? 0}</p>
          <p>Certos: ${view.session?.correct ?? 0}</p>
          <button onclick="window._finish()">Voltar ao início</button>
        </div>
      ` : ''}
    </div>`;
  }

  window._start = () => { controller.start(); render(); };
  window._submit = () => {
    const input = document.getElementById('answer');
    controller.submitAnswer(input?.value ?? '');
    render();
  };
  window._next = () => { controller.next(); render(); };
  window._finish = () => { controller.finish(); render(); };

  render();
}

init();
