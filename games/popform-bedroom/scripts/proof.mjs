import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  const p = await browser.newPage();
  const errors = [];
  p.on('pageerror', (error) => errors.push(error.message));
  const url = server.resolvedUrls.local[0];
  const wait = () => p.waitForSelector('body[data-ready="true"]', { timeout: 12000 });
  for (const [width, height] of [
    [512, 512],
    [390, 844],
    [1440, 900],
  ]) {
    await p.setViewportSize({ width, height });
    await p.goto(url + (width === 512 ? '?cover=1' : ''));
    await wait();
    await p.screenshot({ path: 'dist/pop' + width + '.png' });
    if (width === 512) continue;
    assert.equal(await p.locator('.prop').count(), 52);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
    console.log(
      width,
      await p.locator('.prop').count(),
      await p.evaluate(() => document.documentElement.scrollWidth),
    );
    await p.fill('#search', 'duck');
    await p.locator('.prop').click();
    await wait();
    assert.equal(await p.locator('#download').getAttribute('href'), './pack/props/duck.glb');
    console.log(await p.locator('#stats').innerText(), await p.locator('#download').getAttribute('href'));
    await p.click('#reset');
    await p.fill('#search', '');
    await p.selectOption('#category', 'Toys');
    assert.equal(await p.locator('.prop').count(), 13);
    console.log('toys', await p.locator('.prop').count());
    await p.click('#set');
    await wait();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  server.httpServer.close();
}
