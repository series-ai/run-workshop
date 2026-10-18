'use strict';

// Run the product frame loop. The clock controls test pacing only.
function installPilot(bounds) {
  const app = window.__skyriver, scene = app.scene, camera = scene.camera;
  const V = window.THREE.Vector3, M = window.THREE.Matrix4;
  const check = (condition, gate, detail) => { if (!condition) throw Error(`${gate}: ${JSON.stringify(detail)}`); };
  app.suspend();
  const nativeRaf = window.requestAnimationFrame, nativeCancel = window.cancelAnimationFrame;
  let serial = 0, now = performance.now(), frames = 0, prior = null;
  const pending = new Map(), events = [], trace = [], near250 = new Set(), near50 = new Set();
  const cpuNear250 = new Set(), gpuNear250 = new Set(), cpuNear50 = new Set(), gpuNear50 = new Set();
  const unsubscribe = app.session.runner.subscribeEvents(record => events.push({ ...record.payload, frame: record.frame }));
  window.requestAnimationFrame = callback => { pending.set(++serial, callback); return serial; };
  window.cancelAnimationFrame = id => pending.delete(id);
  app.resume();
  const hull = scene.scene.getObjectByName('skyriver.shuttle.hull');
  check(hull, 'PILOT_HULL_PRESENT', {});
  const towers = scene.scene.getObjectByName('skyriver.city.towers');
  scene.scene.updateMatrixWorld(true);
  const boxes = Array.from({ length: towers.count }, (_, slot) => {
    const matrix = new M().fromArray(towers.instanceMatrix.array, slot * 16).premultiply(towers.matrixWorld);
    return { slot, matrix, inverse: matrix.clone().invert(), centre: new V().setFromMatrixPosition(matrix) };
  });
  check(boxes.length >= 100, 'PILOT_DRAWN_MASS_FLOOR', boxes.length);
  function gap(box, point) {
    const local = point.clone().applyMatrix4(box.inverse);
    local.clamp(new V(-.5, -.5, -.5), new V(.5, .5, .5)).applyMatrix4(box.matrix);
    return local.distanceTo(point);
  }
  function observe() {
    const flight = app.renderState().current.flight, point = new V(flight.x, flight.y, flight.z);
    const drawn = hull.getWorldPosition(new V()).toArray();
    const delta = prior ? Math.hypot(...drawn.map((x, i) => x - prior.drawn[i])) : 0;
    const tick = app.renderState().current.tick;
    const drawCalls = app.stats().drawCalls;
    check(drawCalls <= 32, 'PILOT_DRAW_BUDGET', { drawCalls });
    for (const [axis, minimum, maximum] of [['x', bounds.minX, bounds.maxX], ['y', bounds.minY, bounds.maxY], ['z', bounds.minZ, bounds.maxZ]]) check(flight[axis] >= minimum - 1e-5 && flight[axis] <= maximum + 1e-5, 'PILOT_DECLARED_VOLUME', { axis, flight, bounds });
    if (prior) {
      const ticks = tick - prior.tick;
      check(ticks >= 0 && ticks <= 2, 'PILOT_TICK_STEP', { tick, prior: prior.tick });
      check(delta <= 32 * Math.max(1, ticks), 'PILOT_BOUNDED_DRAW_STEP', { delta, ticks });
    }
    const trackedGpuIds = prior ? [...prior.native.keys()].filter(id => id.startsWith('gpu:')).map(id => Number(id.slice(4))) : [];
    const rows = window.__skyriverNativeProof.readFlightSources(trackedGpuIds).rows;
    let live = 0, far = 0, close = 0;
    for (const source of rows) {
      if (source.namespace === 'gpu' && source.onScreen && source.sum > .01 && source.distanceM > 250) far++;
      const row = source.namespace === 'gpu' ? source.physicalHull : source;
      if (!row) continue;
      if (!row.onScreen || row.admissionPhase !== 'admitted' && row.admissionPhase !== 'initial' || row.fadeShare <= 1e-5) continue;
      live++;
      check(Math.abs(row.hullShare + row.twinShare - row.fadeShare) <= 1e-5, 'PILOT_SHARE_SUM', row);
      if (row.distanceM > 250) continue;
      check(Math.abs((row.hullShare + row.twinShare) / row.fadeShare - 1) <= 1e-5, 'PILOT_NEAR_SHARE_SUM', row);
      const minimum = row.distanceM < 50 ? .9 : .5;
      check(row.hullShare / row.fadeShare >= minimum - 1e-5, 'PILOT_NEAR_HULL_SHARE', { ...row, minimum });
      const mesh = scene.scene.getObjectByName(row.hullMeshName);
      const offset = row.hullSlot * 16;
      check(mesh?.visible && mesh.parent && row.hullSlot >= 0 && row.hullSlot < mesh.count &&
        [0, 4, 8].every(i => Math.hypot(...mesh.instanceMatrix.array.slice(offset + i, offset + i + 3)) > .1) &&
        mesh.geometry.getAttribute('aFade').getX(row.hullSlot) >= minimum * row.fadeShare - 1e-5,
      'PILOT_SUBMITTED_HULL_FLOOR', row);
      near250.add(row.id);
      (row.namespace === 'cpu' ? cpuNear250 : gpuNear250).add(row.id);
      if (row.distanceM < 50) {
        near50.add(row.id); close++;
        (row.namespace === 'cpu' ? cpuNear50 : gpuNear50).add(row.id);
      }
    }
    check(live + far >= 1 && boxes.length >= 100, 'PILOT_DRAW_WORK_FLOOR',
      { visibleHulls: live, distantSources: far, boxes: boxes.length });
    const native = new Map(rows.map(row => row.namespace === 'gpu' ? row.physicalHull : row).filter(Boolean).map(row => [row.id, row]));
    if (prior) {
      const sources = new Map(rows.filter(row => row.namespace === 'gpu').map(row => [row.id, row]));
      for (const [id, before] of prior.native) {
        if (before.namespace !== 'gpu' || !before.onScreen || before.sum < .99 || before.distanceM >= 250 || native.has(id)) continue;
        const source = sources.get(id);
        check(source, 'PILOT_TRACKED_SOURCE_PRESENT', { id, tick });
        check(source.distanceM >= 250 || !source.onScreen || source.sourcePresence <= 1e-5,
          'PILOT_CLOSE_SOURCE_BODY_MISSING', { id, tick, source });
      }
    }
    if (prior) for (const [id, row] of native) {
      const before = prior.native.get(id);
      if (before && before.onScreen && row.onScreen && before.sum >= .99 && before.distanceM < 250 && row.distanceM < 250) {
        check(Math.abs(row.sum - before.sum) <= .35, 'PILOT_NO_BLINK', { id, tick });
      }
    }
    const record = { tick, drawCalls, drawn, delta, flight: { ...flight }, tier: app.stats().tier, live, far, close,
      district: window.__skyriverDiag.district.at(scene.routePosition()).id,
      route: scene.routePosition(), pulse: app.shieldPulse.mesh.visible && app.shieldPulse.mesh.material.opacity > 0 };
    trace.push(record); prior = { ...record, native }; frames++;
    return record;
  }
  function step(count = 1, steer) {
    for (let i = 0; i < count; i++) {
      steer?.(app.renderState().current.flight);
      now += 1000 / 30;
      const callbacks = [...pending.values()]; pending.clear();
      check(callbacks.length > 0, 'PILOT_FRAME_LOOP_PRESENT', frames);
      for (const callback of callbacks) callback(now);
      observe();
    }
    return trace.at(-1);
  }
  function aim(target, flight, steer = (yaw, pitch) => app.session.setSteerAxes(yaw, pitch)) {
    const dx = target.x - flight.x, dz = target.z - flight.z, dy = target.y - flight.y;
    let yaw = Math.atan2(dx, dz) / (Math.PI * 2) - flight.yaw;
    yaw -= Math.round(yaw);
    const pitch = Math.max(-.15, Math.min(.15, Math.atan2(dy, Math.hypot(dx, dz)) / (Math.PI * 2))) - flight.pitch;
    steer(Math.max(-1, Math.min(1, yaw / .004)), Math.max(-1, Math.min(1, pitch / .002)));
  }
  function building(controllerDrive = false) {
    let controllerDriveFrames = 0;
    const steer = (yaw, pitch) => {
      if (!controllerDrive) { app.session.setSteerAxes(yaw, pitch); return; }
      const stick = rate => rate === 0 ? 0 : -Math.sign(rate) * (.08 + .72 * Math.abs(rate));
      window.__pilotControllerBridge.publish({ index: 0, id: 'Pilot RUN controller', connected: true,
        source: 'steam-input', standardMapping: true, sourceTimestamp: performance.now(), deliveredTimestamp: performance.now(),
        axes: { leftX: stick(yaw), leftY: stick(pitch), rightX: 0, rightY: 0 }, buttons: {} });
    };
    const f = app.renderState().current.flight, point = new V(f.x, f.y, f.z);
    const candidates = boxes.filter(box => {
      const local = point.clone().applyMatrix4(box.inverse);
      return Math.abs(local.y) < .35 && gap(box, point) > 80;
    }).sort((a, b) => gap(a, point) - gap(b, point));
    check(candidates.length >= 1, 'PILOT_BUILDING_TARGET_FLOOR', candidates.length);
    const box = candidates[0], target = { x: box.centre.x, y: f.y, z: box.centre.z };
    const start = trace.length, eventStart = events.length;
    app.session.setThrottle(0);
    let contact = null;
    for (let i = 0; i < 600; i++) {
      const before = app.renderState().current.flight;
      const beforeGap = gap(box, new V(before.x, before.y, before.z));
      const neutralApproach = beforeGap <= bounds.radius + 64;
      if (neutralApproach) steer(0, 0);
      step(1, neutralApproach ? undefined : flight => aim(target, flight, steer));
      if (controllerDrive && Math.abs(app.session.peekInput().yawRate) + Math.abs(app.session.peekInput().pitchRate) > 0) controllerDriveFrames++;
      const shield = events.slice(eventStart).find(event => event.kind === 'shield');
      if (shield) {
        const after = app.renderState().current.flight;
        check(neutralApproach, 'PILOT_NEUTRAL_CONTACT_INPUT', app.session.peekInput());
        const afterGap = gap(box, new V(after.x, after.y, after.z));
        check(beforeGap <= bounds.radius + 32 && afterGap <= bounds.radius + 32,
          'PILOT_SHIELD_AT_DRAWN_MASS', { beforeGap, afterGap, slot: box.slot, shield });
        check(afterGap >= bounds.radius - .1, 'PILOT_NO_DRAWN_PENETRATION', { afterGap });
        check(Math.abs(after.yaw - before.yaw) + Math.abs(after.pitch - before.pitch) > .001,
          'PILOT_DEFLECTION_FLOOR', { before, after });
        check(trace.at(-1).pulse, 'PILOT_VISIBLE_SHIELD_PULSE', { shield, tick: trace.at(-1).tick });
        const pulsePixels = distancePixels('skyriver.shieldPulse', false);
        check(pulsePixels >= 1, 'PILOT_VISIBLE_SHIELD_PULSE', { shield, pulsePixels });
        const centre = new V(after.x, after.y, after.z);
        const nearest = centre.clone().applyMatrix4(box.inverse)
          .clamp(new V(-.5, -.5, -.5), new V(.5, .5, .5)).applyMatrix4(box.matrix);
        const normal = centre.clone().sub(nearest).normalize();
        const forward = new V(Math.sin(after.yaw * Math.PI * 2) * Math.cos(after.pitch * Math.PI * 2),
          Math.sin(after.pitch * Math.PI * 2), Math.cos(after.yaw * Math.PI * 2) * Math.cos(after.pitch * Math.PI * 2));
        const headingErrorDegrees = Math.asin(Math.min(1, Math.abs(forward.dot(normal)))) * 180 / Math.PI;
        check(before.speed >= 100, 'PILOT_IMPACT_SPEED_FLOOR', { before });
        check(after.speed <= before.speed * .8, 'PILOT_CONTACT_SPEED_DROP', { before, after });
        check(headingErrorDegrees <= 2, 'PILOT_SURFACE_TANGENT_HEADING', { normal: normal.toArray(), forward: forward.toArray(), headingErrorDegrees });
        check(Math.abs(after.pitch) <= .04, 'PILOT_LEVEL_CONTACT_SLIDE', { after });
        contact = { controllerDriveFrames, pulsePixels, speedBefore: before.speed, speedAfter: after.speed, headingErrorDegrees,
          normal: normal.toArray(), forward: forward.toArray(), slot: box.slot, matrix: box.matrix.toArray(), beforeGap, afterGap, shield, before, after };
        break;
      }
    }
    check(contact !== null, 'PILOT_CONTACT_EVENT_FLOOR', { target, frames: trace.length - start });
    steer(0, 0); app.session.setThrottle(0);
    return contact;
  }
  // Mask the drawn hull. Read the live shader with and without its probe contribution.
  function hullPixels({ zeroProbe = false } = {}) {
    const renderer = scene.renderer, gl = renderer.getContext(), material = hull.material;
    const savedCamera = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), fov: camera.fov };
    const hidden = [], uniforms = material.userData;
    const l0 = uniforms.probeL0.value.clone(), l1 = uniforms.probeL1.value.clone();
    const target = hull.getWorldPosition(new V());
    camera.position.copy(hull.localToWorld(new V(0, -3.2, 8.5))); camera.lookAt(target); camera.fov = 48;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    scene.scene.traverse(object => { if (object.isMesh && object !== hull) { hidden.push([object, object.visible]); object.visible = false; } });
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    const read = () => { renderer.setRenderTarget(null); renderer.render(scene.scene, camera); const data = new Uint8Array(width * height * 4); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data); return data; };
    const maskMaterial = new window.THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    try {
      const background = scene.scene.background; scene.scene.background = null;
      hull.material = maskMaterial; const mask = read(); hull.material = material;
      uniforms.probeL0.value.set(0, 0, 0); uniforms.probeL1.value.set(0, 0, 0); const off = read();
      if (!zeroProbe) { uniforms.probeL0.value.copy(l0); uniforms.probeL1.value.copy(l1); } const on = read();
      scene.scene.background = background;
      let samples = 0, changed = 0; const delta = [0, 0, 0];
      for (let i = 0; i < mask.length; i += 4) if (mask[i] > 240 && mask[i + 1] > 240 && mask[i + 2] > 240) {
        samples++; let change = 0;
        for (let j = 0; j < 3; j++) { const d = on[i + j] - off[i + j]; delta[j] += d; change += Math.abs(d); }
        if (change >= 3) changed++;
      }
      check(samples >= 100, 'PILOT_HULL_PIXEL_FLOOR', { samples });
      check(changed >= 100, 'PILOT_BOUNCE_PIXEL_FLOOR', { changed });
      const total = delta.reduce((a, b) => a + b, 0);
      check(total >= 100, 'PILOT_BOUNCE_ENERGY_FLOOR', { delta });
      return { samples, changed, delta, chroma: delta.map(x => x / total), l0: l0.toArray(), l1: l1.toArray(),
        route: scene.routePosition(), tick: app.renderState().current.tick };
    } finally {
      hull.material = material; maskMaterial.dispose();
      uniforms.probeL0.value.copy(l0); uniforms.probeL1.value.copy(l1);
      for (const [object, visible] of hidden) object.visible = visible;
      camera.position.copy(savedCamera.position); camera.quaternion.copy(savedCamera.quaternion); camera.fov = savedCamera.fov;
      camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); renderer.state.reset(); scene.composer.render(0);
    }
  }
  function distancePixels(objectName = 'skyriver.traffic.impostors', fixedCrop = true) {
    const renderer = scene.renderer, gl = renderer.getContext();
    const far = scene.scene.getObjectByName(objectName), saved = [];
    check(far, 'PILOT_ISOLATED_DRAW_PRESENT', objectName);
    const background = scene.scene.background, clear = renderer.getClearColor(new window.THREE.Color()), alpha = renderer.getClearAlpha(), layerMask = camera.layers.mask;
    try {
      scene.scene.background = null; renderer.setClearColor(0, 1); camera.layers.set(0);
      scene.scene.traverse(object => {
        if (!object.isMesh || object === far) return;
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          if (material.depthWrite && !material.transparent) {
            const colorWrite = material.colorWrite; saved.push(() => { material.colorWrite = colorWrite; }); material.colorWrite = false;
          } else { const visible = object.visible; saved.push(() => { object.visible = visible; }); object.visible = false; }
        }
      });
      renderer.setRenderTarget(null); renderer.clear(true, true, true); renderer.render(scene.scene, camera);
      const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight, bytes = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      let pixels = 0;
      for (let y = fixedCrop ? 90 : 0; y < (fixedCrop ? 810 : height); y++) for (let x = fixedCrop ? 160 : 0; x < (fixedCrop ? 1407 : width); x++) {
        const i = ((height - 1 - y) * width + x) * 4;
        const r = bytes[i] / 255, g = bytes[i + 1] / 255, b = bytes[i + 2] / 255;
        const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
        if (fixedCrop ? hi >= .45 && hi > 0 && (hi - lo) / hi >= .35 : (.2126 * r + .7152 * g + .0722 * b) * 255 >= 24) pixels++;
      }
      return pixels;
    } finally {
      for (const restore of saved.reverse()) restore();
      scene.scene.background = background; camera.layers.mask = layerMask; renderer.setClearColor(clear, alpha); renderer.state.reset(); scene.composer.render(0);
    }
  }
  function pixels() {
    const renderer = scene.renderer, gl = renderer.getContext();
    scene.composer.render(0);
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    check(width === 1600 && height === 900, 'PILOT_DETECTOR_SIZE', { width, height });
    const data = new Uint8Array(width * height * 4); gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    const lumas = new Float64Array(897840); let n = 0, neonPixels = 0, litPixels = 0;
    for (let y = 90; y < 810; y++) for (let x = 160; x < 1407; x++) {
      const offset = ((height - 1 - y) * width + x) * 4;
      const r = data[offset] / 255, g = data[offset + 1] / 255, b = data[offset + 2] / 255;
      const hi = Math.max(r, g, b), lo = Math.min(r, g, b), luma = (.2126 * r + .7152 * g + .0722 * b) * 255;
      lumas[n++] = luma; if (luma >= 24) litPixels++;
      if (hi >= .45 && hi > 0 && (hi - lo) / hi >= .35) neonPixels++;
    }
    lumas.sort(); const at = (n - 1) * .05, fraction = at % 1;
    return { p5: lumas[Math.floor(at)] * (1 - fraction) + lumas[Math.ceil(at)] * fraction,
      neonPixels, litPixels, samples: n, width, height, crop: [160, 90, 1407, 810], tick: app.renderState().current.tick,
      camera: camera.position.toArray(), quaternion: camera.quaternion.toArray(), fov: camera.fov, route: scene.routePosition() };
  }
  window.__pilot = { step, observe, building, hullPixels, pixels, distancePixels, aim, bounds, trace, events, check,
    summary: () => ({ frames, near250: near250.size, near50: near50.size,
      cpuNear250: cpuNear250.size, gpuNear250: gpuNear250.size,
      cpuNear50: cpuNear50.size, gpuNear50: gpuNear50.size, events, bounds }),
    close() { app.suspend(); unsubscribe(); window.requestAnimationFrame = nativeRaf; window.cancelAnimationFrame = nativeCancel; },
  };
}
module.exports = { installPilot };
