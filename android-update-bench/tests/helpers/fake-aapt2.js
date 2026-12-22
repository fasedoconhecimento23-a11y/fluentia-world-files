#!/usr/bin/env node
// aapt2 simulado para testes: le a APK de teste (JSON) e imprime badging.
import fs from 'node:fs';

const args = process.argv.slice(2);
const apk = args[args.length - 1];
let meta;
try {
  meta = JSON.parse(fs.readFileSync(apk, 'utf8'));
} catch (error) {
  console.error(`fake-aapt2: nao foi possivel ler ${apk}: ${error.message}`);
  process.exit(1);
}
console.log(`package: name='${meta.package}' versionCode='${meta.versionCode}' versionName='${meta.versionName || ''}' compileSdkVersion='35'`);
if (meta.debuggable) console.log('application-debuggable');
console.log(`sdkVersion:'24'`);
