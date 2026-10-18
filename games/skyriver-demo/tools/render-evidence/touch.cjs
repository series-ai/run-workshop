'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { localThree } = require('./pilot.cjs');
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Control the real frame loop. Do not write simulation or control state.
function installClock() {
  const app = window.__skyriver;
  app.suspend();
  const nativeRaf = window.requestAnimationFrame, nativeCancel = window.cancelAnimationFrame;
  let serial = 0, now = performance.now(), frames = 0;
  const pending = new Map(), events = [], canvas = document.querySelector('canvas'), eventTarget = canvas.ownerDocument;
  const record = event => events.push({ type: event.type, id: event.pointerId, pointerType: event.pointerType, x: event.clientX, y: event.clientY });
  const types = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture'];
  for (const type of types) eventTarget.addEventListener(type, record, true);
  window.requestAnimationFrame = callback => { pending.set(++serial, callback); return serial; };
  window.cancelAnimationFrame = id => pending.delete(id);
  app.resume();
  window.__touchLab = {
    events,
    step(count) {
      for (let i = 0; i < count; i++) {
        now += 1000 / 60;
        const callbacks = [...pending.values()]; pending.clear();
        if (!callbacks.length) throw Error('TOUCH_REAL_FRAME_LOOP_FLOOR');
        for (const callback of callbacks) callback(now);
        frames++;
      }
      return frames;
    },
    close() { app.suspend(); for (const type of types) eventTarget.removeEventListener(type, record, true); window.requestAnimationFrame = nativeRaf; window.cancelAnimationFrame = nativeCancel; },
  };
}

