'use strict';

// City view harness for Skyriver. It opens the game once for each run.
// Then it renders a frozen frame for each named camera view.
// Usage, flags and the views file format are in city-views.README.md.
// The script does not start or stop a server. The caller gives the base URL.

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');

const FLAG_NAMES = ['url', 'views', 'out', 'tier', 'interiors', 'size', 'only', 'tick'];
const REQUIRED_FLAGS = ['url', 'views', 'out'];
const TIERS = ['high', 'medium', 'low', 'auto'];
const INTERIOR_MODES = ['on', 'off', 'both'];
const VIEW_FIELDS = ['name', 'position', 'target', 'note'];
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;
const FIRST_FRAME_TIMEOUT_MS = 240000;
const CROP_PX = 400;
// 8 on the 0-255 scale. A picture with more than 99.5 % of such pixels is black.
const DARK_LUMA = 8;
const MAX_DARK_SHARE = 0.995;
const HUD_HIDE_CSS = 'body *{visibility:hidden !important} canvas{visibility:visible !important}';

class CityViewsError extends Error {
  constructor(exitCode, message) {
    super(message);
    this.exitCode = exitCode;
  }
}

const usage = (message) => new CityViewsError(2, `CITY_VIEWS_USAGE: ${message}`);
const runError = (code, message) => new CityViewsError(1, `${code}: ${message}`);
const badView = (label, field, detail) =>
  new CityViewsError(3, `CITY_VIEWS_BAD_VIEW: ${label}: ${field}${detail ? ` ${detail}` : ''}`);

// --tick N pins the simulation to tick N before any view is taken. Without it, the tick is
// whatever the live game has reached when the run suspends, which depends on wall-clock time.
function parseTickFlag(value) {
  if (!/^(0|[1-9][0-9]{0,6})$/.test(value)) throw usage(`--tick must be a whole number, got "${value}"`);
  return Number(value);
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

  const opts = {
    url: flags.url,
    views: flags.views,
    out: flags.out,
    tier: flags.tier ?? 'high',
    interiors: flags.interiors ?? 'on',
    size: flags.size ?? '1600x900',
    only: flags.only ?? null,
    tick: flags.tick === undefined ? null : parseTickFlag(flags.tick),
  };

  let parsedUrl;
  try {
    parsedUrl = new URL(opts.url);
  } catch {
    throw usage(`--url is not a URL: ${opts.url}`);
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw usage(`--url must use http or https: ${opts.url}`);
  }
  if (!TIERS.includes(opts.tier)) throw usage(`--tier must be one of ${TIERS.join(', ')}`);
  if (!INTERIOR_MODES.includes(opts.interiors)) {
    throw usage(`--interiors must be one of ${INTERIOR_MODES.join(', ')}`);
  }
  const size = /^([1-9][0-9]{2,4})x([1-9][0-9]{2,4})$/.exec(opts.size);
  if (!size) throw usage(`--size must look like 1600x900, got "${opts.size}"`);
  opts.width = Number(size[1]);
  opts.height = Number(size[2]);
  if (opts.only !== null) {
    opts.only = opts.only.split(',').map((name) => name.trim());
    if (opts.only.some((name) => name === '')) throw usage('--only has an empty name');
  }
  return opts;
}

function checkVector(label, field, value) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw badView(label, field, 'must be an array of 3 numbers');
  }
  value.forEach((component, axis) => {
    if (typeof component !== 'number' || !Number.isFinite(component)) {
      throw badView(label, field, `[${axis}] must be a finite number, got ${String(component)}`);
    }
  });
  return value.slice();
}

