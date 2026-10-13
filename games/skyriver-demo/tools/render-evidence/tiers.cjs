// Draw calls, pixels, and actual population for each pinned tier.
'use strict';
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { observeLab } = require('./lab-observe.cjs');
const { assertLab } = require('./lab-gates.cjs');
const url = process.argv[2];
(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const out = {};
  try {
    for (const tier of ['high', 'medium', 'low']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
      const logs = [];
      page.on('console', m => { if (m.type() === 'error') logs.push(m.text().slice(0, 400)); if (m.text().includes('gl adapter')) out.adapter = m.text(); });
      page.on('pageerror', e => logs.push('PAGEERROR ' + e.message));
      const t0 = Date.now(), target = new URL(url); target.searchParams.set('tier', tier);
      await page.goto(target.href);
      await page.waitForFunction(() => window.__skyriver && window.__skyriver.stats().firstFrameMs !== null, null, { timeout: 30000 });
      const bootMs = Date.now() - t0;
      await page.waitForTimeout(4000);
      const cruise = assertLab(await observeLab(page), { minFps: 55 });
      await page.keyboard.down('KeyB'); await page.waitForTimeout(900);
      const boost = assertLab(await observeLab(page), { minFps: 55 });
      await page.keyboard.up('KeyB');
      if (logs.length) throw new Error('SKYRIVER_LAB_BROWSER_ERROR: ' + logs.join('; '));
      out[tier] = { bootMs, calls: cruise.calls, fps: cruise.fps, cars: cruise.resolvedCars, boostCalls: boost.calls, cruise, boost, errors: logs };
      await page.close();
    }
    console.log(JSON.stringify(out, null, 1));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
