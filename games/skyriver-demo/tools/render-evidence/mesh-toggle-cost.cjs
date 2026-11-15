'use strict';

// Frame cost of the district detail mesh (skyriver.city.districtDetail), measured inside one page.
// The mesh is switched on and off in blocks. Neighbouring blocks are compared, so machine load
// between separate boots does not decide the result.
//
// Modes (set by the job):
//   blocks  mesh.visible toggles. The window update runs in both states.
//   window  mesh.visible toggles, and the OFF blocks also skip the window update (a runtime override
//           of the instance method, no source change). This adds the window cost to the OFF gap.
//   worst   the mesh is on for 60 s. Every frame records the window counters and the frame cost.
//
// Usage (the game must serve on the URL, from games/skyriver-demo after npm run build):
//   PLAYWRIGHT_MODULE=/Users/pany/dev/game-bot/node_modules/playwright \
//     node tools/render-evidence/mesh-toggle-cost.cjs --job street-neon-market-ab --url http://localhost:4401/
//   node tools/render-evidence/mesh-toggle-cost.cjs --report
//
// Output paths are fixed in the JOBS table below. Argument values never build an output path.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const frametime = require('./frametime.cjs');
const tour = require('./city-tour.cjs');

const EVIDENCE = '/Users/pany/.t3/worktrees/run-workshop/t3-282ad0b1-c90bb96d1b0bd605/games/skyriver-demo/.plans/skyriver-full-city/evidence/t7p';
const GAME_ROOT = path.resolve(__dirname, '../..');
const STOPS_FILE = path.join(__dirname, 'city-tour.default.json');
const DEFAULT_URL = 'http://localhost:4401/';
const TIER = 'high';
const SIZE = { width: 1600, height: 900 };
const WARMUP_S = 10;
const BLOCK_MS = 5000;
const WORST_MS = 60000;
const DROP_MS = 500;
const BOOT_TIMEOUT_MS = 300000;
const FRAME_BUDGET_MS = 1000 / 60;
const MAX_ATTEMPTS = 2;