function checkView(view, index, names) {
  if (typeof view !== 'object' || view === null || Array.isArray(view)) {
    throw new CityViewsError(3, `CITY_VIEWS_BAD_VIEW: #${index}: a view must be an object`);
  }
  const label = typeof view.name === 'string' ? view.name : `#${index}`;
  for (const field of VIEW_FIELDS) {
    if (!(field in view)) throw badView(label, field, 'is missing');
  }
  for (const field of Object.keys(view)) {
    if (!VIEW_FIELDS.includes(field)) throw badView(label, field, 'is not a known field');
  }
  if (typeof view.name !== 'string' || !NAME_PATTERN.test(view.name)) {
    throw badView(label, 'name', `must match ${NAME_PATTERN}`);
  }
  if (names.has(view.name)) throw badView(label, 'name', 'is used by another view');
  names.add(view.name);
  if (typeof view.note !== 'string') throw badView(label, 'note', 'must be a string');
  const position = checkVector(label, 'position', view.position);
  const target = checkVector(label, 'target', view.target);
  if (position.every((value, axis) => value === target[axis])) {
    throw badView(label, 'target', 'equals position');
  }
  return { name: view.name, position, target, note: view.note };
}

function loadViews(file) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new CityViewsError(3, `CITY_VIEWS_BAD_FILE: ${file}: ${error.message}`);
  }
  if (!Array.isArray(data) || data.length === 0) {
    throw new CityViewsError(3, `CITY_VIEWS_BAD_FILE: ${file}: top level must be a non-empty array`);
  }
  const names = new Set();
  return data.map((view, index) => checkView(view, index, names));
}

function selectViews(views, only) {
  if (only === null) return views;
  const known = new Set(views.map((view) => view.name));
  for (const name of only) {
    if (!known.has(name)) {
      throw usage(`--only names an unknown view "${name}". Known: ${[...known].join(', ')}`);
    }
  }
  return views.filter((view) => only.includes(view.name));
}

function gameUrl(base, tier) {
  const url = new URL(base);
  if (tier !== 'auto') url.searchParams.set('tier', tier);
  return url.toString();
}

function pictureFile(name, state) {
  return state === 'on' ? `${name}.png` : `${name}.interiors-off.png`;
}

// Git facts for the folder that holds this script. Git errors stop the run.
function readGitInfo(folder) {
  const git = (args) => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8' });
  return {
    folder,
    head: git(['rev-parse', 'HEAD']).trim(),
    dirtyEntries: git(['status', '--short']).split('\n').filter((line) => line !== '').length,
  };
}

function playwrightVersion(moduleName) {
  try {
    return require(`${moduleName}/package.json`).version;
  } catch {
    return null;
  }
}

// Runs in the game page. Places the camera and renders one frozen frame.
function placeCameraAndRender(view) {
  const app = window.__skyriver;
  const camera = app.scene.camera;
  camera.position.set(view.position[0], view.position[1], view.position[2]);
  camera.lookAt(view.target[0], view.target[1], view.target[2]);
  camera.updateMatrixWorld(true);
  const state = app.renderState();
  if (!state) throw new Error('CITY_VIEWS_NO_RENDER_STATE');
  const tick = state.current.tick;
  // T7u: settle the district detail window for this camera before the frame is rendered. Each pass is one
  // window update with the same camera, as a frame would be, but with no render, so the volume history is not
  // touched. The first pass always runs: the window learns the new camera only in an update. A window that
  // never settles (a pending cell that does not fit blocks it) stops with a named error.
  const detailSettle = { updates: 0 };
  do {
    // The bound is a literal: this function runs in the page, where no module constant is visible.
    if (detailSettle.updates >= 5000) {
      throw new Error(`CITY_VIEWS_DETAIL_NOT_SETTLED: ${view.name}: 5000 window updates left ${app.stats().districtDetail.pendingCells} cells pending`);
    }
    app.scene.districtDetail.update(camera.position.x, camera.position.z);
    detailSettle.updates += 1;
  } while (app.stats().districtDetail.pendingCells > 0);
  const detail = app.stats().districtDetail;
  window.__skyriverDiag.volume.renderFrozen(tick, 0);
  const Vec = camera.position.constructor;
  const inView = new Vec(view.target[0], view.target[1], view.target[2]).applyMatrix4(camera.matrixWorldInverse);
  const ndc = inView.clone().applyMatrix4(camera.projectionMatrix);
  const stats = app.stats();
  return {
    camera: camera.position.toArray(),
    tick,
    viewDepthM: -inView.z,
    projectedPx: [((ndc.x + 1) / 2) * innerWidth, ((1 - ndc.y) / 2) * innerHeight],
    stats: { tier: stats.tier, drawCalls: stats.drawCalls, drawCallBudget: stats.drawCallBudget },
    detailWindow: {
      activeCells: detail.activeCells,
      pendingCells: detail.pendingCells,
      rowsInUse: detail.rowsInUse,
      overflowRows: detail.overflowRows,
      overflowCells: detail.overflowCells,
      radiusM: detail.radiusM,
      density: detail.density,
      capacity: detail.capacity,
      settleUpdates: detailSettle.updates,
    },
  };
}

