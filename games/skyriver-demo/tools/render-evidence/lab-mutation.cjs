'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { observeLab, measureFrozenFps } = require('./lab-observe.cjs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { assertLab, labFailures, oldPerformancePredicate, LIMITS } = require('./lab-gates.cjs');

const mutations = [
  { name: 'clear-scene', intended: 'SKYRIVER_LAB_DRAW_FLOOR' },
  { name: 'zero-emissive', intended: 'SKYRIVER_LAB_LIT_WINDOW_FLOOR' },
  { name: 'detach-sign', intended: 'SKYRIVER_LAB_SIGNS_FLOOR' },
  { name: 'shrink-world', intended: 'SKYRIVER_LAB_WORLD_FOOTPRINT' },
  { name: 'strand-hull-subset', intended: 'SKYRIVER_LAB_HULL_ALLOCATION' },
];

async function inject(page, name) {
  return page.evaluate(name => {
    const app = window.__skyriver, scene = app.scene.scene;
    app.suspend();
    const restore = [];
    if (name === 'clear-scene') {
      const children = [...scene.children]; scene.clear(); restore.push(() => scene.add(...children));
    } else if (name === 'zero-emissive') {
      const tower = scene.getObjectByName('skyriver.city.towers'), mask = tower.geometry.getAttribute('aEmissionAllowed');
      const old = mask.array.slice(); mask.array.fill(0); mask.needsUpdate = true;
      restore.push(() => { mask.array.set(old); mask.needsUpdate = true; });
      scene.traverse(object => {
        if (!object.material) return;
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) for (const key of ['uInteriorStrength', 'uEmissive', 'uIntensity']) {
          const uniform = material.uniforms?.[key];
          if (!uniform || typeof uniform.value !== 'number') continue;
          const value = uniform.value; uniform.value = 0; restore.push(() => { uniform.value = value; });
        }
      });
    } else if (name === 'detach-sign') {
      const sign = scene.getObjectByName('skyriver.city.signs'), parent = sign.parent;
      parent.remove(sign); restore.push(() => parent.add(sign));
    } else if (name === 'shrink-world') {
      const group = app.scene.city.group, scale = group.scale.clone(); group.scale.setScalar(.05); restore.push(() => group.scale.copy(scale));
    } else if (name === 'strand-hull-subset') {
      // Remove only one active archetype draw prefix. Keep other admitted hulls intact.
      const hull = app.traffic.objects.filter(object => object.isInstancedMesh && object.count > 0).sort((a, b) => a.count - b.count)[0];
      if (!hull) throw new Error('SKYRIVER_LAB_MUTATION_NO_ACTIVE_HULL');
      const count = hull.count; hull.count = 0; restore.push(() => { hull.count = count; });
      window.__labMutationDetail = { mesh: hull.name, strandedDrawSlots: count };
    } else throw new Error('SKYRIVER_LAB_MUTATION_UNKNOWN');
    window.__labRestore = () => { for (const action of restore.reverse()) action(); delete window.__labRestore; };
    return window.__labMutationDetail ?? { name };
  }, name);
}

