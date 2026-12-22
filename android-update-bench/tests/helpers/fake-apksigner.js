#!/usr/bin/env node
// apksigner simulado para testes: deriva um certificado SHA-256 do campo signer.
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const args = process.argv.slice(2);
const apk = args[args.length - 1];
let meta;
try {
  meta = JSON.parse(fs.readFileSync(apk, 'utf8'));
} catch (error) {
  console.error(`fake-apksigner: nao foi possivel ler ${apk}: ${error.message}`);
  process.exit(1);
}
const digest = createHash('sha256').update(`signer:${meta.signer || 'unknown'}`).digest('hex');
console.log('Verifies');
console.log('Verified using v2 scheme (APK Signature Scheme v2): true');
console.log('Signer #1 certificate DN: CN=Fluentia Bench Test');
console.log(`Signer #1 certificate SHA-256 digest: ${digest}`);
