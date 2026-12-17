import { chromium } from 'playwright';
import { preview } from 'vite';
import { catalog } from './catalog.mjs';
import fs from 'node:fs';
const s = await preview({ preview: { host: '127.0.0.1', port: 0 } });
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  const p = await b.newPage({ viewport: { width: 100, height: 100 } });
  await p.goto(s.resolvedUrls.local[0] + '?cover=1');
  await p.waitForSelector('body[data-ready=true]');
  await p.evaluate(() => {
    const sheet = document.createElement('canvas');
    sheet.width = 800;
    sheet.height = 700;
    sheet.id = 'sheet';
    sheet.hidden = true;
    document.body.appendChild(sheet);
  });
  for (const [i, a] of catalog.entries()) {
    await p.evaluate((name) => {
      document.querySelector('#category').value = '';
      document.querySelector('#search').value = name;
      document.querySelector('#search').dispatchEvent(new Event('input'));
      [...document.querySelectorAll('.prop')]
        .find((b) => b.querySelector('strong').textContent === name)
        .click();
    }, a.name);
    await p.waitForSelector('body[data-ready=true]', { timeout: 6000 });
    await p.evaluate((i) => {
      const c = document.querySelector('#stage canvas');
      document.querySelector('#reset').click();
      document
        .querySelector('#sheet')
        .getContext('2d')
        .drawImage(c, (i % 8) * 100, Math.floor(i / 8) * 100);
    }, i);
  }
  const url = await p.evaluate(() => document.querySelector('#sheet').toDataURL('image/webp', 0.9));
  fs.writeFileSync('public/models.webp', Buffer.from(url.split(',')[1], 'base64'));
} finally {
  await b.close();
  s.httpServer.close();
}