async function driveTouch(page, { capture = async () => {}, clock = true } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const step = count => page.evaluate(count => window.__touchLab.step(count), count);
  if (clock) await page.evaluate(installClock);
  const read = () => page.evaluate(() => {
    const app = window.__skyriver, state = app.renderState().current;
    const forward = app.scene.camera.getWorldDirection(new window.THREE.Vector3());
    const cameraYaw = Math.atan2(forward.x, forward.z) / (2 * Math.PI);
    const difference = cameraYaw - state.flight.yaw;
    return { input: app.session.peekInput(), touch: app.touchState?.() ?? null, flight: { ...state.flight },
      cameraYaw, cameraPitch: Math.asin(forward.y) / (2 * Math.PI),
      cameraOffsetYaw: difference - Math.round(difference), quaternion: app.scene.camera.quaternion.toArray(),
      tick: state.tick, stats: app.stats() };
  });
  const points = new Map(), nativeIds = new Map();
  const wirePoint = (id, p) => ({ id, x: p[0], y: p[1], radiusX: 5, radiusY: 5, force: 1 });
  const boundary = () => page.evaluate(() => window.__touchLab.events.length);
  const observed = (index, expected) => page.waitForFunction(({ index, expected }) => expected.every(want =>
    window.__touchLab.events.slice(index).some(event => event.type === want.type &&
      (want.id == null || event.id === want.id) && (want.x == null || Math.abs(event.x - want.x) < .02) &&
      (want.y == null || Math.abs(event.y - want.y) < .02))), { index, expected }, { polling: 10, timeout: 5000 });
  const dispatch = (type, contacts = [...points].map(([id, p]) => wirePoint(id, p))) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: contacts });
  const down = async (id, x, y) => {
    const index = await boundary(); points.set(id, [x, y]); await dispatch('touchStart');
    await observed(index, [{ type: 'pointerdown', x, y }]);
    nativeIds.set(id, await page.evaluate(index => window.__touchLab.events.slice(index).find(event => event.type === 'pointerdown').id, index));
  };
  const move = async entries => {
    const index = await boundary(), expected = [];
    for (const [id, x, y] of entries) {
      const prior = points.get(id);
      if (!prior || prior[0] !== x || prior[1] !== y) expected.push({ type: 'pointermove', id: nativeIds.get(id), x, y });
      points.set(id, [x, y]);
    }
    await dispatch('touchMove'); await observed(index, expected);
  };
  const up = async id => {
    const index = await boundary(), nativeId = nativeIds.get(id), contact = wirePoint(id, points.get(id));
    // Chromium accepts the changed contact for a partial release.
    await dispatch('touchEnd', points.size === 1 ? [] : [contact]);
    await observed(index, [{ type: 'pointerup', id: nativeId }]); points.delete(id); nativeIds.delete(id);
  };
  const cancel = async () => {
    if (!points.size) return;
    const index = await boundary(), expected = [...nativeIds.values()].map(id => ({ type: 'pointercancel', id }));
    await dispatch('touchCancel', []); await observed(index, expected); points.clear(); nativeIds.clear();
  };
  const clear = async () => { await cancel(); await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await step(60); };
  const cameraSize = sample => sample.touch ? Math.hypot(sample.touch.lookYaw, sample.touch.lookPitch) : Math.hypot(sample.cameraOffsetYaw, sample.cameraPitch - sample.flight.pitch);
  const result = { neutral: {}, curve: {}, camera: {}, settle: {}, renderReturn: {}, transition: {}, lifecycle: {}, failures: [], frames: 0 };
  const check = (condition, name, detail) => { if (!condition) result.failures.push({ name, detail }); };
  try {
    await clear();
    const beforeTap = await read();
    await down(1, 140, 650); await step(1); const tapDown = await read();
    await up(1); await step(1); const tapReleased = await read();
    const beforeHold = await read();
    await down(1, 140, 650); await step(60); const lowHeld = await read();
    await capture('canvas-low-hold', lowHeld);
    await up(1); await step(1); const lowReleased = await read();
    const button = await page.getByRole('button', { name: 'boost', exact: true }).boundingBox();
    if (!button) throw Error('TOUCH_HUD_BOOST_BUTTON_PRESENT');
    await down(2, button.x + button.width / 2, button.y + button.height / 2); await step(2); const hudHeld = await read();
    await capture('hud-boost-held', hudHeld);
    await up(2); await step(1); const hudReleased = await read();
    result.neutral = { beforeTap, tapDown, tapReleased, lowHeld, lowReleased, hudHeld, hudReleased, button, heldTicks: lowHeld.tick - beforeHold.tick };
    const sameInput = sample => JSON.stringify(sample.input) === JSON.stringify(beforeTap.input);
    check(sameInput(tapDown) && sameInput(tapReleased), 'TOUCH_FREE_CANVAS_TAP_NO_FLIGHT_ACTION', result.neutral);
    check(sameInput(lowHeld) && sameInput(lowReleased), 'TOUCH_FREE_CANVAS_HOLD_NO_FLIGHT_ACTION', result.neutral);
    check(result.neutral.heldTicks >= 25, 'TOUCH_NEUTRAL_HOLD_SIMULATION_TICK_FLOOR', result.neutral.heldTicks);
    check(button.width >= 44 && button.height >= 40, 'TOUCH_HUD_BOOST_TARGET_FLOOR', button);
    check(hudHeld.input.boost && !hudReleased.input.boost, 'TOUCH_EXPLICIT_HUD_BOOST_HOLD_RELEASE', result.neutral);

    await clear();
    const radius = 390 * .22, start = [200, 650];
    await down(1, ...start);
    await move([[1, start[0] - radius * .04, start[1]]]); await step(1); const dead = await read();
    await move([[1, start[0] - radius * .4, start[1]]]); await step(1); const fine = await read();
    await move([[1, start[0] - 140, start[1]]]); await step(6); const full = await read();
    await capture('steer', full);
    await up(1); await step(1); const released = await read();
    await step(59); const rested = await read();
    result.curve = { radius, dead, fine, full, released, rested, expectedFine: ((.4 - .08) / .92) ** 1.6 };
    check(Math.abs(dead.input.yawRate) <= 1e-8, 'TOUCH_DEAD_ZONE', dead);
    check(fine.input.yawRate >= .1 && fine.input.yawRate <= .25, 'TOUCH_FINE_STEERING_FLOOR', fine);
    check(Math.abs(fine.input.yawRate - result.curve.expectedFine) <= .015, 'TOUCH_SHARED_MOUSE_CURVE', result.curve);
    check(full.input.yawRate >= .99, 'TOUCH_FULL_STEERING_FLOOR', full);
    check(released.input.yawRate > .1 && released.input.yawRate < full.input.yawRate, 'TOUCH_RELEASE_TAIL_FLOOR', released);
    check(Math.abs(rested.input.yawRate) <= .003, 'TOUCH_RELEASE_REST', rested);

    await clear();
    await down(1, 100, 300); await down(2, 240, 300);
    const cameraBefore = await read();
    await move([[1, 180, 340], [2, 320, 340]]); await step(4);
    const cameraHeld = await read(); await capture('camera', cameraHeld);
    const cameraQuaternionDelta = Math.hypot(...cameraHeld.quaternion.map((value, index) => value - cameraBefore.quaternion[index]));
    const flightYawDelta = cameraHeld.flight.yaw - cameraBefore.flight.yaw;
    const flightPitchDelta = cameraHeld.flight.pitch - cameraBefore.flight.pitch;
    result.camera = { before: cameraBefore, held: cameraHeld, magnitude: cameraSize(cameraHeld), cameraQuaternionDelta, flightYawDelta, flightPitchDelta };
    check(cameraQuaternionDelta >= .01, 'TOUCH_DRAWN_CAMERA_ROTATION_FLOOR', result.camera);
    check(Math.abs(flightYawDelta) <= 1e-8 && Math.abs(flightPitchDelta) <= 1e-8, 'TOUCH_CAMERA_FIXED_FLIGHT_HEADING', result.camera);
    check(Math.abs(cameraHeld.input.yawRate) <= 1e-8 && Math.abs(cameraHeld.input.pitchRate) <= 1e-8,
      'TOUCH_TWO_CAMERA_ZERO_STEER', cameraHeld);
    check(result.camera.magnitude >= .02, 'TOUCH_TWO_CAMERA_LOOK_FLOOR', cameraHeld);
    check(!cameraHeld.input.boost, 'TOUCH_TWO_CAMERA_ZERO_BOOST', cameraHeld);
    if (cameraHeld.touch) check(cameraHeld.touch.lookYaw <= -.02 && cameraHeld.touch.lookPitch <= -.005,
      'TOUCH_CAMERA_RIGHT_DOWN_DIRECTION', cameraHeld.touch);

    // Measure the rendered return with a fixed flight heading.
    await up(2); await up(1);
    const renderSamples = [];
    for (let frame = 1; frame <= 60; frame++) {
      await step(1); const sample = await read();
      const yaw = sample.cameraYaw - cameraBefore.cameraYaw;
      const renderedMagnitude = Math.hypot(yaw - Math.round(yaw), sample.cameraPitch - cameraBefore.cameraPitch);
      renderSamples.push({ frame, renderedMagnitude, ...sample });
    }
    result.renderReturn = { baseline: cameraBefore, held: cameraHeld, samples: renderSamples };
    check(renderSamples[0].renderedMagnitude >= .01, 'TOUCH_RENDERED_RETURN_FIRST_FRAME_FLOOR', renderSamples[0]);
    check(renderSamples.at(-1).renderedMagnitude <= .003, 'TOUCH_RENDERED_RETURN_REST', renderSamples.at(-1));
    check(renderSamples.every(sample => Math.abs(sample.flight.yaw - cameraBefore.flight.yaw) <= 1e-8 && Math.abs(sample.flight.pitch - cameraBefore.flight.pitch) <= 1e-8), 'TOUCH_RENDERED_RETURN_FIXED_FLIGHT_HEADING', renderSamples);

    // Keep a new steering contact active during all 60 camera return frames.
    await clear();
    await down(1, 100, 300); await down(2, 240, 300);
    await move([[1, 180, 340], [2, 320, 340]]); await step(4);
    const secondHeld = await read();
    await up(2); await up(1);
    await down(3, 200, 300); await move([[3, 100, 300]]);
    const samples = [];
    for (let frame = 1; frame <= 60; frame++) { await step(1); const sample = await read(); samples.push({ frame, magnitude: cameraSize(sample), ...sample }); }
    await capture('camera-settle', samples.at(-1));
    result.settle = { heldMagnitude: cameraSize(secondHeld), samples };
    check(result.settle.heldMagnitude >= .02, 'TOUCH_CAMERA_RETURN_START_FLOOR', result.camera);
    check(samples[0].magnitude >= .01, 'TOUCH_CAMERA_RETURN_FIRST_FRAME_FLOOR', samples[0]);
    check(samples.every(row => row.input.yawRate >= .99), 'TOUCH_STEERING_DURING_RETURN_FLOOR', samples);
    check(samples.at(-1).magnitude <= .003, 'TOUCH_CAMERA_RETURN_REST', samples.at(-1));
    if (cameraHeld.touch) {
      check(samples.every((row, index) => index === 0 || row.magnitude <= samples[index - 1].magnitude + 1e-7), 'TOUCH_CAMERA_RETURN_MONOTONIC', samples);
      check(samples[11].magnitude >= .004 && samples[11].magnitude < result.settle.heldMagnitude * .6,
        'TOUCH_CAMERA_RETURN_DAMPED_FLOOR', samples[11]);
    }
    await up(3);

    await clear();
    await down(1, 140, 650); await step(2); const lowHeldNeutral = await read();
    await down(2, 250, 650); await move([[1, 180, 670], [2, 290, 670]]); await step(2); const two = await read();
    await down(3, 60, 400); await move([[3, 90, 420]]); await step(1); const third = await read();
    await up(3); await up(2); const rebased = await read();
    await move([[1, 95, 670]]); await step(2); const backToOne = await read();
    result.transition = { lowHeldNeutral, two, third, rebased, backToOne, lookMagnitude: cameraSize(two) };
    check(!lowHeldNeutral.input.boost && lowHeldNeutral.input.yawRate === 0 && lowHeldNeutral.input.pitchRate === 0, 'TOUCH_LOWER_HOLD_IS_NEUTRAL', lowHeldNeutral);
    check(!two.input.boost && Math.abs(two.input.yawRate) <= 1e-8 && Math.abs(two.input.pitchRate) <= 1e-8,
      'TOUCH_NEUTRAL_HOLD_TO_TWO_CAMERA', two);
    check(result.transition.lookMagnitude >= .01, 'TOUCH_NEUTRAL_HOLD_TO_CAMERA_LOOK_FLOOR', two);
    check(!third.input.boost && Math.abs(third.input.yawRate) <= 1e-8, 'TOUCH_THIRD_CONTACT_SAFE', third);
    check(Math.abs(rebased.input.yawRate) <= 1e-8, 'TOUCH_TWO_TO_ONE_REBASE', rebased);
    check(backToOne.input.yawRate >= .9, 'TOUCH_TWO_TO_ONE_STEER_FLOOR', backToOne);

    await clear();
    await down(1, 200, 300); await move([[1, 80, 300]]); await step(1); const beforeCancel = await read();
    await cancel(); await step(1); const cancelled = await read();
    await down(2, 200, 300); await move([[2, 80, 300]]);
    await observed(0, [{ type: 'gotpointercapture', id: nativeIds.get(2) }]);
    await step(1); const beforeCaptureLoss = await read();
    const lostCaptures = await page.evaluate(() => {
      const canvas = document.querySelector('canvas');
      const id = window.__touchLab.events.filter(event => event.type === 'pointerdown').at(-1)?.id;
      if (id == null || !canvas.hasPointerCapture(id)) return 0;
      canvas.releasePointerCapture(id); return 1;
    });
    await move([[2, 79, 300]]);
    await observed(0, [{ type: 'lostpointercapture', id: nativeIds.get(2) }]);
    await step(1); const captureLost = await read();
    result.lifecycle = { beforeCancel, cancelled, beforeCaptureLoss, lostCaptures, captureLost, nativeEvents: await page.evaluate(() => window.__touchLab.events) };
    check(beforeCancel.input.yawRate >= .99 && beforeCaptureLoss.input.yawRate >= .99, 'TOUCH_CANCEL_ACTIVE_INPUT_FLOOR', result.lifecycle);
    check(Math.abs(cancelled.input.yawRate) <= 1e-8 && !cancelled.input.boost, 'TOUCH_CANCEL_CLEARS_INPUT', cancelled);
    check(lostCaptures >= 1, 'TOUCH_REAL_CAPTURE_RELEASE_FLOOR', lostCaptures);
    check(!captureLost.input.boost && Math.abs(captureLost.input.yawRate) <= 1e-8, 'TOUCH_LOST_CAPTURE_CLEARS_INPUT', captureLost);
    await cancel();
    result.frames = await step(1);
    return result;
  } catch (error) {
    error.touchResult = result;
    try { error.nativeEvents = await page.evaluate(() => window.__touchLab.events); } catch {}
    throw error;
  } finally {
    try { await cdp.detach(); } catch {}
    if (clock) { try { await page.evaluate(() => window.__touchLab.close()); } catch {} }
  }
}

