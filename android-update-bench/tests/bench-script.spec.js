import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FAKE_ADB = path.join(HERE, 'helpers', 'fake-adb.js');
const FAKE_AAPT = path.join(HERE, 'helpers', 'fake-aapt2.js');
const FAKE_SIGNER = path.join(HERE, 'helpers', 'fake-apksigner.js');
const PKG = 'com.fluentia.world.bench';
const RECEIVER = 'com.fluentia.bench.BenchControlReceiver';
for (const helper of [FAKE_ADB, FAKE_AAPT, FAKE_SIGNER]) fs.chmodSync(helper, 0o755);

const APK_A = {
  package: PKG,
  versionCode: 1,
  versionName: '1.0-bench-A',
  signer: 'bench-test-key',
  formatVersion: 1,
  debuggable: true,
};
const APK_B = {
  package: PKG,
  versionCode: 2,
  versionName: '2.0-bench-B',
  signer: 'bench-test-key',
  formatVersion: 2,
  debuggable: true,
};

const EMULATOR = {
  serial: 'emulator-5554', kind: 'emulator', model: 'Bench Emulator', android: '14',
  qemu: '1', hardware: 'ranchu', characteristics: 'emulator',
};
const PHYSICAL = {
  serial: 'R58M-BENCH', kind: 'physical', model: 'Pixel 8 Bench', android: '15',
  qemu: '0', hardware: 'qcom', characteristics: 'phone',
};
const SIMULATOR = {
  serial: 'simulator-local', kind: 'simulator', model: 'Simulador local', android: '14',
  qemu: '0', hardware: 'bench', characteristics: 'bench-simulator',
};

function makeWork() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fluentia-bench-'));
  const writeApk = (name, meta) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, JSON.stringify(meta, null, 2));
    return file;
  };
  return {
    dir,
    apkA: writeApk('a.apk', APK_A),
    apkB: writeApk('b.apk', APK_B),
    writeApk,
    statePath: path.join(dir, 'state.json'),
    reportPath: path.join(dir, 'relatorio.json'),
  };
}

function writeState(work, overrides = {}) {
  const state = {
    devices: [EMULATOR],
    packages: {},
    scenario: 'success',
    installLog: [],
    ...overrides,
  };
  fs.writeFileSync(work.statePath, JSON.stringify(state, null, 2));
  return state;
}

function readFakeState(work) {
  return JSON.parse(fs.readFileSync(work.statePath, 'utf8'));
}

function readReport(work) {
  return JSON.parse(fs.readFileSync(work.reportPath, 'utf8'));
}

function runBench(work, extraArgs = [], { apksigner = FAKE_SIGNER } = {}) {
  const args = [
    path.join(ROOT, 'tools', 'update-bench.js'),
    '--apk-a', work.apkA,
    '--apk-b', work.apkB,
    '--adb', FAKE_ADB,
    '--aapt2', FAKE_AAPT,
    '--package', PKG,
    '--receiver', RECEIVER,
    '--report', work.reportPath,
    '--timeout', '3',
    ...extraArgs,
  ];
  if (apksigner) args.push('--apksigner', apksigner);
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    env: {
      ...process.env,
      FAKE_ADB_STATE: work.statePath,
      FAKE_BENCH_ROOT: ROOT,
    },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, report: readReport(work) };
}

function assertNoUnsafeCommands(work) {
  const state = readFakeState(work);
  const log = state.log || [];
  assert.equal(log.filter((entry) => ['uninstall', 'pm-clear', 'install-sem-r'].includes(entry.cmd)).length, 0,
    'o script nunca pode desinstalar, limpar dados nem instalar sem -r');
}

test('caso de sucesso em emulador Android', () => {
  const work = makeWork();
  writeState(work, { devices: [EMULATOR] });
  const { status, report, stderr } = runBench(work, ['--scenario', 'success']);
  assert.equal(stderr.includes('Erro inesperado'), false, stderr);
  assert.equal(status, 0);
  assert.equal(report.resultado, 'passou');
  assert.equal(report.ambiente, 'emulador-android');
  assert.equal(report.instalacaoPorCima, 'executada');
  assert.equal(report.simulado, false);
  assert.equal(report.dadosPreservados, true);
  assert.equal(report.comparacao.ok, true);
  assert.equal(report.migracao.aplicada, true);
  assert.equal(report.migracao.vezes, 1);
  assert.equal(report.idempotencia.semNovaEscrita, true);
  assert.equal(report.idempotencia.countUm, true);
  assert.equal(report.antes.schemaVersion, 1);
  assert.equal(report.depois.schemaVersion, 2);
  assert.equal(report.antes.biz.suspendedSession.pendingAnswer, 'juros compostos');

  const state = readFakeState(work);
  assert.equal(state.packages[PKG].versionCode, 2);
  assert.equal(state.packages[PKG].formatVersion, 2);
  const migrated = JSON.parse(state.packages[PKG].files['fluentia-bench-state.json']);
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.migration.count, 1);
  assert.ok((state.log || []).some((entry) => entry.cmd === 'install' && entry.keepData && entry.ok));
  assertNoUnsafeCommands(work);
});

