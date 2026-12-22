#!/usr/bin/env node
// Bancada local de atualizacao Android por cima, sem perda de progresso.
// Uso: node tools/update-bench.js --apk-a A.apk --apk-b B.apk [opcoes]
// Nunca desinstala a app nem limpa dados. So usa adb install -r (manter dados).

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compareBusinessStates,
  extractBusinessState,
  inspectState,
  summarizeState,
  validateMigratedState,
} from '../bench-core/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BENCH_ROOT = path.resolve(HERE, '..');
const DEFAULT_PACKAGE = 'com.fluentia.world.bench';
const DEFAULT_ACTIVITY = 'com.fluentia.bench.MainActivity';
const DEFAULT_RECEIVER = 'com.fluentia.bench.BenchControlReceiver';
const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_REJECTED = 2;
const EXIT_LOST = 3;

const HELP = `Bancada de atualizacao Android por cima (Fluentia World)

Uso:
  node tools/update-bench.js --apk-a <A.apk> --apk-b <B.apk> [opcoes]

Opcoes:
  --device <serial>       serial do dispositivo (obrigatorio se houver varios)
  --adb <caminho>         executavel adb (ou BENCH_ADB)
  --aapt2 <caminho>       aapt2/aapt para ler as APKs (ou BENCH_AAPT2)
  --apksigner <caminho>   apksigner para ler o certificado (ou BENCH_APKSIGNER)
  --package <id>          applicationId (por omissao lido das APKs)
  --activity <classe>     activity principal (por omissao ${DEFAULT_ACTIVITY})
  --receiver <classe>     receiver de teste (por omissao ${DEFAULT_RECEIVER})
  --scenario <nome>       success | migration-failure | after-write-interruption | unknown-format
  --report <ficheiro>     escreve relatorio JSON (e .md ao lado)
  --timeout <segundos>    espera pela migracao (por omissao 20)
  --dry-run               so valida pre-condicoes; nao instala
  --help                  mostra esta ajuda

Codigos de saida: 0 passou/nao executada; 1 erro ou bloqueio;
2 atualizacao rejeitada; 3 dados perdidos ou migracao falhada.

Esta bancada so aceita APKs de teste (android:debuggable=true) e nunca
executa uninstall nem pm clear.`;

