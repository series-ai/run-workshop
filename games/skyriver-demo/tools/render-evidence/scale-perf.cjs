#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const Module = require('node:module');
const http = require('node:http');
const https = require('node:https');
const { gunzipSync } = require('node:zlib');
const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_MODULE || (fs.existsSync('/Users/pany/.npm/_npx/705bc6b22212b352/node_modules/playwright')
  ? '/Users/pany/.npm/_npx/705bc6b22212b352/node_modules/playwright'
  : 'playwright');
const { chromium } = require(PLAYWRIGHT_PATH);
const { observeBrowser, observeStructure } = require('./lab-observe.cjs');

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const TIERS = ['high', 'medium', 'low'];
const SEED = 424242;
const VIEWPORT = Object.freeze({ width: 1280, height: 720 });
const DPR = 1.25;
const WARMUP_FRAMES = 120;
const SAMPLE_FRAMES = 180;
const TOTAL_FRAMES = WARMUP_FRAMES + SAMPLE_FRAMES;
const VIEW_BLOCK_FRAMES = 6;
const LANDMARK_FLOOR = 3;
const TOUR_LANDMARK_FLOOR = 1;
const LANDMARK_LIT_PIXEL_FLOOR = 30;
const NEON_PIXEL_SHARE = 0.009;
const DRAW_CALL_LIMIT = 32;
const EXPECTED_AUTHORITY_COUNT = 22112;
const EXPECTED_AUTHORITY_DIGEST = '4f6024f571937f07';
const SOFTWARE_GPU = /swiftshader|llvmpipe|software raster/i;
const DEFAULT_OLD_BOUNDS = Object.freeze({ minX: -3370, maxX: 6397, minY: 122, maxY: 7600, minZ: -5780, maxZ: 3986 });
const SOURCE_FILES = Object.freeze([
  'src/main.ts',
  'src/render/scene.ts',
  'src/render/flightPresentation.ts',
  'src/render/traffic.ts',
  'src/render/city.ts',
  'src/world/cityAuthority.ts',
  'src/world/solids.ts',
  'src/world/flightBounds.ts',
]);

function sha(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

function parseArgs(argv) {
  const values = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i], value = argv[i + 1];
    if (!/^--[a-z-]+$/.test(flag || '') || value === undefined) throw Error('Use named argument pairs.');
    const key = flag.slice(2);
    if (values[key] !== undefined) throw Error('Duplicate argument: --' + key);
    values[key] = value;
  }
  const allowed = new Set(['url', 'out', 'stage', 'bounds', 'old-bounds', 'dist']);
  for (const key of Object.keys(values)) if (!allowed.has(key)) throw Error('Unknown argument: --' + key);
  for (const key of ['url', 'out', 'stage', 'bounds']) if (!values[key]) throw Error('Missing --' + key);
  let url;
  try { url = new URL(values.url); } catch { throw Error('Invalid --url.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw Error('--url must use HTTP or HTTPS.');
  let bounds;
  try { bounds = JSON.parse(values.bounds); } catch { throw Error('--bounds must be valid JSON.'); }
  const names = ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ'];
  if (!bounds || typeof bounds !== 'object' || Array.isArray(bounds) || names.some(name => !Number.isFinite(bounds[name]))) {
    throw Error('--bounds needs finite minX, maxX, minY, maxY, minZ, and maxZ values.');
  }
  for (const axis of ['X', 'Y', 'Z']) if (bounds['min' + axis] >= bounds['max' + axis]) throw Error('--bounds has an invalid ' + axis + ' range.');
  let oldBounds = DEFAULT_OLD_BOUNDS;
  if (values['old-bounds']) {
    try { oldBounds = JSON.parse(values['old-bounds']); } catch { throw Error('--old-bounds must be valid JSON.'); }
    if (!oldBounds || typeof oldBounds !== 'object' || Array.isArray(oldBounds) || names.some(name => !Number.isFinite(oldBounds[name]))) throw Error('--old-bounds needs six finite limits.');
    for (const axis of ['X', 'Y', 'Z']) if (oldBounds['min' + axis] >= oldBounds['max' + axis]) throw Error('--old-bounds has an invalid ' + axis + ' range.');
  }
  return {
    url: url.href,
    out: path.resolve(values.out),
    stage: values.stage,
    bounds: Object.fromEntries(names.map(name => [name, bounds[name]])),
    oldBounds: Object.fromEntries(names.map(name => [name, oldBounds[name]])),
    dist: path.resolve(PROJECT_ROOT, values.dist || 'dist'),
  };
}

function walkHashes(root) {
  const rows = [];
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile()) rows.push({ relative: path.relative(root, full).split(path.sep).join('/'), sha256: sha(fs.readFileSync(full)), bytes: fs.statSync(full).size });
    }
  };
  visit(root);
  rows.sort((a, b) => a.relative.localeCompare(b.relative));
  return rows;
}