// ON and OFF in the order of the method. Pairs are adjacent, disjoint and hold one ON and one OFF.
const BLOCK_PLAN = [true, false, false, true, true, false, false, true, true, false, false, true];
const PAIRS = [[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [10, 11]];
const MEASURES = ['gapP50', 'gapP95', 'cpuP50', 'cpuP95', 'gpuP50', 'gpuP95', 'ddP50', 'ddP95', 'drawCalls', 'activationsKept', 'activeCellsEnd', 'rowsInUseEnd'];

// Each job names one stop and one mode, and one fixed output file under EVIDENCE.
const JOBS = {
  'street-neon-market-ab': { stop: 'street-neon-market', mode: 'blocks', out: 'raw/street-neon-market-ab.json' },
  'street-neon-market-window': { stop: 'street-neon-market', mode: 'window', out: 'raw/street-neon-market-window.json' },
  'street-neon-market-worst': { stop: 'street-neon-market', mode: 'worst', out: 'raw/street-neon-market-worst.json' },
  'street-velvet-terraces-ab': { stop: 'street-velvet-terraces', mode: 'blocks', out: 'raw/street-velvet-terraces-ab.json' },
  'street-velvet-terraces-window': { stop: 'street-velvet-terraces', mode: 'window', out: 'raw/street-velvet-terraces-window.json' },
  'street-foundry-docks-ab': { stop: 'street-foundry-docks', mode: 'blocks', out: 'raw/street-foundry-docks-ab.json' },
  'street-foundry-docks-window': { stop: 'street-foundry-docks', mode: 'window', out: 'raw/street-foundry-docks-window.json' },
  'overview-districts-ab': { stop: 'overview-districts', mode: 'blocks', out: 'raw/overview-districts-ab.json' },
  'overview-districts-window': { stop: 'overview-districts', mode: 'window', out: 'raw/overview-districts-window.json' },
  'overview-districts-worst': { stop: 'overview-districts', mode: 'worst', out: 'raw/overview-districts-worst.json' },
  'avenue-default-ab': { stop: 'avenue-default', mode: 'blocks', out: 'raw/avenue-default-ab.json' },
  'avenue-default-window': { stop: 'avenue-default', mode: 'window', out: 'raw/avenue-default-window.json' },
};

const REPORT_OUT = 't7p-tables.md';

// Every write goes through here. It prints the absolute path and refuses paths outside EVIDENCE.
function safeWrite(file, text) {
  const abs = path.resolve(file);
  if (!abs.startsWith(EVIDENCE + path.sep)) throw new Error(`MT_WRITE_OUTSIDE_EVIDENCE: ${abs}`);
  console.log(`WRITE ${abs}`);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
}

// ---------------------------------------------------------------------------------------------
// Page code. Each function runs in the game page through page.evaluate, so it must not use
// names from this module.
// ---------------------------------------------------------------------------------------------

// Installs the activation counter and the per-frame recorder. The counter wraps the window place()
// method. place() runs once for each cell that becomes active, so the counter is exact.
function mtInstall(arg) {
  const app = window.__skyriver;
  if (!app.timeline.isEnabled()) throw new Error('MT_TIMELINE_OFF');
  const dd = app.scene.districtDetail;
  const win = dd.window;
  if (!dd || !dd.mesh || typeof dd.update !== 'function') throw new Error('MT_NO_MESH');
  if (typeof win.place !== 'function') throw new Error('MT_NO_PLACE_METHOD');
  const renderer = app.scene.renderer;
  const timelineFrames = app.timeline.read().frames;
  const rec = {
    running: true,
    startMs: performance.now(),
    placed: 0,
    stamps: [],
    samples: [],
    frames: [],
    gpu: [],
    gpuSeen: new Set(),
    blocks: [],
    current: null,
    lastFrame: timelineFrames.length > 0 ? timelineFrames[timelineFrames.length - 1].frameIndex : 0,
    perFrame: arg.perFrame === true,
    districtProbe: arg.districtProbe === true,
    origPlace: win.place,
  };
  rec.collect = () => {
    for (const f of app.timeline.read().frames) {
      if (f.frameIndex <= rec.lastFrame) continue;
      rec.frames.push({
        f: f.frameIndex,
        s: f.startMs,
        cpu: f.totalCpuMs,
        dd: f.phaseCosts.districtDetail ?? 0,
        comp: f.composerCostMs,
        raf: f.rafIntervalMs,
      });
      rec.lastFrame = f.frameIndex;
    }
    const gpu = window.__frameGpu.read();
    for (const row of gpu.rows) {
      if (row.startMs < rec.startMs || rec.gpuSeen.has(row.startMs)) continue;
      rec.gpuSeen.add(row.startMs);
      rec.gpu.push({ s: row.startMs, g: row.gpuMs, d: row.disjoint });
    }
    rec.gpuSkipped = gpu.skipped;
    rec.gpuPending = gpu.pending;
  };
  win.place = function countedPlace(i, detail) {
    rec.placed += 1;
    return rec.origPlace.call(this, i, detail);
  };
  const frame = () => {
    if (!rec.running) return;
    const t = performance.now();
    const entry = { t, placed: rec.placed, calls: renderer.info.render.calls };
    if (rec.perFrame) {
      const s0 = performance.now();
      const st = win.stats();
      entry.statsMs = performance.now() - s0;
      entry.active = st.activeCells;
      entry.pending = st.pendingCells;
      entry.rows = st.rowsInUse;
      entry.overflow = st.overflowCells;
    }
    rec.stamps.push(entry);
    const flight = app.renderState()?.current?.flight;
    if (flight) {
      const district = rec.districtProbe ? window.__skyriverDiag.district.fieldArchetypeAt(flight.x, flight.z) : null;
      rec.samples.push({ x: flight.x, y: flight.y, z: flight.z, yaw: flight.yaw, pitch: flight.pitch, speed: flight.speed, district });
    }
    requestAnimationFrame(frame);
  };
  rec.overwrittenStart = app.timeline.read().overwrittenFrames;
  // The timeline ring holds 4096 frames. A 60 s run has about 7200 frames, so the worst mode reads the
  // rings every 500 ms. The block modes read them at each block end, which is well under the ring size.
  if (rec.perFrame) rec.timer = setInterval(rec.collect, 500);
  window.__mtRec = rec;
  requestAnimationFrame(frame);
  return { startMs: rec.startMs, baselineFrame: rec.lastFrame, gpuSupported: window.__frameGpu.read().supported };
}

// Starts a block. Sets the mesh flag, and the update override for a skipped OFF block.
function mtBegin(arg) {
  const rec = window.__mtRec;
  if (!rec) throw new Error('MT_NOT_INSTALLED');
  if (rec.current !== null) throw new Error('MT_BLOCK_ALREADY_OPEN');
  const dd = window.__skyriver.scene.districtDetail;
  dd.mesh.visible = arg.on;
  if (arg.skipUpdate) dd.update = () => {};
  else if (Object.prototype.hasOwnProperty.call(dd, 'update')) delete dd.update;
  const st = dd.window.stats();
  rec.current = {
    index: arg.index,
    on: arg.on,
    skipUpdate: arg.skipUpdate,
    startMs: performance.now(),
    placedStart: rec.placed,
    stampStart: rec.stamps.length,
    meshVisible: dd.mesh.visible,
    updateOverridden: Object.prototype.hasOwnProperty.call(dd, 'update'),
    stateStart: { activeCells: st.activeCells, pendingCells: st.pendingCells, rowsInUse: st.rowsInUse, overflowCells: st.overflowCells },
  };
  return { startMs: rec.current.startMs };
}

// Ends a block. Reads the window counters and the mesh count, and collects the frame and GPU rows.
function mtEnd() {
  const rec = window.__mtRec;
  if (!rec || rec.current === null) throw new Error('MT_NO_OPEN_BLOCK');
  const dd = window.__skyriver.scene.districtDetail;
  const st = dd.window.stats();
  const cur = rec.current;
  cur.endMs = performance.now();
  cur.placedEnd = rec.placed;
  cur.stampEnd = rec.stamps.length;
  cur.meshCountEnd = dd.mesh.count;
  cur.stateEnd = { activeCells: st.activeCells, pendingCells: st.pendingCells, rowsInUse: st.rowsInUse, overflowCells: st.overflowCells };
  rec.blocks.push(cur);
  rec.current = null;
  rec.collect();
  return { endMs: cur.endMs, stamps: rec.stamps.length, frames: rec.frames.length };
}

// Stops the recorder and restores the game objects. Returns the raw record.
function mtFinish() {
  const rec = window.__mtRec;
  if (!rec) throw new Error('MT_NOT_INSTALLED');
  if (rec.current !== null) throw new Error('MT_BLOCK_STILL_OPEN');
  const app = window.__skyriver;
  const dd = app.scene.districtDetail;
  if (rec.timer !== undefined) clearInterval(rec.timer);
  rec.collect();
  rec.running = false;
  delete dd.window.place;
  dd.mesh.visible = true;
  if (Object.prototype.hasOwnProperty.call(dd, 'update')) delete dd.update;
  const counter = window.__tourCollisions;
  const collisions = counter.shield;
  counter.unsubscribe();
  const timeline = app.timeline.read();
  const gpu = window.__frameGpu.read();
  return {
    startMs: rec.startMs,
    endMs: performance.now(),
    placedTotal: rec.placed,
    stamps: rec.stamps,
    frames: rec.frames,
    gpu: rec.gpu,
    gpuSupported: gpu.supported,
    gpuSkipped: gpu.skipped,
    gpuPending: gpu.pending,
    timelineOverwritten: timeline.overwrittenFrames,
    timelineOverwrittenDelta: timeline.overwrittenFrames - rec.overwrittenStart,
    timelineCapacity: timeline.frameCapacity,
    blocks: rec.blocks,
    samples: rec.samples,
    collisions,
    adapter: app.stats().adapter,
  };
}

// ---------------------------------------------------------------------------------------------
// Node code
// ---------------------------------------------------------------------------------------------

function median(values) {
  const sorted = values.filter((v) => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// One row per block. A row uses the frames after the first DROP_MS of the block.
function blockRows(raw, metas) {
  return metas.map((meta, k) => {
    const page = raw.blocks[k];
    if (page.index !== meta.index) throw new Error(`MT_BLOCK_ORDER: ${page.index} vs ${meta.index}`);
    const k0 = meta.startMs + DROP_MS;
    const k1 = meta.endMs;
    const gaps = [];
    const calls = [];
    let activationsKept = 0;
    let activationsDropped = 0;
    const st = raw.stamps;
    for (let i = 1; i < st.length; i += 1) {
      const s = st[i];
      if (s.t < meta.startMs || s.t >= k1) continue;
      const dp = s.placed - st[i - 1].placed;
      if (s.t < k0) {
        activationsDropped += dp;
        continue;
      }
      gaps.push(s.t - st[i - 1].t);
      calls.push(s.calls);
      activationsKept += dp;
    }
    const frames = raw.frames.filter((f) => f.s >= k0 && f.s < k1);
    const gpuMs = raw.gpu.filter((g) => g.s >= k0 && g.s < k1 && g.d !== true && Number.isFinite(g.g)).map((g) => g.g);
    const gap = tour.summarize(gaps);
    const cpu = tour.summarize(frames.map((f) => f.cpu));
    const gpu = tour.summarize(gpuMs);
    const dd = tour.summarize(frames.map((f) => f.dd));
    const drawCalls = tour.summarize(calls);
    return {
      index: meta.index,
      on: meta.on,
      skipUpdate: meta.skipUpdate,
      loadavgStart: meta.loadavgStart,
      blockMs: meta.endMs - meta.startMs,
      keptFrames: gaps.length,
      keptTimelineFrames: frames.length,
      gapP50: gap.p50,
      gapP95: gap.p95,
      gapMax: gap.max,
      cpuP50: cpu.p50,
      cpuP95: cpu.p95,
      cpuMax: cpu.max,
      gpuP50: gpu.p50,
      gpuP95: gpu.p95,
      gpuCount: gpuMs.length,
      ddP50: dd.p50,
      ddP95: dd.p95,
      ddMax: dd.max,
      drawCalls: drawCalls.p50,
      activationsKept,
      activationsDropped,
      activeCellsStart: page.stateStart.activeCells,
      activeCellsEnd: page.stateEnd.activeCells,
      rowsInUseEnd: page.stateEnd.rowsInUse,
      pendingCellsEnd: page.stateEnd.pendingCells,
      overflowCellsEnd: page.stateEnd.overflowCells,
      meshCountEnd: page.meshCountEnd,
      meshVisible: page.meshVisible,
      updateOverridden: page.updateOverridden,
    };
  });
}

// Two-sided 95 % t values, by degrees of freedom. Used for the mean of the pair differences.
const T95 = { 5: 2.571, 29: 2.045 };

function meanSdCi(values) {
  const v = values.filter((x) => x !== null && Number.isFinite(x));
  const n = v.length;
  if (n < 2) return { mean: null, sd: null, ci95: null };
  const mean = v.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const t = T95[n - 1];
  return { mean, sd, ci95: t === undefined ? null : (t * sd) / Math.sqrt(n) };
}

// Medians over the ON and OFF blocks, the difference, the ratio, and the six pair differences.
function onOffSummary(rows) {
  const out = {};
  for (const key of MEASURES) {
    const on = rows.filter((r) => r.on).map((r) => r[key]);
    const off = rows.filter((r) => !r.on).map((r) => r[key]);
    const onMedian = median(on);
    const offMedian = median(off);
    const pairDiffs = PAIRS.map(([a, b]) => {
      const onRow = rows[a].on ? rows[a] : rows[b];
      const offRow = rows[a].on ? rows[b] : rows[a];
      if (onRow[key] === null || offRow[key] === null) return null;
      return onRow[key] - offRow[key];
    });
    const signs = pairDiffs.map((d) => (d === null ? null : Math.sign(d)));
    const signSame = signs.every((s) => s !== null) && (signs.every((s) => s > 0) || signs.every((s) => s < 0));
    const pairStats = meanSdCi(pairDiffs);
    out[key] = {
      onMedian,
      offMedian,
      diff: onMedian === null || offMedian === null ? null : onMedian - offMedian,
      ratio: onMedian === null || offMedian === null || offMedian === 0 ? null : onMedian / offMedian,
      pairDiffs,
      pairDiffMin: pairDiffs.some((d) => d === null) ? null : Math.min(...pairDiffs),
      pairDiffMax: pairDiffs.some((d) => d === null) ? null : Math.max(...pairDiffs),
      pairMean: pairStats.mean,
      pairSd: pairStats.sd,
      pairCi95: pairStats.ci95,
      signSameInAllPairs: signSame,
    };
  }
  return out;
}

function groupSummary(rows) {
  const gaps = rows.map((r) => r.gap);
  const over = rows.filter((r) => r.gap > FRAME_BUDGET_MS);
  const excess = over.map((r) => r.gap - FRAME_BUDGET_MS);
  return {
    frames: rows.length,
    gap: tour.summarize(gaps),
    cpu: tour.summarize(rows.map((r) => r.cpu)),
    dd: tour.summarize(rows.map((r) => r.dd)),
    framesAbove16_67ms: over.length,
    shareAbove16_67ms: rows.length === 0 ? null : over.length / rows.length,
    excessMs: tour.summarize(excess),
  };
}

// Count of frame indexes that the timeline did not return between two collected frames. Zero means
// no frame was lost. The ring overwrite counter is not used for this, because it also counts frames
// that were read before they were overwritten.
function frameIndexMissing(frames) {
  let missing = 0;
  for (let i = 1; i < frames.length; i += 1) missing += frames[i].f - frames[i - 1].f - 1;
  return missing;
}

// The worst-frame analysis for the frames inside the block window [win.start, win.end).
// Each game frame is matched to the first rAF stamp at or after its start. The first stamp of the
// window has no gap of its own, so its frame is not a row.
function worstAnalysis(raw, win) {
  const st = raw.stamps;
  const first = st.findIndex((s) => s.t >= win.start);
  if (first < 0) throw new Error('MT_NO_STAMPS_IN_WINDOW');
  let last = first;
  while (last + 1 < st.length && st[last + 1].t < win.end) last += 1;
  const frames = raw.frames.filter((f) => f.s >= win.start && f.s < win.end);
  const matched = new Map();
  let unmatchedFrames = 0;
  let duplicates = 0;
  let i = first;
  for (const f of frames) {
    while (i <= last && st[i].t < f.s) i += 1;
    if (i > last) {
      unmatchedFrames += 1;
      continue;
    }
    if (matched.has(i)) {
      duplicates += 1;
      continue;
    }
    matched.set(i, f);
    i += 1;
  }
  const rows = [];
  for (let k = first + 1; k <= last; k += 1) {
    const f = matched.get(k) ?? null;
    rows.push({
      k,
      t: st[k].t,
      gap: st[k].t - st[k - 1].t,
      placed: st[k].placed - st[k - 1].placed,
      cpu: f ? f.cpu : null,
      dd: f ? f.dd : null,
      calls: st[k].calls,
      activeDelta: st[k].active - st[k - 1].active,
      active: st[k].active,
      rows: st[k].rows,
      overflow: st[k].overflow,
      statsMs: st[k].statsMs,
    });
  }
  const withFrame = rows.filter((r) => r.cpu !== null);
  // Check every match with a row. A game frame must start after the previous stamp and at or before its
  // own stamp. The first stamp of the window has no row, so a frame matched to it is not checked.
  let badMatches = 0;
  for (const [k, f] of matched) {
    if (k > first && !(f.s > st[k - 1].t && f.s <= st[k].t)) badMatches += 1;
  }
  const act = withFrame.filter((r) => r.placed > 0);
  const notAct = withFrame.filter((r) => r.placed === 0);
  const removedOnly = withFrame.filter((r) => r.placed === 0 && r.activeDelta < 0);
  const unchanged = withFrame.filter((r) => r.placed === 0 && r.activeDelta === 0);
  return {
    windowStartMs: win.start,
    windowEndMs: win.end,
    stampsInWindow: last - first + 1,
    framesInWindow: frames.length,
    rowCount: rows.length,
    matchedFrames: withFrame.length,
    unmatchedFrames,
    badMatches,
    duplicates,
    frameIndexMissingAllRun: frameIndexMissing(raw.frames),
    placementsInWindow: rows.reduce((sum, r) => sum + r.placed, 0),
    framesWithPlacement: rows.filter((r) => r.placed > 0).length,
    activeCellsRiseFrames: rows.filter((r) => r.activeDelta > 0).length,
    activeCellsDropFrames: rows.filter((r) => r.activeDelta < 0).length,
    activationFrames: groupSummary(act),
    noActivationFrames: groupSummary(notAct),
    removedOnlyFrames: groupSummary(removedOnly),
    unchangedFrames: groupSummary(unchanged),
    allFrames: groupSummary(withFrame),
    statsMs: tour.summarize(rows.map((r) => r.statsMs)),
    activeCellsMax: Math.max(...rows.map((r) => r.active)),
    rowsInUseMax: Math.max(...rows.map((r) => r.rows)),
    overflowCellsEnd: rows.length > 0 ? rows[rows.length - 1].overflow : null,
    rows,
  };
}

function argValue(argv, name) {
  const i = argv.indexOf(name);
  if (i < 0) return null;
  const value = argv[i + 1];
  if (value === undefined || value.startsWith('--')) throw new Error(`MT_USAGE: ${name} needs a value`);
  return value;
}

async function runAttempt(browser, job, stop, base, attempt, shim) {
  const url = tour.stopUrl(base, TIER, stop);
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1 });
  const result = {
    attempt,
    url,
    status: 'ok',
    error: null,
    pageErrors: [],
    consoleErrors: [],
    loadavgStart: os.loadavg(),
    loadavgEnd: null,
    boot: null,
    install: null,
  };
  try {
    const page = await context.newPage();
    page.on('pageerror', (error) => result.pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') result.consoleErrors.push(message.text());
    });
    await page.addInitScript(tour.setLibraryConfig);
    await page.route('**/three/r170/three.min.js', (route) =>
      route.fulfill({ status: 200, contentType: 'text/javascript', body: shim }),
    );
    const bootStart = Date.now();
    try {
      await page.goto(url, { waitUntil: 'load', timeout: BOOT_TIMEOUT_MS });
    } catch (error) {
      result.status = 'boot-failed';
      result.error = `MT_NO_PAGE: ${error.message}`;
      return result;
    }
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
      .catch((error) => ({ failed: `MT_NO_FIRST_FRAME: ${error.message}` }));
    if (boot.failed !== undefined) {
      result.status = 'boot-failed';
      result.error = boot.failed;
      return result;
    }
    result.boot = {
      bootWallMs: Date.now() - bootStart,
      firstFrameMs: await page.evaluate(() => window.__skyriver.stats().firstFrameMs),
    };
    await page.evaluate(frametime.installGpuTimer);
    await page.evaluate(tour.installCollisionCounter);
    await tour.holdKeys(page, stop.input);
    await page.waitForTimeout(WARMUP_S * 1000);

    result.install = await page.evaluate(mtInstall, { perFrame: job.mode === 'worst', districtProbe: stop.district !== null });
    const plan = job.mode === 'worst'
      ? [{ index: 0, on: true, skipUpdate: false, ms: WORST_MS }]
      : BLOCK_PLAN.map((on, index) => ({ index, on, skipUpdate: job.mode === 'window' && !on, ms: BLOCK_MS }));
    const metas = [];
    for (const slot of plan) {
      const loadavgStart = os.loadavg()[0];
      const begin = await page.evaluate(mtBegin, { index: slot.index, on: slot.on, skipUpdate: slot.skipUpdate });
      await page.waitForTimeout(slot.ms);
      const end = await page.evaluate(mtEnd);
      metas.push({ index: slot.index, on: slot.on, skipUpdate: slot.skipUpdate, loadavgStart, startMs: begin.startMs, endMs: end.endMs });
      console.log(`  block ${slot.index} ${slot.on ? 'ON ' : 'OFF'}${slot.skipUpdate ? ' (update skipped)' : ''}: ${Math.round(end.endMs - begin.startMs)} ms, stamps ${end.stamps}, frames ${end.frames}`);
    }
    await page.waitForTimeout(400);
    const raw = await page.evaluate(mtFinish);
    result.raw = {
      stamps: raw.stamps,
      frames: raw.frames,
      gpu: raw.gpu,
      blocks: raw.blocks,
      placedTotal: raw.placedTotal,
      gpuSupported: raw.gpuSupported,
      gpuSkipped: raw.gpuSkipped,
      gpuPending: raw.gpuPending,
      timelineOverwritten: raw.timelineOverwritten,
      timelineOverwrittenDelta: raw.timelineOverwrittenDelta,
      timelineCapacity: raw.timelineCapacity,
      adapter: raw.adapter,
      measureStartMs: raw.startMs,
      measureEndMs: raw.endMs,
    };
    result.collisions = raw.collisions;
    result.validity = tour.validityOf(stop, { samples: raw.samples, collisions: raw.collisions });
    result.validity.windowS = { warmup: WARMUP_S, measure: job.mode === 'worst' ? WORST_MS / 1000 : (BLOCK_PLAN.length * BLOCK_MS) / 1000 };
    result.validity.valid = result.validity.invalidReasons.length === 0;
    result.consistency = {
      stamps: raw.stamps.length,
      frames: raw.frames.length,
      frameIndexMissing: frameIndexMissing(raw.frames),
      gpuRows: raw.gpu.length,
      timelineOverwritten: raw.timelineOverwritten,
      timelineOverwrittenDelta: raw.timelineOverwrittenDelta,
    };
    result.blockMeta = metas;
    if (job.mode === 'worst') {
      result.worst = worstAnalysis(result.raw, { start: raw.blocks[0].startMs, end: raw.blocks[0].endMs });
    } else {
      result.blocks = blockRows(result.raw, metas);
      result.summary = onOffSummary(result.blocks);
    }
    result.pageErrorsAtEnd = result.pageErrors.length;
    if (result.pageErrors.length > 0) {
      result.status = 'page-error';
      result.error = result.pageErrors.join(' | ');
    }
    return result;
  } finally {
    result.loadavgEnd = os.loadavg();
    await context.close();
  }
}

