import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BenchFormatError,
  compareBusinessStates,
  ensureMigrated,
  extractBusinessState,
  inspectState,
  migrateV1ToV2,
  openState,
  validateMigratedState,
  validateV1,
  validateV2,
} from '../bench-core/index.js';
import { createFaultyBackend, createMemoryBackend } from '../bench-core/storage.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SEED_V1 = fs.readFileSync(path.join(ROOT, 'fixtures', 'seed-v1.json'), 'utf8');
const UNKNOWN_V99 = fs.readFileSync(path.join(ROOT, 'fixtures', 'unknown-format-v99.json'), 'utf8');
const CORRUPT = fs.readFileSync(path.join(ROOT, 'fixtures', 'corrupt.json'), 'utf8');
const NOW = new Date('2026-12-22T10:00:00.000Z');

test('inspeciona vazio, v1, v2, corrompido e desconhecido sem escrever', () => {
  assert.equal(inspectState(null).status, 'empty');
  assert.equal(inspectState('').status, 'empty');
  assert.equal(inspectState(SEED_V1).status, 'v1');
  assert.equal(inspectState(SEED_V1).schemaVersion, 1);
  assert.equal(inspectState(CORRUPT).status, 'corrupt');
  assert.equal(inspectState('{"userId":"x"}').status, 'corrupt');
  assert.equal(inspectState('[]').status, 'corrupt');
  assert.equal(inspectState(UNKNOWN_V99).status, 'unsupported');
  assert.equal(inspectState(UNKNOWN_V99).schemaVersion, 99);
  assert.equal(inspectState('{"schemaVersion":"1"}').status, 'unsupported');
  const v2 = migrateV1ToV2(JSON.parse(SEED_V1), { now: NOW, migrationId: 'mig-teste' });
  assert.equal(inspectState(JSON.stringify(v2)).status, 'v2');
});

test('migra v1 para v2 preservando progresso, favoritos, sessao suspensa e voz', () => {
  const v1 = JSON.parse(SEED_V1);
  const copy = structuredClone(v1);
  const v2 = migrateV1ToV2(v1, { now: NOW, migrationId: 'mig-teste-1' });

  assert.deepEqual(v1, copy, 'nao altera o objeto v1 recebido');
  assert.equal(v2.schemaVersion, 2);
  assert.deepEqual(v2.migration, {
    fromVersion: 1,
    appliedAt: '2026-12-22T10:00:00.000Z',
    migrationId: 'mig-teste-1',
    count: 1,
  });
  assert.equal(v2.userId, 'aluno-demo-001');
  assert.deepEqual(v2.progress.levels, [
    { level: 1, completed: true, bestScore: 850, stars: 3, attempts: 3 },
    { level: 2, completed: true, bestScore: 720, stars: 2, attempts: 5 },
    { level: 3, completed: false, bestScore: 410, stars: 1, attempts: 2 },
    { level: 4, completed: false, bestScore: 0, stars: 0, attempts: 0 },
  ]);
  assert.deepEqual(v2.favorites, ['word-bank', 'word-spring', 'word-match', 'word-light']);
  assert.deepEqual(v2.suspendedSession, v1.suspendedSession);
  assert.equal(v2.suspendedSession.pendingAnswer, 'juros compostos');
  assert.deepEqual(v2.voice, { enabled: true, rate: 0.9, pitch: 1.05, locale: 'en-US' });
  assert.equal(v2.voice.language, undefined);
  assert.deepEqual(validateV2(v2), []);
  assert.equal(validateMigratedState(v2).ok, true);
});

test('migracao preserva campos extras de v1, progresso e voz', () => {
  const v1 = JSON.parse(SEED_V1);
  v1.turma = 'demo-A1';
  v1.progress.streak = 7;
  v1.voice.voiceName = 'sintetica-1';
  const v2 = migrateV1ToV2(v1, { now: NOW, migrationId: 'mig-extras' });
  assert.equal(v2.turma, 'demo-A1');
  assert.equal(v2.progress.streak, 7);
  assert.equal(v2.voice.voiceName, 'sintetica-1');
  assert.equal(v2.voice.locale, 'en-US');
});

