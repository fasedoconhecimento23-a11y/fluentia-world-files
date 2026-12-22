#!/usr/bin/env node
// adb simulado para testar o script da bancada sem Android.
// Le e grava o estado no ficheiro indicado por FAKE_ADB_STATE.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openState } from '../../bench-core/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BENCH_ROOT = process.env.FAKE_BENCH_ROOT || path.resolve(HERE, '..', '..');
const STATE_PATH = process.env.FAKE_ADB_STATE;

function loadState() {
  if (!STATE_PATH) throw new Error('FAKE_ADB_STATE nao definido');
  return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
}

function saveState(state) {
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2));
}

function log(state, entry) {
  state.log = state.log || [];
  state.log.push({ at: new Date().toISOString(), ...entry });
}

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function parseExtras(args) {
  const extras = {};
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--es') extras[args[i + 1]] = args[i + 2];
  }
  return extras;
}

function deviceProps(device) {
  const kind = device.kind || 'emulator';
  if (kind === 'physical') {
    return {
      'ro.kernel.qemu': device.qemu ?? '0',
      'ro.build.characteristics': device.characteristics ?? 'phone',
      'ro.hardware': device.hardware ?? 'qcom',
      'ro.product.model': device.model ?? 'Pixel 8 Bench',
      'ro.build.version.release': device.android ?? '15',
      'ro.bench.simulated': device.simulated ? '1' : '',
    };
  }
  if (kind === 'simulator') {
    return {
      'ro.kernel.qemu': device.qemu ?? '0',
      'ro.build.characteristics': device.characteristics ?? 'bench-simulator',
      'ro.hardware': device.hardware ?? 'bench',
      'ro.product.model': device.model ?? 'Simulador local',
      'ro.build.version.release': device.android ?? '14',
      'ro.bench.simulated': '1',
    };
  }
  return {
    'ro.kernel.qemu': device.qemu ?? '1',
    'ro.build.characteristics': device.characteristics ?? 'emulator',
    'ro.hardware': device.hardware ?? 'ranchu',
    'ro.product.model': device.model ?? 'Bench Emulator',
    'ro.build.version.release': device.android ?? '14',
    'ro.bench.simulated': device.simulated ? '1' : '',
  };
}

function listDevices(state) {
  const devices = state.devices || [];
  console.log('List of devices attached');
  for (const device of devices) {
    const model = String(device.model || 'Bench').replace(/\s+/g, '_');
    console.log(`${device.serial}\tdevice product:bench model:${model} device:bench transport_id:1`);
  }
  if (devices.length === 0) console.log('');
}

function installApk(state, apkPath, keepData) {
  if (!fs.existsSync(apkPath)) {
    return { ok: false, output: `adb: failed to stat ${apkPath}: No such file or directory` };
  }
  let meta;
  try {
    meta = JSON.parse(fs.readFileSync(apkPath, 'utf8'));
  } catch {
    return { ok: false, output: 'Failure [INSTALL_PARSE_FAILED_NOT_APK: Failed to parse]' };
  }
  state.packages = state.packages || {};
  const existing = state.packages[meta.package];
  const scenario = state.scenario || 'success';
  if (existing && scenario === 'reject-signature-adb') {
    return {
      ok: false,
      output: `Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package ${meta.package} signatures do not match previously installed version; ignoring!]`,
    };
  }
  if (existing && scenario === 'reject-version-adb') {
    return {
      ok: false,
      output: `Failure [INSTALL_FAILED_VERSION_DOWNGRADE: Downgrade detected: Update version code ${meta.versionCode} is older than current ${existing.versionCode}]`,
    };
  }
  if (existing && !keepData) {
    // O script nunca deve usar install sem -r; regista como tentacao e mantem os dados por seguranca.
    log(state, { cmd: 'install-sem-r', package: meta.package, note: 'dados preservados no simulador' });
  }
  const files = existing && keepData ? existing.files || {} : {};
  state.packages[meta.package] = {
    versionCode: Number(meta.versionCode),
    versionName: meta.versionName || '',
    signer: meta.signer || 'unknown',
    formatVersion: meta.formatVersion || 1,
    debuggable: Boolean(meta.debuggable),
    files: { ...files },
    fault: existing && keepData ? existing.fault || 'none' : 'none',
  };
  return { ok: true, output: 'Performing Streamed Install\nSuccess' };
}

function appFormatVersion(pkgInfo) {
  return Number(pkgInfo.formatVersion) >= 2 ? 2 : 1;
}