async function measureJob(jobKey, base) {
  const job = JOBS[jobKey];
  if (!job) throw new Error(`MT_UNKNOWN_JOB: ${jobKey}`);
  const { stops, sha256 } = tour.loadStops(STOPS_FILE);
  const stop = stops.find((s) => s.name === job.stop);
  if (!stop) throw new Error(`MT_NO_STOP: ${job.stop}`);
  const pw = tour.loadPlaywright();
  const shim = frametime.localThree();
  const browser = await pw.chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const attempts = [];
  const doc = {
    job: jobKey,
    mode: job.mode,
    stop,
    stopsFileSha256: sha256,
    url: tour.stopUrl(base, TIER, stop),
    date: new Date().toISOString(),
    git: tour.gitFacts(GAME_ROOT),
    tools: { node: process.version, playwrightModule: pw.module, playwright: pw.version, chromium: browser.version() },
    host: { platform: os.platform(), release: os.release(), cpus: os.cpus().length },
    constants: { warmupS: WARMUP_S, blockMs: BLOCK_MS, dropMs: DROP_MS, worstMs: WORST_MS, tier: TIER, size: SIZE, blockPlan: BLOCK_PLAN, pairs: PAIRS, frameBudgetMs: FRAME_BUDGET_MS },
  };
  try {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const loadWaits = await tour.waitForLoad();
      console.log(`${jobKey}: attempt ${attempt} start (load ${os.loadavg()[0].toFixed(1)})`);
      const result = await runAttempt(browser, job, stop, base, attempt, shim);
      result.loadWaits = loadWaits;
      attempts.push(result);
      const verdict = result.validity ? (result.validity.valid ? 'valid' : `INVALID (${result.validity.invalidReasons.join('; ')})`) : 'no validity';
      console.log(`${jobKey}: attempt ${attempt} ${result.status}, ${verdict}${result.error ? ` (${result.error})` : ''}`);
      if (result.status !== 'ok' || result.validity.valid) break;
    }
  } finally {
    await browser.close();
  }
  doc.attempts = attempts;
  doc.finalAttempt = attempts.length;
  doc.finalValid = attempts[attempts.length - 1].validity ? attempts[attempts.length - 1].validity.valid : false;
  doc.finalStatus = attempts[attempts.length - 1].status;
  doc.loadavgEnd = os.loadavg();
  const outFile = path.join(EVIDENCE, job.out);
  safeWrite(outFile, `${JSON.stringify(doc, null, 1)}\n`);
  return doc;
}