// Runs in the game page. Stops the live sim and steps it to the target tick. It uses the game's
// own pause and single-step calls, so the state at the target tick comes from the seed alone.
function pinSimulationTick(target) {
  const app = window.__skyriver;
  const startState = app.renderState();
  if (!startState) throw new Error('CITY_VIEWS_NO_RENDER_STATE');
  const from = startState.current.tick;
  if (from > target) {
    throw new Error(`CITY_VIEWS_TICK_BEHIND: the sim is at tick ${from}, past the requested tick ${target}`);
  }
  if (app.togglePause() !== true) throw new Error('CITY_VIEWS_PAUSE_FAILED: the game did not enter user pause');
  app.stepTick(target - from);
  const endState = app.renderState();
  if (!endState) throw new Error('CITY_VIEWS_NO_RENDER_STATE');
  const to = endState.current.tick;
  if (to !== target) throw new Error(`CITY_VIEWS_TICK_MISS: stepped to tick ${to}, expected ${target}`);
  return { from, to };
}

// Runs in the analysis page. It decodes PNG data URLs with a canvas, so no image library is needed.
async function analysePictures(payload) {
  const decode = async (dataUrl) => {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  };

  const images = [];
  const pictures = [];
  for (const dataUrl of payload.pictures) {
    const data = await decode(dataUrl);
    images.push(data);
    const px = data.data;
    const count = data.width * data.height;
    let lumaSum = 0;
    let dark = 0;
    for (let i = 0; i < px.length; i += 4) {
      const luma = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
      lumaSum += luma;
      if (luma < payload.darkLuma) dark += 1;
    }
    pictures.push({ width: data.width, height: data.height, meanLuma: lumaSum / count, darkShare: dark / count });
  }

  // Mean absolute difference over R, G and B, on the 0-255 scale.
  const meanAbs = (a, b, width, x0, y0, w, h) => {
    let sum = 0;
    for (let y = y0; y < y0 + h; y += 1) {
      for (let x = x0; x < x0 + w; x += 1) {
        const i = (y * width + x) * 4;
        sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      }
    }
    return sum / (w * h * 3);
  };
  const diffs = payload.pairs.map(([p, q]) => {
    const a = images[p].data;
    const b = images[q].data;
    const width = images[p].width;
    const height = images[p].height;
    if (images[q].width !== width || images[q].height !== height) {
      throw new Error('CITY_VIEWS_SIZE_MISMATCH');
    }
    const crop = Math.min(payload.cropPx, width, height);
    const x0 = Math.floor((width - crop) / 2);
    const y0 = Math.floor((height - crop) / 2);
    return {
      full: meanAbs(a, b, width, 0, 0, width, height),
      centre: meanAbs(a, b, width, x0, y0, crop, crop),
      cropPx: crop,
    };
  });
  return { pictures, diffs };
}

function assertNoPageErrors(errors) {
  if (errors.length > 0) throw runError('CITY_VIEWS_PAGE_ERROR', errors.join(' | '));
}