function compileFlightBounds() {
  const esbuild = require(path.join(PROJECT_ROOT, 'node_modules/esbuild'));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'skyriver-flight-bounds-'));
  try {
    const entry = path.join(PROJECT_ROOT, 'src/world/flightBounds.ts');
    const output = path.join(temp, 'flight-bounds.cjs');
    const result = esbuild.buildSync({ entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent' });
    const compiled = new Module(output, module);
    compiled.filename = output;
    compiled.paths = Module._nodeModulePaths(PROJECT_ROOT);
    compiled._compile(result.outputFiles[0].text, output);
    return compiled.exports.SKYRIVER_FLIGHT_BOUNDS;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function sourceBinding(candidateBounds) {
  const browserBindingPath = path.join(PROJECT_ROOT, 'src/data/browser/city-snapshot-424242.binding.json');
  const nodeBindingPath = path.join(PROJECT_ROOT, 'src/data/node/city-snapshot-424242.binding.json');
  const browserManifestPath = path.join(PROJECT_ROOT, 'src/data/browser/source-manifest.json');
  const browserBindingBytes = fs.readFileSync(browserBindingPath);
  const nodeBindingBytes = fs.readFileSync(nodeBindingPath);
  const browserBinding = JSON.parse(browserBindingBytes.toString('utf8'));
  const nodeBinding = JSON.parse(nodeBindingBytes.toString('utf8'));
  if (browserBinding.sourceManifestDigest !== nodeBinding.sourceManifestDigest) throw Error('Snapshot source digests differ.');
  if (!/^[0-9a-f]{64}$/.test(browserBinding.sourceManifestDigest || '')) throw Error('Snapshot source digest is invalid.');
  const manifestBytes = fs.readFileSync(browserManifestPath);
  const manifest = JSON.parse(manifestBytes.toString('utf8'));
  const currentManifest = require(path.join(PROJECT_ROOT, 'tools/generate-city-snapshot.cjs')).computeSourceManifest(PROJECT_ROOT);
  if (manifest.length === 0 || currentManifest.digest !== browserBinding.sourceManifestDigest || currentManifest.digest !== nodeBinding.sourceManifestDigest) {
    throw Error('Current source manifest differs from both snapshot bindings.');
  }
  if (JSON.stringify(manifest) !== JSON.stringify(currentManifest.records)) throw Error('Browser source manifest rows differ from current source files.');
  const authoritativeBounds = compileFlightBounds();
  const boundNames = ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ'];
  const expectedBounds = Object.fromEntries(boundNames.map(name => [name, authoritativeBounds[name]]));
  if (candidateBounds && JSON.stringify(expectedBounds) !== JSON.stringify(candidateBounds)) {
    throw Error('Candidate bounds differ from compiled SKYRIVER_FLIGHT_BOUNDS.');
  }
  const sourceFiles = Object.fromEntries(SOURCE_FILES.map(relative => [relative, sha(fs.readFileSync(path.join(PROJECT_ROOT, relative)))]));
  return {
    sourceManifestDigest: currentManifest.digest,
    currentSourceManifestRowCount: currentManifest.records.length,
    browserSnapshotBindingSha256: sha(browserBindingBytes),
    nodeSnapshotBindingSha256: sha(nodeBindingBytes),
    browserSourceManifestSha256: sha(manifestBytes),
    sourceFiles,
    authoritativeFlightBounds: expectedBounds,
    browserSnapshotBinding: browserBinding,
    nodeSnapshotBinding: nodeBinding,
  };
}

function tierBudget(tier, cpuRate) {
  return { frameBudgetMs: tier === 'low' ? 22.2 : 16.7, missedFrameLimit: 0, cpuThrottleRate: cpuRate };
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : null;
}

function statistics(values) {
  return { count: values.length, p50: percentile(values, 0.5), p95: percentile(values, 0.95), p99: percentile(values, 0.99), max: values.length ? Math.max(...values) : null };
}

function tierUrl(rawUrl, tier) {
  const url = new URL(rawUrl);
  url.searchParams.set('tier', tier);
  return url.href;
}

function assetPath(responseUrl, baseUrl, distRoot) {
  const base = new URL(baseUrl), current = new URL(responseUrl);
  if (current.origin !== base.origin) return null;
  let basePath = base.pathname;
  if (!basePath.endsWith('/')) basePath = basePath.slice(0, basePath.lastIndexOf('/') + 1);
  if (!current.pathname.startsWith(basePath)) return null;
  let relative = decodeURIComponent(current.pathname.slice(basePath.length));
  if (!relative || relative === '/') relative = 'index.html';
  const file = path.resolve(distRoot, relative);
  if (file !== distRoot && !file.startsWith(distRoot + path.sep)) throw Error('Served asset path escapes dist.');
  return { file, relative: relative.split(path.sep).join('/') };
}

function attachAssetChecks(page, baseUrl, distRoot, diskHashes, pending, rows, errors) {
  page.on('response', response => {
    pending.push((async () => {
      const mapped = assetPath(response.url(), baseUrl, distRoot);
      if (!mapped) return;
      if (response.status() < 200 || response.status() >= 300) throw Error('Dist response status ' + response.status() + ': ' + mapped.relative);
      const expected = diskHashes.get(mapped.relative);
      if (!expected || !fs.existsSync(mapped.file)) throw Error('Served dist asset is absent on disk: ' + mapped.relative);
      const body = await response.body(), actual = sha(body);
      const encoding = response.headers()['content-encoding'] || 'identity';
      const diskBytes = fs.readFileSync(mapped.file);
      const precompressed = diskBytes[0] === 0x1f && diskBytes[1] === 0x8b;
      const decodedDisk = encoding === 'gzip' && precompressed ? gunzipSync(diskBytes) : diskBytes;
      if (encoding !== 'identity' && encoding !== 'gzip') throw Error('Unsupported dist response encoding: ' + encoding);
      if (actual !== sha(decodedDisk)) throw Error('Decoded dist asset hash differs from disk: ' + mapped.relative);
      rows.push({ relative: mapped.relative, diskSha256: expected.sha256,
        decodedSha256: actual, encoding, decodedBytes: body.length });
    })().catch(error => { errors.push(error.message); }));
  });
  page.on('requestfailed', request => {
    if (assetPath(request.url(), baseUrl, distRoot)) errors.push('Dist request failed: ' + request.url());
  });
}

async function verifyWireAssets(baseUrl, inventory) {
  return Promise.all(inventory.map(expected => new Promise((resolve, reject) => {
    const url = new URL(expected.relative, baseUrl);
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.get(url, { headers: { 'Accept-Encoding': 'identity' } }, response => {
      if (response.statusCode !== 200) { response.resume(); reject(Error('Wire asset status: ' + expected.relative)); return; }
      const chunks = []; let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > expected.bytes) response.destroy(Error('Wire asset size: ' + expected.relative));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        const actual = sha(Buffer.concat(chunks));
        if (actual !== expected.sha256) reject(Error('Wire dist hash mismatch: ' + expected.relative));
        else resolve({ relative: expected.relative, sha256: actual, bytes,
          encoding: response.headers['content-encoding'] || 'identity' });
      });
    });
    request.setTimeout(30000, () => request.destroy(Error('Wire asset timeout: ' + expected.relative)));
    request.on('error', reject);
  })));
}

async function settleAssets(pending) {
  await Promise.all([...pending]);
}

function assertRequiredAssets(rows, label) {
  if (!rows.some(row => row.relative === 'index.html')) throw Error(label + ' index.html was not hash-checked.');
  if (!rows.some(row => /^assets\/city-snapshot-424242(?:[.-])/.test(row.relative))) throw Error(label + ' city snapshot was not hash-checked.');
}

async function waitForApp(page, fakeClock) {
  if (!fakeClock) {
    await page.waitForFunction(() => !!window.__skyriver?.session?.runner?.ready && window.__skyriver.stats().firstFrameMs !== null, null, { timeout: 90000 });
    return;
  }
  for (let i = 0; i < 6000; i += 1) {
    await page.clock.runFor(16);
    if (await page.evaluate(() => !!window.__skyriver?.session?.runner?.ready && window.__skyriver.stats().firstFrameMs !== null)) return;
  }
  throw Error('App did not reach its first frame during trace capture.');
}