async function runStateChecks() {
  const cwd = path.resolve(__dirname, '../..');
  const result = await promisify(execFile)(process.execPath, [path.join(cwd, 'node_modules/vitest/vitest.mjs'), 'run',
    'tests/labTrafficState.test.ts', 'tests/r37SignMounts.test.ts', 'tests/labMeta.test.ts', '-t',
    'lab traffic state mutations|full physical sign gate|lab relational assertion discovery'],
    { cwd, maxBuffer: 4 * 1024 * 1024, timeout: 360000, env: { ...process.env, NO_COLOR: '1' } });
  const output = result.stdout + result.stderr;
  const matrix = [...output.matchAll(/LAB MUTATION ([^:\n]+): before=(GREEN|RED) after=(GREEN|RED)/g)].map(match => ({ family: match[1], mutation: match[1], before: match[2], after: match[3], source: 'Real Node state test assertions', expectedFailureDetected: match[3] === 'RED' }));
  const required = ['band/hull', 'band/hull-twin', 'band/twin-impostor', 'band/takeover', 'band/far', 'impostor-only-upload',
    'stranded-subset-allocation', 'zero-volume-hull', 'tier-drop-mid-admission', 'coverage-for-rejected-car-inside-box',
    'detach-physical-sign', 'break-physical-mount', 'clear-physical-signs'];
  for (const name of required) if (!matrix.some(row => row.mutation === name && row.expectedFailureDetected)) throw new Error('SKYRIVER_LAB_STATE_MUTATION_MISSING: ' + name);
  const scanner = require('./lab-meta.cjs');
  const meta = scanner.scanFiles(path.join(cwd, 'tests'));
  if (meta.failures.length || meta.pairingFailures.length) throw new Error('SKYRIVER_LAB_META_FAILURE: ' + meta.failures.length + ' relations; ' + meta.pairingFailures.length + ' state pairings');
  matrix.push({ family: 'assertion discovery', mutation: 'new relational guard without companion', before: 'NO_GUARD', after: 'RED', source: 'labMeta scanner mutation selftests; no prior automatic discovery check', expectedFailureDetected: true });
  return { matrix, output, scanner: { files: meta.files, assertions: meta.assertions.length, missingCompanions: meta.failures.length, missingRuntimePairings: meta.pairingFailures.length } };
}