test('caso de sucesso em aparelho fisico', () => {
  const work = makeWork();
  writeState(work, { devices: [PHYSICAL] });
  const { status, report } = runBench(work);
  assert.equal(status, 0);
  assert.equal(report.ambiente, 'aparelho-fisico');
  assert.equal(report.instalacaoPorCima, 'executada');
  assert.equal(report.simulado, false);
  assert.equal(report.resultado, 'passou');
  assertNoUnsafeCommands(work);
});

test('adb simulado com aparelho classificado como emulador nao declara instalacao real', () => {
  const work = makeWork();
  writeState(work, { devices: [{ ...EMULATOR, simulated: true }] });
  const { status, report } = runBench(work);
  assert.equal(status, 0);
  assert.equal(report.ambiente, 'emulador-android');
  assert.equal(report.simulado, true);
  assert.equal(report.instalacaoPorCima, 'NAO_EXECUTADA');
  assert.equal(report.resultado, 'passou');
});

test('simulador local: ensaia a logica mas marca instalacao por cima como NAO_EXECUTADA', () => {
  const work = makeWork();
  writeState(work, { devices: [SIMULATOR] });
  const { status, report } = runBench(work);
  assert.equal(status, 0);
  assert.equal(report.ambiente, 'simulador-local');
  assert.equal(report.simulado, true);
  assert.equal(report.instalacaoPorCima, 'NAO_EXECUTADA');
  assert.equal(report.resultado, 'passou');
  assert.ok(report.avisos.some((text) => text.includes('adb simulado')));
});

test('falha de migracao recuperavel: antes de guardar mantem v1 e a segunda abertura migra uma vez', () => {
  const work = makeWork();
  writeState(work);
  const { status, report } = runBench(work, ['--scenario', 'migration-failure']);
  assert.equal(status, 0);
  assert.equal(report.resultado, 'passou');
  assert.equal(report.dadosPreservados, true);
  assert.equal(report.migracao.falhaRecuperavel.detectada, true);
  assert.equal(report.migracao.falhaRecuperavel.recuperada, true);
  assert.equal(report.migracao.vezes, 1);
  assert.equal(report.comparacao.ok, true);
  assert.equal(report.idempotencia.semNovaEscrita, true);
  assert.ok(report.passos.some((step) => step.passo === 'Falha antes de guardar' && step.ok));

  const state = readFakeState(work);
  const log = state.log.filter((entry) => entry.cmd === 'open');
  assert.equal(log.length, 3, 'duas aberturas de B (falha + recuperacao) e uma reabertura');
  assert.equal(log[0].openResult, 'write-failed-before-write');
  assert.equal(log[0].schemaAfter, 1);
  assert.equal(log[1].openResult, 'migrated');
  assert.equal(log[2].openResult, 'already-migrated');
  assertNoUnsafeCommands(work);
});

test('interrupcao depois de guardar: v2 fica gravado e reabrir nao migra outra vez', () => {
  const work = makeWork();
  writeState(work);
  const { status, report } = runBench(work, ['--scenario', 'after-write-interruption']);
  assert.equal(status, 0);
  assert.equal(report.resultado, 'passou');
  assert.equal(report.dadosPreservados, true);
  assert.equal(report.migracao.vezes, 1);
  assert.equal(report.migracao.interrupcaoDepoisDeGuardar.detectada, true);
  assert.equal(report.migracao.interrupcaoDepoisDeGuardar.ficheiroGravado, true);
  assert.equal(report.idempotencia.semNovaEscrita, true);
  assert.equal(report.comparacao.ok, true);

  const state = readFakeState(work);
  const opens = state.log.filter((entry) => entry.cmd === 'open');
  assert.equal(opens[0].openResult, 'write-failed-after-write');
  assert.equal(opens[0].schemaAfter, 2);
  assert.equal(opens[1].openResult, 'already-migrated');
  const migrated = JSON.parse(state.packages[PKG].files['fluentia-bench-state.json']);
  assert.equal(migrated.migration.count, 1);
  assertNoUnsafeCommands(work);
});

test('formato desconhecido nao e substituido nem apagado', () => {
  const work = makeWork();
  writeState(work);
  const { status, report } = runBench(work, ['--scenario', 'unknown-format']);
  assert.equal(status, 0);
  assert.equal(report.resultado, 'passou');
  assert.equal(report.migracao.bloqueada, true);
  assert.equal(report.migracao.aplicada, false);
  assert.equal(report.dadosPreservados, true);
  assert.equal(report.antes.schemaVersion, 99);
  assert.equal(report.depois.schemaVersion, 99);
  assert.equal(report.antes.rawHash, report.depois.rawHash);
  const state = readFakeState(work);
  const expected = fs.readFileSync(path.join(ROOT, 'fixtures', 'unknown-format-v99.json'), 'utf8');
  assert.equal(state.packages[PKG].files['fluentia-bench-state.json'], expected);
  assertNoUnsafeCommands(work);
});

