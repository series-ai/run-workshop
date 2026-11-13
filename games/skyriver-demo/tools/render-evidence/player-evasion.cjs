'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const game = path.resolve(__dirname, '../..');
const repository = path.resolve(game, '../..');
const { Vector3, Matrix4, Triangle } = require(path.join(game, 'node_modules/three'));

const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const delta = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const at = (a, velocity, t) => ({ x: a.x + velocity.x * t, y: a.y + velocity.y * t, z: a.z + velocity.z * t });
const length = value => Math.hypot(value.x, value.y, value.z);
const clamp = value => Math.max(0, Math.min(1, value));

/** Exact minimum centre distance for two linearly moving points over one time interval. */
function relativeSweptGap(a0, a1, b0, b1, reachM) {
  const p = delta(a0, b0), v = delta(delta(a1, a0), delta(b1, b0));
  const t = dot(v, v) > 1e-20 ? clamp(-dot(p, v) / dot(v, v)) : 0;
  return { gapM: length(at(p, v, t)) - reachM, fraction: t };
}

function segmentSegmentDistance(a, b, c, d) {
  const u = delta(b, a), v = delta(d, c), w = delta(a, c);
  const aa = dot(u, u), bb = dot(u, v), cc = dot(v, v), dd = dot(u, w), ee = dot(v, w);
  const candidates = [[0, cc > 0 ? clamp(ee / cc) : 0], [1, cc > 0 ? clamp((ee + bb) / cc) : 0],
    [aa > 0 ? clamp(-dd / aa) : 0, 0], [aa > 0 ? clamp((bb - dd) / aa) : 0, 1]];
  const determinant = aa * cc - bb * bb;
  if (determinant > 1e-20) {
    const s = (bb * ee - cc * dd) / determinant, t = (aa * ee - bb * dd) / determinant;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1) candidates.push([s, t]);
  }
  return Math.min(...candidates.map(([s, t]) => length(delta(at(a, u, s), at(c, v, t)))));
}

/** Independent capsule oracle over the actual affine box triangles. No contact-solver calls. */
function createCityOracle(components) {
  const triangles = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1],
    [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]];
  const rows = components.map(row => {
    const matrix = new Matrix4().fromArray(row.matrix);
    const corners = [-0.5, 0.5].flatMap(x => [-0.5, 0.5].flatMap(y => [-0.5, 0.5].map(z => new Vector3(x, y, z).applyMatrix4(matrix))));
    return { id: row.id, inverse: matrix.clone().invert(), corners, triangles: triangles.map(indices => new Triangle(...indices.map(index => corners[index]))),
      min: { x: Math.min(...corners.map(v => v.x)), y: Math.min(...corners.map(v => v.y)), z: Math.min(...corners.map(v => v.z)) },
      max: { x: Math.max(...corners.map(v => v.x)), y: Math.max(...corners.map(v => v.y)), z: Math.max(...corners.map(v => v.z)) } };
  });
  const p = new Vector3(), q = new Vector3(), normal = new Vector3();
  return {
    componentCount: rows.length,
    sweep(a, b, radiusM) {
      let gapM = Infinity, sourceId = null;
      for (const row of rows) {
        if (['x', 'y', 'z'].some(axis => Math.max(a[axis], b[axis]) + radiusM < row.min[axis]
          || Math.min(a[axis], b[axis]) - radiusM > row.max[axis])) continue;
        for (const point of [a, b]) {
          p.set(point.x, point.y, point.z).applyMatrix4(row.inverse);
          if (Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 0.5) return { gapM: -radiusM, sourceId: row.id };
        }
        let distance = Infinity;
        for (const triangle of row.triangles) {
          for (const point of [a, b]) {
            p.set(point.x, point.y, point.z);
            triangle.closestPointToPoint(p, q);
            distance = Math.min(distance, p.distanceTo(q));
          }
          triangle.getNormal(normal);
          const direction = delta(b, a), divisor = dot(normal, direction);
          if (Math.abs(divisor) > 1e-15) {
            const t = dot(normal, delta(triangle.a, a)) / divisor;
            if (t >= 0 && t <= 1) {
              const intersection = at(a, direction, t);
              p.set(intersection.x, intersection.y, intersection.z);
              if (triangle.containsPoint(p)) distance = 0;
            }
          }
          for (const [left, right] of [[triangle.a, triangle.b], [triangle.b, triangle.c], [triangle.c, triangle.a]])
            distance = Math.min(distance, segmentSegmentDistance(a, b, left, right));
        }
        if (distance - radiusM < gapM) { gapM = distance - radiusM; sourceId = row.id; }
      }
      return { gapM, sourceId };
    },
  };
}

let finiteNeighborhoodFactory;
function currentFiniteNeighborhoodFactory() {
  if (!finiteNeighborhoodFactory) finiteNeighborhoodFactory = compileRuntime().createFiniteTrafficNeighborhood;
  return finiteNeighborhoodFactory;
}

