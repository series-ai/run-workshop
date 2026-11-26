#!/usr/bin/env node
/**
 * 1-command visual plate comparison generator (`npm run compare:route`).
 *
 * Produces a self-contained dark-themed interactive HTML sheet comparing:
 *   - Current Desktop route render vs. Synty reference plate (interactive wipe slider + side-by-side)
 *   - Optional Before vs. After wipe tab
 *   - 390 px Mobile render (verifying baked BVH AO / curvature holds up without GTAO + Bloom)
 *   - Optional performance metrics strip from `meter:layouts` JSON
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (!token.startsWith('--')) continue
    const key = token.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) {
      out[key] = 'true'
    } else {
      out[key] = next
      i++
    }
  }
  return out
}

function toDataUri(filePath) {
  const abs = resolve(filePath)
  const ext = extname(abs).toLowerCase()
  const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png'
  return `data:${mime};base64,${readFileSync(abs).toString('base64')}`
}

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const args = parseArgs(process.argv.slice(2))
if (!args.desktop || !args.out) {
  console.error('Usage: node scripts/compare-route.mjs --desktop <png> --out <html> [--mobile <png>] [--ref <img|jpg>] [--before <png>] [--title <text>] [--subtitle <text>] [--metrics <k=v,k2=v2>]')
  process.exit(1)
}

const desktopUri = toDataUri(args.desktop)
const refUri = args.ref ? toDataUri(args.ref) : null
const beforeUri = args.before ? toDataUri(args.before) : null
const mobileUri = args.mobile ? toDataUri(args.mobile) : null

const title = args.title ?? 'RUN Chisel Route Comparison'
const subtitle = args.subtitle ?? 'Pure code-gen Chisel render · Desktop + 390 px Mobile'
const afterLabel = args.afterLabel ?? 'RUN CHISEL (CURRENT)'
const refLabel = args.refLabel ?? 'SYNTY REFERENCE'
const beforeLabel = args.beforeLabel ?? 'BEFORE'

const metricSep = (args.metrics ?? '').includes(';') ? ';' : ','
const metrics = (args.metrics ?? '')
  .split(metricSep)
  .map((pair) => pair.trim())
  .filter(Boolean)
  .map((pair) => {
    const idx = pair.indexOf('=')
    return idx >= 0 ? [pair.slice(0, idx).trim(), pair.slice(idx + 1).trim()] : [pair, '']
  })

const modes = []
if (refUri) modes.push({ id: 'ref', label: 'Current vs Reference', left: desktopUri, leftLabel: afterLabel, right: refUri, rightLabel: refLabel })
if (beforeUri) modes.push({ id: 'before', label: 'Before vs After', left: beforeUri, leftLabel: beforeLabel, right: desktopUri, rightLabel: afterLabel })
if (modes.length === 0) modes.push({ id: 'solo', label: 'Desktop View', left: desktopUri, leftLabel: afterLabel, right: desktopUri, rightLabel: afterLabel })

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: var(--font-sans, system-ui, -apple-system, sans-serif); color: var(--foreground, #eef2f7); }
  .wrap { display: flex; flex-direction: column; gap: 12px; }
  .tabs { display: flex; flex-wrap: wrap; gap: 6px; }
  .tab { background: var(--secondary, #1c222b); color: var(--foreground, #d7dfe9); border: 1px solid var(--border, #2c3542); border-radius: 999px; padding: 5px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
  .tab.active { background: var(--primary, #3b82f6); color: var(--primary-foreground, #ffffff); border-color: transparent; }
  .card { background: var(--card, #12161d); border: 1px solid var(--border, #262f3c); border-radius: var(--radius, 12px); padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .head h1 { margin: 0; font-size: 15px; font-weight: 700; }
  .head p { margin: 3px 0 0; font-size: 11.5px; color: var(--muted-foreground, #95a2b3); font-family: var(--font-mono, ui-monospace, monospace); }
  .stage { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: #090c10; user-select: none; }
  .stage img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; }
  .stage .clip { position: absolute; inset: 0; overflow: hidden; }
  .stage .divider { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--primary, #60a5fa); pointer-events: none; }
  .badge { position: absolute; top: 8px; padding: 3px 8px; border-radius: 5px; background: rgba(10,14,20,0.78); border: 1px solid rgba(255,255,255,0.14); font-size: 10px; font-weight: 700; letter-spacing: 0.05em; font-family: var(--font-mono, ui-monospace, monospace); color: #f4f7fb; }
  .badge.l { left: 8px; }
  .badge.r { right: 8px; }
  .slider-row { display: flex; align-items: center; gap: 10px; font-size: 11px; color: var(--muted-foreground, #9ca8b8); font-family: var(--font-mono, ui-monospace, monospace); }
  .slider-row input { flex: 1; accent-color: var(--primary, #3b82f6); }
  .grid { display: grid; grid-template-columns: ${mobileUri ? '1.65fr 1fr' : '1fr 1fr'}; gap: 10px; align-items: stretch; }
  .thumb { position: relative; border-radius: 8px; overflow: hidden; background: #0a0d12; border: 1px solid var(--border, #262f3c); }
  .thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
  .thumb.mobile img { object-fit: contain; max-height: 250px; background: #0b0e14; }
  .metrics { display: grid; grid-template-columns: repeat(${Math.max(1, metrics.length)}, 1fr); gap: 8px; }
  .metric { background: var(--card, #12161d); border: 1px solid var(--border, #262f3c); border-radius: var(--radius, 10px); padding: 10px 12px; }
  .metric .k { font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted-foreground, #8e9bab); }
  .metric .v { margin-top: 3px; font-size: 14px; font-weight: 700; font-family: var(--font-mono, ui-monospace, monospace); }
</style>
</head>
<body>
<div class="wrap">
  <div class="tabs" id="tabs"></div>
  <div class="card">
    <div class="head">
      <h1>${esc(title)}</h1>
      <p>${esc(subtitle)}</p>
    </div>
    <div class="stage" id="stage">
      <img id="imgRight" alt="" />
      <div class="clip" id="clip"><img id="imgLeft" alt="" /></div>
      <div class="divider" id="divider"></div>
      <div class="badge l" id="badgeL"></div>
      <div class="badge r" id="badgeR"></div>
    </div>
    <div class="slider-row">
      <span id="lblL"></span>
      <input type="range" id="range" min="0" max="100" value="50" />
      <span id="lblR"></span>
    </div>
    <div class="grid">
      <div class="thumb"><img src="${desktopUri}" alt="Desktop render" /><div class="badge l">${esc(afterLabel)} · DESKTOP</div></div>
      ${mobileUri
        ? `<div class="thumb mobile"><img src="${mobileUri}" alt="390px mobile render" /><div class="badge l">390 PX MOBILE (NO GTAO/BLOOM)</div></div>`
        : refUri
          ? `<div class="thumb"><img src="${refUri}" alt="Reference plate" /><div class="badge l">${esc(refLabel)}</div></div>`
          : ''}
    </div>
  </div>
  ${metrics.length > 0 ? `<div class="metrics">${metrics.map(([k, v]) => `<div class="metric"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>` : ''}
</div>
<script>
const MODES = ${JSON.stringify(modes)};
let active = 0;
const tabsEl = document.getElementById('tabs');
const imgLeft = document.getElementById('imgLeft');
const imgRight = document.getElementById('imgRight');
const clip = document.getElementById('clip');
const divider = document.getElementById('divider');
const badgeL = document.getElementById('badgeL');
const badgeR = document.getElementById('badgeR');
const lblL = document.getElementById('lblL');
const lblR = document.getElementById('lblR');
const range = document.getElementById('range');

function applySplit(pct) {
  clip.style.clipPath = 'inset(0 ' + (100 - pct) + '% 0 0)';
  divider.style.left = pct + '%';
}
function renderMode(idx) {
  active = idx;
  const m = MODES[idx];
  imgLeft.src = m.left;
  imgRight.src = m.right;
  badgeL.textContent = m.leftLabel;
  badgeR.textContent = m.rightLabel;
  lblL.textContent = m.leftLabel;
  lblR.textContent = m.rightLabel;
  tabsEl.querySelectorAll('.tab').forEach((btn, i) => btn.classList.toggle('active', i === idx));
}
MODES.forEach((m, i) => {
  const b = document.createElement('button');
  b.className = 'tab' + (i === 0 ? ' active' : '');
  b.textContent = m.label;
  b.onclick = () => renderMode(i);
  tabsEl.appendChild(b);
});
range.addEventListener('input', () => applySplit(Number(range.value)));
renderMode(0);
applySplit(50);
</script>
</body>
</html>`

writeFileSync(resolve(args.out), html, 'utf8')
console.log(`Wrote comparison sheet: ${resolve(args.out)} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`)
