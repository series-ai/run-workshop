'use strict';

// Read the live mixed field. Do not derive a second car population.
(() => {
  const mirrors = new WeakMap();
  const lampRadii = new WeakMap();
  function lampInView(mesh, camera, position, appearance, cssPixelScale) {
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
    const point = camera.position.clone().fromArray(position).applyMatrix4(camera.matrixWorldInverse);
    const radius = physicalRadius + 6 * cssPixelScale * Math.max(-point.z + physicalRadius, 1);
    const e = camera.projectionMatrix.elements;
    const row3 = [e[3], e[7], e[11], e[15]];
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const plane = row3.map((value, column) => value + sign * e[column * 4 + axis]);
      if (plane[0] * point.x + plane[1] * point.y + plane[2] * point.z + plane[3] < -radius * Math.hypot(...plane.slice(0, 3))) {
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
  function readSources() {
    const { app, mesh, geometry, prefix } = field();
    const camera = app.scene.camera;
    const observer = camera.position.toArray();
    const vector = camera.position.clone();
    const uniforms = mesh.material.uniforms;
    const attrs = attributes(geometry, app.session.seed);
    const time = uniforms.uTime.value;
    const rows = [];
    for (let slot = 0; slot < geometry.instanceCount; slot++) {
      let row;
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
        const pose = { x: 0, y: 0, z: 0, dx: 0, dz: 0 };
        window.__skyriverDiag.impostorPosition(attrs, slot, time, pose);
        const distance = Math.hypot(pose.x - camera.position.x, pose.y - camera.position.y, pose.z - camera.position.z);
        const localId = slot - prefix;
        const from = geometry.getAttribute('aFromAlpha').getX(slot);
        const target = localId < uniforms.uTargetCount.value ? 1 : 0;
        const presence = from + (target - from) * uniforms.uFadeK.value;
        const band = uniforms.uBand.value, far = uniforms.uFarFalloff.value;
        const share = smooth(band.x, band.y, distance) * (1 - smooth(far.x, far.y, distance)) * presence;
        const bounds = lampInView(mesh, camera, [pose.x, pose.y, pose.z], attrs.appearance[slot], uniforms.uCssPixelAngle.value);
        row = { id: `gpu:${localId}`, namespace: 'gpu', slot, carId: localId, position: [pose.x, pose.y, pose.z],
          hullShare: 0, twinShare: share, fadeShare: share, sum: share, generation: geometry.getAttribute('aImp').version,
          lampEnvelopeOnScreen: bounds.onScreen, physicalLampRadiusM: bounds.physicalRadius, screenSupportRadiusM: bounds.supportRadius,
          profile: bounds.profile, scale: bounds.scale };
      }
      vector.fromArray(row.position).project(camera);
      row.ndc = vector.toArray();
      row.onScreen = vector.z >= -1 && vector.z <= 1 && Math.abs(vector.x) <= 1 && Math.abs(vector.y) <= 1;
      if (row.namespace === 'cpu' && typeof row.screenEnvelopeOutside === 'boolean') row.onScreen = !row.screenEnvelopeOutside && !row.allBehindNear;
      if (row.namespace === 'gpu') row.onScreen = row.lampEnvelopeOnScreen;
      row.distanceM = Math.hypot(...row.position.map((x, i) => x - observer[i]));
      rows.push(row);
    }
    return rows;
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
  window.__skyriverNativeProof = { field, readSources, image, submittedAttribute };
})();
