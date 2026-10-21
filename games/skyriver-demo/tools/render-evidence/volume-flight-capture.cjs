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
const renderTools = require('./scale-perf.cjs');

const PROJECT_ROOT = path.resolve(__dirname, '../..');
const DIST_ROOT = path.join(PROJECT_ROOT, 'dist');
const SEED = 424242;
const VIEWPORT = Object.freeze({ width: 1280, height: 720 });
const DPR = 1.25;
const S0_BOUNDS = Object.freeze({
  minX: -3370, maxX: 6397,
  minY: 122, maxY: 7600,
  minZ: -5780, maxZ: 3986,
});
const BOUND_KEYS = Object.freeze(['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ']);
const TARGET_X_MARGIN_M = 150;
const MIN_TRACE_TICKS = 30;
const MAX_TRACE_TICKS = 180;
const REQUIRED_CLEARANCE_M = 14;
const SOURCE_FILES = Object.freeze([
  'src/main.ts',
  'src/sim/input.ts',
  'src/sim/presentation.ts',
  'src/sim/session.ts',
  'src/sim/systems.ts',
  'src/sim/systemsCore.ts',
  'src/world/contactRadii.ts',
  'src/world/flightBounds.ts',
  'src/world/solidQuery.ts',
  'src/world/solids.ts',
  'src/render/cameraRig.ts',
  'src/render/flightPresentation.ts',
  'src/render/scene.ts',
  'src/render/shuttle.ts',
]);
const SOFTWARE_GPU = /swiftshader|llvmpipe|software raster/i;

function sha(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}

function parseBounds(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error(label + ' must be a JSON object.');
  const keys = Object.keys(value).sort();
  if (JSON.stringify(keys) !== JSON.stringify([...BOUND_KEYS].sort())) {
    throw Error(label + ' must contain only minX, maxX, minY, maxY, minZ, and maxZ.');
  }
  const bounds = Object.fromEntries(BOUND_KEYS.map(key => [key, value[key]]));
  if (!Object.values(bounds).every(Number.isFinite)) throw Error(label + ' values must be finite numbers.');
  for (const axis of ['X', 'Y', 'Z']) {
    if (bounds['min' + axis] >= bounds['max' + axis]) throw Error(label + ' min values must be lower than max values.');
  }
  return Object.freeze(bounds);
}

