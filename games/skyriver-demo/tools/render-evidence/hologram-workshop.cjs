'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const game = path.resolve(__dirname, '../..');
const repository = path.resolve(game, '../..');
const { gpuLock } = require('./player-evasion.cjs');

function parseOptions(argv) {
  const options = { url: 'http://127.0.0.1:5199/', output: path.join(repository, '.plans/skyriver-hologram-proof/evidence'),
    build: path.join(repository, '.plans/skyriver-hologram-proof/live'), mode: 'all', requireTextures: false, warmup: 120, samples: 600 };
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index], value = argv[index + 1];
    if (!['--url', '--out', '--build', '--warmup', '--samples', '--mode', '--require-textures'].includes(name) || value === undefined) throw Error('Unknown or incomplete argument: ' + name);
    if (name === '--require-textures') { if (!['true', 'false'].includes(value)) throw Error('Use true or false for require-textures.'); options.requireTextures = value === 'true'; }
    else if (name === '--mode') options.mode = value;
    else if (name === '--url') options.url = new URL(value).href;
    else if (name === '--out') options.output = path.resolve(value);
    else if (name === '--build') options.build = path.resolve(value);
    else options[name.slice(2)] = Number(value);
  }
  if (!['all', 'visual', 'performance'].includes(options.mode)) throw Error('Mode must be all, visual, or performance.');
  if (!Number.isInteger(options.warmup) || options.warmup < 60 || options.warmup > 600) throw Error('Warmup must be 60 to 600 frames.');
  if (!Number.isInteger(options.samples) || options.samples < 300 || options.samples > 1800) throw Error('Samples must be 300 to 1800 frames.');
  return options;
}
function stats(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const at = q => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * q) - 1)] : null;
  return { count: sorted.length, mean: sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null,
    p50: at(0.5), p95: at(0.95), p99: at(0.99), max: sorted.at(-1) ?? null };
}
function filesAt(directory) {
  return fs.readdirSync(directory, { recursive: true }).filter(file => fs.statSync(path.join(directory, file)).isFile())
    .sort().map(file => ({ file, bytes: fs.statSync(path.join(directory, file)).size,
      sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(directory, file))).digest('hex') }));
}
function inspectViewer() {
  const api = window.__hologramProof;
  const methods = ['read', 'setTime', 'setView', 'setPose', 'setCount', 'setGlow', 'setVisible', 'setWireframe', 'setPaused', 'suspend', 'resume', 'renderFrame'];
  for (const name of methods) if (typeof api?.[name] !== 'function') throw Error('HOLOGRAM_API_MISSING:' + name);
  const renderer = api.renderer, camera = api.camera, gl = renderer.getContext();
  const extension = gl.getExtension('WEBGL_debug_renderer_info');
  const meshes = [];
  api.scene.traverse(object => {
    if (!object.isMesh || !object.geometry?.getAttribute('position')) return;
    const geometry = object.geometry; if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox, names = []; let parent = object;
    while (parent) { if (parent.name) names.push(parent.name); parent = parent.parent; }
    const isPerformer = typeof object.material?.name === 'string' && object.material.name.startsWith('afterhours.') && !object.material.name.endsWith('.depth');
    const textureBindings = {};
    if (isPerformer) for (const key of ['albedo', 'normalMap']) {
      const texture = object.material.uniforms?.[key]?.value; if (!texture?.isTexture) continue;
      const image = texture.image, native = renderer.properties.get(texture).__webglTexture;
      const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 32;
      const context = canvas.getContext('2d'); let colors = null, error = null;
      try { context.drawImage(image, 0, 0, 32, 32); const bytes = context.getImageData(0, 0, 32, 32).data, distinct = new Set();
        for (let i = 0; i < bytes.length; i += 4) distinct.add([bytes[i], bytes[i + 1], bytes[i + 2]].join(',')); colors = distinct.size;
      } catch (caught) { error = caught.message; }
      textureBindings[key] = { width: image?.naturalWidth ?? image?.width ?? 0, height: image?.naturalHeight ?? image?.height ?? 0,
        decoded: image?.complete !== false, url: image?.currentSrc ?? image?.src ?? null, gpuBound: !!native && gl.isTexture(native), distinct32pxColors: colors, error };
    }
    const positions = geometry.getAttribute('position').array; let checksum = 0;
    if (isPerformer) for (let index = 0; index < positions.length; index++) checksum += positions[index] * (index % 97 + 1);
    meshes.push({ name: object.name, meshUuid: object.uuid, parentUuid: object.parent?.uuid ?? null, geometryUuid: geometry.uuid,
      materialState: { visible: object.visible, transparent: object.material?.transparent, colorWrite: object.material?.colorWrite, depthWrite: object.material?.depthWrite, depthFunc: object.material?.depthFunc, blending: object.material?.blending, forceSinglePass: object.material?.forceSinglePass }, isPerformer, material: object.material?.name, textureBindings, isSkinnedMesh: !!object.isSkinnedMesh,
      skinAttributes: ['skinIndex', 'skinWeight'].filter(name => !!geometry.getAttribute(name)), uvVertices: geometry.getAttribute('uv')?.count ?? 0, ancestors: names, type: geometry.type, checksum, vertices: geometry.getAttribute('position').count,
      indices: geometry.index?.count ?? null, dimensions: [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z], visible: object.visible });
  });
  return { state: api.read(), camera: { position: camera.position.toArray(), quaternion: camera.quaternion.toArray(),
      projection: camera.projectionMatrix.toArray(), near: camera.near, far: camera.far }, meshes,
    drawingBuffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], viewport: [innerWidth, innerHeight], dpr: devicePixelRatio,
    pixelRatio: renderer.getPixelRatio(), resources: { geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? null }, device: { vendor: gl.getParameter(gl.VENDOR), renderer: gl.getParameter(gl.RENDERER),
      unmaskedVendor: extension ? gl.getParameter(extension.UNMASKED_VENDOR_WEBGL) : null,
      unmaskedRenderer: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : null },
    overflow: document.documentElement.scrollWidth > innerWidth,
    controls: [...document.querySelectorAll('button,select,input')].map(element => ({ id: element.id, tag: element.tagName,
      type: element.type, text: element.textContent?.trim(), value: element.value, checked: element.checked })) };
}
async function frames(page, count = 3) {
  await page.evaluate(count => new Promise(resolve => {
    const api = window.__hologramProof;
    let remaining = count;
    const next = () => { api.renderFrame(); if (--remaining === 0) resolve(); else requestAnimationFrame(next); };
    requestAnimationFrame(next);
  }), count);
}
async function screenshot(page, output, name) {
  await page.evaluate(() => { const api = window.__hologramProof; api.setPaused(true); api.resume(); });
  await page.waitForTimeout(350);
  await page.evaluate(() => window.__hologramProof.suspend());
  await page.evaluate(() => window.scrollTo(0, 0));
  const file = 'proof-' + name + '.png';
  await page.screenshot({ path: path.join(output, file) });
  if (['-hero', '-close', '-rear'].some(suffix => name.endsWith(suffix))) process.stdout.write(JSON.stringify({ captureReady: file }) + '\n');
  return file;
}
function visiblePerformerPixels() {
  const api = window.__hologramProof, gl = api.renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
  const hidden = new Uint8Array(width * height * 4), shown = new Uint8Array(hidden.length), original = api.read().visible;
  api.setVisible(false); api.renderFrame(); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, hidden);
  api.setVisible(true); api.renderFrame(); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, shown);
  let addedBluePixels = 0, totalDelta = 0; const bounds = [width, height, -1, -1];
  for (let index = 0; index < hidden.length; index += 4) {
    const blueDelta = shown[index + 2] - hidden[index + 2];
    totalDelta += Math.abs(shown[index] - hidden[index]) + Math.abs(shown[index + 1] - hidden[index + 1]) + Math.abs(blueDelta);
    if (blueDelta <= 12 || shown[index + 2] <= shown[index] * 1.1 || shown[index + 2] < shown[index + 1] * 0.9) continue;
    addedBluePixels++; const pixel = index / 4, x = pixel % width, y = Math.floor(pixel / width);
    bounds[0] = Math.min(bounds[0], x); bounds[1] = Math.min(bounds[1], y); bounds[2] = Math.max(bounds[2], x); bounds[3] = Math.max(bounds[3], y);
  }
  api.setVisible(original); api.renderFrame();
  const minimum = Math.max(64, Math.ceil(width * height * 0.00005));
  return { method: 'Actual default-framebuffer pixel difference between the paused hidden and shown performer. No geometry or material substitute.',
    addedBluePixels, minimum, totalRgbDelta: totalDelta, boundsBottomOrigin: bounds, drawingBuffer: [width, height], pass: addedBluePixels >= minimum };
}
function projectionSolidPixels() {
  const api = window.__hologramProof, gl = api.renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
  const projection = new Uint8Array(width * height * 4), solid = new Uint8Array(projection.length);
  api.setSolid(false); api.renderFrame(); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, projection);
  api.setSolid(true); api.renderFrame(); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, solid);
  let changedPixels = 0, sourceWarmPixels = 0;
  for (let i = 0; i < solid.length; i += 4) {
    if (Math.abs(solid[i] - projection[i]) + Math.abs(solid[i + 1] - projection[i + 1]) + Math.abs(solid[i + 2] - projection[i + 2]) > 32) changedPixels++;
    if (solid[i] > solid[i + 2] * 1.1 && solid[i] - projection[i] > 16) sourceWarmPixels++;
  }
  api.setSolid(false); api.renderFrame();
  return { method: 'Actual framebuffer difference between projection and Solid source-color rendering at the same paused camera.',
    changedPixels, sourceWarmPixels, drawingBuffer: [width, height], pass: changedPixels >= 64 };
}