async function runMutations(url, outputPrefix, { withState = false } = {}) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const report = { url, limits: LIMITS, healthy: [], mutations: [], matrix: [], legacyPredicate: 'Reconstructed requirement: actual calls <=32 and actual fps >=55. The old tiers/perf scripts printed metrics without assertions.', structuralUnit: 'Actual uploaded geometry projected into a fixed overview camera. These counts do not prove pixel occlusion.', windowUnit: 'Window-only drawing-buffer pixels with code luma >=24. The live shader window sum is isolated. Pane capacity is not a window count.' };
  const pages = [], logs = [];
  try {
    // All healthy controls must pass before any mutation starts.
    for (const tier of ['high', 'medium', 'low']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); pages.push(page);
      page.on('pageerror', error => logs.push(error.message));
      page.on('console', message => { if (message.type() === 'error') logs.push(message.text()); });
      const target = new URL(url); target.searchParams.set('tier', tier);
      await page.goto(target.href);
      await page.waitForFunction(() => window.__skyriver && window.__skyriver.stats().firstFrameMs !== null, null, { timeout: 30000 });
      await page.waitForTimeout(4000); await page.evaluate(() => window.__skyriver.suspend());
      const observation = await observeLab(page);
      report.healthy.push({ tier, observation, failures: labFailures(observation, { minFps: 55 }), pass: false });
      assertLab(observation, { minFps: 55 }); report.healthy.at(-1).pass = true;
    }
    if (logs.length) throw new Error('SKYRIVER_LAB_BROWSER_ERROR: ' + logs.join('; '));
    const page = pages[0];
    for (const mutation of mutations) {
      const detail = await inject(page, mutation.name);
      try {
        const observation = { ...await observeLab(page), ...await measureFrozenFps(page) }, failures = labFailures(observation, { minFps: 55 });
        const detected = failures.includes(mutation.intended);
        report.mutations.push({ ...mutation, detail, observation, before: oldPerformancePredicate(observation) ? 'GREEN' : 'RED', oldToolsHadAssertions: false,
          after: detected ? 'RED' : 'GREEN', failures, expectedFailureDetected: detected });
        if (!detected) throw new Error('SKYRIVER_LAB_MUTATION_ESCAPED: ' + mutation.name);
      } finally { await page.evaluate(() => { window.__labRestore?.(); delete window.__labMutationDetail; }); }
      assertLab(await observeLab(page), { minFps: 55 });
    }
    const families = [
      ['draw calls', 'clear-scene', 'SKYRIVER_LAB_DRAW_FLOOR'],
      ['fps with visible population', 'clear-scene', 'SKYRIVER_LAB_RESOLVEDCARS_FLOOR'],
      ['black level with live light output', 'zero-emissive', 'SKYRIVER_LAB_LIT_WINDOW_FLOOR'],
      ['facades', 'clear-scene', 'SKYRIVER_LAB_FACADES_FLOOR'],
      ['landmarks', 'clear-scene', 'SKYRIVER_LAB_LANDMARKS_FLOOR'],
      ['bridges', 'clear-scene', 'SKYRIVER_LAB_BRIDGES_FLOOR'],
      ['sign population', 'detach-sign', 'SKYRIVER_LAB_SIGNS_FLOOR'],
      ['world footprint', 'shrink-world', 'SKYRIVER_LAB_WORLD_FOOTPRINT'],
      ['hull allocation', 'strand-hull-subset', 'SKYRIVER_LAB_HULL_ALLOCATION'],
    ];
    report.matrix = families.map(([family, name, gate]) => {
      const mutation = report.mutations.find(row => row.name === name);
      return { family, mutation: name, before: mutation.before, after: mutation.failures.includes(gate) ? 'RED' : 'GREEN', gate,
        source: 'Shared production lab guard on the same real mutated artifact', expectedFailureDetected: mutation.failures.includes(gate) };
    });
    if (withState) { report.state = await runStateChecks(); report.matrix.push(...report.state.matrix); }
    report.pass = report.matrix.every(row => row.expectedFailureDetected);
    return report;
  } catch (error) { report.failure = error.message; throw error;
  } finally {
    await browser.close();
    report.logs = logs;
    if (outputPrefix) {
      const prefix = path.resolve(outputPrefix); fs.mkdirSync(path.dirname(prefix), { recursive: true });
      fs.writeFileSync(prefix + '.json', JSON.stringify(report, null, 2));
      const esc = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
      const rows = report.matrix.map(row => `<tr><td>${esc(row.family)}</td><td>${esc(row.mutation)}</td><td>${row.before}</td><td>${row.after}</td><td>${esc(row.gate || row.source)}</td></tr>`).join('');
      fs.writeFileSync(prefix + '.html', `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Runtime lab mutation proof</title><style>body{background:#0b1220;color:#e3edf7;font:15px/1.5 system-ui;margin:0}main{max-width:1100px;margin:auto;padding:24px}table{width:100%;border-collapse:collapse}td,th{padding:10px;text-align:left;border-bottom:1px solid #324259}pre,.table{overflow:auto}@media(max-width:500px){main{padding:12px}}</style><main><h1>Runtime lab mutation proof</h1><p>Healthy controls: ${report.healthy.filter(row => row.pass).length}/3. Complete: ${Boolean(report.pass)}.</p><p>${esc(report.legacyPredicate)}</p><div class="table"><table><tr><th>Guard family</th><th>Mutation</th><th>Before predicate</th><th>After guard</th><th>Failure</th></tr>${rows}</table></div><p>${esc(report.structuralUnit)}</p><p>${esc(report.windowUnit)}</p><pre>${esc(JSON.stringify(report.healthy, null, 2))}</pre></main></html>`);
    }
  }
}
module.exports = { runMutations };
if (require.main === module) {
  const args = process.argv.slice(2), withState = args.includes('--with-state');
  const [url, prefix] = args.filter(arg => arg !== '--with-state');
  if (!url) throw new Error('Usage: node lab-mutation.cjs URL [OUTPUT_PREFIX] [--with-state]');
  runMutations(url, prefix, { withState }).then(report => console.log(JSON.stringify(report, null, 2))).catch(error => { console.error(error); process.exitCode = 1; });
}