async function probeAutopilotHold(page) {
  await page.evaluate(installClock);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: 140, y: 650 }] });
    await page.waitForFunction(() => window.__touchLab.events.some(event => event.type === 'pointerdown' && Math.abs(event.x - 140) < .02 && Math.abs(event.y - 650) < .02), null, { polling: 10, timeout: 5000 });
    const held = await page.evaluate(() => { window.__touchLab.step(2); return { mode: window.__skyriver.stats().mode, input: window.__skyriver.session.peekInput() }; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForFunction(() => window.__touchLab.events.some(event => event.type === 'pointerup'), null, { polling: 10, timeout: 5000 });
    const released = await page.evaluate(() => { window.__touchLab.step(1); return { mode: window.__skyriver.stats().mode, input: window.__skyriver.session.peekInput() }; });
    return { held, released };
  } finally { await cdp.detach(); await page.evaluate(() => window.__touchLab.close()); }
}

async function preparePage(page, errors) {
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    const shim = localThree();
    await page.addInitScript(() => {
      window.__touchLabNativeDpr = window.devicePixelRatio;
      window.__rundotGameLibrariesConfig = { enabled: true, required: ['three@0.170.0'], manifest: { 'three@0.170.0': { assetKey: 'library:three@0.170.0', cdnPath: 'three/r170/three.min.js', globalVar: 'THREE', loadStage: 0 } }, cdnBase: 'https://venus-static-01293ak.web.app/libs', useHost: false, debug: false };
    });
    await page.route('**/three/r170/three.min.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: shim }));
}

async function runTouch(url, output, { probeModes = true, beforeDrive, signal, onPage } = {}) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const started = Date.now(), folder = path.resolve(output); fs.mkdirSync(folder, { recursive: true });
  const report = { url, viewport: { width: 390, height: 840 }, deviceScaleFactor: 1, errors: [], images: [], pass: false };
  let browser, page, onAbort;
  const prepare = page => preparePage(page, report.errors);
  const boot = async (page, target) => {
    await page.goto(target.href, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__skyriver?.stats().firstFrameMs != null, null, { timeout: 60000 });
  };
  const help = page => page.evaluate(() => {
    const hint = document.querySelector('.skyriver-hud__hint'), rect = hint.getBoundingClientRect();
    return {
    fit: { width: rect.width, height: rect.height, clientWidth: hint.clientWidth, scrollWidth: hint.scrollWidth, clientHeight: hint.clientHeight, scrollHeight: hint.scrollHeight, left: rect.left, right: rect.right, viewportWidth: innerWidth },
    preset: document.querySelector('.skyriver-hud__preset[aria-label^="Controls:"]')?.textContent,
    desktop: document.querySelector('.skyriver-hud__hint-desktop')?.textContent,
    touch: document.querySelector('.skyriver-hud__hint-touch')?.textContent,
    coarse: matchMedia('(pointer: coarse)').matches, mode: window.__skyriver.stats().mode,
  }; });
  try {
    if (signal?.aborted) throw signal.reason || new Error('TOUCH_ABORTED');
    const launchPromise = chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    if (signal) {
      onAbort = () => {
        launchPromise.then(b => b.close().catch(() => {})).catch(() => {});
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }
    browser = await launchPromise;
    if (signal?.aborted) throw signal.reason || new Error('TOUCH_ABORTED');
    page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    if (onPage) await onPage(page);
    await prepare(page);
    const target = new URL(url); target.searchParams.set('controls', 'touch'); target.searchParams.set('mode', 'freefly'); target.searchParams.set('tier', 'low');
    await boot(page, target);
    await page.evaluate(() => window.__skyriver.suspend());
    if (beforeDrive) {
      if (signal?.aborted) throw signal.reason || new Error('TOUCH_ABORTED');
      await new Promise((resolve, reject) => {
        const abortHandler = () => reject(signal.reason || new Error('TOUCH_ABORTED'));
        signal?.addEventListener('abort', abortHandler, { once: true });
        Promise.resolve().then(() => typeof beforeDrive === "function" ? beforeDrive() : beforeDrive)
          .then(resolve, reject)
          .finally(() => signal?.removeEventListener('abort', abortHandler));
      });
      if (signal?.aborted) throw signal.reason || new Error('TOUCH_ABORTED');
    }
    const free = await help(page);
    report.result = await driveTouch(page, { capture: async (label, sample) => {
      const file = `${label}.png`; await page.screenshot({ path: path.join(folder, file), timeout: 15000 });
      report.images.push({ label, file, tick: sample.tick, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(folder, file))).digest('hex') });
    } });
    report.freeHelp = free;
    if (probeModes) {
    target.searchParams.delete('controls'); target.searchParams.set('mode', 'autopilot');
    await boot(page, target); await page.evaluate(() => window.__skyriver.suspend());
    const coarseAuto = await help(page);
    const autopilotHold = await probeAutopilotHold(page);
    await page.close();
    page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, hasTouch: false });
    if (onPage) await onPage(page);
    await prepare(page); target.searchParams.set('controls', 'touch'); target.searchParams.set('mode', 'freefly');
    await boot(page, target); await page.evaluate(() => window.__skyriver.suspend());
    const desktopFree = await help(page);
    report.modes = { free, coarseAuto, desktopFree, autopilotHold };
    const modeCheck = (condition, name) => { if (!condition) report.result.failures.push({ name, detail: report.modes }); };
    modeCheck([free, coarseAuto, desktopFree].every(mode => mode.fit.width >= 100 && mode.fit.scrollWidth <= mode.fit.clientWidth + 1 && mode.fit.scrollHeight <= mode.fit.clientHeight + 1 && mode.fit.left >= 0 && mode.fit.right <= mode.fit.viewportWidth), 'TOUCH_FULL_HELP_FITS');
    modeCheck(autopilotHold.held.mode === 0 && autopilotHold.held.input.boost && !autopilotHold.released.input.boost, 'TOUCH_AUTOPILOT_LOWER_HOLD_BOOST');
    modeCheck(/touch/i.test(coarseAuto.preset) && coarseAuto.coarse && coarseAuto.mode === 0, 'TOUCH_COARSE_DEFAULT');
    modeCheck(/touch/i.test(desktopFree.preset) && !desktopFree.coarse, 'TOUCH_EXPLICIT_DESKTOP_PRESET');
    modeCheck(/one finger drag.*steer/.test(free.touch) && /two finger drag.*camera/.test(free.touch) && /returns slowly/.test(free.touch) && /boost: button/.test(free.touch) && /tap: no flight action/.test(free.touch) && /mode: back to autopilot/.test(free.touch), 'TOUCH_FREE_HELP');
    modeCheck(/two finger drag.*camera/.test(coarseAuto.touch) && /returns slowly/.test(coarseAuto.touch) && /free flight to steer/.test(coarseAuto.touch) && /hold low: boost/.test(coarseAuto.touch), 'TOUCH_AUTOPILOT_HELP');
    }
    report.pass = report.result.failures.length === 0 && report.errors.length === 0;
  } catch (error) { report.failure = error.stack || error.message || String(error); report.result = error.touchResult; report.nativeEvents = error.nativeEvents; }
  finally {
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
    if (browser) { try { await browser.close(); } catch {} }
    report.elapsedMs = Date.now() - started;
    fs.writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
    fs.writeFileSync(path.join(folder, 'report.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Touch control proof</title><style>body{margin:0;background:#07121c;color:#d8e9f7;font:15px/1.5 system-ui}main{max-width:1440px;margin:auto;padding:24px}.strip{display:flex;gap:16px}figure{margin:0;flex:1;min-width:0}img{width:100%;max-width:390px}pre{overflow:auto}h1{color:#83e7ff}@media(max-width:600px){main{padding:12px}.strip{display:block}figure{margin-bottom:20px}}</style><main><h1>Touch controls: ${report.pass ? 'GREEN' : 'RED'}</h1><p>Real app. CDP touch contacts. Real frame loop. 390 by 840 pixels.</p><div class="strip">${report.images.map(row => `<figure><img src="${row.file}" alt="${row.label}"><figcaption>${row.label} · tick ${row.tick} · ${row.sha256.slice(0, 12)}</figcaption></figure>`).join('')}</div><h2>Measurements</h2><pre>${escape(JSON.stringify(report, null, 2))}</pre></main></html>`);
  }
  return report;
}
async function runTouchPerformance(url, output, { cpuRate = 4 } = {}) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const folder = path.resolve(output); fs.mkdirSync(folder, { recursive: true });
  const report = { url, viewport: { width: 390, height: 840 }, requestedDpr: 3, cpuRate,
    environment: 'Desktop GPU browser emulation. This is not a Samsung S23 device measurement.',
    clock: 'Native requestAnimationFrame and native performance.now. No frame clock override.', errors: [], stages: [], pass: false };
  const browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
  let cdp;
  try {
    const page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
    await preparePage(page, report.errors); cdp = await page.context().newCDPSession(page);
    const target = new URL(url); target.searchParams.set('controls', 'touch'); target.searchParams.set('mode', 'freefly'); target.searchParams.set('tier', 'low');
    await page.goto(target.href, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__skyriver?.stats().firstFrameMs != null, null, { timeout: 60000 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
    report.cpuThrottleScope = 'Apply CPU throttling after the first real frame. Warm up 30 native frames before measurement.';
    await page.evaluate(() => new Promise(resolve => { let frames = 0; const sample = () => { if (++frames === 30) resolve(); else requestAnimationFrame(sample); }; requestAnimationFrame(sample); }));
    report.device = await page.evaluate(() => {
      const app = window.__skyriver, renderer = app.scene.renderer, gl = renderer.getContext(), debug = gl.getExtension('WEBGL_debug_renderer_info');
      return { viewport: [innerWidth, innerHeight], nativeDpr: window.__touchLabNativeDpr, dpr: devicePixelRatio, coarse: matchMedia('(pointer: coarse)').matches,
        pixelRatio: renderer.getPixelRatio(), drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
        gpuVendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR), stats: app.stats() };
    });
    await page.evaluate(() => {
      window.__touchPerfEvents = [];
      for (const type of ['pointerdown', 'pointermove', 'pointerup']) document.querySelector('canvas').addEventListener(type, event => window.__touchPerfEvents.push({ type: event.type, x: event.clientX, y: event.clientY }));
    });
    const points = new Map();
    const send = async type => {
      const index = await page.evaluate(() => window.__touchPerfEvents.length), contacts = [...points].map(([id, p]) => ({ id, x: p[0], y: p[1], radiusX: 5, radiusY: 5, force: 1 }));
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: contacts });
      await page.waitForFunction(({ index, type, contacts }) => {
        const events = window.__touchPerfEvents.slice(index);
        return type === 'touchMove' ? contacts.every(point => events.some(event => event.type === 'pointermove' && Math.abs(event.x - point.x) < .02 && Math.abs(event.y - point.y) < .02)) :
          events.some(event => event.type === (type === 'touchStart' ? 'pointerdown' : 'pointerup'));
      }, { index, type, contacts }, { polling: 10, timeout: 5000 });
    };
    const stage = async name => {
      const row = await page.evaluate(async name => {
        const app = window.__skyriver, before = app.stats(), started = performance.now(), samples = [];
        let prior = started;
        await new Promise(resolve => {
          const sample = () => {
            const now = performance.now(), stats = app.stats(), gl = app.scene.renderer.getContext();
            const towers = app.scene.scene.getObjectByName('skyriver.city.towers');
            samples.push({ dtMs: now - prior, frame: stats.frames, tick: app.renderState().current.tick, draws: stats.drawCalls,
              cars: stats.cars, towers: towers?.visible ? towers.count : 0, glError: gl.getError(),
              input: { ...app.session.peekInput() }, touch: app.touchState ? { ...app.touchState() } : null,
              cameraQuaternion: app.scene.camera.quaternion.toArray() });
            prior = now;
            if (samples.length === 90) resolve(); else requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
        });
        const elapsedMs = performance.now() - started, after = app.stats();
        const intervals = samples.map(sample => sample.dtMs).sort((a, b) => a - b);
        return { name, elapsedMs, nativeFrames: samples.length, renderedFrames: after.frames - before.frames,
          averageMs: intervals.reduce((sum, value) => sum + value, 0) / intervals.length,
          p95Ms: intervals[Math.ceil(intervals.length * .95) - 1],
          nativeFps: samples.length * 1000 / elapsedMs, renderedFps: (after.frames - before.frames) * 1000 / elapsedMs,
          minimumDraws: Math.min(...samples.map(sample => sample.draws)), maximumDraws: Math.max(...samples.map(sample => sample.draws)),
          minimumCars: Math.min(...samples.map(sample => sample.cars)), minimumTowers: Math.min(...samples.map(sample => sample.towers)), samples };
      }, name);
      row.image = `${name}.png`; await page.screenshot({ path: path.join(folder, row.image), timeout: 15000 });
      report.stages.push(row); console.log(`TOUCH PERF ${name}: ${row.renderedFps.toFixed(1)} rendered fps; p95 ${row.p95Ms.toFixed(1)} ms`);
    };
    points.set(1, [200, 300]); await send('touchStart'); points.set(1, [70, 300]); await send('touchMove');
    await stage('one-finger-steer');
    points.set(2, [250, 300]); await send('touchStart'); points.set(1, [110, 320]); points.set(2, [290, 320]); await send('touchMove');
    await stage('two-finger-camera');
    points.clear(); await send('touchEnd'); await stage('camera-return');
    const samples = report.stages.flatMap(stage => stage.samples);
    report.nativeFrames = samples.length;
    report.renderedFrames = report.stages.reduce((sum, stage) => sum + stage.renderedFrames, 0);
    report.elapsedMs = report.stages.reduce((sum, stage) => sum + stage.elapsedMs, 0);
    report.renderedFps = report.renderedFrames * 1000 / report.elapsedMs;
    report.minimumDraws = Math.min(...samples.map(sample => sample.draws));
    report.maximumDraws = Math.max(...samples.map(sample => sample.draws));
    report.glErrors = samples.filter(sample => sample.glError !== 0).map(sample => sample.glError);
    const steer = report.stages[0].samples, camera = report.stages[1].samples, returned = report.stages[2].samples.at(-1);
    report.handling = { minimumSteer: Math.min(...steer.map(sample => sample.input.yawRate)),
      maximumCameraSteer: Math.max(...camera.map(sample => Math.hypot(sample.input.yawRate, sample.input.pitchRate))),
      minimumCameraLook: Math.min(...camera.map(sample => Math.hypot(sample.touch?.lookYaw ?? 0, sample.touch?.lookPitch ?? 0))),
      finalCameraLook: Math.hypot(returned.touch?.lookYaw ?? 0, returned.touch?.lookPitch ?? 0) };
    report.pass = report.nativeFrames >= 270 && report.renderedFrames >= 90 && report.minimumDraws >= 1 && report.maximumDraws <= 32 &&
      samples.every(sample => sample.cars >= 1 && sample.towers >= 100) && report.glErrors.length === 0 && report.errors.length === 0 &&
      report.handling.minimumSteer >= .99 && report.handling.maximumCameraSteer <= 1e-8 &&
      report.handling.minimumCameraLook >= .01 && report.handling.finalCameraLook <= .003;
  } catch (error) { report.failure = error.stack; }
  finally {
    if (cdp) { try { await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); await cdp.detach(); } catch {} }
    await browser.close();
    fs.writeFileSync(path.join(folder, 'performance.json'), JSON.stringify(report, null, 2));
    fs.writeFileSync(path.join(folder, 'performance.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Touch mobile performance</title><style>body{margin:24px;background:#07121c;color:#d8e9f7;font:15px/1.5 system-ui}main{max-width:1440px;margin:auto}.strip{display:flex;gap:16px}figure{flex:1;margin:0}img{width:100%;max-width:390px}pre{overflow:auto}@media(max-width:600px){.strip{display:block}}</style><main><h1>Touch mobile performance: ${report.pass ? 'GREEN' : 'RED'}</h1><p>${report.environment}</p><p>390 by 840 pixels. Requested DPR 3. CPU rate ${cpuRate}. Native frame clock.</p><p>Work and error checks set this result. Frame rate is a measured value.</p><div class="strip">${report.stages.map(stage => `<figure><img src="${stage.image}" alt="${stage.name}"><figcaption>${stage.name} · ${stage.renderedFps.toFixed(1)} rendered fps · p95 ${stage.p95Ms.toFixed(1)} ms</figcaption></figure>`).join('')}</div><pre>${escape(JSON.stringify(report, null, 2))}</pre></main></html>`);
  }
  return report;
}

module.exports = { runTouch, driveTouch, runTouchPerformance };
if (require.main === module) {
  const [url, output] = process.argv.slice(2);
  if (!url || !output) throw Error('Usage: node tools/render-evidence/touch.cjs BUILD_URL OUTPUT_DIRECTORY [--core-only | --performance]');
  const run = process.argv.includes('--performance') ? runTouchPerformance :
    (url, output) => runTouch(url, output, { probeModes: !process.argv.includes('--core-only') });
  run(url, output).then(report => { console.log(JSON.stringify({ pass: report.pass, failure: report.failure, failures: report.result?.failures.map(row => row.name) })); process.exitCode = report.pass ? 0 : 1; }).catch(error => { console.error(error); process.exitCode = 1; });
}