async function collectTrace(page, config) {
  const pendingTrace = page.evaluate(async input => {
    const app = window.__skyriver, scene = app.scene, camera = scene.camera;
    if (!app || !scene || !app.session.runner.ready) throw Error('Trace app is not ready.');
    scene.resize(1280, 720);
    const tower = scene.scene.getObjectByName('skyriver.city.towers');
    const gl = scene.renderer.getContext();
    const colors = tower?.geometry?.attributes?.aTint, owners = tower?.geometry?.attributes?.aMaterial;
    const megaTint = tower?.material?.uniforms?.uMegaTint?.value;
    if (!tower || !colors || !owners || !megaTint) throw Error('Mega tower geometry evidence is missing.');
    const V = camera.position.constructor, M = camera.matrixWorld.constructor;
    const ownerRows = new Map();
    let cityX = 0, cityZ = 0;
    for (let i = 0; i < tower.count; i += 1) {
      const matrix = new M().fromArray(tower.instanceMatrix.array, i * 16).premultiply(tower.matrixWorld);
      const center = new V().setFromMatrixPosition(matrix);
      cityX += center.x / tower.count;
      cityZ += center.z / tower.count;
      if (Math.hypot(colors.getX(i) - megaTint.r, colors.getY(i) - megaTint.g, colors.getZ(i) - megaTint.b) >= 0.02) continue;
      const ownerQ = Math.floor(Math.max(0, Math.min(1 - 1 / 65536, owners.getX(i))) * 65536);
      const e = matrix.elements;
      const item = { index: i, ownerQ, x: center.x, y: center.y, z: center.z, height: Math.hypot(e[4], e[5], e[6]) };
      const previous = ownerRows.get(ownerQ);
      if (!previous || item.height > previous.height) ownerRows.set(ownerQ, item);
    }
    const mega = [...ownerRows.values()];
    if (mega.length < input.landmarkFloor) throw Error('Distinct canonical mega tower owners are below the landmark floor.');
    let best = null;
    for (const point of mega) {
      const nearest = mega.filter(row => row.ownerQ !== point.ownerQ)
        .map(row => ({ row, distance: Math.hypot(point.x - row.x, point.z - row.z) }))
        .sort((a, b) => a.distance - b.distance).slice(0, 2);
      const score = nearest.reduce((sum, row) => sum + row.distance, 0);
      if (nearest.length === 2 && (!best || score < best.score)) best = { score, points: [point, ...nearest.map(row => row.row)] };
    }
    if (!best) throw Error('A three-owner mega tower group is missing.');
    const rangeTarget = best.points.reduce((sum, point) => ({ x: sum.x + point.x / 3, y: sum.y + point.y / 3, z: sum.z + point.z / 3 }), { x: 0, y: 0, z: 0 });
    const b = input.bounds, width = b.maxX - b.minX, height = b.maxY - b.minY, depth = b.maxZ - b.minZ;
    const cameras = {
      boundary: {
        position: [b.minX + width * 0.92, b.maxY - 200, b.minZ + depth * 0.5],
        target: [cityX, b.minY + height * 0.08, cityZ],
        up: [0, 0, 1], fov: 50, far: 60000,
      },
      range: {
        position: [b.minX + width * 0.58, b.minY + height * 0.82, b.minZ + depth * 0.42],
        target: [rangeTarget.x, rangeTarget.y + Math.max(50, Math.min(500, best.points[0].height * 0.2)), rangeTarget.z],
        up: [0, 0, 1], fov: 50, far: 60000,
      },
    };
    for (const [name, view] of Object.entries(cameras)) {
      const [x, y, z] = view.position;
      if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY || z < b.minZ || z > b.maxZ) throw Error(name + ' camera is outside candidate bounds.');
    }
    const boundary = cameras.boundary.position;
    if (!(boundary[0] < input.oldBounds.minX || boundary[0] > input.oldBounds.maxX || boundary[1] < input.oldBounds.minY || boundary[1] > input.oldBounds.maxY || boundary[2] < input.oldBounds.minZ || boundary[2] > input.oldBounds.maxZ)) {
      throw Error('Boundary camera does not cross the previous flight limit.');
    }
    const applyCamera = view => {
      camera.position.fromArray(view.position);
      camera.up.fromArray(view.up);
      camera.fov = view.fov;
      camera.far = view.far;
      camera.lookAt(...view.target);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    };
    const snapshotCamera = () => ({ position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), up: camera.up.toArray(), fov: camera.fov, near: camera.near, far: camera.far });
    const projectLandmarks = () => {
      camera.updateMatrixWorld(true);
      scene.scene.updateMatrixWorld(true);
      const matrix = new M(), point = new V();
      const widthCss = gl.drawingBufferWidth / scene.renderer.getPixelRatio();
      const heightCss = gl.drawingBufferHeight / scene.renderer.getPixelRatio();
      const rows = [];
      const liveTint = tower.geometry.getAttribute('aTint'), liveOwner = tower.geometry.getAttribute('aMaterial');
      const liveMega = new Map();
      for (let index = 0; index < tower.count; index += 1) {
        if (Math.hypot(liveTint.getX(index) - megaTint.r, liveTint.getY(index) - megaTint.g, liveTint.getZ(index) - megaTint.b) >= 0.02) continue;
        const ownerQ = Math.floor(Math.max(0, Math.min(1 - 1 / 65536, liveOwner.getX(index))) * 65536);
        matrix.fromArray(tower.instanceMatrix.array, index * 16);
        const e = matrix.elements, height = Math.hypot(e[4], e[5], e[6]);
        if (!liveMega.has(ownerQ) || height > liveMega.get(ownerQ).height) liveMega.set(ownerQ, { index, ownerQ, height });
      }
      for (const item of liveMega.values()) {
        matrix.fromArray(tower.instanceMatrix.array, item.index * 16).premultiply(tower.matrixWorld);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, inDepth = 0;
        for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) for (const z of [-0.5, 0.5]) {
          point.set(x, y, z).applyMatrix4(matrix).project(camera);
          if (point.z < -1 || point.z > 1) continue;
          inDepth += 1;
          const px = (point.x + 1) * widthCss / 2, py = (1 - point.y) * heightCss / 2;
          minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
        }
        if (!inDepth || maxX < 0 || minX > widthCss || maxY < 0 || minY > heightCss) continue;
        const width = Math.max(0, Math.min(widthCss, maxX) - Math.max(0, minX));
        const height = Math.max(0, Math.min(heightCss, maxY) - Math.max(0, minY));
        if (width >= 12 && height >= 30) rows.push({ ownerQ: item.ownerQ, instance: item.index, x: Math.round(minX), y: Math.round(minY), widthCss: Math.round(width), heightCss: Math.round(height) });
      }
      return rows;
    };
    const pngFromBuffer = () => {
      const gl = scene.renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
      const bytes = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      const context = canvas.getContext('2d'), image = context.createImageData(width, height);
      for (let y = 0; y < height; y += 1) image.data.set(bytes.subarray((height - y - 1) * width * 4, (height - y) * width * 4), y * width * 4);
      context.putImageData(image, 0, 0);
      return { pngDataUrl: canvas.toDataURL('image/png'), width, height, bytes };
    };
    // Keep each production vertex shader and its discard rules. Use owner IDs only
    // for this depth-tested capture pass. The timed context uses original materials.
    const ownerPixels = original => {
      const saved = [], clones = new Map();
      const idOutput = 'float idQ = floor(clamp(vMaterial, 0.0, 1.0 - 1.0 / 65536.0) * 65536.0); gl_FragColor = distance(vTint, uMegaTint) < 0.02 ? vec4(mod(idQ, 256.0) / 255.0, floor(idQ / 256.0) / 255.0, 1.0, 1.0) : vec4(0.0, 0.0, 0.0, 1.0);';
      const wrap = (source, output) => {
        if (!/void\s+main\s*\(\s*\)/.test(source)) throw Error('Owner pass cannot find the production fragment entry.');
        return source.replace(/void\s+main\s*\(\s*\)/, 'void ownerCaptureMain()') + '\nvoid main() { ownerCaptureMain(); ' + output + ' }\n';
      };
      const clone = (material, owner) => {
        const key = material.uuid + (owner ? ':owner' : ':occluder');
        if (clones.has(key)) return clones.get(key);
        const copy = material.clone();
        const output = owner ? idOutput : 'gl_FragColor = vec4(0.0, 0.0, 0.0, gl_FragColor.a);';
        if (copy.fragmentShader) copy.fragmentShader = wrap(copy.fragmentShader, output);
        else {
          const compile = material.onBeforeCompile;
          copy.onBeforeCompile = function(shader, renderer) {
            compile.call(this, shader, renderer);
            shader.fragmentShader = wrap(shader.fragmentShader, output);
          };
          copy.customProgramCacheKey = () => key + ':v10-owner-pass';
        }
        clones.set(key, copy);
        return copy;
      };
      try {
        scene.scene.traverse(object => {
          if (!object.material) return;
          saved.push([object, object.material]);
          object.material = Array.isArray(object.material)
            ? object.material.map(material => clone(material, object === tower))
            : clone(object.material, object === tower);
        });
        scene.renderer.render(scene.scene, camera);
        const ids = new Uint8Array(original.bytes.length);
        gl.readPixels(0, 0, original.width, original.height, gl.RGBA, gl.UNSIGNED_BYTE, ids);
        const keys = new Set(mega.map(row => row.ownerQ)), counts = new Map();
        for (let offset = 0; offset < ids.length; offset += 4) {
          if (ids[offset + 2] !== 255 || ids[offset + 3] !== 255) continue;
          const key = ids[offset] + ids[offset + 1] * 256;
          if (!keys.has(key)) continue;
          const x = (offset / 4) % original.width, y = Math.floor(offset / 4 / original.width);
          const row = counts.get(key) || { ownerQ: key, pixels: 0, litPixels: 0, minX: x, maxX: x, minY: y, maxY: y };
          row.pixels += 1;
          if (original.bytes[offset] * 0.2126 + original.bytes[offset + 1] * 0.7152 + original.bytes[offset + 2] * 0.0722 >= 24) row.litPixels += 1;
          row.minX = Math.min(row.minX, x); row.maxX = Math.max(row.maxX, x);
          row.minY = Math.min(row.minY, y); row.maxY = Math.max(row.maxY, y);
          counts.set(key, row);
        }
        return [...counts.values()].map(row => ({ ...row,
          widthCss: (row.maxX - row.minX + 1) / scene.renderer.getPixelRatio(),
          heightCss: (row.maxY - row.minY + 1) / scene.renderer.getPixelRatio() }));
      } finally {
        for (const [object, material] of saved) object.material = material;
        for (const material of clones.values()) material.dispose();
        scene.renderer.render(scene.scene, camera);
      }
    };
    const observer = (0, eval)('(' + input.observerSource + ')');
    const observerOptions = { isolateWindows: false, structureSource: input.structureSource };
    const captures = [];
    const capture = view => {
      const observed = observer(observerOptions);
      const image = pngFromBuffer();
      const boxes = projectLandmarks();
      const ownerEvidence = ownerPixels(image);
      return {
        view,
        camera: snapshotCamera(),
        observer: { calls: observed.calls, fullPixels: observed, structure: observed.structure, glError: observed.glError },
        landmarks: boxes,
        ownerPixels: ownerEvidence,
        pngDataUrl: image.pngDataUrl,
        drawingBuffer: [image.width, image.height],
      };
    };
    const readSubmittedAttribute = (program, name, attribute) => {
      let shaderName = name;
      let location = gl.getAttribLocation(program, shaderName);
      if (location < 0 && name === 'instanceMatrix') {
        shaderName = 'instanceMatrix0';
        location = gl.getAttribLocation(program, shaderName);
      }
      if (location < 0) throw Error('Native draw has no active ' + name + ' attribute.');
      const buffer = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
      if (!buffer || typeof gl.getBufferSubData !== 'function' || typeof gl.COPY_READ_BUFFER !== 'number') {
        throw Error('Native draw has no readable GPU buffer for ' + name + '.');
      }
      const previous = gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
      try {
        gl.bindBuffer(gl.COPY_READ_BUFFER, buffer);
        const bufferBytes = gl.getBufferParameter(gl.COPY_READ_BUFFER, gl.BUFFER_SIZE);
        if (bufferBytes < attribute.array.byteLength || bufferBytes % 4 !== 0) throw Error('Native ' + name + ' buffer has an invalid size.');
        const values = new Float32Array(attribute.array.length);
        gl.getBufferSubData(gl.COPY_READ_BUFFER, 0, values);
        let same = true;
        for (let i = 0; i < values.length; i += 1) if (!Object.is(values[i], attribute.array[i])) { same = false; break; }
        return { values, bytes: attribute.array.byteLength, bufferBytes, shaderName, location, sameAsCpu: same };
      } finally {
        gl.bindBuffer(gl.COPY_READ_BUFFER, previous);
      }
    };
    const renderer = scene.renderer;
    const originalRenderBufferDirect = renderer.renderBufferDirect;
    let uploadedDraw = null, uploadedDrawError = null;
    renderer.renderBufferDirect = function (...args) {
      const result = originalRenderBufferDirect.apply(this, args);
      if (!uploadedDraw && args[4] === tower) {
        try {
          const program = gl.getParameter(gl.CURRENT_PROGRAM);
          if (!program) throw Error('Native tower draw has no active WebGL program.');
          uploadedDraw = {
            matrix: readSubmittedAttribute(program, 'instanceMatrix', tower.instanceMatrix),
            tint: readSubmittedAttribute(program, 'aTint', colors),
          };
        } catch (error) { uploadedDrawError = error.message || String(error); }
      }
      return result;
    };
    try { scene.composer.render(0); }
    finally { renderer.renderBufferDirect = originalRenderBufferDirect; }
    if (!uploadedDraw) throw Error('Could not read buffers after a native tower draw: ' + (uploadedDrawError || 'draw was not observed.'));
    const hashBytes = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map(value => value.toString(16).padStart(2, '0')).join('');
    const matrixBytes = new Uint8Array(tower.instanceMatrix.array.buffer, tower.instanceMatrix.array.byteOffset, tower.instanceMatrix.array.byteLength);
    const tintBytes = new Uint8Array(colors.array.buffer, colors.array.byteOffset, colors.array.byteLength);
    const uploadedMatrix = uploadedDraw.matrix;
    const uploadedTint = uploadedDraw.tint;
    const boxes = scene.layout?.boxes;
    if (!Array.isArray(boxes) || boxes.length !== input.expectedAuthorityCount) throw Error('Full authoritative city box set is missing or has the wrong count.');
    let hashA = 0x811c9dc5, hashB = 0x1000193f;
    const fnv32 = (hash, word) => Math.imul(hash ^ word, 0x01000193) >>> 0;
    const fnvStep = word => { hashA = fnv32(hashA, word); hashB = fnv32(hashB, (word ^ 0x9e3779b9) >>> 0); };
    const scratch = new DataView(new ArrayBuffer(4));
    for (const row of boxes) {
      fnvStep(row.id);
      for (const value of row.matrix) { scratch.setFloat32(0, value, true); fnvStep(scratch.getUint32(0, true)); }
    }
    const authorityDigest = hashB.toString(16).padStart(8, '0') + hashA.toString(16).padStart(8, '0');
    if (authorityDigest !== input.expectedAuthorityDigest) throw Error('Full authoritative city digest differs from the pinned seed.');
    const worldEvidence = {
      cityLayoutSeed: scene.layout.seed,
      authoritativeBoxCount: boxes.length,
      authoritativeBoxDigest: authorityDigest,
      towerInstanceCount: tower.count,
      canonicalMegaOwnerCount: mega.length,
      cpuMatrixVersion: tower.instanceMatrix.version,
      cpuMatrixSha256: await hashBytes(matrixBytes),
      uploadedMatrixSha256: await hashBytes(new Uint8Array(uploadedMatrix.values.buffer)),
      uploadedMatrixBytes: uploadedMatrix.bytes,
      uploadedMatrixBufferBytes: uploadedMatrix.bufferBytes,
      uploadedMatrixAttribute: { name: uploadedMatrix.shaderName, location: uploadedMatrix.location },
      uploadedMatrixMatchesCpu: uploadedMatrix.sameAsCpu,
      tintVersion: colors.version,
      cpuTintSha256: await hashBytes(tintBytes),
      uploadedTintSha256: await hashBytes(new Uint8Array(uploadedTint.values.buffer)),
      uploadedTintBytes: uploadedTint.bytes,
      uploadedTintBufferBytes: uploadedTint.bufferBytes,
      uploadedTintAttribute: { name: uploadedTint.shaderName, location: uploadedTint.location },
      uploadedTintMatchesCpu: uploadedTint.sameAsCpu,
      rangeLandmarkOwners: best.points.map(point => point.ownerQ),
      rangeLandmarkInstances: best.points.map(point => point.index),
    };
    if (!worldEvidence.uploadedMatrixMatchesCpu || !worldEvidence.uploadedTintMatchesCpu) throw Error('Uploaded scene attributes differ from their CPU source arrays.');
    const originalUpdate = scene.update, frames = [];
    let resolveTrace, rejectTrace;
    const resultPromise = new Promise((resolve, reject) => { resolveTrace = resolve; rejectTrace = reject; });
    const restore = () => { scene.update = originalUpdate; };
    scene.update = function captureProductionState(tick, projection, alpha) {
      try {
        const index = frames.length;
        const viewIndex = Math.floor(index / input.viewBlockFrames) % 3;
        const view = ['boundary', 'range', 'tour'][viewIndex];
        if (view === 'boundary' || view === 'range') applyCamera(cameras[view]);
        const state = app.renderState();
        if (!state || state.current.tick !== tick) throw Error('Production render state and scene update differ.');
        const result = originalUpdate.call(this, tick, projection, alpha);
        const cameraSnapshot = snapshotCamera();
        const row = { state: JSON.parse(JSON.stringify(state)), view, camera: cameraSnapshot };
        frames.push(row);
        window.__scalePerfTraceCount = frames.length;
        if (index < input.captureFirstFrames && index % input.viewBlockFrames === 0) captures.push({ ...capture(view), traceIndex: index });
        if (frames.length >= input.totalFrames) {
          app.suspend();
          restore();
          resolveTrace({ frames, cameras, captures, worldEvidence });
        }
        return result;
      } catch (error) {
        app.suspend();
        restore();
        rejectTrace(error);
        throw error;
      }
    };
    window.__scalePerfTraceCount = 0;
    window.__scalePerfTracePromise = resultPromise;
    return await resultPromise;
  }, {
    bounds: config.bounds,
    oldBounds: config.oldBounds,
    totalFrames: TOTAL_FRAMES,
    viewBlockFrames: VIEW_BLOCK_FRAMES,
    captureFirstFrames: VIEW_BLOCK_FRAMES * 3,
    landmarkFloor: LANDMARK_FLOOR,
    expectedAuthorityCount: EXPECTED_AUTHORITY_COUNT,
    expectedAuthorityDigest: EXPECTED_AUTHORITY_DIGEST,
    observerSource: observeBrowser.toString(),
    structureSource: observeStructure.toString(),
  });
  pendingTrace.catch(() => undefined);
  let capturedFrames = 0;
  for (let i = 0; i < TOTAL_FRAMES + 90; i += 1) {
    await page.clock.runFor(16);
    capturedFrames = await page.evaluate(() => window.__scalePerfTraceCount || 0);
    if (capturedFrames >= TOTAL_FRAMES) break;
  }
  if (capturedFrames < TOTAL_FRAMES) throw Error('Trace capture stopped at ' + capturedFrames + ' of ' + TOTAL_FRAMES + ' frames.');
  return pendingTrace;
}

