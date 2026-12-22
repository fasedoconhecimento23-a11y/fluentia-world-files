#!/usr/bin/env node
/**
 * Gera os três sons sintéticos de teste da demonstração de audição offline.
 * Não são gravações de voz nem conteúdo linguístico: são apenas sinais para testar o leitor.
 * Uso: node tools/build-audio-sounds.js
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'audio', 'sounds');
const SAMPLE_RATE = 22050;

function silence(seconds) {
  return new Float64Array(Math.round(seconds * SAMPLE_RATE));
}

function tone(frequency, seconds, { volume = 0.32, fade = 0.015 } = {}) {
  const count = Math.round(seconds * SAMPLE_RATE);
  const samples = new Float64Array(count);
  const fadeCount = Math.max(1, Math.round(fade * SAMPLE_RATE));
  for (let i = 0; i < count; i += 1) {
    const t = i / SAMPLE_RATE;
    const envelope = Math.min(1, i / fadeCount, (count - 1 - i) / fadeCount);
    // Senoide com uma segunda harmónica suave para o sinal não soar demasiado seco.
    samples[i] = volume * envelope * (Math.sin(2 * Math.PI * frequency * t) + 0.18 * Math.sin(4 * Math.PI * frequency * t));
  }
  return samples;
}

function concat(...parts) {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Float64Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function encodeWav(samples) {
  const dataBytes = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits por amostra
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(clamped * 32767), 44 + i * 2);
  }
  return buffer;
}

const sounds = [
  {
    file: 'tone-high.wav',
    label: 'Um sinal agudo',
    samples: concat(silence(0.03), tone(880, 0.62), silence(0.05)),
  },
  {
    file: 'tone-two-low.wav',
    label: 'Dois sinais graves',
    samples: concat(silence(0.03), tone(330, 0.24), silence(0.16), tone(330, 0.24), silence(0.05)),
  },
  {
    file: 'tone-three-rising.wav',
    label: 'Três sinais crescentes',
    samples: concat(
      silence(0.03),
      tone(523.25, 0.22),
      silence(0.09),
      tone(659.25, 0.22),
      silence(0.09),
      tone(783.99, 0.26),
      silence(0.05),
    ),
  },
];

mkdirSync(OUT_DIR, { recursive: true });
for (const sound of sounds) {
  const wav = encodeWav(sound.samples);
  const path = join(OUT_DIR, sound.file);
  writeFileSync(path, wav);
  const durationMs = Math.round((sound.samples.length / SAMPLE_RATE) * 1000);
  console.log(`${sound.file}: ${durationMs} ms, ${wav.length} bytes — ${sound.label}`);
}
