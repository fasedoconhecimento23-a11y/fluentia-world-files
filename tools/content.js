import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateContent } from '../src/content/validator.js';
import { compareContent } from '../src/content/compare.js';
import { generateReport } from '../src/content/report.js';

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = argv[i + 1];
      if (val && !val.startsWith('--')) { args[key] = val; i++; }
      else args[key] = true;
    } else {
      args._.push(a);
    }
  }
  return args;
}

function loadJson(path) {
  return JSON.parse(readFileSync(resolve(path), 'utf-8'));
}

function cmdValidate(args) {
  const inputPath = args._[0];
  if (!inputPath) { console.error('Uso: content.js validate <ficheiro> [--distributed <ficheiro-ids>]'); process.exit(1); }
  const batch = loadJson(inputPath);
  let distributedIds = new Set();
  if (args.distributed) {
    const prev = loadJson(args.distributed);
    if (Array.isArray(prev.cards)) {
      for (const c of prev.cards) distributedIds.add(c.id);
    } else if (Array.isArray(prev)) {
      for (const id of prev) distributedIds.add(id);
    }
  }
  const result = validateContent(batch, { distributedIds });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

function cmdCompare(args) {
  const [oldPath, newPath] = args._;
  if (!oldPath || !newPath) { console.error('Uso: content.js compare <antigo> <novo>'); process.exit(1); }
  const oldBatch = loadJson(oldPath);
  const newBatch = loadJson(newPath);
  const result = compareContent(oldBatch, newBatch);
  console.log(JSON.stringify(result, null, 2));
}

function cmdReport(args) {
  const inputPath = args._[0];
  if (!inputPath) { console.error('Uso: content.js report <ficheiro> [--base <ficheiro>] [--out <saida.html>]'); process.exit(1); }
  const batch = loadJson(inputPath);
  let distributedIds = new Set();
  let comparisonResult = null;
  if (args.base) {
    const baseBatch = loadJson(args.base);
    if (Array.isArray(baseBatch.cards)) {
      for (const c of baseBatch.cards) distributedIds.add(c.id);
    }
    comparisonResult = compareContent(baseBatch, batch);
  }
  const result = validateContent(batch, { distributedIds });
  const html = generateReport(result, comparisonResult);
  if (args.out) {
    writeFileSync(resolve(args.out), html, 'utf-8');
    console.log(`Relatório escrito em ${args.out}`);
  } else {
    process.stdout.write(html);
  }
}

const [cmd, ...rest] = process.argv.slice(2);
const args = parseArgs(rest);
switch (cmd) {
  case 'validate': cmdValidate(args); break;
  case 'compare': cmdCompare(args); break;
  case 'report': cmdReport(args); break;
  default:
    console.error('Comandos: validate, compare, report');
    process.exit(1);
}