function appendRun(outDir, run) {
  const file = path.join(outDir, 'views.json');
  let doc = { runs: [] };
  if (fs.existsSync(file)) {
    try {
      doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw runError('CITY_VIEWS_BAD_LOG', `${file} is not valid JSON, move it aside: ${error.message}`);
    }
    if (!Array.isArray(doc.runs)) throw runError('CITY_VIEWS_BAD_LOG', `${file} has no runs array`);
  }
  doc.runs.push(run);
  fs.writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
}

async function captureViews(browser, opts, views, run, tierDir) {
  const states = opts.interiors === 'both' ? ['on', 'off'] : [opts.interiors];
  const page = await browser.newPage({ viewport: { width: opts.width, height: opts.height } });
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') run.consoleErrors.push(message.text());
  });

  const url = gameUrl(opts.url, opts.tier);
  run.url = url;
  try {
    await page.goto(url, { waitUntil: 'load' });
  } catch (error) {
    throw runError('CITY_VIEWS_NO_PAGE', `cannot load ${url}: ${error.message}`);
  }
  await page
    .waitForFunction(() => window.__skyriver && window.__skyriver.stats().firstFrameMs !== null, null, {
      timeout: FIRST_FRAME_TIMEOUT_MS,
      polling: 1000,
    })
    .catch((error) => {
      throw runError('CITY_VIEWS_NO_FIRST_FRAME', `no first frame at ${url} within ${FIRST_FRAME_TIMEOUT_MS / 1000} s: ${error.message}`);
    });
  assertNoPageErrors(pageErrors);

  if (opts.tick !== null) {
    const pinned = await page.evaluate(pinSimulationTick, opts.tick);
    assertNoPageErrors(pageErrors);
    console.log(`pinned sim tick ${pinned.from} -> ${pinned.to}`);
  }
  await page.evaluate(() => window.__skyriver.suspend());
  await page.addStyleTag({ content: HUD_HIDE_CSS });
  const settle = () =>
    page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));

  // Capture every view for each interior state. The interior toggle changes once per state.
  const captured = new Map();
  for (const state of states) {
    await page.evaluate((on) => window.__skyriver.scene.setInteriorsAllowed(on), state === 'on');
    for (const view of views) {
      const placed = await page.evaluate(placeCameraAndRender, view);
      assertNoPageErrors(pageErrors);
      if (placed.viewDepthM <= 0) {
        throw runError('CITY_VIEWS_BAD_POSE', `${view.name}: the target is not in front of the camera`);
      }
      if (opts.tick !== null && placed.tick !== opts.tick) {
        throw runError('CITY_VIEWS_TICK_DRIFT', `${view.name}: rendered tick ${placed.tick}, expected ${opts.tick}`);
      }
      await settle();
      const png = await page.screenshot({ type: 'png' });
      const file = pictureFile(view.name, state);
      fs.writeFileSync(path.join(tierDir, file), png);
      captured.set(`${state}:${view.name}`, { png, file, placed });
      console.log(`captured ${opts.tier}/${file} (${state})`);
    }
  }
  assertNoPageErrors(pageErrors);
  await page.close();

  // Analyse each view in a second page, so the game page stays untouched.
  const analysis = await browser.newPage();
  await analysis.setContent('<!doctype html><title>analysis</title>');
  const seen = new Map(states.map((state) => [state, new Map()]));
  for (const view of views) {
    const entries = states.map((state) => ({ state, ...captured.get(`${state}:${view.name}`) }));
    const dataUrls = entries.map((entry) => `data:image/png;base64,${entry.png.toString('base64')}`);
    const pairs = states.length === 2 ? [[0, 1]] : [];
    const result = await analysis.evaluate(analysePictures, {
      pictures: dataUrls,
      pairs,
      darkLuma: DARK_LUMA,
      cropPx: CROP_PX,
    });

    const pictures = entries.map((entry, index) => {
      const sha256 = createHash('sha256').update(entry.png).digest('hex');
      const stats = result.pictures[index];
      if (stats.darkShare > MAX_DARK_SHARE) {
        throw runError('CITY_VIEWS_BLACK_FRAME', `${view.name} (${entry.state}): dark share ${stats.darkShare.toFixed(4)} is above ${MAX_DARK_SHARE}`);
      }
      const earlier = seen.get(entry.state).get(sha256);
      if (earlier !== undefined) {
        throw runError('CITY_VIEWS_IDENTICAL_FRAMES', `${view.name} and ${earlier} (${entry.state}) are byte-identical. The camera placement did not take effect.`);
      }
      seen.get(entry.state).set(sha256, view.name);
      return {
        interiors: entry.state,
        file: entry.file,
        sha256,
        bytes: entry.png.length,
        width: stats.width,
        height: stats.height,
        meanLuma: round(stats.meanLuma),
        darkShare: round(stats.darkShare, 6),
        stats: entry.placed.stats,
        detailWindow: entry.placed.detailWindow,
      };
    });

    run.views.push({
      name: view.name,
      note: view.note,
      tier: opts.tier,
      requested: { position: view.position, target: view.target },
      placed: { camera: entries[0].placed.camera, tick: entries[0].placed.tick, viewDepthM: round(entries[0].placed.viewDepthM), projectedPx: entries[0].placed.projectedPx.map((v) => round(v)) },
      pictures,
      diff: pairs.length === 1 ? { fullFrameMad: round(result.diffs[0].full), centreCropMad: round(result.diffs[0].centre), cropPx: result.diffs[0].cropPx } : null,
    });
  }
  await analysis.close();
}

