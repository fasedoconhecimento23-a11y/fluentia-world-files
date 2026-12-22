// Demo web offline: mesma logica de formatos/migracao da app Android.
import { openState, inspectState } from '../bench-core/index.js';

const STORAGE_KEY = 'fluentia-bench-demo-web.raw';
const el = (id) => document.getElementById(id);

function selected(name) {
  return document.querySelector(`input[name="${name}"]:checked`).value;
}

function log(text) {
  const li = document.createElement('li');
  li.textContent = `${new Date().toLocaleTimeString('pt-PT')} — ${text}`;
  el('log').prepend(li);
}

function setBanner(text, kind = 'ok') {
  el('banner').textContent = text;
  el('banner').className = `banner${kind === 'ok' ? '' : ` ${kind}`}`;
}

function getRaw() {
  return window.localStorage.getItem(STORAGE_KEY);
}

function setRaw(value) {
  if (value === null) window.localStorage.removeItem(STORAGE_KEY);
  else window.localStorage.setItem(STORAGE_KEY, value);
}

function createBackend(fault) {
  return {
    readState: () => getRaw(),
    writeState: (text) => {
      if (fault === 'before-write') {
        const error = new Error('BENCH_FAULT_BEFORE_WRITE');
        error.code = 'BENCH_FAULT_BEFORE_WRITE';
        throw error;
      }
      setRaw(text);
      if (fault === 'after-write') {
        const error = new Error('BENCH_FAULT_AFTER_WRITE');
        error.code = 'BENCH_FAULT_AFTER_WRITE';
        throw error;
      }
    },
  };
}

function fillList(id, entries) {
  const node = el(id);
  node.replaceChildren();
  for (const [label, value] of entries) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
    node.append(dt, dd);
  }
}

function renderState(state) {
  const isV1 = state.schemaVersion === 1;
  const voice = state.voice || {};
  fillList('summary', [
    ['Formato', isV1 ? 'v1 (antigo)' : 'v2 (novo)'],
    ['Utilizador', state.userId],
    ['Níveis', isV1 ? Object.keys(state.progress.levels).length : state.progress.levels.length],
  ]);
  const levels = isV1
    ? Object.entries(state.progress.levels).map(([k, v]) => ({ level: Number(k), ...v })).sort((a, b) => a.level - b.level)
    : [...state.progress.levels].sort((a, b) => a.level - b.level);
  const container = el('levels');
  container.replaceChildren();
  for (const level of levels) {
    const row = document.createElement('div');
    row.className = 'level';
    row.textContent = `Nível ${level.level} · ${level.completed ? 'concluído' : 'em curso'} · ${level.bestScore} pts · ${'★'.repeat(level.stars)}${'☆'.repeat(Math.max(0, 3 - level.stars))} · ${level.attempts} tentativa(s)`;
    container.append(row);
  }
  el('favorites').textContent = `Favoritos: ${(state.favorites || []).join(', ') || 'nenhum'}`;
  const s = state.suspendedSession;
  fillList('session', s
    ? [['Sessão', s.sessionId], ['Nível', s.level], ['Pergunta', s.questionIndex], ['Resposta por enviar', s.pendingAnswer], ['Guardada em', s.savedAt]]
    : [['Sessão', 'nenhuma']]);
  fillList('voice', [
    ['Voz ativa', voice.enabled ? 'sim' : 'não'],
    ['Velocidade', voice.rate],
    ['Tom', voice.pitch],
    ['Idioma', isV1 ? voice.language : voice.locale],
  ]);
  if (!isV1 && state.migration) {
    fillList('summary', [
      ['Formato', 'v2 (novo)'],
      ['Utilizador', state.userId],
      ['Migração', `v${state.migration.fromVersion} → v2 · ${state.migration.count} vez(es) · ${state.migration.migrationId}`],
    ]);
  }
}

async function seedFixture(name) {
  const response = await fetch(`../fixtures/${name}`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  setRaw(await response.text());
  log(`Dados semeados: ${name}`);
  setBanner('Dados semeados. Escolha a versão e abra a app.', 'ok');
}

async function openApp() {
  const version = Number(selected('version'));
  const fault = selected('fault');
  const backend = createBackend(fault);
  const rawBefore = getRaw();
  const opened = openState({
    backend,
    appFormatVersion: version,
    createId: () => `mig-web-${Date.now().toString(36)}`,
  });
  log(`Abrir versão ${version === 1 ? 'A' : 'B'} (fault=${fault}) → ${opened.action}${opened.persisted === undefined ? '' : ` (persisted=${opened.persisted})`}`);
  if (opened.action === 'empty') {
    setBanner('Sem dados guardados. Semeie os dados de prova.', 'warn');
    return;
  }
  if (opened.action === 'blocked') {
    setBanner(`Bloqueado: ${opened.reason}. O ficheiro não foi alterado.`, 'bad');
    return;
  }
  if (opened.action === 'write-failed') {
    if (opened.persisted) {
      setBanner('Escrita falhou depois de guardar: o ficheiro v2 já está gravado. Reabra para confirmar que não migra outra vez.', 'warn');
      renderState(opened.state);
    } else {
      setBanner('Escrita falhou antes de guardar: o ficheiro antigo está intacto. Reabra para tentar de novo.', 'warn');
      renderState(JSON.parse(rawBefore));
    }
    return;
  }
  if (opened.action === 'migrated') setBanner('Migração v1 → v2 concluída e guardada uma vez.', 'ok');
  else if (opened.action === 'already-migrated') setBanner('Formato v2 já migrado; nada foi escrito nesta abertura.', 'ok');
  else if (opened.action === 'read-only') setBanner('Versão A: lê o formato v1 e não migra.', 'ok');
  renderState(opened.state);
}

el('seed').addEventListener('click', () => seedFixture('seed-v1.json').catch((e) => setBanner(e.message, 'bad')));
el('unknown').addEventListener('click', () => seedFixture('unknown-format-v99.json').catch((e) => setBanner(e.message, 'bad')));
el('open').addEventListener('click', () => openApp());

const existing = inspectState(getRaw());
if (existing.status === 'empty') {
  setBanner('Sem dados. Semeie os dados de prova v1 para começar.', 'warn');
} else if (existing.status === 'v1') {
  renderState(existing.state);
  setBanner('Estado v1 carregado do armazenamento do browser.', 'ok');
} else if (existing.status === 'v2') {
  renderState(existing.state);
  setBanner('Estado v2 carregado do armazenamento do browser.', 'ok');
} else {
  setBanner(`Estado ${existing.status} no armazenamento.`, 'warn');
}