async function waitForRealApp(page) {
  await page.waitForFunction(() => !!window.__skyriver?.session?.runner?.ready && window.__skyriver.stats().firstFrameMs !== null, null, { timeout: 90000 });
}

async function timedReplay(page, input) {
  return page.evaluate(async options => {
    const app = window.__skyriver;
    if (!app?.scene || !app.session?.runner?.ready) throw Error('Timed app is not ready.');
    if (app.session.seed !== options.seed) throw Error('Timed runtime seed does not match.');
    if (!Array.isArray(options.trace) || options.trace.length !== options.totalFrames) throw Error('Trace frame count is invalid.');
    const scene = app.scene, camera = scene.camera, gl = scene.renderer.getContext(), runner = app.session.runner;
    if (typeof gl.finish !== 'function') throw Error('WebGL completion wait is unavailable.');
    app.suspend();
    app.session.stop();
    await app.session.start();
    const originalSessionUpdate = app.session.update;
    const originalGetState = runner.getRenderState;
    const originalRaf = window.requestAnimationFrame;
    const originalSceneUpdate = scene.update;
    const rows = [], sceneMeasurements = new Map(), errors = [];
    let traceIndex = 0, previousAppRaf = null, activeFrameIndex = null, deadlineTimer = null, finished = false;
    const applyCamera = snapshot => {
      camera.position.fromArray(snapshot.position);
      camera.quaternion.fromArray(snapshot.quaternion);
      camera.up.fromArray(snapshot.up);
      camera.fov = snapshot.fov;
      camera.near = snapshot.near;
      camera.far = snapshot.far;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
    };
    app.session.update = () => originalSessionUpdate.call(app.session, options.simulationDeltaMs);
    runner.getRenderState = () => options.trace[Math.min(traceIndex, options.trace.length - 1)].state;
    scene.update = function timedSceneUpdate(tick, projection, alpha) {
      const index = activeFrameIndex;
      const frame = options.trace[Math.min(index ?? traceIndex, options.trace.length - 1)];
      applyCamera(frame.camera);
      const started = performance.now();
      let result;
      try { result = originalSceneUpdate.call(this, tick, projection, alpha); }
      catch (error) { errors.push('scene update: ' + (error.message || String(error))); throw error; }
      const submitted = performance.now();
      gl.finish();
      const completed = performance.now();
      sceneMeasurements.set(index, { sceneSubmitMs: submitted - started, gpuCompletionWaitMs: completed - submitted, sceneTick: tick, sceneAlpha: alpha, view: frame.view });
      return result;
    };
    const finish = resolve => value => {
      if (finished) return;
      finished = true;
      if (deadlineTimer !== null) clearTimeout(deadlineTimer);
      app.suspend();
      scene.update = originalSceneUpdate;
      app.session.update = originalSessionUpdate;
      runner.getRenderState = originalGetState;
      window.requestAnimationFrame = originalRaf;
      resolve(value);
    };
    const resultPromise = new Promise(resolve => {
      const complete = finish(resolve);
      deadlineTimer = setTimeout(() => complete({ rows, errors: [...errors, 'Timed frame replay did not finish.'], timedOut: true }), 180000);
      window.requestAnimationFrame = callback => originalRaf.call(window, timestamp => {
        const frameBefore = app.stats().frames;
        const frameIndex = traceIndex;
        activeFrameIndex = frameIndex;
        const started = performance.now();
        try { callback(timestamp); }
        catch (error) {
          errors.push('RAF callback: ' + (error.message || String(error)));
          complete({ rows, errors, timedOut: true, frameCount: traceIndex });
          return;
        }
        const completed = performance.now();
        const frameAfter = app.stats().frames;
        if (frameAfter > frameBefore) {
          const detail = sceneMeasurements.get(frameIndex);
          const rafInterval = previousAppRaf === null ? null : timestamp - previousAppRaf;
          previousAppRaf = timestamp;
          if (!detail) errors.push('Main frame did not submit a scene update at trace index ' + frameIndex + '.');
          const traffic = app.traffic.stats();
          const actualState = originalGetState.call(runner);
          const row = {
            traceIndex: frameIndex,
            view: detail?.view ?? options.trace[frameIndex]?.view,
            rafTimestampMs: timestamp,
            rafIntervalMs: rafInterval,
            fullRafCallbackMs: completed - started,
            sceneSubmitMs: detail?.sceneSubmitMs ?? null,
            gpuCompletionWaitMs: detail?.gpuCompletionWaitMs ?? null,
            frameWorkMs: completed - started,
            drawCalls: scene.renderer.info.render.calls,
            activeCars: traffic.activeCars,
            activeThrusters: traffic.activeThrusters,
            impostors: traffic.impostors,
            traceTick: options.trace[frameIndex]?.state?.current?.tick ?? null,
            realRunnerTick: actualState?.current?.tick ?? null,
            realRunnerAlpha: actualState?.alpha ?? null,
          };
          if (frameIndex >= options.warmupFrames) {
            row.sample = frameIndex - options.warmupFrames + 1;
            rows.push(row);
          }
          traceIndex = frameIndex + 1;
          activeFrameIndex = null;
          if (traceIndex >= options.totalFrames) complete({ rows, errors, timedOut: false, frameCount: traceIndex,
            renderSettings: scene.renderSettings(), diagnostics: scene.glDiagnostics(), viewport: Array.from(gl.getParameter(gl.VIEWPORT)),
            browserDpr: window.devicePixelRatio, screen: [window.innerWidth, window.innerHeight], finalGlError: gl.getError(),
            realRunnerTicks: rows.map(item => item.realRunnerTick).filter(Number.isFinite), simulationDeltaMs: options.simulationDeltaMs });
        }
        if (errors.length && !finished) complete({ rows, errors, timedOut: true, frameCount: traceIndex });
      });
    });
    app.resume();
    try { return await resultPromise; }
    finally {
      if (!finished) {
        app.suspend();
        scene.update = originalSceneUpdate;
        app.session.update = originalSessionUpdate;
        runner.getRenderState = originalGetState;
        window.requestAnimationFrame = originalRaf;
      }
    }
  }, input);
}

