'use strict';

// This function runs in the real page. It reads uploaded geometry and the rendered buffer.
// Use a fixed overview camera. The returned counts are projected geometry, not pane capacity.
function observeStructure(scene, camera) {
  const V = camera.position.constructor, M = camera.matrixWorld.constructor;
  const population = { facades: 0, landmarks: 0, bridges: 0, signs: 0, worldSpanM: 0 };
  const attached = object => { let node = object; while (node && node !== scene) { if (!node.visible) return false; node = node.parent; } return node === scene; };
  const inView = point => { const p = point.clone().project(camera); return p.z >= -1 && p.z <= 1 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1; };
  const box = matrix => {
    if (inView(new V().applyMatrix4(matrix))) return true;
    for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) if (inView(new V(x, y, z).applyMatrix4(matrix))) return true;
    return false;
  };
  const position = camera.position.clone(), quaternion = camera.quaternion.clone(), up = camera.up.clone(), far = camera.far, fov = camera.fov;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  try {
    camera.position.set(400, 30000, -700); camera.up.set(0, 0, 1); camera.far = 60000; camera.fov = 70;
    camera.lookAt(400, 0, -700); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); scene.updateMatrixWorld(true);
    population.camera = { position: camera.position.toArray(), quaternion: camera.quaternion.toArray(), far: camera.far, fov: camera.fov };
    const tower = scene.getObjectByName('skyriver.city.towers'), trim = scene.getObjectByName('skyriver.city.trim'), sign = scene.getObjectByName('skyriver.city.signs');
    for (const object of [tower, trim]) {
      if (!object || !attached(object)) continue;
      for (let i = 0; i < object.count; i += 1) {
        const matrix = new M().fromArray(object.instanceMatrix.array, i * 16).premultiply(object.matrixWorld);
        if (object === tower) for (const x of [-.5, .5]) for (const z of [-.5, .5]) {
          const p = new V(x, 0, z).applyMatrix4(matrix); minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
        }
        if (!box(matrix)) continue;
        if (object === trim && Math.round(object.geometry.attributes.aKind.getX(i)) === 6) population.bridges += 1;
        if (object === tower) {
          population.facades += 1;
          const tint = tower.material.uniforms.uMegaTint.value, a = tower.geometry.attributes.aTint;
          if (Math.hypot(a.getX(i) - tint.r, a.getY(i) - tint.g, a.getZ(i) - tint.b) < .02) population.landmarks += 1;
        }
      }
    }
    if (sign && attached(sign)) {
      const centres = sign.geometry.getAttribute('aCentre'), seen = new Set();
      for (let i = 0; i < centres.count; i += 1) {
        const point = new V().fromBufferAttribute(centres, i).applyMatrix4(sign.matrixWorld), key = point.toArray().join(':');
        if (!seen.has(key) && inView(point)) { seen.add(key); population.signs += 1; }
      }
    }
    population.worldSpanM = Number.isFinite(minX) ? Math.max(maxX - minX, maxZ - minZ) : 0;
    return population;
  } finally {
    camera.position.copy(position); camera.quaternion.copy(quaternion); camera.up.copy(up); camera.far = far; camera.fov = fov;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  }
}

