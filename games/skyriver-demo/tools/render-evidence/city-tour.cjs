'use strict';

// City tour harness for Skyriver. It flies a list of stops on the real game loop.
// For each stop it opens a fresh page, waits for the first frame, warms up, and measures.
// It records frame gaps, the game's own frame timeline, GPU time, draw calls and quality steps.
// It reports the numbers. It does not judge 60 fps.
// Usage, the stops format and the output files are in city-tour.README.md.
// The script does not start or stop a server. The caller gives the base URL.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const frametime = require('./frametime.cjs');

const FLAG_NAMES = ['url', 'stops', 'out', 'tier', 'seconds', 'warmup', 'size', 'only'];
const REQUIRED_FLAGS = ['url', 'stops', 'out'];
const TIERS = ['auto', 'high', 'medium', 'low'];
const INPUTS = ['hover', 'forward', 'orbit'];
const STOP_FIELDS = ['name', 'spawn', 'input', 'note', 'district'];
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;
const PLAYWRIGHT_ENV = 'PLAYWRIGHT_MODULE';
const BOOT_TIMEOUT_MS = 300000;
const FRAME_BUDGET_MS = 1000 / 60;
const LONG_FRAME_MS = 2 * FRAME_BUDGET_MS;
const GPU_MIN_VALID = 60;
// A district stop is valid when at least this share of measurement samples lie in its district.
const DISTRICT_SHARE_MIN = 0.8;
// Before each stop, wait while the 1-minute load average is above LOAD_LIMIT. Wait at most MAX_LOAD_WAITS times.
const LOAD_LIMIT = 60;
const LOAD_WAIT_MS = 60000;
const MAX_LOAD_WAITS = 5;
const EXIT_INVALID_STOP = 4;
// 8 on the 0-255 scale. A picture with more than 99.5 % of such pixels is black.
const DARK_LUMA = 8;
const MAX_DARK_SHARE = 0.995;
const SCRIPT_VERSION = 'city-tour/2';
const CPU_PHASE_KEYS = [
  'totalCpuMs',
  'sessionUpdateCostMs',
  'shuttleLightingCostMs',
  'probeRingCostMs',
  'trafficListenerCostMs',
  'scenePreparationCostMs',
  'composerCostMs',
  'hudCostMs',
];

class CityTourError extends Error {
  constructor(exitCode, message) {
    super(message);
    this.exitCode = exitCode;
  }
}

const usage = (message) => new CityTourError(2, `CITY_TOUR_USAGE: ${message}`);
const runError = (code, message) => new CityTourError(1, `${code}: ${message}`);
const badStop = (label, field, detail) =>
  new CityTourError(3, `CITY_TOUR_BAD_STOP: ${label}: ${field}${detail ? ` ${detail}` : ''}`);

// Loads Playwright from PLAYWRIGHT_MODULE, or from normal module resolution when that variable is unset.
// A set variable that does not load is an error. The script does not try the other source.
function loadPlaywright() {
  const configured = process.env[PLAYWRIGHT_ENV];
  const request = configured === undefined ? 'playwright' : configured;
  try {
    const { chromium } = require(request);
    const version = require(`${request}/package.json`).version;
    return { chromium, module: request, version };
  } catch (error) {
    const source = configured === undefined ? 'module "playwright" (normal resolution)' : `PLAYWRIGHT_MODULE=${configured}`;
    throw runError(
      'CITY_TOUR_PLAYWRIGHT_MISSING',
      `cannot load Playwright from ${source}. Set PLAYWRIGHT_MODULE to the path of a Playwright package. ${error.message.split('\n')[0]}`,
    );
  }
}

