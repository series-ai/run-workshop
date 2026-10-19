'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const http = require('node:http');
const { installPilot } = require('../../tests/support/pilot-browser.cjs');

const SCENARIOS = ['Boot in autopilot', 'Mouse aim, control presets, touch drive, and platform controller input', 'Throttle, thrust, boost, and brake', 'Drawn building contact and slide',
  'District hull bounce', 'High to Low continuity', 'Declared volume clamp', 'Flight flier matrix'];
const LIMITS = Object.freeze({ sessionMs: 180000, firstFrameMs: 60000, responseTicks: 12, hull250: .5, hull50: .9 });
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function localThree() {
  const source = fs.readFileSync(path.resolve(__dirname, '../../node_modules/three/build/three.module.min.js'), 'utf8');
  const start = source.lastIndexOf('export{'), end = source.indexOf('}', start);
  if (start < 0 || end < 0) throw Error('PILOT_THREE_EXPORT_FORMAT');
  const pairs = source.slice(start + 7, end).split(',').map(text => {
    const value = text.trim(), match = value.match(/^(\S+)\s+as\s+(\S+)$/);
    return match ? `${match[2]}:${match[1]}` : `${value}:${value}`;
  });
  return `${source.slice(0, start)};window.THREE={${pairs.join(',')}};`;
}

function declaredBounds() {
  const { buildSync } = require('esbuild');
  return buildSync({ stdin: { contents: "import { CHASM_BOUNDS } from './src/sim/bounds'; import { SKYRIVER_SHUTTLE_CONTACT_RADIUS_M } from './src/world/contactRadii'; import { createSkyriverSolidQuery } from './src/world/solidQuery'; window.__pilotBounds = { ...CHASM_BOUNDS, radius: SKYRIVER_SHUTTLE_CONTACT_RADIUS_M }; window.__pilotSolidQueryFactory = createSkyriverSolidQuery;",
    resolveDir: path.resolve(__dirname, '../..'), sourcefile: 'pilot-bounds.ts' }, bundle: true, write: false, format: 'iife' }).outputFiles[0].text;
}

function sourceIdentity() {
  const root = path.resolve(__dirname, '../..'), files = [];
  const visit = directory => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else files.push({ file: path.relative(root, file), sha256: sha(fs.readFileSync(file)) });
    }
  };
  visit(path.join(root, 'src'));
  for (const name of ['package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json', 'index.html']) {
    const file = path.join(root, name);
    if (fs.existsSync(file)) files.push({ file: name, sha256: sha(fs.readFileSync(file)) });
  }
  return { files: files.length, sha256: sha(JSON.stringify(files)) };
}