function visibleFloor(captures) {
  const byView = {};
  for (const capture of captures) {
    const observer = capture.observer?.fullPixels;
    const boxes = capture.landmarks || [];
    const pixelThreshold = observer ? Math.max(1, observer.samples * NEON_PIXEL_SHARE) : Infinity;
    const visible = (capture.ownerPixels || []).filter(row => row.widthCss >= 12 && row.heightCss >= 30 && row.litPixels >= LANDMARK_LIT_PIXEL_FLOOR);
    const required = capture.view === 'tour' ? TOUR_LANDMARK_FLOOR : LANDMARK_FLOOR;
    byView[capture.view] = {
      distinctProjectedMegaOwners: boxes.length,
      ownerKeys: boxes.map(row => row.ownerQ),
      distinctVisibleOwners: visible.length,
      visibleOwnerKeys: visible.map(row => row.ownerQ),
      requiredVisibleOwners: required,
      neonPixels: observer?.neonPixels ?? null,
      neonPixelThreshold: pixelThreshold,
      litPixels: observer?.litPixels ?? null,
      pixelSamples: observer?.samples ?? null,
      pass: visible.length >= required && (capture.view !== 'tour' || (Number.isFinite(observer?.neonPixels) && observer.neonPixels >= pixelThreshold)),
    };
  }
  return byView;
}