function parseArgs(argv) {
  const args = {
    scenario: 'success',
    timeout: 20,
    dryRun: false,
    allExamples: false,
  };
  const takesValue = new Set([
    'apk-a', 'apk-b', 'device', 'adb', 'aapt2', 'apksigner', 'package',
    'activity', 'receiver', 'scenario', 'report', 'timeout',
  ]);
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
    } else if (token === '--dry-run') {
      args.dryRun = true;
    } else if (token === '--all-examples') {
      args.allExamples = true;
    } else if (token.startsWith('--')) {
      const name = token.slice(2);
      if (!takesValue.has(name)) throw new Error(`Opcao desconhecida: ${token}`);
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`Falta o valor de ${token}`);
      i += 1;
      if (name === 'timeout') {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed <= 0) throw new Error('--timeout tem de ser um numero > 0');
        args.timeout = parsed;
      } else {
        const key = name === 'apk-a' ? 'apkA' : name === 'apk-b' ? 'apkB' : name;
        args[key] = value;
      }
    } else {
      throw new Error(`Argumento inesperado: ${token}`);
    }
  }
  if (!['success', 'migration-failure', 'after-write-interruption', 'unknown-format'].includes(args.scenario)) {
    throw new Error(`Cenario desconhecido: ${args.scenario}`);
  }
  return args;
}

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function findInPath(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.join(dir, name);
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

function findBuildTool(name, explicit) {
  if (explicit) return isExecutable(explicit) ? explicit : null;
  const envKey = name === 'aapt2' ? 'BENCH_AAPT2' : 'BENCH_APKSIGNER';
  if (process.env[envKey]) return isExecutable(process.env[envKey]) ? process.env[envKey] : null;
  const direct = findInPath(name);
  if (direct) return direct;
  const sdkRoots = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT].filter(Boolean);
  for (const sdk of sdkRoots) {
    const buildTools = path.join(sdk, 'build-tools');
    if (!fs.existsSync(buildTools)) continue;
    const versions = fs.readdirSync(buildTools).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions) {
      const candidate = path.join(buildTools, version, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
}

function displayPath(file) {
  const resolved = path.resolve(file);
  const relative = path.relative(BENCH_ROOT, resolved);
  if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join('/');
  }
  return path.basename(resolved);
}

function runAdb(adbPath, serial, adbArgs, timeout = 30000) {
  const fullArgs = serial ? ['-s', serial, ...adbArgs] : [...adbArgs];
  const result = spawnSync(adbPath, fullArgs, {
    encoding: 'utf8',
    timeout,
    env: process.env,
  });
  if (result.error) {
    return { ok: false, status: null, stdout: '', stderr: String(result.error.message || result.error) };
  }
  return {
    ok: result.status === 0,
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

function listDevices(adbPath) {
  const res = runAdb(adbPath, null, ['devices', '-l']);
  if (!res.ok) throw new Error(`adb devices falhou: ${(res.stderr || res.stdout).trim()}`);
  const devices = [];
  for (const line of res.stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('List of devices')) continue;
    if (trimmed.startsWith('*')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts.length < 2) continue;
    const [serial, state] = parts;
    devices.push({ serial, state, detail: trimmed });
  }
  return devices;
}

function classifyDevice(adbPath, serial) {
  const prop = (name) => {
    const res = runAdb(adbPath, serial, ['shell', 'getprop', name], 10000);
    return res.ok ? res.stdout.trim() : '';
  };
  const qemu = prop('ro.kernel.qemu');
  const characteristics = prop('ro.build.characteristics');
  const hardware = prop('ro.hardware');
  const model = prop('ro.product.model');
  const android = prop('ro.build.version.release');
  const simulated = prop('ro.bench.simulated') === '1';
  let type = 'desconhecido';
  if (characteristics.toLowerCase().includes('bench-simulator')) {
    type = 'simulador-local';
  } else if (
    qemu === '1' ||
    /goldfish|ranchu|cuttlefish|emulator/i.test(hardware) ||
    characteristics.toLowerCase().includes('emulator')
  ) {
    type = 'emulador-android';
  } else if (android) {
    type = 'aparelho-fisico';
  }
  return { serial, type, qemu, characteristics, hardware, model, android, simulated };
}

function readApkInfo(apkPath, { aapt2, apksigner }) {
  const errors = [];
  const info = { caminho: displayPath(apkPath), package: null, versionCode: null, versionName: null, debuggable: null, certSha256: null };
  if (!aapt2) {
    errors.push('aapt2/aapt nao encontrado: nao e possivel confirmar pacote e versao das APKs.');
    return { info, errors };
  }
  const aapt = spawnSync(aapt2, ['dump', 'badging', apkPath], { encoding: 'utf8', timeout: 30000 });
  if (aapt.status !== 0) {
    errors.push(`aapt2 dump badging falhou para ${path.basename(apkPath)}: ${(aapt.stderr || aapt.stdout || '').trim()}`);
    return { info, errors };
  }
  const out = aapt.stdout || '';
  const match = out.match(/package:\s+name='([^']+)'\s+versionCode='(\d+)'\s+versionName='([^']*)'/);
  if (match) {
    info.package = match[1];
    info.versionCode = Number(match[2]);
    info.versionName = match[3];
  } else {
    errors.push(`Nao foi possivel ler package/versionCode de ${path.basename(apkPath)}.`);
  }
  info.debuggable = /application-debuggable/.test(out);
  if (apksigner) {
    const signer = spawnSync(apksigner, ['verify', '--print-certs', apkPath], { encoding: 'utf8', timeout: 30000 });
    if (signer.status !== 0) {
      errors.push(`apksigner verify falhou para ${path.basename(apkPath)}: ${(signer.stderr || signer.stdout || '').trim()}`);
    } else {
      const digest = (signer.stdout || '').match(/certificate SHA-256 digest:\s*([0-9a-fA-F:]+)/);
      if (digest) info.certSha256 = digest[1].replace(/:/g, '').toLowerCase();
    }
  }
  return { info, errors };
}

function precheckUpgrade(infoA, infoB) {
  if (infoA.package && infoB.package && infoA.package !== infoB.package) {
    return {
      reason: 'pacote',
      detail: `A APK B tem o pacote "${infoB.package}", diferente do pacote da APK A ("${infoA.package}"). O Android instalaria outra app, nao faria atualizacao por cima. Nada foi instalado.`,
    };
  }
  if (infoA.versionCode !== null && infoB.versionCode !== null && !(infoB.versionCode > infoA.versionCode)) {
    return {
      reason: 'versao',
      detail: `A APK B tem versionCode ${infoB.versionCode}, que nao e maior do que o versionCode ${infoA.versionCode} da APK A. A atualizacao precisa de versao crescente. Nada foi instalado.`,
    };
  }
  if (infoA.certSha256 && infoB.certSha256 && infoA.certSha256 !== infoB.certSha256) {
    return {
      reason: 'assinatura',
      detail: `A APK B tem um certificado diferente do da APK A (SHA-256 A=${infoA.certSha256.slice(0, 16)}... B=${infoB.certSha256.slice(0, 16)}...). O Android rejeita a atualizacao por cima com INSTALL_FAILED_UPDATE_INCOMPATIBLE. Nada foi instalado.`,
    };
  }
  return null;
}

function classifyInstallFailure(output) {
  const text = String(output || '');
  if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match|signature.*mismatch/i.test(text)) {
    return { reason: 'assinatura', detail: `O Android rejeitou a atualizacao por assinatura diferente. A versao A e os dados ficaram intactos. Mensagem: ${text.trim()}` };
  }
  if (/INSTALL_FAILED_VERSION_DOWNGRADE|downgrade/i.test(text)) {
    return { reason: 'versao', detail: `O Android rejeitou a atualizacao por versao inferior (downgrade). A versao A e os dados ficaram intactos. Mensagem: ${text.trim()}` };
  }
  if (/INSTALL_FAILED_ALREADY_EXISTS|INSTALL_FAILED_DUPLICATE_PACKAGE|INSTALL_FAILED_CONFLICTING_PROVIDER/i.test(text)) {
    return { reason: 'pacote', detail: `O Android rejeitou a instalacao por conflito de pacote. A versao A e os dados ficaram intactos. Mensagem: ${text.trim()}` };
  }
  return { reason: 'outra', detail: `O Android rejeitou a instalacao. A versao A e os dados ficaram intactos. Mensagem: ${text.trim()}` };
}

function getInstalledPackage(adbPath, serial, pkg) {
  const res = runAdb(adbPath, serial, ['shell', 'dumpsys', 'package', pkg], 15000);
  if (!res.ok) return null;
  const out = res.stdout || '';
  const versionMatch = out.match(/versionCode=(\d+)/);
  if (!versionMatch) return null;
  return { versionCode: Number(versionMatch[1]) };
}

function installApk(adbPath, serial, apkPath) {
  const res = runAdb(adbPath, serial, ['install', '-r', apkPath], 180000);
  const output = `${res.stdout}\n${res.stderr}`.trim();
  return { ok: res.ok && /Success/i.test(output), status: res.status, output };
}

function broadcast(adbPath, serial, pkg, receiver, action, extras = {}) {
  const adbArgs = ['shell', 'am', 'broadcast', '-a', `${pkg}.action.${action}`, '-n', `${pkg}/${receiver}`];
  for (const [key, value] of Object.entries(extras)) {
    adbArgs.push('--es', key, String(value));
  }
  const res = runAdb(adbPath, serial, adbArgs, 15000);
  if (!res.ok) {
    throw new Error(`am broadcast ${action} falhou: ${(res.stderr || res.stdout).trim()}`);
  }
  return res;
}

function readDump(adbPath, serial, pkg) {
  const res = runAdb(adbPath, serial, ['exec-out', 'run-as', pkg, 'cat', 'files/bench-dump.json'], 15000);
  if (!res.ok) {
    throw new Error(`Nao foi possivel ler o ponto de teste (run-as cat files/bench-dump.json): ${(res.stderr || res.stdout).trim()}`);
  }
  try {
    return JSON.parse(res.stdout);
  } catch (error) {
    throw new Error(`O ponto de teste devolveu JSON invalido: ${error.message}`);
  }
}

function takeSnapshot(adbPath, serial, pkg, receiver) {
  broadcast(adbPath, serial, pkg, receiver, 'BENCH_DUMP');
  const dump = readDump(adbPath, serial, pkg);
  const raw = dump.raw === undefined ? null : dump.raw;
  const summary = summarizeState(raw);
  return {
    versionCode: dump.versionCode ?? null,
    versionName: dump.versionName ?? null,
    fileExists: Boolean(dump.fileExists),
    schemaVersion: summary.schemaVersion,
    migrationCount: summary.migrationCount,
    rawHash: dump.rawHash ?? (raw === null ? null : sha256(raw)),
    status: summary.status,
    biz: summary.state ? extractBusinessState(summary.state) : null,
    state: summary.state,
    raw,
    readAt: dump.readAt ?? null,
  };
}

function startApp(adbPath, serial, pkg, activity) {
  const res = runAdb(adbPath, serial, ['shell', 'am', 'start', '-n', `${pkg}/${activity}`], 20000);
  if (!res.ok) throw new Error(`am start falhou: ${(res.stderr || res.stdout).trim()}`);
}

function forceStop(adbPath, serial, pkg) {
  runAdb(adbPath, serial, ['shell', 'am', 'force-stop', pkg], 15000);
}

function publicSnapshot(snapshot) {
  if (!snapshot) return null;
  return {
    versionCode: snapshot.versionCode,
    versionName: snapshot.versionName,
    fileExists: snapshot.fileExists,
    schemaVersion: snapshot.schemaVersion,
    migrationCount: snapshot.migrationCount,
    rawHash: snapshot.rawHash,
    status: snapshot.status,
    biz: snapshot.biz,
  };
}

function renderMarkdown(report) {
  const lines = [];
  lines.push(`# Relatorio da bancada de atualizacao Android`);
  lines.push('');
  lines.push(`- Gerado em: ${report.geradoEm}`);
  lines.push(`- Cenario: ${report.cenario}`);
  lines.push(`- Ambiente: ${report.ambiente}`);
  lines.push(`- Dispositivo: ${report.dispositivo ? `${report.dispositivo.serial} (${report.dispositivo.type || report.dispositivo.tipo}, Android ${report.dispositivo.android || '?'})` : 'nenhum'}`);
  lines.push(`- Pacote: ${report.pacote || '-'}`);
  lines.push(`- Instalacao por cima: **${report.instalacaoPorCima}**`);
  lines.push(`- Resultado: **${report.resultado}**`);
  if (report.motivo) lines.push(`- Motivo: ${report.motivo}`);
  if (report.motivoRejeicao) lines.push(`- Tipo de rejeicao: ${report.motivoRejeicao}`);
  lines.push(`- Dados preservados: ${report.dadosPreservados === null ? 'nao avaliado' : report.dadosPreservados ? 'sim' : 'nao'}`);
  lines.push(`- Simulado (adb falso): ${report.simulado ? 'sim' : 'nao'}`);
  lines.push('');
  if (report.apks) {
    lines.push('## APKs');
    lines.push('');
    lines.push('| | Pacote | versionCode | versionName | Depuravel | Certificado SHA-256 |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const side of ['a', 'b']) {
      const apk = report.apks[side];
      if (!apk) continue;
      lines.push(`| ${side.toUpperCase()} | ${apk.package || '-'} | ${apk.versionCode ?? '-'} | ${apk.versionName || '-'} | ${apk.debuggable === null ? '-' : apk.debuggable ? 'sim' : 'nao'} | ${apk.certSha256 ? apk.certSha256.slice(0, 16) + '...' : '-'} |`);
    }
    lines.push('');
  }
  if (report.passos && report.passos.length) {
    lines.push('## Passos');
    lines.push('');
    for (const step of report.passos) {
      lines.push(`- [${step.ok ? 'x' : ' '}] ${step.passo}${step.detalhe ? ` — ${step.detalhe}` : ''}`);
    }
    lines.push('');
  }
  if (report.comparacao) {
    lines.push('## Comparacao antes/depois');
    lines.push('');
    lines.push(`- Iguais: ${report.comparacao.ok ? 'sim' : 'nao'}`);
    if (report.comparacao.differences && report.comparacao.differences.length) {
      for (const diff of report.comparacao.differences) {
        lines.push(`- Diferenca em ${diff.path}: antes=${JSON.stringify(diff.before)} depois=${JSON.stringify(diff.after)}`);
      }
    }
    lines.push('');
  }
  if (report.idempotencia) {
    lines.push('## Idempotencia');
    lines.push('');
    lines.push(`- Migracao aplicada ${report.idempotencia.vezes ?? '?'} vez(es); count no ficheiro: ${report.idempotencia.migrationCount ?? '-'}`);
    lines.push(`- Reabrir sem escrever: ${report.idempotencia.semNovaEscrita ? 'sim' : 'nao'}`);
    if (report.idempotencia.hashDepois !== undefined) {
      lines.push(`- Hash depois de reabrir: ${report.idempotencia.hashDepois === report.idempotencia.hashAntesReabrir ? 'igual' : 'diferente'}`);
    }
    lines.push('');
  }
  if (report.avisos && report.avisos.length) {
    lines.push('## Avisos');
    lines.push('');
    for (const warning of report.avisos) lines.push(`- ${warning}`);
    lines.push('');
  }
  if (report.erros && report.erros.length) {
    lines.push('## Erros');
    lines.push('');
    for (const error of report.erros) lines.push(`- ${error}`);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

function writeReport(report, reportPath) {
  if (!reportPath) return;
  const resolved = path.resolve(reportPath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  const mdPath = resolved.endsWith('.json') ? resolved.replace(/\.json$/, '.md') : `${resolved}.md`;
  fs.writeFileSync(mdPath, renderMarkdown(report), 'utf8');
}

function baseReport(args) {
  return {
    bench: 'fluentia-update-bench',
    versao: '1.0.0',
    geradoEm: new Date().toISOString(),
    cenario: args.scenario,
    ambiente: 'nenhum',
    dispositivo: null,
    pacote: null,
    apks: { a: null, b: null },
    instalacaoPorCima: 'NAO_EXECUTADA',
    simulado: false,
    passos: [],
    resultado: 'nao-executada',
    motivo: null,
    motivoRejeicao: null,
    dadosPreservados: null,
    migracao: { aplicada: false, vezes: 0, bloqueada: false, falhaRecuperavel: null },
    comparacao: null,
    idempotencia: null,
    avisos: [],
    erros: [],
  };
}

function finish(report, args, exitCode) {
  writeReport(report, args.report);
  printSummary(report);
  return exitCode;
}

function printSummary(report) {
  console.log('');
  console.log('== Bancada de atualizacao Android ==');
  console.log(`Cenario: ${report.cenario}`);
  console.log(`Ambiente: ${report.ambiente}${report.simulado ? ' (adb simulado; nao e Android real)' : ''}`);
  console.log(`Instalacao por cima: ${report.instalacaoPorCima}`);
  console.log(`Resultado: ${report.resultado}`);
  if (report.motivo) console.log(`Motivo: ${report.motivo}`);
  if (report.erros.length) console.log(`Erros: ${report.erros.join(' | ')}`);
  if (report.reportPath) console.log(`Relatorio: ${report.reportPath}`);
  console.log('');
}

async function waitForState(adbPath, serial, pkg, receiver, predicate, timeoutSeconds) {
  const deadline = Date.now() + timeoutSeconds * 1000;
  let last = null;
  while (Date.now() <= deadline) {
    try {
      last = takeSnapshot(adbPath, serial, pkg, receiver);
      if (predicate(last)) return last;
    } catch (error) {
      last = last || { error: error.message };
    }
    await sleep(250);
  }
  return last;
}

async function runBench(args) {
  const report = baseReport(args);
  const addStep = (passo, ok, detalhe = '') => {
    report.passos.push({ passo, ok, detalhe });
  };

  if (!args.apkA || !args.apkB) {
    report.resultado = 'bloqueada';
    report.erros.push('Indique --apk-a <A.apk> e --apk-b <B.apk>.');
    return finish(report, args, EXIT_ERROR);
  }
  for (const [label, file] of [['A', args.apkA], ['B', args.apkB]]) {
    if (!fs.existsSync(file)) {
      report.resultado = 'bloqueada';
      report.erros.push(`APK ${label} nao encontrada: ${displayPath(file)}`);
      return finish(report, args, EXIT_ERROR);
    }
  }

  const adbPath = args.adb ? (isExecutable(args.adb) ? args.adb : null) : (findInPath('adb') || null);
  if (!adbPath) {
    report.motivo = 'adb nao encontrado. Sem adb/Android ligado, a instalacao por cima fica NAO EXECUTADA.';
    report.avisos.push('Instale Android SDK platform-tools ou passe --adb <caminho> e repita.');
    addStep('Procurar adb', false, 'adb nao encontrado');
    return finish(report, args, EXIT_OK);
  }
  addStep('Procurar adb', true, displayPath(adbPath));

  let devices;
  try {
    devices = listDevices(adbPath);
  } catch (error) {
    report.motivo = error.message;
    report.erros.push(error.message);
    return finish(report, args, EXIT_ERROR);
  }
  const usable = devices.filter((device) => device.state === 'device');
  if (usable.length === 0) {
    report.motivo = devices.length === 0
      ? 'Nenhum dispositivo Android ligado. A instalacao por cima fica NAO EXECUTADA.'
      : `Dispositivo(s) presentes mas nao autorizados/online: ${devices.map((d) => `${d.serial}=${d.state}`).join(', ')}. A instalacao por cima fica NAO EXECUTADA.`;
    report.avisos.push('Ligue um emulador Android ou um aparelho fisico, autorize a depuracao USB e repita.');
    addStep('Procurar dispositivo', false, 'nenhum dispositivo disponivel');
    return finish(report, args, EXIT_OK);
  }
  let device;
  if (args.device) {
    device = usable.find((item) => item.serial === args.device);
    if (!device) {
      report.resultado = 'bloqueada';
      report.erros.push(`Dispositivo ${args.device} nao encontrado ou nao autorizado.`);
      return finish(report, args, EXIT_ERROR);
    }
  } else if (usable.length > 1) {
    report.resultado = 'bloqueada';
    report.erros.push(`Ha varios dispositivos (${usable.map((d) => d.serial).join(', ')}). Use --device <serial>.`);
    return finish(report, args, EXIT_ERROR);
  } else {
    device = usable[0];
  }

  const info = classifyDevice(adbPath, device.serial);
  report.ambiente = info.type;
  report.dispositivo = info;
  report.simulado = info.type === 'simulador-local' || info.simulated === true;
  addStep('Classificar dispositivo', true, `${info.type} (${info.serial}, ${info.model || 'modelo desconhecido'})`);

  const aapt2 = findBuildTool('aapt2', args.aapt2) || findBuildTool('aapt', args.aapt2);
  const apksigner = findBuildTool('apksigner', args.apksigner);
  if (!aapt2) {
    report.resultado = 'bloqueada';
    report.motivo = 'aapt2/aapt nao encontrado. Sem ele nao e possivel confirmar pacote e versao das APKs antes de instalar. Nada foi instalado.';
    report.erros.push(report.motivo);
    addStep('Ler APKs', false, 'aapt2/aapt em falta');
    return finish(report, args, EXIT_ERROR);
  }
  if (!apksigner) {
    report.avisos.push('apksigner nao encontrado: a assinatura so sera verificada pela resposta do adb.');
  }

  const readA = readApkInfo(args.apkA, { aapt2, apksigner });
  const readB = readApkInfo(args.apkB, { aapt2, apksigner });
  report.apks.a = readA.info;
  report.apks.b = readB.info;
  for (const message of [...readA.errors, ...readB.errors]) report.erros.push(message);
  if (readA.errors.length || readB.errors.length) {
    report.resultado = 'bloqueada';
    report.motivo = 'Nao foi possivel ler os metadados das APKs. Nada foi instalado.';
    return finish(report, args, EXIT_ERROR);
  }
  addStep('Ler APKs', true, `A=${readA.info.package} v${readA.info.versionCode}; B=${readB.info.package} v${readB.info.versionCode}`);
  if (!readA.info.debuggable || !readB.info.debuggable) {
    report.resultado = 'bloqueada';
    report.motivo = 'As APKs tem de ser builds de teste (android:debuggable=true). Uma APK de producao nao pode levar o ponto de teste. Nada foi instalado.';
    report.erros.push(report.motivo);
    addStep('Confirmar builds de teste', false, 'APK sem android:debuggable=true');
    return finish(report, args, EXIT_ERROR);
  }
  addStep('Confirmar builds de teste', true, 'android:debuggable=true nas duas APKs');

  const pkg = args.package || readA.info.package || DEFAULT_PACKAGE;
  const activity = args.activity || DEFAULT_ACTIVITY;
  const receiver = args.receiver || DEFAULT_RECEIVER;
  report.pacote = pkg;

  const rejection = precheckUpgrade(readA.info, readB.info);
  const isSimulator = report.simulado;

  if (args.dryRun) {
    report.motivo = rejection
      ? `Pre-verificacao: a atualizacao seria rejeitada (${rejection.reason}). ${rejection.detail}`
      : 'Dry-run: pre-condicoes verificadas; nada foi instalado.';
    report.instalacaoPorCima = 'NAO_EXECUTADA';
    report.resultado = rejection ? 'rejeitada' : 'nao-executada';
    report.motivoRejeicao = rejection ? rejection.reason : null;
    addStep('Pre-verificar atualizacao', !rejection, rejection ? rejection.detail : 'pacote, versao e assinatura compativeis');
    return finish(report, args, rejection ? EXIT_REJECTED : EXIT_OK);
  }

  const existing = getInstalledPackage(adbPath, device.serial, pkg);
  if (existing && existing.versionCode !== readA.info.versionCode) {
    report.resultado = 'bloqueada';
    report.motivo = `O dispositivo ja tem ${pkg} na versao ${existing.versionCode}. A bancada precisa de um dispositivo limpo para comecar pela versao A (${readA.info.versionCode}). O script nao desinstala nem limpa dados. Use outro dispositivo/emulador ou remova a app manualmente.`;
    report.erros.push(report.motivo);
    addStep('Verificar dispositivo limpo', false, report.motivo);
    return finish(report, args, EXIT_ERROR);
  }

  // 1. Instalar A (por cima se ja existir, mantendo dados).
  const installA = installApk(adbPath, device.serial, args.apkA);
  if (!installA.ok) {
    report.resultado = 'bloqueada';
    report.motivo = `Nao foi possivel instalar a versao A: ${installA.output}`;
    report.erros.push(report.motivo);
    addStep('Instalar versao A', false, installA.output);
    return finish(report, args, EXIT_ERROR);
  }
  addStep('Instalar versao A', true, `adb install -r ${path.basename(args.apkA)}`);
  const installedA = getInstalledPackage(adbPath, device.serial, pkg);
  if (!installedA || installedA.versionCode !== readA.info.versionCode) {
    report.resultado = 'bloqueada';
    report.motivo = `Depois de instalar A, a versao instalada de ${pkg} e ${installedA ? installedA.versionCode : 'desconhecida'} (esperada ${readA.info.versionCode}).`;
    report.erros.push(report.motivo);
    return finish(report, args, EXIT_ERROR);
  }

  // 2. Semear dados de prova e ler o estado antes.
  const fixture = args.scenario === 'unknown-format' ? 'unknown-format-v99' : 'seed-v1';
  try {
    broadcast(adbPath, device.serial, pkg, receiver, 'BENCH_SEED', { fixture });
  } catch (error) {
    report.resultado = 'bloqueada';
    report.motivo = `O ponto de teste nao respondeu ao semear (BENCH_SEED). Confirme que a APK e de teste e que o receiver ${receiver} existe. ${error.message}`;
    report.erros.push(report.motivo);
    addStep('Semear dados de prova', false, error.message);
    return finish(report, args, EXIT_ERROR);
  }
  let before;
  try {
    before = takeSnapshot(adbPath, device.serial, pkg, receiver);
  } catch (error) {
    report.resultado = 'bloqueada';
    report.motivo = `Nao foi possivel ler o estado antes da atualizacao: ${error.message}`;
    report.erros.push(report.motivo);
    addStep('Ler estado antes', false, error.message);
    return finish(report, args, EXIT_ERROR);
  }
  report.antes = publicSnapshot(before);
  addStep('Semear dados de prova', true, `fixture ${fixture}; schemaVersion=${before.schemaVersion}; hash=${String(before.rawHash).slice(0, 12)}...`);
  addStep('Ler estado antes', true, `schemaVersion=${before.schemaVersion}`);

  // 3. Rejeicao prevista na pre-verificacao: parar antes de instalar B e provar que os dados ficaram intactos.
  async function stopRejected(reason, detail, source) {
    report.instalacaoPorCima = 'rejeitada';
    report.resultado = 'rejeitada';
    report.motivoRejeicao = reason;
    report.motivo = detail;
    addStep('Pre-verificar atualizacao', false, detail);
    let afterRejected = null;
    try {
      afterRejected = takeSnapshot(adbPath, device.serial, pkg, receiver);
    } catch (error) {
      report.erros.push(`Nao foi possivel reler o estado depois da rejeicao: ${error.message}`);
    }
    report.depois = publicSnapshot(afterRejected);
    const preserved = Boolean(afterRejected) && afterRejected.rawHash === before.rawHash && afterRejected.schemaVersion === before.schemaVersion;
    report.dadosPreservados = preserved;
    addStep('Confirmar dados apos rejeicao', preserved, preserved ? 'estado da versao A igual ao estado antes' : 'o estado mudou ou nao foi possivel confirmar');
    report.rejeicao = { motivo: reason, origem: source, detalhe: detail };
    return finish(report, args, preserved ? EXIT_REJECTED : EXIT_LOST);
  }

  if (rejection) {
    return stopRejected(rejection.reason, rejection.detail, 'pre-verificacao');
  }

  // 4. Instalar B por cima, sem desinstalar.
  const installB = installApk(adbPath, device.serial, args.apkB);
  if (!installB.ok) {
    const failure = classifyInstallFailure(installB.output);
    return stopRejected(failure.reason, failure.detail, 'adb');
  }
  addStep('Instalar versao B por cima', true, `adb install -r ${path.basename(args.apkB)} (sem desinstalar)`);
  report.instalacaoPorCima = isSimulator ? 'NAO_EXECUTADA' : 'executada';
  if (isSimulator) {
    report.avisos.push('Ensaio local com adb simulado: nao houve instalacao Android real. A instalacao por cima fica marcada como NAO EXECUTADA.');
  }
  const installedB = getInstalledPackage(adbPath, device.serial, pkg);
  if (!installedB || installedB.versionCode !== readB.info.versionCode) {
    report.resultado = 'falhou';
    report.motivo = `Depois de instalar B, a versao instalada de ${pkg} e ${installedB ? installedB.versionCode : 'desconhecida'} (esperada ${readB.info.versionCode}).`;
    report.erros.push(report.motivo);
    addStep('Confirmar versao B instalada', false, report.motivo);
    return finish(report, args, EXIT_ERROR);
  }
  addStep('Confirmar versao B instalada', true, `versionCode=${installedB.versionCode}`);

  // 5. Abrir B. Nos cenarios de falha/desconhecido, configurar primeiro o ponto de teste.
  try {
    if (args.scenario === 'migration-failure') {
      broadcast(adbPath, device.serial, pkg, receiver, 'BENCH_FAULT', { mode: 'before-write' });
      addStep('Configurar falha antes de guardar', true, 'BENCH_FAULT before-write');
    } else if (args.scenario === 'after-write-interruption') {
      broadcast(adbPath, device.serial, pkg, receiver, 'BENCH_FAULT', { mode: 'after-write' });
      addStep('Configurar interrupcao depois de guardar', true, 'BENCH_FAULT after-write');
    }
    forceStop(adbPath, device.serial, pkg);
    startApp(adbPath, device.serial, pkg, activity);
    addStep('Abrir versao B', true, `${pkg}/${activity}`);
  } catch (error) {
    report.resultado = 'bloqueada';
    report.motivo = `Nao foi possivel abrir a versao B: ${error.message}`;
    report.erros.push(report.motivo);
    addStep('Abrir versao B', false, error.message);
    return finish(report, args, EXIT_ERROR);
  }

  if (args.scenario === 'unknown-format') {
    await sleep(400);
    let afterUnknown;
    try {
      afterUnknown = takeSnapshot(adbPath, device.serial, pkg, receiver);
    } catch (error) {
      report.resultado = 'falhou';
      report.motivo = `Nao foi possivel reler o estado apos abrir B: ${error.message}`;
      report.erros.push(report.motivo);
      return finish(report, args, EXIT_ERROR);
    }
    report.depois = publicSnapshot(afterUnknown);
    const untouched = afterUnknown.rawHash === before.rawHash && afterUnknown.schemaVersion === before.schemaVersion;
    report.dadosPreservados = untouched;
    report.migracao = { aplicada: false, vezes: 0, bloqueada: true, falhaRecuperavel: null };
    addStep('Formato desconhecido', untouched, untouched ? `schemaVersion=${afterUnknown.schemaVersion} e ficheiro intacto` : 'o ficheiro foi alterado');
    forceStop(adbPath, device.serial, pkg);
    if (!untouched) {
      report.resultado = 'falhou';
      report.motivo = 'O formato desconhecido foi alterado ou substituido. A app nao pode fazer reset silencioso.';
      return finish(report, args, EXIT_LOST);
    }
    report.resultado = 'passou';
    report.motivo = 'Formato desconhecido bloqueado sem alterar o ficheiro.';
    return finish(report, args, EXIT_OK);
  }

  let after;
  let recovered = false;
  const failureInfo = { detectada: false, recuperada: false, detalhe: '' };
  if (args.scenario === 'migration-failure') {
    await sleep(400);
    let firstOpen;
    try {
      firstOpen = takeSnapshot(adbPath, device.serial, pkg, receiver);
    } catch (error) {
      report.resultado = 'falhou';
      report.motivo = `Nao foi possivel ler o estado apos a falha de migracao: ${error.message}`;
      report.erros.push(report.motivo);
      return finish(report, args, EXIT_ERROR);
    }
    failureInfo.detectada = firstOpen.schemaVersion === 1 && firstOpen.rawHash === before.rawHash;
    addStep('Falha antes de guardar', failureInfo.detectada, failureInfo.detectada
      ? 'ficheiro antigo (v1) intacto apos falha antes de guardar'
      : `esperado v1 intacto, observado schemaVersion=${firstOpen.schemaVersion}`);
    if (!failureInfo.detectada) {
      report.dadosPreservados = false;
      report.resultado = 'falhou';
      report.motivo = 'A falha antes de guardar nao deixou o estado antigo intacto.';
      return finish(report, args, EXIT_LOST);
    }
    try {
      broadcast(adbPath, device.serial, pkg, receiver, 'BENCH_FAULT', { mode: 'none' });
      forceStop(adbPath, device.serial, pkg);
      startApp(adbPath, device.serial, pkg, activity);
    } catch (error) {
      report.resultado = 'falhou';
      report.motivo = `Nao foi possivel repetir a abertura depois da falha: ${error.message}`;
      report.erros.push(report.motivo);
      return finish(report, args, EXIT_ERROR);
    }
    after = await waitForState(adbPath, device.serial, pkg, receiver, (snap) => snap.schemaVersion === 2, args.timeout);
    recovered = Boolean(after) && after.schemaVersion === 2;
    failureInfo.recuperada = recovered;
    failureInfo.detalhe = recovered ? 'segunda abertura migrou o ficheiro antigo sem perda' : 'a segunda abertura nao concluiu a migracao';
    addStep('Recuperar apos falha', recovered, failureInfo.detalhe);
    if (!recovered) {
      report.dadosPreservados = false;
      report.resultado = 'falhou';
      report.motivo = 'A falha de migracao nao foi recuperada numa segunda abertura.';
      return finish(report, args, EXIT_LOST);
    }
  } else {
    after = await waitForState(adbPath, device.serial, pkg, receiver, (snap) => snap.schemaVersion === 2, args.timeout);
    recovered = Boolean(after) && after.schemaVersion === 2;
    if (!recovered) {
      report.dadosPreservados = false;
      report.resultado = 'falhou';
      report.motivo = `A versao B nao migrou o estado para o formato novo dentro de ${args.timeout}s (schemaVersion observado: ${after ? after.schemaVersion : 'sem leitura'}).`;
      report.erros.push(report.motivo);
      addStep('Migrar para formato novo', false, report.motivo);
      return finish(report, args, EXIT_LOST);
    }
    addStep('Migrar para formato novo', true, 'schemaVersion=2');
  }

  report.depois = publicSnapshot(after);
  const migratedCheck = validateMigratedState(after.state);
  if (!migratedCheck.ok) {
    report.resultado = 'falhou';
    report.motivo = `Estado migrado invalido: ${migratedCheck.errors.join('; ')}`;
    report.erros.push(...migratedCheck.errors);
    return finish(report, args, EXIT_ERROR);
  }
  const comparison = compareBusinessStates(before.state, after.state);
  report.comparacao = { ok: comparison.ok, differences: comparison.differences };
  addStep('Comparar progresso, favoritos, sessao e voz', comparison.ok,
    comparison.ok ? 'todos os dados de negocio iguais' : `${comparison.differences.length} diferenca(s)`);

  let afterWriteInterruption = null;
  if (args.scenario === 'after-write-interruption') {
    const persisted = after.schemaVersion === 2 && after.migrationCount === 1 && after.rawHash !== before.rawHash;
    afterWriteInterruption = { detectada: true, ficheiroGravado: persisted };
    addStep('Interromper depois de guardar', persisted,
      persisted ? 'v2 gravado com migration.count=1; processo interrompido antes de confirmar' : 'o ficheiro v2 nao ficou gravado');
    try {
      broadcast(adbPath, device.serial, pkg, receiver, 'BENCH_FAULT', { mode: 'none' });
    } catch (error) {
      report.erros.push(`Nao foi possivel limpar a falha depois de guardar: ${error.message}`);
    }
  }

  // 6. Reabrir B para provar que a migracao nao se aplica duas vezes.
  try {
    forceStop(adbPath, device.serial, pkg);
    startApp(adbPath, device.serial, pkg, activity);
    await sleep(400);
  } catch (error) {
    report.resultado = 'falhou';
    report.motivo = `Nao foi possivel reabrir a versao B: ${error.message}`;
    report.erros.push(report.motivo);
    return finish(report, args, EXIT_ERROR);
  }
  let reopened;
  try {
    reopened = takeSnapshot(adbPath, device.serial, pkg, receiver);
  } catch (error) {
    report.resultado = 'falhou';
    report.motivo = `Nao foi possivel ler o estado depois de reabrir: ${error.message}`;
    report.erros.push(report.motivo);
    return finish(report, args, EXIT_ERROR);
  }
  const sameFile = reopened.rawHash === after.rawHash;
  const countOne = after.migrationCount === 1 && reopened.migrationCount === 1;
  const stillEqual = compareBusinessStates(before.state, reopened.state).ok;
  report.idempotencia = {
    vezes: reopened.migrationCount ?? after.migrationCount ?? null,
    migrationCount: reopened.migrationCount ?? null,
    hashAntesReabrir: after.rawHash,
    hashDepois: reopened.rawHash,
    semNovaEscrita: sameFile,
    countUm: countOne,
  };
  addStep('Reabrir sem migrar duas vezes', sameFile && countOne && stillEqual,
    sameFile ? `ficheiro igual (migration.count=${reopened.migrationCount}); sem nova escrita` : 'o ficheiro mudou ao reabrir');
  report.migracao = {
    aplicada: true,
    vezes: reopened.migrationCount ?? null,
    bloqueada: false,
    falhaRecuperavel: args.scenario === 'migration-failure' ? failureInfo : null,
    interrupcaoDepoisDeGuardar: afterWriteInterruption,
  };
  report.dadosPreservados = comparison.ok && stillEqual;

  const allOk = comparison.ok && sameFile && countOne && stillEqual && migratedCheck.ok &&
    (afterWriteInterruption === null || afterWriteInterruption.ficheiroGravado);
  report.resultado = allOk ? 'passou' : 'falhou';
  if (!allOk) {
    report.motivo = !comparison.ok
      ? `Dados de negocio alterados: ${comparison.differences.map((d) => d.path).join(', ')}`
      : !sameFile ? 'Reabrir a versao B voltou a escrever o ficheiro (migracao repetida).'
        : !countOne ? `migration.count esperado 1, observado ${reopened.migrationCount}.`
          : 'A comparacao depois de reabrir falhou.';
    report.erros.push(report.motivo);
  }
  return finish(report, args, allOk ? EXIT_OK : EXIT_LOST);
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`Erro: ${error.message}`);
    console.error('');
    console.error(HELP);
    process.exit(EXIT_ERROR);
  }
  if (args.help) {
    console.log(HELP);
    process.exit(EXIT_OK);
  }
  if (args.allExamples) {
    console.error('--all-examples e tratado por tools/make-examples.js.');
    process.exit(EXIT_ERROR);
  }
  const report = await runBench(args);
  if (args.report) {
    // ja escrito em finish(); imprimir caminho
    console.log(`Relatorio escrito em: ${path.resolve(args.report)}`);
  }
  process.exit(report);
}

main().catch((error) => {
  console.error(`Erro inesperado: ${error.stack || error.message}`);
  process.exit(EXIT_ERROR);
});
