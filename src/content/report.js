/**
 * Relatório HTML offline do validador de conteúdos.
 * Documento autocontido: CSS e JavaScript inline, sem recursos externos.
 */
import {
  BATCH_CARD,
  CONTENT_FORMAT,
  CONTENT_FORMAT_VERSION,
  DIRECTION_LABELS,
  NATURALNESS_DISCLAIMER,
  SEVERITIES,
  isPlainObject,
  validateBatch,
} from './validator.js';
import { compareBatches } from './compare.js';

const SEVERITY_LABELS = { bloqueio: 'Bloqueio', aviso: 'Aviso' };
const SOURCE_LABELS = { validacao: 'Validação', comparacao: 'Comparação' };

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function directionLabel(direction) {
  return DIRECTION_LABELS[direction] ?? DIRECTION_LABELS.lote;
}

function formatValue(value) {
  if (value === null || value === undefined) return '—';
  if (Array.isArray(value)) return value.length === 0 ? '[]' : value.map((v) => (typeof v === 'string' ? `«${v}»` : JSON.stringify(v))).join(', ');
  if (typeof value === 'string') return `«${value}»`;
  return JSON.stringify(value);
}

function countLabel(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** Prepara os dados do relatório (validação + comparação opcional). */
export function buildReportData({ batch, base = null }) {
  const validation = validateBatch(batch, { distributed: base ?? undefined });
  const comparison = base ? compareBatches(base, batch) : null;
  const findings = [
    ...validation.findings.map((f) => ({ ...f, source: 'validacao' })),
    ...(comparison ? comparison.findings.map((f) => ({ ...f, source: 'comparacao' })) : []),
  ];
  const blockers = findings.filter((f) => f.severity === 'bloqueio').length;
  const warnings = findings.filter((f) => f.severity === 'aviso').length;

  const actualDirections = { 'en-pt': 0, 'pt-en': 0 };
  if (isPlainObject(batch) && Array.isArray(batch.questions)) {
    for (const q of batch.questions) {
      if (isPlainObject(q) && Object.hasOwn(actualDirections, q.direction)) actualDirections[q.direction] += 1;
    }
  }

  return {
    batch,
    base,
    validation,
    comparison,
    findings,
    counts: {
      blockers,
      warnings,
      validationBlockers: validation.counts.blockers,
      validationWarnings: validation.counts.warnings,
      comparisonBlockers: comparison ? comparison.blockers.length : 0,
      comparisonWarnings: comparison ? comparison.warnings.length : 0,
    },
    actualDirections,
  };
}

function badgeFor(finding) {
  const severity = SEVERITIES.includes(finding.severity) ? finding.severity : 'bloqueio';
  return `<span class="badge badge-${severity}">${escapeHtml(SEVERITY_LABELS[severity] ?? severity)}</span>`;
}

function directionBadge(direction) {
  const key = direction === 'en-pt' || direction === 'pt-en' ? direction : 'lote';
  return `<span class="badge badge-dir badge-dir-${key}">${escapeHtml(directionLabel(key))}</span>`;
}

function renderFindingRows(findings) {
  if (findings.length === 0) {
    return '<tr><td colspan="6" class="empty-cell">Sem bloqueios nem avisos.</td></tr>';
  }
  return findings
    .map((f) => {
      const search = `${f.code} ${f.cardId} ${f.field} ${f.reason} ${SEVERITY_LABELS[f.severity]} ${SOURCE_LABELS[f.source]} ${directionLabel(f.direction)}`.toLowerCase();
      let change = '';
      if (f.before !== undefined || f.after !== undefined) {
        change = `<div class="change"><span class="change-label">Antes</span> <code>${escapeHtml(formatValue(f.before))}</code> <span class="arrow">→</span> <span class="change-label">Depois</span> <code>${escapeHtml(formatValue(f.after))}</code></div>`;
      }
      return `<tr class="finding-row" data-severity="${escapeHtml(f.severity)}" data-direction="${escapeHtml(f.direction)}" data-source="${escapeHtml(f.source)}" data-search="${escapeHtml(search)}">
  <td data-label="Gravidade">${badgeFor(f)}</td>
  <td data-label="Origem"><span class="source source-${escapeHtml(f.source)}">${escapeHtml(SOURCE_LABELS[f.source] ?? f.source)}</span></td>
  <td data-label="Cartão"><code class="card-id">${escapeHtml(f.cardId)}</code></td>
  <td data-label="Campo"><code class="field">${escapeHtml(f.field)}</code><div class="code-small">${escapeHtml(f.code)}</div></td>
  <td data-label="Direção">${directionBadge(f.direction)}</td>
  <td data-label="Motivo"><div class="reason">${escapeHtml(f.reason)}</div>${change}</td>
</tr>`;
    })
    .join('\n');
}

function renderComparison(comparison, base, batch) {
  if (!comparison) {
    return `<section class="panel" id="comparacao">
  <h2>Comparação entre lotes</h2>
  <p class="muted">Não foi indicado um lote anterior. Use <code>--base &lt;lote-anterior.json&gt;</code> para comparar.</p>
</section>`;
  }

  const { summary, added, removed, changed, renamed } = comparison;
  const changedRows = changed.flatMap((entry) =>
    entry.fields.map((change, index) => `<tr>
  <td>${index === 0 ? `<code>${escapeHtml(entry.id)}</code><div class="code-small">${escapeHtml(entry.senseId)}</div>` : ''}</td>
  <td>${index === 0 ? directionBadge(entry.direction) : ''}</td>
  <td><code class="field">${escapeHtml(change.field)}</code></td>
  <td><code class="value-before">${escapeHtml(formatValue(change.before))}</code></td>
  <td><code class="value-after">${escapeHtml(formatValue(change.after))}</code></td>
</tr>`),
  ).join('\n');

  const addedList = added.length === 0
    ? '<li class="muted">Nenhum cartão acrescentado.</li>'
    : added.map((c) => `<li><code>${escapeHtml(c.id)}</code> ${directionBadge(c.direction)} <span class="muted">aceção ${escapeHtml(c.senseId)}</span></li>`).join('\n');
  const removedList = removed.length === 0
    ? '<li class="muted">Nenhum cartão retirado.</li>'
    : removed.map((c) => `<li><code>${escapeHtml(c.id)}</code> ${directionBadge(c.direction)} <span class="muted">aceção ${escapeHtml(c.senseId)}</span>${c.replacedBy ? ` <span class="rename-note">→ provável novo ID <code>${escapeHtml(c.replacedBy)}</code></span>` : ''}</li>`).join('\n');

  const renamedNote = renamed.length === 0
    ? ''
    : `<p class="callout-inline"><strong>${countLabel(renamed.length, 'ID perdido com provável substituição', 'IDs perdidos com provável substituição')}:</strong> ${renamed.map((r) => `<code>${escapeHtml(r.from)}</code> → <code>${escapeHtml(r.to)}</code>`).join(' · ')}. O progresso existente está associado ao ID antigo.</p>`;

  return `<section class="panel" id="comparacao">
  <div class="section-head">
    <div>
      <h2>Comparação entre lotes</h2>
      <p class="muted">Lote anterior <code>${escapeHtml(base.batchId ?? '(sem batchId)')}</code> → lote novo <code>${escapeHtml(batch.batchId ?? '(sem batchId)')}</code>. Os ficheiros originais não são alterados.</p>
    </div>
  </div>
  <div class="mini-stats">
    <div class="mini-stat mini-added"><strong>${summary.added}</strong><span>acrescentados</span></div>
    <div class="mini-stat mini-changed"><strong>${summary.changed}</strong><span>alterados</span></div>
    <div class="mini-stat mini-removed"><strong>${summary.removed}</strong><span>retirados</span></div>
    <div class="mini-stat"><strong>${summary.unchanged}</strong><span>sem alterações</span></div>
  </div>
  ${renamedNote}
  <div class="compare-grid">
    <div class="compare-box">
      <h3>Acrescentados <span class="pill pill-added">${added.length}</span></h3>
      <ul class="change-list">${addedList}</ul>
    </div>
    <div class="compare-box">
      <h3>Retirados <span class="pill pill-removed">${removed.length}</span></h3>
      <ul class="change-list">${removedList}</ul>
    </div>
  </div>
  <h3>Cartões alterados <span class="pill pill-changed">${changed.length}</span></h3>
  ${changed.length === 0
    ? '<p class="muted">Nenhum cartão comum foi alterado.</p>'
    : `<div class="table-wrap"><table class="data-table compare-table">
  <thead><tr><th>Cartão</th><th>Direção</th><th>Campo</th><th>Antes</th><th>Depois</th></tr></thead>
  <tbody>${changedRows}</tbody>
</table></div>`}
  <p class="muted small">Mudanças nas respostas aceites e nos IDs com risco para o progresso aparecem destacadas na tabela de bloqueios e avisos.</p>
</section>`;
}

function renderCards(data) {
  const batch = data.batch;
  const questions = isPlainObject(batch) && Array.isArray(batch.questions) ? batch.questions : [];
  const examples = new Map();
  if (isPlainObject(batch) && Array.isArray(batch.examples)) {
    for (const ex of batch.examples) {
      if (isPlainObject(ex) && typeof ex.id === 'string' && !examples.has(ex.id)) examples.set(ex.id, ex);
    }
  }

  const rows = questions.map((q) => {
    if (!isPlainObject(q)) {
      return '<tr><td colspan="6" class="empty-cell">Registo de cartão inválido.</td></tr>';
    }
    const id = typeof q.id === 'string' ? q.id : BATCH_CARD;
    const related = data.findings.filter((f) => f.cardId === id);
    const blockers = related.filter((f) => f.severity === 'bloqueio').length;
    const warnings = related.filter((f) => f.severity === 'aviso').length;
    const status = [
      blockers > 0 ? `<span class="badge badge-bloqueio">${countLabel(blockers, 'bloqueio', 'bloqueios')}</span>` : '',
      warnings > 0 ? `<span class="badge badge-aviso">${countLabel(warnings, 'aviso', 'avisos')}</span>` : '',
      blockers === 0 && warnings === 0 ? '<span class="badge badge-ok">sem achados</span>' : '',
    ].filter(Boolean).join(' ');
    const accepted = Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : [];
    const refs = Array.isArray(q.exampleIds) ? q.exampleIds : [];
    const firstRef = typeof refs[0] === 'string' ? refs[0] : null;
    const firstExample = firstRef ? examples.get(firstRef) : null;
    const exampleCell = firstRef
      ? `<code>${escapeHtml(firstRef)}</code>${firstExample ? `<div class="example-text">${escapeHtml(firstExample.en ?? '')}</div>` : '<div class="example-text missing">referência inexistente</div>'}`
      : '<span class="missing">sem exemplo</span>';
    const direction = q.direction === 'en-pt' || q.direction === 'pt-en' ? q.direction : 'lote';
    return `<tr data-card-id="${escapeHtml(id)}">
  <td data-label="Cartão"><code class="card-id">${escapeHtml(id)}</code><div class="code-small">aceção: ${escapeHtml(q.senseId ?? '—')}</div></td>
  <td data-label="Direção">${directionBadge(direction)}</td>
  <td data-label="Pergunta"><div class="prompt-text">${escapeHtml(q.prompt ?? '—')}</div></td>
  <td data-label="Respostas aceites"><div class="answers">${accepted.length ? accepted.map((a) => `<span class="answer-chip">${escapeHtml(a)}</span>`).join(' ') : '<span class="missing">nenhuma</span>'}</div></td>
  <td data-label="1.º exemplo">${exampleCell}</td>
  <td data-label="Estado">${status}</td>
</tr>`;
  }).join('\n');

  return `<section class="panel" id="cartoes">
  <div class="section-head">
    <div>
      <h2>Cartões do lote <span class="pill">${questions.length}</span></h2>
      <p class="muted">Cada pergunta é um cartão. O primeiro exemplo de cada cartão é o que deve aparecer depois do acerto. Os estados contam achados da validação e da comparação.</p>
    </div>
  </div>
  ${questions.length === 0
    ? '<p class="muted">O lote não tem cartões para mostrar.</p>'
    : `<div class="table-wrap"><table class="data-table cards-table">
  <thead><tr><th>Cartão</th><th>Direção</th><th>Pergunta</th><th>Respostas aceites</th><th>1.º exemplo</th><th>Estado</th></tr></thead>
  <tbody>${rows}</tbody>
</table></div>`}
</section>`;
}

/** Renderiza o documento HTML completo a partir dos dados preparados. */
export function renderReportHtml(data, { generatedAt = new Date().toISOString() } = {}) {
  const { batch, validation, comparison, findings, counts } = data;
  const title = isPlainObject(batch) && typeof batch.title === 'string' && batch.title.trim()
    ? batch.title
    : 'Relatório de conteúdos';
  const batchId = isPlainObject(batch) && batch.batchId ? String(batch.batchId) : '(sem batchId)';
  const statusText = counts.blockers > 0
    ? `${countLabel(counts.blockers, 'bloqueio', 'bloqueios')} · requer correção`
    : 'Sem bloqueios automáticos · revisão humana pendente';
  const statusClass = counts.blockers > 0 ? 'status-blocked' : 'status-review';
  const stats = validation.stats;
  const totalCards = Array.isArray(batch?.questions) ? batch.questions.length : stats.questions;
  const directionOptions = [
    ['all', 'Todas as direções'],
    ['en-pt', 'EN → PT'],
    ['pt-en', 'PT → EN'],
    ['lote', 'Lote inteiro'],
  ];
  const severityOptions = [
    ['all', 'Todas as gravidades'],
    ['bloqueio', 'Só bloqueios'],
    ['aviso', 'Só avisos'],
  ];
  const sourceOptions = [
    ['all', 'Todas as origens'],
    ['validacao', 'Validação'],
    ['comparacao', 'Comparação'],
  ];
  const optionsHtml = (list) => list.map(([value, label]) => `<option value="${value}">${escapeHtml(label)}</option>`).join('');

  return `<!doctype html>
<html lang="pt-PT">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(title)} — Relatório de conteúdos</title>
<style>
:root{--bg:#f4f1ea;--panel:#fffdf8;--ink:#1c2a29;--muted:#5c6967;--line:#dcd6c8;--teal:#123b3a;--teal-soft:#e4efec;--red:#9b2c1c;--red-bg:#fde9e4;--amber:#825100;--amber-bg:#fff1d6;--green:#1d5b43;--green-bg:#e2f3e8;--blue:#274b73;--blue-bg:#e7eff8;--shadow:0 1px 2px rgba(28,42,41,.06),0 8px 24px rgba(28,42,41,.05);--radius:14px;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;--sans:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--serif:Georgia,"Times New Roman",serif}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 var(--sans);-webkit-font-smoothing:antialiased}
[hidden]{display:none!important}
code{font-family:var(--mono);font-size:.86em}
a{color:var(--teal)}
.wrap{max-width:1240px;margin:0 auto;padding:0 24px}
.hero{background:linear-gradient(160deg,#0f3231 0%,#164744 70%,#1d5450 100%);color:#f7f3e8;padding:34px 0 30px}
.hero .wrap{display:flex;flex-direction:column;gap:14px}
.brand{font-size:11px;letter-spacing:.18em;text-transform:uppercase;font-weight:700;color:#a9d6cd}
.hero h1{font:700 clamp(26px,3.6vw,40px)/1.15 var(--serif);margin:0;max-width:900px;letter-spacing:-.01em}
.hero-meta{display:flex;flex-wrap:wrap;gap:8px 18px;color:#cfe6df;font-size:13px}
.hero-meta code{color:#fff3d6}
.hero-row{display:flex;flex-wrap:wrap;align-items:center;gap:12px;justify-content:space-between}
.status-pill{display:inline-flex;align-items:center;gap:8px;font-weight:650;font-size:13px;padding:8px 13px;border-radius:999px;white-space:nowrap}
.status-blocked{background:#ffe0d8;color:#7a1f11}
.status-review{background:#fff0cd;color:#6f4700}
.topnav{background:#0c2827;border-top:1px solid rgba(255,255,255,.08);font-size:13px}
.topnav .wrap{display:flex;gap:4px;flex-wrap:wrap;padding-top:6px;padding-bottom:6px}
.topnav a{color:#cfe6df;text-decoration:none;padding:6px 10px;border-radius:8px}
.topnav a:hover,.topnav a:focus-visible{background:rgba(255,255,255,.1);color:#fff}
main{padding:26px 0 48px;display:flex;flex-direction:column;gap:20px}
.disclaimer{background:#fff6df;border:1px solid #ead39a;border-left:5px solid #c98a12;border-radius:12px;padding:15px 18px;display:flex;gap:13px;align-items:flex-start;color:#4d3508;font-size:14px}
.disclaimer .mark{flex:0 0 auto;width:24px;height:24px;border-radius:50%;background:#c98a12;color:#fff;display:grid;place-items:center;font-weight:800;font-family:var(--serif);margin-top:1px}
.disclaimer strong{display:block;color:#3d2a05;margin-bottom:2px}
.summary-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px}
.summary-card{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:16px 17px;box-shadow:var(--shadow);min-width:0}
.summary-card .label{font-size:11px;text-transform:uppercase;letter-spacing:.1em;color:var(--muted);font-weight:700}
.summary-card .value{font:700 32px/1.1 var(--serif);margin:7px 0 4px;color:var(--teal)}
.summary-card .sub{font-size:12px;color:var(--muted)}
.summary-card.is-blockers .value{color:var(--red)}
.summary-card.is-warnings .value{color:var(--amber)}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);padding:22px 24px;min-width:0}
.panel h2{font:700 24px/1.2 var(--serif);margin:0 0 4px;color:var(--teal)}
.panel h3{font:700 15px/1.3 var(--sans);margin:18px 0 8px;color:var(--teal)}
.section-head{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;margin-bottom:12px}
.muted{color:var(--muted)}
.small{font-size:12.5px}
p{margin:.35em 0 .8em}
.filters{display:grid;grid-template-columns:repeat(3,minmax(150px,210px)) minmax(200px,1fr);gap:12px;align-items:end;padding:14px;background:#f8f4ea;border:1px solid var(--line);border-radius:12px;margin:4px 0 12px}
.field-group{display:flex;flex-direction:column;gap:5px;min-width:0}
.field-group label{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
select,input[type="search"]{font:inherit;font-size:14px;color:var(--ink);background:#fff;border:1px solid #c9c2b2;border-radius:9px;padding:9px 11px;min-height:40px;width:100%}
select:focus-visible,input[type="search"]:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid #2f9589;outline-offset:2px}
.filter-status{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin:0 0 10px;font-size:13px;color:var(--muted)}
.filter-status strong{color:var(--ink)}
.btn-reset{font:inherit;font-size:13px;background:transparent;border:1px solid #c9c2b2;border-radius:8px;padding:5px 10px;cursor:pointer;color:var(--teal)}
.btn-reset:hover{background:#f0ece2}
.table-wrap{overflow-x:auto;border:1px solid var(--line);border-radius:11px;background:#fff}
table{width:100%;border-collapse:collapse;font-size:13.5px}
th{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);text-align:left;padding:10px 12px;background:#f7f3e9;border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:11px 12px;border-bottom:1px solid #ece7dc;vertical-align:top}
tbody tr:last-child td{border-bottom:0}
tbody tr:hover td{background:#fcfaf4}
.badge{display:inline-flex;align-items:center;border-radius:999px;font-size:11.5px;font-weight:700;padding:3px 9px;line-height:1.35;white-space:nowrap}
.badge-bloqueio{background:var(--red-bg);color:var(--red)}
.badge-aviso{background:var(--amber-bg);color:var(--amber)}
.badge-ok{background:var(--green-bg);color:var(--green)}
.badge-dir{font-weight:650;background:#eef0ea;color:#39423f;border:1px solid #dfe3da}
.badge-dir-en-pt{background:var(--teal-soft);color:#15514a;border-color:#c7e0da}
.badge-dir-pt-en{background:var(--blue-bg);color:var(--blue);border-color:#cddcee}
.badge-dir-lote{background:#f0ede5;color:#5d5748}
.card-id{font-weight:650;color:#173b3a;overflow-wrap:anywhere}
.field{color:#4b3a6b;overflow-wrap:anywhere}
.code-small{font-size:11px;color:var(--muted);font-family:var(--mono);margin-top:3px;overflow-wrap:anywhere}
.source{font-size:12px;font-weight:650}
.source-validacao{color:#15514a}
.source-comparacao{color:#7a4a00}
.reason{max-width:640px}
.change{margin-top:7px;font-size:12px;display:flex;flex-wrap:wrap;gap:5px 7px;align-items:baseline}
.change-label{font-size:10px;text-transform:uppercase;letter-spacing:.07em;font-weight:700;color:var(--muted)}
.change code{background:#f4f1e9;padding:2px 6px;border-radius:5px;overflow-wrap:anywhere}
.arrow{color:var(--muted)}
.empty-cell{text-align:center;color:var(--muted);padding:22px!important}
.pill{display:inline-block;font:700 12px/1.2 var(--sans);padding:3px 8px;border-radius:999px;background:#eee9dd;color:#4f4a3e;vertical-align:middle}
.pill-added{background:var(--green-bg);color:var(--green)}
.pill-removed{background:var(--red-bg);color:var(--red)}
.pill-changed{background:var(--amber-bg);color:var(--amber)}
.mini-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:12px 0}
.mini-stat{border:1px solid var(--line);border-radius:11px;padding:11px 13px;background:#fff}
.mini-stat strong{display:block;font:700 24px/1.1 var(--serif)}
.mini-stat span{font-size:12px;color:var(--muted)}
.mini-added strong{color:var(--green)}.mini-changed strong{color:var(--amber)}.mini-removed strong{color:var(--red)}
.compare-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}
.compare-box{border:1px solid var(--line);border-radius:11px;padding:10px 14px 12px;background:#fff;min-width:0}
.compare-box h3{margin:4px 0 8px}
.change-list{margin:0;padding-left:18px;font-size:13px;display:flex;flex-direction:column;gap:5px}
.change-list code{overflow-wrap:anywhere}
.rename-note{color:var(--red);font-size:12px}
.callout-inline{background:#fff3e6;border:1px solid #eed3b5;border-radius:10px;padding:9px 12px;font-size:13px;margin:10px 0 0;color:#5b3514}
.value-before,.value-after{display:block;white-space:pre-wrap;overflow-wrap:anywhere;max-width:360px}
.value-before{color:#7a2c1f;background:#fff4f0;padding:3px 6px;border-radius:5px}
.value-after{color:#1d5b43;background:#eff9f3;padding:3px 6px;border-radius:5px}
.cards-table td{font-size:13px}
.prompt-text{min-width:190px;max-width:310px}
.answers{display:flex;flex-wrap:wrap;gap:4px;min-width:120px}
.answer-chip{background:#f1eee4;border:1px solid #e2dccd;border-radius:6px;padding:1px 7px;font-size:12.5px;white-space:nowrap}
.example-text{font-size:12px;color:var(--muted);margin-top:3px;max-width:250px}
.missing{color:var(--red);font-weight:650}
.noscript{background:#fff0cd;border:1px solid #e2c47c;border-radius:10px;padding:10px 13px;font-size:13px;margin-bottom:10px}
.foot{border-top:1px solid var(--line);margin-top:6px;padding-top:16px;color:var(--muted);font-size:12px;display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px}
@media(max-width:980px){.summary-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.filters{grid-template-columns:repeat(2,minmax(0,1fr))}.filter-group-search{grid-column:1/-1}}
@media(max-width:680px){.wrap{padding:0 14px}.hero{padding:24px 0 22px}.panel{padding:17px 14px}.summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.mini-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.compare-grid{grid-template-columns:1fr}.filters{grid-template-columns:1fr}th{white-space:normal}}
@media print{.topnav,.filters,.btn-reset{display:none!important}.hero{background:#fff!important;color:#000!important}.hero code,.hero-meta,.brand{color:#333!important}.panel{box-shadow:none}.table-wrap{overflow:visible}}
</style>
</head>
<body>
<header class="hero">
  <div class="wrap">
    <div class="hero-row">
      <div>
        <div class="brand">FLUENTIA WORLD · Validador de conteúdos</div>
        <h1>${escapeHtml(title)}</h1>
      </div>
      <span class="status-pill ${statusClass}">${escapeHtml(statusText)}</span>
    </div>
    <div class="hero-meta">
      <span>Lote <code>${escapeHtml(batchId)}</code></span>
      <span>Formato <code>${escapeHtml(CONTENT_FORMAT)}</code> v${CONTENT_FORMAT_VERSION}</span>
      <span>Locale <code>${escapeHtml(isPlainObject(batch) && batch.locale ? batch.locale : '—')}</code></span>
      <span>Gerado em <code>${escapeHtml(generatedAt)}</code></span>
    </div>
  </div>
</header>
<nav class="topnav" aria-label="Secções do relatório">
  <div class="wrap">
    <a href="#resumo">Resumo</a>
    <a href="#achados">Bloqueios e avisos</a>
    <a href="#comparacao">Comparação</a>
    <a href="#cartoes">Cartões</a>
    <a href="#formato">Formato e limites</a>
  </div>
</nav>
<main class="wrap">
  <section class="disclaimer" id="resumo" aria-label="Limite das verificações automáticas">
    <span class="mark" aria-hidden="true">!</span>
    <div><strong>Passar nas verificações automáticas não valida traduções.</strong>${escapeHtml(NATURALNESS_DISCLAIMER)}</div>
  </section>

  <section class="summary-grid" aria-label="Resumo do lote">
    <div class="summary-card">
      <div class="label">Cartões</div>
      <div class="value">${totalCards}</div>
      <div class="sub">${data.actualDirections['en-pt']} EN → PT · ${data.actualDirections['pt-en']} PT → EN</div>
    </div>
    <div class="summary-card">
      <div class="label">Palavras e aceções</div>
      <div class="value">${stats.words} / ${stats.senses}</div>
      <div class="sub">${stats.examples} exemplos · ${stats.acceptedAnswers} respostas aceites</div>
    </div>
    <div class="summary-card is-blockers">
      <div class="label">Bloqueios objetivos</div>
      <div class="value">${validation.counts.blockers}</div>
      <div class="sub">na validação do lote atual</div>
    </div>
    <div class="summary-card is-warnings">
      <div class="label">Avisos para revisão humana</div>
      <div class="value">${validation.counts.warnings}</div>
      <div class="sub">a ferramenta não certifica naturalidade</div>
    </div>
    <div class="summary-card">
      <div class="label">${comparison ? 'Comparação de lotes' : 'Lote anterior'}</div>
      ${comparison
        ? `<div class="value">${comparison.summary.added} / ${comparison.summary.changed} / ${comparison.summary.removed}</div><div class="sub">acrescentados / alterados / retirados · ${comparison.blockers.length} bloqueios e ${comparison.warnings.length} avisos</div>`
        : '<div class="value">—</div><div class="sub">sem lote anterior indicado</div>'}
    </div>
  </section>

  <section class="panel" id="achados">
    <div class="section-head">
      <div>
        <h2>Bloqueios e avisos</h2>
        <p class="muted">Cada linha indica o cartão, o campo e o motivo. <strong>Bloqueios</strong> são objetivos e impedem a aprovação automática; <strong>avisos</strong> pedem revisão humana e não podem ser resolvidos pela ferramenta.</p>
      </div>
    </div>
    <noscript><div class="noscript">Os filtros precisam de JavaScript. Sem JavaScript, todos os achados ficam visíveis abaixo.</div></noscript>
    <div class="filters" role="group" aria-label="Filtros dos achados">
      <div class="field-group">
        <label for="filtro-gravidade">Gravidade</label>
        <select id="filtro-gravidade">${optionsHtml(severityOptions)}</select>
      </div>
      <div class="field-group">
        <label for="filtro-direcao">Direção de tradução</label>
        <select id="filtro-direcao">${optionsHtml(directionOptions)}</select>
      </div>
      <div class="field-group">
        <label for="filtro-origem">Origem</label>
        <select id="filtro-origem">${optionsHtml(sourceOptions)}</select>
      </div>
      <div class="field-group filter-group-search">
        <label for="filtro-texto">Pesquisar (cartão, campo, motivo)</label>
        <input id="filtro-texto" type="search" placeholder="Ex.: juros, acceptedAnswers, ID…" autocomplete="off">
      </div>
    </div>
    <div class="filter-status">
      <span id="filtro-contagem" aria-live="polite">A mostrar <strong>${findings.length}</strong> de ${findings.length} achados.</span>
      <button type="button" class="btn-reset" id="filtro-limpar">Limpar filtros</button>
    </div>
    <div class="table-wrap">
      <table class="data-table findings-table" id="tabela-achados">
        <thead><tr><th>Gravidade</th><th>Origem</th><th>Cartão</th><th>Campo</th><th>Direção</th><th>Motivo</th></tr></thead>
        <tbody>
${renderFindingRows(findings)}
          <tr id="sem-resultados" hidden><td colspan="6" class="empty-cell">Nenhum achado corresponde aos filtros escolhidos.</td></tr>
        </tbody>
      </table>
    </div>
  </section>

  ${renderComparison(comparison, data.base, batch)}

  ${renderCards(data)}

  <section class="panel" id="formato">
    <h2>Formato e limites</h2>
    <p>O lote é um ficheiro JSON com <code>format: "${escapeHtml(CONTENT_FORMAT)}"</code>, <code>formatVersion: ${CONTENT_FORMAT_VERSION}</code>, <code>locale: "pt-PT"</code>, listas <code>words</code> (palavras com aceções de ID estável e tradução PT-PT), <code>examples</code> (exemplos bilingues ligados por <code>senseId</code>) e <code>questions</code> (um cartão por aceção e direção, com enunciado, opções, respostas aceites, referências <code>exampleIds</code> e explicação).</p>
    <p><strong>O que a ferramenta verifica:</strong> IDs duplicados ou inválidos, perguntas sem aceção, respostas aceites em duas opções ou fora das opções, opções equivalentes, exemplos em falta ou ligados por referência a outra aceção, tradução canónica não aceite, IDs já distribuídos removidos ou reatribuídos e alterações entre lotes.</p>
    <p><strong>O que a ferramenta não verifica:</strong> se uma tradução é natural, se uma variante é realmente PT-PT, se um exemplo faz sentido semântico para o sentido, se um distrator é pedagogicamente adequado ou se a explicação está correta. Os avisos de variantes e de formas marcadas são heurísticas para apoiar a revisão humana.</p>
    <p><strong>Comparação:</strong> os lotes originais não são corrigidos nem reescritos. A comparação associa cartões pelo <code>id</code>; IDs retirados e prováveis renomeações são assinalados como risco para o progresso, e alterações às respostas aceites são destacadas.</p>
    <div class="foot">
      <span>Relatório autocontido, offline, sem dependências externas.</span>
      <span>FLUENTIA WORLD · validador de conteúdos · dados fictícios de demonstração</span>
    </div>
  </section>
</main>
<script>
(function () {
  'use strict';
  var gravidade = document.getElementById('filtro-gravidade');
  var direcao = document.getElementById('filtro-direcao');
  var origem = document.getElementById('filtro-origem');
  var texto = document.getElementById('filtro-texto');
  var contagem = document.getElementById('filtro-contagem');
  var limpar = document.getElementById('filtro-limpar');
  var vazio = document.getElementById('sem-resultados');
  var linhas = Array.prototype.slice.call(document.querySelectorAll('#tabela-achados tr.finding-row'));
  if (!gravidade || !direcao || !origem || !texto || !contagem) return;
  function aplicar() {
    var sev = gravidade.value;
    var dir = direcao.value;
    var src = origem.value;
    var termo = texto.value.trim().toLowerCase();
    var visiveis = 0;
    for (var i = 0; i < linhas.length; i += 1) {
      var linha = linhas[i];
      var ok = (sev === 'all' || linha.getAttribute('data-severity') === sev)
        && (dir === 'all' || linha.getAttribute('data-direction') === dir)
        && (src === 'all' || linha.getAttribute('data-source') === src)
        && (termo === '' || (linha.getAttribute('data-search') || '').indexOf(termo) !== -1);
      linha.hidden = !ok;
      if (ok) visiveis += 1;
    }
    if (vazio) vazio.hidden = visiveis !== 0 || linhas.length === 0;
    contagem.innerHTML = 'A mostrar <strong>' + visiveis + '</strong> de ' + linhas.length + ' achados.';
  }
  [gravidade, direcao, origem].forEach(function (el) { el.addEventListener('change', aplicar); });
  texto.addEventListener('input', aplicar);
  if (limpar) limpar.addEventListener('click', function () {
    gravidade.value = 'all';
    direcao.value = 'all';
    origem.value = 'all';
    texto.value = '';
    aplicar();
    gravidade.focus();
  });
  aplicar();
})();
</script>
</body>
</html>
`;
}

/** Gera o relatório completo (dados + HTML). */
export function generateReport({ batch, base = null, generatedAt = new Date().toISOString() }) {
  const data = buildReportData({ batch, base });
  const html = renderReportHtml(data, { generatedAt });
  return { html, ...data, generatedAt };
}
