import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateV1 } from '../bench-core/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');

test('assets da app contem copia atual de bench-core e dos fixtures', () => {
  const coreDir = path.join(ROOT, 'bench-core');
  for (const file of fs.readdirSync(coreDir).filter((name) => name.endsWith('.js'))) {
    const expected = read('bench-core', file);
    const actual = read('app', 'src', 'main', 'assets', 'core', file);
    assert.equal(actual, expected, `assets/core/${file} desatualizado; corra node tools/build-demo-assets.js`);
  }
  for (const fixture of ['seed-v1.json', 'unknown-format-v99.json']) {
    assert.equal(
      read('app', 'src', 'main', 'assets', fixture),
      read('fixtures', fixture),
      `assets/${fixture} desatualizado; corra node tools/build-demo-assets.js`,
    );
  }
  assert.deepEqual(validateV1(JSON.parse(read('fixtures', 'seed-v1.json'))), []);
});

test('ponto de teste so existe no source set debug e nunca em main', () => {
  const mainManifest = read('app', 'src', 'main', 'AndroidManifest.xml');
  assert.equal(/BenchControlReceiver|BENCH_/.test(mainManifest), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'app', 'src', 'main', 'java', 'com', 'fluentia', 'bench', 'BenchControlReceiver.java')), false);

  const debugManifest = read('app', 'src', 'debug', 'AndroidManifest.xml');
  assert.match(debugManifest, /com\.fluentia\.bench\.BenchControlReceiver/);
  for (const action of ['BENCH_SEED', 'BENCH_DUMP', 'BENCH_FAULT', 'BENCH_CLEAR_FAULT', 'BENCH_INFO']) {
    assert.match(debugManifest, new RegExp(`com\\.fluentia\\.world\\.bench\\.action\\.${action}`));
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'app', 'src', 'debug', 'java', 'com', 'fluentia', 'bench', 'BenchControlReceiver.java')));
  const gradle = read('app', 'build.gradle.kts');
  assert.equal(/bench\.p12/.test(gradle) || /BENCH_KEYSTORE/.test(gradle), true);
});

test('flavors A e B usam o mesmo applicationId de teste e versoes crescentes', () => {
  const gradle = read('app', 'build.gradle.kts');
  assert.match(gradle, /applicationId = System\.getenv\("BENCH_APPLICATION_ID"\) \?: "com\.fluentia\.world\.bench"/);
  assert.match(gradle, /create\("a"\)[\s\S]*?versionCode = \(System\.getenv\("BENCH_VERSION_A"\) \?: "1"\)\.toInt\(\)/);
  assert.match(gradle, /create\("b"\)[\s\S]*?versionCode = \(System\.getenv\("BENCH_VERSION_B"\) \?: "2"\)\.toInt\(\)/);

  const versionA = JSON.parse(read('app', 'src', 'a', 'assets', 'bench', 'version.json'));
  const versionB = JSON.parse(read('app', 'src', 'b', 'assets', 'bench', 'version.json'));
  assert.equal(versionA.version, 'A');
  assert.equal(versionA.formatVersion, 1);
  assert.equal(versionB.version, 'B');
  assert.equal(versionB.formatVersion, 2);

  const webView = read('app', 'src', 'main', 'java', 'com', 'fluentia', 'bench', 'MainActivity.java');
  assert.match(webView, /new WebView\(this\)/);
  assert.match(webView, /addJavascriptInterface\(new BenchStore\(this\), "FluentiaBenchNative"\)/);
});