function parseNumberFlag(name, text, min, max) {
  const value = Number(text);
  if (!/^[0-9]+(\.[0-9]+)?$/.test(text) || !Number.isFinite(value) || value < min || value > max) {
    throw usage(`--${name} must be a number from ${min} to ${max}, got "${text}"`);
  }
  return value;
}

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    if (!flag.startsWith('--')) throw usage(`expected a flag, got "${flag}"`);
    const name = flag.slice(2);
    if (!FLAG_NAMES.includes(name)) throw usage(`unknown flag ${flag}`);
    if (name in flags) throw usage(`flag ${flag} is given twice`);
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) throw usage(`flag ${flag} needs a value`);
    flags[name] = value;
  }
  for (const name of REQUIRED_FLAGS) {
    if (!(name in flags)) throw usage(`missing required flag --${name}`);
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(flags.url);
  } catch {
    throw usage(`--url is not a URL: ${flags.url}`);
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw usage(`--url must use http or https: ${flags.url}`);
  }
  const tier = flags.tier ?? 'auto';
  if (!TIERS.includes(tier)) throw usage(`--tier must be one of ${TIERS.join(', ')}`);
  const size = /^([1-9][0-9]{2,4})x([1-9][0-9]{2,4})$/.exec(flags.size ?? '1600x900');
  if (!size) throw usage(`--size must look like 1600x900, got "${flags.size}"`);
  let only = null;
  if (flags.only !== undefined) {
    only = flags.only.split(',').map((name) => name.trim());
    if (only.some((name) => name === '')) throw usage('--only has an empty name');
  }
  return {
    url: parsedUrl.toString(),
    stopsFile: path.resolve(flags.stops),
    outDir: path.resolve(flags.out),
    tier,
    seconds: parseNumberFlag('seconds', flags.seconds ?? '20', 1, 600),
    warmup: parseNumberFlag('warmup', flags.warmup ?? '6', 0, 120),
    width: Number(size[1]),
    height: Number(size[2]),
    only,
  };
}

// Stops are checked at load. A bad stop stops the run before any browser starts.
function checkStop(stop, index, names) {
  if (typeof stop !== 'object' || stop === null || Array.isArray(stop)) {
    throw new CityTourError(3, `CITY_TOUR_BAD_STOP: #${index}: a stop must be an object`);
  }
  const label = typeof stop.name === 'string' ? stop.name : `#${index}`;
  for (const field of STOP_FIELDS) {
    if (!(field in stop)) throw badStop(label, field, 'is missing');
  }
  for (const field of Object.keys(stop)) {
    if (!STOP_FIELDS.includes(field)) throw badStop(label, field, 'is not a known field');
  }
  if (typeof stop.name !== 'string' || !NAME_PATTERN.test(stop.name)) {
    throw badStop(label, 'name', `must match ${NAME_PATTERN}`);
  }
  if (names.has(stop.name)) throw badStop(label, 'name', 'is used by another stop');
  names.add(stop.name);
  let spawn = null;
  if (stop.spawn !== null) {
    if (!Array.isArray(stop.spawn) || stop.spawn.length !== 4) {
      throw badStop(label, 'spawn', 'must be null or an array of 4 numbers [x, y, z, yawDeg]');
    }
    spawn = stop.spawn.map((value, axis) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw badStop(label, 'spawn', `[${axis}] must be a finite number, got ${String(value)}`);
      }
      return value;
    });
  }
  if (!INPUTS.includes(stop.input)) throw badStop(label, 'input', `must be one of ${INPUTS.join(', ')}`);
  if (stop.input === 'orbit' && spawn === null) {
    throw badStop(label, 'input', 'orbit needs a spawn, because only free flight steers with the arrow keys');
  }
  if (typeof stop.note !== 'string') throw badStop(label, 'note', 'must be a string');
  if (stop.district !== null && (typeof stop.district !== 'string' || !NAME_PATTERN.test(stop.district))) {
    throw badStop(label, 'district', `must be null or a district id matching ${NAME_PATTERN}`);
  }
  return { name: stop.name, spawn, input: stop.input, note: stop.note, district: stop.district };
}

function loadStops(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    throw new CityTourError(3, `CITY_TOUR_BAD_FILE: ${file}: ${error.message}`);
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new CityTourError(3, `CITY_TOUR_BAD_FILE: ${file}: ${error.message}`);
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw new CityTourError(3, `CITY_TOUR_BAD_FILE: ${file}: top level must be a non-empty array`);
  }
  const names = new Set();
  const stops = data.map((stop, index) => checkStop(stop, index, names));
  return { stops, sha256: crypto.createHash('sha256').update(text).digest('hex') };
}

function selectStops(stops, only) {
  if (only === null) return stops;
  const known = new Set(stops.map((stop) => stop.name));
  for (const name of only) {
    if (!known.has(name)) {
      throw usage(`--only names an unknown stop "${name}". Known: ${[...known].join(', ')}`);
    }
  }
  return stops.filter((stop) => only.includes(stop.name));
}

// Plain nearest-rank quantiles. Empty input gives null, never a guess.
function quantile(sorted, q) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}

function summarize(values) {
  const finite = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  const count = finite.length;
  const mean = count === 0 ? null : finite.reduce((sum, value) => sum + value, 0) / count;
  return {
    count,
    mean,
    p50: quantile(finite, 0.5),
    p95: quantile(finite, 0.95),
    p99: quantile(finite, 0.99),
    max: count === 0 ? null : finite[count - 1],
  };
}

