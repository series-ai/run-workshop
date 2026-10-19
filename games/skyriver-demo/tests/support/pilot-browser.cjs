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
  const authority = scene.city.authority;
  check(Array.isArray(authority) && authority.length >= 100, 'PILOT_FULL_CITY_AUTHORITY_FLOOR', authority?.length);
  const physical = window.__pilotSolidQueryFactory(authority);
  const componentById = new Map(authority.map(component => [component.id, component]));
  let sourceFrame = -1, sourceRows = null;
  function drawnSources() {
    if (sourceFrame !== frames) {
      const evidence = scene.city.signMountEvidence();
      sourceRows = { towers: evidence.towers, trims: evidence.trims };
      sourceFrame = frames;
    }
    return sourceRows;
  }
  function drawnComponent(id) {
    const component = componentById.get(id);
    check(component, 'PILOT_CONTACT_COMPONENT_FLOOR', { id });
    const evidence = drawnSources();
    const kind = component.sourceKind === 0 ? 'tower' : 'trim';
    const indices = kind === 'tower' ? evidence.towers : evidence.trims;
    const slot = indices.indexOf(component.sourceIndex);
    const mesh = scene.scene.getObjectByName(`skyriver.city.${kind === 'tower' ? 'towers' : 'trim'}`);
    check(slot >= 0 && mesh && slot < mesh.count, 'PILOT_CONTACT_DRAWN_COMPONENT_FLOOR', { id, kind, slot });
    mesh.updateMatrixWorld(true);
    const matrix = new M().fromArray(mesh.instanceMatrix.array, slot * 16).premultiply(mesh.matrixWorld);
    const position = mesh.geometry.getAttribute('position'), index = mesh.geometry.getIndex();
    check(position.count >= 8 && index?.count >= 36, 'PILOT_CONTACT_DRAWN_GEOMETRY_FLOOR', { id, kind });
    const vertices = Array.from({ length: position.count }, (_, vertex) => new V().fromBufferAttribute(position, vertex).applyMatrix4(matrix));
    return { id, kind, slot, matrix, inverse: matrix.clone().invert(), vertices, indices: Array.from(index.array) };
  }
  function nearestDrawnPoint(box, point) {
    const nearest = new V(), candidate = new V();
    let distance = Infinity;
    for (let face = 0; face < box.indices.length; face += 3) {
      const triangle = new window.THREE.Triangle(box.vertices[box.indices[face]], box.vertices[box.indices[face + 1]], box.vertices[box.indices[face + 2]]);
      triangle.closestPointToPoint(point, candidate);
      const gap = candidate.distanceTo(point);
      if (gap < distance) { distance = gap; nearest.copy(candidate); }
    }
    const local = point.clone().applyMatrix4(box.inverse);
    const inside = Math.abs(local.x) < .5 && Math.abs(local.y) < .5 && Math.abs(local.z) < .5;
    return { point: nearest, gap: inside ? -distance : distance };
  }
  function flightHeading(flight) {
    const cp = Math.cos(flight.pitch * Math.PI * 2);
    return new V(Math.sin(flight.yaw * Math.PI * 2) * cp, Math.sin(flight.pitch * Math.PI * 2), Math.cos(flight.yaw * Math.PI * 2) * cp);
  }
  function faceEdgeMargin(box, centre) {
    const surface = nearestDrawnPoint(box, centre).point;
    const local = surface.clone().applyMatrix4(box.inverse);
    const coordinates = local.toArray();
    const faceAxis = [0, 1, 2].sort((a, b) => Math.abs(coordinates[b]) - Math.abs(coordinates[a]))[0];
    const free = [0, 1, 2].filter(axis => axis !== faceAxis);
    let margin = Infinity;
    for (const edgeAxis of free) for (const sign of [-1, 1]) {
      const otherAxis = free.find(axis => axis !== edgeAxis);
      const a = [0, 0, 0], b = [0, 0, 0];
      a[faceAxis] = b[faceAxis] = Math.sign(coordinates[faceAxis]) * .5;
      a[edgeAxis] = b[edgeAxis] = sign * .5;
      a[otherAxis] = -.5; b[otherAxis] = .5;
      const segment = new window.THREE.Line3(new V(...a).applyMatrix4(box.matrix), new V(...b).applyMatrix4(box.matrix));
      margin = Math.min(margin, segment.closestPointToPoint(surface, true, new V()).distanceTo(surface));
    }
    return margin;
  }
  function flatApproach(flight, direction, minimumDistance = 220) {
    const range = 1200;
    const hit = physical.sweep(flight.x, flight.y, flight.z,
      flight.x + direction.x * range, flight.y + direction.y * range, flight.z + direction.z * range, bounds.radius);
    if (!hit || hit.feature < 0 || hit.feature >= 6 || hit.fraction * range < minimumDistance || hit.fraction * range > 1100) return null;
    const component = componentById.get(hit.componentId), evidence = drawnSources();
    if (!component || !(component.sourceKind === 0 ? evidence.towers : evidence.trims).includes(component.sourceIndex)) return null;
    const box = drawnComponent(hit.componentId), centre = new V(hit.x, hit.y, hit.z), margin = faceEdgeMargin(box, centre);
    const normal = centre.clone().sub(nearestDrawnPoint(box, centre).point).normalize();
    const incidence = Math.abs(direction.dot(normal));
    if (margin < 20 || incidence < .98 || incidence > .995) return null;
    const id = hit.componentId, feature = hit.feature, distance = hit.fraction * range;
    const prefixEnd = centre.clone().addScaledVector(direction, -.01);
    const prefixClear = physical.sweep(flight.x, flight.y, flight.z, prefixEnd.x, prefixEnd.y, prefixEnd.z, bounds.radius) === null;
    if (!prefixClear) return null;
    return { componentId: id, kind: box.kind, feature, distance, incidence, normal: normal.toArray(), faceEdgeMarginM: margin, prefixClear,
      startClearanceM: physical.gap(flight.x, flight.y, flight.z) - bounds.radius,
      from: [flight.x, flight.y, flight.z], direction: direction.toArray(), contactCentre: centre.toArray() };
  }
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
    const native = new Map();
    let live = 0, far = 0, close = 0;
    for (const source of rows) {
      if (source.namespace === 'gpu' && source.onScreen && source.sum > .01 && source.distanceM > 250) far++;
      const row = source.namespace === 'gpu' ? source.physicalHull : source;
      if (!row) continue;
      native.set(row.id, row);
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
    if (prior) {
      let sources = null;
      for (const [id, before] of prior.native) {
        if (before.namespace !== 'gpu' || !before.onScreen || before.sum < .99 || before.distanceM >= 250 || native.has(id)) continue;
        sources ??= new Map(rows.filter(row => row.namespace === 'gpu').map(row => [row.id, row]));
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
  function leaveContact(approachFrom) {
    const start = { ...app.renderState().current.flight };
    const approach = new V(...approachFrom);
    let target = null, frames = 0;
    const selectExit = flight => {
      const desiredYaw = Math.atan2(approach.x - flight.x, approach.z - flight.z) / (Math.PI * 2);
      const headings = Array.from({ length: 24 }, (_, index) => index / 24).sort((a, b) => {
        const distance = yaw => { const error = yaw - desiredYaw; return Math.abs(error - Math.round(error)); };
        return distance(a) - distance(b) || a - b;
      });
      for (const distance of [240, 360, 480]) for (const yaw of headings) {
        const point = new V(flight.x + Math.sin(yaw * Math.PI * 2) * distance, flight.y,
          flight.z + Math.cos(yaw * Math.PI * 2) * distance);
        if (physical.gap(point.x, point.y, point.z) < 120) continue;
        if (physical.sweep(flight.x, flight.y, flight.z, point.x, point.y, point.z, bounds.radius) !== null) continue;
        if (physical.sweep(point.x, point.y, point.z, approach.x, approach.y, approach.z, bounds.radius) !== null) continue;
        return point;
      }
      check(false, 'PILOT_CONTACT_EXIT_TARGET', { flight, approach: approach.toArray() });
    };
    const advance = () => {
      const before = app.renderState().current.flight;
      step(1); frames++;
      const after = app.renderState().current.flight;
      check(physical.sweep(before.x, before.y, before.z, after.x, after.y, after.z, bounds.radius) === null,
        'PILOT_CONTACT_EXIT_SPHERE_CLEAR', { before, after });
    };
    app.session.setBrake(true); app.session.setThrottle(-1); app.session.setSteerAxes(0, 0);
    try {
      for (let tick = 0; app.renderState().current.flight.speed > 15 && tick < 60; tick++) advance();
      check(app.renderState().current.flight.speed <= 15, 'PILOT_CONTACT_EXIT_BRAKE', app.renderState().current.flight);
      target = selectExit(app.renderState().current.flight);
      let aligned = false;
      for (let tick = 0; tick < 140; tick++) {
        const flight = app.renderState().current.flight;
        const direction = target.clone().sub(new V(flight.x, flight.y, flight.z)).normalize();
        if (flightHeading(flight).dot(direction) >= Math.cos(2 * Math.PI / 180)) { aligned = true; break; }
        aim(target, flight); advance();
      }
      check(aligned, 'PILOT_CONTACT_EXIT_ALIGNMENT', { target: target.toArray(), frames });
      app.session.setBrake(false); app.session.setThrottle(0);
      let distanceM = 0, gapM = 0;
      for (let tick = 0; tick < 160; tick++) {
        const flight = app.renderState().current.flight;
        check(physical.sweep(flight.x, flight.y, flight.z, target.x, target.y, target.z, bounds.radius) === null,
          'PILOT_CONTACT_EXIT_CORRIDOR', { flight, target: target.toArray() });
        aim(target, flight); advance();
        const after = app.renderState().current.flight;
        distanceM = Math.hypot(after.x - start.x, after.y - start.y, after.z - start.z);
        gapM = physical.gap(after.x, after.y, after.z);
        if (distanceM >= 180 && gapM >= 90) return { start, target: target.toArray(), approach: approach.toArray(), after: { ...after }, distanceM, gapM, frames };
      }
      check(false, 'PILOT_CONTACT_EXIT_CLEARANCE', { distanceM, gapM, frames });
    } finally {
      app.session.setBrake(false); app.session.setThrottle(0); app.session.setSteerAxes(0, 0);
    }
  }
  function scanFaces(flight) {
    const faces = [];
    for (let quarterDegree = 0; quarterDegree < 1440; quarterDegree++) {
      const yaw = quarterDegree / 1440;
      const direction = new V(Math.sin(yaw * Math.PI * 2), 0, Math.cos(yaw * Math.PI * 2));
      const candidate = flatApproach(flight, direction);
      if (candidate) faces.push({ yaw, ...candidate });
    }
    return faces.sort((a, b) => b.faceEdgeMarginM - a.faceEdgeMarginM || a.componentId - b.componentId || a.yaw - b.yaw);
  }
  function buildingReadiness() {
    const flight = { ...app.renderState().current.flight }, direction = flightHeading(flight);
    const gapM = physical.gap(flight.x, flight.y, flight.z);
    const brakingCorridorClear = gapM >= 120 && physical.sweep(flight.x, flight.y, flight.z,
      flight.x + direction.x * 120, flight.y + direction.y * 120, flight.z + direction.z * 120, 90) === null;
    const status = { tick: app.renderState().current.tick, flight, gapM, brakingCorridorClear, retreat: null };
    if (flight.mode !== 1 || flight.freeWeight !== 1 || flight.speed < 10 || flight.speed > 15 || gapM < 90) return status;
    for (const distance of [100, 140, 180]) for (let heading = 0; heading < 12; heading++) {
      const yaw = heading / 12, direction = new V(Math.sin(yaw * Math.PI * 2), 0, Math.cos(yaw * Math.PI * 2));
      const endpoint = { ...flight, x: flight.x + direction.x * distance, z: flight.z + direction.z * distance };
      if (physical.sweep(flight.x, flight.y, flight.z, endpoint.x, endpoint.y, endpoint.z, 90) !== null) continue;
      const faces = scanFaces(endpoint).filter(face => face.faceEdgeMarginM >= 40);
      if (faces.length) return { ...status, retreat: { distance, yaw, face: faces[0], candidateCount: faces.length } };
    }
    return status;
  }
  function building(controllerDrive = false) {
    const start = trace.length, eventStart = events.length, controlSequence = [];
    const retreatAttempts = [], retreatAudit = [], approachAttempts = [];
    let controllerActive = false, controllerDriveFrames = 0, controllerThrottle = 0;
    const selectPreset = label => {
      const button = document.querySelector('.skyriver-hud__preset[aria-label^="Controls:"]');
      check(button, 'PILOT_CONTACT_PRESET_PRESENT', { label });
      for (let change = 0; change < 3 && button.textContent !== label; change++) button.click();
      check(button.textContent === label, 'PILOT_CONTACT_PRESET_SELECTED', { label, actual: button.textContent });
    };
    const steer = (yaw, pitch) => {
      if (!controllerActive) { app.session.setSteerAxes(yaw, pitch); return; }
      const stick = rate => rate === 0 ? 0 : -Math.sign(rate) * (.08 + .72 * Math.abs(rate));
      window.__pilotControllerBridge.publish({ index: 0, id: 'Pilot RUN controller', connected: true,
        source: 'steam-input', standardMapping: true, sourceTimestamp: performance.now(), deliveredTimestamp: performance.now(),
        axes: { leftX: stick(yaw), leftY: stick(pitch), rightX: 0, rightY: 0 },
        buttons: controllerThrottle > 0 ? { rightTrigger: { pressed: true, value: 1 } } : {} });
    };
    try {
      if (controllerDrive) selectPreset('Mouse flight');
      const prepareStep = phase => {
        const tick = app.renderState().current.tick;
        const before = app.renderState().current.flight;
        step(1);
        const after = app.renderState().current.flight;
        controlSequence.push({ phase, source: controllerActive ? 'platform-controller' : 'session', tick, input: { ...app.session.peekInput() } });
        check(physical.sweep(before.x, before.y, before.z, after.x, after.y, after.z, bounds.radius) === null,
          'PILOT_CONTACT_PREPARATION_SPHERE_CLEAR', { phase, before, after });
        check(!events.slice(eventStart).some(event => event.kind === 'shield'), 'PILOT_CONTACT_PREPARATION_CLEAR', { phase, tick: trace.at(-1).tick });
      };
      app.session.setBrake(true); app.session.setThrottle(-1); steer(0, 0);
      let brakeTicks = 0;
      while (app.renderState().current.flight.speed > 15 && brakeTicks < 60) { prepareStep('brake'); brakeTicks++; }
      const prepared = app.renderState().current.flight;
      check(prepared.speed >= 10 && prepared.speed <= 15, 'PILOT_CONTACT_ALIGNMENT_SPEED_REGIME', { prepared, brakeTicks });
      let retreat = null;
      let alignmentTicks = 0, retreatTicks = 0, retreatBrakeTicks = 0, retreatDistanceM = 0;
      const turnTo = (yaw, phase) => {
        // The 60 m clearance contains the low-speed turn and the contact sphere.
        const flight = app.renderState().current.flight;
        check(physical.gap(flight.x, flight.y, flight.z) >= 60,
          'PILOT_CONTACT_TURN_CORRIDOR', { phase, flight, gap: physical.gap(flight.x, flight.y, flight.z) });
        for (let turn = 0; turn < 140; turn++) {
          const current = app.renderState().current.flight;
          let error = yaw - current.yaw; error -= Math.round(error);
          if (Math.abs(error) <= .000021 && Math.abs(current.pitch) <= .000011) return;
          steer(Math.max(-1, Math.min(1, error / .004)),
            Math.max(-1, Math.min(1, -current.pitch / .002)));
          prepareStep(phase); alignmentTicks++;
        }
        check(false, 'PILOT_CONTACT_ALIGNMENT_LIMIT', { phase, alignmentTicks });
      };
      const checkedRetreat = () => {
        check(retreatAttempts.length < 3, 'PILOT_CONTACT_RETREAT_LIMIT', { retreatAttempts });
        const actualStart = { ...app.renderState().current.flight };
        check(actualStart.speed >= 10 && actualStart.speed <= 15,
          'PILOT_CONTACT_ALIGNMENT_SPEED_REGIME', { actualStart });
        const audit = { number: retreatAttempts.length + 1, actualStart, choices: [] };
        retreatAttempts.push(audit);
        const headings = Array.from({ length: 12 }, (_, i) => i / 12).sort((a, b) => {
          const turn = yaw => { const delta = yaw - actualStart.yaw; return Math.abs(delta - Math.round(delta)); };
          return turn(a) - turn(b) || a - b;
        });
        retreat = null;
        for (const distance of [100, 140, 180]) {
          for (const yaw of headings) {
            const direction = new V(Math.sin(yaw * Math.PI * 2), 0, Math.cos(yaw * Math.PI * 2));
            const endpoint = { ...actualStart, x: actualStart.x + direction.x * distance, z: actualStart.z + direction.z * distance };
            const clear = physical.sweep(actualStart.x, actualStart.y, actualStart.z, endpoint.x, endpoint.y, endpoint.z, 60) === null;
            const faces = clear ? scanFaces(endpoint).filter(face => face.faceEdgeMarginM >= 40) : [];
            const choice = { attempt: audit.number, distance, yaw, clear, faces: faces.length };
            audit.choices.push(choice); retreatAudit.push(choice);
            if (faces.length) { retreat = { distance, yaw, endpoint, face: faces[0] }; break; }
          }
          if (retreat) break;
        }
        check(retreat, 'PILOT_BUILDING_TARGET_FLOOR', { actualStart, retreatAudit });
        audit.selection = retreat;
        // Select the final face only after the checked movement and braking.
        turnTo(retreat.yaw, 'retreat-align');
        steer(0, 0);
        const retreatStart = { ...app.renderState().current.flight }, retreatDirection = flightHeading(retreatStart);
        audit.retreatStart = retreatStart;
        check(physical.sweep(retreatStart.x, retreatStart.y, retreatStart.z,
          retreatStart.x + retreatDirection.x * (retreat.distance + 60), retreatStart.y,
          retreatStart.z + retreatDirection.z * (retreat.distance + 60), bounds.radius) === null,
          'PILOT_CONTACT_RETREAT_CORRIDOR', { retreatStart, direction: retreatDirection.toArray() });
        app.session.setBrake(false); app.session.setThrottle(-1);
        retreatDistanceM = 0;
        let ticks = 0;
        while (retreatDistanceM < retreat.distance && ticks < 200) {
          prepareStep('retreat-minimum-throttle'); ticks++; retreatTicks++;
          const current = app.renderState().current.flight;
          retreatDistanceM = Math.hypot(current.x - retreatStart.x, current.y - retreatStart.y, current.z - retreatStart.z);
        }
        audit.retreatTicks = ticks; audit.retreatDistanceM = retreatDistanceM;
        check(retreatDistanceM >= retreat.distance, 'PILOT_CONTACT_RETREAT_DISTANCE', { retreatDistanceM, retreatTicks: ticks, retreat });
        app.session.setBrake(true);
        let brakeTicks = 0;
        while (app.renderState().current.flight.speed > 15 && brakeTicks < 60) {
          prepareStep('retreat-brake'); brakeTicks++; retreatBrakeTicks++;
        }
        audit.retreatBrakeTicks = brakeTicks;
        const finalFlight = { ...app.renderState().current.flight };
        audit.finalFlight = finalFlight;
        audit.nominalDrift = { x: finalFlight.x - retreat.endpoint.x, y: finalFlight.y - retreat.endpoint.y,
          z: finalFlight.z - retreat.endpoint.z };
        audit.nominalDriftM = Math.hypot(audit.nominalDrift.x, audit.nominalDrift.y, audit.nominalDrift.z);
        check(finalFlight.speed >= 10 && finalFlight.speed <= 15, 'PILOT_CONTACT_ALIGNMENT_SPEED_REGIME',
          { flight: finalFlight, retreatBrakeTicks: brakeTicks });
      };
      checkedRetreat();
      let plan = null, specimen = null, candidates = [];
      for (let attempt = 0; attempt < 3; attempt++) {
        candidates = scanFaces(app.renderState().current.flight);
        while (candidates.length === 0 && retreatAttempts.length < 3) {
          checkedRetreat();
          candidates = scanFaces(app.renderState().current.flight);
          retreatAttempts.at(-1).actualCandidateCount = candidates.length;
        }
        check(candidates.length, 'PILOT_BUILDING_TARGET_FLOOR', { retreat, retreatAudit, attempt });
        specimen = candidates[0];
        const alignment = { attempt, actualStart: { ...app.renderState().current.flight }, candidateCount: candidates.length, specimen };
        approachAttempts.push(alignment);
        turnTo(specimen.yaw, 'approach-align');
        const aligned = app.renderState().current.flight;
        plan = flatApproach(aligned, flightHeading(aligned));
        alignment.aligned = { ...aligned }; alignment.plan = plan;
        if (plan && plan.componentId === specimen.componentId) break;
        if (attempt < 2 && retreatAttempts.length < 3) checkedRetreat();
      }
      if (controllerDrive) {
        selectPreset('Controller flight');
        controllerActive = true;
        steer(0, 0);
        prepareStep('controller-neutral-handoff');
        const input = app.session.peekInput();
        check(input.yawRate === 0 && input.pitchRate === 0 && input.throttle === 0 && !input.brake && !input.boost,
          'PILOT_CONTACT_CONTROLLER_NEUTRAL_HANDOFF', input);
        controllerDriveFrames++;
        const current = app.renderState().current.flight;
        plan = flatApproach(current, flightHeading(current));
      }
      check(plan && plan.componentId === specimen.componentId && plan.distance >= 220 && plan.faceEdgeMarginM >= 20 && plan.prefixClear,
        'PILOT_DECLARED_FLAT_FACE_APPROACH_FLOOR', { specimen, plan, candidates: candidates.length, alignmentTicks, retreatTicks, retreatAudit });
      const target = { x: plan.contactCentre[0], y: plan.contactCentre[1], z: plan.contactCentre[2] };
      if (controllerActive) {
        controllerThrottle = 1;
        steer(0, 0);
      } else {
        steer(0, 0); app.session.setBrake(false); app.session.setThrottle(1);
      }
      let contact = null;
      for (let i = 0; i < 600; i++) {
        if (i === 10) {
          if (controllerActive) controllerThrottle = 0;
          else app.session.setThrottle(0);
        }
        const before = app.renderState().current.flight;
        const heading = flightHeading(before);
        const imminent = physical.sweep(before.x, before.y, before.z,
          before.x + heading.x * 64, before.y + heading.y * 64, before.z + heading.z * 64, bounds.radius);
        const neutralApproach = imminent !== null;
        const contactBox = neutralApproach ? drawnComponent(imminent.componentId) : null;
        const beforeGap = contactBox ? nearestDrawnPoint(contactBox, new V(before.x, before.y, before.z)).gap : null;
        if (neutralApproach) check(imminent.componentId === plan.componentId, 'PILOT_DECLARED_FIRST_COMPONENT', { plan, imminent });
        steer(0, 0);
        const tick = app.renderState().current.tick;
        step(1);
        const input = { ...app.session.peekInput() };
        if (controllerActive) {
          check(input.yawRate === 0 && input.pitchRate === 0 && input.throttle === (i < 10 ? 1 : 0) && !input.brake && !input.boost,
            'PILOT_CONTACT_CONTROLLER_DEMAND', { tick, input });
          controllerDriveFrames++;
        }
        controlSequence.push({ phase: i < 10 ? 'throttle-pulse' : 'neutral-approach', source: controllerActive ? 'platform-controller' : 'session', tick, input });
        const shield = events.slice(eventStart).find(event => event.kind === 'shield');
        if (shield) {
          const after = app.renderState().current.flight;
          check(neutralApproach, 'PILOT_NEUTRAL_CONTACT_INPUT', app.session.peekInput());
          const nearest = nearestDrawnPoint(contactBox, new V(after.x, after.y, after.z));
          const afterGap = nearest.gap;
          check(beforeGap <= bounds.radius + 32 && afterGap <= bounds.radius + 32,
            'PILOT_SHIELD_AT_DRAWN_MASS', { beforeGap, afterGap, slot: contactBox.slot, componentId: contactBox.id, kind: contactBox.kind, shield });
          check(afterGap >= bounds.radius - .1, 'PILOT_NO_DRAWN_PENETRATION', { afterGap });
          check(Math.abs(after.yaw - before.yaw) + Math.abs(after.pitch - before.pitch) > .001,
            'PILOT_DEFLECTION_FLOOR', { before, after });
          check(trace.at(-1).pulse, 'PILOT_VISIBLE_SHIELD_PULSE', { shield, tick: trace.at(-1).tick });
          const pulsePixels = distancePixels('skyriver.shieldPulse', false);
          check(pulsePixels >= 1, 'PILOT_VISIBLE_SHIELD_PULSE', { shield, pulsePixels });
          const centre = new V(after.x, after.y, after.z);
          const normal = centre.clone().sub(nearest.point).normalize();
          const forward = new V(Math.sin(after.yaw * Math.PI * 2) * Math.cos(after.pitch * Math.PI * 2),
            Math.sin(after.pitch * Math.PI * 2), Math.cos(after.yaw * Math.PI * 2) * Math.cos(after.pitch * Math.PI * 2));
          const headingErrorDegrees = Math.asin(Math.min(1, Math.abs(forward.dot(normal)))) * 180 / Math.PI;
          check(before.speed >= 100, 'PILOT_IMPACT_SPEED_FLOOR', { before });
          check(after.speed <= before.speed * .8, 'PILOT_CONTACT_SPEED_DROP', { before, after });
          check(before.speed >= 149.9 && before.speed <= 150.1 && after.speed >= 38 && after.speed <= 40,
            'PILOT_REFERENCE_SLIDE_SPEED', { before: before.speed, after: after.speed, plan });
          check(headingErrorDegrees <= 2, 'PILOT_SURFACE_TANGENT_HEADING', { normal: normal.toArray(), forward: forward.toArray(), headingErrorDegrees });
          check(Math.abs(after.pitch) <= .04, 'PILOT_LEVEL_CONTACT_SLIDE', { after });
          contact = { controllerDriveFrames, pulsePixels, speedBefore: before.speed, speedAfter: after.speed, headingErrorDegrees,
            normal: normal.toArray(), forward: forward.toArray(), slot: contactBox.slot, matrix: contactBox.matrix.toArray(),
            componentId: contactBox.id, componentKind: contactBox.kind, physicalComponents: physical.componentCount,
            approach: 'Brake, turn, and retreat through flight input. Use a ten-tick throttle pulse. Coast with neutral input into a declared flat face. The full city sweep must reach that component first.',
            contactInputSource: controllerActive ? 'Platform SDK controller. RT for ten ticks. Neutral sticks and buttons at contact.' : 'Session flight input.',
            plan, preparation: { inputSource: 'Session flight input under the mouse preset.', brakeTicks, alignmentTicks, retreatTicks, retreatBrakeTicks, retreatDistanceM, candidateCount: candidates.length, specimen, retreat, retreatAudit, retreatAttempts, approachAttempts }, controlSequence, firstContact: shield,
            beforeGap, afterGap, shield, before, after };
          break;
        }
      }
      check(contact !== null, 'PILOT_CONTACT_EVENT_FLOOR', { target, frames: trace.length - start });
      if (controllerActive) controllerThrottle = 0;
      else app.session.setThrottle(0);
      steer(0, 0);
      return contact;
    } catch (error) {
      const failureFlight = { ...app.renderState().current.flight };
      const lastRetreat = retreatAttempts.at(-1);
      if (lastRetreat && !lastRetreat.finalFlight) {
        lastRetreat.finalFlight = failureFlight;
        if (lastRetreat.selection) {
          const endpoint = lastRetreat.selection.endpoint;
          lastRetreat.nominalDrift = { x: failureFlight.x - endpoint.x, y: failureFlight.y - endpoint.y,
            z: failureFlight.z - endpoint.z };
          lastRetreat.nominalDriftM = Math.hypot(lastRetreat.nominalDrift.x, lastRetreat.nominalDrift.y, lastRetreat.nominalDrift.z);
        }
      }
      throw Error(`${error.message}; PILOT_CONTACT_PREPARATION_AUDIT: ${JSON.stringify({ failureFlight, retreatAttempts, retreatAudit, approachAttempts, controlSequence })}`);
    }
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
  window.__pilot = { step, observe, building, buildingReadiness, leaveContact, hullPixels, pixels, distancePixels, aim, bounds, trace, events, check,
    summary: () => ({ frames, near250: near250.size, near50: near50.size,
      cpuNear250: cpuNear250.size, gpuNear250: gpuNear250.size,
      cpuNear50: cpuNear50.size, gpuNear50: gpuNear50.size, events, bounds }),
    close() { app.suspend(); unsubscribe(); window.requestAnimationFrame = nativeRaf; window.cancelAnimationFrame = nativeCancel; },
  };
}
module.exports = { installPilot };