async function verifyNavigation(page) {
  await page.evaluate(() => { const api = window.__hologramProof; api.setPaused(false); api.resume(); });
  await page.waitForTimeout(100);
  const before = await page.evaluate(() => ({ nonce: window.__hologramLifecycle.nonce, timeS: window.__hologramProof.read().timeS }));
  await page.locator('a[href="/README.html"]').click();
  await page.waitForURL('**/README.html', { timeout: 10000 });
  const readme = { url: page.url(), title: await page.title(), text: (await page.locator('body').innerText()).slice(0, 1200) };
  await page.goBack({ waitUntil: 'commit', timeout: 10000 });
  await page.waitForFunction(() => !!window.__hologramProof?.read, null, { timeout: 10000 });
  await page.waitForTimeout(200);
  const after = await page.evaluate(() => ({ nonce: window.__hologramLifecycle.nonce, lifecycle: window.__hologramLifecycle.events,
    timeS: window.__hologramProof.read().timeS, contextLost: window.__hologramProof.renderer.getContext().isContextLost(),
    navigation: performance.getEntriesByType('navigation').map(entry => ({ type: entry.type, notRestoredReasons: entry.notRestoredReasons?.toJSON?.() ?? null })) }));
  await page.evaluate(() => { const api = window.__hologramProof; api.setPaused(true); api.suspend(); });
  const pixels = await page.evaluate(visiblePerformerPixels), restoredFromCache = before.nonce === after.nonce;
  return { before, readme, after, restoredFromCache, persistedPageshow: after.lifecycle.some(event => event.type === 'pageshow' && event.persisted), pixels,
    pass: !after.contextLost && pixels.pass && (restoredFromCache ? after.timeS > before.timeS : after.timeS > 0) };
}
async function verifyServer(url) {
  const address = new URL(url), transport = require(address.protocol === 'https:' ? 'node:https' : 'node:http');
  const request = rawPath => new Promise((resolve, reject) => {
    const req = transport.request({ hostname: address.hostname, port: address.port || undefined, path: rawPath, method: 'GET' }, response => {
      let body = ''; response.setEncoding('utf8'); response.on('data', chunk => { if (body.length < 4096) body += chunk; });
      response.on('end', () => resolve({ path: rawPath, status: response.statusCode, body: body.slice(0, 4096) }));
    });
    req.setTimeout(5000, () => req.destroy(Error('The local server did not respond.'))); req.on('error', reject); req.end();
  });
  const malformed = await request('//'), after = await request('/'), rawAsset = await request('/Michelle.glb');
  return { method: 'Real raw HTTP GET //, then a fresh GET / on the same local server.', malformed, after, rawAsset,
    pass: malformed.status >= 400 && malformed.status < 500 && after.status === 200 && after.body.includes('AFTERHOURS') };
}

