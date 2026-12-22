#!/usr/bin/env node
/**
 * CLI do validador de conteúdos FLUENTIA WORLD (sem dependências).
 *
 * Uso:
 *   node tools/content.js validate <lote.json> [--distributed <lote-anterior.json>] [--json]
 *   node tools/content.js compare <lote-anterior.json> <lote-novo.json> [--json] [--out <comparacao.json>]
 *   node tools/content.js report <lote.json> [--base <lote-anterior.json>] [--out <relatorio.html>]
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { validateBatch, NATURALNESS_DISCLAIMER, DIRECTION_LABELS } from '../src/content/validator.js';
import { compareBatches } from '../src/content/compare.js';
import { generateReport } from '../src/content/report.js';

const HELP = `FLUENTIA WORLD · validador de conteúdos

Comandos:
  node tools/content.js validate <lote.json> [--distributed <lote-anterior.json>] [--json]
      Valida um lote. Sem bloqueios: saída 0. Com bloqueios: saída 1.
      --distributed usa um lote anterior como registo de IDs já distribuídos.

  node tools/content.js compare <lote-anterior.json> <lote-novo.json> [--json] [--out <comparacao.json>]
      Compara dois lotes sem alterar os ficheiros originais.

  node tools/content.js report <lote.json> [--base <lote-anterior.json>] [--out <relatorio.html>]
                              [--generated-at <ISO-UTC>]
      Gera um relatório HTML offline autocontido. Com --base, inclui comparação
      e verifica os IDs já distribuídos contra o lote anterior.
      Por omissão escreve em docs/relatorio-conteudos.html.

  node tools/content.js --help

Códigos de saída: 0 = sucesso; 1 = validação com bloqueios (validate); 2 = erro de uso ou de ficheiro.
`;

function parseArgv(argv) {
  const options = { _: [], json: false };
  const valueFlags = new Set(['--distributed', '--base', '--out', '--generated-at']);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else if (arg === '--json') {
      options.json = true;
    } else if (valueFlags.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`Falta o valor de ${arg}.`);
      }
      options[arg.slice(2)] = value;
      i += 1;
    } else if (arg.startsWith('-')) {
      throw new Error(`Opção desconhecida: ${arg}`);
    } else {
      options._.push(arg);
    }
  }
  return options;
}

async function readJson(path, label) {
  let text;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`Não foi possível ler ${label} "${path}": ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label} "${path}" não é JSON válido: ${error.message}`);
  }
}

function dirLabel(direction) {
  return DIRECTION_LABELS[direction] ?? direction;
}

function printFindings(findings) {
  for (const f of findings) {
    const tag = f.severity === 'bloqueio' ? 'BLOQUEIO' : 'AVISO';
    console.log(`[${tag}] ${f.code} | cartão: ${f.cardId} | campo: ${f.field} | ${dirLabel(f.direction)} | ${f.reason}`);
  }
}

async function commandValidate(options) {
  if (options._.length !== 1) throw new Error('Uso: validate <lote.json> [--distributed <lote-anterior.json>] [--json]');
  const batchPath = options._[0];
  const batch = await readJson(batchPath, 'lote');
  let distributed = null;
  if (options.distributed) distributed = await readJson(options.distributed, 'lote de IDs distribuídos');
  const result = validateBatch(batch, { distributed });
  if (options.json) {
    console.log(JSON.stringify({ batch: batch?.batchId ?? null, ...result }, null, 2));
  } else {
    console.log(`Lote: ${batch?.batchId ?? '(sem batchId)'} — ${batch?.title ?? '(sem título)'}`);
    console.log(`Cartões: ${result.stats.questions} · palavras: ${result.stats.words} · aceções: ${result.stats.senses} · exemplos: ${result.stats.examples}`);
    console.log(`Bloqueios: ${result.counts.blockers} · avisos para revisão humana: ${result.counts.warnings}`);
    console.log(NATURALNESS_DISCLAIMER);
    if (result.findings.length > 0) console.log('');
    printFindings(result.findings);
  }
  return result.counts.blockers > 0 ? 1 : 0;
}

async function commandCompare(options) {
  if (options._.length !== 2) throw new Error('Uso: compare <lote-anterior.json> <lote-novo.json> [--json] [--out <comparacao.json>]');
  const [basePath, nextPath] = options._;
  const base = await readJson(basePath, 'lote anterior');
  const next = await readJson(nextPath, 'lote novo');
  const result = compareBatches(base, next);
  if (options.out) {
    const outPath = resolve(options.out);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  }
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const s = result.summary;
    console.log(`Comparação: ${base?.batchId ?? '(anterior)'} → ${next?.batchId ?? '(novo)'}`);
    console.log(`Acrescentados: ${s.added} · alterados: ${s.changed} · retirados: ${s.removed} · sem alterações: ${s.unchanged}`);
    console.log(`Bloqueios: ${result.blockers.length} · avisos: ${result.warnings.length} (os ficheiros originais não foram alterados)`);
    if (result.added.length > 0) console.log(`Acrescentados: ${result.added.map((c) => c.id).join(', ')}`);
    if (result.removed.length > 0) console.log(`Retirados: ${result.removed.map((c) => c.id).join(', ')}`);
    if (result.changed.length > 0) {
      console.log(`Alterados: ${result.changed.map((c) => `${c.id} (${c.fields.map((f) => f.field).join(', ')})`).join('; ')}`);
    }
    if (result.findings.length > 0) console.log('');
    printFindings(result.findings);
    if (options.out) console.log(`\nComparação em JSON: ${resolve(options.out)}`);
  }
  return 0;
}

async function commandReport(options) {
  if (options._.length !== 1) throw new Error('Uso: report <lote.json> [--base <lote-anterior.json>] [--out <relatorio.html>]');
  const batchPath = options._[0];
  const batch = await readJson(batchPath, 'lote');
  let base = null;
  if (options.base) base = await readJson(options.base, 'lote anterior');
  const generatedAt = options['generated-at'] ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(generatedAt))) throw new Error(`--generated-at não é uma data válida: ${generatedAt}`);
  const report = generateReport({ batch, base, generatedAt });
  const outPath = resolve(options.out ?? 'docs/relatorio-conteudos.html');
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, report.html, 'utf8');
  console.log(`Relatório escrito em ${outPath}`);
  console.log(`Cartões: ${report.validation.stats.questions} · bloqueios na validação: ${report.counts.validationBlockers} · avisos para revisão humana: ${report.counts.validationWarnings}`);
  if (report.comparison) {
    const s = report.comparison.summary;
    console.log(`Comparação com ${base?.batchId ?? '(anterior)'}: ${s.added} acrescentados, ${s.changed} alterados, ${s.removed} retirados (${report.comparison.blockers.length} bloqueios, ${report.comparison.warnings.length} avisos).`);
  }
  console.log(`Total no relatório: ${report.counts.blockers} bloqueios e ${report.counts.warnings} avisos.`);
  return 0;
}

async function main() {
  let options;
  try {
    options = parseArgv(process.argv.slice(2));
  } catch (error) {
    console.error(`Erro: ${error.message}`);
    console.error(HELP);
    process.exitCode = 2;
    return;
  }
  if (options.help || options._.length === 0) {
    console.log(HELP);
    return;
  }
  const command = options._.shift();
  try {
    if (command === 'validate') process.exitCode = await commandValidate(options);
    else if (command === 'compare') process.exitCode = await commandCompare(options);
    else if (command === 'report') process.exitCode = await commandReport(options);
    else throw new Error(`Comando desconhecido: "${command}". Use --help.`);
  } catch (error) {
    console.error(`Erro: ${error.message}`);
    process.exitCode = 2;
  }
}

main();