function shareAbove(values, limit) {
  if (values.length === 0) return null;
  return values.filter((value) => value > limit).length / values.length;
}

function stopUrl(base, tier, stop) {
  const url = new URL(base);
  url.searchParams.set('frametime', '1');
  // The frame bar shows in flight by default. Hide it so the stop pictures match earlier runs.
  url.searchParams.set('framebar', '0');
  if (stop.spawn !== null) {
    url.searchParams.set('mode', 'freefly');
    url.searchParams.set('spawn', stop.spawn.join(','));
  }
  if (tier !== 'auto') url.searchParams.set('tier', tier);
  return url.toString();
}

// Runs in the game page. Reads the craft pose that the simulation reports.
function readFlight() {
  const flight = window.__skyriver.renderState()?.current?.flight;
  if (!flight) return null;
  return { x: flight.x, y: flight.y, z: flight.z, yaw: flight.yaw, pitch: flight.pitch, speed: flight.speed, mode: flight.mode };
}

// Runs in the game page before the game boots. It points the three.js library at the local shim.
function setLibraryConfig() {
  window.__rundotGameLibrariesConfig = {
    enabled: true,
    required: ['three@0.170.0'],
    manifest: {
      'three@0.170.0': {
        assetKey: 'library:three@0.170.0',
        cdnPath: 'three/r170/three.min.js',
        globalVar: 'THREE',
        loadStage: 0,
      },
    },
    cdnBase: 'https://venus-static-01293ak.web.app/libs',
    useHost: false,
    debug: false,
  };
}

