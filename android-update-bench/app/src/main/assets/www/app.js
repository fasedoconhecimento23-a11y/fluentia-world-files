// Interface WebView da bancada. Mostra o estado, corre a migracao (na versao B)
// e nunca escreve quando o formato e desconhecido ou o JSON esta corrompido.
import { openState } from '../core/index.js';

const native = window.FluentiaBenchNative;
const el = (id) => document.getElementById(id);

function setText(id, text) {
  const node = el(id);
  if (node) node.textContent = text;
}

function fillDefinitionList(id, entries) {
  const node = el(id);
  if (!node) return;
  node.replaceChildren();
  for (const [label, value] of entries) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value === null || value === undefined || value === '' ? '—' : String(value);
    node.append(dt, dd);
  }
}

function setBanner(text, kind = 'ok') {
  const banner = el('banner');
  banner.textContent = text;
  banner.className = `banner${kind === 'ok' ? '' : ` ${kind}`}`;
}

async function loadVersion() {
  const response = await fetch('../bench/version.json', { cache: 'no-store' });
  if (!response.ok) throw new Error(`version.json: HTTP ${response.status}`);
  return response.json();
}

function renderLevels(state) {
  const container = el('levels');
  container.replaceChildren();
  const levels = state.schemaVersion === 1
    ? Object.entries(state.progress.levels)
        .map(([key, level]) => ({ level: Number(key), ...level }))
        .sort((a, b) => a.level - b.level)
    : [...state.progress.levels].sort((a, b) => a.level - b.level);
  if (levels.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'text';
    empty.textContent = 'Sem níveis guardados.';
    container.append(empty);
    return;
  }
  for (const level of levels) {
    const row = document.createElement('div');
    row.className = 'level';

    const name = document.createElement('strong');
    name.textContent = `Nível ${level.level}`;

    const status = document.createElement('span');
    status.className = level.completed ? 'done' : 'open';
    status.textContent = level.completed ? 'Concluído' : 'Em curso';

    const score = document.createElement('span');
    score.textContent = `${level.bestScore} pts`;

    const stars = document.createElement('span');
    stars.className = 'stars';
    stars.textContent = '★'.repeat(level.stars) + '☆'.repeat(Math.max(0, 3 - level.stars));

    const attempts = document.createElement('span');
    attempts.className = 'open';
    attempts.textContent = `${level.attempts} tentativa(s)`;

    row.append(name, status, score, stars, attempts);
    container.append(row);
  }
}

function renderState(state) {
  const isV1 = state.schemaVersion === 1;
  const voice = state.voice || {};
  fillDefinitionList('summary', [
    ['Formato', isV1 ? 'v1 (antigo)' : 'v2 (novo)'],
    ['Utilizador', state.userId],
    ['Níveis guardados', isV1 ? Object.keys(state.progress.levels).length : state.progress.levels.length],
  ]);
  renderLevels(state);
  setText('favorites', (state.favorites || []).length ? state.favorites.join(', ') : 'Sem favoritos.');
  const session = state.suspendedSession;
  fillDefinitionList('session', session
    ? [
        ['Sessão', session.sessionId],
        ['Nível', session.level],
        ['Pergunta', session.questionIndex],
        ['Resposta por enviar', session.pendingAnswer],
        ['Guardada em', session.savedAt],
      ]
    : [['Sessão', 'Nenhuma sessão suspensa']]);
  fillDefinitionList('voice', [
    ['Ativa', voice.enabled ? 'sim' : 'não'],
    ['Velocidade', voice.rate],
    ['Tom', voice.pitch],
    ['Idioma', isV1 ? voice.language : voice.locale],
  ]);
  if (!isV1 && state.migration) {
    el('migration-card').hidden = false;
    fillDefinitionList('migration', [
      ['De', `v${state.migration.fromVersion}`],
      ['Aplicada em', state.migration.appliedAt],
      ['ID', state.migration.migrationId],
      ['Vezes aplicada', state.migration.count],
    ]);
  } else {
    el('migration-card').hidden = true;
  }
}

async function start() {
  const version = await loadVersion();
  const info = JSON.parse(native.getAppInfo());
  setText('app-title', version.label);
  setText('app-meta', `Pacote ${info.packageName} · versionCode ${info.versionCode} · ${info.versionName}`);

  const backend = {
    readState: () => native.readState(),
    writeState: (text) => native.writeState(text),
  };
  const raw = backend.readState();
  const opened = openState({
    backend,
    appFormatVersion: version.formatVersion,
    createId: () => `mig-${Date.now().toString(36)}`,
  });

  const seedButton = el('seed');
  seedButton.hidden = true;

  if (opened.action === 'empty') {
    setBanner('Sem dados guardados. Use o ponto de teste para semear ou crie dados de prova.', 'warn');
    fillDefinitionList('summary', [['Formato', 'sem dados']]);
    setText('favorites', '—');
    fillDefinitionList('session', [['Sessão', '—']]);
    fillDefinitionList('voice', [['Idioma', '—']]);
    el('levels').replaceChildren();
    el('migration-card').hidden = true;
    seedButton.hidden = false;
    return;
  }
  if (opened.action === 'blocked') {
    const schema = opened.status === 'unsupported' ? `schemaVersion ${JSON.stringify(opened.schemaVersion)}` : 'JSON inválido ou formato inválido';
    setBanner(`Formato desconhecido ou ilegível (${schema}). Nada foi alterado nem apagado.`, 'bad');
    fillDefinitionList('summary', [['Formato', 'bloqueado'], ['Motivo', opened.reason]]);
    setText('favorites', '—');
    fillDefinitionList('session', [['Sessão', '—']]);
    fillDefinitionList('voice', [['Idioma', '—']]);
    el('levels').replaceChildren();
    el('migration-card').hidden = true;
    return;
  }
  if (opened.action === 'write-failed') {
    if (opened.persisted) {
      setBanner('A escrita falhou depois de guardar. O ficheiro novo (v2) já está no disco. Reabra a app para confirmar que não migra outra vez.', 'warn');
      renderState(opened.state);
    } else {
      setBanner('Não foi possível guardar a versão nova (falha antes de guardar). O ficheiro antigo (v1) ficou intacto. Reabra para tentar de novo.', 'warn');
      renderState(JSON.parse(raw));
    }
    return;
  }
  if (opened.action === 'migrated') {
    setBanner('Migração v1 → v2 concluída e guardada uma vez. Progresso, favoritos, sessão suspensa e voz preservados.', 'ok');
    renderState(opened.state);
    return;
  }
  if (opened.action === 'already-migrated') {
    setBanner('Formato novo (v2) já migrado. Nada foi escrito nesta abertura.', 'ok');
    renderState(opened.state);
    return;
  }
  if (opened.action === 'read-only') {
    setBanner('Formato antigo (v1). Esta versão A só lê; a migração é feita pela versão B.', 'ok');
    renderState(opened.state);
    return;
  }
  setBanner('Estado inesperado.', 'bad');
}

el('reload').addEventListener('click', () => window.location.reload());
el('seed').addEventListener('click', async () => {
  try {
    const response = await fetch('../seed-v1.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`seed-v1.json: HTTP ${response.status}`);
    const text = await response.text();
    native.writeState(text);
    window.location.reload();
  } catch (error) {
    setBanner(`Não foi possível criar os dados de prova: ${error.message}`, 'bad');
  }
});

start().catch((error) => {
  setBanner(`Erro ao abrir a bancada: ${error.message}`, 'bad');
});
