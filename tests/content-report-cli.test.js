import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

import { generateReport, buildReportData } from '../src/content/report.js';
import { validateBatch } from '../src/content/validator.js';
import { compareBatches } from '../src/content/compare.js';
import { clone, loadDemo, loadBase, minimalBatch, createSyntheticBatch } from './helpers/content-fixtures.js';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const FIXED_TIME = '2026-12-21T12:00:00.000Z';

function runCli(args) {
  return spawnSync(process.execPath, ['tools/content.js', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function countMatches(text, regex) {
  return (text.match(regex) ?? []).length;
}

/* ---------------------------------------------------------------- relatório HTML */

test('relatório: HTML autocontido, filtros por gravidade e direção, achados e cartões', () => {
  const batch = loadDemo();
  const base = loadBase();
  const report = generateReport({ batch, base, generatedAt: FIXED_TIME });
  const html = report.html;

  assert.ok(html.startsWith('<!doctype html>'));
  assert.match(html, /<html lang="pt-PT">/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /<title>Lote de demonstração — 60 cartões — Relatório de conteúdos<\/title>/);

  // Offline: sem recursos remotos nem importações externas.
  assert.equal(/https?:\/\//i.test(html), false, 'o relatório não pode ter URLs externas');
  assert.equal(/<link\b/i.test(html), false);
  assert.equal(/<script[^>]+\bsrc=/i.test(html), false);
  assert.equal(/@import/i.test(html), false);
  assert.equal(/url\(\s*['"]?https?:/i.test(html), false);
  assert.equal(countMatches(html, /<script>/g), 1, 'só o script inline dos filtros');
  assert.equal(countMatches(html, /<\/script>/g), 1);

  // Filtros obrigatórios: gravidade e direção de tradução (+ origem e pesquisa).
  for (const id of ['filtro-gravidade', 'filtro-direcao', 'filtro-origem', 'filtro-texto', 'filtro-contagem', 'filtro-limpar']) {
    assert.match(html, new RegExp(`id="${id}"`), `controlo em falta: ${id}`);
  }
  assert.match(html, /<select id="filtro-gravidade">[\s\S]*?value="bloqueio"[\s\S]*?value="aviso"[\s\S]*?<\/select>/);
  assert.match(html, /<select id="filtro-direcao">[\s\S]*?value="en-pt"[\s\S]*?value="pt-en"[\s\S]*?value="lote"[\s\S]*?<\/select>/);
  assert.match(html, /addEventListener\('change', aplicar\)/);
  assert.match(html, /linha\.hidden = !ok/);
  assert.match(html, /data-severity/);
  assert.match(html, /data-direction/);

  // Todos os achados (validação + comparação) estão em linhas filtráveis com cartão, campo e motivo.
  const rows = [...html.matchAll(/<tr class="finding-row" data-severity="([^"]+)" data-direction="([^"]+)" data-source="([^"]+)"/g)];
  assert.equal(rows.length, report.findings.length);
  assert.equal(rows.length, 76); // 6+67 validação + 2 comparação
  assert.equal(rows.filter((r) => r[1] === 'bloqueio').length, report.counts.blockers);
  assert.equal(rows.filter((r) => r[1] === 'aviso').length, report.counts.warnings);
  assert.equal(report.counts.blockers, 9);
  assert.equal(report.counts.warnings, 67);
  for (const [sev, dir, source] of [
    ['bloqueio', 'en-pt', 'validacao'],
    ['bloqueio', 'pt-en', 'validacao'],
    ['bloqueio', 'lote', 'validacao'],
    ['bloqueio', 'en-pt', 'comparacao'],
    ['aviso', 'en-pt', 'validacao'],
    ['aviso', 'pt-en', 'validacao'],
  ]) {
    const expected = report.findings.filter((f) => f.severity === sev && f.direction === dir && f.source === source).length;
    const actual = rows.filter((r) => r[1] === sev && r[2] === dir && r[3] === source).length;
    assert.equal(actual, expected, `contagem de linhas errada para ${sev}/${dir}/${source}`);
    assert.ok(actual > 0, `deve haver pelo menos uma linha para ${sev}/${dir}/${source}`);
  }
  // Cada linha tem as seis células (gravidade, origem, cartão, campo, direção, motivo).
  const findingRowsHtml = html.slice(html.indexOf('<tbody>', html.indexOf('id="tabela-achados"')), html.indexOf('id="sem-resultados"'));
  const trs = findingRowsHtml.match(/<tr class="finding-row"[\s\S]*?<\/tr>/g) ?? [];
  assert.equal(trs.length, 76);
  for (const tr of trs) {
    assert.equal(countMatches(tr, /<td data-label="/g), 6);
  }

  // Achados concretos e legíveis.
  assert.match(html, /PRIMARY_EXAMPLE_WRONG_SENSE/);
  assert.match(html, /card-interest-finance-en-pt/);
  assert.match(html, /exampleIds\[0\]/);
  assert.match(html, /ex-interest-curiosity-1/);
  assert.match(html, /fósforo/);
  assert.match(html, /ACCEPTED_ANSWER_REMOVED/);
  assert.match(html, /ID_RENAMED_SUSPECTED/);
  assert.match(html, /DISTRIBUTED_ID_MISSING/);
  assert.match(html, /não valida traduções/i);
  assert.match(html, /Não avaliam a naturalidade/);

  // Secção de comparação: acrescentado, alterado (antes/depois) e retirado.
  assert.match(html, /id="comparacao"/);
  assert.match(html, /demo-60-anterior/);
  assert.match(html, /card-ticket-pass-en-pt/);
  assert.match(html, /card-ticket-old-en-pt/);
  assert.match(html, /card-queue-line-en-pt/);
  assert.match(html, /acceptedAnswers/);
  assert.match(html, /«fila», «bicha»/);
  assert.match(html, /provável novo ID/);
  assert.match(html, /Comparison|Acrescentados/);
  assert.match(html, /Cartões alterados/);

  // Tabela dos 60 cartões, com respostas aceites e primeiro exemplo.
  const cardRows = html.match(/<tr data-card-id="[^"]+">/g) ?? [];
  assert.equal(cardRows.length, 60);
  assert.equal(new Set(cardRows).size, 60);
  for (const q of batch.questions) {
    assert.ok(html.includes(`data-card-id="${q.id}"`), `cartão em falta no relatório: ${q.id}`);
  }
  assert.match(html, /data-card-id="card-interest-finance-en-pt"[\s\S]*?ex-interest-curiosity-1/);
  assert.match(html, /Mesmo lote|Cartões do lote/);
  assert.match(html, new RegExp(FIXED_TIME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

  // Relatório sem lote anterior continua a funcionar e não inventa comparação.
  const solo = generateReport({ batch, generatedAt: FIXED_TIME }).html;
  assert.match(solo, /Não foi indicado um lote anterior/);
  assert.equal(/data-source="comparacao"/.test(solo), false);
});

test('relatório: conteúdo dinâmico é escapado (título, enunciado, respostas, exemplos)', () => {
  const batch = minimalBatch();
  batch.title = '<img src=x onerror=alert(1)>';
  batch.batchId = '"><script>alert("id")</script>';
  const q = batch.questions[0];
  q.prompt = '</script><script>alert("prompt")</script>';
  q.options = ['<b>banco</b>', 'cofre', 'margem'];
  q.acceptedAnswers = ['<b>banco</b>'];
  q.explanation = '<script>alert("exp")</script>';
  batch.examples[0].pt = '<iframe src="x"></iframe>';

  const report = generateReport({ batch, generatedAt: FIXED_TIME });
  const html = report.html;
  assert.equal(html.includes('<img src=x onerror=alert(1)>'), false);
  assert.equal(html.includes('<script>alert("id")</script>'), false);
  assert.equal(html.includes('<script>alert("prompt")</script>'), false);
  assert.equal(html.includes('<iframe src="x"></iframe>'), false);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;prompt&quot;)&lt;/script&gt;'));
  assert.ok(html.includes('&lt;b&gt;banco&lt;/b&gt;'));
  assert.equal(countMatches(html, /<script>/g), 1);
  assert.equal(countMatches(html, /<\/script>/g), 1);
});

/* ---------------------------------------------------------------- CLI */

test('CLI: validate, compare e report funcionam e não alteram os ficheiros originais', () => {
  const demoPath = join(ROOT, 'data/content/lote-demo.json');
  const basePath = join(ROOT, 'data/content/lote-anterior.json');
  const demoBefore = readFileSync(demoPath, 'utf8');
  const baseBefore = readFileSync(basePath, 'utf8');
  const tmp = mkdtempSync(join(tmpdir(), 'fluentia-content-'));
  try {
    // validate com bloqueios → saída 1; --json dá o resultado estruturado.
    const val = runCli(['validate', demoPath, '--distributed', basePath, '--json']);
    assert.equal(val.status, 1, val.stderr);
    const parsed = JSON.parse(val.stdout);
    assert.equal(parsed.batch, 'demo-60');
    assert.equal(parsed.ok, false);
    assert.equal(parsed.counts.blockers, 7);
    assert.equal(parsed.counts.warnings, 67);
    assert.equal(parsed.findings.length, 74);
    assert.equal(parsed.requiresHumanReview, true);
    assert.match(parsed.disclaimer, /Não avaliam a naturalidade/);

    // validate sem bloqueios → saída 0.
    const miniPath = join(tmp, 'mini.json');
    writeFileSync(miniPath, `${JSON.stringify(minimalBatch(), null, 2)}\n`);
    const okVal = runCli(['validate', miniPath]);
    assert.equal(okVal.status, 0, okVal.stderr);
    assert.match(okVal.stdout, /Bloqueios: 0 · avisos para revisão humana: 4/);
    assert.match(okVal.stdout, /Não avaliam a naturalidade/);
    const okJson = runCli(['validate', miniPath, '--json']);
    assert.equal(okJson.status, 0);
    assert.equal(JSON.parse(okJson.stdout).ok, true);

    // compare → saída 0; resumo e alterações.
    const cmp = runCli(['compare', basePath, demoPath, '--json']);
    assert.equal(cmp.status, 0, cmp.stderr);
    const cmpJson = JSON.parse(cmp.stdout);
    assert.equal(cmpJson.summary.added, 1);
    assert.equal(cmpJson.summary.changed, 1);
    assert.equal(cmpJson.summary.removed, 1);
    assert.equal(cmpJson.blockers.length, 2);
    const cmpText = runCli(['compare', basePath, demoPath]);
    assert.equal(cmpText.status, 0);
    assert.match(cmpText.stdout, /Acrescentados: 1 · alterados: 1 · retirados: 1/);
    assert.match(cmpText.stdout, /ACCEPTED_ANSWER_REMOVED/);
    assert.match(cmpText.stdout, /ID_RENAMED_SUSPECTED/);

    // compare com ficheiro de saída JSON.
    const cmpOut = join(tmp, 'comparacao.json');
    const cmpFile = runCli(['compare', basePath, demoPath, '--out', cmpOut]);
    assert.equal(cmpFile.status, 0, cmpFile.stderr);
    assert.equal(JSON.parse(readFileSync(cmpOut, 'utf8')).summary.removed, 1);

    // report → saída 0; ficheiro escrito, offline e reproduzível com data fixa.
    const reportOut = join(tmp, 'sub', 'relatorio.html');
    const rep = runCli(['report', demoPath, '--base', basePath, '--out', reportOut, '--generated-at', FIXED_TIME]);
    assert.equal(rep.status, 0, rep.stderr);
    assert.ok(existsSync(reportOut));
    const html = readFileSync(reportOut, 'utf8');
    assert.ok(html.startsWith('<!doctype html>'));
    assert.match(html, /Bloqueios objetivos/);
    assert.match(html, /9 bloqueio|nove bloqueios/i);
    assert.match(rep.stdout, /Total no relatório: 9 bloqueios e 67 avisos/);
    assert.match(html, /data-severity="bloqueio"/);
    assert.ok(html.includes(FIXED_TIME));
    assert.equal(/https?:\/\//i.test(html), false);
    // Repetir com a mesma data produz o mesmo relatório (determinístico).
    const reportOut2 = join(tmp, 'relatorio2.html');
    assert.equal(runCli(['report', demoPath, '--base', basePath, '--out', reportOut2, '--generated-at', FIXED_TIME]).status, 0);
    assert.equal(readFileSync(reportOut2, 'utf8'), html);

    // Os ficheiros originais ficaram iguais.
    assert.equal(readFileSync(demoPath, 'utf8'), demoBefore);
    assert.equal(readFileSync(basePath, 'utf8'), baseBefore);

    // Erros de uso/ficheiro → saída 2.
    const badJson = join(tmp, 'mau.json');
    writeFileSync(badJson, '{ isto não é json');
    const bad = runCli(['validate', badJson]);
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /não é JSON válido/);
    const missing = runCli(['validate', join(tmp, 'nao-existe.json')]);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /Não foi possível ler/);
    const unknown = runCli(['validar', demoPath]);
    assert.equal(unknown.status, 2);
    assert.match(unknown.stderr, /Comando desconhecido/);
    const badFlag = runCli(['validate', demoPath, '--inexistente']);
    assert.equal(badFlag.status, 2);
    assert.match(badFlag.stderr, /Opção desconhecida/);
    const badDate = runCli(['report', miniPath, '--out', join(tmp, 'x.html'), '--generated-at', 'ontem']);
    assert.equal(badDate.status, 2);
    assert.match(badDate.stderr, /data válida/);
    const help = runCli(['--help']);
    assert.equal(help.status, 0);
    assert.match(help.stdout, /validate/);
    const noArgs = runCli([]);
    assert.equal(noArgs.status, 0);
    assert.match(noArgs.stdout, /Comandos:/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

/* ---------------------------------------------------------------- lote sintético grande */

test('lote sintético grande: 4000 cartões validados, comparados e renderizados com tempo medido', (t) => {
  const SENSE_COUNT = 2000;
  const CARD_COUNT = SENSE_COUNT * 2; // 4000 cartões
  const synthetic = createSyntheticBatch(SENSE_COUNT);
  assert.equal(synthetic.questions.length, CARD_COUNT);

  const t0 = performance.now();
  const validation = validateBatch(synthetic);
  const t1 = performance.now();

  assert.equal(validation.stats.questions, CARD_COUNT);
  assert.equal(validation.stats.senses, SENSE_COUNT);
  assert.equal(validation.counts.blockers, 0);
  assert.equal(validation.counts.warnings, CARD_COUNT);
  assert.equal(validation.ok, true);

  // Lote anterior com um cartão retirado (comparação de escala com o mesmo tamanho).
  const previous = clone(synthetic);
  previous.questions.pop();
  const t2 = performance.now();
  const comparison = compareBatches(previous, synthetic);
  const t3 = performance.now();

  assert.equal(comparison.summary.baseCards, CARD_COUNT - 1);
  assert.equal(comparison.summary.nextCards, CARD_COUNT);
  assert.equal(comparison.summary.added, 1);
  assert.equal(comparison.summary.removed, 0);
  assert.equal(comparison.summary.changed, 0);
  assert.equal(comparison.blockers.length, 0);
  assert.equal(comparison.warnings.length, 1);
  assert.equal(comparison.warnings[0].code, 'CARD_ADDED');

  const t4 = performance.now();
  const report = generateReport({ batch: synthetic, generatedAt: FIXED_TIME });
  const t5 = performance.now();

  assert.equal(report.validation.ok, true);
  assert.equal(report.findings.length, CARD_COUNT);
  assert.equal(report.counts.blockers, 0);
  assert.equal(report.counts.warnings, CARD_COUNT);
  assert.equal(countMatches(report.html, /<tr class="finding-row"/g), CARD_COUNT);
  assert.equal(countMatches(report.html, /<tr data-card-id="/g), CARD_COUNT);

  const validateMs = t1 - t0;
  const compareMs = t3 - t2;
  const reportMs = t5 - t4;
  const htmlMb = Buffer.byteLength(report.html, 'utf8') / (1024 * 1024);
  t.diagnostic(
    `lote sintético de ${CARD_COUNT} cartões (${SENSE_COUNT} aceções): validação ${validateMs.toFixed(1)} ms, comparação ${compareMs.toFixed(1)} ms, relatório HTML ${reportMs.toFixed(1)} ms (${htmlMb.toFixed(2)} MB)`,
  );

  // Limites largos para não depender da máquina; o tempo real fica no diagnóstico acima.
  assert.ok(validateMs < 2000, `validação demasiado lenta: ${validateMs.toFixed(1)} ms`);
  assert.ok(compareMs < 2000, `comparação demasiado lenta: ${compareMs.toFixed(1)} ms`);
  assert.ok(reportMs < 8000, `relatório demasiado lento: ${reportMs.toFixed(1)} ms`);
});

test('buildReportData não muta o lote e os dados do relatório coincidem com os módulos', () => {
  const batch = loadDemo();
  const base = loadBase();
  const before = clone(batch);
  const baseBefore = clone(base);
  const data = buildReportData({ batch, base });
  assert.deepEqual(batch, before);
  assert.deepEqual(base, baseBefore);
  const v = validateBatch(batch, { distributed: base });
  const c = compareBatches(base, batch);
  assert.equal(data.validation.counts.blockers, v.counts.blockers);
  assert.equal(data.validation.counts.warnings, v.counts.warnings);
  assert.equal(data.comparison.findings.length, c.findings.length);
  assert.equal(data.findings.length, v.findings.length + c.findings.length);
  assert.deepEqual(data.actualDirections, { 'en-pt': 30, 'pt-en': 30 });
});