// Runs in the game page. Starts the injected frame recorder. The recorder stores timestamps, quality
// steps and one craft pose per frame. A pose carries the district id when the stop asks for it.
// The district id comes from the read-only accessor __skyriverDiag.district.fieldArchetypeAt.
function startRecording(options) {
  const app = window.__skyriver;
  app.timeline.clear();
  window.__frameGpu.clear();
  const flightOf = (game) => {
    const flight = game.renderState()?.current?.flight;
    if (!flight) return null;
    return { x: flight.x, y: flight.y, z: flight.z, yaw: flight.yaw, pitch: flight.pitch, speed: flight.speed, mode: flight.mode };
  };
  const stepOf = (game) => ({ index: game.tiers.stepIndex, id: game.tiers.stepId, tier: game.tiers.tier });
  const record = {
    running: true,
    startMs: performance.now(),
    endMs: null,
    stamps: [],
    steps: [],
    samples: [],
    startFlight: flightOf(app),
  };
  const first = stepOf(app);
  record.steps.push({ tMs: 0, index: first.index, id: first.id, tier: first.tier });
  let lastIndex = first.index;
  window.__tourRecord = record;
  const frame = () => {
    if (!record.running) return;
    record.stamps.push(performance.now());
    const step = stepOf(window.__skyriver);
    if (step.index !== lastIndex) {
      record.steps.push({ tMs: performance.now() - record.startMs, index: step.index, id: step.id, tier: step.tier });
      lastIndex = step.index;
    }
    const pose = flightOf(window.__skyriver);
    if (pose !== null) {
      const district = options.districtProbe
        ? window.__skyriverDiag.district.fieldArchetypeAt(pose.x, pose.z)
        : null;
      record.samples.push({ tMs: performance.now() - record.startMs, x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, pitch: pose.pitch, speed: pose.speed, district });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// Runs in the game page once the first frame exists. It counts the shield events of the game.
// A shield event is one contact of the craft with a solid. The count starts before the warm-up.
function installCollisionCounter() {
  const counter = { shield: 0, unsubscribe: null };
  counter.unsubscribe = window.__skyriver.session.runner.subscribeEvents((record) => {
    if (record.payload.kind === 'shield') counter.shield += 1;
  });
  window.__tourCollisions = counter;
}

// Runs in the game page. Stops the recorder and returns the raw measurement.
// The phase keys come in as an argument, because page code cannot read Node constants.
function finishRecording(cpuPhaseKeys) {
  const record = window.__tourRecord;
  record.running = false;
  record.endMs = performance.now();
  const app = window.__skyriver;
  const timeline = app.timeline.read();
  const gpu = window.__frameGpu.read();
  const debug = app.scene.debug();
  const flight = app.renderState()?.current?.flight;
  const endFlight = flight
    ? { x: flight.x, y: flight.y, z: flight.z, yaw: flight.yaw, pitch: flight.pitch, speed: flight.speed, mode: flight.mode }
    : null;
  const counter = window.__tourCollisions;
  counter.unsubscribe();
  return {
    startMs: record.startMs,
    endMs: record.endMs,
    stamps: record.stamps,
    steps: record.steps,
    samples: record.samples,
    collisions: counter.shield,
    startFlight: record.startFlight,
    endFlight,
    endStep: { index: app.tiers.stepIndex, id: app.tiers.stepId, tier: app.tiers.tier },
    timelineFrames: timeline.frames.map((frame) => {
      const phases = {};
      for (const [name, value] of Object.entries(frame.phaseCosts || {})) {
        if (typeof value === 'number') phases[name] = value;
      }
      const picked = { rafIntervalMs: frame.rafIntervalMs, phases };
      for (const key of cpuPhaseKeys) picked[key] = frame[key];
      return picked;
    }),
    timelineOverwritten: timeline.overwrittenFrames,
    gpu: { supported: gpu.supported, skipped: gpu.skipped, rows: gpu.rows },
    towers: debug.instances.towers,
    calls: debug.calls,
  };
}

// Runs in the game page. It decodes the screenshot with a canvas and returns its luminance.
async function analysePicture(payload) {
  const img = new Image();
  img.src = payload.dataUrl;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const count = canvas.width * canvas.height;
  let lumaSum = 0;
  let dark = 0;
  for (let i = 0; i < px.length; i += 4) {
    const luma = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    lumaSum += luma;
    if (luma < payload.darkLuma) dark += 1;
  }
  return { width: canvas.width, height: canvas.height, meanLuma: lumaSum / count, darkShare: dark / count };
}

function gpuSummary(rawGpu, startMs, endMs) {
  if (!rawGpu.supported) {
    return { status: 'invalid', reason: 'EXT_disjoint_timer_query_webgl2 is not available', validSamples: 0, p50: null, p95: null, skipped: rawGpu.skipped };
  }
  const inWindow = rawGpu.rows.filter((row) => row.startMs >= startMs && row.startMs <= endMs);
  const valid = inWindow.filter((row) => row.disjoint !== true && Number.isFinite(row.gpuMs)).map((row) => row.gpuMs);
  const stats = summarize(valid);
  if (valid.length < GPU_MIN_VALID) {
    return {
      status: 'invalid',
      reason: `${valid.length} valid samples, fewer than ${GPU_MIN_VALID}`,
      validSamples: valid.length,
      p50: stats.p50,
      p95: stats.p95,
      skipped: rawGpu.skipped,
    };
  }
  return { status: 'valid', reason: null, validSamples: valid.length, p50: stats.p50, p95: stats.p95, skipped: rawGpu.skipped };
}

function cpuSummary(frames) {
  const phases = {};
  for (const key of CPU_PHASE_KEYS) {
    const stats = summarize(frames.map((frame) => frame[key]));
    if (stats.count > 0) phases[key] = { count: stats.count, p50: stats.p50, p95: stats.p95 };
  }
  const extra = new Set();
  for (const frame of frames) for (const name of Object.keys(frame.phases)) extra.add(name);
  for (const name of extra) {
    const stats = summarize(frames.map((frame) => frame.phases[name]));
    if (stats.count > 0) phases[`phase:${name}`] = { count: stats.count, p50: stats.p50, p95: stats.p95 };
  }
  const total = summarize(frames.map((frame) => frame.totalCpuMs));
  return { frames: frames.length, total: { p50: total.p50, p95: total.p95, p99: total.p99, max: total.max }, phases };
}

function sampleSummary(samples) {
  const good = samples.filter((sample) => sample.error === undefined);
  const drawCalls = summarize(good.map((sample) => sample.drawCalls));
  const fps = summarize(good.map((sample) => sample.fps));
  return {
    count: good.length,
    errors: samples.length - good.length,
    drawCalls: { min: drawCalls.count ? Math.min(...good.map((sample) => sample.drawCalls)) : null, median: drawCalls.p50, max: drawCalls.max },
    fps: { mean: fps.mean, min: fps.count ? Math.min(...good.map((sample) => sample.fps)) : null },
  };
}

// Samples the stats handle once per second, from the Node side. The game loop is not paused.
function startSampler(page, samples) {
  let inflight = null;
  const timer = setInterval(() => {
    if (inflight !== null) return;
    inflight = page
      .evaluate(() => {
        const app = window.__skyriver;
        const stats = app.stats();
        return {
          tMs: performance.now() - window.__tourRecord.startMs,
          tier: app.tiers.tier,
          stepId: app.tiers.stepId,
          fps: stats.fps,
          drawCalls: stats.drawCalls,
          frames: stats.frames,
          tick: stats.tick,
        };
      })
      .then((sample) => {
        samples.push(sample);
      })
      .catch((error) => {
        samples.push({ error: error.message });
      })
      .finally(() => {
        inflight = null;
      });
  }, 1000);
  return async () => {
    clearInterval(timer);
    if (inflight !== null) await inflight;
  };
}

// The keys of the real controls, default preset. W is throttle up. Left Arrow is turn left, so the craft
// orbits at a constant yaw rate with no pitch. Forward holds W only.
async function holdKeys(page, input) {
  if (input === 'forward' || input === 'orbit') await page.keyboard.down('KeyW');
  if (input === 'orbit') await page.keyboard.down('ArrowLeft');
}

async function releaseKeys(page, input) {
  if (input === 'orbit') await page.keyboard.up('ArrowLeft');
  if (input === 'forward' || input === 'orbit') await page.keyboard.up('KeyW');
}

// The validity block of one stop. It uses the warm-up and the measurement together for collisions.
// Path length and the district share use the measurement samples only.
function validityOf(stop, raw) {
  const samples = raw.samples;
  let pathLengthM = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const a = samples[i - 1];
    const b = samples[i];
    pathLengthM += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  const districtShare = stop.district === null || samples.length === 0
    ? null
    : samples.filter((sample) => sample.district === stop.district).length / samples.length;
  const reasons = [];
  if (raw.collisions !== 0) reasons.push(`collisions ${raw.collisions}`);
  if (stop.district !== null && !(districtShare >= DISTRICT_SHARE_MIN)) {
    reasons.push(`district share ${fmt(districtShare, 3)} is below ${DISTRICT_SHARE_MIN}`);
  }
  const pose = (sample) => (sample === undefined ? null : { x: sample.x, y: sample.y, z: sample.z, yaw: sample.yaw, pitch: sample.pitch, speed: sample.speed });
  return {
    windowS: { warmup: null, measure: null },
    collisions: raw.collisions,
    minGapM: null,
    minGapReason: 'The game exposes no solid clearance value. The simulation computes the gap and no accessor reads it.',
    district: stop.district,
    districtShare,
    districtShareMin: stop.district === null ? null : DISTRICT_SHARE_MIN,
    pathLengthM,
    measurementSamples: samples.length,
    startPose: pose(samples[0]),
    endPose: pose(samples[samples.length - 1]),
    valid: reasons.length === 0,
    invalidReasons: reasons,
  };
}

async function measureStop(browser, opts, stop, runMeta) {
  const result = {
    name: stop.name,
    note: stop.note,
    spawn: stop.spawn,
    input: stop.input,
    district: stop.district,
    url: stopUrl(opts.url, opts.tier, stop),
    status: 'ok',
    error: null,
    pageErrors: [],
    consoleErrors: [],
    loadavgStart: os.loadavg(),
    loadavgEnd: null,
  };
  const context = await browser.newContext({ viewport: { width: opts.width, height: opts.height }, deviceScaleFactor: 1 });
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => result.pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') result.consoleErrors.push(message.text());
    });
    await page.addInitScript(setLibraryConfig);
    await page.route('**/three/r170/three.min.js', (route) =>
      route.fulfill({ status: 200, contentType: 'text/javascript', body: runMeta.shim }),
    );

    const bootStart = Date.now();
    try {
      await page.goto(result.url, { waitUntil: 'load', timeout: BOOT_TIMEOUT_MS });
    } catch (error) {
      result.status = 'boot-failed';
      result.error = `CITY_TOUR_NO_PAGE: ${error.message}`;
      return result;
    }
    // Wait for the first frame or for the startup alert. The alert carries the named boot error.
    const boot = await page.waitForFunction(
      () => {
        const alert = document.querySelector('[role="alert"]');
        if (alert && /failed to start/.test(alert.textContent || '')) return { failed: alert.textContent };
        const app = window.__skyriver;
        if (app && app.timeline && app.stats().firstFrameMs !== null) return { ok: true };
        return null;
      },
      null,
      { timeout: BOOT_TIMEOUT_MS, polling: 'raf' },
    ).then((handle) => handle.jsonValue())
      .catch((error) => ({ failed: `CITY_TOUR_NO_FIRST_FRAME: ${error.message}` }));
    if (boot.failed !== undefined) {
      result.status = 'boot-failed';
      result.error = boot.failed;
      return result;
    }
    result.boot = {
      bootWallMs: Date.now() - bootStart,
      firstFrameMs: await page.evaluate(() => window.__skyriver.stats().firstFrameMs),
      adapter: await page.evaluate(() => window.__skyriver.stats().adapter),
    };

    await page.evaluate(frametime.installGpuTimer);
    // The pose before any input shows where the craft starts. A spawn must read back exactly.
    result.position = { atFirstFrame: await page.evaluate(readFlight) };
    // The counter starts before the warm-up, so a contact during the warm-up counts too.
    await page.evaluate(installCollisionCounter);
    await holdKeys(page, stop.input);
    await page.waitForTimeout(opts.warmup * 1000);

    const samples = [];
    await page.evaluate(startRecording, { districtProbe: stop.district !== null });
    const stopSampler = startSampler(page, samples);
    await page.waitForTimeout(opts.seconds * 1000);
    await stopSampler();
    const raw = await page.evaluate(finishRecording, CPU_PHASE_KEYS);
    await releaseKeys(page, stop.input);
    result.validity = { ...validityOf(stop, raw), windowS: { warmup: opts.warmup, measure: opts.seconds } };

    const gaps = [];
    for (let i = 1; i < raw.stamps.length; i += 1) gaps.push(raw.stamps[i] - raw.stamps[i - 1]);
    const gap = summarize(gaps);
    const durationMs = raw.stamps.length > 1 ? raw.stamps[raw.stamps.length - 1] - raw.stamps[0] : 0;
    result.window = {
      seconds: opts.seconds,
      warmup: opts.warmup,
      frames: raw.stamps.length,
      gapSamples: gaps.length,
      durationMs,
    };
    result.gap = {
      meanMs: gap.mean,
      p50Ms: gap.p50,
      p95Ms: gap.p95,
      p99Ms: gap.p99,
      maxMs: gap.max,
      shareAbove16_67ms: shareAbove(gaps, FRAME_BUDGET_MS),
      shareAbove33_3ms: shareAbove(gaps, LONG_FRAME_MS),
      fpsMean: gap.mean ? 1000 / gap.mean : null,
    };
    result.gameFrameInterval = summarize(raw.timelineFrames.map((frame) => frame.rafIntervalMs));
    result.cpu = cpuSummary(raw.timelineFrames);
    result.cpu.timelineOverwritten = raw.timelineOverwritten;
    result.gpu = gpuSummary(raw.gpu, raw.startMs, raw.endMs);
    result.quality = {
      startStep: raw.steps[0],
      endStep: raw.endStep,
      changes: raw.steps.slice(1),
      changeCount: raw.steps.length - 1,
    };
    result.position = { ...result.position, start: raw.startFlight, end: raw.endFlight };
    result.samples = sampleSummary(samples);
    result.towerInstances = raw.towers;
    result.drawCallsAtEnd = raw.calls;

    const png = await page.screenshot({ type: 'png' });
    const shotFile = path.join(runMeta.tierDir, 'screenshots', `${stop.name}.png`);
    fs.mkdirSync(path.dirname(shotFile), { recursive: true });
    fs.writeFileSync(shotFile, png);
    result.screenshot = path.relative(runMeta.tierDir, shotFile);
    const picture = await page.evaluate(analysePicture, {
      dataUrl: `data:image/png;base64,${png.toString('base64')}`,
      darkLuma: DARK_LUMA,
    });
    result.luminance = {
      width: picture.width,
      height: picture.height,
      meanLuma255: picture.meanLuma,
      meanLuma01: picture.meanLuma / 255,
      darkShare: picture.darkShare,
      darkShareLimit: MAX_DARK_SHARE,
    };
    if (result.pageErrors.length > 0) {
      result.status = 'page-error';
      result.error = result.pageErrors.join(' | ');
    } else if (picture.darkShare > MAX_DARK_SHARE) {
      result.status = 'invalid-dark';
      result.error = `dark share ${picture.darkShare} is above ${MAX_DARK_SHARE}`;
    }
    return result;
  } finally {
    result.loadavgEnd = os.loadavg();
    await context.close();
  }
}

