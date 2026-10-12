// Visible-pop and camera-clip detector (R15 vocabulary + R17 cameraInsideBuilding).
// In-page, every rendered frame of an autopilot run:
//   - hull instances (per mesh slot): blink = on-screen scale change > 50% of max with max > 0.6;
//     teleport = both scales > 0.6 and the slot moved > 60 px and > 25 m in one frame;
//   - light streaks: fadeJump = same-car on-screen fade change > 0.35 in one frame; countChange = instance
//     count change of a hull mesh;
//   - cameraInsideBuilding (R17): the camera position, expanded by a 1.5 m near-plane margin, lies
//     inside any tower-batch box (instance matrices of skyriver.city.towers). Counted per frame.
//   - R19 impostor/light pops (screen-cell light-blob tracking): every rendered frame is read back
//     (readPixels right after the frame's draw), reduced to 4x4-CSS-px cells of max Rec.709 luma. A small
//     light blob (a cell >= HI with <= 8 bright cells in its 5x5 block, so signs and walls of light do
//     not count) is a lightPopIn when the previous frame had nothing >= LO within 3 cells (12 CSS px) of
//     it; lightPopOut is the mirror; lightFlicker = on -> off -> on at one spot over three frames.
//     HUD bands (top/bottom 10%, right 12%) and a left 10% band (screen entry while the camera yaws) are excluded. Events carry the tick for lap attribution.
// usage: node popdetect.cjs URL OUT.json [seconds] ; env TIER_TEST=1 pins medium@3s, low@7s, high@11s.
const { createRequire } = require('module');
const req = require;
const { chromium } = req(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('fs');
const path = require('path');
const [url, out, secs] = [process.argv[2], process.argv[3], +(process.argv[4] || 50)];
if (!url || typeof url !== 'string') throw new Error('URL must be provided.');
let parsedUrl;
try {
  parsedUrl = new URL(url);
} catch {
  throw new Error('Invalid URL: ' + url);
}
if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
  throw new Error('URL protocol must be http: or https:');
}
(async () => {
  let browser;
  try {
  const proofDpr = +(process.env.PROOF_DPR || 1);
  if (![1, 1.25].includes(proofDpr)) throw new Error('PROOF_DPR must be 1 or 1.25');
  browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: proofDpr });
  const page = await context.newPage();
  const logs = []; page.on('console', m => { if (m.type() === 'error' || m.text().includes('gl adapter')) logs.push(m.text()); }); page.on('pageerror', e => logs.push('PAGEERROR '+e.message));
  await page.goto(url);
  await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, 'pop-continuity.cjs'), 'utf8') });
  await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, 'traffic-native.cjs'), 'utf8') });
  await page.evaluate((e) => { window.__POP_LAYER = e.LAYER || ''; window.__POP_ONLY = e.ONLY || ''; window.__POP_DUMP = e.DUMP || ''; window.__POP_NOCARDS = e.NOCARDS || ''; }, { NOCARDS: process.env.NOCARDS, LAYER: process.env.LAYER, ONLY: process.env.ONLY, DUMP: process.env.DUMP });
  await page.waitForFunction(() => window.__skyriver && window.__skyriver.stats().firstFrameMs !== null, null, { timeout: 20000 });
  if (process.env.TIER_TEST) await page.evaluate(() => { const t = window.__skyriver.tiers; setTimeout(() => t.pin('medium'), 3000); setTimeout(() => t.pin('low'), 7000); setTimeout(() => t.pin('high'), 11000); });
  const result = await page.evaluate(async (secs) => {
    const a = window.__skyriver; const s = a.scene; const cam = s.camera;
    const hulls = []; let streak = null; let towers = null; let trim = null;
    s.scene.traverse((o) => {
      if (o.name && o.name.startsWith('skyriver.traffic.') && o.isInstancedMesh) hulls.push(o);
      if (o.name === 'skyriver.traffic.streaks') streak = o;
      if (o.name === 'skyriver.city.towers') towers = o;
      if (o.name === 'skyriver.city.trim') trim = o;
    });
    if (!trim || !trim.isInstancedMesh) {
      throw new Error('skyriver.city.trim instanced mesh is required.');
    }
    // Tower boxes as inverse matrices (static city): local = M^-1 * p, unit box [-0.5, 0.5]^3.
    const M = towers.instanceMatrix.array; const n = towers.count;
    const inv = []; const sc = [];
    const Mat = cam.matrixWorld.constructor; const m = new Mat(); const im = new Mat();
    for (let i = 0; i < n; i += 1) {
      m.fromArray(M, i * 16); im.copy(m).invert(); inv.push(im.clone());
      sc.push([Math.hypot(M[i * 16], M[i * 16 + 1], M[i * 16 + 2]), Math.hypot(M[i * 16 + 4], M[i * 16 + 5], M[i * 16 + 6]), Math.hypot(M[i * 16 + 8], M[i * 16 + 9], M[i * 16 + 10])]);
    }
    const V = cam.position.constructor; const p = new V(); const q = new V();
    const MARGIN = 1.5;
    const inside = () => {
      let hit = -1;
      for (let i = 0; i < n && hit < 0; i += 1) {
        q.copy(cam.position).applyMatrix4(inv[i]);
        const [sx, sy, sz] = sc[i];
        if (Math.abs(q.x) * sx < sx * 0.5 + MARGIN && Math.abs(q.y) * sy < sy * 0.5 + MARGIN && Math.abs(q.z) * sz < sz * 0.5 + MARGIN) hit = i;
      }
      return hit;
    };
    const counts = { teleport: 0, blink: 0, fadeJump: 0, countChange: 0, cameraInsideBuilding: 0, frames: 0, lightPopIn: 0, lightPopOut: 0, lightFlicker: 0, readbacks: 0 };
    function readSources() {
      const adapter = window.__skyriverNativeProof;
      if (!adapter || typeof adapter.readSources !== 'function') throw Error('SKYRIVER_POP_NATIVE_READER_REQUIRED');
      const rows = adapter.readSources();
      if (!Array.isArray(rows)) throw Error('SKYRIVER_POP_NATIVE_ROWS_INVALID');
      const ids = new Set(), slots = new Set();
      for (const row of rows) {
        if (!row || !['cpu', 'gpu'].includes(row.namespace)
          || !Number.isInteger(row.carId) || row.carId < 0 || row.id !== `${row.namespace}:${row.carId}`
          || !Number.isInteger(row.slot) || row.slot < 0 || ids.has(row.id) || slots.has(row.slot)
          || !Array.isArray(row.position) || row.position.length !== 3 || !row.position.every(Number.isFinite)
          || ![row.hullShare, row.twinShare, row.sum].every(value => Number.isFinite(value) && value >= 0 && value <= 1.000001)) {
          throw Error('SKYRIVER_POP_NATIVE_ROW_INVALID');
        }
        ids.add(row.id); slots.add(row.slot);
      }
      return rows;
    }
    const HI = +(window.__POP_HI || 170); const LO = +(window.__POP_LO || 60); const C = 4; const R = 3;
    const gl = a.scene.renderer.getContext();
    const cssSize = { x: 0, y: 0, set(x, y) { this.x = x; this.y = y; return this; } };
    s.renderer.getSize(cssSize);
    let W = 0; let H = 0; let cssW = Math.max(1, cssSize.x); let cssH = Math.max(1, cssSize.y); let scaleX = 1; let scaleY = 1; let cellW = C; let cellH = C; let cw = Math.floor(cssW / C); let ch = Math.floor(cssH / C); let buf = null; let cells = null; let prevCells = null; let prev2 = null;
    const proj = (x, y, z) => { p.set(x, y, z).project(cam); return p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1 ? [(p.x + 1) * cssW / 2, (1 - p.y) * cssH / 2] : null; };
    const lightEvents = [];
    const nbMax = (arr, cx, cy, r) => { let m = 0; for (let y = Math.max(0, cy - r); y <= Math.min(ch - 1, cy + r); y += 1) for (let x = Math.max(0, cx - r); x <= Math.min(cw - 1, cx + r); x += 1) { const v = arr[y * cw + x]; if (v > m) m = v; } return m; };
    const small = (arr, cx, cy) => { let n = 0; for (let y = Math.max(0, cy - 2); y <= Math.min(ch - 1, cy + 2); y += 1) for (let x = Math.max(0, cx - 2); x <= Math.min(cw - 1, cx + 2); x += 1) if (arr[y * cw + x] >= HI) n += 1; return n <= 8; };
    const isPeak = (arr, cx, cy) => { const v = arr[cy * cw + cx]; for (let y = Math.max(0, cy - 1); y <= Math.min(ch - 1, cy + 1); y += 1) for (let x = Math.max(0, cx - 1); x <= Math.min(cw - 1, cx + 1); x += 1) { const u = arr[y * cw + x]; if (u > v || (u === v && y * cw + x < cy * cw + cx)) return false; } return true; };
    // Camera-motion compensation: a pixel's ray, taken to MC_DEPTH metres, re-projected into the other
    // frame's camera. Exact for rotation, within ~3 px of parallax for lights beyond ~450 m.
    const MC_DEPTH = 1500; const V3m = cam.position.constructor; const mv = new V3m();
    let vpPrev = null; let invVPPrev = null; let camPrevPos = null; let vpCur = null; let invVPCur = null;
    const remap = (cx, cy, fromInv, fromPos, toVP) => {
      if (!fromInv) return [cx, cy];
      const nx = ((cx + 0.5) * C) / cssW * 2 - 1; const ny = 1 - ((cy + 0.5) * C) / cssH * 2; // cy is top-down here
      mv.set(nx, ny, 0.5).applyMatrix4(fromInv).sub(fromPos).normalize().multiplyScalar(MC_DEPTH).add(fromPos).applyMatrix4(toVP);
      return [Math.round(((mv.x + 1) / 2 * cssW) / C - 0.5), Math.round(((1 - mv.y) / 2 * cssH) / C - 0.5)];
    };
    const analyze = (tick) => {
      cam.updateMatrixWorld(); vpCur = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse); invVPCur = vpCur.clone().invert(); const camCurPos = cam.position.clone();
      s.renderer.getSize(cssSize);
      const nextW = Math.max(1, cssSize.x); const nextH = Math.max(1, cssSize.y);
      if (gl.drawingBufferWidth !== W || gl.drawingBufferHeight !== H || nextW !== cssW || nextH !== cssH) { W = gl.drawingBufferWidth; H = gl.drawingBufferHeight; cssW = nextW; cssH = nextH; scaleX = W / cssW; scaleY = H / cssH; cellW = C * scaleX; cellH = C * scaleY; cw = Math.floor(cssW / C); ch = Math.floor(cssH / C); buf = new Uint8Array(W * H * 4); prevCells = null; prev2 = null; }
      if (window.__POP_DUMP) { if (!window.__prevBuf || window.__prevBuf.length !== buf.length) window.__prevBuf = new Uint8Array(buf.length); window.__prevBuf.set(buf); }
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      counts.readbacks += 1;
      cells = new Uint8Array(cw * ch);
      for (let y = 0; y < H; y += 1) { const cy = ch - 1 - Math.min(ch - 1, Math.floor(y / cellH)); const row = y * W * 4; for (let x = 0; x < W; x += 1) { const o = row + x * 4; const l = (0.2126 * buf[o] + 0.7152 * buf[o + 1] + 0.0722 * buf[o + 2]) | 0; const ci = cy * cw + Math.min(cw - 1, Math.floor(x / cellW)); if (l > cells[ci]) cells[ci] = l; } }
      const y0 = Math.floor(ch * 0.1); const y1 = Math.ceil(ch * 0.9); const x1 = Math.floor(cw * 0.88);
      if (prevCells) {
        for (let cy = y0; cy < y1; cy += 1) for (let cx = Math.ceil(cw * 0.1); cx < x1; cx += 1) {
          const i = cy * cw + cx;
          if (cells[i] >= HI && isPeak(cells, cx, cy) && small(cells, cx, cy) && (() => { const [px2, py2] = remap(cx, cy, invVPCur, camCurPos, vpPrev ?? vpCur); return nbMax(prevCells, px2, py2, R) < LO; })()) {
            counts.lightPopIn += 1; if (lightEvents.length < 3000) lightEvents.push({ tick, type: 'lightPopIn', px: [cx * C, cy * C], v: cells[i] });
            if (prev2 && nbMax(prev2, cx, cy, R) >= HI) { counts.lightFlicker += 1; if (lightEvents.length < 3000) lightEvents.push({ tick, type: 'lightFlicker', px: [cx * C, cy * C], v: cells[i] }); }
          }
          if (prevCells[i] >= HI && isPeak(prevCells, cx, cy) && small(prevCells, cx, cy) && (() => { const [px2, py2] = remap(cx, cy, invVPPrev, camPrevPos, vpCur); return nbMax(cells, px2, py2, R) < LO; })()) { counts.lightPopOut += 1; if (lightEvents.length < 3000) lightEvents.push({ tick, type: 'lightPopOut', px: [cx * C, cy * C], v: prevCells[i] }); }
        }
      }
      prev2 = prevCells; prevCells = cells;
      vpPrev = vpCur; invVPPrev = invVPCur; camPrevPos = camCurPos;
      if (window.__POP_LAYER === 'traffic') {
        currentSources = readSources();
        if (lightEvents.length > attributed) attribute();
        previousSources = currentSources;
      }
      prevCam = [cam.position.x, cam.position.y, cam.position.z]; prevT = impMesh.material.uniforms.uTime.value; prevVP = cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse);
    };
    // Attribution: for each new event pixel, the nearest projected light source within 10 CSS px — an
    // impostor (CPU mirror at the shader's uTime) or a CPU streak lamp — with its camera distance and
    // class (stream / lane / ring / free / cpu). Prev-frame events (popOut) use this frame's sources.
    let attributed = 0;
    const impMesh = s.scene.getObjectByName('skyriver.traffic.impostors');
    const V3 = cam.position.constructor; const pv = new V3();
    let currentSources = [], previousSources = [];
    const segOccluded = (ax, ay, az, bx, by, bz) => {
      // Segment camera->source against every tower box (unit box in instance space), 2 m short of the source.
      const L = Math.hypot(bx - ax, by - ay, bz - az); const k = Math.max(0, (L - 2) / L);
      bx = ax + (bx - ax) * k; by = ay + (by - ay) * k; bz = az + (bz - az) * k;
      for (let i = 0; i < n; i += 1) {
        const e = inv[i].elements;
        const p0x = e[0] * ax + e[4] * ay + e[8] * az + e[12], p0y = e[1] * ax + e[5] * ay + e[9] * az + e[13], p0z = e[2] * ax + e[6] * ay + e[10] * az + e[14];
        const p1x = e[0] * bx + e[4] * by + e[8] * bz + e[12], p1y = e[1] * bx + e[5] * by + e[9] * bz + e[13], p1z = e[2] * bx + e[6] * by + e[10] * bz + e[14];
        let t0 = 0, t1 = 1; let ok = true;
        for (const [o, d] of [[p0x, p1x - p0x], [p0y, p1y - p0y], [p0z, p1z - p0z]]) {
          if (Math.abs(d) < 1e-9) { if (o < -0.5 || o > 0.5) { ok = false; break; } continue; }
          let u0 = (-0.5 - o) / d, u1 = (0.5 - o) / d; if (u0 > u1) { const tt = u0; u0 = u1; u1 = tt; }
          t0 = Math.max(t0, u0); t1 = Math.min(t1, u1); if (t0 > t1) { ok = false; break; }
        }
        if (ok) return true;
      }
      return false;
    };
    let prevCam = null; let prevT = 0; let prevVP = null;
    const attribute = () => {
      const useImp = !only || only.has('skyriver.traffic.impostors'); const useCpu = !only || only.has('skyriver.traffic.streaks');
      const candidates = (rows, oldFrame) => rows.flatMap(row => {
        if (!(useImp && row.twinShare > 0 || useCpu && row.namespace === 'cpu' && row.hullShare > 0)) return [];
        pv.fromArray(row.position); if (oldFrame && prevVP) pv.applyMatrix4(prevVP); else pv.project(cam);
        if (pv.z >= 1 || Math.abs(pv.x) >= 1.05 || Math.abs(pv.y) >= 1.05) return [];
        const k = impMesh.geometry.getAttribute('aImp').getX(row.slot);
        const cls = row.namespace === 'cpu' ? row.twinShare > 0 ? 'same_car_impostor' : 'cpu' : k < 8 ? 'stream' : k < 14 ? 'lane' : k < 20 ? 'ring' : 'free';
        const observer = oldFrame && prevCam ? prevCam : cam.position.toArray();
        return [[(pv.x + 1) * cssW / 2, (pv.y + 1) * cssH / 2,
          Math.hypot(...row.position.map((v, i) => v - observer[i])), cls, row.slot, ...row.position, row.id, row.namespace, row.carId]];
      });
      const current = candidates(currentSources, false), previous = candidates(previousSources, true);
      for (; attributed < lightEvents.length; attributed += 1) {
        const e = lightEvents[attributed]; const ex = e.px[0] + C / 2; const ey = cssH - e.px[1] - C / 2;
        let best = null; let bd = 100; let candidateCount = 0;
        for (const q of e.type === 'lightPopOut' ? previous : current) { const d2 = (q[0] - ex) ** 2 + (q[1] - ey) ** 2; if (d2 < 100) candidateCount++; if (d2 < bd) { bd = d2; best = q; } }
        e.candidateCount = candidateCount; e.pixelOwnership = 'nearest source candidate';
        if (best) {
          e.dist = Math.round(best[2]); e.cls = best[3]; e.permanentId = best[8]; e.namespace = best[9]; e.nativeSlot = best[4];
          if (window.__POP_DUMP && e.type === 'lightPopIn' && e.dist > 450 && e.dist < 1300 && (window.__dumps ??= []).length < +window.__POP_DUMP) {
            const centreBuffer = [(e.px[0] + C / 2) * scaleX, H - (e.px[1] + C / 2) * scaleY];
            const crop = (b) => { const out = []; for (let y = 0; y < 48; y += 1) for (let x = 0; x < 48; x += 1) { const px = Math.min(W - 1, Math.max(0, Math.round(centreBuffer[0] - 24 + x))); const py = Math.min(H - 1, Math.max(0, Math.round(centreBuffer[1] + 23 - y))); const o = (py * W + px) * 4; out.push(b[o], b[o + 1], b[o + 2]); } return out; };
            window.__dumps.push({ e: { ...e }, cropSpace: '48x48 drawing-buffer pixels', centreBufferPx: centreBuffer, prev: crop(window.__prevBuf), cur: crop(buf) });
          }
          // Occlusion reveal / hide: popIn whose source was behind a tower last frame, popOut whose
          // source is behind one now. Those are correct occlusion, not pops.
          const prior = previousSources.find(row => row.id === best[8]), now = currentSources.find(row => row.id === best[8]);
          if (prior && prevVP) { const q = new V3(...prior.position).applyMatrix4(prevVP); e.idx = best[9] === 'gpu' ? best[10] : null; e.prevPx = [Math.round((q.x + 1) * cssW / 2), Math.round((1 - q.y) * cssH / 2)]; e.prevDist = Math.round(Math.hypot(...prior.position.map((v, i) => v - prevCam[i]))); e.curPxTop = [Math.round(best[0]), Math.round(cssH - best[1])]; e.t = [prevT, impMesh.material.uniforms.uTime.value]; e.prevLumaAtSrc = e.type === 'lightPopIn' && prev2 ? nbMax(prev2, Math.round(e.prevPx[0] / C), Math.round(e.prevPx[1] / C), 1) : null; }
          if (e.type === 'lightPopOut' && now) e.occluded = segOccluded(...cam.position.toArray(), ...now.position);
          else if (prevCam && prior) e.occluded = segOccluded(...prevCam, ...prior.position);
        } else e.cls = 'none';
      }
    };
    const origUpdate = a.scene.update;
    const origComposerRender = s.composer.render;
    // LAYER=traffic: mask the scene immediately before the composer render.
    // Render only traffic lights (CPU streaks and GPU impostors) with depth occluders:
    // towers, city trim batch, far-city cards, and hulls.
    // Masking occurs after traffic and city updates set visibility.
    // Restore exact visibility, background, and material flags in finally after that one render.
    // This removes the duplicate composer render.
    const keep = new Set([
      ...(window.__POP_NOCARDS ? [] : ['skyriver.city.impostors']),
      'skyriver.city.towers',
      'skyriver.city.trim',
      'skyriver.traffic.streaks',
      'skyriver.traffic.impostors',
      ...hulls.map((o) => o.name),
    ]);
    const only = window.__POP_ONLY ? new Set(window.__POP_ONLY.split(',')) : null;

    s.composer.render = function (dt) {
      if (window.__POP_LAYER === 'traffic') {
        const savedVisibility = [];
        const savedMaterials = [];
        const bg = s.scene.background;
        try {
          s.scene.traverse((o) => {
            if (o.isMesh && o.visible && !keep.has(o.name)) {
              savedVisibility.push({ obj: o, visible: o.visible });
              o.visible = false;
            }
            if (o.isMesh && o.visible && only && o.name.startsWith('skyriver.traffic.') && !only.has(o.name)) {
              savedVisibility.push({ obj: o, visible: o.visible });
              o.visible = false;
            }
          });
          s.scene.background = null;
          const visitedMaterials = new Set();
          s.scene.traverse((o) => {
            if (o.isMesh && o.visible && o.name !== 'skyriver.traffic.streaks' && o.name !== 'skyriver.traffic.impostors') {
              const mats = Array.isArray(o.material) ? o.material : [o.material];
              for (const m of mats) {
                if (m && !visitedMaterials.has(m)) {
                  visitedMaterials.add(m);
                  if (m.colorWrite !== false) {
                    savedMaterials.push({ material: m, colorWrite: m.colorWrite });
                    m.colorWrite = false;
                  }
                }
              }
            }
          });
          return origComposerRender.call(this, dt);
        } finally {
          for (const sm of savedMaterials) sm.material.colorWrite = sm.colorWrite;
          for (const sv of savedVisibility) sv.obj.visible = sv.visible;
          s.scene.background = bg;
        }
      }
      return origComposerRender.call(this, dt);
    };

    a.scene.update = function (tick, proj, alpha) {
      origUpdate.call(this, tick, proj, alpha);
      if (!window.__POP_NO_LIGHT) analyze(tick);
    };
    const events = [];
    const continuity = window.__skyriverPopContinuity;
    const identityAudit = { hullSamples: 0, hullSamplesWithCarId: 0, hullSamplesWithoutCarId: 0 };
    let prev = null;
    let rafId = null;
    const cancelQueuedRaf = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
    const end = performance.now() + secs * 1000;
    try {
      await new Promise((done, reject) => {
        const frame = () => {
          rafId = null;
          try {
            const tick = a.stats().tick;
            const state = a.stats();
            const snapshot = { tick, alpha: state.alpha, tier: state.tier, cameraWorld: Array.from(cam.matrixWorld.elements), cameraProjection: Array.from(cam.projectionMatrix.elements) };
            const cur = hulls.map((h) => ({ count: h.count, arr: h.instanceMatrix.array.slice(0, h.count * 16), fade: h.geometry.getAttribute('aFade').array.slice(0, h.count) }));
            const fade = streak.geometry.getAttribute('aCarFade');
            const position = streak.geometry.getAttribute('aCarPos');
            const lod = streak.geometry.getAttribute('aCarLod');
            const streakSamples = [];
            const carsAtPosition = new Map();
            for (let i = 0; i < streak.geometry.instanceCount; i += 1) {
              const carId = lod.array[i * lod.itemSize + 2];
              const point = Array.from(position.array.slice(i * position.itemSize, i * position.itemSize + 3));
              streakSamples.push({ carId, fade: fade.array[i * fade.itemSize], position: point });
              const key = point.join(',');
              carsAtPosition.set(key, carsAtPosition.has(key) ? null : carId);
            }
            const hullSamples = cur.flatMap((batch, mi) => Array.from({ length: batch.count }, (_, slot) => {
              const matrix = batch.arr.slice(slot * 16, (slot + 1) * 16);
              // Both arrays contain the same uploaded Float32 centre. Do not guess ambiguous IDs.
              const carId = carsAtPosition.get([matrix[12], matrix[13], matrix[14]].join(',')) ?? null;
              identityAudit.hullSamples += 1;
              identityAudit[carId === null ? 'hullSamplesWithoutCarId' : 'hullSamplesWithCarId'] += 1;
              return { mesh: hulls[mi].name, slot, carId, matrix, fade: batch.fade[slot] };
            }));
            counts.frames += 1;
            const hit = inside();
            if (hit >= 0) { counts.cameraInsideBuilding += 1; if (events.length < 400) events.push({ tick, type: 'cameraInsideBuilding', box: hit, cam: [cam.position.x, cam.position.y, cam.position.z].map((v) => +v.toFixed(1)) }); }
            if (prev) {
              for (let mi = 0; mi < hulls.length; mi += 1) {
                const P = prev.m[mi]; const C = cur[mi];
                if (P.count !== C.count) { counts.countChange += 1; events.push({ tick, type: 'countChange', mesh: hulls[mi].name, from: P.count, to: C.count }); }
              }
              for (const event of [
                ...continuity.compareHullFrames(prev.hulls, hullSamples, point => proj(...point)),
                ...continuity.compareStreakFrames(prev.streaks, streakSamples, point => proj(...point)),
              ]) {
                counts[event.type] += 1;
                if (events.length < 400) events.push({ tick, ...event, previousFrame: prev.snapshot, currentFrame: snapshot });
              }
            }
            prev = { m: cur, hulls: hullSamples, streaks: streakSamples, snapshot };
            if (performance.now() < end) {
              rafId = requestAnimationFrame(frame);
            } else {
              cancelQueuedRaf();
              done();
            }
          } catch (error) {
            cancelQueuedRaf();
            reject(error);
          }
        };
        rafId = requestAnimationFrame(frame);
      });
    } finally {
      cancelQueuedRaf();
      s.composer.render = origComposerRender;
      a.scene.update = origUpdate;
    }
    const impostorEvents = lightEvents.filter(e => ['stream','lane','ring','free','same_car_impostor'].includes(e.cls) && e.occluded === false).map(e => ({...e, eventClass: 'impostorPop'}));
    counts.impostorPop = window.__POP_LAYER === 'traffic' ? impostorEvents.length : null;
    return {
      counts,
      identityAudit,
      hullDissolve: 'interleaved-gradient-noise',
      impostorAttributionEnabled: window.__POP_LAYER === 'traffic',
      trafficLayerDiagnostic: {
        enabled: window.__POP_LAYER === 'traffic',
        description: 'Controlled visibility and colorWrite masking during composer render.',
        singleRender: true,
        occluders: ['skyriver.city.towers', 'skyriver.city.trim', ...(window.__POP_NOCARDS ? [] : ['skyriver.city.impostors']), 'hulls'],
        trimInstances: trim.count,
      },
      limitations: [
        'Counts cannot certify a pop-free sequence.',
        'Current nearest-body candidate attribution and tower-only CPU occlusion lack full raster ownership.',
        'Candidate attribution matches nearby bodies without full raster proof.'
      ],
      events,
      lightEvents,
      impostorEvents,
      endTick: a.stats().tick,
      towers: n,
      dumps: window.__dumps || []
    };
  }, secs);
  result.display = await page.evaluate(() => {
    const a = window.__skyriver; const r = a.scene.renderer; const gl = r.getContext();
    const size = { x: 0, y: 0, set(x, y) { this.x = x; this.y = y; return this; } };
    r.getSize(size);
    return { devicePixelRatio: window.devicePixelRatio, rendererPixelRatio: r.getPixelRatio(), cssSize: [size.x, size.y], drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], maxPixelRatio: a.scene.renderSettings().maxPixelRatio };
  });
  result.settings = { cellUnit: 'CSS px', eventCoordinateUnit: 'CSS px', sourceCoordinateUnit: 'CSS px', previousSourceCoordinateUnit: 'CSS px', cellCssPx: 4, neighborRadiusCells: 3, searchRadiusCssPx: 12, attributionRadiusCssPx: 10, HI: 170, LO: 60 };
  result.logs = logs; result.adapter = logs.find(x => x.includes('gl adapter')); fs.writeFileSync(out, JSON.stringify(result, null, 1));
  const ticks = result.events.filter((e) => e.type === 'cameraInsideBuilding').map((e) => e.tick);
  console.log(JSON.stringify(result.counts), 'insideTicks', ticks.length ? `${Math.min(...ticks)}..${Math.max(...ticks)} (${[...new Set(ticks.map((t) => (t / 30).toFixed(1)))].join(',')}s)` : 'none');
  } finally {
    if (browser) await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