function round(value, digits = 4) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const views = selectViews(loadViews(opts.views), opts.only);
  const git = readGitInfo(__dirname);
  const playwrightName = process.env.PLAYWRIGHT_MODULE || 'playwright';
  let playwright;
  try {
    playwright = require(playwrightName);
  } catch (error) {
    throw runError('CITY_VIEWS_NO_PLAYWRIGHT', `cannot load ${playwrightName}: ${error.message}`);
  }

  const outDir = path.resolve(opts.out);
  const tierDir = path.join(outDir, opts.tier);
  fs.mkdirSync(tierDir, { recursive: true });
  const run = {
    status: 'fail',
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    url: null,
    tier: opts.tier,
    interiors: opts.interiors,
    size: `${opts.width}x${opts.height}`,
    only: opts.only,
    tick: opts.tick,
    viewsFile: path.resolve(opts.views),
    tools: { node: process.version, playwright: playwrightVersion(playwrightName), chromium: null, script: 'city-views.cjs' },
    git,
    pageErrors: [],
    consoleErrors: [],
    views: [],
  };

  let browser = null;
  try {
    browser = await playwright.chromium.launch({
      headless: true,
      args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
    });
    run.tools.chromium = browser.version();
    await captureViews(browser, opts, views, run, tierDir);
    run.status = 'pass';
  } catch (error) {
    run.error = error.message;
    throw error;
  } finally {
    if (browser !== null) {
      await browser.close().catch((error) => {
        console.error(`CITY_VIEWS_CLOSE: ${error.message}`);
        process.exitCode = 1;
      });
    }
    run.finishedAt = new Date().toISOString();
    appendRun(outDir, run);
  }
  console.log(`PASS ${run.views.length} views written to ${tierDir}`);
}

// Exports for other evidence probes. They reuse the same boot, tick pin, camera and analysis code.
// Requiring this file runs nothing. The CLI still runs main() when this file is the entry point.
module.exports = {
  HUD_HIDE_CSS,
  FIRST_FRAME_TIMEOUT_MS,
  CROP_PX,
  DARK_LUMA,
  parseArgs,
  loadViews,
  selectViews,
  gameUrl,
  pictureFile,
  placeCameraAndRender,
  pinSimulationTick,
  analysePictures,
  round,
};

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = error instanceof CityViewsError ? error.exitCode : 1;
  });
}