function gitFacts(folder) {
  const git = (args) => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' });
  return {
    folder,
    head: git(['rev-parse', 'HEAD']).trim(),
    dirtyFiles: git(['status', '--porcelain']).split('\n').filter((line) => line !== '').length,
  };
}

function fmt(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : 'n/a';
}

function pct(value) {
  return Number.isFinite(value) ? `${(value * 100).toFixed(2)} %` : 'n/a';
}

function spawnText(spawn) {
  return spawn === null ? 'default' : spawn.join(', ');
}

// yes, or no with the reasons. A stop that did not run has no validity block.
function validCell(stop) {
  if (!stop.validity) return 'n/a';
  if (stop.validity.valid) return 'yes';
  return `no: ${stop.validity.invalidReasons.join('; ')}`;
}

function writeTier(tierDir, doc) {
  fs.mkdirSync(tierDir, { recursive: true });
  fs.writeFileSync(path.join(tierDir, 'tour.json'), `${JSON.stringify(doc, null, 2)}\n`);
  const rows = doc.stops.map((stop) => {
    const gpu = stop.gpu
      ? (stop.gpu.status === 'valid' ? fmt(stop.gpu.p95) : `invalid (${stop.gpu.validSamples} valid)`)
      : 'n/a';
    const quality = stop.quality
      ? `${stop.quality.startStep.id} → ${stop.quality.endStep.id} (${stop.quality.changeCount} changes)`
      : 'n/a';
    const calls = stop.samples ? `${stop.samples.drawCalls.median} / ${stop.samples.drawCalls.max}` : 'n/a';
    return `| ${stop.name} | ${stop.status} | ${validCell(stop)} | ${fmt(stop.gap?.fpsMean, 1)} | ${fmt(stop.gap?.p50Ms)} | ${fmt(stop.gap?.p95Ms)} | ${fmt(stop.gap?.p99Ms)} | ${fmt(stop.gap?.maxMs)} | ${pct(stop.gap?.shareAbove16_67ms)} | ${fmt(stop.cpu?.total.p95)} | ${gpu} | ${quality} | ${calls} |`;
  });
  const lines = [
    `# City tour, tier ${doc.tier}`,
    '',
    `URL base: ${doc.url}. Warm-up ${doc.warmup} s, measured ${doc.seconds} s, drawing buffer ${doc.size}.`,
    ...doc.runs.map((run, index) => `Run ${index + 1}: ${run.date}, commit ${run.git.head}, dirty files ${run.git.dirtyFiles}, load ${run.loadavgStart.map((v) => v.toFixed(2)).join(' / ')} at start and ${run.loadavgEnd ? run.loadavgEnd.map((v) => v.toFixed(2)).join(' / ') : 'n/a'} at end, stops ${run.stopsRun.join(', ')}.`),
    '',
    '| Stop | Status | Valid | FPS mean | Gap p50 (ms) | Gap p95 (ms) | Gap p99 (ms) | Gap max (ms) | Share above 16.67 ms | CPU p95 (ms) | GPU p95 (ms) | Quality step start → end | Draw calls median / max |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '',
    'Gap is the time between two requestAnimationFrame callbacks. CPU is the game frame timeline callback time. GPU is the EXT_disjoint_timer_query_webgl2 time of the composer pass.',
    'Valid is yes when the stop has no collision (shield contact) in warm-up and measurement, and, for a district stop, when the district share is at least 0.8. Min gap is not reported (no clearance value in the game).',
    '',
  ];
  for (const stop of doc.stops) {
    if (stop.error) lines.push(`- ${stop.name}: ${stop.status}: ${stop.error}`);
  }
  for (const stop of doc.stops) {
    if (stop.validity && !stop.validity.valid) lines.push(`- ${stop.name}: invalid: ${stop.validity.invalidReasons.join('; ')}`);
  }
  fs.writeFileSync(path.join(tierDir, 'tour.md'), `${lines.join('\n')}\n`);
}

