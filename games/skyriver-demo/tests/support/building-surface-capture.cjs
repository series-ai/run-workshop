'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { observeBuildingSurface } = require('./building-surface-gpu.cjs');
const game = path.resolve(__dirname, '../..');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const helperFiles = ['building-surface-capture.cjs', 'building-surface-gpu.cjs'];

function helperHashes() {
  return Object.fromEntries(helperFiles.map(file => [file, sha(fs.readFileSync(path.join(__dirname, file)))]));
}

function localThree() {
  const source = fs.readFileSync(path.join(game, 'node_modules/three/build/three.module.min.js'), 'utf8');
  const start = source.lastIndexOf('export{'), end = source.indexOf('}', start);
  assert(start >= 0 && end > start, 'LAB_SURFACE_THREE_EXPORT_FORMAT');
  const pairs = source.slice(start + 7, end).split(',').map(text => {
    const value = text.trim(), match = value.match(/^(\S+)\s+as\s+(\S+)$/);
    return match ? `${match[2]}:${match[1]}` : `${value}:${value}`;
  });
  return `${source.slice(0, start)};window.THREE={${pairs.join(',')}};`;
}

async function captureBuildingSurface(url, outputFile) {
  const { computeSourceManifest } = require(path.join(game, 'tools/generate-city-snapshot.cjs'));
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const report = { url, errors: [], artifacts: [], buildSourceDigests: [],
    sourceManifestDigest: computeSourceManifest(game).digest, helperSha256: helperHashes() };
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
    const served = [];
    page.on('response', response => {
      if (new URL(response.url()).origin !== new URL(url).origin || !['script', 'document'].includes(response.request().resourceType())) return;
      served.push(response.body().then(body => {
        const file = decodeURIComponent(new URL(response.url()).pathname).replace(/^\//, '') || 'index.html';
        const local = path.resolve(game, 'dist', file);
        assert(local.startsWith(path.join(game, 'dist') + path.sep), 'LAB_SURFACE_SERVED_PATH');
        assert.equal(sha(fs.readFileSync(local)), sha(body), `LAB_SURFACE_SERVED_BUILD:${file}`);
        report.artifacts.push({ file, sha256: sha(body) });
        for (const match of body.toString('utf8').matchAll(/data:application\/json;base64,([A-Za-z0-9+/=]+)/g)) {
          const binding = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'));
          if (typeof binding.sourceManifestDigest === 'string') report.buildSourceDigests.push(binding.sourceManifestDigest);
        }
      }).catch(error => report.errors.push(error.message)));
    });
    const three = localThree(); report.threeSha256 = sha(three);
    await page.addInitScript(() => {
      window.__rundotGameLibrariesConfig = { enabled: true, required: ['three@0.170.0'],
        manifest: { 'three@0.170.0': { assetKey: 'library:three@0.170.0', cdnPath: 'three/r170/three.min.js', globalVar: 'THREE', loadStage: 0 } },
        cdnBase: 'https://venus-static-01293ak.web.app/libs', useHost: false, debug: false };
    });
    await page.route('**/three/r170/three.min.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: three }));
    const target = new URL(url); target.searchParams.set('tier', 'high'); target.searchParams.set('mode', 'autopilot');
    await page.goto(target.href, { waitUntil: 'load', timeout: 90000 });
    await page.waitForFunction(() => window.__skyriver?.stats().firstFrameMs != null, null, { timeout: 90000 });
    await page.evaluate(() => window.__skyriver.suspend());
    const spatial = require('esbuild').buildSync({ stdin: { resolveDir: game, contents:
      "import {unwarpCanyon} from './src/render/canyonWarp';window.__historySpatial={unwarp:unwarpCanyon};" }, bundle: true, write: false, format: 'iife' }).outputFiles[0].text;
    report.spatialHelperSha256 = sha(spatial);
    await page.addScriptTag({ content: spatial });
    report.selection = { surface: { sourceIndex: 4116, point: [-230.81590728759767, 1275, -2841.1189041137695] } };
    report.trace = await page.evaluate(observeBuildingSurface, report.selection);
    await Promise.all(served);
    assert.deepEqual(report.errors, [], 'LAB_SURFACE_BROWSER_OR_ARTIFACT_ERRORS');
    assert.equal(report.sourceManifestDigest, computeSourceManifest(game).digest, 'LAB_SURFACE_SOURCE_CHANGED_DURING_CAPTURE');
    assert.deepEqual(report.helperSha256, helperHashes(), 'LAB_SURFACE_HELPER_CHANGED_DURING_CAPTURE');
    assert(report.artifacts.length >= 2, 'LAB_SURFACE_SERVED_ARTIFACT_POPULATION');
    assert(report.buildSourceDigests.length >= 1, 'LAB_SURFACE_BUILD_SOURCE_BINDING_POPULATION');
    for (const digest of report.buildSourceDigests) assert.equal(digest, report.sourceManifestDigest, 'LAB_SURFACE_SERVED_SOURCE_BINDING');
    for (const artifact of report.artifacts) assert.equal(sha(fs.readFileSync(path.join(game, 'dist', artifact.file))), artifact.sha256, 'LAB_SURFACE_BUILD_CHANGED_DURING_CAPTURE');
    report.sourceShaderSha256 = Object.fromEntries(Object.entries(report.trace.sourceShaders).map(([key, source]) => [key, sha(source)]));
  } catch (error) {
    report.failure = error.stack;
  } finally {
    if (browser) await browser.close();
    if (outputFile) {
      fs.mkdirSync(path.dirname(path.resolve(outputFile)), { recursive: true });
      fs.writeFileSync(outputFile, JSON.stringify(report, null, 2));
    }
  }
  assert(!report.failure, report.failure);
  return report;
}
module.exports = { captureBuildingSurface };