test('v1 invalido e recusado sem produzir v2', () => {
  const v1 = JSON.parse(SEED_V1);
  v1.voice.rate = 'depressa';
  v1.progress.levels['2'].stars = 9;
  const errors = validateV1(v1);
  assert.ok(errors.length >= 2);
  assert.throws(
    () => migrateV1ToV2(v1, { now: NOW, migrationId: 'mig-invalido' }),
    (error) => error instanceof BenchFormatError && error.code === 'V1_INVALID',
  );
});

test('ensureMigrated: v1 com app B migra; v2 nao migra outra vez; v1 com app A so le', () => {
  const migrated = ensureMigrated(SEED_V1, { appFormatVersion: 2, now: NOW, migrationId: 'mig-1' });
  assert.equal(migrated.action, 'migrated');
  assert.equal(migrated.state.migration.count, 1);

  const v2Raw = JSON.stringify(migrated.state);
  const again = ensureMigrated(v2Raw, { appFormatVersion: 2, now: NOW, migrationId: 'mig-2' });
  assert.equal(again.action, 'already-migrated');
  assert.equal(again.state.migration.count, 1);
  assert.equal(again.state.migration.migrationId, 'mig-1');
  assert.equal(again.wrote, undefined);

  const readOnly = ensureMigrated(SEED_V1, { appFormatVersion: 1, now: NOW });
  assert.equal(readOnly.action, 'read-only');
  assert.equal(readOnly.state.schemaVersion, 1);
});

test('formato desconhecido e JSON invalido ficam bloqueados e intactos', () => {
  const unknown = ensureMigrated(UNKNOWN_V99, { appFormatVersion: 2, now: NOW, migrationId: 'mig-x' });
  assert.equal(unknown.action, 'blocked');
  assert.equal(unknown.status, 'unsupported');
  assert.equal(unknown.schemaVersion, 99);
  assert.equal(unknown.state, null);

  const corrupt = ensureMigrated(CORRUPT, { appFormatVersion: 2, now: NOW, migrationId: 'mig-x' });
  assert.equal(corrupt.action, 'blocked');
  assert.equal(corrupt.status, 'corrupt');

  const backend = createMemoryBackend(UNKNOWN_V99);
  const opened = openState({ backend, appFormatVersion: 2, now: NOW, createId: () => 'mig-x' });
  assert.equal(opened.action, 'blocked');
  assert.equal(opened.wrote, false);
  assert.equal(backend.writes, 0);
  assert.equal(backend.raw, UNKNOWN_V99);

  const backendCorrupt = createMemoryBackend(CORRUPT);
  const openedCorrupt = openState({ backend: backendCorrupt, appFormatVersion: 2, now: NOW });
  assert.equal(openedCorrupt.action, 'blocked');
  assert.equal(backendCorrupt.writes, 0);
  assert.equal(backendCorrupt.raw, CORRUPT);
});

test('v2 invalido tambem fica bloqueado sem escrita', () => {
  const v2 = migrateV1ToV2(JSON.parse(SEED_V1), { now: NOW, migrationId: 'mig-v2' });
  v2.progress.levels[0].bestScore = 'muitos';
  const raw = JSON.stringify(v2);
  const backend = createMemoryBackend(raw);
  const opened = openState({ backend, appFormatVersion: 2, now: NOW });
  assert.equal(opened.action, 'blocked');
  assert.equal(opened.status, 'corrupt');
  assert.equal(backend.writes, 0);
  assert.equal(backend.raw, raw);
});

test('abrir v1 com B grava uma vez; reabrir nao volta a gravar', () => {
  const backend = createMemoryBackend(SEED_V1);
  const first = openState({ backend, appFormatVersion: 2, now: NOW, createId: () => 'mig-1' });
  assert.equal(first.action, 'migrated');
  assert.equal(first.wrote, true);
  assert.equal(backend.writes, 1);
  const v2Raw = backend.raw;
  assert.equal(JSON.parse(v2Raw).schemaVersion, 2);
  assert.equal(JSON.parse(v2Raw).migration.count, 1);

  const second = openState({ backend, appFormatVersion: 2, now: NOW, createId: () => 'mig-2' });
  assert.equal(second.action, 'already-migrated');
  assert.equal(second.wrote, false);
  assert.equal(backend.writes, 1);
  assert.equal(backend.raw, v2Raw);
  assert.equal(JSON.parse(backend.raw).migration.migrationId, 'mig-1');
});