function assertOldBoundsSmaller(oldBounds, currentBounds) {
  for (const axis of ['X', 'Y', 'Z']) {
    if (oldBounds['min' + axis] < currentBounds['min' + axis]
      || oldBounds['max' + axis] > currentBounds['max' + axis]) {
      throw Error('Old bounds must fit inside current source bounds.');
    }
  }
  if (oldBounds.maxX >= currentBounds.maxX) throw Error('Current maxX must exceed old maxX for a boundary flight proof.');
  const strictlySmaller = ['X', 'Y', 'Z'].some(axis => oldBounds['min' + axis] > currentBounds['min' + axis]
    || oldBounds['max' + axis] < currentBounds['max' + axis]);
  if (!strictlySmaller) throw Error('Old bounds must be smaller than current source bounds.');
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
  const allowed = new Set(['url', 'out', 'stage', 'old-bounds']);
  for (const key of Object.keys(values)) if (!allowed.has(key)) throw Error('Unknown argument: --' + key);
  for (const key of ['url', 'out', 'stage']) if (!values[key]) throw Error('Missing --' + key);
  const stageMatch = /^(?:[sS])?([1-9][0-9]*)$/.exec(values.stage);
  if (!stageMatch) throw Error('--stage must be S followed by a positive integer, or a positive integer.');
  const stageNumber = Number(stageMatch[1]);
  if (!Number.isSafeInteger(stageNumber)) throw Error('--stage integer is too large.');
  let oldBounds;
  let oldBoundsAuthority;
  if (values['old-bounds'] !== undefined) {
    let parsed;
    try { parsed = JSON.parse(values['old-bounds']); }
    catch { throw Error('--old-bounds must be valid JSON.'); }
    oldBounds = parseBounds(parsed, '--old-bounds');
    oldBoundsAuthority = 'explicit --old-bounds JSON';
  } else if (stageNumber === 1) {
    oldBounds = S0_BOUNDS;
    oldBoundsAuthority = 'S0 bounds default for S1';
  } else {
    throw Error('--old-bounds is required for stages after S1.');
  }
  let url;
  try { url = new URL(values.url); } catch { throw Error('Invalid --url.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw Error('--url must use HTTP or HTTPS.');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw Error('--url must use a local preview.');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  const out = path.resolve(PROJECT_ROOT, values.out);
  const scratchRoot = path.resolve(PROJECT_ROOT, '../../scratch');
  if (out !== scratchRoot && !out.startsWith(scratchRoot + path.sep)) throw Error('--out must be inside the repository scratch directory.');
  return {
    url: url.href,
    out,
    stage: values.stage,
    stageNumber,
    stageKey: values.stage.toLowerCase(),
    oldBounds,
    oldBoundsAuthority,
  };
}

function compileSimulationApi() {
  const esbuild = require(path.join(PROJECT_ROOT, 'node_modules/esbuild'));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'skyriver-volume-flight-'));
  try {
    const importPath = file => JSON.stringify(path.join(PROJECT_ROOT, file));
    const entry = path.join(temp, 'sim-api.ts');
    const output = path.join(temp, 'sim-api.cjs');
    const source = [
      `import { advanceState, createInitialState, createSkyriverSimConfig, FLYER_COLLISION_RADIUS_M } from ${importPath('src/sim/systems.ts')};`,
      `import { interpolateSkyriverFlight, projectSkyriverState } from ${importPath('src/sim/presentation.ts')};`,
      `import { SKYRIVER_CAMERA_CONTACT_RADIUS_M } from ${importPath('src/world/contactRadii.ts')};`,
      'export { advanceState, createInitialState, createSkyriverSimConfig, FLYER_COLLISION_RADIUS_M, interpolateSkyriverFlight, projectSkyriverState, SKYRIVER_CAMERA_CONTACT_RADIUS_M };',
    ].join('\n');
    fs.writeFileSync(entry, source);
    const result = esbuild.buildSync({
      entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false,
      logLevel: 'silent', absWorkingDir: PROJECT_ROOT,
      external: ['@series-inc/rundot-syncplay', '@series-inc/rundot-syncplay/*'],
    });
    const compiled = new Module(output, module);
    compiled.filename = output;
    compiled.paths = Module._nodeModulePaths(PROJECT_ROOT);
    compiled._compile(result.outputFiles[0].text, output);
    return compiled.exports;
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function createTrace(api, bounds, oldBounds, checkpointPose) {
  const config = api.createSkyriverSimConfig(SEED, 'freefly');
  const seededStart = api.createInitialState(config);
  const checkpoint = Object.freeze({
    ...seededStart,
    flight: Object.freeze({
      ...seededStart.flight,
      ...checkpointPose,
      speed: seededStart.flight.speed,
      mode: 1,
      routeU: seededStart.flight.routeU,
      boostT: 0,
      freeWeight: 1,
    }),
  });
  const input = Object.freeze({ throttle: 0, yawRate: 0, pitchRate: 0, boost: true, modeToggle: false });
  const massTopY = config.boxes.reduce((highest, component) => Math.max(highest, component.maxY), -Infinity);
  if (config.boxes.length !== 22112) throw Error('Authoritative component count differs from the flight proof contract.');
  if (massTopY < 9359 || massTopY > 9359.01) throw Error('Authoritative physical mass top differs from the flight proof contract: ' + massTopY);
  if (api.FLYER_COLLISION_RADIUS_M !== 14 || api.SKYRIVER_CAMERA_CONTACT_RADIUS_M !== 8) {
    throw Error('Compiled collision radii differ from the flight proof contract.');
  }

  const contains = (p, box) => p.x >= box.minX && p.x <= box.maxX
    && p.y >= box.minY && p.y <= box.maxY
    && p.z >= box.minZ && p.z <= box.maxZ;
  const clearance = (position, radius) => position.y - massTopY - radius;
  const flightRow = (state, kind, appliedInput = null) => {
    const flight = state.flight;
    const position = { x: flight.x, y: flight.y, z: flight.z };
    return {
      tick: state.tick,
      kind,
      input: appliedInput,
      flight: { ...flight },
      contactPathCount: state.contactPath.length,
      contactSnap: state.contactSnap,
      insideCurrentBounds: contains(position, bounds),
      conservativeAllBoxSurfaceClearanceM: clearance(position, api.FLYER_COLLISION_RADIUS_M),
    };
  };

  const states = [];
  const rows = [flightRow(checkpoint, 'seeded-checkpoint')];
  let current = checkpoint;
  let previousProjection = api.projectSkyriverState(current, null);
  states.push({
    tick: current.tick, alpha: 0, previous: previousProjection, current: previousProjection,
    flight: { ...current.flight }, camera: { ...current.camera },
  });
  let crossedAtTick = null;

  for (let step = 1; step <= MAX_TRACE_TICKS; step += 1) {
    const next = api.advanceState(current, [input], config);
    const currentProjection = api.projectSkyriverState(next, current);
    const interpolated = api.interpolateSkyriverFlight(previousProjection, currentProjection, 1);
    const row = flightRow(next, 'advanceState', input);
    row.interpolatedFlight = { ...interpolated.flight };
    row.interpolatedConservativeAllBoxSurfaceClearanceM = clearance(interpolated.flight, api.FLYER_COLLISION_RADIUS_M);
    if (current.flight.x <= oldBounds.maxX && next.flight.x > oldBounds.maxX && crossedAtTick === null) {
      crossedAtTick = next.tick;
    }
    rows.push(row);
    states.push({
      tick: currentProjection.tick, alpha: interpolated.alpha,
      previous: previousProjection, current: currentProjection,
      flight: { ...interpolated.flight }, camera: { ...interpolated.camera },
    });
    current = next;
    previousProjection = currentProjection;
    if (step >= MIN_TRACE_TICKS && current.flight.x >= oldBounds.maxX + TARGET_X_MARGIN_M) break;
  }

  if (rows.length - 1 < MIN_TRACE_TICKS) throw Error('Flight trace did not reach 30 input ticks.');
  if (crossedAtTick === null || current.flight.x < oldBounds.maxX + TARGET_X_MARGIN_M) {
    throw Error('Real sim input did not cross the previous maxX with the required margin.');
  }
  for (const row of rows) {
    if (!row.insideCurrentBounds) throw Error('Sim state left the compiled current bounds at tick ' + row.tick);
    if (row.conservativeAllBoxSurfaceClearanceM < REQUIRED_CLEARANCE_M) {
      throw Error('Flyer clearance below 14 m at tick ' + row.tick);
    }
    if (row.interpolatedConservativeAllBoxSurfaceClearanceM !== undefined
      && row.interpolatedConservativeAllBoxSurfaceClearanceM < REQUIRED_CLEARANCE_M) {
      throw Error('Interpolated flyer clearance below 14 m at tick ' + row.tick);
    }
    if (row.contactPathCount !== 0 || row.contactSnap) {
      throw Error('Trace reached a solid or used a contact snap at tick ' + row.tick);
    }
  }

  return {
    config,
    states,
    rows,
    input,
    massTopY,
    crossedAtTick,
    finalState: current,
    flyerRadiusM: api.FLYER_COLLISION_RADIUS_M,
    cameraRadiusM: api.SKYRIVER_CAMERA_CONTACT_RADIUS_M,
  };
}

function createCaptureCamera(trace, oldBounds) {
  const candidates = trace.config.boxes
    .filter(component => component.sourceKind === 0 && component.maxX < oldBounds.maxX)
    .sort((left, right) => right.maxY - left.maxY)
    .slice(0, 128)
    .map(component => ({
      componentId: component.id,
      sourceIndex: component.sourceIndex,
      matrix: [...component.matrix],
      bounds: { minX: component.minX, maxX: component.maxX, minY: component.minY, maxY: component.maxY, minZ: component.minZ, maxZ: component.maxZ },
    }));
  if (candidates.length === 0) throw Error('No authoritative tower exists west of the previous maxX.');
  const position = {
    x: trace.finalState.flight.x + 36,
    y: trace.finalState.flight.y + 9,
    z: trace.finalState.flight.z,
  };
  return {
    position,
    previousMaxX: oldBounds.maxX,
    target: null,
    fovDeg: 72,
    nearM: 0.1,
    farM: 50000,
    hullOffsetM: { east: position.x - trace.finalState.flight.x, above: position.y - trace.finalState.flight.y },
    matrixMatch: 'candidate authority matrices matched against the live uploaded skyriver.city.towers instanceMatrix buffer',
    landmarkCandidates: candidates,
  };
}

function verifyWireAssets(baseUrl, inventory) {
  return Promise.all(inventory.map(expected => new Promise((resolve, reject) => {
    const url = new URL(expected.relative, baseUrl);
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.get(url, { headers: { 'Accept-Encoding': 'identity' } }, response => {
      if (response.statusCode !== 200) { response.resume(); reject(Error('Wire asset status: ' + expected.relative)); return; }
      const chunks = [];
      let bytes = 0;
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes > expected.bytes) response.destroy(Error('Wire asset size mismatch: ' + expected.relative));
        else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('end', () => {
        const body = Buffer.concat(chunks);
        const actual = sha(body);
        if (actual !== expected.sha256 || bytes !== expected.bytes) reject(Error('Wire dist hash mismatch: ' + expected.relative));
        else resolve({ relative: expected.relative, sha256: actual, bytes, encoding: response.headers['content-encoding'] || 'identity' });
      });
    });
    request.setTimeout(30000, () => request.destroy(Error('Wire asset timeout: ' + expected.relative)));
    request.on('error', reject);
  })));
}

function mapResponseToDist(responseUrl, baseUrl) {
  const base = new URL(baseUrl), current = new URL(responseUrl);
  if (current.origin !== base.origin) return null;
  const prefix = base.pathname.endsWith('/') ? base.pathname : base.pathname.slice(0, base.pathname.lastIndexOf('/') + 1);
  if (!current.pathname.startsWith(prefix)) return null;
  const relative = decodeURIComponent(current.pathname.slice(prefix.length)) || 'index.html';
  return relative || 'index.html';
}

async function captureBrowser(config, states, inventory, cameraSpec) {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: DPR, serviceWorkers: 'block' });
    const page = await context.newPage();
    const errors = [];
    const responseChecks = [];
    const loadedAssets = [];
    const diskByPath = new Map(inventory.map(row => [row.relative, row]));
    page.on('pageerror', error => errors.push('page: ' + error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push('console: ' + message.text()); });
    page.on('requestfailed', request => {
      if (mapResponseToDist(request.url(), config.url)) errors.push('dist request failed: ' + request.url());
    });
    page.on('response', response => {
      const relative = mapResponseToDist(response.url(), config.url);
      if (relative === null) return;
      responseChecks.push((async () => {
        if (response.status() < 200 || response.status() >= 300) throw Error('Browser dist status: ' + relative);
        const expected = diskByPath.get(relative);
        if (!expected) throw Error('Browser loaded a file outside dist inventory: ' + relative);
        const body = await response.body();
        const encoding = response.headers()['content-encoding'] || 'identity';
        const diskBytes = fs.readFileSync(path.join(DIST_ROOT, relative));
        const decodedDisk = encoding === 'gzip' && diskBytes[0] === 0x1f && diskBytes[1] === 0x8b ? gunzipSync(diskBytes) : diskBytes;
        if (encoding !== 'identity' && encoding !== 'gzip') throw Error('Unsupported browser asset encoding: ' + encoding);
        const actual = sha(body);
        if (actual !== sha(decodedDisk)) throw Error('Browser asset differs from disk: ' + relative);
        loadedAssets.push({ relative, diskSha256: expected.sha256, bodySha256: actual, encoding, bodyBytes: body.length });
      })().catch(error => errors.push(error.message)));
    });

    const pageUrl = new URL(config.url);
    pageUrl.searchParams.set('mode', 'freefly');
    await page.goto(pageUrl.href, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => !!window.__skyriver?.session?.runner?.ready
      && window.__skyriver.stats().firstFrameMs !== null
      && window.__skyriver.renderState() !== null, null, { timeout: 90000 });
    await Promise.all([...responseChecks]);
    if (errors.length) throw Error(errors.join('\n'));
    const snapshot = inventory.find(row => /^assets\/city-snapshot-424242\.json-.*\.gz$/.test(row.relative));
    if (!snapshot) throw Error('Dist inventory has no seeded city snapshot.');
    const required = ['index.html', snapshot.relative];
    for (const name of required) if (!loadedAssets.some(row => row.relative === name)) {
      throw Error('Browser did not load required dist file: ' + name);
    }

    const capture = await page.evaluate(async ({ frames, cameraSpec }) => {
      const app = window.__skyriver;
      const scene = app.scene;
      const runner = app.session.runner;
      const originalGetter = runner.getRenderState.bind(runner);
      const originalUpdate = scene.update.bind(scene);
      const base = originalGetter();
      if (!base) throw Error('Base runner render state is empty.');
      app.suspend();

      const packedStates = frames.map(frame => ({
        tick: frame.tick,
        alpha: frame.alpha,
        previous: frame.previous,
        current: frame.current,
        flight: frame.flight,
        camera: frame.camera,
        localSlot: base.localSlot,
        status: base.status,
      }));
      const flightIndex = [];
      const runtimeCameraSamples = [];
      const renderSamples = [];
      const hull = scene.scene.getObjectByName('skyriver.shuttle.hull');
      if (!hull) throw Error('Rendered shuttle hull object is missing.');
      const towers = scene.scene.getObjectByName('skyriver.city.towers');
      if (!towers) throw Error('Uploaded city tower mesh is missing.');
      let selectedLandmark = null;
      const renderer = scene.renderer;
      const nativeRenderBufferDirect = renderer.renderBufferDirect;
      if (typeof nativeRenderBufferDirect !== 'function') throw Error('Three draw hook is missing.');
      let directHullDraws = 0;
      let directTowerDraws = 0;
      renderer.renderBufferDirect = function(camera, sceneArg, geometry, material, object, group) {
        if (object?.name === 'skyriver.shuttle.hull') directHullDraws += 1;
        if (object?.name === 'skyriver.city.towers') directTowerDraws += 1;
        return nativeRenderBufferDirect.call(this, camera, sceneArg, geometry, material, object, group);
      };

      let cursor = 0;
      let finalCameraBeforeRender = null;
      let finalTargetNdcBeforeRender = null;
      let finishResolve, finishReject;
      const finished = new Promise((resolve, reject) => { finishResolve = resolve; finishReject = reject; });
      scene.update = function(tick, current, alpha) {
        try {
          const expected = packedStates[cursor];
          if (!expected) return originalUpdate(tick, current, alpha);
          if (tick !== expected.tick || current?.tick !== expected.current.tick) {
            throw Error('Main loop did not receive the expected real sim tick at frame ' + cursor);
          }
          let beforeDraws = directHullDraws;
          let beforeTowerDraws = directTowerDraws;
          const camera = scene.camera;
          runtimeCameraSamples.push({ frame: cursor, tick, x: camera.position.x, y: camera.position.y, z: camera.position.z });
          const isFinalFrame = cursor === packedStates.length - 1;
          if (isFinalFrame) {
            // Update the live city and render once before selecting a landmark. This lets the
            // renderer apply the current group matrices and far-mode tower buffer first.
            originalUpdate(tick, current, alpha);
            scene.scene.updateMatrixWorld(true);
            const liveTowerBuffer = towers.instanceMatrix.array;
            const matrixCtor = camera.matrixWorld.constructor;
            for (const candidate of cameraSpec.landmarkCandidates) {
              for (let instanceIndex = 0; instanceIndex < towers.count; instanceIndex += 1) {
                const offset = instanceIndex * 16;
                let maxDelta = 0;
                for (let slot = 0; slot < 16; slot += 1) {
                  maxDelta = Math.max(maxDelta, Math.abs(liveTowerBuffer[offset + slot] - candidate.matrix[slot]));
                }
                if (maxDelta > 1e-6) continue;
                const transform = new matrixCtor().fromArray(liveTowerBuffer, offset).premultiply(towers.matrixWorld);
                const world = camera.position.clone().setFromMatrixPosition(transform);
                if (world.x >= cameraSpec.previousMaxX) continue;
                selectedLandmark = {
                  componentId: candidate.componentId,
                  sourceIndex: candidate.sourceIndex,
                  instanceIndex,
                  matrixMaxDelta: maxDelta,
                  bounds: candidate.bounds,
                  instanceWorld: { x: world.x, y: world.y, z: world.z },
                  authorityMatrix: candidate.matrix,
                  meshMatrixWorld: [...towers.matrixWorld.elements],
                };
                break;
              }
              if (selectedLandmark) break;
            }
            if (!selectedLandmark) throw Error('No west-city authority matrix matched a live uploaded tower instance.');
            const cameraPosition = cameraSpec.position;
            camera.position.set(cameraPosition.x, cameraPosition.y, cameraPosition.z);
            const hullWorld = hull.getWorldPosition(new hull.position.constructor());
            const landmarkWorld = new camera.position.constructor(
              selectedLandmark.instanceWorld.x,
              selectedLandmark.instanceWorld.y,
              selectedLandmark.instanceWorld.z,
            );
            const towardHull = hullWorld.clone().sub(camera.position).normalize();
            const towardLandmark = landmarkWorld.clone().sub(camera.position).normalize();
            const aim = towardHull.add(towardLandmark).normalize();
            if (!Number.isFinite(aim.x + aim.y + aim.z) || aim.lengthSq() < 0.99) {
              throw Error('Could not aim at the real shuttle and old-city landmark.');
            }
            cameraSpec.target = camera.position.clone().addScaledVector(aim, 1000).toArray();
            cameraSpec.target = { x: cameraSpec.target[0], y: cameraSpec.target[1], z: cameraSpec.target[2] };
            cameraSpec.landmark = selectedLandmark;
            camera.up.set(0, 1, 0);
            camera.fov = cameraSpec.fovDeg;
            camera.near = cameraSpec.nearM;
            camera.far = cameraSpec.farM;
            camera.lookAt(cameraSpec.target.x, cameraSpec.target.y, cameraSpec.target.z);
            camera.updateProjectionMatrix();
            camera.updateMatrixWorld(true);
            finalCameraBeforeRender = {
              position: camera.position.toArray(),
              matrixWorld: [...camera.matrixWorld.elements],
              parentName: camera.parent?.name ?? null,
            };
            finalTargetNdcBeforeRender = camera.position.clone()
              .set(cameraSpec.target.x, cameraSpec.target.y, cameraSpec.target.z)
              .project(camera).toArray();
            beforeDraws = directHullDraws;
            beforeTowerDraws = directTowerDraws;
          } else {
            const result = originalUpdate(tick, current, alpha);
            scene.scene.updateMatrixWorld(true);
            camera.updateMatrixWorld(true);
            const world = hull.getWorldPosition(new hull.position.constructor());
            const ndc = world.clone().project(camera);
            const draws = directHullDraws - beforeDraws;
            const towerDraws = directTowerDraws - beforeTowerDraws;
            flightIndex.push({
              frame: cursor, tick, world: { x: world.x, y: world.y, z: world.z },
              expected: { x: expected.flight.x, y: expected.flight.y, z: expected.flight.z },
              worldErrorM: Math.hypot(world.x - expected.flight.x, world.y - expected.flight.y, world.z - expected.flight.z),
              ndc: { x: ndc.x, y: ndc.y, z: ndc.z },
              viewportPx: { x: (ndc.x + 1) * 0.5 * 1280, y: (1 - ndc.y) * 0.5 * 720 },
              directHullDraws: draws,
              renderCalls: renderer.info.render.calls,
            });
            renderSamples.push({ frame: cursor, tick, directHullDraws: draws, directTowerDraws: towerDraws, renderCalls: renderer.info.render.calls });
            cursor += 1;
            return result;
          }
          const result = originalUpdate(tick, current, alpha);
          scene.scene.updateMatrixWorld(true);
          camera.updateMatrixWorld(true);
          const finalTowerBuffer = towers.instanceMatrix.array;
          let finalLandmarkMatch = null;
          for (let instanceIndex = 0; instanceIndex < towers.count; instanceIndex += 1) {
            const offset = instanceIndex * 16;
            let maxDelta = 0;
            for (let slot = 0; slot < 16; slot += 1) {
              maxDelta = Math.max(maxDelta, Math.abs(finalTowerBuffer[offset + slot] - cameraSpec.landmark.authorityMatrix[slot]));
            }
            if (maxDelta <= 1e-6) {
              finalLandmarkMatch = { instanceIndex, matrixMaxDelta: maxDelta };
              break;
            }
          }
          if (!finalLandmarkMatch) throw Error('Selected old-city authority matrix is absent from the final live tower buffer.');
          cameraSpec.landmark.instanceIndex = finalLandmarkMatch.instanceIndex;
          cameraSpec.landmark.matrixMaxDelta = finalLandmarkMatch.matrixMaxDelta;
          cameraSpec.landmark.finalMeshMatrixWorld = [...towers.matrixWorld.elements];
          const world = hull.getWorldPosition(new hull.position.constructor());
          const ndc = world.clone().project(camera);
          const calls = renderer.info.render.calls;
          const draws = directHullDraws - beforeDraws;
          const towerDraws = directTowerDraws - beforeTowerDraws;
          flightIndex.push({
            frame: cursor, tick, world: { x: world.x, y: world.y, z: world.z },
            expected: { x: expected.flight.x, y: expected.flight.y, z: expected.flight.z },
            worldErrorM: Math.hypot(world.x - expected.flight.x, world.y - expected.flight.y, world.z - expected.flight.z),
            ndc: { x: ndc.x, y: ndc.y, z: ndc.z },
            viewportPx: { x: (ndc.x + 1) * 0.5 * 1280, y: (1 - ndc.y) * 0.5 * 720 },
            directHullDraws: draws,
            renderCalls: calls,
          });
          renderSamples.push({ frame: cursor, tick, directHullDraws: draws, directTowerDraws: towerDraws, renderCalls: calls });
          cursor += 1;
          if (cursor === packedStates.length) {
            app.suspend();
            finishResolve({
              runtimeCameraSamples,
              flightIndex,
              renderSamples,
              finalDirectHullDraws: draws,
              finalDirectTowerDraws: towerDraws,
              finalCameraBeforeRender,
              finalTargetNdcBeforeRender,
              diagnostics: scene.glDiagnostics(),
              stats: app.stats(),
              browser: { userAgent: navigator.userAgent, dpr: window.devicePixelRatio },
            });
          }
          return result;
        } catch (error) {
          app.suspend();
          finishReject(error);
          throw error;
        }
      };
      runner.getRenderState = () => packedStates[Math.min(cursor, packedStates.length - 1)];
      app.resume();
      const result = await Promise.race([
        finished,
        new Promise((_, reject) => setTimeout(() => reject(Error('Main loop did not render the full sim trace.')), 90000)),
      ]);
      const camera = scene.camera;
      const hullPosition = hull.getWorldPosition(new hull.position.constructor());
      const projected = hullPosition.clone().project(camera);
      const landmarkPosition = camera.position.clone().set(0, 0, 0);
      const towerTransform = new camera.matrixWorld.constructor();
      towerTransform.fromArray(towers.instanceMatrix.array, cameraSpec.landmark.instanceIndex * 16).premultiply(towers.matrixWorld);
      landmarkPosition.setFromMatrixPosition(towerTransform);
      const landmarkProjection = landmarkPosition.clone().project(camera);
      result.captureCamera = {
        position: (() => { const p = camera.getWorldPosition(camera.position.clone()); return { x: p.x, y: p.y, z: p.z }; })(),
        target: { ...cameraSpec.target },
        direction: {
          ...(() => { const d = camera.getWorldDirection(camera.position.clone()); return { x: d.x, y: d.y, z: d.z }; })(),
        },
      };
      result.finalHullProjection = {
        world: { x: hullPosition.x, y: hullPosition.y, z: hullPosition.z },
        ndc: { x: projected.x, y: projected.y, z: projected.z },
        viewportPx: { x: (projected.x + 1) * 0.5 * 1280, y: (1 - projected.y) * 0.5 * 720 },
      };
      result.landmarkProjection = {
        componentId: cameraSpec.landmark.componentId,
        sourceIndex: cameraSpec.landmark.sourceIndex,
        instanceIndex: cameraSpec.landmark.instanceIndex,
        matrixMaxDelta: cameraSpec.landmark.matrixMaxDelta,
        bounds: cameraSpec.landmark.bounds,
        aimWorld: cameraSpec.landmark.instanceWorld,
        instanceWorld: { x: landmarkPosition.x, y: landmarkPosition.y, z: landmarkPosition.z },
        ndc: { x: landmarkProjection.x, y: landmarkProjection.y, z: landmarkProjection.z },
        viewportPx: { x: (landmarkProjection.x + 1) * 0.5 * 1280, y: (1 - landmarkProjection.y) * 0.5 * 720 },
      };
      result.captureCamera.matrixWorld = [...camera.matrixWorld.elements];
      result.finalTargetNdcAfterRender = landmarkProjection.toArray?.() ?? [landmarkProjection.x, landmarkProjection.y, landmarkProjection.z];
      app.suspend();
      runner.getRenderState = originalGetter;
      scene.update = originalUpdate;
      renderer.renderBufferDirect = nativeRenderBufferDirect;
      return result;
    }, { frames: states, cameraSpec });

    const pngPath = path.join(config.out, `volume-flight-${config.stageKey}-seeded-checkpoint.png`);
    await page.screenshot({ path: pngPath, fullPage: false, animations: 'disabled' });

    if (errors.length) throw Error(errors.join('\n'));
    if (capture.flightIndex.length !== states.length) throw Error('Browser did not draw every sim trace state.');
    if (capture.finalDirectHullDraws < 1 || !capture.renderSamples.some(row => row.directHullDraws > 0)) {
      throw Error('Three did not submit the shuttle hull to the main scene renderer.');
    }
    if (capture.finalDirectTowerDraws < 1) throw Error('Three did not submit the old-city tower mesh to the main scene renderer.');
    if (SOFTWARE_GPU.test(JSON.stringify(capture.diagnostics))) throw Error('Software WebGL is not accepted for the flight capture.');
    for (const row of capture.flightIndex) if (row.worldErrorM > 0.01) {
      throw Error('Rendered hull pose differs from the actual sim state at frame ' + row.frame);
    }
    const finalProjection = capture.finalHullProjection.ndc;
    if (![finalProjection.x, finalProjection.y, finalProjection.z].every(Number.isFinite)
      || Math.abs(finalProjection.x) > 1 || Math.abs(finalProjection.y) > 1 || finalProjection.z < -1 || finalProjection.z > 1) {
      throw Error('Final shuttle hull is outside the capture camera view.');
    }
    const landmarkProjection = capture.landmarkProjection.ndc;
    if (![landmarkProjection.x, landmarkProjection.y, landmarkProjection.z].every(Number.isFinite)
      || Math.abs(landmarkProjection.x) > 1.15 || Math.abs(landmarkProjection.y) > 1.15
      || landmarkProjection.z < -1 || landmarkProjection.z > 1) {
      throw Error('Selected old-city tower is outside the capture camera view: ' + JSON.stringify({
        landmark: capture.landmarkProjection,
        hull: capture.finalHullProjection,
        camera: capture.captureCamera,
        cameraBeforeRender: capture.finalCameraBeforeRender,
        targetNdcBeforeRender: capture.finalTargetNdcBeforeRender,
      }));
    }
    await Promise.all([...responseChecks]);
    if (errors.length) throw Error(errors.join('\n'));

    await context.close();
    return { ...capture, loadedAssets, errors, pngPath };
  } finally {
    await browser.close();
  }
}