function summarizeRun(tier, cpuRate, data, diagnostics, device, sourceMatrixEvidence) {
  const budget = tierBudget(tier, cpuRate), rows = data.rows;
  const frame = statistics(rows.map(row => row.frameWorkMs));
  const cpu = statistics(rows.map(row => row.sceneSubmitMs).filter(Number.isFinite));
  const gpuWait = statistics(rows.map(row => row.gpuCompletionWaitMs).filter(Number.isFinite));
  const raf = statistics(rows.map(row => row.rafIntervalMs).filter(Number.isFinite));
  const misses = rows.filter(row => Number.isFinite(row.rafIntervalMs) && row.rafIntervalMs > budget.frameBudgetMs).length;
  const calls = rows.map(row => row.drawCalls);
  const landmarks = visibleFloor(data.captures);
  const gatedViews = ['boundary', 'range', 'tour'];
  const landmarkPass = gatedViews.every(view => landmarks[view]?.pass === true);
  const software = SOFTWARE_GPU.test(JSON.stringify(diagnostics));
  const errorFree = data.errors.length === 0 && data.finalGlError === 0 && !software && !data.timedOut;
  const pass = errorFree && landmarkPass && rows.length === SAMPLE_FRAMES &&
    (frame.p95 ?? Infinity) <= budget.frameBudgetMs && (raf.p95 ?? Infinity) <= budget.frameBudgetMs &&
    misses === 0 && Math.max(0, ...calls) <= DRAW_CALL_LIMIT;
  const actualTicks = data.realRunnerTicks.filter(Number.isFinite);
  return {
    tier,
    cpuMode: cpuRate === 4 ? '4x CDP CPU throttle proxy for mobile CPU' : 'unthrottled desktop CPU',
    budget,
    pass,
    errors: data.errors,
    frameWorkMs: frame,
    sceneSubmitMs: cpu,
    gpuCompletionWaitMs: gpuWait,
    rafIntervalMs: raf,
    missedFrameCount: misses,
    missedDeadlineDefinition: 'A measured main application RAF starts later than the configured tier budget after the prior main application RAF timestamp.',
    drawCalls: { min: calls.length ? Math.min(...calls) : null, median: percentile(calls, 0.5), p95: percentile(calls, 0.95), max: calls.length ? Math.max(...calls) : null, limit: DRAW_CALL_LIMIT },
    population: { activeCars: statistics(rows.map(row => row.activeCars)), activeThrusters: statistics(rows.map(row => row.activeThrusters)), impostors: statistics(rows.map(row => row.impostors)) },
    visibleLandmarkFloor: { law: 'V10_RANGE_OWNER_PIXELS', requiredRangeOwners: LANDMARK_FLOOR, requiredTourOwners: TOUR_LANDMARK_FLOOR,
      requiredLitPixelsPerOwner: LANDMARK_LIT_PIXEL_FLOOR, requiredVisibleWidthCss: 12, requiredVisibleHeightCss: 30,
      requiredTourNeonPixelShare: NEON_PIXEL_SHARE, byView: landmarks, gateViews: gatedViews, pass: landmarkPass,
      source: 'An untimed owner-ID pass keeps the production vertex shaders, discard rules, and scene occluders. Original frame luminance must reach 24 in each counted pixel.' },
    pixelCaptures: data.captures.map(({ pngDataUrl, ...capture }) => capture),
    captureFiles: data.captureFiles,
    device,
    gpu: diagnostics,
    sourceMatrixEvidence,
    frameCount: data.frameCount,
    sampleCount: rows.length,
    warmupFrames: WARMUP_FRAMES,
    sampledTraceTicks: [data.trace[WARMUP_FRAMES]?.state?.current?.tick ?? null, data.trace.at(-1)?.state?.current?.tick ?? null],
    realRunnerTickRange: actualTicks.length ? [Math.min(...actualTicks), Math.max(...actualTicks)] : null,
    simulationDeltaMs: data.simulationDeltaMs,
    assetResponseCount: data.assetRows.length,
    checkedAssets: data.assetRows,
    elapsedClock: 'Native performance.now and requestAnimationFrame in a separate real-time browser context. No Playwright clock runs during timing.',
    limitations: [
      'GPU completion wait is wall time spent in gl.finish. It is not isolated GPU execution time.',
      'The boundary view tests the candidate camera volume. The flyer and traffic anchor follow captured canonical render states. It is not flight or human navigation proof.',
      'The 4x CDP CPU throttle is a mobile CPU proxy. It does not model a mobile GPU or display.',
      'The runner advances with a fixed 1000/60 ms update while the getter supplies captured render states. The report records the real runner tick range.',
    ],
  };
}