// ---------------------------------------------------------------------------------------------
// Report. Reads the raw JSON files of the jobs that exist and writes the tables.
// ---------------------------------------------------------------------------------------------

function fmt(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'n/a';
  return value.toFixed(digits);
}

// Null control. Pairs with the same state (OFF-OFF and ON-ON) have no mesh difference. Their spread
// is the noise of the machine at this load. A real mesh cost must stand out from this spread.
const NULL_OFF_PAIRS = [[1, 2], [5, 6], [9, 10]];
const NULL_ON_PAIRS = [[3, 4], [7, 8]];

function nullControlLines(rows) {
  const measures = ['gapP50', 'gapP95', 'cpuP50', 'cpuP95', 'gpuP50', 'gpuP95', 'ddP95'];
  const out = ['Null control (same state pairs, difference = second minus first): OFF-OFF pairs (1,2), (5,6), (9,10) and ON-ON pairs (3,4), (7,8).', '',
    '| Measure | OFF-OFF diffs | ON-ON diffs | ON-OFF pair diffs (6) range |', '|---|---|---|---|'];
  for (const m of measures) {
    const off = NULL_OFF_PAIRS.map(([a, b]) => rows[b][m] - rows[a][m]);
    const on = NULL_ON_PAIRS.map(([a, b]) => rows[b][m] - rows[a][m]);
    const cross = PAIRS_FOR_REPORT.map(([a, b]) => (rows[a].on ? rows[a][m] - rows[b][m] : rows[b][m] - rows[a][m]));
    out.push(`| ${m} | ${off.map((d) => fmt(d)).join(', ')} | ${on.map((d) => fmt(d)).join(', ')} | ${fmt(Math.min(...cross))} to ${fmt(Math.max(...cross))} |`);
  }
  return out;
}