function sourceFileHashes() {
  return Object.fromEntries(SOURCE_FILES.map(relative => [relative, sha(fs.readFileSync(path.join(PROJECT_ROOT, relative)))]));
}

async function main(argv) {
  let config;
  try { config = parseArgs(argv); }
  catch (error) { console.error(error.message); process.exitCode = 1; return; }

  fs.mkdirSync(config.out, { recursive: true });
  const proofPath = path.join(config.out, `volume-flight-${config.stageKey}-seeded-checkpoint.json`);
  const proof = {
    proofName: config.stage + ' seeded checkpoint flight proof',
    evidenceType: 'deterministic seeded checkpoint replay; not human navigation',
    status: 'running',
    pass: false,
    stage: config.stage,
    url: new URL(config.url).origin + new URL(config.url).pathname,
    startedAt: new Date().toISOString(),
    priorBounds: { authority: config.oldBoundsAuthority, bounds: config.oldBounds },
    checkpoint: null,
    captureCameraSpec: null,
    viewport: VIEWPORT,
    dpr: DPR,
    requiredClearanceM: REQUIRED_CLEARANCE_M,
    errors: [],
  };
  writeJson(proofPath, proof);

  try {
    if (!fs.existsSync(DIST_ROOT) || !fs.statSync(DIST_ROOT).isDirectory()) throw Error('Dist directory is missing.');
    const binding = renderTools.sourceBinding();
    const bounds = parseBounds(binding.authoritativeFlightBounds, 'Current source bounds');
    assertOldBoundsSmaller(config.oldBounds, bounds);
    const checkpointPose = Object.freeze({
      x: config.oldBounds.maxX - 200,
      y: bounds.maxY - 100,
      z: 0,
      yaw: 0.25,
      pitch: 0,
    });
    if (checkpointPose.x < bounds.minX || checkpointPose.x > bounds.maxX
      || checkpointPose.y < bounds.minY || checkpointPose.y > bounds.maxY
      || checkpointPose.z < bounds.minZ || checkpointPose.z > bounds.maxZ) {
      throw Error('Generated checkpoint pose is outside current source bounds.');
    }
    proof.checkpoint = {
      seed: SEED,
      source: 'createInitialState(seed, freefly) with only the start flight pose set',
      pose: checkpointPose,
    };

    const sourceBefore = sourceFileHashes();
    const inventory = renderTools.walkHashes(DIST_ROOT);
    if (!inventory.some(row => row.relative === 'index.html')) throw Error('Dist index.html is missing.');
    const wireAssets = await verifyWireAssets(config.url, inventory);
    const api = compileSimulationApi();
    const trace = createTrace(api, bounds, config.oldBounds, checkpointPose);
    const cameraSpec = createCaptureCamera(trace, config.oldBounds);
    proof.captureCameraSpec = {
      position: cameraSpec.position,
      hullOffsetM: cameraSpec.hullOffsetM,
      fovDeg: cameraSpec.fovDeg,
      matrixMatch: cameraSpec.matrixMatch,
      westTowerCandidateCount: cameraSpec.landmarkCandidates.length,
    };
    writeJson(proofPath, proof);
    const capture = await captureBrowser(config, trace.states, inventory, cameraSpec);

    const captureCamera = capture.captureCamera.position;
    const finalFlight = trace.finalState.flight;
    const target = capture.captureCamera.target;
    const boundaryFraction = (captureCamera.x - config.oldBounds.maxX) / (captureCamera.x - target.x);
    const boundaryPoint = {
      x: config.oldBounds.maxX,
      y: captureCamera.y + (target.y - captureCamera.y) * boundaryFraction,
      z: captureCamera.z + (target.z - captureCamera.z) * boundaryFraction,
    };
    const cameraPositionInside = captureCamera.x >= bounds.minX && captureCamera.x <= bounds.maxX
      && captureCamera.y >= bounds.minY && captureCamera.y <= bounds.maxY
      && captureCamera.z >= bounds.minZ && captureCamera.z <= bounds.maxZ;
    const cameraDirectionX = capture.captureCamera.direction.x;
    const crossesBoundary = captureCamera.x > config.oldBounds.maxX
      && target.x < config.oldBounds.maxX
      && cameraDirectionX < 0;
    const captureCameraClearance = captureCamera.y - trace.massTopY - trace.cameraRadiusM;
    const boundaryPointClearance = boundaryPoint.y - trace.massTopY - trace.cameraRadiusM;
    const runtimeCameraClearances = capture.runtimeCameraSamples.map(row => ({
      ...row,
      conservativeAllBoxSurfaceClearanceM: row.y - trace.massTopY - trace.cameraRadiusM,
    }));
    const minimumRuntimeCameraClearance = Math.min(...runtimeCameraClearances.map(row => row.conservativeAllBoxSurfaceClearanceM));
    if (!cameraPositionInside) throw Error('Capture camera is outside the compiled current bounds.');
    if (!crossesBoundary) throw Error('Capture camera does not look west across the prior maxX plane.');
    if (captureCameraClearance < REQUIRED_CLEARANCE_M) throw Error('Capture camera clearance is below 14 m.');
    if (boundaryPointClearance < REQUIRED_CLEARANCE_M) throw Error('Camera ray at the prior maxX plane is below 14 m clearance.');
    if (minimumRuntimeCameraClearance < REQUIRED_CLEARANCE_M) throw Error('A real main-loop chase camera pose is below 14 m clearance.');
    if (finalFlight.x <= config.oldBounds.maxX) throw Error('Final sim flight state did not cross prior maxX.');

    proof.captureCameraSpec = {
      position: captureCamera,
      target,
      hullOffsetM: cameraSpec.hullOffsetM,
      fovDeg: cameraSpec.fovDeg,
      boundaryPoint,
      matrixMatch: cameraSpec.matrixMatch,
      landmark: capture.landmarkProjection,
    };

    const sourceAfter = sourceFileHashes();
    if (JSON.stringify(sourceBefore) !== JSON.stringify(sourceAfter)) throw Error('Source files changed during capture.');
    const bindingAfter = renderTools.sourceBinding(bounds);
    if (binding.sourceManifestDigest !== bindingAfter.sourceManifestDigest) throw Error('Source manifest changed during capture.');
    const finalInventory = renderTools.walkHashes(DIST_ROOT);
    if (JSON.stringify(inventory) !== JSON.stringify(finalInventory)) throw Error('Dist changed during capture.');

    proof.sourceBinding = binding;
    proof.sourceFiles = sourceBefore;
    proof.distFiles = inventory;
    proof.distInventorySha256 = sha(JSON.stringify(inventory));
    proof.wireAssets = wireAssets;
    proof.browserAssets = capture.loadedAssets;
    proof.simulation = {
      seed: SEED,
      api: ['createSkyriverSimConfig', 'createInitialState', 'advanceState', 'projectSkyriverState', 'interpolateSkyriverFlight'],
      input: trace.input,
      tickCount: trace.rows.length - 1,
      firstCrossingTick: trace.crossedAtTick,
      startX: trace.rows[0].flight.x,
      endX: finalFlight.x,
      oldMaxX: config.oldBounds.maxX,
      newMaxX: bounds.maxX,
      previousBounds: config.oldBounds,
      currentBounds: bounds,
      rows: trace.rows,
      collisionAuthority: {
        componentCount: trace.config.boxes.length,
        queryDigest: trace.config.solids.digest,
        massTopYFromAllAuthoritativeComponentAabbs: trace.massTopY,
        flyerRadiusM: trace.flyerRadiusM,
        cameraRadiusM: trace.cameraRadiusM,
        clearanceMethod: 'Conservative vertical distance from each actual component AABB top; all 21,150 bounds are included by the global maximum top. Then subtract the compiled sphere radius.',
        requiredSurfaceClearanceM: REQUIRED_CLEARANCE_M,
        minimumFlightSurfaceClearanceM: Math.min(...trace.rows.map(row => row.conservativeAllBoxSurfaceClearanceM)),
        minimumInterpolatedFlightSurfaceClearanceM: Math.min(...trace.rows.map(row => row.interpolatedConservativeAllBoxSurfaceClearanceM ?? row.conservativeAllBoxSurfaceClearanceM)),
      },
    };
    proof.render = {
      browser: capture.browser,
      gpu: capture.diagnostics,
      stats: capture.stats,
      mainLoopStateCount: capture.flightIndex.length,
      hullDirectDrawCount: capture.finalDirectHullDraws,
      hullPoseChecks: capture.flightIndex,
      projection: capture.finalHullProjection,
      runtimeChaseCameraClearanceSamples: runtimeCameraClearances,
      captureCamera: {
        ...capture.captureCamera,
        insideCurrentBounds: cameraPositionInside,
        westAcrossOldBoundary: crossesBoundary,
        boundaryCrossingPoint: boundaryPoint,
        boundaryPointConservativeAllBoxSurfaceClearanceM: boundaryPointClearance,
        conservativeAllBoxSurfaceClearanceM: captureCameraClearance,
      },
      oldCityLandmark: { ...capture.landmarkProjection, directTowerDraws: capture.finalDirectTowerDraws },
      screenshot: path.relative(config.out, capture.pngPath).split(path.sep).join('/'),
      screenshotSha256: sha(fs.readFileSync(capture.pngPath)),
      screenshotBytes: fs.statSync(capture.pngPath).size,
    };
    proof.pass = true;
    proof.status = 'pass';
    proof.finishedAt = new Date().toISOString();
    writeJson(proofPath, proof);
    console.log(JSON.stringify({ status: proof.status, proof: proofPath, screenshot: capture.pngPath,
      ticks: proof.simulation.tickCount, crossingTick: proof.simulation.firstCrossingTick,
      finalX: proof.simulation.endX, minHullClearanceM: proof.simulation.collisionAuthority.minimumFlightSurfaceClearanceM,
      minCameraClearanceM: Math.min(captureCameraClearance, minimumRuntimeCameraClearance),
      hullDraws: capture.finalDirectHullDraws, gpu: capture.diagnostics.renderer }, null, 2));
  } catch (error) {
    proof.status = 'fail';
    proof.pass = false;
    proof.errors.push(error.stack || error.message || String(error));
    proof.finishedAt = new Date().toISOString();
    writeJson(proofPath, proof);
    console.error(error.stack || error);
    process.exitCode = 1;
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { parseArgs, compileSimulationApi, createTrace, createCaptureCamera, verifyWireAssets };
