#!/usr/bin/env node
// Gera relatorios de exemplo com o adb simulado (sem Android real).
// Os relatorios ficam marcados como ambiente=simulador-local e instalacaoPorCima=NAO_EXECUTADA.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fakeAdb = path.join(root, 'tests', 'helpers', 'fake-adb.js');
const fakeAapt = path.join(root, 'tests', 'helpers', 'fake-aapt2.js');
const fakeSigner = path.join(root, 'tests', 'helpers', 'fake-apksigner.js');
const work = path.join(root, '.tmp-examples');
const docs = path.join(root, 'docs', 'relatorios');
fs.mkdirSync(work, { recursive: true });
fs.mkdirSync(docs, { recursive: true });

function makeState(overrides = {}) {
  return {
    devices: [
      {
        serial: 'simulator-local',
        kind: 'simulator',
        model: 'Simulador local',
        android: '14',
        qemu: '0',
        hardware: 'bench',
        characteristics: 'bench-simulator',
      },
    ],
    packages: {},
    scenario: 'success',
    installLog: [],
    ...overrides,
  };
}

function writeApk(name, metadata) {
  const file = path.join(work, name);
  fs.writeFileSync(file, JSON.stringify(metadata, null, 2));
  return file;
}

const apkA = writeApk('app-a.apk', {
  package: 'com.fluentia.world.bench',
  versionCode: 1,
  versionName: '1.0-bench-A',
  signer: 'bench-test-key',
  formatVersion: 1,
  debuggable: true,
});
const apkB = writeApk('app-b.apk', {
  package: 'com.fluentia.world.bench',
  versionCode: 2,
  versionName: '2.0-bench-B',
  signer: 'bench-test-key',
  formatVersion: 2,
  debuggable: true,
});
const apkWrongSigner = writeApk('app-b-outra-chave.apk', {
  package: 'com.fluentia.world.bench',
  versionCode: 2,
  versionName: '2.0-bench-B',
  signer: 'outra-chave-de-teste',
  formatVersion: 2,
  debuggable: true,
});
const apkWrongPackage = writeApk('app-b-outro-pacote.apk', {
  package: 'com.fluentia.world.bench.outro',
  versionCode: 2,
  versionName: '2.0-bench-B',
  signer: 'bench-test-key',
  formatVersion: 2,
  debuggable: true,
});
const apkOldVersion = writeApk('app-b-versao-1.apk', {
  package: 'com.fluentia.world.bench',
  versionCode: 1,
  versionName: '1.0-bench-B',
  signer: 'bench-test-key',
  formatVersion: 2,
  debuggable: true,
});

const cases = [
  { name: 'sucesso', scenario: 'success', apkB: apkB, state: makeState() },
  { name: 'falha-recuperavel', scenario: 'migration-failure', apkB: apkB, state: makeState() },
  { name: 'interrupcao-depois-de-guardar', scenario: 'after-write-interruption', apkB: apkB, state: makeState() },
  { name: 'formato-desconhecido', scenario: 'unknown-format', apkB: apkB, state: makeState() },
  { name: 'rejeitada-assinatura', scenario: 'success', apkB: apkWrongSigner, state: makeState() },
  { name: 'rejeitada-pacote', scenario: 'success', apkB: apkWrongPackage, state: makeState() },
  { name: 'rejeitada-versao', scenario: 'success', apkB: apkOldVersion, state: makeState() },
  { name: 'nao-executada-sem-dispositivo', scenario: 'success', apkB: apkB, state: makeState({ devices: [] }) },
  { name: 'emulador-android', scenario: 'success', apkB: apkB, state: makeState({
    devices: [{
      serial: 'emulator-5554', kind: 'emulator', model: 'Bench Emulator', android: '14',
      qemu: '1', hardware: 'ranchu', characteristics: 'emulator', simulated: true,
    }],
  }) },
  { name: 'aparelho-fisico', scenario: 'success', apkB: apkB, state: makeState({
    devices: [{
      serial: 'R58M-BENCH', kind: 'physical', model: 'Pixel 8 Bench', android: '15',
      qemu: '0', hardware: 'qcom', characteristics: 'phone', simulated: true,
    }],
  }) },
];

const summary = [];
for (const item of cases) {
  const statePath = path.join(work, `${item.name}.state.json`);
  fs.writeFileSync(statePath, JSON.stringify(item.state, null, 2));
  const reportPath = path.join(docs, `${item.name}.json`);
  const result = spawnSync(process.execPath, [
    path.join(root, 'tools', 'update-bench.js'),
    '--apk-a', apkA,
    '--apk-b', item.apkB,
    '--scenario', item.scenario,
    '--adb', fakeAdb,
    '--aapt2', fakeAapt,
    '--apksigner', fakeSigner,
    '--package', 'com.fluentia.world.bench',
    '--receiver', 'com.fluentia.bench.BenchControlReceiver',
    '--report', reportPath,
    '--timeout', '3',
  ], {
    encoding: 'utf8',
    env: {
      ...process.env,
      FAKE_ADB_STATE: statePath,
      FAKE_BENCH_ROOT: root,
    },
  });
  const report = fs.existsSync(reportPath) ? JSON.parse(fs.readFileSync(reportPath, 'utf8')) : null;
  summary.push({
    name: item.name,
    exitCode: result.status,
    resultado: report ? report.resultado : 'sem relatorio',
    ambiente: report ? report.ambiente : '-',
    instalacaoPorCima: report ? report.instalacaoPorCima : '-',
    motivoRejeicao: report ? report.motivoRejeicao : null,
    dadosPreservados: report ? report.dadosPreservados : null,
  });
  if (result.status !== 0 && result.stderr) {
    console.error(`${item.name}: ${result.stderr.trim()}`);
  }
}
console.log(JSON.stringify(summary, null, 2));
fs.rmSync(work, { recursive: true, force: true });