test('falha antes de guardar mantem v1 intacto e a segunda abertura recupera', () => {
  const before = createMemoryBackend(SEED_V1);
  const failing = createFaultyBackend(SEED_V1, 'before-write');
  const first = openState({ backend: failing, appFormatVersion: 2, now: NOW, createId: () => 'mig-falha' });
  assert.equal(first.action, 'write-failed');
  assert.equal(first.wrote, false);
  assert.equal(first.persisted, false);
  assert.equal(failing.raw, SEED_V1);
  assert.equal(failing.writes, 0);
  assert.equal(before.raw, SEED_V1);

  const second = openState({ backend: failing, appFormatVersion: 2, now: NOW, createId: () => 'mig-segunda' });
  // Ainda com falha: continua bloqueado, sem perder dados.
  assert.equal(second.action, 'write-failed');
  assert.equal(failing.raw, SEED_V1);

  const healthy = createMemoryBackend(failing.raw);
  const third = openState({ backend: healthy, appFormatVersion: 2, now: NOW, createId: () => 'mig-boa' });
  assert.equal(third.action, 'migrated');
  assert.equal(healthy.writes, 1);
  const migrated = JSON.parse(healthy.raw);
  assert.equal(migrated.migration.count, 1);
  assert.equal(compareBusinessStates(JSON.parse(SEED_V1), migrated).ok, true);
});

test('falha depois de guardar deixa v2 e a reabertura nao migra outra vez', () => {
  const backend = createFaultyBackend(SEED_V1, 'after-write');
  const first = openState({ backend, appFormatVersion: 2, now: NOW, createId: () => 'mig-depois' });
  assert.equal(first.action, 'write-failed');
  assert.equal(first.persisted, true);
  assert.equal(backend.writes, 1);
  const persisted = JSON.parse(backend.raw);
  assert.equal(persisted.schemaVersion, 2);
  assert.equal(persisted.migration.count, 1);

  const healthy = createMemoryBackend(backend.raw);
  const second = openState({ backend: healthy, appFormatVersion: 2, now: NOW, createId: () => 'mig-outra' });
  assert.equal(second.action, 'already-migrated');
  assert.equal(healthy.writes, 0);
  assert.equal(healthy.raw, backend.raw);
  assert.equal(JSON.parse(healthy.raw).migration.migrationId, 'mig-depois');
  assert.equal(compareBusinessStates(JSON.parse(SEED_V1), JSON.parse(healthy.raw)).ok, true);
});

test('compareBusinessStates aceita v1->v2 igual e deteta alteracoes', () => {
  const v1 = JSON.parse(SEED_V1);
  const v2 = migrateV1ToV2(v1, { now: NOW, migrationId: 'mig-cmp' });
  const same = compareBusinessStates(v1, v2);
  assert.equal(same.ok, true);
  assert.deepEqual(same.differences, []);
  assert.deepEqual(extractBusinessState(v1), extractBusinessState(v2));

  const altered = structuredClone(v2);
  altered.progress.levels[1].bestScore = 0;
  altered.favorites.pop();
  altered.suspendedSession.pendingAnswer = '';
  altered.voice.rate = 1.5;
  const diff = compareBusinessStates(v1, altered);
  assert.equal(diff.ok, false);
  const paths = diff.differences.map((item) => item.path).sort();
  assert.deepEqual(paths, ['favorites', 'levels.2.bestScore', 'suspendedSession.pendingAnswer', 'voice.rate']);

  const missing = structuredClone(v2);
  missing.progress.levels = missing.progress.levels.filter((level) => level.level !== 4);
  const diffMissing = compareBusinessStates(v1, missing);
  assert.equal(diffMissing.ok, false);
  assert.ok(diffMissing.differences.some((item) => item.path === 'levels.4'));
});