async function runPilot(url, output, { buildDirectory = path.resolve(__dirname, '../../dist') } = {}) {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const started = Date.now(), folder = path.resolve(output);
  fs.mkdirSync(folder, { recursive: true });
  const report = { url, headAtRunTime: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: __dirname, encoding: 'utf8' }).trim(),
    gitStatus: execFileSync('git', ['status', '--porcelain'], { cwd: __dirname, encoding: 'utf8' }),
    limits: LIMITS, scenarios: [], errors: [], artifacts: [], shim: 'Local three@0.170.0 through the existing library loader', pass: false };
  report.dirty = report.gitStatus.length > 0;
  const manifest = [];
  const visit = directory => { for (const entry of fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const file = path.join(directory, entry.name); if (entry.isDirectory()) visit(file); else manifest.push({ file: path.relative(buildDirectory, file), sha256: sha(fs.readFileSync(file)) }); } };
  let browser, page, timedOut = false;
  const touchAbortController = new AbortController();
  let releaseTouchDrive, rejectTouchDrive;
  const touchDriveGate = new Promise((resolve, reject) => {
    releaseTouchDrive = resolve;
    rejectTouchDrive = reject;
  });
  touchDriveGate.catch(() => {});
  let touchTask;
  const deadline = setTimeout(() => {
    timedOut = true;
    touchAbortController.abort();
    void browser?.close();
  }, LIMITS.sessionMs);
  const ensure = (condition, name, detail) => { if (!condition) throw Error(`${name}: ${JSON.stringify(detail)}`); };
  try {
    const identity = sourceIdentity(), stampFile = path.join(buildDirectory, '.pilot-build-identity.json');
    if (buildDirectory === path.resolve(__dirname, '../../dist')) {
      await promisify(execFile)(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'],
        { cwd: path.resolve(__dirname, '../..'), timeout: 45000, maxBuffer: 1024 * 1024 });
      ensure(sourceIdentity().sha256 === identity.sha256, 'PILOT_SOURCE_CHANGED_DURING_BUILD', identity);
      fs.writeFileSync(stampFile, JSON.stringify({ head: report.headAtRunTime, source: identity }));
    }
    const stamp = JSON.parse(fs.readFileSync(stampFile, 'utf8'));
    ensure(stamp.head === report.headAtRunTime && stamp.source.sha256 === identity.sha256,
      'PILOT_STALE_BUILD', { stamp, identity });
    report.sourceIdentity = identity; report.buildIdentity = stamp;
    visit(buildDirectory); report.buildManifest = manifest; report.buildManifestSha256 = sha(JSON.stringify(manifest));
    browser = await chromium.launch({ headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    page.on('pageerror', error => report.errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') report.errors.push(message.text()); });
    const shim = localThree(); report.threeSha256 = sha(shim);
    await page.addInitScript(() => {
      window.__rundotGameLibrariesConfig = { enabled: true, required: ['three@0.170.0'],
        manifest: { 'three@0.170.0': { assetKey: 'library:three@0.170.0', cdnPath: 'three/r170/three.min.js', globalVar: 'THREE', loadStage: 0 } },
        cdnBase: 'https://venus-static-01293ak.web.app/libs', useHost: false, debug: false };
    });
    await page.addInitScript(() => {
      const send = (type, data) => window.dispatchEvent(new MessageEvent('message', { data: { type, data } }));
      window.__pilotControllerBridge = { requests: [], publish: snapshot => send('GAMEPAD_SNAPSHOT', snapshot),
        disconnect: () => send('GAMEPAD_DISCONNECTED', { index: 0, id: 'Pilot RUN controller', source: 'steam-input' }) };
      window.ReactNativeWebView = { postMessage: wire => {
        const request = JSON.parse(wire), requestId = request.data?.requestId;
        if (!requestId) return;
        window.__pilotControllerBridge.requests.push(request.type);
        const value = request.type === 'INITIALIZE_SDK' ? {
          instanceId: 'pilot-platform', profile: { id: 'pilot', username: 'Pilot', isAnonymous: true },
          device: {}, environment: {}, safeArea: { top: 0, right: 0, bottom: 0, left: 0 }, initializeAsleep: true,
        } : request.type === 'H5_GAMEPAD_SUBSCRIBE' ? { supported: true, mode: 'tier2' } : {};
        queueMicrotask(() => send('H5_RESPONSE', { requestId, success: true, value }));
      } };
    });
    await page.route('**/three/r170/three.min.js', route => route.fulfill({ status: 200, contentType: 'text/javascript', body: shim }));
    const platformPath = '/pilot-bucket/pilot-game/v1/';
    await page.route('**/pilot-bucket/pilot-game/v1/**', async route => {
      const local = new URL(route.request().url());
      local.pathname = local.pathname.slice(platformPath.length - 1);
      const response = await route.fetch({ url: local.href });
      await route.fulfill({ response });
    });
    const served = [];
    const bindArtifacts = targetPage => {
      targetPage.on('response', response => {
        if (new URL(response.url()).origin === new URL(url).origin && ['script', 'document'].includes(response.request().resourceType())) {
          served.push(response.body().then(body => {
            const pathname = decodeURIComponent(new URL(response.url()).pathname);
            const relative = (pathname.startsWith(platformPath) ? pathname.slice(platformPath.length) : pathname.replace(/^\//, '')) || 'index.html';
            const local = path.resolve(buildDirectory, relative);
            ensure(local.startsWith(path.resolve(buildDirectory) + path.sep), 'PILOT_ARTIFACT_PATH', relative);
            ensure(fs.existsSync(local) && sha(fs.readFileSync(local)) === sha(body), 'PILOT_MERGED_BUILD_HASH', relative);
            report.artifacts.push({ url: response.url(), sha256: sha(body) });
          }).catch(error => { report.errors.push(error.message); }));
        }
      });
    };
    bindArtifacts(page);
    touchTask = require('./touch.cjs').runTouch(url, path.join(folder, '02-touch'), {
      probeModes: false,
      beforeDrive: touchDriveGate,
      signal: touchAbortController.signal,
      onPage: bindArtifacts,
    });
    touchTask.catch(() => {});
    const target = new URL(url); target.searchParams.set('tier', 'high'); target.searchParams.set('mode', 'autopilot');
    target.pathname = platformPath;
    await page.goto(target.href, { waitUntil: 'load', timeout: 60000 });
    await page.waitForFunction(() => window.__skyriver?.stats().firstFrameMs != null, null, { timeout: 60000 });
    await page.waitForFunction(() => window.RundotGameAPI?.gamepad?.isSupported() === true, null, { timeout: 15000 });
    await page.evaluate(() => window.__skyriver.suspend());
    await Promise.all(served);
    await page.addScriptTag({ content: declaredBounds() });
    await page.addScriptTag({ content: fs.readFileSync(path.join(__dirname, 'traffic-native.cjs'), 'utf8') });
    await page.evaluate(installPilot, await page.evaluate(() => window.__pilotBounds));
    const capture = async (row, label) => {
      const file = `${String(row.number).padStart(2, '0')}-${label}.png`;
      await page.screenshot({ path: path.join(folder, file), timeout: 10000 });
      row.images.push({ file, sha256: sha(fs.readFileSync(path.join(folder, file))), provenance: await page.evaluate(() => ({
        tick: window.__skyriver.renderState().current.tick, alpha: window.__skyriver.renderState().alpha,
        camera: window.__skyriver.scene.camera.position.toArray(), fov: window.__skyriver.scene.camera.fov,
        route: window.__skyriver.scene.routePosition(), tier: window.__skyriver.stats().tier })) });
    };
    const scenario = async (index, run) => {
      const row = { number: index + 1, name: SCENARIOS[index], verdict: 'RED', images: [] }; report.scenarios.push(row);
      try {
        await capture(row, 'before'); row.observation = await run(row); ensure(report.errors.length === 0, 'PILOT_CONSOLE_ERRORS', report.errors);
        await capture(row, 'after'); row.verdict = 'GREEN';
      } catch (error) { row.failure = error.message; try { await capture(row, 'failure'); } catch {} throw error; }
      console.log(`${row.number}. ${row.verdict} ${row.name}`);
    };
    const step = count => page.evaluate(count => window.__pilot.step(count), count);
    await scenario(0, async () => {
      const boot = await page.evaluate(() => ({ stats: window.__skyriver.stats(), help: document.querySelector('.skyriver-hud__hint-desktop')?.textContent ?? document.body.innerText }));
      ensure(/orbit camera/i.test(boot.help) && /free flight/i.test(boot.help), 'PILOT_AUTOPILOT_HELP', boot);
      ensure(boot.stats.mode === 0 && boot.stats.frames >= 1 && boot.stats.cars >= 1, 'PILOT_BOOT_WORK_FLOOR', boot);
      ensure(boot.stats.firstFrameMs > 0 && boot.stats.firstFrameMs <= LIMITS.firstFrameMs, 'PILOT_FIRST_FRAME_BUDGET', boot);
      const yawProof = [];
      for (const deltaX of [-360, 360]) {
        const before = await page.evaluate(() => window.__skyriver.renderState().current.camera.orbitYaw);
        await page.mouse.move(640, 360); await page.mouse.down();
        for (let frame = 1; frame <= 3; frame++) {
          await page.mouse.move(640 + deltaX * frame / 3, 360); await step(1);
        }
        await page.mouse.up();
        const after = await page.evaluate(() => window.__skyriver.renderState().current.camera.orbitYaw);
        const delta = after - before - Math.round(after - before);
        ensure(Math.abs(delta) >= .01, 'PILOT_ORBIT_INPUT_FLOOR', { deltaX, delta });
        ensure(deltaX < 0 ? delta > 0 : delta < 0, 'PILOT_ORBIT_YAW_DIRECTION', { deltaX, delta });
        yawProof.push({ deltaX, delta });
      }
      await step(6); return { ...boot, yawProof };
    });
    await scenario(1, async row => {
      await page.keyboard.press('KeyM'); await step(3);
      let handoffTicks = 3;
      let handoff = await page.evaluate(() => ({ ...window.__skyriver.renderState().current.flight }));
      while (handoff.freeWeight < 1 && handoffTicks < 80) {
        await step(1); handoffTicks++;
        handoff = await page.evaluate(() => ({ ...window.__skyriver.renderState().current.flight }));
      }
      ensure(handoff.mode === 1 && handoff.freeWeight === 1 && handoff.speed >= 10,
        'PILOT_FREE_HANDOFF_MOTION_FLOOR', { handoffTicks, handoff });
      const help = await page.locator('.skyriver-hud__hint-desktop').innerText();
      ensure(/mouse/i.test(help) && /throttle/i.test(help) && /ctrl/i.test(help), 'PILOT_FREE_HELP', help);
      const read = () => page.evaluate(() => {
        const app = window.__skyriver, state = app.renderState().current;
        const hull = app.scene.scene.getObjectByName('skyriver.shuttle.hull');
        const forward = app.scene.camera.getWorldDirection(new window.THREE.Vector3());
        return { ...state.flight, input: app.session.peekInput(), orbitYaw: state.camera.orbitYaw, orbitPitch: state.camera.orbitPitch,
          bank: hull.rotation.z / (2 * Math.PI), drawnQuaternion: hull.quaternion.toArray(),
          cameraYaw: Math.atan2(forward.x, forward.z) / (2 * Math.PI), cameraPosition: app.scene.camera.position.toArray(),
          fov: app.scene.camera.fov };
      });
      const angle = (after, before) => after - before - Math.round(after - before);
      const orbitSettle = { ticks: 0, before: await read(), after: null };
      let priorOrbit = orbitSettle.before;
      let orbitSettled = false;
      while (orbitSettle.ticks < 160) {
        await step(1); orbitSettle.ticks++;
        orbitSettle.after = await read();
        orbitSettled = orbitSettle.after.orbitYaw === priorOrbit.orbitYaw
          && orbitSettle.after.orbitPitch === priorOrbit.orbitPitch;
        if (orbitSettled) break;
        priorOrbit = orbitSettle.after;
      }
      ensure(orbitSettled, 'PILOT_HANDOFF_ORBIT_SETTLED', orbitSettle);
      const response = [];
      const drag = async (preset, label, x, y, axis, sign) => {
        await page.mouse.move(640, 360); await page.mouse.down();
        const before = await read();
        await page.mouse.move(640 + x, 360 + y); await step(1);
        const deflect = await read();
        if (label === 'left') await capture(row, `${preset}-deflect`);
        await step(5); const held = await read();
        const inputAxis = axis === 'yaw' ? 'yawRate' : 'pitchRate';
        ensure(sign * held.input[inputAxis] >= .99, 'PILOT_STICK_HELD_DEMAND_FLOOR', { preset, label, held });
        const delta = axis === 'yaw' ? angle(held.yaw, before.yaw) : held.pitch - before.pitch;
        ensure(sign * delta >= .01, preset === 'mouse' ? 'PILOT_MOUSE_AIM_RESPONSE_FLOOR' : 'PILOT_STICK_RESPONSE_FLOOR', { preset, label, delta, before, held });
        ensure(Math.hypot(...held.drawnQuaternion.map((value, i) => value - before.drawnQuaternion[i])) >= .01,
          'PILOT_DRAWN_STEER_RESPONSE', { preset, label, before, held });
        ensure(held.mode === 1 && Math.hypot(held.x - before.x, held.y - before.y, held.z - before.z) >= 1,
          'PILOT_FREE_MOTION_FLOOR', { preset, label, before, held });
        if (axis === 'yaw') {
          ensure(sign * -held.bank >= .01, 'PILOT_AUTO_BANK_FLOOR', { preset, label, held });
          ensure(Math.abs(angle(held.orbitYaw, before.orbitYaw)) <= 1e-6,
            'PILOT_STEERING_HAS_NO_INDEPENDENT_ORBIT', { preset, label, before, held });
          ensure(Math.abs(angle(held.cameraYaw, held.yaw)) <= .12,
            'PILOT_CAMERA_FOLLOWS_NOSE', { preset, label, held });
          ensure(sign * angle(held.cameraYaw, before.cameraYaw) >= .002,
            'PILOT_CAMERA_TURN_FLOOR', { preset, label, before, held });
        }
        if (label === 'left') await capture(row, `${preset}-hold`);
        await page.mouse.up(); await step(1); const release = await read();
        const firstReleaseDelta = axis === 'yaw' ? angle(release.yaw, held.yaw) : release.pitch - held.pitch;
        let prior = release, lastReleaseDelta = firstReleaseDelta;
        for (let tick = 0; tick < 8; tick++) {
          await step(1); const sample = await read();
          lastReleaseDelta = axis === 'yaw' ? angle(sample.yaw, prior.yaw) : sample.pitch - prior.pitch;
          prior = sample;
        }
        ensure(sign * firstReleaseDelta >= .001, 'PILOT_RELEASE_TURN_FLOOR', { preset, label, firstReleaseDelta });
        ensure(sign * lastReleaseDelta >= 0 && Math.abs(lastReleaseDelta) < Math.abs(firstReleaseDelta) * .4,
          'PILOT_RELEASE_EASE_OUT', { preset, label, firstReleaseDelta, lastReleaseDelta });
        ensure(Math.abs(prior.input[inputAxis]) < Math.abs(release.input[inputAxis]) * .4,
          'PILOT_RELEASE_INPUT_EASE_OUT', { preset, label, release, last: prior });
        if (label === 'left') await capture(row, `${preset}-release`);
        const settleTicks = preset === 'legacy' || label === 'down' ? 24 : 0;
        if (settleTicks > 0) await step(settleTicks);
        return { preset, label, delta, firstReleaseDelta, lastReleaseDelta, settleTicks, before, deflect, held, release, afterReleaseTail: await read() };
      };
      for (const [label, x, y, axis, sign] of [['left', -160, 0, 'yaw', 1], ['right', 160, 0, 'yaw', -1],
        ['up', 0, -160, 'pitch', 1], ['down', 0, 160, 'pitch', -1]]) {
        response.push(await drag('mouse', label, x, y, axis, sign));
      }
      const lookBefore = await read();
      await page.mouse.move(640, 360); await page.mouse.down({ button: 'middle' });
      await page.mouse.move(760, 390); await step(4); const lookHeld = await read();
      await page.mouse.up({ button: 'middle' }); await step(24); const lookReturned = await read();
      ensure(Math.abs(angle(lookHeld.cameraYaw, lookBefore.cameraYaw)) >= .01,
        'PILOT_FREE_LOOK_FLOOR', { lookBefore, lookHeld });
      ensure(Math.abs(angle(lookReturned.cameraYaw, lookReturned.yaw)) <= .08,
        'PILOT_FREE_LOOK_RETURN', { lookHeld, lookReturned });
      await page.locator('.skyriver-hud__preset[aria-label^="Controls:"]').click(); await step(1);
      const legacyHelp = await page.locator('.skyriver-hud__hint-desktop').innerText();
      ensure(/wasd/i.test(legacyHelp) && /shift z/i.test(legacyHelp), 'PILOT_LEGACY_HELP', legacyHelp);
      const legacyDrag = await drag('legacy', 'left', -160, 0, 'yaw', 1);
      const legacy = [];
      for (const key of ['KeyA', 'KeyD', 'KeyW', 'KeyS']) {
        const before = await read();
        await page.keyboard.down(key); await step(LIMITS.responseTicks / 2); await page.keyboard.up(key);
        const after = await read(), axis = ['KeyA', 'KeyD'].includes(key) ? 'yaw' : 'pitch';
        const delta = axis === 'yaw' ? angle(after.yaw, before.yaw) : after.pitch - before.pitch;
        const sign = ['KeyA', 'KeyW'].includes(key) ? 1 : -1;
        ensure(sign * delta >= .01, 'PILOT_LEGACY_STEER_FLOOR', { key, delta });
        ensure(Math.hypot(...after.drawnQuaternion.map((value, i) => value - before.drawnQuaternion[i])) >= .01,
          'PILOT_DRAWN_STEER_RESPONSE', { key, before, after });
        ensure(after.mode === 1 && Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z) >= 1,
          'PILOT_FREE_MOTION_FLOOR', { key, before, after });
        legacy.push({ key, delta, before, after });
      }
      const controller = [];
      const publish = (axes = {}, buttons = {}) => page.evaluate(({ axes, buttons }) => {
        window.__pilotControllerBridge.publish({ index: 0, id: 'Pilot RUN controller', connected: true,
          source: 'steam-input', standardMapping: true, sourceTimestamp: performance.now(), deliveredTimestamp: performance.now(),
          axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0, ...axes },
          buttons: Object.fromEntries(Object.entries(buttons).map(([name, value]) => [name, { pressed: value > .1, value }])) });
      }, { axes, buttons });
      const button = async name => { await publish({}, { [name]: 1 }); await step(1); await publish(); await step(1); };
      await publish(); await step(2);
      ensure(/controller/i.test(await page.locator('.skyriver-hud__preset[aria-label^="Controls:"]').innerText()), 'PILOT_CONTROLLER_AUTO_SELECT', {});
      const controllerHelp = await page.locator('.skyriver-hud__hint-desktop').innerText();
      const touchHelp = await page.locator('.skyriver-hud__hint-touch').textContent();
      ensure(/left stick/i.test(controllerHelp) && /RT/.test(controllerHelp) && /LT \/ B/.test(controllerHelp) && /D-pad/.test(touchHelp), 'PILOT_CONTROLLER_HELP', { controllerHelp, touchHelp });
      await capture(row, 'controller-before');
      for (const [label, axes, axis, sign] of [['left', { leftX: -.8 }, 'yaw', 1], ['right', { leftX: .8 }, 'yaw', -1],
        ['up', { leftY: -.8 }, 'pitch', 1], ['down', { leftY: .8 }, 'pitch', -1]]) {
        const before = await read(); await publish(axes); await step(6); const after = await read();
        const input = await page.evaluate(() => window.__skyriver.session.peekInput());
        const delta = after[axis] - before[axis] - (axis === 'yaw' ? Math.round(after[axis] - before[axis]) : 0);
        ensure(sign * delta >= .01 && Math.max(Math.abs(input.yawRate), Math.abs(input.pitchRate)) === 1, 'PILOT_CONTROLLER_TURN_FLOOR', { label, before, after, input });
        await capture(row, `controller-${label}`);
        await publish(); await step(2);
        const released = await read(), neutral = await page.evaluate(() => window.__skyriver.session.peekInput());
        ensure(neutral.yawRate === 0 && neutral.pitchRate === 0 && released.yaw === after.yaw && released.pitch === after.pitch, 'PILOT_CONTROLLER_RELEASE', { after, released, neutral });
        controller.push({ label, delta, input, neutral });
      }
      await publish({}, { rightTrigger: 1, a: 1 }); await step(6);
      const boosted = await read();
      ensure(boosted.boostT > 0 && await page.locator('.skyriver-hud__boost--active').count() === 1, 'PILOT_CONTROLLER_BOOST_FLOOR', boosted);
      await publish({ leftX: -.8 }, { rightTrigger: 1, a: 1 }); await step(2);
      const touchCdp = await page.context().newCDPSession(page);
      const controllerTouch = [];
      try {
        await touchCdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
        for (const [type, touchPoints] of [
          ['touchStart', [{ x: 640, y: 360 }]],
          ['touchMove', [{ x: 760, y: 410 }]],
          ['touchEnd', []],
        ]) {
          await touchCdp.send('Input.dispatchTouchEvent', { type, touchPoints });
          await step(2);
          const observed = await page.evaluate(() => ({ input: window.__skyriver.session.peekInput(), touch: window.__skyriver.touchState() }));
          ensure(observed.input.yawRate === 1 && observed.input.throttle === 1 && observed.input.boost && !observed.input.brake,
            'PILOT_CONTROLLER_TOUCH_PRIORITY', { type, observed });
          ensure(Object.values(observed.touch).every(value => value === 0 || value === false),
            'PILOT_CONTROLLER_TOUCH_IGNORED', { type, observed });
          controllerTouch.push({ type, ...observed });
        }
      } finally {
        await touchCdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
        await touchCdp.detach();
      }
      for (const brake of ['b', 'leftTrigger']) {
        await publish({}, { rightTrigger: 1, a: 1, [brake]: 1 }); await step(2);
        const input = await page.evaluate(() => window.__skyriver.session.peekInput()), flight = await read();
        ensure(input.brake && !input.boost && input.throttle === -1 && flight.boostT === 0, 'PILOT_CONTROLLER_BRAKE_PRIORITY', { brake, input, flight });
      }
      await publish(); await step(24);
      const pose = () => page.evaluate(() => ({ quaternion: window.__skyriver.scene.camera.quaternion.toArray(),
        direction: window.__skyriver.scene.camera.getWorldDirection(new window.THREE.Vector3()).toArray(),
        camera: { ...window.__skyriver.renderState().current.camera }, flight: { ...window.__skyriver.renderState().current.flight } }));
      const controllerLookBefore = await pose(); await publish({ rightX: .8, rightY: -.8 }); await step(6); const controllerLookAfter = await pose();
      ensure(Math.hypot(...controllerLookAfter.quaternion.map((value, i) => value - controllerLookBefore.quaternion[i])) >= .01, 'PILOT_CONTROLLER_CAMERA_LOOK_FLOOR', { controllerLookBefore, controllerLookAfter });
      ensure(controllerLookAfter.direction[1] - controllerLookBefore.direction[1] >= .005, 'PILOT_CONTROLLER_CAMERA_UP_FLOOR', { controllerLookBefore, controllerLookAfter });
      ensure(controllerLookAfter.flight.yaw === controllerLookBefore.flight.yaw && controllerLookAfter.flight.pitch === controllerLookBefore.flight.pitch && JSON.stringify(controllerLookAfter.camera) === JSON.stringify(controllerLookBefore.camera), 'PILOT_CONTROLLER_LOOK_PRESENTATION_ONLY', { controllerLookBefore, controllerLookAfter });
      await button('x'); await step(24); const centered = await pose();
      ensure(Math.hypot(...centered.quaternion.map((value, i) => value - controllerLookBefore.quaternion[i])) < .001, 'PILOT_CONTROLLER_LOOK_RECENTER', { controllerLookBefore, centered });
      await button('dpadUp'); await publish({ leftX: -.44 }); await step(3);
      ensure(!await page.locator('.skyriver-hud__hint').evaluate(node => node.classList.contains('skyriver-hud__hint--faded')), 'PILOT_CONTROLLER_HELP_STAYS_VISIBLE', {});
      await publish(); await step(1); await button('dpadDown');
      ensure(await page.locator('.skyriver-hud__hint').evaluate(node => node.classList.contains('skyriver-hud__hint--faded')), 'PILOT_CONTROLLER_HELP_HIDE', {});
      await publish({}, { y: 1 }); await step(6);
      ensure((await read()).mode === 0, 'PILOT_CONTROLLER_HELD_MODE_EDGE', {});
      await publish(); await step(1); await button('y');
      ensure((await read()).mode === 1, 'PILOT_CONTROLLER_MODE_RETURN', {});
      await page.evaluate(() => window.__skyriver.suspend());
      await publish({}, { y: 1 });
      await page.evaluate(() => window.__skyriver.resume()); await step(3);
      ensure((await read()).mode === 1, 'PILOT_CONTROLLER_RESUME_HELD_MODE', {});
      await publish(); await step(1);
      await publish({ leftX: -.8 }, { a: 1 }); await step(1);
      await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await step(1);
      await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await step(2);
      const blurInput = await page.evaluate(() => window.__skyriver.session.peekInput());
      ensure(blurInput.yawRate === 0 && !blurInput.boost, 'PILOT_CONTROLLER_BLUR_REARM', blurInput);
      await publish(); await step(1); await publish({ leftX: -.8 }, { a: 1 }); await step(1);
      await page.evaluate(() => window.__pilotControllerBridge.disconnect()); await step(2);
      const disconnected = await page.evaluate(() => window.__skyriver.session.peekInput());
      ensure(disconnected.yawRate === 0 && disconnected.pitchRate === 0 && !disconnected.boost && !disconnected.brake, 'PILOT_CONTROLLER_DISCONNECT', disconnected);
      await publish({}, { y: 1 }); await step(3);
      ensure((await read()).mode === 1, 'PILOT_CONTROLLER_CONNECT_HELD_MODE', {});
      await publish(); await step(2);
      const presets = [];
      for (let i = 0; i < 4; i++) { await button('dpadRight'); presets.push(await page.locator('.skyriver-hud__preset[aria-label^="Controls:"]').innerText()); }
      ensure(presets.join('|') === 'Mouse flight|Keyboard flight|Touch flight|Controller flight', 'PILOT_CONTROLLER_PRESET_NAVIGATION', presets);
      await button('dpadRight'); await page.evaluate(() => window.__pilotControllerBridge.disconnect()); await step(1);
      await page.mouse.move(640, 360);
      ensure(/mouse/i.test(await page.locator('.skyriver-hud__hint-desktop').innerText()), 'PILOT_PRESET_HELP_REFRESH', {});
      const bridgeRequests = await page.evaluate(() => window.__pilotControllerBridge.requests);
      ensure(bridgeRequests.filter(name => name === 'H5_GAMEPAD_SUBSCRIBE').length === 1, 'PILOT_CONTROLLER_SINGLE_HANDSHAKE', bridgeRequests);
      releaseTouchDrive();
      const touchDrive = await touchTask;
      await Promise.all(served);
      for (const image of touchDrive.images) row.images.push({ file: `02-touch/${image.file}`, sha256: image.sha256, provenance: { tick: image.tick } });
      ensure(touchDrive.pass, 'PILOT_TOUCH_DRIVE', { failure: touchDrive.failure, failures: touchDrive.result?.failures });
      return { touchDrive, handoffTicks, handoff, help, orbitSettle, response,
        freeLook: { before: lookBefore, held: lookHeld, returned: lookReturned }, legacyHelp, legacyDrag, legacy,
        controllerHelp, touchHelp, controller, boosted, controllerTouch, controllerLookBefore, controllerLookAfter, centered, blurInput, disconnected, presets, bridgeRequests,
        cameraMeasurement: 'Real Three camera forward yaw and lens position; real hull bank; simulator orbit remains fixed during drag.' };
    });
    await scenario(2, async () => {
      await page.locator('.skyriver-hud__bindings-toggle').click();
      const throttleBinding = page.locator('.skyriver-hud__bindings button[data-action="throttleUp"]');
      await throttleBinding.click(); await page.keyboard.press('KeyT');
      await page.keyboard.down('KeyW'); await step(1);
      const oldBindingInput = await page.evaluate(() => window.__skyriver.session.peekInput());
      await page.keyboard.up('KeyW');
      await page.keyboard.down('KeyT'); await step(1);
      const newBindingInput = await page.evaluate(() => window.__skyriver.session.peekInput());
      await page.keyboard.up('KeyT');
      ensure(oldBindingInput.throttle === 0 && newBindingInput.throttle === 1,
        'PILOT_REBIND_EFFECTIVE', { oldBindingInput, newBindingInput });
      await throttleBinding.click(); await page.keyboard.press('KeyW');
      await page.keyboard.down('KeyW'); await step(1);
      const restoredBindingInput = await page.evaluate(() => window.__skyriver.session.peekInput());
      await page.keyboard.up('KeyW');
      ensure(restoredBindingInput.throttle === 1, 'PILOT_REBIND_RESTORED', restoredBindingInput);
      await page.locator('.skyriver-hud__bindings-toggle').click();
      await page.mouse.click(640, 360); await step(1);
      const rebind = { action: 'throttleUp', oldCode: 'KeyW', newCode: 'KeyT', oldBindingInput, newBindingInput, restoredBindingInput };
      const response = [];
      for (const key of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'KeyC']) {
        const before = await page.evaluate(() => ({ ...window.__skyriver.renderState().current.flight }));
        await page.keyboard.down(key);
        const input = await page.evaluate(() => window.__skyriver.session.peekInput());
        await step(3); await page.keyboard.up(key);
        const after = await page.evaluate(() => ({ ...window.__skyriver.renderState().current.flight }));
        const yaw = before.yaw * Math.PI * 2, dx = after.x - before.x, dz = after.z - before.z;
        const lateral = -Math.cos(yaw) * dx + Math.sin(yaw) * dz;
        const vertical = after.y - before.y - (Math.sin(yaw) * dx + Math.cos(yaw) * dz) * Math.tan(before.pitch * Math.PI * 2);
        if (key === 'KeyW' || key === 'KeyS') ensure((key === 'KeyW' ? 1 : -1) * (after.speed - before.speed) >= 1,
          'PILOT_THROTTLE_RESPONSE_FLOOR', { key, input, before, after });
        if (key === 'KeyA' || key === 'KeyD') ensure((key === 'KeyD' ? 1 : -1) * lateral >= 1,
          'PILOT_STRAFE_RESPONSE_FLOOR', { key, input, lateral });
        if (key === 'Space' || key === 'KeyC') ensure((key === 'Space' ? 1 : -1) * vertical >= 1,
          'PILOT_VERTICAL_THRUST_FLOOR', { key, input, vertical });
        response.push({ key, input, before, after, lateral, vertical });
      }
      await page.keyboard.down('KeyS'); await step(6); await page.keyboard.up('KeyS');
      const before = await page.evaluate(() => window.__pilot.trace.at(-1));
      await page.keyboard.down('KeyW'); await page.keyboard.down('Shift'); await step(12);
      const after = await page.evaluate(() => ({ frame: window.__pilot.trace.at(-1), active: !!document.querySelector('.skyriver-hud__boost--active'), speed: document.querySelector('.skyriver-hud__speed')?.textContent }));
      ensure(after.active && after.frame.flight.boostT > 0, 'PILOT_VISIBLE_BOOST', after);
      ensure(after.frame.flight.speed > before.flight.speed + 10 && after.frame.delta > before.delta * 1.2, 'PILOT_BOOST_SPEED_RISE', { before, after });
      await page.keyboard.down('Control'); await step(6);
      const brake = await page.evaluate(() => ({ frame: window.__pilot.trace.at(-1), input: window.__skyriver.session.peekInput() }));
      ensure(brake.input.brake && !brake.input.boost && brake.frame.flight.boostT === 0 &&
        brake.frame.flight.speed < after.frame.flight.speed - 10, 'PILOT_BRAKE_RESPONSE', { after, brake });
      await page.keyboard.up('Control'); await page.keyboard.up('Shift'); await page.keyboard.up('KeyW');
      await page.keyboard.down('Alt'); await step(1);
      const altBrake = await page.evaluate(() => ({ frame: window.__pilot.trace.at(-1), input: window.__skyriver.session.peekInput() }));
      ensure(altBrake.input.brake && !altBrake.input.boost && altBrake.input.throttle === -1,
        'PILOT_ALT_BRAKE', altBrake);
      await page.keyboard.up('Alt');
      const debugBefore = await page.evaluate(() => window.__skyriver.hud.debugVisible);
      await page.keyboard.press('F3');
      const debugHeld = await page.evaluate(() => window.__skyriver.hud.debugVisible);
      await page.keyboard.press('F3');
      const debugReturned = await page.evaluate(() => window.__skyriver.hud.debugVisible);
      ensure(debugHeld !== debugBefore && debugReturned === debugBefore,
        'PILOT_F3_TOGGLE', { debugBefore, debugHeld, debugReturned });
      return { rebind, response, before, after, brake, altBrake, debug: { before: debugBefore, held: debugHeld, returned: debugReturned } };
    });
    await scenario(3, async () => {
      const setup = [];
      const readiness = () => page.evaluate(() => window.__pilot.buildingReadiness());
      let ready;
      for (let attempt = 0; attempt < 3; attempt++) {
        const before = await readiness();
        if (before.flight.mode === 1) await page.keyboard.press('KeyM');
        let cruise, cruiseTicks = 0;
        do {
          await step(10); cruiseTicks += 10;
          cruise = await readiness();
        } while ((cruise.flight.mode !== 0 || cruise.flight.freeWeight !== 0 || !cruise.brakingCorridorClear) && cruiseTicks < 600);
        ensure(cruise.flight.mode === 0 && cruise.flight.freeWeight === 0 && cruise.brakingCorridorClear,
          'PILOT_CONTACT_SETUP_AUTOPILOT_CORRIDOR', { attempt, before, cruise, cruiseTicks });
        await page.keyboard.press('KeyM'); await step(2); await page.keyboard.down('Control');
        let handoffTicks = 0;
        try {
          do {
            await step(1); handoffTicks++;
            ready = await readiness();
          } while ((ready.flight.mode !== 1 || ready.flight.freeWeight !== 1 || ready.flight.speed > 15) && handoffTicks < 80);
        } finally { await page.keyboard.up('Control'); }
        setup.push({ attempt, before, cruise, cruiseTicks, ready, handoffTicks });
        if (ready.flight.mode === 1 && ready.flight.freeWeight === 1 && ready.flight.speed >= 10 && ready.flight.speed <= 15 && ready.gapM >= 90 && ready.retreat) break;
      }
      ensure(ready?.flight.mode === 1 && ready.flight.freeWeight === 1 && ready.flight.speed >= 10 && ready.flight.speed <= 15 && ready.gapM >= 90 && ready.retreat,
        'PILOT_CONTACT_SETUP_READY', setup);
      await page.evaluate(() => window.__pilotControllerBridge.publish({ index: 0, id: 'Pilot RUN controller', connected: true,
        source: 'steam-input', standardMapping: true, sourceTimestamp: performance.now(), deliveredTimestamp: performance.now(),
        axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0 }, buttons: {} }));
      await step(2);
      ensure(/controller/i.test(await page.locator('.skyriver-hud__preset[aria-label^="Controls:"]').innerText()), 'PILOT_CONTACT_CONTROLLER_PRESET', {});
      const contact = await page.evaluate(() => window.__pilot.building(true));
      ensure(contact.controllerDriveFrames >= 1, 'PILOT_CONTACT_CONTROLLER_INPUT_FLOOR', contact);
      const followUp = await step(6);
      await page.locator('.skyriver-hud__preset[aria-label^="Controls:"]').click();
      await page.evaluate(() => window.__pilotControllerBridge.disconnect()); await step(1);
      return { setup, ...contact, followUp };
    });
    await scenario(4, async row => {
      const exit = await page.evaluate(from => window.__pilot.leaveContact(from), report.scenarios[3].observation.plan.from);
      await page.keyboard.press('KeyM'); await step(3);
      const before = await page.evaluate(() => ({ district: window.__pilot.trace.at(-1).district, pixels: window.__pilot.hullPixels() }));
      const detectorControl = await page.evaluate(() => { try { window.__pilot.hullPixels({ zeroProbe: true }); return 'ESCAPED'; } catch (error) { return error.message; } });
      ensure(detectorControl.startsWith('PILOT_BOUNCE_PIXEL_FLOOR'), 'PILOT_TINT_DETECTOR_FAULT_CONTROL', detectorControl);
      let after;
      row.progress = { exit, before };
      for (let batch = 0; batch < 100; batch++) {
        const frame = await step(20);
        row.progress = { exit, before, batch, frame };
        if (frame.district !== before.district) {
          await step(100);
          after = await page.evaluate(() => ({ district: window.__pilot.trace.at(-1).district, pixels: window.__pilot.hullPixels() })); break;
        }
      }
      ensure(after && after.district !== before.district, 'PILOT_DISTRICT_CROSSING_FLOOR', { before, after });
      const change = Math.hypot(...after.pixels.chroma.map((x, i) => x - before.pixels.chroma[i]));
      ensure(change >= .01, 'PILOT_BOUNCE_TINT_CHANGE', { change, before, after });
      return { exit, before, after, change, detectorControl, detector: 'Live hull mask; probe-on minus probe-off display RGB; normalized channel energy' };
    });
    await scenario(5, async () => {
      // Keep the measuring camera fixed while the normal flight loop advances.
      await page.evaluate(() => {
        const a = window.__skyriver, c = a.scene.camera;
        window.__pilotTierPose = { position: c.position.clone(), quaternion: c.quaternion.clone(), fov: c.fov };
        Object.defineProperty(window, 'devicePixelRatio', { value: 1.25, configurable: true }); a.scene.maxPixelRatio = 1.25; a.scene.resize(1280, 720);
      });
      const before = await page.evaluate(() => window.__pilot.pixels());
      const samples = [];
      await page.evaluate(() => window.__skyriver.tiers.pin('low'));
      await page.waitForFunction(() => window.__skyriver.stats().tier === 'low', null, { polling: 50, timeout: 15000 });
      await page.evaluate(() => { const a = window.__skyriver; a.scene.maxPixelRatio = 1.25; a.scene.resize(1280, 720); });
      for (let i = 0; i < 40; i++) {
        const sample = await page.evaluate(() => {
          const a = window.__skyriver, p = window.__pilotTierPose, c = a.scene.camera;
          window.__pilot.step(1);
          const live = { position: c.position.clone(), quaternion: c.quaternion.clone(), fov: c.fov };
          try {
            c.position.copy(p.position); c.quaternion.copy(p.quaternion); c.fov = p.fov; c.updateProjectionMatrix(); c.updateMatrixWorld(true);
            const rows = window.__skyriverNativeProof.readFlightSources().rows;
            return { ...window.__pilot.pixels(), distancePixels: window.__pilot.distancePixels(), tier: a.stats().tier,
              fade: a.scene.scene.getObjectByName('skyriver.traffic.impostors').material.uniforms.uFadeK.value,
              far: rows.filter(row => row.namespace === 'gpu' && row.onScreen && row.distanceM > 250 && row.sum > .01).length };
          } finally {
            c.position.copy(live.position); c.quaternion.copy(live.quaternion); c.fov = live.fov; c.updateProjectionMatrix(); c.updateMatrixWorld(true); a.scene.composer.render(0);
          }
        });
        ensure(sample.far >= 1 && sample.distancePixels >= 1 && sample.neonPixels >= 1, 'PILOT_DISTANCE_LAYER_FLOOR', sample);
        ensure(sample.neonPixels >= sample.samples * .009 && sample.p5 <= 12, 'PILOT_TIER_LIGHT_RETENTION', sample);
        samples.push(sample);
      }
      ensure(samples.every((sample, i) => i === 0 || sample.fade >= samples[i - 1].fade && sample.fade - samples[i - 1].fade <= .1), 'PILOT_FADE_STEP', samples);
      ensure(samples.some(sample => sample.fade > 0 && sample.fade < 1) && samples.at(-1).tier === 'low' && samples.at(-1).fade === 1, 'PILOT_TIER_TRANSITION_FLOOR', samples);
      await page.evaluate(() => { const a = window.__skyriver; Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true }); a.scene.resize(1280, 720); });
      return { before, samples, detector: 'R43 pngMetrics; fixed 1600x900 crop; interpolated Rec.709 p5; neon floor 0.9%; isolated distance pixel floor 1; p5 <=12' };
    });
    await scenario(6, async row => {
      await page.keyboard.press('KeyM'); await step(3);
      const before = await page.evaluate(() => ({ ...window.__skyriver.renderState().current.flight }));
      await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(640, 200);
      await page.keyboard.down('Shift'); await page.keyboard.down('KeyW');
      let ceilingFrames = 0, last;
      row.progress = { before };
      for (let batch = 0; batch < 100; batch++) {
        last = await step(20);
        row.progress = { before, batch, ceilingFrames, last };
        ensure(last.flight.boostT > 0, 'PILOT_CLAMP_BOOST_FLOOR', last);
        const bounds = await page.evaluate(() => window.__pilot.bounds);
        ensure(last.flight.y <= bounds.maxY + 1e-5, 'PILOT_VOLUME_CEILING', { last, bounds });
        if (Math.abs(last.flight.y - bounds.maxY) <= 1e-5) { ceilingFrames++; if (ceilingFrames >= 3) break; }
      }
      await page.keyboard.up('KeyW'); await page.keyboard.up('Shift'); await page.mouse.up(); await page.mouse.move(640, 360);
      ensure(ceilingFrames >= 3 && last.flight.y - before.y >= 1, 'PILOT_CLAMP_REGIME_FLOOR', { before, last, ceilingFrames });
      return { before, last, ceilingFrames, input: 'W + Shift + upward virtual stick', bounds: await page.evaluate(() => window.__pilot.bounds) };
    });
    await scenario(7, async () => {
      const summary = await page.evaluate(() => window.__pilot.summary());
      ensure(summary.cpuNear250 >= 3, 'PILOT_CPU_POPULATION_FLOOR', summary);
      ensure(summary.gpuNear250 >= 1, 'PILOT_GPU_NEAR250_POPULATION_FLOOR', summary);
      ensure(summary.gpuNear50 >= 1, 'PILOT_GPU_NEAR50_POPULATION_FLOOR', summary);
      ensure(summary.frames >= 100 && summary.near250 >= 3 && summary.near50 >= 1, 'PILOT_FLIGHT_MATRIX_POPULATION_FLOOR', summary);
      const fixedRegion = await page.evaluate(() => {
        const proof = window.__skyriverNativeProof;
        const { app, mesh, geometry, prefix } = proof.field();
        const uniforms = mesh.material.uniforms;
        const centre = [-7000, 3600, 7000], radiusM = 1800;
        const sources = proof.readSources().filter(row => {
          if (row.slot >= geometry.instanceCount) return false;
          const presence = row.slot < prefix ? row.fadeShare : (() => {
            const from = geometry.getAttribute('aFromAlpha').getX(row.slot);
            const target = row.slot - prefix < uniforms.uTargetCount.value ? 1 : 0;
            return from + (target - from) * uniforms.uFadeK.value;
          })();
          return presence > 1e-5 && Math.hypot(...row.position.map((value, axis) => value - centre[axis])) <= radiusM;
        });
        return { centre, radiusM, count: sources.length, tick: app.renderState().current.tick,
          time: uniforms.uTime.value, prefix, ids: sources.map(row => row.id) };
      });
      ensure(fixedRegion.count >= 8, 'PILOT_FIXED_REGION_POPULATION_FLOOR', fixedRegion);
      return { ...summary, fixedRegion };
    });
    report.trace = await page.evaluate(() => window.__pilot.trace);
    await Promise.all(served); ensure(report.errors.length === 0, 'PILOT_ARTIFACT_ERRORS', report.errors);
    report.pass = true;
  } catch (error) { if (page && !page.isClosed()) { try { report.bootState = await page.locator('body').innerText({ timeout: 1000 }); report.bootDiagnostics = await page.evaluate(() => ({ stats: window.__skyriver?.stats(), coldStart: window.__skyriverColdStart })); await page.screenshot({ path: path.join(folder, 'failure.png'), timeout: 3000 }); } catch {} } report.failure = timedOut ? 'PILOT_SESSION_BUDGET' : error.message;
  } finally {
    clearTimeout(deadline);
    touchAbortController.abort();
    rejectTouchDrive(new Error('PILOT_TOUCH_GATE_CLOSED'));
    if (touchTask) {
      try { await touchTask; } catch {}
    }
    if (page && !page.isClosed()) {
      try { report.trace = await page.evaluate(() => window.__pilot?.trace); await page.evaluate(() => window.__pilot?.close()); } catch {}
    }
    await browser?.close();
    report.elapsedMs = Date.now() - started;
    if (report.elapsedMs > LIMITS.sessionMs || report.errors.length) report.pass = false;
    report.landingReady = report.pass && !report.dirty && buildDirectory === path.resolve(__dirname, '../../dist');
    for (let i = report.scenarios.length; i < SCENARIOS.length; i++) report.scenarios.push({ number: i + 1, name: SCENARIOS[i], verdict: 'BLOCKED', images: [], failure: report.failure });
    fs.writeFileSync(path.join(folder, 'report.json'), JSON.stringify(report, null, 2));
    const rows = report.scenarios.map(row => `<section><h2>${row.number}. ${escape(row.name)} — ${row.verdict}</h2><p>${escape(row.failure || 'All guards passed.')}</p><div class="strip">${row.images.map(image => `<figure><img src="${image.file}" alt="Scenario ${row.number}"><figcaption>Tick ${image.provenance.tick} · ${escape(image.sha256.slice(0, 12))}</figcaption></figure>`).join('')}</div><details><summary>Measurements</summary><pre>${escape(JSON.stringify(row.observation, null, 2))}</pre></details></section>`).join('');
    fs.writeFileSync(path.join(folder, 'report.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SkyRiver pilot evidence</title><style>body{margin:0;background:#0b1017;color:#d8e2ef;font:15px/1.5 system-ui}main{max-width:1440px;margin:auto;padding:24px}section{border-top:1px solid #223041;padding:12px 0}.strip{display:flex;gap:12px;overflow:auto}figure{margin:0;flex:1;min-width:280px}img{width:100%}pre{overflow:auto}h1,h2{color:#8fe3ff}@media(max-width:500px){main{padding:12px}.strip{display:block}figure{margin-bottom:12px;min-width:0}}</style><main><h1>SkyRiver pilot: ${report.pass ? 'GREEN' : 'RED'}</h1><p>HEAD at run time ${escape(report.headAtRunTime)} · dirty ${report.dirty} · landing ready ${report.landingReady} · build ${report.buildManifestSha256?.slice(0, 12) ?? 'unverified'} · ${report.elapsedMs} ms · ${escape(report.failure || '')}</p><p>One continuous session. Screenshots bind to camera, tick, and file hash. Test pacing uses a controlled RAF timestamp after real boot.</p>${rows}</main></html>`);
  }
  return report;
}
async function proveShieldMutation(url, output) {
  const folder = path.resolve(output), healthy = await runPilot(url, path.join(folder, 'healthy'));
  if (!healthy.pass) throw Error('PILOT_MUTATION_HEALTHY_CONTROL_RED');
  const attempt = crypto.randomUUID(), attemptFolder = path.join(folder, attempt);
  fs.mkdirSync(attemptFolder, { recursive: true });
  const original = path.resolve(__dirname, '../../dist'), mutated = path.join(attemptFolder, 'build'), childOutput = path.join(attemptFolder, 'session');
  fs.cpSync(original, mutated, { recursive: true });
  const candidates = fs.readdirSync(path.join(mutated, 'assets')).filter(file => file.endsWith('.js') &&
    fs.readFileSync(path.join(mutated, 'assets', file), 'utf8').includes('skyriver.shieldPulse'));
  if (candidates.length !== 1) throw Error('PILOT_MUTATION_SHIELD_FACTORY_FLOOR');
  const file = path.join(mutated, 'assets', candidates[0]), before = fs.readFileSync(file, 'utf8');
  const start = before.indexOf('skyriver.shieldPulse'), tail = before.slice(start);
  const match = tail.match(/trigger\(([\w$]+)\)\{[^{}]*\}/);
  if (!match || match.index > 1000) throw Error('PILOT_MUTATION_TRIGGER_FORMAT');
  const index = start + match.index;
  const after = before.slice(0, index) + `trigger(${match[1]}){}` + before.slice(index + match[0].length);
  fs.writeFileSync(file, after);
  const fault = { attempt, kind: 'Remove the shield pulse trigger from the built artifact', file: `assets/${candidates[0]}`,
    beforeSha256: sha(before), afterSha256: sha(after), removed: match[0], intended: 'PILOT_VISIBLE_SHIELD_PULSE' };
  fs.writeFileSync(path.join(folder, 'mutation.json'), JSON.stringify(fault, null, 2));
  const server = http.createServer((request, response) => {
    const relative = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname).slice(1) || 'index.html';
    const resolved = path.resolve(mutated, relative);
    if (!resolved.startsWith(mutated + path.sep) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) { response.writeHead(404); response.end(); return; }
    const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.gz': 'application/octet-stream' };
    response.setHeader('Content-Type', types[path.extname(resolved)] || 'application/octet-stream');
    response.end(fs.readFileSync(resolved));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let code = 0, stdout = '', stderr = '';
  try {
    try {
      const result = await promisify(execFile)(process.execPath, [__filename, `http://127.0.0.1:${server.address().port}/`,
        childOutput, '--artifact-directory', mutated], { timeout: LIMITS.sessionMs + 15000, maxBuffer: 1024 * 1024 });
      ({ stdout, stderr } = result);
    } catch (error) { code = error.code; stdout = error.stdout; stderr = error.stderr; }
    const red = JSON.parse(fs.readFileSync(path.join(childOutput, 'report.json'), 'utf8'));
    const contact = red.scenarios[3];
    const manifestBound = red.buildManifest.some(row => row.file === fault.file && row.sha256 === fault.afterSha256);
    const servedBound = red.artifacts.some(row => row.sha256 === fault.afterSha256);
    const caught = manifestBound && servedBound && code === 1 && !red.pass && red.scenarios.slice(0, 3).every(row => row.verdict === 'GREEN') &&
      contact.verdict === 'RED' && contact.failure.includes(fault.intended);
    const proof = { healthy: healthy.pass, healthyFrames: healthy.trace.length, mutation: fault, manifestBound, servedBound, mutatedReport: path.relative(folder, path.join(childOutput, 'report.json')), mutatedStrip: path.relative(folder, path.join(childOutput, 'report.html')), childExitCode: code, caught, contact, stdout, stderr };
    fs.writeFileSync(path.join(folder, 'mutation-proof.json'), JSON.stringify(proof, null, 2));
    fs.writeFileSync(path.join(folder, 'mutation-proof.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pilot mutation proof</title><style>body{background:#0b1017;color:#d8e2ef;font:15px/1.5 system-ui;max-width:1000px;margin:auto;padding:24px}a{color:#8fe3ff}pre{overflow:auto}</style><h1>Shield mutation: ${caught ? 'CAUGHT' : 'ESCAPED'}</h1><p>Healthy: ${healthy.pass}. Mutated child exit: ${escape(code)}.</p><p><a href="healthy/report.html">Healthy scenario strips</a> · <a href="${escape(proof.mutatedStrip)}">Mutated scenario strips</a></p><pre>${escape(JSON.stringify(proof, null, 2))}</pre></html>`);
    if (!caught) throw Error('PILOT_MUTATION_ESCAPED');
    return proof;
  } finally { await new Promise(resolve => server.close(resolve)); }
}
module.exports = { runPilot, proveShieldMutation, localThree, LIMITS, SCENARIOS };
if (require.main === module) {
  const args = process.argv.slice(2), [url, output] = args;
  if (!url || !output) throw Error('Usage: PLAYWRIGHT_MODULE=/path/to/playwright node tools/render-evidence/pilot.cjs BUILD_URL OUTPUT_DIRECTORY');
  const directoryIndex = args.indexOf('--artifact-directory');
  const action = args.includes('--prove-shield-mutation') ? proveShieldMutation(url, output) :
    runPilot(url, output, directoryIndex < 0 ? {} : { buildDirectory: args[directoryIndex + 1] });
  action.then(report => { console.log(JSON.stringify({ pass: report.pass ?? report.caught, landingReady: report.landingReady, elapsedMs: report.elapsedMs, failure: report.failure })); process.exitCode = (report.landingReady ?? report.caught) ? 0 : 1; }).catch(error => { console.error(error); process.exitCode = 1; });
}