/** Immutable linear source rows. Only the traffic forecast changes; real city physics stays active. */
function createFixedTrafficForecast(inputRows) {
  const rows = Object.freeze(inputRows.map(row => Object.freeze({ ...row })).sort((a, b) => a.id - b.id));
  const byId = new Map(rows.map(row => [row.id, row]));
  if (byId.size !== rows.length) throw Error('EVASION_FIXTURE_DUPLICATE_ID');
  for (const row of rows) for (const field of ['id', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'radiusM', 'errorM'])
    if (!Number.isFinite(row[field])) throw Error('EVASION_FIXTURE_NONFINITE:' + field);
  for (const row of rows) if (!Number.isInteger(row.id) || row.id < 0 || row.radiusM <= 0 || row.errorM < 0)
    throw Error('EVASION_FIXTURE_RANGE');
  const result = { count: 0, complete: true, examined: 0 };
  function visible(row, timeS) { return timeS >= (row.fromTimeS ?? -Infinity) && timeS <= (row.toTimeS ?? Infinity); }
  function sample(id, timeS, out) {
    const row = byId.get(id);
    if (!row) throw Error('EVASION_FIXTURE_UNKNOWN_SOURCE:' + id);
    out.id = row.id; out.x = row.x + row.vx * timeS; out.y = row.y + row.vy * timeS; out.z = row.z + row.vz * timeS;
    out.vx = row.vx; out.vy = row.vy; out.vz = row.vz; out.radiusM = row.radiusM; out.errorM = row.errorM;
    out.accelerationBoundMps2 = 0; out.sourceStream = -1; out.sourceOrigin = 0;
  }
  function intersectsMotion(row, center, timeS, motion) {
    const stepS = motion.pathStepS ?? motion.horizonS, segments = Math.ceil(motion.horizonS / stepS);
    let previousTime = 0;
    const playerAt = t => {
      if (!motion.path) return { x: center.x + motion.vx * t, y: center.y + motion.vy * t, z: center.z + motion.vz * t };
      const last = motion.path.length / 3 - 1, f = Math.min(last, t / stepS), index = Math.min(last - 1, Math.floor(f)), share = f - index;
      const a = index * 3, b = a + 3;
      return { x: motion.path[a] + (motion.path[b] - motion.path[a]) * share,
        y: motion.path[a + 1] + (motion.path[b + 1] - motion.path[a + 1]) * share,
        z: motion.path[a + 2] + (motion.path[b + 2] - motion.path[a + 2]) * share };
    };
    const npcAt = t => ({ x: row.x + row.vx * (timeS + t), y: row.y + row.vy * (timeS + t), z: row.z + row.vz * (timeS + t) });
    for (let segment = 1; segment <= segments; segment++) {
      const t = Math.min(motion.horizonS, segment * stepS);
      if (relativeSweptGap(playerAt(previousTime), playerAt(t), npcAt(previousTime), npcAt(t),
        motion.radiusM + row.radiusM + row.errorM).gapM <= 0) return true;
      previousTime = t;
    }
    return false;
  }
  function query(center, radiusM, timeS, out, motion) {
    result.count = 0; result.complete = true; result.examined = rows.length;
    for (const row of rows) {
      if (!visible(row, timeS)) continue;
      const dx = row.x + row.vx * timeS - center.x, dy = row.y + row.vy * timeS - center.y, dz = row.z + row.vz * timeS - center.z;
      if (motion ? !intersectsMotion(row, center, timeS, motion)
        : dx * dx + dy * dy + dz * dz > (radiusM + row.radiusM + row.errorM) ** 2) continue;
      if (result.count >= Math.min(128, out.length)) { result.complete = false; continue; }
      if (!out[result.count]) throw Error('EVASION_FIXTURE_SAMPLE_STORAGE');
      sample(row.id, timeS, out[result.count++]);
    }
    return result;
  }
  const count = rows.length ? rows[rows.length - 1].id + 1 : 0;
  const source = {
    sample,
    position(id, timeS, out) {
      const row = byId.get(id); if (!row) throw Error('EVASION_FIXTURE_UNKNOWN_SOURCE:' + id);
      out.x = row.x + row.vx * timeS; out.y = row.y + row.vy * timeS; out.z = row.z + row.vz * timeS;
    },
    radiusM(id) { const row = byId.get(id); if (!row) throw Error('EVASION_FIXTURE_UNKNOWN_SOURCE:' + id); return row.radiusM; },
    segmentErrorM(id) { const row = byId.get(id); if (!row) throw Error('EVASION_FIXTURE_UNKNOWN_SOURCE:' + id); return row.errorM; },
  };
  return Object.freeze({ ...source, query, rows, count, cpuCount: count,
    neighborhood(request, workspace) {
      const timeS = (request.tick - 1) / 30;
      const knownIds = rows.filter(row => visible(row, timeS)).map(row => row.id);
      return currentFiniteNeighborhoodFactory()(knownIds, source)(request, workspace);
    },
  });
}

/** Places a known threat on a real baseline path. The caller must verify city clearance. */
function buildThreatRecipe(scenario, baseline, radiusM, errorM = 0.25) {
  const collisionTick = 63, rate = 30;
  if (baseline.length <= collisionTick + 1) throw Error('EVASION_BASELINE_TOO_SHORT');
  const target = baseline[collisionTick].flight, previous = baseline[collisionTick - 1].flight, next = baseline[collisionTick + 1].flight;
  const velocity = { x: (next.x - previous.x) * rate * 0.5, y: (next.y - previous.y) * rate * 0.5, z: (next.z - previous.z) * rate * 0.5 };
  const magnitude = length(velocity);
  if (magnitude < 1) throw Error('EVASION_BASELINE_NOT_MOVING');
  const direction = { x: velocity.x / magnitude, y: velocity.y / magnitude, z: velocity.z / magnitude };
  const side = { x: direction.z, y: 0, z: -direction.x };
  const timeS = baseline[collisionTick].tick / rate;
  let npcVelocity;
  if (scenario === 'head-on') npcVelocity = { x: -direction.x * 100, y: -direction.y * 100, z: -direction.z * 100 };
  else if (scenario === 'crossing') npcVelocity = { x: side.x * 100, y: 0, z: side.z * 100 };
  else if (scenario === 'overtake') npcVelocity = { x: direction.x * 70, y: direction.y * 70, z: direction.z * 70 };
  else throw Error('EVASION_UNKNOWN_SCENARIO:' + scenario);
  return Object.freeze([Object.freeze({ id: 0, x: target.x - npcVelocity.x * timeS, y: target.y - npcVelocity.y * timeS,
    z: target.z - npcVelocity.z * timeS, vx: npcVelocity.x, vy: npcVelocity.y, vz: npcVelocity.z, radiusM, errorM })]);
}

function gpuLock(owner) {
  const file = '/tmp/skyriver-proof-gpu.lock', fd = fs.openSync(file, 'wx');
  const record = JSON.stringify({ pid: process.pid, owner, token: crypto.randomBytes(16).toString('hex') });
  fs.writeFileSync(fd, record); fs.closeSync(fd);
  return () => { if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === record) fs.unlinkSync(file); };
}

function compileRuntime() {
  const esbuild = require(path.join(game, 'node_modules/esbuild'));
  const entry = `export { createSkyriverIdentity } from './src/sim/identity';
    export { createSkyriverRuntime, encodeSkyriverState, decodeSkyriverState, projectSkyriverState } from './src/sim/runtime';
    export { createInitialState, createSkyriverSimConfig, advanceState, FLYER_COLLISION_RADIUS_M } from './src/sim/systems';
    export { SKYRIVER_NEUTRAL_INPUT } from './src/sim/input';
    export { createTrafficForecast } from './src/world/trafficForecast';
    export { createFiniteTrafficNeighborhood, createTrafficNeighborhoodWorkspace } from './src/world/trafficNeighborhood';
    export { createEvasionEvidenceForecast } from './src/sim/evasionEvidence';
    export { idlePlayerEvasion } from './src/sim/playerEvasion';
    export { createSkyriverRunnerSession } from './src/sim/session';`;
  const bundle = esbuild.buildSync({ stdin: { contents: entry, resolveDir: game, loader: 'ts' }, bundle: true,
    platform: 'node', format: 'cjs', write: false, logLevel: 'silent' }).outputFiles[0].text;
  const result = { exports: {} };
  new Function('require', 'module', 'exports', bundle)(require, result, result.exports);
  return result.exports;
}

function traceStates(api, config, frames, inputAt = () => api.SKYRIVER_NEUTRAL_INPUT) {
  const states = [api.createInitialState(config)];
  for (let tick = 1; tick <= frames; tick++) states.push(api.advanceState(states[states.length - 1], [inputAt(tick)], config));
  return states;
}

function traceGap(states, forecast, radiusM, accepted) {
  let gapM = Infinity, witness = null;
  const first = {}, second = {};
  for (let tick = 1; tick < states.length; tick++) {
    const before = states[tick - 1], after = states[tick];
    forecast.sample(0, before.tick / 30, first); forecast.sample(0, after.tick / 30, second);
    const a = accepted ? before.evasion.participants.find(row => row.id === 0) ?? first : first;
    const b = accepted ? after.evasion.participants.find(row => row.id === 0) ?? second : second;
    const gap = relativeSweptGap(before.flight, after.flight, a, b, radiusM + first.radiusM + 2 + first.errorM);
    if (gap.gapM < gapM) { gapM = gap.gapM; witness = { tick, fraction: gap.fraction, player: after.flight, npc: { ...b } }; }
  }
  return { gapM, witness };
}