async function verifyControls(page, viewport, output, options = {}) {
  const row = { id: viewport.id, captures: [], checks: [], poses: [] };
  const check = (name, pass, data) => { row.checks.push({ name, pass, ...(data === undefined ? {} : { data }) }); };
  await page.waitForFunction(() => !!window.__hologramProof?.read, null, { timeout: 60000 });
  await page.evaluate(() => { const api = window.__hologramProof; api.setPaused(false); api.resume(); });
  await page.waitForTimeout(100);
  await page.locator('#pause').click();
  const paused = await page.evaluate(() => window.__hologramProof.read());
  check('Pause control stops animation', paused.paused === true);
  await page.waitForTimeout(60);
  const held = await page.evaluate(() => window.__hologramProof.read());
  check('Paused time stays fixed', held.timeS === paused.timeS);
  await page.locator('#pose').selectOption('0');
  const before = await page.evaluate(() => window.__hologramProof.read());
  await page.locator('#next').click();
  const next = await page.evaluate(() => window.__hologramProof.read());
  await page.locator('#prev').click();
  const previous = await page.evaluate(() => window.__hologramProof.read());
  check('Step moves time forward', next.timeS > before.timeS);
  check('Back restores the prior step', Math.abs(previous.timeS - before.timeS) < 1e-8);
  await page.waitForTimeout(350);
  await page.evaluate(() => window.__hologramProof.suspend());
  await page.locator('#pose').selectOption('0');
  for (const view of ['hero', 'close']) {
    await page.locator('#view').selectOption(view); await frames(page);
    row.captures.push(await screenshot(page, output, viewport.id + '-' + view));
  }
  for (let pose = 0; pose < 4; pose++) {
    await page.locator('#pose').selectOption(String(pose));
    await page.locator('#view').selectOption('hero');
    await frames(page);
    const captured = await page.evaluate(inspectViewer);
    check('Pose ' + pose + ' control selects the actual pose', captured.state.pose === pose);
    row.poses.push(captured);
    const colors = captured.meshes.filter(mesh => mesh.isPerformer), depth = captured.meshes.filter(mesh => mesh.material === 'afterhours.front.depth');
    if (depth.length) check('Pose ' + pose + ' color and depth share the same actual geometry', colors.length === 4 && depth.length === 4
      && colors.every(color => depth.some(child => child.parentUuid === color.meshUuid && child.geometryUuid === color.geometryUuid))); 
    row.captures.push(await screenshot(page, output, viewport.id + '-pose-' + pose));
    if (pose === 0) row.initial = captured;
  }
  check('Four poses have four distinct real geometry layouts', new Set(row.poses.map(value => value.meshes.find(mesh => mesh.isPerformer)?.checksum)).size === 4);
  const performer = row.initial.meshes.find(mesh => mesh.isPerformer);
  check('Performer has volume in all three geometry axes', !!performer && performer.dimensions.every(value => value > 1));
  if (options.requireTextures) {
    row.authored = { textureBindings: performer?.textureBindings, staticMeshes: row.initial.meshes.filter(mesh => mesh.isPerformer) };
    check('Authored albedo and normal textures are decoded and bound to real GPU textures', ['albedo', 'normalMap'].every(key => {
      const value = performer?.textureBindings[key]; return value && value.decoded && value.width > 1 && value.height > 1 && value.gpuBound && !value.error;
    }));
    check('Albedo contains source color detail instead of a flat fallback', (performer?.textureBindings.albedo?.distinct32pxColors ?? 0) > 8);
    check('Baked actor is a real UV-mapped static mesh without skin attributes', !!performer && performer.uvVertices === performer.vertices
      && row.authored.staticMeshes.every(mesh => !mesh.isSkinnedMesh && mesh.skinAttributes.length === 0));
  }
  await page.locator('#pose').selectOption('0');
  row.views = {}; row.visibility = {};
  for (const view of ['hero', 'side', 'rear', 'close']) {
    await page.locator('#view').selectOption(view); await frames(page);
    row.views[view] = await page.evaluate(inspectViewer);
    if (view === 'side' || view === 'rear') {
      row.visibility[view] = await page.evaluate(visiblePerformerPixels);
      check(view + ' view shows actual performer pixels', row.visibility[view].pass, row.visibility[view]);
    }
    row.captures.push(await screenshot(page, output, viewport.id + '-' + view));
  }
  check('Side and rear controls change the real camera',
    JSON.stringify(row.views.hero.camera.position) !== JSON.stringify(row.views.side.camera.position)
    && JSON.stringify(row.views.hero.camera.position) !== JSON.stringify(row.views.rear.camera.position));
  await page.locator('#view').selectOption('hero'); await frames(page);
  const orbitBefore = await page.evaluate(inspectViewer), box = await page.locator('canvas').first().boundingBox();
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.48); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.72, box.y + box.height * 0.55, { steps: 12 }); await page.mouse.up();
  await frames(page, 30);
  row.orbited = await page.evaluate(inspectViewer);
  check('Pointer drag orbits the real 3D camera', JSON.stringify(orbitBefore.camera.quaternion) !== JSON.stringify(row.orbited.camera.quaternion));
  row.captures.push(await screenshot(page, output, viewport.id + '-orbit'));
  await page.locator('#view').selectOption('hero'); await frames(page);
  await page.locator('#wireframe').check(); await frames(page);
  check('Wireframe control changes state', (await page.evaluate(() => window.__hologramProof.read())).wireframe === true);
  row.captures.push(await screenshot(page, output, viewport.id + '-wireframe'));
  await page.locator('#wireframe').uncheck();
  await page.locator('#solid').check(); await frames(page);
  row.solid = await page.evaluate(inspectViewer);
  check('Solid proof control changes state', row.solid.state.solid === true);
  row.captures.push(await screenshot(page, output, viewport.id + '-solid'));
  if (options.requireTextures) {
    await page.locator('#view').selectOption('close'); await frames(page);
    row.captures.push(await screenshot(page, output, viewport.id + '-solid-close'));
    await page.locator('#view').selectOption('hero'); await frames(page);
  }
  await page.locator('#solid').uncheck();
  if (options.requireTextures) {
    row.projectionSolidDifference = await page.evaluate(projectionSolidPixels);
    check('Projection and source-color Solid mode differ in actual rendered pixels', row.projectionSolidDifference.pass);
  }
  await page.locator('#glow').uncheck(); await frames(page);
  check('Glow control changes state', (await page.evaluate(() => window.__hologramProof.read())).glow === false);
  row.captures.push(await screenshot(page, output, viewport.id + '-glow-off'));
  await page.locator('#glow').check();
  await page.locator('#display').uncheck(); await frames(page);
  check('Display control hides the hologram', (await page.evaluate(() => window.__hologramProof.read())).visible === false);
  row.captures.push(await screenshot(page, output, viewport.id + '-hidden'));
  await page.locator('#display').check();
  await page.locator('#count').selectOption('4'); await page.locator('#view').selectOption('hero'); await frames(page);
  row.four = await page.evaluate(inspectViewer);
  check('Stress control selects four copies', row.four.state.count === 4);
  row.captures.push(await screenshot(page, output, viewport.id + '-four'));
  await page.locator('#count').selectOption('1'); await frames(page);
  check('Count control returns to one copy', (await page.evaluate(() => window.__hologramProof.read())).count === 1);
  check('Viewport has no horizontal overflow', !row.initial.overflow);
  const cta = page.getByText('ENTER AFTERHOURS →', { exact: true });
  check('Commercial has a readable DOM entry prompt', await cta.isVisible());
  if (options.requireTextures) {
    row.drawProbeCamera = await prepareComparisonCamera(page); row.drawCountProbes = [];
    for (const workload of [{ name: 'hidden', count: 1, visible: false }, { name: 'one', count: 1, visible: true }, { name: 'four', count: 4, visible: true }]) {
      await page.evaluate(workload => { const api = window.__hologramProof; api.setCount(workload.count); api.setVisible(workload.visible); }, workload);
      row.drawCountProbes.push({ ...workload, ...await page.evaluate(probeDraws) });
    }
    await page.evaluate(() => { const api = window.__hologramProof; api.setCount(1); api.setVisible(true); api.setView('hero'); });
  }
  row.navigation = await verifyNavigation(page);
  check('README navigation and Back restore a live rendered viewer', row.navigation.pass, row.navigation);
  row.captures.push(await screenshot(page, output, viewport.id + '-after-back'));
  row.captures = [...new Set(row.captures)];
  row.pass = row.checks.every(value => value.pass);
  return row;
}
function probeDraws() {
  const api = window.__hologramProof, gl = api.renderer.getContext(), originals = {}, counts = { calls: 0, triangles: 0, lines: 0, points: 0 };
  const methods = ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'];
  for (const name of methods) {
    originals[name] = gl[name];
    gl[name] = function (...args) {
      const mode = args[0], vertices = name.startsWith('drawArrays') ? args[2] : args[1];
      const copies = name === 'drawArraysInstanced' ? args[3] : name === 'drawElementsInstanced' ? args[4] : 1;
      counts.calls++;
      if (mode === gl.TRIANGLES) counts.triangles += vertices / 3 * copies;
      else if (mode === gl.TRIANGLE_STRIP || mode === gl.TRIANGLE_FAN) counts.triangles += Math.max(0, vertices - 2) * copies;
      else if (mode === gl.LINES) counts.lines += vertices / 2 * copies;
      else if (mode === gl.LINE_STRIP) counts.lines += Math.max(0, vertices - 1) * copies;
      else if (mode === gl.POINTS) counts.points += vertices * copies;
      return originals[name].apply(this, args);
    };
  }
  try { api.renderFrame(); return { actualGl: counts, reported: api.read() }; }
  finally { for (const name of methods) gl[name] = originals[name]; }
}
async function prepareComparisonCamera(page) {
  return page.evaluate(() => {
    const api = window.__hologramProof;
    api.suspend(); api.setPaused(true); api.setWireframe(false); api.setSolid(false); api.setCount(4); api.setVisible(true); api.setPose(0); api.setTime(0); api.setView('hero');
    api.scene.updateMatrixWorld(true);
    const meshes = []; api.scene.traverse(object => { if (object.isMesh && typeof object.material?.name === 'string' && object.material.name.startsWith('afterhours.') && !object.material.name.endsWith('.depth')) meshes.push(object); });
    if (meshes.length !== 4) throw Error('HOLOGRAM_FOUR_REAL_MESHES_REQUIRED');
    const boxes = meshes.map(mesh => { if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox(); return mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld); });
    const all = boxes[0].clone(); for (const box of boxes.slice(1)) all.union(box);
    const center = all.min.clone().add(all.max).multiplyScalar(0.5);
    const direction = api.camera.position.clone().sub(api.controls.target).normalize();
    let distance = api.camera.position.distanceTo(api.controls.target), projected = [], fits = false;
    api.controls.target.copy(center);
    for (let attempt = 0; attempt < 30; attempt++) {
      api.controls.maxDistance = Math.max(api.controls.maxDistance, distance + 10);
      api.camera.far = Math.max(api.camera.far, distance + 500); api.camera.updateProjectionMatrix();
      api.camera.position.copy(center).addScaledVector(direction, distance); api.controls.update(); api.camera.updateMatrixWorld(true);
      projected = boxes.map(box => {
        const corners = [];
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z])
          corners.push(center.clone().set(x, y, z).project(api.camera).toArray());
        return corners;
      });
      fits = projected.every(corners => corners.every(point => Math.abs(point[0]) <= 0.9 && Math.abs(point[1]) <= 0.9 && Math.abs(point[2]) < 1));
      if (fits) break; distance *= 1.15;
    }
    if (!fits) throw Error('HOLOGRAM_COMPARISON_CAMERA_CANNOT_FRAME_FOUR');
    api.renderFrame();
    return { method: 'One wide real camera retains all four actual performer bounds inside the frustum. It stays fixed for hidden, one, and four.',
      fits, distance, position: api.camera.position.toArray(), quaternion: api.camera.quaternion.toArray(), projectedCorners: projected };
  });
}
function sameCamera(a, b) {
  return ['position', 'quaternion', 'projection'].every(key => a[key].length === b[key].length
    && a[key].every((value, index) => Math.abs(value - b[key][index]) <= 1e-7)) && a.near === b.near && a.far === b.far;
}