function simulateOpen(state, pkg, pkgInfo) {
  const fileKey = 'fluentia-bench-state.json';
  const raw = pkgInfo.files[fileKey] ?? null;
  const fault = pkgInfo.fault || 'none';
  let persisted = raw;
  let openResult = 'noop';
  const backend = {
    readState() {
      return pkgInfo.files[fileKey] ?? null;
    },
    writeState(text) {
      if (fault === 'before-write') {
        const error = new Error('BENCH_FAULT_BEFORE_WRITE');
        error.code = 'BENCH_FAULT_BEFORE_WRITE';
        throw error;
      }
      pkgInfo.files[fileKey] = String(text);
      persisted = String(text);
      if (fault === 'after-write') {
        const error = new Error('BENCH_FAULT_AFTER_WRITE');
        error.code = 'BENCH_FAULT_AFTER_WRITE';
        throw error;
      }
    },
  };
  const result = openState({
    backend,
    appFormatVersion: appFormatVersion(pkgInfo),
    createId: () => `mig-bench-${Date.now().toString(36)}`,
  });
  if (result.action === 'migrated') openResult = 'migrated';
  else if (result.action === 'write-failed') {
    openResult = result.persisted ? 'write-failed-after-write' : 'write-failed-before-write';
  } else openResult = result.action;
  log(state, { cmd: 'open', package: pkg, openResult, fault, schemaAfter: (() => {
    try { return JSON.parse(persisted).schemaVersion; } catch { return null; }
  })() });
  pkgInfo.lastOpen = { at: new Date().toISOString(), openResult, fault };
}

function makeDump(state, pkg, pkgInfo) {
  const raw = pkgInfo.files['fluentia-bench-state.json'] ?? null;
  let schemaVersion = null;
  let migrationCount = null;
  if (raw !== null) {
    try {
      const parsed = JSON.parse(raw);
      schemaVersion = parsed.schemaVersion ?? null;
      if (parsed.migration && typeof parsed.migration.count === 'number') migrationCount = parsed.migration.count;
    } catch {
      schemaVersion = null;
    }
  }
  return {
    packageName: pkg,
    versionCode: pkgInfo.versionCode,
    versionName: pkgInfo.versionName,
    fileExists: raw !== null,
    schemaVersion,
    migrationCount,
    rawHash: raw === null ? null : sha256(raw),
    fault: pkgInfo.fault || 'none',
    readAt: new Date().toISOString(),
    raw,
  };
}

function handleBroadcast(state, args) {
  const actionIndex = args.indexOf('-a');
  const compIndex = args.indexOf('-n');
  const action = actionIndex >= 0 ? args[actionIndex + 1] : '';
  const component = compIndex >= 0 ? args[compIndex + 1] : '';
  const pkg = component.split('/')[0];
  const extras = parseExtras(args);
  state.packages = state.packages || {};
  const pkgInfo = state.packages[pkg];
  if (!pkgInfo) {
    console.error(`Error: package ${pkg} not found`);
    return 1;
  }
  const shortAction = action.split('.').pop();
  log(state, { cmd: 'broadcast', action: shortAction, package: pkg, extras });
  if (shortAction === 'BENCH_SEED') {
    const fixtureName = extras.fixture === 'unknown-format-v99' ? 'unknown-format-v99.json' : 'seed-v1.json';
    const fixturePath = path.join(BENCH_ROOT, 'fixtures', fixtureName);
    pkgInfo.files = pkgInfo.files || {};
    pkgInfo.files['fluentia-bench-state.json'] = fs.readFileSync(fixturePath, 'utf8');
    console.log('Broadcast completed: result=0');
    return 0;
  }
  if (shortAction === 'BENCH_DUMP') {
    pkgInfo.files = pkgInfo.files || {};
    pkgInfo.files['bench-dump.json'] = JSON.stringify(makeDump(state, pkg, pkgInfo));
    console.log('Broadcast completed: result=0');
    return 0;
  }
  if (shortAction === 'BENCH_FAULT') {
    pkgInfo.fault = extras.mode || 'none';
    console.log('Broadcast completed: result=0');
    return 0;
  }
  if (shortAction === 'BENCH_CLEAR_FAULT') {
    pkgInfo.fault = 'none';
    console.log('Broadcast completed: result=0');
    return 0;
  }
  if (shortAction === 'BENCH_INFO') {
    pkgInfo.files = pkgInfo.files || {};
    pkgInfo.files['bench-info.json'] = JSON.stringify({
      packageName: pkg,
      versionCode: pkgInfo.versionCode,
      versionName: pkgInfo.versionName,
      schemaVersion: JSON.parse(makeDump(state, pkg, pkgInfo).raw || 'null')?.schemaVersion ?? null,
    });
    console.log('Broadcast completed: result=0');
    return 0;
  }
  console.error(`Error: unknown bench action ${action}`);
  return 1;
}