async function cpuProof(output) {
  const api = compileRuntime(), config = api.createSkyriverSimConfig(424242, 'autopilot');
  const empty = createFixedTrafficForecast([]);
  const baseline = traceStates(api, { ...config, trafficForecast: empty }, 240);
  const report = { seed: 424242, cityDigest: config.solids.digest, cityComponentCount: config.boxes.length,
    playerRadiusM: api.FLYER_COLLISION_RADIUS_M, npcRadiusM: config.trafficForecast.radiusM(0),
    method: 'Real advanceState and real city solver. Only the immutable traffic forecast is replaced. Negative arm keeps the baseline centre path.',
    scenarios: [] };
  for (const scenario of ['head-on', 'crossing', 'overtake']) {
    const rows = buildThreatRecipe(scenario, baseline, report.npcRadiusM), forecast = createFixedTrafficForecast(rows);
    const states = traceStates(api, { ...config, trafficForecast: forecast }, 240);
    const phases = [...new Set(states.map(state => state.evasion.phase))];
    const peakOffsetM = Math.max(...states.map(state => length(state.evasion)));
    const row = { scenario, rows, phases, peakOffsetM, baseline: traceGap(baseline, forecast, report.playerRadiusM, false),
      accepted: traceGap(states, forecast, report.playerRadiusM, true),
      finalEvasion: states[states.length - 1].evasion,
      states: states.map(state => ({ tick: state.tick, flight: state.flight, evasion: state.evasion, contactPath: state.contactPath })) };
    report.scenarios.push(row);
    process.stdout.write(JSON.stringify({ scenario, phases, peakOffsetM, baselineGapM: row.baseline.gapM, acceptedGapM: row.accepted.gapM }) + '\n');
  }
  if (output) { fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n'); }
  return report;
}

function browserSnapshot(includeGeometry = false) {
  const app = window.__skyriver, state = app.renderState();
  if (!state) throw Error('EVASION_BROWSER_STATE_MISSING');
  const hull = app.scene.scene.getObjectByName('skyriver.shuttle.hull');
  if (!hull) throw Error('EVASION_BROWSER_HULL_MISSING');
  const plume = hull.getObjectByName('skyriver.shuttle.plume');
  hull.updateWorldMatrix(true, true); app.scene.camera.updateMatrixWorld(true);
  const camera = app.scene.camera, shown = state.evasion ?? state.current.evasion;
  const actors = shown.participants.map(actor => {
    const car = app.traffic.carEvidence(actor.id);
    return { accepted: actor, drawn: car && { position: car.position, drawn: car.drawn, cpu: car.cpu,
      admitted: car.admitted, hullMatrix: car.prospectiveHullMatrix, visibility: car.visibility } };
  });
  return { tick: state.tick, alpha: state.alpha, flight: state.flight, current: state.current, evasion: shown,
    hullMatrix: hull.matrixWorld.toArray(), hullPosition: includeGeometry ? Array.from(hull.geometry.getAttribute('position').array) : undefined,
    camera: { position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), matrix: camera.matrixWorld.toArray(),
      projection: camera.projectionMatrix.toArray(), near: camera.near, far: camera.far, fov: camera.fov },
    framing: app.cameraFraming(), wake: plume ? Array.from(plume.geometry.getAttribute('aWakeCenter').array) : [],
    wakeTangents: plume ? Array.from(plume.geometry.getAttribute('aWakeTangent').array) : [],
    actors, tier: app.stats().tier, draws: app.stats().drawCalls };
}

function sameShownPose(a, b) {
  const selected = row => ({ tick: row.tick, flight: row.flight, evasion: row.evasion,
    hullMatrix: row.hullMatrix, camera: row.camera, wake: row.wake, wakeTangents: row.wakeTangents });
  return JSON.stringify(selected(a)) === JSON.stringify(selected(b));
}

