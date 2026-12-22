#!/usr/bin/env node
/**
 * Medição de desempenho do validador de conteúdos com um lote sintético.
 * Uso: node tools/benchmark-content.js            (10 000 cartões por omissão)
 *      SENSES=20000 node tools/benchmark-content.js
 */
import { performance } from 'node:perf_hooks';
import { validateBatch } from '../src/content/validator.js';
import { compareBatches } from '../src/content/compare.js';
import { generateReport } from '../src/content/report.js';
import { createSyntheticBatch, clone } from '../tests/helpers/content-fixtures.js';

const senseCount = Number(process.env.SENSES) || 5000;
if (!Number.isInteger(senseCount) || senseCount < 1) {
  console.error('SENSES tem de ser um inteiro positivo.');
  process.exit(2);
}
const cardCount = senseCount * 2;

const batch = createSyntheticBatch(senseCount);
const previous = clone(batch);
previous.questions.pop(); // um cartão retirado no lote anterior → 1 acrescentado na comparação

const t0 = performance.now();
const validation = validateBatch(batch);
const t1 = performance.now();
const withIds = validateBatch(batch, { distributed: batch });
const t1b = performance.now();

const comparison = compareBatches(previous, batch);
const t2 = performance.now();

const report = generateReport({ batch, generatedAt: '2026-12-21T12:00:00.000Z' });
const t3 = performance.now();
if (withIds.counts.blockers !== 0) {
  console.error('Resultado inesperado na validação com IDs distribuídos.');
  process.exit(1);
}

if (!validation.ok || validation.counts.warnings !== cardCount) {
  console.error('Resultado inesperado na validação do lote sintético.');
  process.exit(1);
}

const result = {
  node: process.version,
  generatedAt: new Date().toISOString(),
  cards: cardCount,
  senses: senseCount,
  warnings: validation.counts.warnings,
  blockers: validation.counts.blockers,
  compareAdded: comparison.summary.added,
  reportFindings: report.findings.length,
  reportHtmlBytes: Buffer.byteLength(report.html, 'utf8'),
  validateMs: Number((t1 - t0).toFixed(1)),
  validateDistributedMs: Number((t1b - t1).toFixed(1)),
  compareMs: Number((t2 - t1b).toFixed(1)),
  reportMs: Number((t3 - t2).toFixed(1)),
  totalMs: Number((t3 - t0).toFixed(1)),
};
console.log(JSON.stringify(result, null, 2));
console.log(`\nLote sintético: ${cardCount} cartões · validação ${result.validateMs} ms · validação com ${cardCount} IDs distribuídos ${result.validateDistributedMs} ms · comparação ${result.compareMs} ms · relatório ${result.reportMs} ms · total ${result.totalMs} ms (${(result.reportHtmlBytes / 1048576).toFixed(2)} MB de HTML)`);
