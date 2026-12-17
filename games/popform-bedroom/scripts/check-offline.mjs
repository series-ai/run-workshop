import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  p.on('pageerror', (error) => errors.push(error.message));
  await p.goto(pathToFileURL('dist/Popform.html').href);
  await p.waitForSelector('body[data-ready=true]', { timeout: 7000 });
  await p.fill('#search', 'guitar');
  await p.click('.prop');
  await p.waitForSelector('body[data-ready=true]', { timeout: 7000 });
  const [download] = await Promise.all([p.waitForEvent('download', { timeout: 6000 }), p.click('#download')]);
  assert.equal(download.suggestedFilename(), 'guitar.glb');
  assert.equal(await download.failure(), null);
  console.log(download.suggestedFilename(), await p.innerText('#stats'));
  await p.screenshot({ path: 'dist/pop-local.png' });
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