async function openProofPage(browser, url, settings, output, errors) {
  const context = await browser.newContext({ viewport: { width: settings.width, height: settings.height }, deviceScaleFactor: 1.25,
    recordVideo: { dir: path.join(output, 'video'), size: { width: settings.width, height: settings.height } } });
  try {
    const page = await context.newPage();
    page.on('pageerror', error => { errors.push({ case: settings.id, message: error.message });
      process.stderr.write(settings.id + ': ' + error.message + '\n'); });
    page.on('console', message => { if (message.type() === 'error') process.stderr.write(settings.id + ': ' + message.text() + '\n'); });
    const { localThree } = require('./frametime.cjs'), shim = localThree();
    await page.addInitScript(() => { window.__rundotGameLibrariesConfig = { enabled: true, required: ['three@0.170.0'],
      manifest: { 'three@0.170.0': { assetKey: 'library:three@0.170.0', cdnPath: 'three/r170/three.min.js', globalVar: 'THREE', loadStage: 0 } },
      cdnBase: 'https://venus-static-01293ak.web.app/libs', useHost: false, debug: false }; });
    await page.route('**/three/r170/three.min.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: shim }));
    const epoch = new Date('2026-11-03T00:00:00Z');
    await page.clock.install({ time: epoch }); await page.clock.pauseAt(epoch);
    const target = new URL(url); target.searchParams.set('tier', settings.tier);
    target.searchParams.set('evasionEvidence', settings.startup || settings.ambient ? 'ambient' : 'head-on');
    if (settings.seed !== undefined) target.searchParams.set('seed', String(settings.seed)); target.searchParams.set('controls', 'mouse');
    await page.goto(target.href, { waitUntil: 'load', timeout: 120000 });
    let ready = false;
    for (let attempt = 0; attempt < 160; attempt++) {
      ready = await page.evaluate(() => !!window.__skyriver && window.__skyriver.stats().firstFrameMs !== null);
      if (ready) break;
      await page.clock.runFor(50);
    }
    if (!ready) {
      await page.screenshot({ path: path.join(output, settings.id + '-startup.png') });
      fs.writeFileSync(path.join(output, settings.id + '-startup.txt'), await page.locator('body').innerText());
      throw Error('EVASION_BROWSER_STARTUP_TIMEOUT');
    }
    await page.evaluate(() => {
      const app = window.__skyriver;
      if (!app.stats().paused) app.togglePause();
      const state = app.renderState(); if (state.tick > 0) app.stepTick(-state.tick);
    });
    return { context, page };
  } catch (error) { await context.close(); throw error; }
}

function fullSpeedProgressProof(states, reference) {
  const forward = state => {
    const yaw = state.flight.yaw * Math.PI * 2, pitch = state.flight.pitch * Math.PI * 2;
    return { x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: Math.cos(yaw) * Math.cos(pitch) };
  };
  const rows = [];
  for (let index = 1; index < states.length; index++) {
    const previous = states[index - 1], current = states[index], expected = reference[current.tick];
    const carrier = delta(delta(current.flight, previous.flight), delta(current.evasion, previous.evasion));
    const required = dot(delta(expected.flight, reference[current.tick - 1].flight), forward(expected));
    const actual = dot(carrier, forward(current));
    rows.push({ tick: current.tick, actualForwardM: actual, referenceForwardM: required, lossM: required - actual });
  }
  return { pass: rows.length > 0 && rows.every(row => row.lossM <= 0.001), rows,
    maximumForwardLossM: Math.max(...rows.map(row => row.lossM)),
    totalForwardM: rows.reduce((sum, row) => sum + row.actualForwardM, 0),
    referenceForwardM: rows.reduce((sum, row) => sum + row.referenceForwardM, 0) };
}

async function captureBrowserCase(browser, url, settings, output, errors) {
  const { context, page } = await openProofPage(browser, url, settings, output, errors);
  const row = { ...settings, frames: [], captures: [], checks: [] };
  let reference, proofApi, proofConfig;
  if (settings.fullSpeed) {
    proofApi = compileRuntime(); proofConfig = proofApi.createSkyriverSimConfig(424242, 'autopilot');
    reference = traceStates(proofApi, { ...proofConfig, trafficForecast: createFixedTrafficForecast([]) }, settings.ticks ?? 150);
  }
  try {
    row.initial = await page.evaluate(browserSnapshot, true);
    if (settings.startup) {
      const esbuild = require(path.join(game, 'node_modules/esbuild'));
      const entry = `export { createSkyriverSimConfig, createInitialState, advanceState } from './src/sim/systems';
        export { SKYRIVER_NEUTRAL_INPUT } from './src/sim/input';`;
      const bundle = esbuild.buildSync({ stdin: { contents: entry, resolveDir: game, loader: 'ts' }, bundle: true,
        platform: 'browser', format: 'iife', globalName: '__evasionConstructor', write: false, logLevel: 'silent' }).outputFiles[0].text;
      await page.addScriptTag({ content: bundle });
      row.constructor = await page.evaluate(() => {
        const api = window.__evasionConstructor, config = api.createSkyriverSimConfig(1337, 'autopilot');
        const initial = api.createInitialState(config), next = api.advanceState(initial, [api.SKYRIVER_NEUTRAL_INPUT], config);
        const native = {}; config.trafficForecast.sample(0, 0, native);
        return { seed: config.seed, tick: next.tick, flight: next.flight, native, sources: config.trafficForecast.count, cpuSources: config.trafficForecast.cpuCount };
      });
      row.checks.push({ name: 'separate real browser config constructor for seed 1337 advances one tick', pass: row.constructor.seed === 1337 && row.constructor.tick === 1 && Object.values(row.constructor.flight).filter(value => typeof value === 'number').every(Number.isFinite) });
      row.note = 'The ordinary application remains seed 424242. This case loads a separate bundle of the real config and simulation modules. It proves browser construction for seed 1337.';
      return row;
    }
    row.fixture = await page.evaluate(ambient => {
      const app = window.__skyriver;
      const mesh = app.traffic.objects.find(object => object.geometry?.userData.cpuTwinCount !== undefined);
      if (!mesh) throw Error('EVASION_FIXTURE_GEOMETRY_MISSING');
      const count = mesh.geometry.userData.cpuTwinCount, others = [];
      for (let id = 1; !ambient && id < count; id++) {
        const car = app.traffic.carEvidence(id);
        if (car.drawn || car.requested || car.visibility !== 0 || car.cpu.totalShare !== 0) others.push(id);
      }
      return { cpuCount: count, submittedImpostors: mesh.geometry.instanceCount, others, traffic: app.traffic.stats() };
    }, !!settings.ambient);
    row.checks.push(settings.ambient
      ? { name: 'actual ambient population remains at 106000 submitted rows', pass: row.fixture.submittedImpostors === 106000 && row.fixture.cpuCount === 2400 }
      : { name: 'fixture hides all other CPU actors and all independent impostors', pass: row.fixture.others.length === 0 && row.fixture.submittedImpostors === row.fixture.cpuCount });
    for (let tick = row.initial.tick + 1; tick <= (settings.manual ? 20 : settings.ticks ?? 150); tick++) {
      await page.evaluate(() => window.__skyriver.stepTick(1));
      const frame = await page.evaluate(browserSnapshot);
      if (frame.tick !== tick) { row.failedStep = { expected: tick, actual: frame }; throw Error('EVASION_BROWSER_STEP:' + frame.tick + ':' + tick); }
      row.frames.push(frame);
      if ([20, 45, 75, 105, 145, 150, 300].includes(tick)) {
        const file = settings.id + '-tick-' + tick + '.png';
        await page.screenshot({ path: path.join(output, file) }); row.captures.push(file);
      }
      if (tick === 105) {
        await page.evaluate(() => window.__skyriver.stepTick(-1)); row.back = await page.evaluate(browserSnapshot);
        await page.evaluate(() => window.__skyriver.stepTick(1)); row.forward = await page.evaluate(browserSnapshot);
        row.checks.push({ name: 'Back/Step restores shown hull, wake, camera and evasion', pass: row.back.tick === 104 && sameShownPose(frame, row.forward) });
      }
    }
    if (settings.manual) {
      await page.evaluate(() => window.__skyriver.togglePause());
      await page.keyboard.press('KeyM'); await page.clock.runFor(100); row.manualStart = await page.evaluate(browserSnapshot);
      await page.keyboard.down('KeyD'); await page.clock.runFor(400); await page.keyboard.up('KeyD'); row.manualSteer = await page.evaluate(browserSnapshot);
      await page.keyboard.down('ControlLeft'); await page.clock.runFor(400); await page.keyboard.up('ControlLeft'); row.manualBrake = await page.evaluate(browserSnapshot);
      await page.keyboard.down('ShiftLeft'); await page.clock.runFor(400); await page.keyboard.up('ShiftLeft'); row.manualBoost = await page.evaluate(browserSnapshot);
      await page.evaluate(() => window.__skyriver.togglePause());
      row.checks.push({ name: 'actual keyboard enters free flight', pass: row.manualStart.flight.mode === 1 });
      row.checks.push({ name: 'actual brake reduces speed', pass: row.manualBrake.flight.speed < row.manualSteer.flight.speed });
      row.checks.push({ name: 'actual boost remains valid', pass: row.manualBoost.flight.boostT > 0 });
      const file = settings.id + '-manual.png'; await page.screenshot({ path: path.join(output, file) }); row.captures.push(file);
    }
    const hasResponse = row.frames.some(frame => frame.evasion.participants.length > 0);
    if (!settings.ambient) row.checks.push({ name: 'canonical traffic response was reached', pass: hasResponse });
    if (settings.ambient) {
      const native = {}, yields = [];
      for (const frame of row.frames) for (const actor of frame.current.evasion.participants) {
        proofConfig.trafficForecast.sample(actor.id, frame.tick / 30, native);
        yields.push({ tick: frame.tick, id: actor.id, offsetM: length(delta(actor, native)),
          drawn: frame.actors.find(value => value.accepted.id === actor.id)?.drawn?.drawn ?? false });
      }
      row.naturalYield = { selected: hasResponse, samples: yields, uniqueSources: [...new Set(yields.map(value => value.id))],
        maximumOffsetM: yields.length ? Math.max(...yields.map(value => value.offsetM)) : 0 };
      row.checks.push({ name: 'naturally selected traffic makes a physical yield', pass: !hasResponse || row.naturalYield.maximumOffsetM > 0.1 });
      const queryRows = [], base = proofConfig.trafficForecast;
      const observed = { ...base, query(...args) {
        const result = base.query(...args);
        queryRows.push({ timeS: args[2], radiusM: args[1], motionRadiusM: args[4]?.radiusM ?? null,
          count: result.count, complete: result.complete, examined: result.examined });
        return result;
      } };
      const replay = traceStates(proofApi, { ...proofConfig, trafficForecast: observed }, settings.ticks);
      const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
      const canonical = value => JSON.stringify(stable({ flight: value.flight, evasion: value.evasion }));
      const mismatch = row.frames.find(frame => canonical(frame.current) !== canonical(replay[frame.tick]));
      row.queryObservation = { method: 'Real native forecast queries in a matched Node replay of the actual browser canonical ticks.',
        canonicalMatch: !mismatch, firstMismatchTick: mismatch?.tick ?? null, rows: queryRows,
        incomplete: queryRows.filter(value => !value.complete).length,
        noCommittedResponseTicks: row.frames.filter(frame => frame.evasion.participants.length === 0).length,
        candidateRejectionReasons: 'The coordinator does not expose candidate rejection reasons. An idle tick does not prove that no gap exists.' };
      row.checks.push({ name: 'query observation replay matches actual ambient canonical movement', pass: !mismatch });
    }
    if (settings.fullSpeed) {
      row.forwardProgress = fullSpeedProgressProof([row.initial.current, ...row.frames.map(frame => frame.current)], reference);
      row.checks.push({ name: 'actual main flier keeps same-input no-threat forward progress', pass: row.forwardProgress.pass });
      row.note = 'Each actual fixed-tick displacement is compared with the real simulation under the same pilot input and an empty traffic query. The assist offset change is removed before the forward-axis measurement.';
    }
    row.checks.push({ name: 'rolled hull stays framed', pass: row.frames.every(frame => frame.framing?.witness.fits === true) });
    row.actorErrors = row.frames.flatMap(frame => frame.actors.map(actor => ({ tick: frame.tick, id: actor.accepted.id,
      drawn: actor.drawn?.drawn, visibility: actor.drawn?.visibility ?? 0, totalShare: actor.drawn?.cpu?.totalShare ?? 0, errorM: actor.drawn ? Math.hypot(actor.drawn.position[0] - actor.accepted.x,
        actor.drawn.position[1] - actor.accepted.y, actor.drawn.position[2] - actor.accepted.z) : Infinity })));
    row.checks.push({ name: 'drawn committed actors match accepted positions', pass: (settings.ambient && !hasResponse) || row.actorErrors.length > 0 && row.actorErrors.filter(actor => !settings.ambient || actor.drawn || actor.visibility > 0 || actor.totalShare > 0).every(actor => actor.errorM < 0.01) });
  } finally {
    try { await page.evaluate(() => window.__skyriver?.dispose()); } catch {}
    row.video = await page.video()?.path(); await context.close();
    fs.writeFileSync(path.join(output, settings.id + '-case.json'), JSON.stringify(row, null, 2) + '\n');
  }
  return row;
}

function writeBrowserProof(output, report) {
  const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  fs.writeFileSync(path.join(output, 'browser.json'), JSON.stringify(report, null, 2) + '\n');
  const sections = report.cases.map(row => '<section><h2>' + esc(row.id) + '</h2><p>' + esc(JSON.stringify(row.checks)) + '</p>'
    + (row.note ? '<p>' + esc(row.note) + '</p>' : '') + row.captures.map(file => '<figure><a href="' + file + '"><img src="' + file + '" alt="' + esc(file) + '"></a><figcaption>' + esc(file) + '</figcaption></figure>').join('')
    + (row.video ? '<video controls preload="metadata" src="' + esc(path.relative(output, row.video)) + '"></video>' : '') + '</section>').join('');
  fs.writeFileSync(path.join(output, 'index.html'), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Player evasion browser proof</title><style>body{max-width:1240px;margin:auto;padding:24px;background:#0b1118;color:#e5e9e8;font:15px/1.6 system-ui}a{color:#88cec6}img,video{display:block;max-width:100%;height:auto}figure{margin:20px 0}section{border-top:1px solid #345;margin-top:24px}p{overflow-wrap:anywhere}</style><h1>Player evasion browser proof</h1><p>Result: ' + report.pass + '. Controlled fixed ticks. No frame-rate claim.</p><p><a href="browser.json">Actual states, hull matrices, wakes, camera, tier and actor evidence</a></p>' + sections + '<p>' + esc(report.failure || '') + '</p></html>');
}

async function browserProof({ url, build, output, onlyCase }) {
  if (!output) throw Error('Use --out with the browser proof.');
  const unlock = gpuLock('player-evasion-browser'); let server = null, browser = null;
  const report = { method: 'Controlled-clock browser replay. This is not a frame-rate benchmark.',
    startedAt: new Date().toISOString(), build: build ?? null, cases: [], errors: [], pass: false };
  fs.mkdirSync(output, { recursive: true });
  try {
    if (build) {
      const directory = path.resolve(build), files = fs.readdirSync(directory, { recursive: true });
      report.buildFiles = files.filter(file => fs.statSync(path.join(directory, file)).isFile())
        .map(file => ({ file, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(directory, file))).digest('hex') }));
    }
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
    if (!url || url === 'local') {
      if (!build) throw Error('Use --build for a local browser proof.');
      server = await require('./frametime.cjs').serveDist(path.resolve(build)); url = server.url;
    }
    browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    const settings = [
      { id: 'desktop-high', tier: 'high', width: 1440, height: 900 },
      { id: 'phone-high', tier: 'high', width: 390, height: 844 },
      { id: 'desktop-medium', tier: 'medium', width: 1440, height: 900 },
      { id: 'desktop-low', tier: 'low', width: 1440, height: 900 },
      { id: 'manual-high', tier: 'high', width: 1440, height: 900, manual: true },
      { id: 'startup-1337', tier: 'high', width: 1440, height: 900, seed: 1337, startup: true },
      { id: 'full-speed', tier: 'high', width: 1440, height: 900, fullSpeed: true },
      { id: 'ambient-full-speed', tier: 'high', width: 1440, height: 900, fullSpeed: true, ambient: true, ticks: 300 }];
    const requestedCases = onlyCase?.split(',');
    const selected = settings.filter(row => requestedCases === undefined || requestedCases.includes(row.id));
    if (selected.length === 0) throw Error('EVASION_UNKNOWN_BROWSER_CASE:' + onlyCase);
    for (const row of selected) report.cases.push(await captureBrowserCase(browser, url, row, output, report.errors));
    const canonical = row => row.frames.map(frame => frame.current), reference = canonical(report.cases[0]);
    for (const row of report.cases.filter(row => !row.manual && !row.startup && !row.ambient && report.cases.filter(value => !value.manual && !value.startup && !value.ambient).length > 1)) row.checks.push({ name: 'canonical trajectory is independent of tier and viewport',
      pass: JSON.stringify(canonical(row)) === JSON.stringify(reference) });
    report.pass = report.errors.length === 0 && report.cases.every(row => row.checks.every(check => check.pass));
  } catch (error) { report.failure = error.stack; throw error; }
  finally { if (browser) await browser.close(); if (server) await server.close(); unlock(); writeBrowserProof(output, report); }
  return report;
}

function auditBrowserOutput(output) {
  const report = JSON.parse(fs.readFileSync(path.join(output, 'browser.json'))), point = new Vector3();
  for (const row of report.cases) {
    if (row.startup) continue;
    row.checks = row.checks.filter(check => !['captured body vertices fit the actual frustum',
      'camera bank stays below0.25rad during strong hull bank', 'camera bank stays below 0.25 rad during strong hull bank'].includes(check.name));
    row.vertexProof = [];
    const positions = row.initial.hullPosition;
    for (const frame of row.frames.filter(frame => [20, 45, 75, 105, 145, 150, 300].includes(frame.tick))) {
      const world = new Matrix4().fromArray(frame.hullMatrix), view = new Matrix4().fromArray(frame.camera.matrix).invert();
      const projection = new Matrix4().fromArray(frame.camera.projection);
      let outside = 0;
      const bounds = [Infinity, Infinity, -Infinity, -Infinity];
      for (let index = 0; index < positions.length; index += 3) {
        point.fromArray(positions, index).applyMatrix4(world).applyMatrix4(view);
        if (point.z >= -frame.camera.near || point.z < -frame.camera.far) outside++;
        point.applyMatrix4(projection);
        bounds[0] = Math.min(bounds[0], point.x); bounds[1] = Math.min(bounds[1], point.y);
        bounds[2] = Math.max(bounds[2], point.x); bounds[3] = Math.max(bounds[3], point.y);
        if (Math.abs(point.x) > 1.00001 || Math.abs(point.y) > 1.00001) outside++;
      }
      row.vertexProof.push({ tick: frame.tick, vertices: positions.length / 3, outside, bounds });
    }
    const banked = row.frames.filter(frame => Math.abs(frame.evasion.roll) > 0.25);
    row.cameraBank = { peakEvasionRad: Math.max(...row.frames.map(frame => Math.abs(frame.evasion.roll))),
      peakCameraRad: banked.length ? Math.max(...banked.map(frame => Math.abs(Math.atan2(frame.camera.matrix[1], frame.camera.matrix[5])))) : 0 };
    row.checks.push({ name: 'captured body vertices fit the actual frustum', pass: row.vertexProof.length > 0 && row.vertexProof.every(frame => frame.outside === 0) });
    row.checks.push({ name: 'camera bank stays below 0.25 rad during strong hull bank', pass: row.cameraBank.peakCameraRad < 0.25 });
  }
  report.pass = report.errors.length === 0 && report.cases.every(row => row.checks.every(check => check.pass));
  writeBrowserProof(output, report);
  return report;
}

function nativeBootstrap(installGpuTimer, settings) {
  let app;
  Object.defineProperty(window, '__skyriver', { configurable: true, get: () => app, set(value) {
    app = value; installGpuTimer();
    const originalRaf = window.requestAnimationFrame, originalStart = app.start;
    const nativeState = app.session.runner.getRenderState.bind(app.session.runner);
    const draws = new Float64Array(4096), ticks = new Float64Array(4096), phases = new Uint8Array(4096);
    let count = 0, lastFrame = 0, startTick = 0, completed = false;
    const phaseNames = ['idle', 'depart', 'hold', 'recover'];
    const clear = () => { count = 0; lastFrame = app.stats().frames; startTick = app.renderState()?.current.tick ?? 0; completed = false; };
    window.__nativePerf = { clear, read: () => ({ count, startTick, completed,
      draws: Array.from(draws.subarray(0, count)), ticks: Array.from(ticks.subarray(0, count)), phases: Array.from(phases.subarray(0, count)) }) };
    window.requestAnimationFrame = callback => originalRaf.call(window, timestamp => {
      callback(timestamp);
      const stats = app.stats();
      if (stats.frames === lastFrame || !app.renderState() || completed) return;
      const state = nativeState();
      lastFrame = stats.frames;
      if (count >= draws.length) throw Error('EVASION_NATIVE_CAPTURE_CAPACITY');
      draws[count] = stats.drawCalls; ticks[count] = state.current.tick;
      phases[count] = phaseNames.indexOf(state.current.evasion?.phase ?? 'idle'); count++;
      const stop = settings.mode === 'head-on' ? state.current.tick >= 150 : settings.mode === 'ambient' && count >= 900;
      if (stop) { completed = true; app.suspend(); }
    });
    app.start = async function (...args) {
      for (let attempt = 0; attempt < 200 && window.__frameGpu.read().pending; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
      if (window.__frameGpu.read().pending) throw Error('EVASION_NATIVE_WARMUP_QUERY_TIMEOUT');
      app.tiers.pin('high'); app.scene.maxPixelRatio = 1.25; app.scene.resize(settings.width, settings.height);
      app.timeline.clear(); window.__frameEvidence.clear(); window.__frameGpu.clear(); clear();
      return originalStart.apply(app, args);
    };
  } });
}

function prepareNativeTraces(sourceFile, output) {
  const bytes = fs.readFileSync(sourceFile), original = JSON.parse(bytes);
  if (original.length < 900) throw Error('EVASION_NATIVE_TRACE_TOO_SHORT');
  const before = original.slice(0, 900), after = structuredClone(before), idle = compileRuntime().idlePlayerEvasion();
  for (const row of after) {
    row.state.evasion = structuredClone(idle);
    row.state.previous.evasion = structuredClone(idle); row.state.current.evasion = structuredClone(idle);
  }
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'trace-before.json'), JSON.stringify(before));
  fs.writeFileSync(path.join(output, 'trace-after.json'), JSON.stringify(after));
  return { before, after, sourceFile, sourceSha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    change: 'Only idle evasion fields are added to the presentation copy. Flight, camera and motion rows are unchanged.' };
}