// A later run with --only adds to the tour of the same tier. The settings and the stops file must match.
// A different setting stops the run, so two sets of numbers never mix in one table.
function readPreviousTour(tierDir, opts, sha256) {
  const file = path.join(tierDir, 'tour.json');
  if (!fs.existsSync(file)) return null;
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw runError('CITY_TOUR_BAD_LOG', `${file} is not valid JSON, move it aside: ${error.message}`);
  }
  const size = `${opts.width}x${opts.height}`;
  const expected = { schema: SCRIPT_VERSION, url: opts.url, tier: opts.tier, seconds: opts.seconds, warmup: opts.warmup, size, stopsSha256: sha256 };
  for (const [key, value] of Object.entries(expected)) {
    if (doc[key] !== value) {
      throw runError('CITY_TOUR_MERGE_MISMATCH', `${file} has ${key}=${JSON.stringify(doc[key])}, this run has ${JSON.stringify(value)}. Use a new --out folder.`);
    }
  }
  if (!Array.isArray(doc.runs) || !Array.isArray(doc.stops)) {
    throw runError('CITY_TOUR_BAD_LOG', `${file} has no runs or stops array`);
  }
  return doc;
}

function buildDoc(opts, sha256, runs, byName, stopOrder) {
  return {
    schema: SCRIPT_VERSION,
    url: opts.url,
    tier: opts.tier,
    seconds: opts.seconds,
    warmup: opts.warmup,
    size: `${opts.width}x${opts.height}`,
    stopsFile: opts.stopsFile,
    stopsSha256: sha256,
    runs,
    stops: stopOrder.filter((name) => byName.has(name)).map((name) => byName.get(name)),
  };
}