function htmlReport(report) {
  const rows = report.runs.map(run => `<tr><td>${escapeHtml(run.tier)}${run.budget?.cpuThrottleRate === 4 ? ' · CPU 4x' : ''}</td><td>${run.pass ? 'PASS' : 'FAIL'}</td><td>${run.frameWorkMs?.p50?.toFixed(2) ?? '—'} / ${run.frameWorkMs?.p95?.toFixed(2) ?? '—'} / ${run.frameWorkMs?.p99?.toFixed(2) ?? '—'}</td><td>${run.missedFrameCount ?? '—'}</td><td>${run.drawCalls?.max ?? '—'}</td><td>${escapeHtml(JSON.stringify(run.visibleLandmarkFloor?.byView || {}))}</td></tr>`).join('');
  const notes = report.errors.map(error => `<li>${escapeHtml(error)}</li>`).join('');
  const captures = report.runs.flatMap(run => (run.captureFiles || []).map(file => `<figure><img loading="lazy" src="${escapeHtml(file)}" alt="${escapeHtml(run.tier)} ${escapeHtml(path.basename(file, '.png'))} capture"><figcaption>${escapeHtml(run.tier)} · ${escapeHtml(path.basename(file, '.png'))}</figcaption></figure>`)).join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Skyriver scale performance</title>
<style>:root{color-scheme:dark;--bg:#101820;--panel:#192431;--line:#35495c;--ink:#e7eff7;--muted:#b9c7d4;--good:#8fe0b2;--bad:#ff9a91}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 system-ui}main{max-width:1200px;margin:auto;padding:24px}section{margin:18px 0;padding:18px;background:var(--panel);border:1px solid var(--line);border-radius:12px}h1{font-size:clamp(26px,4vw,38px);line-height:1.15}h2{font-size:20px}p,li{color:var(--muted)}strong{color:var(--ink)}table{width:100%;border-collapse:collapse;min-width:780px}th,td{text-align:left;padding:9px;border-bottom:1px solid var(--line);vertical-align:top}.scroll{overflow:auto}.status{font-weight:700;color:${report.pass ? 'var(--good)' : 'var(--bad)'}}code{overflow-wrap:anywhere}.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:14px}figure{margin:0}img{display:block;width:100%;height:auto;border:1px solid var(--line);border-radius:8px}figcaption{color:var(--muted);padding-top:5px}@media(max-width:600px){main{padding:12px}section{padding:13px}}</style></head>
<body><main><h1>Skyriver scale performance</h1><p class="status">${report.pass ? 'PASS' : 'FAIL'} · stage ${escapeHtml(report.stage)}</p>
<section><h2>Frame results</h2><p>Each run uses 120 warmup frames and 180 measured frames. Each view has 60 measured frames. The report uses real RAF timestamps and waits for WebGL work with gl.finish.</p><div class="scroll"><table><thead><tr><th>Run</th><th>Result</th><th>Frame p50 / p95 / p99 ms</th><th>Missed frames</th><th>Max draw calls</th><th>Visible landmarks and pixels</th></tr></thead><tbody>${rows}</tbody></table></div></section>
<section><h2>Captured views</h2><div class="gallery">${captures || '<p>No captures are available.</p>'}</div></section>
<section><h2>Candidate binding</h2><p><strong>Bounds:</strong> <code>${escapeHtml(JSON.stringify(report.config.bounds))}</code></p><p><strong>Source manifest:</strong> <code>${escapeHtml(report.binding?.sourceManifestDigest || 'unavailable')}</code></p><p><strong>Full city authority:</strong> <code>${escapeHtml(report.sceneDigest?.authoritativeBoxDigest || 'unavailable')}</code> (${report.sceneDigest?.authoritativeBoxCount ?? 'unavailable'} rows)</p><p><strong>Flight bounds source:</strong> <code>${escapeHtml(report.binding?.sourceFiles?.['src/world/flightBounds.ts'] || 'unavailable')}</code></p><p><strong>Scene and uploaded matrix digest:</strong> <code>${escapeHtml(report.sceneDigest?.sha256 || 'unavailable')}</code></p></section>
<section><h2>Limits</h2><ul><li>GPU completion wait is wall time in gl.finish. It is not isolated GPU execution time.</li><li>The boundary view tests the candidate camera volume. It is not flight proof.</li><li>The 4x CPU throttle is a mobile CPU proxy. It does not model a mobile GPU or display.</li></ul>${notes ? `<ul>${notes}</ul>` : ''}</section></main></body></html>`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function persistReport(out, report) {
  writeJson(path.join(out, 'report.json'), report);
  fs.writeFileSync(path.join(out, 'report.html'), htmlReport(report));
}

async function runOne(config, tier, cpuRate, diskHashes, report) {
  const label = cpuRate === 4 ? 'low-cpu4' : tier;
  const runDir = path.join(config.out, label);
  fs.mkdirSync(runDir, { recursive: true });
  const errors = [];
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  let browserClosed = false;
  try {
    const epoch = new Date('2026-10-10T00:00:00Z');
    const prepContext = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DPR, serviceWorkers: 'block' });
    const prepPage = await prepContext.newPage();
    const prepPending = [], prepAssets = [];
    prepPage.on('pageerror', error => errors.push('trace page: ' + error.message));
    prepPage.on('console', message => { if (message.type() === 'error') errors.push('trace console: ' + message.text()); });
    attachAssetChecks(prepPage, config.url, config.dist, diskHashes, prepPending, prepAssets, errors);
    await prepPage.clock.install({ time: epoch });
    await prepPage.clock.pauseAt(epoch);
    await prepPage.goto(tierUrl(config.url, tier), { waitUntil: 'domcontentloaded', timeout: 90000 });
    await waitForApp(prepPage, true);
    await settleAssets(prepPending);
    if (errors.length) throw Error(errors.join('\n'));
    assertRequiredAssets(prepAssets, 'Trace dist');
    const prepMeta = await prepPage.evaluate(() => {
      const app = window.__skyriver, scene = app.scene;
      scene.maxPixelRatio = 1.25;
      scene.resize(1280, 720);
      return { tier: app.stats().tier, seed: app.session.seed, dpr: window.devicePixelRatio,
        diagnostics: scene.glDiagnostics(), settings: scene.renderSettings(), browser: navigator.userAgent };
    });
    if (prepMeta.tier !== tier || prepMeta.seed !== SEED || prepMeta.dpr !== DPR) throw Error('Trace browser configuration differs from the requested run.');
    if (SOFTWARE_GPU.test(JSON.stringify(prepMeta.diagnostics))) throw Error('Software GPU is not accepted.');
    const traceData = await collectTrace(prepPage, config);
    await settleAssets(prepPending);
    await prepContext.close();
    const trace = traceData.frames;
    const captureFiles = [];
    for (const image of traceData.captures) {
      const relative = `${label}/${image.view}.png`;
      const encoded = image.pngDataUrl.slice(image.pngDataUrl.indexOf(',') + 1);
      fs.writeFileSync(path.join(config.out, relative), Buffer.from(encoded, 'base64'));
      captureFiles.push(relative);
    }
    const traceFile = path.join(runDir, 'trace.json');
    writeJson(traceFile, {
      frames: trace.map(({ state, view, camera }) => ({ state, view, camera })),
      cameras: traceData.cameras,
      sourceMatrixEvidence: traceData.worldEvidence,
      captureEvidence: traceData.captures.map(({ pngDataUrl, ...row }) => row),
      sourceManifestDigest: report.binding.sourceManifestDigest,
    });

    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DPR, serviceWorkers: 'block' });
    const page = await context.newPage();
    const pending = [], assetRows = [];
    page.on('pageerror', error => errors.push('timed page: ' + error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push('timed console: ' + message.text()); });
    attachAssetChecks(page, config.url, config.dist, diskHashes, pending, assetRows, errors);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.setBypassServiceWorker', { bypass: true });

    await page.goto(tierUrl(config.url, tier), { waitUntil: 'domcontentloaded', timeout: 90000 });
    await waitForApp(page, false);
    await settleAssets(pending);
    if (errors.length) throw Error(errors.join('\n'));
    assertRequiredAssets(assetRows, 'Timed dist');
    const runtime = await page.evaluate(() => {
      const app = window.__skyriver, scene = app.scene, gl = scene.renderer.getContext();
      scene.maxPixelRatio = 1.25;
      scene.resize(1280, 720);
      return { tier: app.stats().tier, seed: app.session.seed, dpr: window.devicePixelRatio,
        diagnostics: scene.glDiagnostics(), settings: scene.renderSettings(), browser: navigator.userAgent,
        glError: gl.getError(), drawCalls: scene.renderer.info.render.calls };
    });
    if (runtime.tier !== tier || runtime.seed !== SEED || runtime.dpr !== DPR) throw Error('Timed browser configuration differs from the requested run.');
    if (SOFTWARE_GPU.test(JSON.stringify(runtime.diagnostics))) throw Error('Software GPU is not accepted.');
    if (runtime.glError !== 0) throw Error('WebGL error before timing: ' + runtime.glError);
    const expectedPixels = [Math.round(VIEWPORT.width * DPR), Math.round(VIEWPORT.height * DPR)];
    if (runtime.settings.pixelRatio !== DPR || JSON.stringify(runtime.settings.drawingBufferSize) !== JSON.stringify(expectedPixels)) throw Error('Drawing buffer size differs from 1280x720 at DPR 1.25.');
    // Freeze the CPU rate after boot. Warmup and every sample use this rate.
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
    const timed = await timedReplay(page, { trace, cameras: traceData.cameras, warmupFrames: WARMUP_FRAMES,
      totalFrames: TOTAL_FRAMES, seed: SEED, simulationDeltaMs: 1000 / 60 });
    await settleAssets(pending);
    try { assertRequiredAssets(assetRows, 'Timed dist'); } catch (error) { errors.push(error.message); }
    try { assertRequiredAssets(prepAssets, 'Trace dist'); } catch (error) { errors.push(error.message); }
    if (errors.length) timed.errors.push(...errors);
    const device = {
      browserVersion: browser.version(),
      userAgent: runtime.browser,
      platform: process.platform,
      osRelease: os.release(),
      architecture: os.arch(),
      viewport: VIEWPORT,
      devicePixelRatio: runtime.dpr,
      drawingBufferSize: runtime.settings.drawingBufferSize,
      pixelRatioOverride: { property: 'scene.maxPixelRatio', value: DPR, appliedBeforeResize: true },
      cpuThrottleRate: cpuRate,
      gpu: runtime.diagnostics,
    };
    const result = summarizeRun(tier, cpuRate, { ...timed, trace, captures: traceData.captures, captureFiles, assetRows }, runtime.diagnostics, device, traceData.worldEvidence);
    result.traceFile = path.relative(config.out, traceFile).split(path.sep).join('/');
    result.traceAssetResponses = prepAssets;
    result.timedAssetResponses = assetRows;
    result.tierSettings = runtime.settings;
    await browser.close();
    browserClosed = true;
    result.browserClosed = browserClosed;
    writeJson(path.join(runDir, 'result.json'), result);
    return result;
  } finally {
    if (!browserClosed) await browser.close();
  }
}

function sceneDigest(binding, rows) {
  const authority = rows[0]?.sourceMatrixEvidence;
  const payload = {
    sourceManifestDigest: binding.sourceManifestDigest,
    snapshotBindingSha256: binding.browserSnapshotBindingSha256,
    sourceFiles: binding.sourceFiles,
    authoritativeBoxCount: authority?.authoritativeBoxCount ?? null,
    authoritativeBoxDigest: authority?.authoritativeBoxDigest ?? null,
    uploadedMatrices: rows.map(row => ({ tier: row.tier, cpuThrottleRate: row.budget.cpuThrottleRate,
      matrix: row.sourceMatrixEvidence.uploadedMatrixSha256, tint: row.sourceMatrixEvidence.uploadedTintSha256 })),
  };
  return { ...payload, sha256: sha(JSON.stringify(payload)) };
}

async function main(argv) {
  let config;
  try { config = parseArgs(argv); }
  catch (error) { console.error(error.message); process.exitCode = 1; return; }
  fs.mkdirSync(config.out, { recursive: true });
  const report = {
    status: 'running', pass: false, stage: config.stage,
    config: { ...config, url: new URL(config.url).origin + new URL(config.url).pathname,
      seed: SEED, viewport: VIEWPORT, dpr: DPR, warmupFrames: WARMUP_FRAMES, sampleFrames: SAMPLE_FRAMES,
      totalReplayFrames: TOTAL_FRAMES, viewBlockFrames: VIEW_BLOCK_FRAMES, samplesPerView: SAMPLE_FRAMES / 3,
      missedFrameLimit: 0, softwareGpuRejected: true },
    harnessSha256: sha(fs.readFileSync(__filename)),
    binding: null, sceneDigest: null, assetInventory: [], runs: [], errors: [], startedAt: new Date().toISOString(),
  };
  persistReport(config.out, report);
  try {
    if (!fs.existsSync(config.dist) || !fs.statSync(config.dist).isDirectory()) throw Error('Dist directory does not exist: ' + config.dist);
    report.binding = sourceBinding(config.bounds);
    const files = walkHashes(config.dist);
    if (!files.some(file => file.relative === 'index.html')) throw Error('Dist index.html is missing.');
    const diskHashes = new Map(files.map(file => [file.relative, file]));
    report.assetInventory = files;
    report.servedWireAssets = await verifyWireAssets(config.url, files);
    for (const tier of TIERS) {
      for (const cpuRate of [1, ...(tier === 'low' ? [4] : [])]) {
        const result = await runOne(config, tier, cpuRate, diskHashes, report);
        report.runs.push(result);
        report.sceneDigest = sceneDigest(report.binding, report.runs);
        report.pass = report.runs.length === 4 && report.runs.every(run => run.pass);
        report.status = report.pass ? 'pass' : 'fail';
        persistReport(config.out, report);
      }
    }
    const finalFiles = walkHashes(config.dist);
    if (JSON.stringify(finalFiles) !== JSON.stringify(files)) throw Error('Dist changed during measurement.');
    if (report.harnessSha256 !== sha(fs.readFileSync(__filename))) throw Error('Harness changed during measurement.');
    report.assetInventorySha256 = sha(JSON.stringify(files));
    report.finishedAt = new Date().toISOString();
    report.status = report.pass ? 'pass' : 'fail';
    persistReport(config.out, report);
    if (!report.pass) process.exitCode = 1;
  } catch (error) {
    report.errors.push(error.stack || error.message || String(error));
    report.status = 'fail';
    report.pass = false;
    report.finishedAt = new Date().toISOString();
    persistReport(config.out, report);
    console.error(error.stack || error);
    process.exitCode = 1;
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { parseArgs, walkHashes, sourceBinding, tierBudget, percentile, statistics, assetPath, visibleFloor, summarizeRun };