async function measure(page, settings, options) {
  await page.evaluate(settings => {
    const api = window.__hologramProof; api.suspend(); api.setPaused(true); api.setWireframe(false);
    api.setCount(settings.count); api.setGlow(true); api.setVisible(settings.visible); api.setPose(0); api.setTime(0);
  }, settings);
  await frames(page, 3);
  const initial = await page.evaluate(inspectViewer), draws = await page.evaluate(probeDraws);
  const data = await page.evaluate(async ({ warmup, samples }) => {
    const api = window.__hologramProof, gl = api.renderer.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const rows = [], gpu = [], pending = []; let skipped = 0, last = null;
    const poll = () => {
      for (let index = pending.length - 1; index >= 0; index--) {
        const item = pending[index]; if (!gl.getQueryParameter(item.query, gl.QUERY_RESULT_AVAILABLE)) continue;
        gpu.push({ frame: item.frame, gpuMs: gl.getQueryParameter(item.query, gl.QUERY_RESULT) / 1e6,
          disjoint: gl.getParameter(ext.GPU_DISJOINT_EXT) });
        gl.deleteQuery(item.query); pending.splice(index, 1);
      }
    };
    await new Promise((resolve, reject) => {
      let index = -warmup;
      const frame = timestamp => {
        try {
          if (ext) poll();
          let query = null;
          if (index >= 0 && ext) {
            if (pending.length < 128) { query = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, query); }
            else skipped++;
          }
          const start = performance.now(); api.renderFrame(); const submitMs = performance.now() - start;
          if (query) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push({ frame: index, query }); }
          if (index >= 0) rows.push({ frame: index, submitMs, rafIntervalMs: last === null ? null : timestamp - last });
          last = timestamp; index++;
          if (index === samples) resolve(); else requestAnimationFrame(frame);
        } catch (error) { reject(error); }
      };
      requestAnimationFrame(frame);
    });
    const deadline = performance.now() + 10000;
    while (pending.length && performance.now() < deadline) { poll(); if (pending.length) await new Promise(resolve => setTimeout(resolve, 10)); }
    return { supported: !!ext, warmupFrames: warmup, rows, gpu: gpu.sort((a, b) => a.frame - b.frame), skipped, pending: pending.length };
  }, { warmup: options.warmup, samples: options.samples });
  const final = await page.evaluate(inspectViewer), backend = initial.device.unmaskedRenderer ?? initial.device.renderer;
  const native = !/swiftshader|llvmpipe|software|basic render/i.test(backend) && /metal|apple|nvidia|amd|intel|radeon|geforce/i.test(backend);
  return { ...settings, initial, final, draws, ...data, nativeBackend: native,
    submitMs: stats(data.rows.map(row => row.submitMs)), rafIntervalMs: stats(data.rows.map(row => row.rafIntervalMs)),
    gpuMs: stats(data.gpu.filter(row => !row.disjoint).map(row => row.gpuMs)),
    pass: native && data.supported && data.rows.length === options.samples && data.gpu.length === options.samples
      && data.gpu.every(row => !row.disjoint) && data.pending === 0 && data.skipped === 0
      && sameCamera(initial.camera, final.camera)
      && JSON.stringify(initial.drawingBuffer) === JSON.stringify(final.drawingBuffer) };
}
function writeReport(output, report) {
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const metric = value => value.mean === null ? 'Unavailable' : [value.mean, value.p95, value.p99, value.max].map(number => number.toFixed(3)).join(' / ');
  const stem = report.options.mode === 'visual' ? 'visual-report' : 'browser-measurements';
  fs.writeFileSync(path.join(output, stem + '.json'), JSON.stringify(report, null, 2) + '\n');
  const performance = report.performance.map(row => '<tr><td>' + escape(row.id) + '</td><td>' + row.rows.length + '</td><td>'
    + row.draws.actualGl.calls + '</td><td>' + row.draws.actualGl.triangles + '</td><td>' + row.final.resources.geometries + ' / '
    + row.final.resources.textures + ' / ' + row.final.resources.programs + '</td><td>' + metric(row.submitMs) + '</td><td>' + metric(row.rafIntervalMs)
    + '</td><td>' + metric(row.gpuMs) + '</td></tr>').join('');
  const visuals = report.controls.map(row => '<section><h2>' + escape(row.id) + '</h2><p>' + row.checks.filter(check => check.pass).length + ' / ' + row.checks.length + ' checks passed.</p><details><summary>Control, volume, visibility, and navigation checks</summary><ul>' + row.checks.map(check => '<li>' + escape(check.name) + ': ' + check.pass + '</li>').join('') + '</ul></details><div class="gallery">'
    + row.captures.map(file => '<figure><a href="' + file + '"><img src="' + file + '" alt="' + escape(file) + '"></a><figcaption>' + escape(file) + '</figcaption></figure>').join('') + '</div></section>').join('');
  const device = report.performance[0]?.initial.device.unmaskedRenderer ?? report.controls[0]?.initial.device.unmaskedRenderer ?? 'Not measured';
  const buffers = report.performance.filter(row => row.name === 'hidden').map(row => row.viewport + ': ' + row.initial.drawingBuffer.join(' × ')).join('; ');
  const navigationLimit = report.controls.length && report.controls.every(row => row.navigation?.persistedPageshow)
    ? 'A real persisted pageshow was observed after README Back.'
    : 'README Back restored the viewer through a normal reload. A real BFCache persisted restoration was not observed in this browser run.';
  const resourceSets = [...new Set(report.performance.map(row => [row.final.resources.geometries, row.final.resources.textures, row.final.resources.programs].join(' / ')))];
  const resourceNote = resourceSets.length === 1 ? 'Timed geometry / texture / program counts stay fixed at ' + resourceSets[0] + '.' : 'Actual resource counts are listed for each case.';
  const first = report.controls[0]?.initial.state;
  const model = first ? first.modelTriangles.toLocaleString() + ' triangles per performer; four CPU pose arrays total ' + first.residentPoseBytes.toLocaleString() + ' bytes.' : '';
  fs.writeFileSync(path.join(output, report.options.mode === 'visual' ? 'visual-verification.html' : 'verification.html'), '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hologram browser proof</title><style>body{max-width:1500px;margin:auto;padding:24px;background:#080e19;color:#d9eafa;font:14px/1.6 system-ui}a{color:#7ac5ff}table{border-collapse:collapse}td,th{border:1px solid #28415f;padding:8px;text-align:left}.scroll{overflow:auto}.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}figure{margin:0}img{width:100%;height:auto}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>Standalone hologram proof</h1><p>Technical checks: ' + report.pass + '. Visual quality requires a separate review of the actual renders. ' + escape(model) + '</p><p>Device: ' + escape(device) + '. Render buffers: ' + escape(buffers || 'See captured device records') + '.</p><p>' + escape(navigationLimit) + '</p><p>This report measures the real standalone viewer. No main-city performance claim is made.</p><p>Each metric lists mean / P95 / P99 / maximum in milliseconds. In performance-only mode, control evidence is linked from the identical-build visual receipt; those controls are not repeated during timing. Each case uses ' + report.options.warmup + ' warmup frames and ' + report.options.samples + ' measured frames. CPU submit covers the complete renderFrame call. RAF intervals include browser scheduling and observer work. GPU values come from completed native WebGL timer queries. No gl.finish is used.</p><p>The viewer loop is suspended. Each native RAF callback renders one complete fixed-time frame, including glow. Hidden, one-copy, and four-copy cases retain one fixed camera and resolution. The comparison camera fits all four actual performer bounds. Geometry, texture, and program counts come from the actual renderer. Draw and triangle counts come from one independent complete-frame GL draw probe outside the timed samples. Side and rear visibility checks use real framebuffer pixels before timing. All four pose geometries are exercised by the control run. ' + escape(resourceNote) + ' Before navigation, the UI run has uploaded all four pose geometries. Timing is a warm fixed-pose steady-state measurement. The small GPU differences overlap run variation and do not establish an incremental GPU cost; a negative difference is not a performance gain.</p><p>The real server rejects a malformed GET // and remains available. README navigation and Back are exercised with the browser back-forward-cache disable flag removed. Actual persisted pageshow events are recorded; a reload is not called a cache restore.</p><p>The narrow viewport runs on the same desktop GPU. It is not a phone hardware benchmark.</p><div class="scroll"><table><tr><th>Case</th><th>Samples</th><th>GL draws</th><th>Triangles</th><th>Geometry / textures / programs</th><th>CPU submit</th><th>RAF interval</th><th>GPU</th></tr>' + performance + '</table></div><p><a href="' + stem + '.json">Raw device, controls, poses, draw counts, and all timing samples</a></p>' + visuals + '<pre>' + escape(report.failure || '') + '</pre></html>');
}
async function run(options) {
  const unlock = gpuLock('hologram-workshop-proof'); let browser;
  const report = { startedAt: new Date().toISOString(), method: 'Real Chromium Metal; no clock override, no mocks, one exclusive GPU job.',
    visualAcceptance: 'Pending separate review. Technical success does not establish visual quality.',
    options, buildRecord: null, buildFiles: [], controls: [], performance: [], errors: [], consoleErrors: [], networkFailures: [], pass: false };
  try {
    fs.mkdirSync(options.output, { recursive: true }); report.buildFiles = filesAt(options.build);
    report.buildRecord = JSON.parse(fs.readFileSync(path.join(options.build, 'build.json'), 'utf8'));
    if (options.mode === 'performance') {
      const visualFile = path.join(options.output, 'visual-report.json'), visual = JSON.parse(fs.readFileSync(visualFile, 'utf8'));
      if (!visual.pass || JSON.stringify(visual.buildFiles) !== JSON.stringify(report.buildFiles)) throw Error('The visual receipt must pass on this identical build before timing.');
      report.controls = visual.controls; report.controlEvidence = { file: 'visual-report.json', startedAt: visual.startedAt, identicalBuildFiles: true,
        sha256: crypto.createHash('sha256').update(fs.readFileSync(visualFile)).digest('hex'), note: 'Controls are linked from the completed visual run. They are not repeated during timing.' };
    }
    const modulePath = process.env.PLAYWRIGHT_MODULE || '/Users/pany/.local/share/mise/installs/node/24.14.0/lib/node_modules/@playwright/cli/node_modules/playwright';
    const { chromium } = require(modulePath); report.playwright = require(path.join(modulePath, 'package.json')).version;
    browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ['--disable-back-forward-cache'], args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
    report.browserVersion = browser.version(); report.server = await verifyServer(options.url);
    for (const viewport of [{ id: 'desktop', width: 1440, height: 900 }, { id: 'mobile', width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: 1.25 });
      try {
        const page = await context.newPage();
        await page.addInitScript(() => {
          window.__hologramLifecycle = { nonce: crypto.randomUUID(), events: [] };
          for (const type of ['pagehide', 'pageshow']) addEventListener(type, event => window.__hologramLifecycle.events.push({ type, persisted: event.persisted }));
        });
        page.on('pageerror', error => report.errors.push({ view: viewport.id, message: error.message }));
        page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ view: viewport.id, message: message.text() }); });
        page.on('requestfailed', request => report.networkFailures.push({ view: viewport.id, url: request.url(), error: request.failure()?.errorText }));
        await page.goto(options.url, { waitUntil: 'load', timeout: 60000 });
        if (options.mode !== 'performance') {
          const controls = await verifyControls(page, viewport, options.output, options); report.controls.push(controls);
          if (!controls.pass) throw Error('HOLOGRAM_VISIBLE_CONTROL_PROOF_FAILED:' + viewport.id);
        }
        if (options.mode === 'visual') continue;
        await page.waitForFunction(() => !!window.__hologramProof?.read, null, { timeout: 60000 });
        const comparisonCamera = await prepareComparisonCamera(page);
        report.comparisonCameras ??= []; report.comparisonCameras.push({ view: viewport.id, ...comparisonCamera });
        for (const state of [{ name: 'hidden', visible: false, count: 1 }, { name: 'one', visible: true, count: 1 }, { name: 'four', visible: true, count: 4 }]) {
          const row = await measure(page, { ...state, id: viewport.id + '-' + state.name, viewport: viewport.id }, options);
          report.performance.push(row);
          process.stdout.write(JSON.stringify({ id: row.id, pass: row.pass, draws: row.draws.actualGl, cpu: row.submitMs, gpu: row.gpuMs, buffer: row.initial.drawingBuffer }) + '\n');
        }
        const measured = report.performance.filter(row => row.viewport === viewport.id);
        for (const row of measured) row.sameCameraAndBuffer = sameCamera(row.initial.camera, measured[0].initial.camera)
          && JSON.stringify(row.initial.drawingBuffer) === JSON.stringify(measured[0].initial.drawingBuffer);
      } finally { await context.close(); }
    }
    report.drawScaling = ['desktop', 'mobile'].map(view => {
      const workloads = report.performance.filter(row => row.viewport === view), base = workloads.find(row => row.name === 'hidden');
      if (!base) return { viewport: view, pass: true, cases: [] };
      const cases = workloads.filter(row => row.visible).map(row => {
        const passes = row.initial.meshes.some(mesh => mesh.material === 'afterhours.front.depth') ? 2 : 1;
        return { id: row.id, passesPerCopy: passes, addedDraws: row.draws.actualGl.calls - base.draws.actualGl.calls,
          addedTriangles: row.draws.actualGl.triangles - base.draws.actualGl.triangles,
          pass: row.draws.actualGl.calls - base.draws.actualGl.calls === row.count * passes
            && row.draws.actualGl.triangles - base.draws.actualGl.triangles === row.count * passes * row.initial.state.modelTriangles };
      });
      return { viewport: view, cases, pass: cases.every(row => row.pass) };
    });
    report.buildUnchanged = JSON.stringify(filesAt(options.build)) === JSON.stringify(report.buildFiles);
    report.pass = report.buildUnchanged && report.server.pass && report.errors.length === 0 && report.consoleErrors.length === 0
      && report.controls.every(row => row.pass) && report.drawScaling.every(row => row.pass) && report.performance.every(row => row.pass && row.sameCameraAndBuffer);
  } catch (error) { report.failure = error.stack; throw error; }
  finally { if (browser) await browser.close(); unlock(); writeReport(options.output, report); }
  return report;
}
module.exports = { parseOptions, stats, inspectViewer, verifyControls, measure, probeDraws, writeReport, run };
if (require.main === module) {
  if (process.argv.includes('--help')) process.stdout.write('node tools/render-evidence/hologram-workshop.cjs [--url URL] [--out DIRECTORY] [--build DIRECTORY] [--warmup 120] [--samples 600] [--mode visual|performance|all] [--require-textures true|false]\n');
  else run(parseOptions(process.argv.slice(2))).then(report => { process.stdout.write(JSON.stringify({ pass: report.pass }) + '\n'); if (!report.pass) process.exitCode = 1; })
    .catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
}
