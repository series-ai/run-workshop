'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { observeFacadeParity } = require('./facade-parity-gpu.cjs');
const { computeSourceManifest } = require('../../tools/generate-city-snapshot.cjs');
const game = path.resolve(__dirname, '../..');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function localThree() {
  const source = fs.readFileSync(path.join(game, 'node_modules/three/build/three.module.min.js'), 'utf8');
  const start = source.lastIndexOf('export{'), end = source.indexOf('}', start);
  assert(start >= 0 && end > start, 'LAB_LOD_THREE_EXPORT_FORMAT');
  const pairs = source.slice(start + 7, end).split(',').map(text => {
    const value = text.trim(), match = value.match(/^(\S+)\s+as\s+(\S+)$/);
    return match ? `${match[2]}:${match[1]}` : `${value}:${value}`;
  });
  return `${source.slice(0, start)};window.THREE={${pairs.join(',')}};`;
}

function validateFacadeEvidence(report) {
  assert(report && typeof report === 'object' && report.gpu, 'LAB_LOD_REAL_GPU_REPORT');
  assert.equal(report.sourceManifestDigest, computeSourceManifest(game).digest, 'LAB_LOD_EVIDENCE_CURRENT_SOURCE');
  assert(Array.isArray(report.buildSourceDigests) && report.buildSourceDigests.length >= 1, 'LAB_LOD_BUILD_SOURCE_BINDING_POPULATION');
  for (const digest of report.buildSourceDigests) assert.equal(digest, report.sourceManifestDigest, 'LAB_LOD_SERVED_SOURCE_BINDING');
  assert.equal(report.helperSha256, sha(fs.readFileSync(path.join(__dirname, 'facade-parity-gpu.cjs'))), 'LAB_LOD_EVIDENCE_CURRENT_HELPER');
  assert.equal(report.sourceShaderSha256, sha(report.gpu.sourceShaders.fragment), 'LAB_LOD_EVIDENCE_SHADER_HASH');
  assert(Array.isArray(report.artifacts) && report.artifacts.length >= 2, 'LAB_LOD_EVIDENCE_SERVED_ARTIFACTS');
  for (const artifact of report.artifacts) {
    const local = path.resolve(game, 'dist', artifact.file);
    assert(local.startsWith(path.join(game, 'dist') + path.sep), 'LAB_LOD_ARTIFACT_PATH');
    assert.equal(sha(fs.readFileSync(local)), artifact.sha256, 'LAB_LOD_EVIDENCE_CURRENT_BUILD');
  }
  return report;
}

async function captureFacadeParity(url, outputFile) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const report = { url, errors: [], artifacts: [], buildSourceDigests: [], sourceManifestDigest: computeSourceManifest(game).digest,
    helperSha256: sha(fs.readFileSync(path.join(__dirname, 'facade-parity-gpu.cjs'))) };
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
        assert(local.startsWith(path.join(game, 'dist') + path.sep), 'LAB_LOD_SERVED_PATH');
        assert.equal(sha(fs.readFileSync(local)), sha(body), `LAB_LOD_SERVED_BUILD:${file}`);
        report.artifacts.push({ file, sha256: sha(body) });
        for (const match of body.toString('utf8').matchAll(/data:application\/json;base64,([A-Za-z0-9+/=]+)/g)) {
          const binding = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'));
          if (typeof binding.sourceManifestDigest === 'string') report.buildSourceDigests.push(binding.sourceManifestDigest);
        }
      }).catch(error => report.errors.push(error.message)));
    });
    await page.addInitScript(() => {
      window.__rundotGameLibrariesConfig = { enabled: true, required: ['three@0.170.0'],
        manifest: { 'three@0.170.0': { assetKey: 'library:three@0.170.0', cdnPath: 'three/r170/three.min.js', globalVar: 'THREE', loadStage: 0 } },
        cdnBase: 'https://venus-static-01293ak.web.app/libs', useHost: false, debug: false };
    });
    await page.route('**/three/r170/three.min.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: localThree() }));
    await page.goto(url, { waitUntil: 'load', timeout: 90000 });
    await page.waitForFunction(() => window.__skyriver?.stats().firstFrameMs != null, null, { timeout: 90000 });
    await page.evaluate(() => window.__skyriver.suspend());
    await Promise.all(served);
    const stations = require('esbuild').buildSync({ stdin: { resolveDir: game, contents:
      "import {warpCanyon} from './src/render/canyonWarp';const stations=[];for(let route=0;route<16;route++)for(const lateral of[0,-2600,2600,-5200,5200]){const v=route*800,p=warpCanyon(lateral,v,{x:0,z:0,heading:0});stations.push({id:stations.length,index:stations.length,routeV:v,lateral,x:p.x,y:1050,z:p.z})}window.__facadeParitySpatial={stations};" }, bundle: true, write: false, format: 'iife' }).outputFiles[0].text;
    await page.addScriptTag({ content: stations });
    report.gpu = await page.evaluate(observeFacadeParity);
    report.sourceShaderSha256 = sha(report.gpu.sourceShaders.fragment);
    assert.equal(report.sourceManifestDigest, computeSourceManifest(game).digest, 'LAB_LOD_SOURCE_CHANGED_DURING_CAPTURE');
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
  return validateFacadeEvidence(report);
}
module.exports = { captureFacadeParity, validateFacadeEvidence };