async function openNativePage(browser, url, settings, errors) {
  const context = await browser.newContext({ viewport: { width: settings.width, height: settings.height }, deviceScaleFactor: 1.25 });
  try {
    const page = await context.newPage(), helpers = require('./frametime.cjs');
    page.on('pageerror', error => { errors.push(error.message); process.stderr.write(settings.id + ': ' + error.message + '\n'); });
    const script = '(' + helpers.browserObservers.toString() + ')();(' + nativeBootstrap.toString() + ')('
      + helpers.installGpuTimer.toString() + ',' + JSON.stringify(settings) + ');';
    await page.addInitScript({ content: script });
    await page.addInitScript(() => { window.__rundotGameLibrariesConfig = { enabled: true, required: ['three@0.170.0'],
      manifest: { 'three@0.170.0': { assetKey: 'library:three@0.170.0', cdnPath: 'three/r170/three.min.js', globalVar: 'THREE', loadStage: 0 } },
      cdnBase: 'https://venus-static-01293ak.web.app/libs', useHost: false, debug: false }; });
    const shim = helpers.localThree();
    await page.route('**/three/r170/three.min.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: shim }));
    const target = new URL(url); target.searchParams.set('tier', 'high'); target.searchParams.set('frametime', '1');
    target.searchParams.set('evasionEvidence', settings.mode === 'head-on' ? 'head-on' : 'ambient');
    await page.goto(target.href, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => window.__skyriver?.stats().firstFrameMs !== null && !!window.__nativePerf, null, { timeout: 120000 });
    if (settings.mode === 'matched') { await page.evaluate(() => window.__skyriver.suspend()); await drainNativeGpu(page); }
    return { context, page };
  } catch (error) { await context.close(); throw error; }
}

async function drainNativeGpu(page) {
  return page.evaluate(async () => {
    for (let attempt = 0; attempt < 200; attempt++) {
      const result = window.__frameGpu.read();
      if (!result.pending) return result;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw Error('EVASION_NATIVE_GPU_DRAIN_TIMEOUT');
  });
}

function nativeStatistics(values) {
  const list = values.filter(Number.isFinite).sort((a, b) => a - b);
  const at = q => list.length ? list[Math.min(list.length - 1, Math.ceil(list.length * q) - 1)] : null;
  return { count: list.length, mean: list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : null,
    p95: at(0.95), p99: at(0.99), max: list.length ? list[list.length - 1] : null };
}

async function measureNativeCase(browser, url, settings, trace, output, errors) {
  process.stdout.write('Starting ' + settings.id + '\n');
  const { context, page } = await openNativePage(browser, url, settings, errors);
  try {
    if (settings.mode === 'matched') {
      await page.evaluate(require('./movement.cjs').installMotionPhases);
      await page.evaluate(() => window.__nativePerf.clear());
      await require('./movement.cjs').replay(page, trace, 'full');
    } else await page.waitForFunction(() => window.__nativePerf.read().completed, null, { timeout: 240000 });
    const gpu = await drainNativeGpu(page);
    const data = await page.evaluate(() => { const app = window.__skyriver; return {
      timeline: app.timeline.read(), browser: window.__frameEvidence.read(), native: window.__nativePerf.read(),
      stats: app.stats(), settings: app.scene.renderSettings(), automaticTier: app.tiers.auto,
      viewport: [innerWidth, innerHeight], pixelRatio: app.scene.renderer.getPixelRatio(),
      adapter: (() => { const gl = app.scene.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); return {
        renderer: gl.getParameter(gl.RENDERER), vendor: gl.getParameter(gl.VENDOR),
        unmaskedRenderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
        unmaskedVendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : null }; })() }; });
    const frames = data.timeline.frames, phases = [...new Set(frames.flatMap(frame => Object.keys(frame.phaseCosts)))];
    const row = { ...settings, ...data, gpu, frameCount: frames.length,
      cpu: nativeStatistics(frames.map(frame => frame.totalCpuMs)), sessionInclusive: nativeStatistics(frames.map(frame => frame.sessionUpdateCostMs)),
      composer: nativeStatistics(frames.map(frame => frame.composerCostMs)), rafInterval: nativeStatistics(frames.map(frame => frame.rafIntervalMs)),
      gpuWork: nativeStatistics(gpu.rows.filter(row => !row.disjoint).map(row => row.gpuMs)),
      phaseMetrics: Object.fromEntries(phases.map(phase => [phase, nativeStatistics(frames.map(frame => frame.phaseCosts[phase]))])),
      gpuCounts: { completed: gpu.rows.length, disjoint: gpu.rows.filter(row => row.disjoint).length, pending: gpu.pending, skipped: gpu.skipped },
      backgroundTicks: data.native.ticks.length ? data.native.ticks[data.native.ticks.length - 1] - data.native.startTick : 0,
      drawMaximum: Math.max(...data.native.draws), hullRows: nativeStatistics(frames.map(frame => frame.activeHullRows)),
      impostorRows: nativeStatistics(frames.map(frame => frame.activeImpostorRows)) };
    row.pass = (settings.mode === 'head-on' || row.frameCount === 900) && gpu.supported && gpu.pending === 0
      && gpu.skipped === 0 && gpu.rows.length === row.frameCount && gpu.rows.every(query => !query.disjoint) && data.native.count === row.frameCount
      && (settings.mode !== 'head-on' || (data.native.ticks.at(-1) === 150 && data.native.phases.includes(1)))
      && row.drawMaximum <= 32 && row.automaticTier === false && frames.every(frame => frame.tier === 'high') && row.pixelRatio === 1.25 && row.settings.rainStreaks === true;
    fs.writeFileSync(path.join(output, settings.id + '.json'), JSON.stringify(row, null, 2) + '\n');
    process.stdout.write(JSON.stringify({ id: settings.id, pass: row.pass, frames: row.frameCount, cpu: row.cpu, session: row.sessionInclusive, gpu: row.gpuWork, draws: row.drawMaximum }) + '\n');
    return row;
  } finally { try { await page.evaluate(() => window.__skyriver?.dispose()); } catch {} await context.close(); }
}


function writeNativeReport(output, report) {
  const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  fs.writeFileSync(path.join(output, 'native.json'), JSON.stringify(report, null, 2) + '\n');
  const metric = value => value ? [value.mean, value.p95, value.p99, value.max].map(number => number === null ? 'n/a' : number.toFixed(3)).join(' / ') : '';
  const rows = report.cases.map(row => '<tr><td><a href="' + row.id + '.json">' + esc(row.id) + '</a></td><td>' + row.frameCount + '</td><td>' + metric(row.cpu) + '</td><td>' + metric(row.sessionInclusive) + '</td><td>' + metric(row.gpuWork) + '</td><td>' + row.backgroundTicks + '</td><td>' + row.drawMaximum + '</td><td>' + row.pass + '</td></tr>').join('');
  fs.writeFileSync(path.join(output, 'index.html'), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Player evasion native cost proof</title><style>body{background:#0b1118;color:#e5e9e8;font:14px/1.6 system-ui;margin:24px}a{color:#88cec6}table{border-collapse:collapse}td,th{border:1px solid #345;padding:8px;text-align:left}pre{white-space:pre-wrap;overflow-wrap:anywhere}.scroll{overflow:auto}</style><h1>Player evasion native cost proof</h1><p>Measurement integrity: ' + report.pass + '. This result does not certify a frame-rate budget. Each metric lists mean / P95 / P99 / maximum, in milliseconds. All entry frames remain in the result. The GPU result includes all completed, non-disjoint timer queries.</p><p>The paired trace uses the same camera and presentation rows. Its live background session receives a fixed 16.667 ms per rendered frame. The live ambient cases use normal RAF time. The head-on cases show only source 0 and stop at tick 150. They do not measure an ambient fleet.</p><p>Session cost is an inclusive simulation cost. It is an upper bound for the coordinator cost. RAF time does not prove physical display frame rate.</p><div class="scroll"><table><tr><th>Case</th><th>Frames</th><th>CPU</th><th>Session</th><th>GPU</th><th>Live ticks</th><th>Draws</th><th>Pass</th></tr>' + rows + '</table></div><p><a href="native.json">Full report</a></p><pre>' + esc(report.failure || '') + '</pre></html>');
}

async function nativeProof({ before, after, traceFile, output }) {
  if (!before || !after || !traceFile || !output) throw Error('Use --before, --after, --trace and --out.');
  const unlock = gpuLock('player-evasion-native'), servers = []; let browser;
  const report = { startedAt: new Date().toISOString(), cases: [], errors: [], pass: false,
    limits: { queriedSources: 128, committedActors: 16, translatingCandidates: 8, brakeFallback: true },
    method: 'Native Metal Chromium. High tier pinned. DPR 1.25. All entry frames and completed GPU queries. Paired fixed-work replay plus new-only actual RAF ambient and isolated head-on.' };
  fs.mkdirSync(output, { recursive: true });
  try {
    const traces = prepareNativeTraces(traceFile, output);
    report.trace = { sourceFile: traces.sourceFile, sourceSha256: traces.sourceSha256, change: traces.change, frames: traces.before.length };
    report.builds = {};
    for (const [name, directory] of Object.entries({ before, after })) {
      const absolute = path.resolve(directory), files = fs.readdirSync(absolute, { recursive: true });
      report.builds[name] = { directory: absolute, files: files.filter(file => fs.statSync(path.join(absolute, file)).isFile()).map(file => ({ file,
        sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(absolute, file))).digest('hex') })) };
      servers.push(await require('./frametime.cjs').serveDist(absolute));
    }
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
    browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    for (const view of [{ name: '1920', width: 1920, height: 1080 }, { name: '3360', width: 3360, height: 1418 }]) {
      for (const [index, version] of ['before', 'after'].entries()) report.cases.push(await measureNativeCase(browser, servers[index].url,
        { ...view, id: version + '-matched-' + view.name, version, mode: 'matched' }, traces[version], output, report.errors));
    }
    for (const mode of ['head-on', 'ambient']) for (const view of [{ name: '1920', width: 1920, height: 1080 }, { name: '3360', width: 3360, height: 1418 }]) {
      report.cases.push(await measureNativeCase(browser, servers[1].url, { ...view, id: 'after-' + mode + '-' + view.name, version: 'after', mode }, null, output, report.errors));
    }
    report.pass = report.errors.length === 0 && report.cases.every(row => row.pass);
  } catch (error) { report.failure = error.stack; throw error; }
  finally { if (browser) await browser.close(); for (const server of servers) await server.close(); unlock(); writeNativeReport(output, report); }
  return report;
}

async function compareSavedBrowser(output, receiptFile) {
  const report = JSON.parse(fs.readFileSync(path.join(output, 'browser.json'))), api = compileRuntime();
  const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
  const canonical = projection => JSON.stringify(stable(projection));
  const manifest = fs.readFileSync(path.join(game, 'src/sim/module-manifest.ts'), 'utf8');
  const result = { method: 'Final-source real simulation and real projection function compared with each complete saved R2 browser canonical projection.',
    capturedBuild: report.build, simulationIdentity: manifest.match(/engineIdentityHash: '([a-f0-9]+)'/)[1],
    sourceFiles: ['src/sim/playerEvasion.ts', 'src/sim/systemsCore.ts', 'src/sim/evasionEvidence.ts', 'src/sim/module-manifest.ts', 'src/sim/presentation.ts'].map(file => ({ file,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(game, file))).digest('hex') })), cases: [], pass: false };
  for (const captured of report.cases) {
    const config = api.createSkyriverSimConfig(424242, 'autopilot'), ticks = captured.frames.at(-1).tick;
    const forecast = api.createEvasionEvidenceForecast(config, captured.ambient ? 'ambient' : 'head-on');
    const replay = traceStates(api, { ...config, trafficForecast: forecast }, ticks);
    const differences = captured.frames.filter(frame => canonical(frame.current) !== canonical(api.projectSkyriverState(replay[frame.tick], frame.tick > 0 ? replay[frame.tick - 1] : null))).map(frame => frame.tick);
    result.cases.push({ id: captured.id, ticks: captured.frames.length, differentTicks: differences, pass: differences.length === 0 });
  }
  result.pass = result.cases.length > 0 && result.cases.every(row => row.pass);
  if (receiptFile) fs.writeFileSync(receiptFile, JSON.stringify(result, null, 2) + '\n');
  return result;
}