async function main(argv) {
  const opts = parseArgs(argv);
  const { stops, sha256 } = loadStops(opts.stopsFile);
  const selected = selectStops(stops, opts.only);
  const pw = loadPlaywright();
  const { chromium } = pw;
  const tierDir = path.join(opts.outDir, opts.tier);
  const runMeta = { tierDir, shim: frametime.localThree() };
  const previous = readPreviousTour(tierDir, opts, sha256);

  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const run = {
    date: new Date().toISOString(),
    git: gitFacts(path.resolve(__dirname)),
    tools: {
      node: process.version,
      playwrightModule: pw.module,
      playwright: pw.version,
      chromium: browser.version(),
    },
    host: { platform: os.platform(), release: os.release(), cpus: os.cpus().length },
    loadavgStart: os.loadavg(),
    loadavgEnd: null,
    stopsRun: selected.map((stop) => stop.name),
  };
  const runs = previous === null ? [run] : [...previous.runs, run];
  const byName = new Map((previous === null ? [] : previous.stops).map((stop) => [stop.name, stop]));
  const stopOrder = stops.map((stop) => stop.name);
  let anyFailed = false;
  let anyInvalid = false;
  try {
    for (const stop of selected) {
      console.log(`stop ${stop.name}: start`);
      const loadWaits = await waitForLoad();
      const result = { ...(await measureStop(browser, opts, stop, runMeta)), runDate: run.date, loadWaits };
      byName.set(stop.name, result);
      if (result.status !== 'ok') anyFailed = true;
      if (result.validity && !result.validity.valid) anyInvalid = true;
      const validText = result.validity ? (result.validity.valid ? 'valid' : `INVALID (${result.validity.invalidReasons.join('; ')})`) : 'no validity';
      console.log(`stop ${stop.name}: ${result.status}, ${validText}${result.error ? ` (${result.error})` : ''}`);
      run.loadavgEnd = os.loadavg();
      writeTier(tierDir, buildDoc(opts, sha256, runs, byName, stopOrder));
    }
  } finally {
    await browser.close();
  }
  run.loadavgEnd = os.loadavg();
  writeTier(tierDir, buildDoc(opts, sha256, runs, byName, stopOrder));
  console.log(`wrote ${path.join(tierDir, 'tour.json')} and tour.md`);
  // A failed stop (exit 1) takes precedence. An invalid stop exits 4 after all files are written.
  if (anyFailed) return 1;
  return anyInvalid ? EXIT_INVALID_STOP : 0;
}

// Before a stop, wait while the 1-minute load average is above LOAD_LIMIT. Return the number of waits.
async function waitForLoad() {
  let waits = 0;
  while (os.loadavg()[0] > LOAD_LIMIT && waits < MAX_LOAD_WAITS) {
    console.log(`load ${os.loadavg()[0].toFixed(1)} is above ${LOAD_LIMIT}: waiting ${LOAD_WAIT_MS / 1000} s (wait ${waits + 1} of ${MAX_LOAD_WAITS})`);
    await new Promise((resolve) => setTimeout(resolve, LOAD_WAIT_MS));
    waits += 1;
  }
  return waits;
}

// Exports for mesh-toggle-cost.cjs. The tour itself does not need them.
module.exports = {
  parseArgs,
  loadStops,
  summarize,
  quantile,
  shareAbove,
  stopUrl,
  loadPlaywright,
  setLibraryConfig,
  installCollisionCounter,
  holdKeys,
  releaseKeys,
  validityOf,
  waitForLoad,
  gitFacts,
};

if (require.main === module) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error instanceof CityTourError ? error.message : error);
      process.exitCode = error instanceof CityTourError ? error.exitCode : 1;
    });
}