const PAIRS_FOR_REPORT = PAIRS;

// Recomputes the analysis of every raw file from its saved raw arrays. The analysis code is the one
// in this file. A file keeps its raw arrays. Only the summaries and the frame-index check change.
function reanalyseJobs() {
  for (const key of Object.keys(JOBS)) {
    const job = JOBS[key];
    const file = path.join(EVIDENCE, job.out);
    if (!fs.existsSync(file)) continue;
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const attempt of doc.attempts) {
      if (attempt.raw === undefined) continue;
      attempt.consistency = { ...(attempt.consistency || {}), frameIndexMissing: frameIndexMissing(attempt.raw.frames) };
      if (doc.mode === 'worst') {
        attempt.worst = worstAnalysis(attempt.raw, { start: attempt.raw.blocks[0].startMs, end: attempt.raw.blocks[0].endMs });
      } else {
        attempt.blocks = blockRows(attempt.raw, attempt.blockMeta);
        attempt.summary = onOffSummary(attempt.blocks);
      }
    }
    safeWrite(file, `${JSON.stringify(doc, null, 1)}\n`);
  }
}

const REPORT_STOPS = ['street-neon-market', 'street-velvet-terraces', 'street-foundry-docks', 'overview-districts', 'avenue-default'];
const POOLED_MEASURES = ['gapP50', 'gapP95', 'cpuP50', 'cpuP95', 'gpuP50', 'gpuP95', 'ddP95', 'drawCalls'];

