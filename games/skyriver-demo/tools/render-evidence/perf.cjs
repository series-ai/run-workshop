// Uncapped frame time, paired with live pixels and population at three timing samples.
// Usage: node perf.cjs URL DSF q1 q2 ...
'use strict';
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { observeLab } = require('./lab-observe.cjs');
const { labFailures } = require('./lab-gates.cjs');
const [url, dsf, ...queries] = process.argv.slice(2);
const REPEATS = Number(process.env.REPEATS || 3);
(async () => {
  if (!Number.isInteger(REPEATS) || REPEATS < 1 || !Number.isFinite(Number(dsf)) || Number(dsf) <= 0 || !queries.length) throw new Error('SKYRIVER_LAB_PERF_ARGUMENTS');
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
  const out = {};
  try {
    for (let run = 0; run < REPEATS; run += 1) for (const query of queries) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: Number(dsf) });
      const logs = [];
      page.on('console', m => { if (m.type() === 'error' || m.text().includes('gl adapter')) logs.push(m.text()); });
      page.on('pageerror', e => logs.push('PAGEERROR ' + e.message));
      await page.goto(url + query);
      await page.waitForFunction(() => window.__skyriver && window.__skyriver.stats().firstFrameMs !== null, null, { timeout: 30000 });
      await page.waitForTimeout(4000);
      const samples = [], frames = [];
      for (let sample = 0; sample < 3; sample += 1) {
        const before = await observeLab(page);
        const timing = await page.evaluate(async () => {
          const times = []; let last;
          await new Promise(done => { const frame = now => { if (last !== undefined) times.push(now - last); last = now; if (times.length < 200) requestAnimationFrame(frame); else done(); }; requestAnimationFrame(frame); });
          return times;
        });
        const fps = 1000 / (timing.reduce((a, b) => a + b, 0) / timing.length);
        const after = { ...await observeLab(page), fps };
        const failures = [...labFailures(before), ...labFailures(after, { minFps: 55 })];
        if (failures.length) process.exitCode = 1;
        samples.push({ before, after, measuredFps: fps, failures }); frames.push(...timing);
      }
      if (logs.some(log => !log.includes('gl adapter'))) throw new Error('SKYRIVER_LAB_BROWSER_ERROR: ' + logs.join('; '));
      frames.sort((a, b) => a - b);
      const res = { avg: frames.reduce((a, b) => a + b, 0) / frames.length, p95: frames[Math.floor(frames.length * .95)], calls: samples[0].before.calls,
        pr: await page.evaluate(() => window.__skyriver.scene.renderer.getPixelRatio()), samples, logs };
      (out[query || 'default'] ??= []).push(res); await page.close();
    }
    const summary = {};
    for (const [key, runs] of Object.entries(out)) {
      const avgs = runs.map(run => run.avg).sort((a, b) => a - b);
      summary[key] = { medianAvgMs: +avgs[Math.floor(avgs.length / 2)].toFixed(3), runsAvgMs: avgs.map(value => +value.toFixed(3)), p95Ms: +runs.map(run => run.p95).sort((a, b) => a - b)[Math.floor(runs.length / 2)].toFixed(3), calls: runs[0].calls, pixelRatio: runs[0].pr, runs, logs: [...new Set(runs.flatMap(run => run.logs))] };
    }
    console.log(JSON.stringify(summary, null, 1));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
