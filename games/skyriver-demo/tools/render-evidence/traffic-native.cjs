'use strict';

// Read the live mixed field. Do not derive a second car population.
(() => {
  const mirrors = new WeakMap();
  const lampRadii = new WeakMap();
  function lampView(camera) {
    const e = camera.projectionMatrix.elements;
    const row3 = [e[3], e[7], e[11], e[15]];
    const planes = [];
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const plane = row3.map((value, column) => value + sign * e[column * 4 + axis]);
      planes.push({ plane, normalLength: Math.hypot(...plane.slice(0, 3)) });
    }
    return { planes, point: camera.position.clone(), matrixWorldInverse: camera.matrixWorldInverse };
  }
  function lampInView(mesh, view, position, appearance, cssPixelScale) {
    let radii = lampRadii.get(mesh);
    if (!radii) {
      radii = [...mesh.material.vertexShader.matchAll(/if \(type < ([0-9.]+)\) return ([0-9.]+) \* scale;/g)].map(match => [Number(match[1]), Number(match[2])]);
      if (!radii.length) throw Error('Native lamp radius clauses are absent.');
      lampRadii.set(mesh, radii);
    }
    const profile = Math.floor(appearance), scale = (appearance - profile) * 8;
    const clause = radii.find(([threshold]) => profile < threshold);
    if (!clause) throw Error('Native lamp radius profile is absent.');
    const physicalRadius = clause[1] * scale;
    const point = view.point.fromArray(position).applyMatrix4(view.matrixWorldInverse);
    const radius = physicalRadius + 6 * cssPixelScale * Math.max(-point.z + physicalRadius, 1);
    for (const { plane, normalLength } of view.planes) {
      if (plane[0] * point.x + plane[1] * point.y + plane[2] * point.z + plane[3] < -radius * normalLength) {
        return { onScreen: false, physicalRadius, supportRadius: radius, profile, scale };
      }
    }
    return { onScreen: true, physicalRadius, supportRadius: radius, profile, scale };
  }
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function field() {
    const app = window.__skyriver;
    const mesh = app.scene.scene.getObjectByName('skyriver.traffic.impostors');
    if (!mesh) throw Error('Native impostor field is absent.');
    const geometry = mesh.geometry;
    const prefix = mesh.material.uniforms.uCpuTwinCount?.value ?? geometry.userData.cpuTwinCount;
    if (!Number.isInteger(prefix) || prefix <= 0) throw Error('Native CPU twin prefix is absent.');
    return { app, mesh, geometry, prefix };
  }
  function attributes(geometry, seed) {
    const cached = mirrors.get(geometry);
    if (cached?.seed === seed) return cached;
    const imp = geometry.getAttribute('aImp').array;
    const flow = geometry.getAttribute('aFlow').array;
    const result = { seed, placement: 'city', count: imp.length / 4, streamArcPhaseSeed: imp, row: Float32Array.from({ length: imp.length / 4 }, (_, i) => flow[i * 4]), flow,
      route: geometry.getAttribute('aRoute').array, appearance: geometry.getAttribute('aAppearance').array };
    mirrors.set(geometry, result); return result;
  }
  function webMetadata(mesh) {
    const defines = mesh.material.defines;
    const image = mesh.material.uniforms.uWebs?.value?.image;
    const path = Number(defines?.NSTREAMS) + Number(defines?.NRINGS);
    const texels = Number(defines?.WEB_TEXELS_PER_CURVE);
    const width = image?.width;
    const height = image?.height;
    const data = image?.data;
    // Unknown texture layouts use the full reader.
    if (!Number.isInteger(path) || path < 0 || texels !== 5
      || !Number.isInteger(width) || width < 5 || width % 5 !== 0
      || !Number.isInteger(height) || height < 1
      || !(data instanceof Float32Array) || data.length !== width * height * 4
      || Number(defines?.WEB_CURVES_PER_ROW) !== width / 5) return null;
    return { path, width, height, data, perRow: width / 5 };
  }
  function webBase(web, attrs, slot) {
    if (!web || attrs.streamArcPhaseSeed[slot * 4] !== web.path) return -1;
    const raw = attrs.route[slot * 4];
    const curve = Math.round(raw);
    if (!Number.isFinite(raw) || curve < 0 || curve >= web.perRow * web.height) return -1;
    const row = Math.floor(curve / web.perRow);
    const column = (curve - row * web.perRow) * 5;
    const base = (row * web.width + column) * 4;
    for (let index = 0; index < 17; index++) {
      if (!Number.isFinite(web.data[base + index])) return -1;
    }
    if (!(web.data[base + 3] > 0) || web.data[base + 15] < 0) return -1;
    const offset = slot * 4;
    if (!Number.isFinite(attrs.streamArcPhaseSeed[offset + 1])
      || !Number.isFinite(attrs.streamArcPhaseSeed[offset + 2])
      || !Number.isFinite(attrs.streamArcPhaseSeed[offset + 3])
      || !Number.isFinite(attrs.flow[offset]) || !Number.isFinite(attrs.flow[offset + 1])
      || !Number.isFinite(attrs.route[offset + 1]) || !Number.isFinite(attrs.route[offset + 2])) return -1;
    return base;
  }
  function rejectWeb(mesh, view, web, attrs, slot, farLimit, cssPixelScale, camera) {
    const base = webBase(web, attrs, slot);
    if (base < 0 || !Number.isFinite(farLimit) || farLimit < 0
      || !Number.isFinite(cssPixelScale) || cssPixelScale < 0) return null;
    const offset = slot * 4;
    if (attrs.streamArcPhaseSeed[offset + 2] < 0 || attrs.streamArcPhaseSeed[offset + 2] > 1
      || attrs.streamArcPhaseSeed[offset + 3] < 0 || attrs.streamArcPhaseSeed[offset + 3] > 1
      || attrs.flow[offset] < 0 || attrs.flow[offset] > 1) return null;
    const data = web.data;
    // This box contains the full curve, fork interval and spread. Add a 1m numeric margin.
    const spread = Math.abs(data[base + 16]) + 1;
    const halfX = Math.abs(data[base + 4]) + Math.abs(data[base + 8])
      + spread + Math.abs(data[base + 12]) * 0.5;
    const halfY = Math.abs(data[base + 5]) + Math.abs(data[base + 9])
      + spread + Math.abs(data[base + 13]) * 0.5;
    const halfZ = Math.abs(data[base + 6]) + Math.abs(data[base + 10])
      + spread + Math.abs(data[base + 14]) * 0.5;
    const cx = data[base] + data[base + 12] * 0.5;
    const cy = data[base + 1] + data[base + 13] * 0.5;
    const cz = data[base + 2] + data[base + 14] * 0.5;
    if (!Number.isFinite(cx + cy + cz + halfX + halfY + halfZ)) return null;
    const dx = Math.max(0, Math.abs(cx - camera.x) - halfX);
    const dy = Math.max(0, Math.abs(cy - camera.y) - halfY);
    const dz = Math.max(0, Math.abs(cz - camera.z) - halfZ);
    if (dx * dx + dy * dy + dz * dz > farLimit * farLimit) return 'zero-far';

    let radii = lampRadii.get(mesh);
    if (!radii) {
      radii = [...mesh.material.vertexShader.matchAll(/if \(type < ([0-9.]+)\) return ([0-9.]+) \* scale;/g)]
        .map(match => [Number(match[1]), Number(match[2])]);
      if (!radii.length) return null;
      lampRadii.set(mesh, radii);
    }
    const appearance = attrs.appearance[slot];
    const profile = Math.floor(appearance);
    const scale = (appearance - profile) * 8;
    if (!Number.isFinite(appearance) || profile < 0 || !Number.isFinite(scale) || scale <= 0) return null;
    const clause = radii.find(([threshold]) => profile < threshold);
    if (!clause || !Number.isFinite(clause[1]) || clause[1] < 0) return null;
    const radius = clause[1] * scale;
    const elements = view.matrixWorldInverse.elements;
    for (let index = 0; index < 16; index++) {
      if (!Number.isFinite(elements[index])) return null;
    }
    if (elements[3] !== 0 || elements[7] !== 0 || elements[11] !== 0 || elements[15] !== 1) return null;
    const x = elements[0] * cx + elements[4] * cy + elements[8] * cz + elements[12];
    const y = elements[1] * cx + elements[5] * cy + elements[9] * cz + elements[13];
    const z = elements[2] * cx + elements[6] * cy + elements[10] * cz + elements[14];
    const ex = Math.abs(elements[0]) * halfX + Math.abs(elements[4]) * halfY + Math.abs(elements[8]) * halfZ;
    const ey = Math.abs(elements[1]) * halfX + Math.abs(elements[5]) * halfY + Math.abs(elements[9]) * halfZ;
    const ez = Math.abs(elements[2]) * halfX + Math.abs(elements[6]) * halfY + Math.abs(elements[10]) * halfZ;
    // Use the minimum view-space Z to bound the largest lamp support radius in the box.
    const support = radius + 6 * cssPixelScale * Math.max(-(z - ez) + radius, 1);
    if (!Number.isFinite(x + y + z + ex + ey + ez + support) || support < 0) return null;
    for (const { plane, normalLength } of view.planes) {
      if (!plane.every(Number.isFinite) || !Number.isFinite(normalLength) || normalLength <= 0) return null;
    }
    for (const { plane, normalLength } of view.planes) {
      const maximumDot = plane[0] * x + plane[1] * y + plane[2] * z + plane[3]
        + Math.abs(plane[0]) * ex + Math.abs(plane[1]) * ey + Math.abs(plane[2]) * ez;
      if (maximumDot < -support * normalLength) return 'clip';
    }
    return null;
  }

  function readPhysicalHull(app, geometry, slot, observer, id) {
    const evidence = app.traffic.carEvidence(slot);
    if (!evidence) return null;
    if (evidence.carId !== slot || evidence.cpu?.twinSlot !== slot) throw Error('Independent hull evidence does not match its native slot.');
    const pose = geometry.getAttribute('aTwinPose');
    const state = geometry.getAttribute('aTwinState');
    const hullShare = state.getX(slot), twinShare = state.getY(slot), fadeShare = state.getZ(slot);
    if (![hullShare, twinShare, fadeShare].every(Number.isFinite)) throw Error('Independent hull shares are absent.');
    if (![hullShare, twinShare, fadeShare].every(value => value >= 0 && value <= 1)
      || Math.abs(hullShare + twinShare - fadeShare) > 1e-5) throw Error('Independent hull shares are invalid.');
    if (state.getW(slot) !== slot) throw Error('Independent hull ID does not match its native slot.');
    const matrix = Array.from(pose.array.slice(slot * 16, slot * 16 + 16));
    if (!matrix.every(Number.isFinite) || matrix[3] !== 0 || matrix[7] !== 0 || matrix[11] !== 0 || matrix[15] !== 1
      || ![0, 4, 8].every(offset => Math.hypot(...matrix.slice(offset, offset + 3)) > .1)) throw Error('Independent hull pose is invalid.');
    const position = matrix.slice(12, 15);
    const hull = evidence.hullMeshName ? app.scene.scene.getObjectByName(evidence.hullMeshName) : null;
    if (hullShare > 0) {
      if (!hull || evidence.hullSlot < 0 || evidence.hullSlot >= hull.count) throw Error('Independent hull body is absent.');
      const bodyOffset = evidence.hullSlot * 16;
      if (!matrix.every((value, axis) => Object.is(value, hull.instanceMatrix.array[bodyOffset + axis]))) throw Error('Independent hull body does not match its native pose.');
    }
    return { id, namespace: 'gpu', slot, carId: evidence.carId, position,
      hullShare, twinShare, fadeShare, sum: hullShare + twinShare,
      hullCoverage: hull && evidence.hullSlot >= 0 ? hull.geometry.getAttribute('aFade').getX(evidence.hullSlot) : 0,
      hullSlot: evidence.hullSlot, hullMeshName: evidence.hullMeshName,
      admissionPhase: evidence.admissionPhase, generation: evidence.cpu.uploadGeneration,
      onScreen: !evidence.envelopeOutside && !evidence.allBehindNear,
      distanceM: Math.hypot(...position.map((value, axis) => value - observer[axis])) };
  }

  function readSourceRows(pruneWeb = false, trackedGpuIds = null) {
    const { app, mesh, geometry, prefix } = field();
    const camera = app.scene.camera;
    const view = lampView(camera);
    const observer = camera.position.toArray();
    const vector = camera.position.clone();
    const uniforms = mesh.material.uniforms;
    const attrs = attributes(geometry, app.session.seed);
    const time = uniforms.uTime.value;
    const rows = [];
    const farFalloff = uniforms.uFarFalloff.value;
    // A malformed falloff cannot prove zero contribution. Use the full reader.
    const web = pruneWeb && Number.isFinite(farFalloff.x) && Number.isFinite(farFalloff.y)
      && farFalloff.x < farFalloff.y ? webMetadata(mesh) : null;
    let visitedGpuRows = 0;
    let rejectedGpuRows = 0;
    const rejectedReasons = { 'zero-far': 0, clip: 0 };
    for (let slot = 0; slot < geometry.instanceCount; slot++) {
      let row, gpuDistance;
      if (slot < prefix) {
        const evidence = app.traffic.carEvidence(slot);
        if (!evidence || evidence.cpu?.twinSlot !== slot) throw Error('CPU twin evidence does not match its native slot.');
        const nativePose = geometry.getAttribute('aTwinPose');
        const nativeState = geometry.getAttribute('aTwinState');
        const hullShare = nativeState.getX(slot), twinShare = nativeState.getY(slot), fadeShare = nativeState.getZ(slot);
        if (![hullShare, twinShare, fadeShare].every(Number.isFinite)) throw Error('CPU twin shares are absent.');
        if (nativeState.getW(slot) !== evidence.carId) throw Error('Native twin ID does not match the CPU car.');
        const position = Array.from(nativePose.array.slice(slot * 16 + 12, slot * 16 + 15));
        const hull = evidence.hullMeshName ? app.scene.scene.getObjectByName(evidence.hullMeshName) : null;
        const hullCoverage = hull && evidence.hullSlot >= 0 ? hull.geometry.getAttribute('aFade').getX(evidence.hullSlot) : 0;
        row = { id: `cpu:${evidence.carId}`, namespace: 'cpu', slot, carId: evidence.carId, position,
          hullShare, hullCoverage, twinShare, fadeShare, sum: hullShare + twinShare, generation: evidence.cpu.uploadGeneration,
          hullSlot: evidence.hullSlot, hullMeshName: evidence.hullMeshName, profile: evidence.profileIndex, scale: evidence.physicalScale,
          admissionPhase: evidence.admissionPhase, projectedExtentCssPx: evidence.projectedExtentCssPx,
          screenEnvelopeOutside: evidence.envelopeOutside, allBehindNear: evidence.allBehindNear };
      } else {
        visitedGpuRows++;
        if (pruneWeb && !trackedGpuIds?.has(slot - prefix)) {
          const rejection = rejectWeb(mesh, view, web, attrs, slot, farFalloff.y,
            uniforms.uCssPixelAngle.value, camera.position);
          if (rejection) {
            rejectedGpuRows++;
            rejectedReasons[rejection]++;
            continue;
          }
        }
        const pose = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
        window.__skyriverDiag.impostorPosition(attrs, slot, time, pose);
        const distance = Math.hypot(pose.x - camera.position.x, pose.y - camera.position.y, pose.z - camera.position.z);
        gpuDistance = distance;
        const localId = slot - prefix;
        const from = geometry.getAttribute('aFromAlpha').getX(slot);
        const target = localId < uniforms.uTargetCount.value ? 1 : 0;
        const presence = from + (target - from) * uniforms.uFadeK.value;
        const band = uniforms.uBand.value, far = uniforms.uFarFalloff.value;
        const share = smooth(band.x, band.y, distance) * (1 - smooth(far.x, far.y, distance)) * presence;
        const bounds = lampInView(mesh, view, [pose.x, pose.y, pose.z], attrs.appearance[slot], uniforms.uCssPixelAngle.value);
        row = { id: `gpu:${localId}`, namespace: 'gpu', slot, carId: localId, position: [pose.x, pose.y, pose.z],
          hullShare: 0, twinShare: share, fadeShare: share, sum: share, generation: geometry.getAttribute('aImp').version,
          lampEnvelopeOnScreen: bounds.onScreen, physicalLampRadiusM: bounds.physicalRadius, screenSupportRadiusM: bounds.supportRadius,
          profile: bounds.profile, scale: bounds.scale };
        // Keep lamp fields unchanged. Read close hulls from their submitted buffers.
        if (pruneWeb) {
          row.sourcePresence = presence;
          if (distance < 300) row.physicalHull = readPhysicalHull(app, geometry, slot, observer, row.id);
        }
      }
      vector.fromArray(row.position).project(camera);
      row.ndc = vector.toArray();
      row.onScreen = vector.z >= -1 && vector.z <= 1 && Math.abs(vector.x) <= 1 && Math.abs(vector.y) <= 1;
      if (row.namespace === 'cpu' && typeof row.screenEnvelopeOutside === 'boolean') row.onScreen = !row.screenEnvelopeOutside && !row.allBehindNear;
      if (row.namespace === 'gpu') row.onScreen = row.lampEnvelopeOnScreen;
      row.distanceM = gpuDistance ?? Math.hypot(...row.position.map((x, i) => x - observer[i]));
      rows.push(row);
    }
    return { rows, visitedGpuRows, rejectedGpuRows, rejectedReasons };
  }
  function readSources() {
    return readSourceRows().rows;
  }
  function readFlightSources(trackedGpuIds = []) {
    return readSourceRows(true, new Set(trackedGpuIds));
  }
  function image() {
    const renderer = window.__skyriver.scene.renderer;
    const gl = renderer.getContext();
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    const bytes = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
    const context = canvas.getContext('2d'); const pixels = context.createImageData(width, height);
    for (let y = 0; y < height; y++) pixels.data.set(bytes.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4);
    context.putImageData(pixels, 0, 0);
    return { canvas, width, height, bytes };
  }
  function submittedAttribute(gl, program, name, count, itemSize) {
    const location = gl.getAttribLocation(program, name);
    if (location < 0) return null;
    const buffer = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING);
    if (!buffer) throw Error(`Native buffer is absent: ${name}`);
    const previous = gl.getParameter(gl.COPY_READ_BUFFER_BINDING);
    try {
      gl.bindBuffer(gl.COPY_READ_BUFFER, buffer);
      const byteOffset = gl.getVertexAttribOffset(location, gl.VERTEX_ATTRIB_ARRAY_POINTER);
      const stride = gl.getVertexAttrib(location, gl.VERTEX_ATTRIB_ARRAY_STRIDE) || itemSize * 4;
      const data = new Float32Array((count - 1) * stride / 4 + itemSize);
      gl.getBufferSubData(gl.COPY_READ_BUFFER, byteOffset, data);
      return { location, byteOffset, stride, itemSize, data: Array.from(data) };
    } finally { gl.bindBuffer(gl.COPY_READ_BUFFER, previous); }
  }
  window.__skyriverNativeProof = { field, readSources, readFlightSources, image, submittedAttribute };
})();
