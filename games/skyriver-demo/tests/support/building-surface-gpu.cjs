'use strict';
async function observeBuildingSurface(selection) {
  const app = window.__skyriver, s = app.scene, T = window.THREE, c = s.camera, volume = s.volumePass;
  app.suspend(); s.maxPixelRatio = 1; s.setTier('high', 1); s.resize(1600, 900);
  s.city.setInteriorMode(s.currentQuality.interiors, true);
  // Hide foreground rain. Keep facade, haze, volume, and native light entry unchanged.
  s.atmosphere.rainMesh.visible = false;
  c.fov = 62; c.updateProjectionMatrix();
  const point = new T.Vector3(...selection.surface.point), start = new T.Vector3(700, 1300, -1421), end = new T.Vector3(700, 1300, -1417);
  const gl = s.renderer.getContext(), bytes = new Uint8Array(225 * 4), rows = [], resetEvents = [];
  const projection = { v: 0, lateral: 0, distanceM: 0, residualM: 0, converged: false };
  function pose(fraction) {
    c.position.copy(start).lerp(end, fraction); c.lookAt(point); c.updateMatrixWorld(true);
    window.__historySpatial.unwarp(c.position.x, c.position.z, projection);
    s.setRoutePosition(projection.v);
  }
  const warmup = [];
  if (s.frame.tick >= 269) throw Error('WARMUP_SOURCE_TIME_ALREADY_LATER');
  await new Promise((resolve, reject) => {
    const step = rafTime => {
      try {
        const tick = 269 + warmup.length;
        pose(0);
        s.update(tick, null, 0);
        const stats = volume.stats();
        const selector = s.lightSelection;
        warmup.push({
          tick,
          alpha: 0,
          time: s.frame.time,
          rafTime,
          camera: c.position.toArray(),
          routeV: projection.v,
          towerCount: s.city.towerMesh.count,
          cardCount: s.city.impostorMesh.count,
          farMode: s.city.currentFarMode(),
          rainVisible: s.atmosphere.rainMesh.visible,
          selectorStats: selector.stats(),
          selected: selector.current().map(source => ({
            id: source.source.id,
            kind: source.source.kind,
            weight: source.weight,
            distanceM: source.distanceM,
          })),
          boundLights: volume.lightUniforms(),
          history: {
            resets: stats.historyResets,
            lastReset: stats.lastHistoryReset,
            wallDeltaS: stats.lastWallDeltaS,
          },
        });
        if (warmup.length < 31) requestAnimationFrame(step);
        else resolve();
      } catch (error) {
        reject(error);
      }
    };
    requestAnimationFrame(step);
  });
  const initial = volume.stats(), originalReset = volume.resetHistory, hadOwn = Object.hasOwn(volume, 'resetHistory');
  let currentFrame = -1;
  volume.resetHistory = function (...args) {
    resetEvents.push({ frame: currentFrame, reason: args[0], nowMs: performance.now() });
    return originalReset.apply(this, args);
  };
  const ray = new T.Raycaster();
  function surfaceHit() {
    s.scene.updateMatrixWorld(true); const delta = point.clone().sub(c.position), distance = delta.length();
    ray.set(c.position, delta.normalize()); ray.far = distance + 1;
    const hit = ray.intersectObject(s.city.towerMesh, false)[0];
    return { expectedSource: selection.surface.sourceIndex, actualSource: hit ? s.city.towerSourceIndices[hit.instanceId] : null,
      distanceErrorM: hit ? Math.abs(hit.distance - distance) : null };
  }
  const firstHit = surfaceHit();
  try {
    await new Promise((resolve, reject) => {
      const frame = rafTime => {
        try {
          const index = rows.length; currentFrame = index; const nowMs = performance.now();
          pose(index / 30); const eventStart = resetEvents.length, before = volume.stats();
          s.update(300 + index, null, 0);
          gl.readPixels(793, 442, 15, 15, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
          const rgb = [0, 0, 0]; let positivePixels = 0, litPixels = 0;
          for (let pixel = 0; pixel < 225; pixel++) {
            const offset = pixel * 4, luma = .2126 * bytes[offset] + .7152 * bytes[offset + 1] + .0722 * bytes[offset + 2];
            if (luma > 0) positivePixels++; if (luma >= 24) litPixels++;
            for (let k = 0; k < 3; k++) rgb[k] += bytes[offset + k] / 225;
          }
          const stats = volume.stats(), p = point.clone().project(c), haze = s.atmosphere.hazeEvidence();
          const row = { rainVisible:s.atmosphere.rainMesh.visible,index, tick: 300 + index, alpha: 0, rafTime, nowMs, endMs: performance.now(), camera: c.position.toArray(),
            routeV: projection.v, boundTint: haze.boundTint, district: stats.districtId, surfaceHit: surfaceHit(),
            selectedSources:s.lightSelection.current().map(x=>({id:x.source.id,kind:x.source.kind,weight:x.weight,distanceM:x.distanceM})),boundLights:volume.lightUniforms(),patch: { rawRgba:Array.from(bytes), rgb, luma: .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2], positivePixels, litPixels, samples: 225,
              screen: [(p.x + 1) * 800, (1 - p.y) * 450] },
            history: { valid: stats.historyValid, resets: stats.historyResets, deltaResets: stats.historyResets - before.historyResets,
              lastReset: stats.lastHistoryReset, weight: stats.historyWeight, wallDeltaS: stats.lastWallDeltaS },
            resetEvents: resetEvents.slice(eventStart) };
          if (rows.length) {
            const previous = rows.at(-1); row.routeJumpM = Math.abs(row.routeV - previous.routeV);
            row.patchRgbStep = Math.max(...rgb.map((value, k) => Math.abs(value - previous.patch.rgb[k])));
            row.patchLumaStep = Math.abs(row.patch.luma - previous.patch.luma);
            row.tintStep = Math.max(...row.boundTint.map((value, k) => Math.abs(value - previous.boundTint[k])));
          }
          rows.push(row); if (rows.length < 31) requestAnimationFrame(frame); else resolve();
        } catch (error) { reject(error); }
      };
      requestAnimationFrame(frame);
    });
  } finally {
    if (hadOwn) volume.resetHistory = originalReset; else delete volume.resetHistory;
  }
  const lastHit = surfaceHit(), counts = resetEvents.reduce((out, event) => (out[event.reason] = (out[event.reason] || 0) + 1, out), {});
  const floors = { frames: 31, litPixels: 1, positivePixels: 180, meanLuma: 4, maximumPatchRgbStep: 1 };
  const positiveFloor = rows.length === floors.frames && rows.every(row => row.patch.litPixels >= floors.litPixels && row.patch.positivePixels >= floors.positivePixels && row.patch.luma >= floors.meanLuma);
  const maxPatchRgbStep = Math.max(...rows.map(row => row.patchRgbStep || 0)), maxPatchLumaStep = Math.max(...rows.map(row => row.patchLumaStep || 0));
  const sameSurface = [firstHit, lastHit].every(hit => hit.actualSource === selection.surface.sourceIndex && hit.distanceErrorM < .1);
  const structuralPass = positiveFloor && sameSurface && !counts.district && maxPatchRgbStep <= floors.maximumPatchRgbStep;
  const sustainedTimingPass = !counts['frame-pause'];
  return { sourceShaders: { city: s.city.towerMesh.material.fragmentShader, volume: volume.componentBindings().raymarch.fragmentShader }, surfacePoint: point.toArray(), warmup,warmupFrameCount:warmup.length,warmupFinalSources:warmup.at(-1).selected,warmupFinalBoundLights:warmup.at(-1).boundLights,finalBoundSources:rows.at(-1).selectedSources,finalBoundLights:rows.at(-1).boundLights, rows, resetEvents, resetCounts: counts, initialHistory: initial, firstHit, lastHit, floors, positiveFloor, sameSurface, structuralPass,
    sustainedTimingPass, pass: structuralPass && sustainedTimingPass, glError: gl.getError(), maxPatchRgbStep, maxPatchLumaStep,
    maxTintStep: Math.max(...rows.map(row => row.tintStep || 0)), routeSeams: rows.filter(row => row.routeJumpM > 100),
    minimumLuma: Math.min(...rows.map(row => row.patch.luma)), minimumLitPixels: Math.min(...rows.map(row => row.patch.litPixels)),
    minimumPositivePixels: Math.min(...rows.map(row => row.patch.positivePixels)),
    limitation: 'Every camera matrix change keeps the production camera reset. This trace checks extra district resets and fixed-surface patch steps. It does not prove retained moving-camera history.' };
}
module.exports = { observeBuildingSurface };
