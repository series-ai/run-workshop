'use strict';

// CPU profile of the Skyriver avenue start at one quality tier (--tier, default high), on an unminified build.
// It opens the game, waits for the first frame and then for the warm-up. It records a CPU profile of
// the page main thread for the measurement window with the Chrome DevTools Protocol. It counts frames
// in the same window. It writes the raw profile, a JSON summary and a Markdown summary to a new run
// folder under the --out folder.
// The URL and the settings are constants below. --out is required and must lie inside the repository
// of this checkout. Every write must lie inside --out. Set PLAYWRIGHT_MODULE to choose Playwright; when
// it is unset, the module `playwright` is resolved normally. A bad flag or path exits with code 2.
// Usage: node tools/render-evidence/cpu-profile.cjs --out <dir> [--profile-build <dir>] [--tier low|medium|high]
// --profile-build is the folder of the served build that has source maps. Default: the project's
// .plans/skyriver-full-city/evidence/t2d/profile-build.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const frametime = require('./frametime.cjs');

const ROOT = path.resolve(__dirname, '../..');
// Default folder of the served build with source maps. It is relative to the project, never absolute.
const DEFAULT_PROFILE_BUILD = path.join(ROOT, '.plans/skyriver-full-city/evidence/t2d/profile-build');
const PLAYWRIGHT_ENV = 'PLAYWRIGHT_MODULE';
const FLAG_NAMES = ['out', 'profile-build', 'tier'];
const TIERS = ['low', 'medium', 'high'];
const DEFAULT_TIER = 'high';
const PROFILE_ORIGIN = 'http://localhost:4313/';
// The game reads the tier from this URL parameter and keeps it pinned (src/main.ts, resolveInitialTier).
const gameUrl = (tier) => `${PROFILE_ORIGIN}?frametime=1&tier=${tier}`;
const SAMPLING_INTERVAL_US = 200;
const WARMUP_S = 8;
const MEASURE_S = 15;
const BOOT_TIMEOUT_MS = 300000;
const VIEWPORT = { width: 1600, height: 900 };
const TOP_SELF = 40;
const TOP_TOTAL = 25;
const FRAME_BUDGET_MS = 1000 / 60;
const NOT_FUNCTIONS = new Set(['(idle)', '(program)', '(garbage collector)', '(root)']);
const THREE_SHIM_URL_END = 'three/r170/three.min.js';

class CpuProfileError extends Error {
  constructor(exitCode, message) {
    super(message);
    this.exitCode = exitCode;
  }
}

const usage = (message) => new CpuProfileError(2, `CPU_PROFILE_USAGE: ${message}`);