for (const variant of [
  { name: 'assinatura', overrides: { signer: 'outra-chave-de-teste' }, motivo: 'assinatura' },
  { name: 'pacote', overrides: { package: 'com.fluentia.world.bench.outro' }, motivo: 'pacote' },
  { name: 'versao', overrides: { versionCode: 1 }, motivo: 'versao' },
]) {
  test(`atualizacao rejeitada por ${variant.name} para sem perda de dados`, () => {
    const work = makeWork();
    work.apkB = work.writeApk(`b-${variant.name}.apk`, { ...APK_B, ...variant.overrides });
    writeState(work);
    const { status, report } = runBench(work);
    assert.equal(status, 2);
    assert.equal(report.resultado, 'rejeitada');
    assert.equal(report.motivoRejeicao, variant.motivo);
    assert.equal(report.rejeicao.origem, 'pre-verificacao');
    assert.equal(report.dadosPreservados, true);
    assert.equal(report.antes.rawHash, report.depois.rawHash);
    assert.equal(report.apks.b.package, variant.overrides.package || PKG);
    const state = readFakeState(work);
    assert.equal(state.packages[PKG].versionCode, 1, 'a versao A continua instalada e intacta');
    assert.equal(Object.keys(state.packages).length, 1);
    assertNoUnsafeCommands(work);
  });
}

test('rejeicao por assinatura vinda do adb tambem para e explica', () => {
  const work = makeWork();
  writeState(work, { scenario: 'reject-signature-adb' });
  const { status, report } = runBench(work, [], { apksigner: null });
  assert.equal(status, 2);
  assert.equal(report.resultado, 'rejeitada');
  assert.equal(report.motivoRejeicao, 'assinatura');
  assert.equal(report.rejeicao.origem, 'adb');
  assert.match(report.motivo, /INSTALL_FAILED_UPDATE_INCOMPATIBLE/);
  assert.equal(report.dadosPreservados, true);
  const state = readFakeState(work);
  assert.equal(state.packages[PKG].versionCode, 1);
  assertNoUnsafeCommands(work);
});

test('rejeicao por versao vinda do adb tambem para e explica', () => {
  const work = makeWork();
  writeState(work, { scenario: 'reject-version-adb' });
  const { status, report } = runBench(work, [], { apksigner: null });
  assert.equal(status, 2);
  assert.equal(report.resultado, 'rejeitada');
  assert.equal(report.motivoRejeicao, 'versao');
  assert.equal(report.rejeicao.origem, 'adb');
  assert.match(report.motivo, /VERSION_DOWNGRADE|downgrade/i);
  assert.equal(report.dadosPreservados, true);
  assertNoUnsafeCommands(work);
});

test('sem dispositivo: procedimento pronto e instalacao por cima NAO EXECUTADA', () => {
  const work = makeWork();
  writeState(work, { devices: [] });
  const { status, report } = runBench(work);
  assert.equal(status, 0);
  assert.equal(report.resultado, 'nao-executada');
  assert.equal(report.instalacaoPorCima, 'NAO_EXECUTADA');
  assert.equal(report.ambiente, 'nenhum');
  assert.match(report.motivo, /NAO EXECUTADA/);
  const state = readFakeState(work);
  assert.equal((state.log || []).length, 0);
});

test('dispositivo com versao B instalada e bloqueado sem desinstalar nem limpar', () => {
  const work = makeWork();
  writeState(work, {
    packages: {
      [PKG]: {
        versionCode: 2, versionName: '2.0-bench-B', signer: 'bench-test-key',
        formatVersion: 2, debuggable: true, files: {}, fault: 'none',
      },
    },
  });
  const { status, report } = runBench(work);
  assert.equal(status, 1);
  assert.equal(report.resultado, 'bloqueada');
  assert.match(report.motivo, /nao desinstala nem limpa dados/);
  const state = readFakeState(work);
  assert.equal(state.packages[PKG].versionCode, 2);
  assertNoUnsafeCommands(work);
});

test('APK de producao (nao depuravel) e recusada antes de instalar', () => {
  const work = makeWork();
  work.apkB = work.writeApk('b-release.apk', { ...APK_B, debuggable: false });
  writeState(work);
  const { status, report } = runBench(work);
  assert.equal(status, 1);
  assert.equal(report.resultado, 'bloqueada');
  assert.match(report.motivo, /debuggable/);
  const state = readFakeState(work);
  assert.equal(Object.keys(state.packages).length, 0);
  assertNoUnsafeCommands(work);
});

test('dry-run nao instala nada e pre-verifica a atualizacao', () => {
  const work = makeWork();
  writeState(work);
  const { status, report } = runBench(work, ['--dry-run']);
  assert.equal(status, 0);
  assert.equal(report.resultado, 'nao-executada');
  assert.equal(report.instalacaoPorCima, 'NAO_EXECUTADA');
  const state = readFakeState(work);
  assert.equal(Object.keys(state.packages).length, 0);
  assert.equal((state.log || []).length, 0);
});
