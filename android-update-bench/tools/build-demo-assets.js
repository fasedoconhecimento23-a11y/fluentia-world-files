#!/usr/bin/env node
// Gera os assets web da app Android (copia bench-core e fixtures para app/src/main/assets).
// A app WebView precisa dos ficheiros reais dentro de assets; este script evita copias manuais.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = path.join(root, 'app', 'src', 'main', 'assets');
const coreTarget = path.join(assets, 'core');
fs.mkdirSync(coreTarget, { recursive: true });
for (const file of fs.readdirSync(path.join(root, 'bench-core'))) {
  if (file.endsWith('.js')) {
    fs.copyFileSync(path.join(root, 'bench-core', file), path.join(coreTarget, file));
  }
}
for (const file of ['seed-v1.json', 'unknown-format-v99.json']) {
  fs.copyFileSync(path.join(root, 'fixtures', file), path.join(assets, file));
}
console.log(`Assets atualizados em ${assets}`);