// The repository root of the checkout that holds this tool. Every output must lie inside it.
function repoRoot() {
  try {
    return execFileSync('git', ['-C', __dirname, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
  } catch (error) {
    throw new CpuProfileError(2, `CPU_PROFILE_REPO_ROOT: cannot find the git repository of ${__dirname}: ${error.message}`);
  }
}

// Reads the flags. Returns the resolved --out folder and the profile build folder. Exits 2 for bad input.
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
  if (!('out' in flags)) throw usage('missing required flag --out');
  const outRoot = path.resolve(flags.out);
  const repo = repoRoot();
  if (!outRoot.startsWith(`${repo}${path.sep}`)) {
    throw new CpuProfileError(2, `CPU_PROFILE_PATH_OUTSIDE_REPO: --out ${outRoot} is not inside the repository ${repo}`);
  }
  const profileBuild = flags['profile-build'] === undefined ? DEFAULT_PROFILE_BUILD : path.resolve(flags['profile-build']);
  const tier = flags.tier === undefined ? DEFAULT_TIER : flags.tier;
  if (!TIERS.includes(tier)) throw usage(`flag --tier must be one of ${TIERS.join(', ')}, got "${tier}"`);
  return { outRoot, profileBuild, tier };
}

// Loads Playwright from PLAYWRIGHT_MODULE, or from normal module resolution when that variable is unset.
// A set variable that does not load is an error. The tool does not try the other source.
function loadPlaywright() {
  const configured = process.env[PLAYWRIGHT_ENV];
  const request = configured === undefined ? 'playwright' : configured;
  try {
    const { chromium } = require(request);
    const version = require(`${request}/package.json`).version;
    return { chromium, module: request, version };
  } catch (error) {
    const source = configured === undefined ? 'module "playwright" (normal resolution)' : `PLAYWRIGHT_MODULE=${configured}`;
    throw new CpuProfileError(
      1,
      `CPU_PROFILE_PLAYWRIGHT_MISSING: cannot load Playwright from ${source}. Set PLAYWRIGHT_MODULE to the path of a Playwright package. ${error.message.split('\n')[0]}`,
    );
  }
}

// Every write goes through this check. It prints the path and refuses any path outside the --out folder.
function outputPath(outRoot, file) {
  const resolved = path.resolve(file);
  if (resolved !== outRoot && !resolved.startsWith(`${outRoot}${path.sep}`)) {
    throw new CpuProfileError(2, `CPU_PROFILE_PATH_OUTSIDE_OUT: ${resolved}`);
  }
  console.log(`write: ${resolved}`);
  return resolved;
}

function writeEvidence(outRoot, file, data) {
  fs.writeFileSync(outputPath(outRoot, file), data);
}

function nextRunDir(outRoot) {
  fs.mkdirSync(outputPath(outRoot, outRoot), { recursive: true });
  const used = fs
    .readdirSync(outRoot)
    .map((name) => /^run-(\d+)$/.exec(name))
    .filter((match) => match !== null)
    .map((match) => Number(match[1]));
  const dir = path.join(outRoot, `run-${(used.length === 0 ? 0 : Math.max(...used)) + 1}`);
  fs.mkdirSync(outputPath(outRoot, dir));
  return dir;
}

// The unminified three.js module, wrapped as a classic script that sets window.THREE.
// The wrapper sits on line 1 only, so line numbers in the profile match three.module.js.
function localThreeUnminified() {
  const file = path.join(ROOT, 'node_modules/three/build/three.module.js');
  const source = fs.readFileSync(file, 'utf8');
  const exportStatements = [...source.matchAll(/^export\b/gm)];
  if (exportStatements.length !== 1) {
    throw new Error(`CPU_PROFILE_THREE_FORMAT: ${exportStatements.length} export statements in ${file}`);
  }
  if (/^import\b/m.test(source)) throw new Error(`CPU_PROFILE_THREE_FORMAT: import statement in ${file}`);
  const start = source.lastIndexOf('\nexport {');
  if (start < 0 || start !== exportStatements[0].index - 1) {
    throw new Error(`CPU_PROFILE_THREE_FORMAT: export block not at the end of ${file}`);
  }
  const end = source.indexOf('};', start);
  if (end < 0 || source.slice(end + 2).trim() !== '') {
    throw new Error(`CPU_PROFILE_THREE_FORMAT: text after the export block in ${file}`);
  }
  const names = source
    .slice(start + '\nexport {'.length, end)
    .split(',')
    .map((text) => text.trim())
    .filter((text) => text !== '')
    .map((text) => {
      const match = /^(\S+)\s+as\s+(\S+)$/.exec(text);
      return match ? `${match[2]}:${match[1]}` : `${text}:${text}`;
    });
  return `(function(){${source.slice(0, start)}\nwindow.THREE={${names.join(',')}};})();`;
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

// Runs in the game page. It counts requestAnimationFrame callbacks and resets the game timeline.
function startFrameCount() {
  const app = window.__skyriver;
  window.__profStamps = [];
  window.__profRun = true;
  const tick = () => {
    if (!window.__profRun) return;
    window.__profStamps.push(performance.now());
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  app.timeline.clear();
  const stats = app.stats();
  return { t0: performance.now(), gameFrames: stats.frames, tick: stats.tick };
}

// Runs in the game page. It stops the counter and reads the game timeline for the window.
function stopFrameCount() {
  const app = window.__skyriver;
  window.__profRun = false;
  const timeline = app.timeline.read();
  return {
    stamps: window.__profStamps.slice(),
    gameFrames: app.stats().frames,
    timelineFrames: timeline.frames.map((frame) => frame.totalCpuMs),
    timelineOverwritten: timeline.overwrittenFrames,
    tick: app.stats().tick,
  };
}

function addTo(map, key, frame, microseconds) {
  const entry = map.get(key);
  if (entry !== undefined) {
    entry.us += microseconds;
    return;
  }
  map.set(key, {
    name: frame.functionName || '(anonymous)',
    url: frame.url || '',
    line: frame.lineNumber + 1,
    column: frame.columnNumber + 1,
    us: microseconds,
  });
}

// Self time is the time to the next sample, taken from timeDeltas. The last sample has no next sample, so it adds 0.
// Inclusive time counts each function once per sample, even when it recurs in the stack.
function analyse(profile, frames) {
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const parentOf = new Map();
  for (const node of profile.nodes) {
    for (const child of node.children || []) parentOf.set(child, node.id);
  }
  const keyOf = (frame) => [frame.functionName || '(anonymous)', frame.url || '', frame.lineNumber, frame.columnNumber].join('\u0000');
  const self = new Map();
  const total = new Map();
  let sampledUs = 0;
  let idleUs = 0;
  let programUs = 0;
  let gcUs = 0;
  const { samples, timeDeltas } = profile;
  for (let i = 0; i < samples.length; i += 1) {
    const weight = i + 1 < samples.length ? timeDeltas[i + 1] : 0;
    sampledUs += weight;
    const leaf = byId.get(samples[i]);
    const name = leaf.callFrame.functionName;
    if (name === '(idle)') idleUs += weight;
    else if (name === '(program)') programUs += weight;
    else if (name === '(garbage collector)') gcUs += weight;
    addTo(self, keyOf(leaf.callFrame), leaf.callFrame, weight);
    const seen = new Set();
    let id = samples[i];
    while (id !== undefined) {
      const node = byId.get(id);
      const key = keyOf(node.callFrame);
      if (!seen.has(key) && node.callFrame.functionName !== '(root)') {
        seen.add(key);
        addTo(total, key, node.callFrame, weight);
      }
      id = parentOf.get(id);
    }
  }
  const nonIdleUs = sampledUs - idleUs;
  const rank = (map) =>
    [...map.values()]
      .filter((entry) => !NOT_FUNCTIONS.has(entry.name))
      .sort((a, b) => b.us - a.us);
  const toRow = (entry) => ({
    function: entry.name,
    bundleUrl: entry.url,
    bundleLine: entry.line,
    bundleColumn: entry.column,
    selfMs: entry.us / 1000,
    selfMsPerFrame: entry.us / 1000 / frames,
    totalMsPerFrame: entry.us / 1000 / frames,
    pctOfNonIdle: (entry.us / nonIdleUs) * 100,
  });
  return {
    sampleCount: samples.length,
    averageIntervalUs: sampledUs / Math.max(1, samples.length - 1),
    sampledMs: sampledUs / 1000,
    idleMs: idleUs / 1000,
    nonIdleMs: nonIdleUs / 1000,
    programMs: programUs / 1000,
    gcMs: gcUs / 1000,
    self: rank(self).slice(0, TOP_SELF).map(toRow),
    total: rank(total).slice(0, TOP_TOTAL).map((entry) => {
      const row = toRow(entry);
      return {
        function: row.function,
        bundleUrl: row.bundleUrl,
        bundleLine: row.bundleLine,
        bundleColumn: row.bundleColumn,
        totalMsPerFrame: entry.us / 1000 / frames,
        pctOfNonIdle: row.pctOfNonIdle,
      };
    }),
  };
}

// Maps a bundle position to a source position with the Vite source map. The three.js shim maps by line.
function makeMapper(profileBuild) {
  const { SourceMapConsumer } = require(path.join(ROOT, 'node_modules/source-map-js'));
  const cache = new Map();
  const marker = `${path.sep}games${path.sep}skyriver-demo${path.sep}`;
  return (url, line, column) => {
    if (url.endsWith(THREE_SHIM_URL_END)) {
      return { file: 'node_modules/three/build/three.module.js (shim, same lines)', line, column };
    }
    if (!url.startsWith(PROFILE_ORIGIN)) return null;
    const rel = decodeURIComponent(new URL(url).pathname);
    const mapFile = `${path.join(profileBuild, rel)}.map`;
    if (!fs.existsSync(mapFile)) return null;
    if (!cache.has(mapFile)) {
      cache.set(mapFile, {
        consumer: new SourceMapConsumer(JSON.parse(fs.readFileSync(mapFile, 'utf8'))),
        dir: path.dirname(mapFile),
      });
    }
    const entry = cache.get(mapFile);
    const position = entry.consumer.originalPositionFor({ line, column: Math.max(0, column - 1) });
    if (position.source === null || position.line === null) return null;
    const absolute = path.resolve(entry.dir, position.source);
    const at = absolute.indexOf(marker);
    const shown = at >= 0 ? absolute.slice(at + marker.length) : absolute;
    return { file: shown, line: position.line, column: position.column + 1 };
  };
}

function gitHead(folder) {
  return execFileSync('git', ['-C', folder, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

function quantile(sorted, q) {
  if (sorted.length === 0) return null;
  return sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
}

function stats(values) {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  return { count: sorted.length, p50: quantile(sorted, 0.5), p95: quantile(sorted, 0.95), p99: quantile(sorted, 0.99), max: sorted.length ? sorted[sorted.length - 1] : null };
}

function fmt(value, digits = 2) {
  return Number.isFinite(value) ? value.toFixed(digits) : 'n/a';
}

function summaryMarkdown(doc) {
  const lines = [];
  lines.push(`# CPU profile, run ${doc.run}`, '');
  lines.push(`Build: unminified, source maps on, served from ${doc.url}. Tier pinned at ${doc.tier}, frametime timeline on, GPU timer installed as in the tour tool.`);
  lines.push(`Warm-up ${doc.warmupS} s, profile window ${doc.measureS} s, sampling interval requested ${doc.samplingIntervalUs} µs (measured average ${fmt(doc.profile.averageIntervalUs, 1)} µs).`);
  lines.push(`Load (1 min, 5 min, 15 min): ${doc.loadBefore.map((v) => v.toFixed(2)).join(' / ')} before the window, ${doc.loadAfter.map((v) => v.toFixed(2)).join(' / ')} after it.`, '');
  lines.push('## Totals', '');
  lines.push('| Quantity | Value |', '| --- | --- |');
  lines.push(`| Sampled time (ms) | ${fmt(doc.profile.sampledMs, 1)} |`);
  lines.push(`| Idle time (ms) | ${fmt(doc.profile.idleMs, 1)} |`);
  lines.push(`| Non-idle time (ms) | ${fmt(doc.profile.nonIdleMs, 1)} |`);
  lines.push(`| Program time (ms, browser internal) | ${fmt(doc.profile.programMs, 1)} |`);
  lines.push(`| Garbage collection time (ms) | ${fmt(doc.profile.gcMs, 1)} |`);
  lines.push(`| Frames in the window (rAF callbacks) | ${doc.frames.rafCount} |`);
  lines.push(`| Game frames in the window (stats().frames) | ${doc.frames.gameFrames} |`);
  lines.push(`| Non-idle ms per frame | ${fmt(doc.profile.nonIdleMs / doc.frames.rafCount, 2)} |`, '');
  lines.push('## Cross-check from the same window', '');
  lines.push(`rAF gap (ms): p50 ${fmt(doc.frames.gap.p50)}, p95 ${fmt(doc.frames.gap.p95)}, p99 ${fmt(doc.frames.gap.p99)}, max ${fmt(doc.frames.gap.max)}. Share of gaps above 16.67 ms: ${fmt(doc.frames.shareAbove16_67 * 100, 2)} %.`);
  lines.push(`Game frame CPU (totalCpuMs, timeline): p50 ${fmt(doc.frames.timelineCpu.p50)}, p95 ${fmt(doc.frames.timelineCpu.p95)}, max ${fmt(doc.frames.timelineCpu.max)} over ${doc.frames.timelineCpu.count} frames. Timeline overwritten: ${doc.frames.timelineOverwritten}.`, '');
  lines.push(`Worker threads created during the run: ${doc.workers.length === 0 ? 'none' : doc.workers.join(', ')}. The profile covers the page main thread only.`, '');
  lines.push(`## Top ${TOP_SELF} functions by self time`, '');
  lines.push('| # | Function | Source (mapped) | Self ms | Self ms per frame | % of non-idle |', '| --- | --- | --- | --- | --- | --- |');
  doc.profile.self.forEach((row, index) => {
    lines.push(`| ${index + 1} | \`${row.function}\` | ${row.source} | ${fmt(row.selfMs, 1)} | ${fmt(row.selfMsPerFrame, 3)} | ${fmt(row.pctOfNonIdle, 2)} |`);
  });
  lines.push('', `## Top ${TOP_TOTAL} functions by total (inclusive) time per frame`, '');
  lines.push('| # | Function | Source (mapped) | Total ms per frame | % of non-idle |', '| --- | --- | --- | --- | --- |');
  doc.profile.total.forEach((row, index) => {
    lines.push(`| ${index + 1} | \`${row.function}\` | ${row.source} | ${fmt(row.totalMsPerFrame, 3)} | ${fmt(row.pctOfNonIdle, 2)} |`);
  });
  lines.push('');
  return `${lines.join('\n')}\n`;
}

const boot = async (page) =>
  page
    .waitForFunction(
      () => {
        const alert = document.querySelector('[role="alert"]');
        if (alert && /failed to start/.test(alert.textContent || '')) return { failed: alert.textContent };
        const app = window.__skyriver;
        if (app && app.timeline && app.stats().firstFrameMs !== null) return { ok: true };
        return null;
      },
      null,
      { timeout: BOOT_TIMEOUT_MS, polling: 'raf' },
    )
    .then((handle) => handle.jsonValue())
    .catch((error) => ({ failed: `CPU_PROFILE_NO_FIRST_FRAME: ${error.message}` }));

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pw = loadPlaywright();
  const runDir = nextRunDir(opts.outRoot);
  const { chromium } = pw;
  const shim = localThreeUnminified();
  const shimSha = sha256(shim);
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const toolVersions = {
    node: process.version,
    playwrightModule: pw.module,
    playwright: pw.version,
    chromium: browser.version(),
    vite: require(path.join(ROOT, 'node_modules/vite/package.json')).version,
    three: require(path.join(ROOT, 'node_modules/three/package.json')).version,
    sourceMapJs: require(path.join(ROOT, 'node_modules/source-map-js/package.json')).version,
    host: { platform: os.platform(), release: os.release(), cpus: os.cpus().length },
  };
  const loadBefore = [];
  const loadAfter = [];
  let doc;
  let pageErrors = [];
  try {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    try {
      const page = await context.newPage();
      pageErrors = [];
      const workers = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      page.on('worker', (worker) => workers.push(worker.url()));
      await page.addInitScript(setLibraryConfig);
      await page.route('**/three/r170/three.min.js', (route) =>
        route.fulfill({ status: 200, contentType: 'text/javascript', body: shim }),
      );
      const bootStart = Date.now();
      await page.goto(gameUrl(opts.tier), { waitUntil: 'load', timeout: BOOT_TIMEOUT_MS });
      const bootResult = await boot(page);
      if (bootResult.failed !== undefined) throw new Error(`CPU_PROFILE_BOOT_FAILED: ${bootResult.failed}`);
      const bootWallMs = Date.now() - bootStart;
      await page.evaluate(frametime.installGpuTimer);
      loadBefore.push(...os.loadavg());
      await page.waitForTimeout(WARMUP_S * 1000);

      const cdp = await context.newCDPSession(page);
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: SAMPLING_INTERVAL_US });
      const before = await page.evaluate(startFrameCount);
      await cdp.send('Profiler.start');
      await page.waitForTimeout(MEASURE_S * 1000);
      const t1 = await page.evaluate(() => performance.now());
      const { profile } = await cdp.send('Profiler.stop');
      const after = await page.evaluate(stopFrameCount);
      loadAfter.push(...os.loadavg());
      const screenshot = await page.screenshot({ type: 'png' });
      writeEvidence(opts.outRoot, path.join(runDir, 'profile.cpuprofile'), JSON.stringify(profile));
      writeEvidence(opts.outRoot, path.join(runDir, 'screenshot.png'), screenshot);

      const inWindow = after.stamps.filter((t) => t >= before.t0 && t <= t1);
      const gaps = [];
      for (let i = 1; i < inWindow.length; i += 1) gaps.push(inWindow[i] - inWindow[i - 1]);
      const gapStats = stats(gaps);
      const timelineStats = stats(after.timelineFrames);
      const rafCount = inWindow.length;
      const analysis = analyse(profile, rafCount);
      const mapper = makeMapper(opts.profileBuild);
      const attachSource = (row) => {
        const mapped = mapper(row.bundleUrl, row.bundleLine, row.bundleColumn);
        return { ...row, source: mapped ? `${mapped.file}:${mapped.line}` : `${row.bundleUrl.replace(PROFILE_ORIGIN, '')}:${row.bundleLine}`, mapped };
      };
      doc = {
        schema: 'cpu-profile/1',
        run: path.basename(runDir),
        date: new Date().toISOString(),
        url: gameUrl(opts.tier),
        tier: opts.tier,
        gitHeadOfScriptTree: gitHead(ROOT),
        bootWallMs,
        warmupS: WARMUP_S,
        measureS: MEASURE_S,
        samplingIntervalUs: SAMPLING_INTERVAL_US,
        threeShimSha256: shimSha,
        threeShimNote: 'unminified three.module.js, wrapped as a classic script, lines map to node_modules/three/build/three.module.js',
        toolVersions,
        loadBefore,
        loadAfter,
        pageErrors,
        workers,
        frames: {
          rafCount,
          gameFrames: after.gameFrames - before.gameFrames,
          gap: gapStats,
          shareAbove16_67: gaps.filter((g) => g > FRAME_BUDGET_MS).length / Math.max(1, gaps.length),
          timelineCpu: timelineStats,
          timelineOverwritten: after.timelineOverwritten,
        },
        profile: {
          sampleCount: analysis.sampleCount,
          averageIntervalUs: analysis.averageIntervalUs,
          sampledMs: analysis.sampledMs,
          idleMs: analysis.idleMs,
          nonIdleMs: analysis.nonIdleMs,
          programMs: analysis.programMs,
          gcMs: analysis.gcMs,
          self: analysis.self.map(attachSource),
          total: analysis.total.map(attachSource),
        },
      };
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
  const summaryJson = path.join(runDir, 'summary.json');
  writeEvidence(opts.outRoot, summaryJson, `${JSON.stringify(doc, null, 2)}\n`);
  writeEvidence(opts.outRoot, path.join(runDir, 'summary.md'), summaryMarkdown(doc));
  console.log(`run ${doc.run}: sampled ${fmt(doc.profile.sampledMs, 1)} ms, non-idle ${fmt(doc.profile.nonIdleMs, 1)} ms, rAF frames ${doc.frames.rafCount}`);
  if (pageErrors.length > 0) {
    console.error(`CPU_PROFILE_PAGE_ERROR: ${pageErrors.join(' | ')}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = error instanceof CpuProfileError ? error.exitCode : 1;
});