function observeBrowser({ isolateWindows = true, structureSource } = {}) {
  const app = window.__skyriver;
  if (!app?.scene) throw new Error('SKYRIVER_LAB_APP_MISSING');
  const wasSuspended = app.suspended;
  app.suspend();
  const s = app.scene, scene = s.scene, camera = s.camera, renderer = s.renderer;
  const gl = renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
  const V = camera.position.constructor, M = camera.matrixWorld.constructor;
  const saved = [], clones = [];
  const read = () => {
    const bytes = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    return bytes;
  };
  const pixels = (bytes) => {
    const hist = new Uint32Array(256);
    let neonPixels = 0, litPixels = 0, samples = 0;
    // Use the same central image region as metrics.py, in proportional coordinates.
    for (let y = Math.floor(height * .1); y < Math.floor(height * .9); y += 1) {
      for (let x = Math.floor(width * .1); x < Math.floor(width * .88); x += 1) {
        const offset = (y * width + x) * 4, r = bytes[offset], g = bytes[offset + 1], b = bytes[offset + 2];
        const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
        const luma = .2126 * r + .7152 * g + .0722 * b;
        hist[Math.min(255, Math.floor(luma))] += 1;
        if (hi >= 115 && (hi - lo) / Math.max(hi, 1) >= .35) neonPixels += 1;
        if (luma >= 24) litPixels += 1;
        samples += 1;
      }
    }
    let sum = 0, p5 = 0;
    for (let i = 0; i < hist.length; i += 1) { sum += hist[i]; if (sum >= samples * .05) { p5 = i; break; } }
    return { p5, neonPixels, litPixels, samples };
  };
  const attachedVisible = (object) => {
    let node = object;
    while (node && node !== scene) { if (!node.visible) return false; node = node.parent; }
    return node === scene;
  };
  const pointVisible = (point) => {
    const p = point.clone().project(camera);
    return p.z >= -1 && p.z <= 1 && Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1;
  };
  // Count projected boxes with live matrices. This proves projection, not pixel occlusion.
  const boxVisible = (matrix) => {
    if (pointVisible(new V(0, 0, 0).applyMatrix4(matrix))) return true;
    for (const x of [-.5, .5]) for (const y of [-.5, .5]) for (const z of [-.5, .5]) {
      if (pointVisible(new V(x, y, z).applyMatrix4(matrix))) return true;
    }
    return false;
  };
  try {
    camera.updateMatrixWorld(true); scene.updateMatrixWorld(true);
    renderer.info.reset(); s.composer.render(0);
    const calls = renderer.info.render.calls, fullPixels = pixels(read());
    const population = { resolvedCars: 0, facades: 0, landmarks: 0, bridges: 0, signs: 0, hullAllocationMisses: 0 };
    const tower = scene.getObjectByName('skyriver.city.towers');
    const trim = scene.getObjectByName('skyriver.city.trim');
    const sign = scene.getObjectByName('skyriver.city.signs');
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const object of [tower, trim]) {
      if (!object || !attachedVisible(object)) continue;
      const attr = object.geometry.attributes;
      for (let i = 0; i < object.count; i += 1) {
        const matrix = new M().fromArray(object.instanceMatrix.array, i * 16).premultiply(object.matrixWorld);
        if (object === tower) {
          for (const x of [-.5, .5]) for (const z of [-.5, .5]) {
            const p = new V(x, 0, z).applyMatrix4(matrix);
            minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
          }
        }
        if (!boxVisible(matrix)) continue;
        if (object === trim && Math.round(attr.aKind.getX(i)) === 6) population.bridges += 1;
        if (object === tower) {
          population.facades += 1;
          const tint = tower.material.uniforms.uMegaTint.value;
          if (Math.hypot(attr.aTint.getX(i) - tint.r, attr.aTint.getY(i) - tint.g, attr.aTint.getZ(i) - tint.b) < .02) population.landmarks += 1;
        }
      }
    }
    if (sign && attachedVisible(sign)) {
      const centres = sign.geometry.getAttribute('aCentre');
      const seen = new Set();
      for (let i = 0; i < centres.count; i += 1) {
        const point = new V().fromBufferAttribute(centres, i).applyMatrix4(sign.matrixWorld);
        const key = point.toArray().join(':');
        if (!seen.has(key) && pointVisible(point)) { seen.add(key); population.signs += 1; }
      }
    }
    const hulls = app.traffic.objects.filter(object => object.isInstancedMesh);
    for (const hull of hulls) {
      if (!attachedVisible(hull)) continue;
      hull.geometry.computeBoundingBox();
      const bounds = hull.geometry.boundingBox;
      const fade = hull.geometry.getAttribute('aFade');
      if (!bounds || !fade) throw new Error('SKYRIVER_LAB_HULL_BOUNDS_MISSING');
      for (let i = 0; i < hull.count; i += 1) {
        const matrix = new M().fromArray(hull.instanceMatrix.array, i * 16).premultiply(hull.matrixWorld);
        const corners = [];
        for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
          corners.push(new V(x, y, z).applyMatrix4(matrix).project(camera));
        }
        const xs = corners.map(point => point.x), ys = corners.map(point => point.y);
        const extent = Math.max((Math.max(...xs) - Math.min(...xs)) * width / renderer.getPixelRatio() / 2,
          (Math.max(...ys) - Math.min(...ys)) * height / renderer.getPixelRatio() / 2);
        const nonzero = [0, 4, 8].every(column => Math.hypot(...matrix.elements.slice(column, column + 3)) > 0);
        if (nonzero && fade.getX(i) > 0 && extent >= 1 && boxVisible(matrix)) population.resolvedCars += 1;
      }
    }
    // Compare each live allocation with the actual draw prefix and uploaded matrix.
    for (let id = 0; ; id += 1) {
      const car = app.traffic.carEvidence(id);
      if (!car) break;
      if (!car.admitted || !car.drawn) continue;
      const hull = hulls.find(object => object.name === car.hullMeshName);
      const offset = car.hullSlot * 16;
      if (!hull || !attachedVisible(hull) || car.hullSlot < 0 || car.hullSlot >= hull.count ||
        Math.hypot(...hull.instanceMatrix.array.slice(offset, offset + 3)) === 0) population.hullAllocationMisses += 1;
    }
    const structure = (0, eval)(`(${structureSource})`)(scene, camera);
    let windowPixels = null;
    if (isolateWindows) {
      if (!tower) windowPixels = 0;
      else {
        const material = tower.material;
        // Extract the live window sum. Do not replace it with a procedural pane estimate.
        const term = material.fragmentShader.match(/color\s*\+=\s*(mix\( averaged[^;]+);/);
        if (!term) throw new Error('SKYRIVER_LAB_WINDOW_SHADER_UNKNOWN');
        const grade = 'color = skyriverDistanceGrade( color, viewDepth, 0.0 );';
        if (material.fragmentShader.split(grade).length !== 2) throw new Error('SKYRIVER_LAB_WINDOW_SHADER_GRADE_UNKNOWN');
        const clone = material.clone();
        clone.uniforms = material.uniforms;
        clone.fragmentShader = material.fragmentShader.replace(grade, `color = ${term[1]};\n${grade}`);
        clones.push(clone);
        scene.traverse(object => {
          if (!object.isMesh) return;
          if (object === tower) return;
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          if (materials.some(item => item.transparent || !item.depthWrite)) {
            const visible = object.visible; saved.push(() => { object.visible = visible; }); object.visible = false;
          } else for (const item of materials) { const value = item.colorWrite; saved.push(() => { item.colorWrite = value; }); item.colorWrite = false; }
        });
        const background = scene.background, clearColor = renderer.getClearColor(material.uniforms.fogColor.value.clone()), clearAlpha = renderer.getClearAlpha();
        saved.push(() => { scene.background = background; renderer.setClearColor(clearColor, clearAlpha); tower.material = material; });
        scene.background = null; renderer.setClearColor(0, 1); tower.material = clone;
        const fog = material.uniforms.fogColor.value;
        const oldFog = fog.clone(); saved.push(() => fog.copy(oldFog)); fog.setRGB(0, 0, 0);
        renderer.setRenderTarget(null); renderer.render(scene, camera);
        windowPixels = pixels(read()).litPixels;
      }
    }
    const state = app.renderState();
    return { tier: s.tier, calls, ...population, worldSpanM: Number.isFinite(minX) ? Math.max(maxX - minX, maxZ - minZ) : 0,
      ...fullPixels, structure, windowPixels, windowPixelUnit: 'Drawing-buffer pixels with window-only code luma >=24 in the central image region',
      width, height, fps: app.stats().fps, glError: gl.getError(), provenance: { tick: state.current.tick, alpha: state.alpha, camera: camera.position.toArray(), quaternion: camera.quaternion.toArray(), url: location.href },
      projectionUnit: 'Uploaded instances whose centre or box corner is in the camera clip volume' };
  } finally {
    for (const restore of saved.reverse()) restore();
    for (const clone of clones) clone.dispose();
    renderer.state.reset(); renderer.info.reset(); s.composer.render(0);
    if (!wasSuspended) app.resume();
  }
}

async function observeLab(page, options = {}) { return page.evaluate(observeBrowser, { ...options, structureSource: observeStructure.toString() }); }
async function measureFrozenFps(page) {
  return page.evaluate(async () => {
    const times = []; let last;
    await new Promise(done => { const frame = now => {
      window.__skyriver.scene.renderer.info.reset(); window.__skyriver.scene.composer.render(0);
      if (last !== undefined) times.push(now - last); last = now;
      if (times.length < 30) requestAnimationFrame(frame); else done();
    }; requestAnimationFrame(frame); });
    return { fps: 1000 / (times.reduce((sum, value) => sum + value, 0) / times.length), timingFrames: times.length, timingUnit: 'RAF interval while rendering the actual suspended mutation scene' };
  });
}
module.exports = { observeLab, observeBrowser, observeStructure, measureFrozenFps };
