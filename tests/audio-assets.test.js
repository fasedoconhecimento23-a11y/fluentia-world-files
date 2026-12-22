import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { validateCatalog } from '../src/audio/catalog.js';

const AUDIO_DIR = new URL('../audio/', import.meta.url);

test('catálogo da demo é válido e os ficheiros locais existem; WAVs têm cabeçalho e duração coerentes', () => {
  const raw = JSON.parse(readFileSync(new URL('catalog.json', AUDIO_DIR), 'utf8'));
  const validation = validateCatalog(raw);
  assert.equal(validation.ok, true, JSON.stringify(validation.errors));
  assert.ok(raw.recordings.length >= 3, 'a demo precisa de pelo menos três gravações locais');

  for (const recording of raw.recordings) {
    const fileUrl = new URL(recording.file, AUDIO_DIR);
    assert.equal(existsSync(fileUrl), true, `ficheiro em falta: audio/${recording.file}`);
    const bytes = readFileSync(fileUrl);
    if (!recording.file.toLowerCase().endsWith('.wav')) continue;

    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', `${recording.file}: assinatura RIFF`);
    assert.equal(bytes.toString('ascii', 8, 12), 'WAVE', `${recording.file}: assinatura WAVE`);
    assert.equal(bytes.readUInt16LE(20), 1, `${recording.file}: PCM`);
    const channels = bytes.readUInt16LE(22);
    const sampleRate = bytes.readUInt32LE(24);
    const bitsPerSample = bytes.readUInt16LE(34);
    assert.equal(channels, 1, `${recording.file}: mono`);
    assert.equal(bitsPerSample, 16, `${recording.file}: 16 bits`);
    assert.ok(sampleRate >= 8000 && sampleRate <= 48000, `${recording.file}: taxa de amostragem`);
    const dataBytes = bytes.readUInt32LE(40);
    assert.equal(bytes.length, 44 + dataBytes, `${recording.file}: tamanho do bloco de dados`);
    const durationMs = Math.round((dataBytes / (sampleRate * channels * (bitsPerSample / 8))) * 1000);
    if (recording.durationMs !== undefined) {
      assert.ok(Math.abs(durationMs - recording.durationMs) <= 2, `${recording.file}: duração ${durationMs} ms vs catálogo ${recording.durationMs} ms`);
    }
  }
});