function readJob(key) {
  const job = JOBS[key];
  if (!job) return null;
  const file = path.join(EVIDENCE, job.out);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

// Pool of the pair differences over the five stops. Each stop gives six pairs, so the pool has 30.
function pooledLines(kind) {
  const pools = Object.fromEntries(POOLED_MEASURES.map((m) => [m, []]));
  let stops = 0;
  for (const stop of REPORT_STOPS) {
    const doc = readJob(`${stop}-${kind}`);
    if (doc === null) continue;
    const final = doc.attempts[doc.attempts.length - 1];
    if (!final.summary) continue;
    stops += 1;
    for (const m of POOLED_MEASURES) pools[m].push(...final.summary[m].pairDiffs);
  }
  const lines = [`Pooled over ${stops} stops, ${stops * 6} pairs, run ${kind}. Each value is ON minus OFF of one pair.`, '',
    '| Measure | Pair mean | SD | 95 % half-width | Pairs > 0 | Pairs < 0 | Pairs = 0 |', '|---|---|---|---|---|---|---|'];
  for (const m of POOLED_MEASURES) {
    const v = pools[m].filter((x) => x !== null);
    const st = meanSdCi(v);
    lines.push(`| ${m} | ${fmt(st.mean, 3)} | ${fmt(st.sd, 3)} | ${fmt(st.ci95, 3)} | ${v.filter((x) => x > 0).length} | ${v.filter((x) => x < 0).length} | ${v.filter((x) => x === 0).length} |`);
  }
  return lines;
}

// The districtDetail phase from the frame timeline, pooled over the blocks of one state, in the kept frames.
function ddLines(kind) {
  const states = new Map();
  for (const stop of REPORT_STOPS) {
    const doc = readJob(`${stop}-${kind}`);
    if (doc === null) continue;
    const final = doc.attempts[doc.attempts.length - 1];
    for (const meta of final.blockMeta) {
      const label = meta.on ? 'ON' : (meta.skipUpdate ? 'OFF, update skipped' : 'OFF');
      const entry = states.get(label) ?? { dd: [], blocks: 0, activations: 0 };
      const k0 = meta.startMs + DROP_MS;
      for (const f of final.raw.frames) if (f.s >= k0 && f.s < meta.endMs) entry.dd.push(f.dd);
      entry.blocks += 1;
      const row = final.blocks ? final.blocks.find((b) => b.index === meta.index) : null;
      entry.activations += row ? row.activationsKept : 0;
      states.set(label, entry);
    }
  }
  const lines = [`districtDetail phase from the frame timeline, run ${kind}, pooled over the stops. Kept frames only (first 0.5 s of each block dropped).`, '',
    '| Blocks state | Blocks | Frames | DD p50 (ms) | DD p95 (ms) | DD max (ms) | Activations in kept frames |', '|---|---|---|---|---|---|---|'];
  for (const [label, entry] of states) {
    const s = tour.summarize(entry.dd);
    lines.push(`| ${label} | ${entry.blocks} | ${s.count} | ${fmt(s.p50, 3)} | ${fmt(s.p95, 3)} | ${fmt(s.max, 3)} | ${entry.activations} |`);
  }
  return lines;
}

// Run conditions. Load is the 1-minute average from os.loadavg().
function conditionLines() {
  const lines = ['| Job | Attempts | Load waits per attempt | Load at attempt start | Load at attempt end | Block-start loads (min to max) | Boot wall (s) | Final status | Final valid |', '|---|---|---|---|---|---|---|---|---|'];
  for (const key of Object.keys(JOBS)) {
    const doc = readJob(key);
    if (doc === null) continue;
    const waits = doc.attempts.map((a) => a.loadWaits).join(', ');
    const starts = doc.attempts.map((a) => a.loadavgStart[0].toFixed(1)).join(', ');
    const ends = doc.attempts.map((a) => (a.loadavgEnd ? a.loadavgEnd[0].toFixed(1) : 'n/a')).join(', ');
    const blockLoads = doc.attempts.flatMap((a) => (a.blockMeta ? a.blockMeta.map((m) => m.loadavgStart) : []));
    const range = blockLoads.length ? `${Math.min(...blockLoads).toFixed(1)} to ${Math.max(...blockLoads).toFixed(1)}` : 'n/a (worst mode: one block)';
    const boot = doc.attempts.map((a) => (a.boot ? (a.boot.bootWallMs / 1000).toFixed(0) : 'n/a')).join(', ');
    lines.push(`| ${key} | ${doc.attempts.length} | ${waits} | ${starts} | ${ends} | ${range} | ${boot} | ${doc.finalStatus} | ${doc.finalValid} |`);
  }
  return lines;
}

function reportTables() {
  const lines = ['# T7p generated tables', '', 'Written by mesh-toggle-cost.cjs --report. Values are from the raw JSON files.', ''];
  const stopNames = [...new Set(Object.values(JOBS).map((j) => j.stop))];
  for (const stop of stopNames) {
    for (const kind of ['ab', 'window']) {
      const key = `${stop}-${kind === 'ab' ? 'ab' : 'window'}`;
      const job = JOBS[key];
      if (!job) continue;
      const file = path.join(EVIDENCE, job.out);
      if (!fs.existsSync(file)) {
        lines.push(`## ${stop} (${kind}): no file`, '');
        continue;
      }
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      const final = doc.attempts[doc.attempts.length - 1];
      lines.push(`## ${stop}, run ${kind}`, '');
      lines.push(`Status ${doc.finalStatus}, valid ${doc.finalValid}, attempts ${doc.attempts.length}, input ${doc.stop.input}, district ${doc.stop.district}, collisions ${final.collisions}.`, '');
      if (!final.summary) continue;
      lines.push('| Measure | ON median | OFF median | ON - OFF | ON / OFF | pair mean | pair mean ± 95 % | pair min | pair max | sign same in 6 pairs |');
      lines.push('|---|---|---|---|---|---|---|---|---|---|');
      for (const m of MEASURES) {
        const s = final.summary[m];
        lines.push(`| ${m} | ${fmt(s.onMedian)} | ${fmt(s.offMedian)} | ${fmt(s.diff)} | ${fmt(s.ratio, 3)} | ${fmt(s.pairMean)} | ${fmt(s.pairCi95)} | ${fmt(s.pairDiffMin)} | ${fmt(s.pairDiffMax)} | ${s.signSameInAllPairs} |`);
      }
      lines.push('');
      lines.push(...nullControlLines(final.blocks));
      lines.push('');
      lines.push('| Block | State | Frames | Gap p50 | Gap p95 | CPU p50 | CPU p95 | GPU p50 | GPU p95 | DD p50 | DD p95 | Draw calls | Activations | Active cells | Rows | Load 1 min |');
      lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
      for (const b of final.blocks) {
        const state = `${b.on ? 'ON' : 'OFF'}${b.skipUpdate ? ' skip' : ''}`;
        lines.push(`| ${b.index} | ${state} | ${b.keptFrames} | ${fmt(b.gapP50)} | ${fmt(b.gapP95)} | ${fmt(b.cpuP50)} | ${fmt(b.cpuP95)} | ${fmt(b.gpuP50)} | ${fmt(b.gpuP95)} | ${fmt(b.ddP50, 3)} | ${fmt(b.ddP95, 3)} | ${fmt(b.drawCalls, 0)} | ${b.activationsKept} (+${b.activationsDropped} dropped) | ${b.activeCellsEnd} | ${b.rowsInUseEnd} | ${fmt(b.loadavgStart, 1)} |`);
      }
      lines.push('');
    }
    const worstJob = JOBS[`${stop}-worst`];
    if (worstJob && fs.existsSync(path.join(EVIDENCE, worstJob.out))) {
      const doc = JSON.parse(fs.readFileSync(path.join(EVIDENCE, worstJob.out), 'utf8'));
      const w = doc.attempts[doc.attempts.length - 1].worst;
      lines.push(`## ${stop}, worst frame (mesh on, 60 s)`, '');
      lines.push(`Block window ${fmt(w.windowStartMs, 1)} to ${fmt(w.windowEndMs, 1)} ms: ${w.rowCount} frame rows, matched to timeline ${w.matchedFrames}, unmatched ${w.unmatchedFrames}, duplicates ${w.duplicates}, matches outside their stamp interval ${w.badMatches}, frame indexes missing in the whole run ${w.frameIndexMissingAllRun}. Placements ${w.placementsInWindow} in ${w.framesWithPlacement} frames. Active cells rise on ${w.activeCellsRiseFrames} frames, drop on ${w.activeCellsDropFrames}.`, '');
      lines.push('| Group | Frames | Gap p50 | Gap p95 | Gap max | CPU p50 | CPU p95 | CPU max | DD p50 | DD p95 | DD max | Frames > 16.67 ms | Share > 16.67 | Excess p50 / max (ms) |');
      lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
      for (const [label, g] of [['cell activated', w.activationFrames], ['no cell activated', w.noActivationFrames], ['  of which cell removed only', w.removedOnlyFrames], ['  of which no change', w.unchangedFrames], ['all frames', w.allFrames]]) {
        lines.push(`| ${label} | ${g.frames} | ${fmt(g.gap.p50)} | ${fmt(g.gap.p95)} | ${fmt(g.gap.max)} | ${fmt(g.cpu.p50)} | ${fmt(g.cpu.p95)} | ${fmt(g.cpu.max)} | ${fmt(g.dd.p50, 3)} | ${fmt(g.dd.p95, 3)} | ${fmt(g.dd.max, 3)} | ${g.framesAbove16_67ms} | ${fmt(g.shareAbove16_67ms, 4)} | ${fmt(g.excessMs.p50)} / ${fmt(g.excessMs.max)} |`);
      }
      lines.push('');
      lines.push(`Window stats() cost per frame: p50 ${fmt(w.statsMs.p50, 3)} ms, p95 ${fmt(w.statsMs.p95, 3)} ms, max ${fmt(w.statsMs.max, 3)} ms. Active cells max ${w.activeCellsMax}, rows max ${w.rowsInUseMax}, overflow cells at end ${w.overflowCellsEnd}.`, '');
    }
  }
  lines.push('## Pooled pair differences, run ab', '', ...pooledLines('ab'), '');
  lines.push('## Pooled pair differences, run window', '', ...pooledLines('window'), '');
  lines.push('## districtDetail phase, run ab', '', ...ddLines('ab'), '');
  lines.push('## districtDetail phase, run window', '', ...ddLines('window'), '');
  lines.push('## Run conditions', '', ...conditionLines(), '');
  safeWrite(path.join(EVIDENCE, REPORT_OUT), `${lines.join('\n')}\n`);
}

async function main(argv) {
  if (argv.includes('--report')) {
    reanalyseJobs();
    reportTables();
    return 0;
  }
  const jobKey = argValue(argv, '--job');
  if (jobKey === null) throw new Error('MT_USAGE: --job <key> or --report');
  const base = argValue(argv, '--url') || DEFAULT_URL;
  const doc = await measureJob(jobKey, base);
  const final = doc.attempts[doc.attempts.length - 1];
  console.log(`${jobKey}: final ${final.status}, valid ${doc.finalValid}`);
  return doc.finalStatus === 'ok' ? 0 : 1;
}

module.exports = { median, blockRows, onOffSummary, worstAnalysis, BLOCK_PLAN, PAIRS };

if (require.main === module) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