function main() {
  const state = loadState();
  const args = process.argv.slice(2);
  state.installLog = state.installLog || [];
  let exitCode = 0;

  if (args[0] === 'devices') {
    listDevices(state);
  } else if (args[0] === '-s') {
    const serial = args[1];
    const rest = args.slice(2);
    const device = (state.devices || []).find((item) => item.serial === serial);
    if (!device) {
      console.error(`adb: device '${serial}' not found`);
      exitCode = 1;
    } else if (rest[0] === 'install') {
      const keepData = rest.includes('-r');
      const apkPath = rest[rest.length - 1];
      const result = installApk(state, apkPath, keepData);
      log(state, { cmd: 'install', serial, apk: path.basename(apkPath), keepData, ok: result.ok });
      console.log(result.output);
      exitCode = result.ok ? 0 : 1;
    } else if (rest[0] === 'uninstall') {
      log(state, { cmd: 'uninstall', serial, args: rest });
      console.error('BANCADA: uninstall nao permitido');
      exitCode = 9;
    } else if (rest[0] === 'exec-out' && rest[1] === 'run-as') {
      const pkg = rest[2];
      const fileName = (rest[4] || '').replace(/^files\//, '');
      const pkgInfo = (state.packages || {})[pkg];
      if (!pkgInfo) {
        console.error(`run-as: unknown package: ${pkg}`);
        exitCode = 1;
      } else if (!pkgInfo.files || pkgInfo.files[fileName] === undefined) {
        console.error(`cat: ${rest[4]}: No such file or directory`);
        exitCode = 1;
      } else {
        process.stdout.write(pkgInfo.files[fileName]);
      }
    } else if (rest[0] === 'shell') {
      const shell = rest.slice(1);
      if (shell[0] === 'getprop') {
        console.log(deviceProps(device)[shell[1]] || '');
      } else if (shell[0] === 'pm' && shell[1] === 'clear') {
        log(state, { cmd: 'pm-clear', serial, package: shell[2] });
        console.error('BANCADA: pm clear nao permitido');
        exitCode = 9;
      } else if (shell[0] === 'pm' && shell[1] === 'list' && shell[2] === 'packages') {
        for (const pkg of Object.keys(state.packages || {})) console.log(`package:${pkg}`);
      } else if (shell[0] === 'dumpsys' && shell[1] === 'package') {
        const pkg = shell[2];
        const pkgInfo = (state.packages || {})[pkg];
        if (!pkgInfo) {
          exitCode = 1;
        } else {
          console.log(`Packages:`);
          console.log(`  Package [${pkg}] (bench):`);
          console.log(`    versionCode=${pkgInfo.versionCode} minSdk=24 targetSdk=35`);
          console.log(`    versionName=${pkgInfo.versionName}`);
        }
      } else if (shell[0] === 'am' && shell[1] === 'broadcast') {
        exitCode = handleBroadcast(state, shell.slice(2));
      } else if (shell[0] === 'am' && shell[1] === 'force-stop') {
        log(state, { cmd: 'force-stop', package: shell[2] });
        console.log('');
      } else if (shell[0] === 'am' && shell[1] === 'start') {
        const component = shell[shell.indexOf('-n') + 1] || '';
        const [pkg] = component.split('/');
        const pkgInfo = (state.packages || {})[pkg];
        if (!pkgInfo) {
          console.error(`Error: Activity class ${component} does not exist.`);
          exitCode = 1;
        } else {
          log(state, { cmd: 'start', component });
          simulateOpen(state, pkg, pkgInfo);
          console.log(`Starting: Intent { cmp=${component} }`);
        }
      } else {
        console.error(`adb fake: comando shell nao suportado: ${shell.join(' ')}`);
        exitCode = 1;
      }
    } else {
      console.error(`adb fake: comando nao suportado: ${rest.join(' ')}`);
      exitCode = 1;
    }
  } else {
    console.error(`adb fake: comando nao suportado: ${args.join(' ')}`);
    exitCode = 1;
  }

  saveState(state);
  process.exit(exitCode);
}

main();