module.exports = { relativeSweptGap, createCityOracle, createFixedTrafficForecast, buildThreatRecipe, gpuLock, compileRuntime,
  traceStates, traceGap, cpuProof, browserProof, writeBrowserProof, fullSpeedProgressProof, auditBrowserOutput, nativeProof, writeNativeReport, compareSavedBrowser, repository, game };
if (require.main === module) {
  if (process.argv.includes('--help') || process.argv.length === 2) {
    process.stdout.write('Player evasion proof: fixed traffic fixtures and independent affine-city capsule oracle.\nGPU capture needs the exclusive /tmp/skyriver-proof-gpu.lock.\n');
  } else if (process.argv.includes('--compare-output')) {
    const value = name => { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1]; };
    compareSavedBrowser(path.resolve(value('--compare-output')), value('--out') && path.resolve(value('--out')))
      .then(report => { process.stdout.write(JSON.stringify({ pass: report.pass, cases: report.cases }) + '\n'); if (!report.pass) process.exitCode = 1; })
      .catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
  } else if (process.argv.includes('--cpu')) {
    const index = process.argv.indexOf('--out'), output = index >= 0 ? path.resolve(process.argv[index + 1]) : undefined;
    cpuProof(output).catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
  } else if (process.argv.includes('--native')) {
    const value = name => { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1]; };
    nativeProof({ before: value('--before'), after: value('--after'), traceFile: value('--trace'), output: value('--out') && path.resolve(value('--out')) })
      .then(report => { process.stdout.write(JSON.stringify({ pass: report.pass, cases: report.cases.length }) + '\n'); if (!report.pass) process.exitCode = 1; })
      .catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
  } else if (process.argv.includes('--browser')) {
    const value = name => { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1]; };
    browserProof({ url: value('--url'), build: value('--build'), output: value('--out') && path.resolve(value('--out')), onlyCase: value('--case') })
      .then(report => { process.stdout.write(JSON.stringify({ pass: report.pass, cases: report.cases.length }) + '\n'); if (!report.pass) process.exitCode = 1; })
      .catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
  } else if (process.argv.includes('--audit-output')) {
    const index = process.argv.indexOf('--audit-output'), report = auditBrowserOutput(path.resolve(process.argv[index + 1]));
    process.stdout.write(JSON.stringify({ pass: report.pass, cases: report.cases.length }) + '\n');
  } else {
    process.stderr.write('The runner replay contract is not ready. No game or GPU job was started.\n');
    process.exitCode = 2;
  }
}
