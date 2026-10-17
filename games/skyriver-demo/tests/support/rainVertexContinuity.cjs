'use strict';

// This callback runs in a real browser. It executes the shipped rain vertex shader.
async function observeRainVertexContinuity() {
  const app = window.__skyriver;
  if (!app) throw Error('LAB-RAIN-APP-MISSING');
  const scene = app.scene, camera = scene.camera, rain = scene.atmosphere.rainMesh;
  const geometry = rain.geometry, material = rain.material;
  const origin = geometry.getAttribute('aRainOrigin');
  if (!origin) return { pass: false, class: 'screen-space polar rain', population: 0, failures: ['LAB-WORLD-RAIN-POPULATION'] };
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2');
  if (!gl) throw Error('LAB-RAIN-WEBGL2-MISSING');
  const source = material.vertexShader;
  const declares = (name) => new RegExp('(?:attribute|in|uniform)\\s+\\w+\\s+' + name + '\\b').test(source);
  const prefix = ['precision highp float;'];
  for (const [type, name] of [['vec3', 'position'], ['vec2', 'uv']]) if (!declares(name)) prefix.push('in ' + type + ' ' + name + ';');
  for (const [type, name] of [['mat4', 'modelMatrix'], ['mat4', 'modelViewMatrix'], ['mat4', 'projectionMatrix'], ['mat4', 'viewMatrix'], ['vec3', 'cameraPosition']]) if (!declares(name)) prefix.push('uniform ' + type + ' ' + name + ';');
  const vertexSource = '#version 300 es\n' + prefix.join('\n') + '\nout vec4 labClip;\n' + source.replace(/\battribute\b/g, 'in').replace(/\bvarying\b/g, 'out').replace(/void\s+main\s*\(\s*\)/, 'void labMain()') + '\nvoid main() { labMain(); labClip = gl_Position; }';
  function shader(type, text) {
    const value = gl.createShader(type); gl.shaderSource(value, text); gl.compileShader(value);
    if (!gl.getShaderParameter(value, gl.COMPILE_STATUS)) throw Error('LAB-RAIN-SHADER: ' + gl.getShaderInfoLog(value));
    return value;
  }
  const vertex = shader(gl.VERTEX_SHADER, vertexSource);
  const fragment = shader(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float; out vec4 color; void main(){ color=vec4(1.0); }');
  const program = gl.createProgram(); gl.attachShader(program, vertex); gl.attachShader(program, fragment);
  gl.transformFeedbackVaryings(program, ['labClip', 'vRainOpacity'], gl.SEPARATE_ATTRIBS); gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('LAB-RAIN-LINK: ' + gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const uniforms = [];
  for (let index = 0; index < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); index++) {
    const info = gl.getActiveUniform(program, index); uniforms.push({ name: info.name, type: info.type, location: gl.getUniformLocation(program, info.name) });
  }
  const attributes = [];
  for (let index = 0; index < gl.getProgramParameter(program, gl.ACTIVE_ATTRIBUTES); index++) {
    const info = gl.getActiveAttrib(program, index), attribute = geometry.getAttribute(info.name);
    if (!attribute) throw Error('LAB-RAIN-ATTRIBUTE: ' + info.name);
    attributes.push({ name: info.name, location: gl.getAttribLocation(program, info.name), attribute });
  }
  const base = geometry.getAttribute('position');
  const feedback = gl.createTransformFeedback(); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedback);
  const output = gl.createBuffer(); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, output); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, base.count * 16, gl.DYNAMIC_READ); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, output);
  const opacityOutput = gl.createBuffer(); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, opacityOutput); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, base.count * 4, gl.DYNAMIC_READ); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 1, opacityOutput);
  const saved = { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
  const matrix = camera.matrixWorld.clone();
  const tick = 360, alpha = 0.25;
  let sampleTime = (tick + alpha) / 30;
  const update = dt => {
    camera.updateMatrixWorld(true);
    const phase = sampleTime * 30;
    scene.atmosphere.update({ tick: Math.floor(phase), alpha: phase % 1, time: sampleTime, dt, projection: null, routeV: scene.routePosition(), camera, quality: scene.quality });
  };
  function read(instance) {
    for (const entry of uniforms) {
      const value = entry.name === 'projectionMatrix' ? camera.projectionMatrix
        : entry.name === 'viewMatrix' || entry.name === 'modelViewMatrix' ? camera.matrixWorldInverse
          : entry.name === 'modelMatrix' ? matrix.identity()
            : entry.name === 'cameraPosition' ? camera.position : material.uniforms[entry.name]?.value;
      if (value === undefined) throw Error('LAB-RAIN-UNIFORM: ' + entry.name);
      if (entry.type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(entry.location, false, value.elements);
      else if (entry.type === gl.FLOAT_VEC3) gl.uniform3f(entry.location, value.x ?? value.r, value.y ?? value.g, value.z ?? value.b);
      else if (entry.type === gl.FLOAT_VEC2) gl.uniform2f(entry.location, value.x, value.y);
      else if (entry.type === gl.FLOAT) gl.uniform1f(entry.location, value);
      else throw Error('LAB-RAIN-UNIFORM-TYPE: ' + entry.name);
    }
    const buffers = [];
    for (const entry of attributes) {
      const a = entry.attribute;
      if (a.isInstancedBufferAttribute) {
        gl.disableVertexAttribArray(entry.location);
        const values = [0, 0, 0, 1]; for (let component = 0; component < a.itemSize; component++) values[component] = a.array[instance * a.itemSize + component];
        gl.vertexAttrib4f(entry.location, ...values);
      } else {
        const buffer = gl.createBuffer(); buffers.push(buffer); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, a.array, gl.STATIC_DRAW); gl.enableVertexAttribArray(entry.location); gl.vertexAttribPointer(entry.location, a.itemSize, gl.FLOAT, false, 0, 0);
      }
    }
    gl.enable(gl.RASTERIZER_DISCARD); gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, base.count); gl.endTransformFeedback(); gl.disable(gl.RASTERIZER_DISCARD);
    const result = new Float32Array(base.count * 4); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, output); gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, result);
    for (const buffer of buffers) gl.deleteBuffer(buffer);
    const opacity = new Float32Array(base.count); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, opacityOutput); gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, opacity);
    const clips = Array.from({ length: base.count }, (_, index) => Array.from(result.slice(index * 4, index * 4 + 4)));
    clips.opacity = Array.from(opacity);
    return clips;
  }
  const rows = [], failures = [];
  function endpoint(clips, side) {
    const points = clips.filter((_, index) => geometry.getAttribute('uv').getY(index) === side);
    return [0, 1].map(axis => points.reduce((sum, clip) => sum + clip[axis] / clip[3], 0) / points.length);
  }
  function worldEndpoint(clips, side) {
    const points = clips.filter((_, index) => geometry.getAttribute('uv').getY(index) === side).map(clip => camera.position.clone().set(clip[0] / clip[3], clip[1] / clip[3], clip[2] / clip[3]).unproject(camera));
    return camera.position.clone().set(0, 0, 0).add(points[0]).add(points[1]).multiplyScalar(0.5);
  }
  try {
    update(0);
    let chosen = -1, candidateScore = Infinity;
    const mod = value => ((value % 192) + 192) % 192;
    for (let index = 0; index < origin.count; index++) {
      const x = mod(origin.getX(index) + 6 * sampleTime - camera.position.x + 96) - 96;
      const y = mod(origin.getY(index) - 55 * sampleTime - camera.position.y + 96) - 96;
      const z = mod(origin.getZ(index) - camera.position.z + 96) - 96;
      if (z > -40 || z < -67 || Math.abs(y) > 10 || Math.abs(x) > 15) continue;
      const score = x * x + y * y;
      if (score < candidateScore) { candidateScore = score; chosen = index; }
    }
    if (chosen < 0) throw Error('LAB-RAIN-FRONT-SPECIMEN-MISSING');
    for (let pitch = -60; pitch <= 60; pitch += 1) {
      camera.quaternion.setFromAxisAngle(camera.up.clone().set(1, 0, 0), pitch * Math.PI / 180);
      update(1 / 60);
      const clips = read(chosen);
      const head = endpoint(clips, 0), tail = endpoint(clips, 1);
      const headWorld = worldEndpoint(clips, 0);
      sampleTime += 1 / 60; update(1 / 60);
      const nextClips = read(chosen), nextHead = endpoint(nextClips, 0), nextHeadWorld = worldEndpoint(nextClips, 0);
      sampleTime -= 1 / 60; update(0);
      const angleDeg = Math.atan2(-(head[1] - tail[1]) * 450, (head[0] - tail[0]) * 800) * 180 / Math.PI;
      const speedPxPerSecond = Math.hypot((nextHead[0] - head[0]) * 800, (nextHead[1] - head[1]) * 450) * 60;
      const displacement = nextHeadWorld.clone().sub(headWorld).toArray();
      const worldDisplacementResidual = Math.max(...displacement.map((value, axis) => Math.abs(value - [0.1, -55 / 60, 0][axis])));
      const expectedWorld = headWorld.clone(); expectedWorld.x += 0.1; expectedWorld.y -= 55 / 60;
      const expectedHead = expectedWorld.project(camera);
      const projectedVelocityResidualPxPerSecond = Math.hypot((nextHead[0] - expectedHead.x) * 800, (nextHead[1] - expectedHead.y) * 450) * 60;
      const world = clips.map(clip => {
        const point = camera.position.clone().set(clip[0] / clip[3], clip[1] / clip[3], clip[2] / clip[3]);
        return point.unproject(camera).toArray();
      });
      rows.push({ pitch, angleDeg, speedPxPerSecond, displacement, worldDisplacementResidual, projectedVelocityResidualPxPerSecond, clips, world });
    }
    let maxWorldPitchResidual = 0;
    for (const row of rows) for (let index = 0; index < row.world.length; index++) for (let axis = 0; axis < 3; axis++) maxWorldPitchResidual = Math.max(maxWorldPitchResidual, Math.abs(row.world[index][axis] - rows[60].world[index][axis]));
    // Width may face the camera. The mean of each endpoint pair must keep the world axis.
    const endpointMeans = rows.map(row => {
      const low = [], high = [];
      for (let index = 0; index < base.count; index++) (base.getY(index) < 0 ? low : high).push(row.world[index]);
      const mean = list => [0, 1, 2].map(axis => list.reduce((sum, point) => sum + point[axis], 0) / list.length);
      return { pitch: row.pitch, low: mean(low), high: mean(high) };
    });
    const center = endpointMeans[60]; let maxEndpointPitchResidual = 0;
    for (const row of endpointMeans) for (const end of ['low', 'high']) for (let axis = 0; axis < 3; axis++) maxEndpointPitchResidual = Math.max(maxEndpointPitchResidual, Math.abs(row[end][axis] - center[end][axis]));
    const axis = center.high.map((value, i) => value - center.low[i]);
    const worldLength = Math.hypot(...axis), fallAlignment = Math.abs(axis[1]) / worldLength;
    const maxWorldDisplacementResidual = Math.max(...rows.map(row => row.worldDisplacementResidual));
    const maxProjectedVelocityResidualPxPerSecond = Math.max(...rows.map(row => row.projectedVelocityResidualPxPerSecond));
    let maxAdjacentSpeedFraction = 0, maxAdjacentAngleDeg = 0;
    for (let index = 1; index < rows.length; index++) {
      maxAdjacentSpeedFraction = Math.max(maxAdjacentSpeedFraction, Math.abs(rows[index].speedPxPerSecond - rows[index - 1].speedPxPerSecond) / Math.max(rows[index].speedPxPerSecond, rows[index - 1].speedPxPerSecond, 1));
      const angle = (rows[index].angleDeg - rows[index - 1].angleDeg) * Math.PI / 180;
      maxAdjacentAngleDeg = Math.max(maxAdjacentAngleDeg, Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) * 180 / Math.PI);
    }
    update(0); const frozen = read(chosen); update(0.2); const replay = read(chosen);
    const maxDtResidual = Math.max(...frozen.flatMap((clip, index) => clip.map((value, channel) => Math.abs(value - replay[index][channel]))));
    const fixedHead = camera.position.clone().fromArray(center.low);
    camera.quaternion.setFromAxisAngle(camera.up.clone().set(1, 0, 0), -Math.PI / 2);
    const nearOpacities = [];
    const clipDepth = 1 + Math.abs(axis[1]);
    for (const depth of [clipDepth - 0.01, clipDepth + 0.01]) {
      camera.position.copy(fixedHead); camera.position.y += depth; update(0);
      nearOpacities.push(...read(chosen).opacity);
    }
    camera.position.copy(fixedHead); camera.position.y += Math.abs(axis[1]) + 10; update(0);
    const nearControlOpacity = Math.min(...read(chosen).opacity);
    const maxNearClipOpacity = Math.max(...nearOpacities);
    if (!(nearControlOpacity > 0.9)) failures.push('LAB-RAIN-NEAR-CONTROL-POPULATION');
    if (!(maxNearClipOpacity < 1e-6)) failures.push('LAB-RAIN-NEAR-CLIP-CONTINUITY');
    if (origin.count < 128) failures.push('LAB-WORLD-RAIN-POPULATION');
    if (!(worldLength > 0.1)) failures.push('LAB-WORLD-RAIN-LENGTH');
    if (!(fallAlignment > 0.98)) failures.push('LAB-WORLD-RAIN-DOWN-BASIS');
    if (!(maxEndpointPitchResidual < 0.1)) failures.push('LAB-WORLD-RAIN-PITCH-CONTINUITY');
    if (!(maxWorldDisplacementResidual < 0.02)) failures.push('LAB-WORLD-RAIN-VELOCITY');
    if (!(maxProjectedVelocityResidualPxPerSecond < 2)) failures.push('LAB-RAIN-PROJECTED-VELOCITY');
    if (!(maxAdjacentSpeedFraction < 0.1 && maxAdjacentAngleDeg < 5)) failures.push('LAB-RAIN-PROJECTED-PITCH-CONTINUITY');
    if (!(maxDtResidual < 1e-6)) failures.push('LAB-WORLD-RAIN-DETERMINISM');
    // Each visible sample uses a real instance near the view centre and a 50 m depth.
    const visibleKeyframes = [];
    camera.position.set(0, 1050, 0);
    for (const pitch of [-60, 0, 60]) {
      camera.quaternion.setFromAxisAngle(camera.up.clone().set(1, 0, 0), pitch * Math.PI / 180);
      update(0);
      const candidates = [];
      for (let instance = 0; instance < origin.count; instance++) {
        const point = camera.position.clone().set(
          mod(origin.getX(instance) + 6 * sampleTime - camera.position.x + 96) - 96 + camera.position.x,
          mod(origin.getY(instance) - 55 * sampleTime - camera.position.y + 96) - 96 + camera.position.y,
          mod(origin.getZ(instance) - camera.position.z + 96) - 96 + camera.position.z,
        );
        const view = point.clone().applyMatrix4(camera.matrixWorldInverse), depth = -view.z;
        const screen = point.clone().project(camera);
        if (depth < 40 || depth > 65 || Math.abs(screen.x) > 0.8 || Math.abs(screen.y) > 0.8) continue;
        candidates.push({ instance, score: view.x * view.x + view.y * view.y + 0.5 * (depth - 50) ** 2 });
      }
      candidates.sort((a, b) => a.score - b.score);
      for (const candidate of candidates) {
        const clips = read(candidate.instance);
        if (!(Math.min(...clips.opacity) > 0)) continue;
        const head = endpoint(clips, 0), tail = endpoint(clips, 1), worldPoint = worldEndpoint(clips, 0);
        sampleTime += 1 / 60; update(0);
        const nextClips = read(candidate.instance), nextHead = endpoint(nextClips, 0);
        sampleTime -= 1 / 60; update(0);
        if (!(Math.min(...nextClips.opacity) > 0)) continue;
        const vx = (nextHead[0] - head[0]) * 800 * 60, vy = -(nextHead[1] - head[1]) * 450 * 60;
        const expectedWorld = worldPoint.clone(); expectedWorld.x += 0.1; expectedWorld.y -= 55 / 60;
        const expectedHead = expectedWorld.project(camera);
        const projectedVelocityErrorPxPerSecond = Math.hypot((nextHead[0] - expectedHead.x) * 800, (nextHead[1] - expectedHead.y) * 450) * 60;
        visibleKeyframes.push({ pitch, instance: candidate.instance, time: sampleTime, camera: camera.position.toArray(),
          depth: (clips[0][3] + clips[1][3]) * 0.5, worldPoint: worldPoint.toArray(),
          screenPixel: [(head[0] + 1) * 800, (1 - head[1]) * 450], opacity: Math.min(...clips.opacity),
          vx, vy, angleDeg: Math.atan2(vy, vx) * 180 / Math.PI, speedPxPerSecond: Math.hypot(vx, vy),
          streakAngleDeg: Math.atan2(-(head[1] - tail[1]) * 450, (head[0] - tail[0]) * 800) * 180 / Math.PI,
          projectedVelocityErrorPxPerSecond });
        break;
      }
    }
    if (visibleKeyframes.length < 3) failures.push('LAB-RAIN-VISIBLE-KEYFRAME-POPULATION');
    return { pass: failures.length === 0, population: origin.count, specimen: chosen, pitchFrames: rows.length, worldLength, fallAlignment, maxWorldPitchResidual, maxEndpointPitchResidual, maxWorldDisplacementResidual, maxProjectedVelocityResidualPxPerSecond, maxAdjacentSpeedFraction, maxAdjacentAngleDeg, maxDtResidual, nearControlOpacity, maxNearClipOpacity, visibleKeyframes, failures, keyframes: rows.filter(row => [-60, 0, 60].includes(row.pitch)) };
  } finally {
    camera.position.copy(saved.position); camera.quaternion.copy(saved.quaternion); camera.updateMatrixWorld(true);
    gl.deleteProgram(program); gl.deleteShader(vertex); gl.deleteShader(fragment); gl.deleteBuffer(output); gl.deleteBuffer(opacityOutput); gl.deleteTransformFeedback(feedback); gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

module.exports = { observeRainVertexContinuity };


// This callback reads the production shader pixels in the stationary-camera regime.
async function observeRainRasterContinuity() {
  const app = window.__skyriver, T = window.THREE;
  if (!app || !T) throw Error('LAB-RAIN-RASTER-APP-MISSING');
  app.suspend();
  const scene = app.scene, atmosphere = scene.atmosphere, camera = scene.camera;
  const renderer = scene.renderer, material = atmosphere.rainMesh.material;
  const geometry = atmosphere.rainMesh.geometry.clone();
  const isolated = new T.Scene(); isolated.background = new T.Color(0);
  const rain = new T.Mesh(geometry, material); rain.frustumCulled = false; isolated.add(rain);
  const saved = {
    position: camera.position.clone(), quaternion: camera.quaternion.clone(),
    fov: camera.fov, aspect: camera.aspect, near: camera.near, far: camera.far, rotationOrder: camera.rotation.order,
    size: renderer.getSize(new T.Vector2()), maxPixelRatio: scene.maxPixelRatio,
    target: renderer.getRenderTarget(), autoClear: renderer.autoClear,
    scissorTest: renderer.getScissorTest(),
    rainCamera: atmosphere.rainCamera?.clone(), rainVelocity: atmosphere.rainVelocity?.clone(),
  };
  const tick = 300, alpha = 0.5, time = (tick + alpha) / 30;
  const pitches = [-0.001, 0, 0.001];
  function raster(pitch, sampleTime) {
    camera.rotation.set(pitch * Math.PI / 180, 0, 0, 'YXZ'); camera.updateMatrixWorld(true);
    atmosphere.rainCamera?.copy(camera.position); atmosphere.rainVelocity?.set(0, 0, 0);
    const phase = sampleTime * 30;
    atmosphere.update({ tick: Math.floor(phase), alpha: phase % 1, time: sampleTime, dt: 0,
      camera, quality: scene.currentQuality, projection: null, routeV: 0 });
    // The legacy shader accumulates phase from dt. Keep phase fixed for the pitch comparison.
    if (material.uniforms.uFall) material.uniforms.uFall.value = sampleTime;
    renderer.setRenderTarget(null); renderer.render(isolated, camera);
    const gl = renderer.getContext(), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    if (width !== 1600 || height !== 900) throw Error('LAB-RAIN-RASTER-SIZE');
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let rainPixels = 0, rgbEnergy = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      const r = pixels[index], g = pixels[index + 1], b = pixels[index + 2];
      rgbEnergy += r + g + b;
      if (Math.max(r, g, b) > 5) rainPixels++;
    }
    return { pitch, time: sampleTime, rainPixels, rgbEnergy, pixels };
  }
  function difference(a, b) {
    let l1 = 0;
    for (let index = 0; index < a.pixels.length; index += 4)
      for (let channel = 0; channel < 3; channel++) l1 += Math.abs(a.pixels[index + channel] - b.pixels[index + channel]);
    return l1 / Math.max(a.rgbEnergy, b.rgbEnergy, 1);
  }
  try {
    scene.maxPixelRatio = 1; scene.resize(1600, 900);
    camera.position.set(0, 1050, 0); camera.fov = 62; camera.aspect = 1600 / 900;
    camera.near = 1; camera.updateProjectionMatrix();
    renderer.autoClear = true; renderer.setScissorTest(false);
    const frames = pitches.map(pitch => raster(pitch, time));
    const motion = raster(0, time + 1 / 60);
    const adjacentDifferences = frames.slice(1).map((frame, index) => difference(frames[index], frame));
    const maxAdjacentDifference = Math.max(...adjacentDifferences);
    const motionDifference = difference(frames[1], motion);
    const minRainPixels = Math.min(...frames.map(frame => frame.rainPixels));
    const minRgbEnergy = Math.min(...frames.map(frame => frame.rgbEnergy));
    const failures = [];
    if (frames.length < 3) failures.push('LAB-RAIN-RASTER-FRAME-POPULATION');
    if (minRainPixels < 1000 || motion.rainPixels < 1000) failures.push('LAB-RAIN-RASTER-PIXEL-POPULATION');
    if (!(minRgbEnergy > 0 && motion.rgbEnergy > 0)) failures.push('LAB-RAIN-RASTER-ENERGY');
    if (!(maxAdjacentDifference < 0.2)) failures.push('LAB-RAIN-RASTER-HORIZON-CONTINUITY');
    if (!(motionDifference > 0.01)) failures.push('LAB-RAIN-RASTER-MOTION-CONTROL');
    const withoutPixels = ({ pixels, ...frame }) => frame;
    return { pass: failures.length === 0, regime: material.uniforms.uFall ? 'legacy-screen-polar' : 'world-ribbons',
      width: 1600, height: 900, pixelRatio: renderer.getPixelRatio(), camera: [0, 1050, 0], fov: 62,
      worldReferencePhase: { tick, alpha, time }, frameCount: frames.length,
      frames: frames.map(withoutPixels), motion: withoutPixels(motion), adjacentDifferences,
      maxAdjacentDifference, motionDifference, minRainPixels, minRgbEnergy, failures };
  } finally {
    geometry.dispose(); renderer.autoClear = saved.autoClear; renderer.setScissorTest(saved.scissorTest);
    scene.maxPixelRatio = saved.maxPixelRatio; scene.resize(saved.size.x, saved.size.y);
    renderer.setRenderTarget(saved.target);
    camera.position.copy(saved.position); camera.rotation.order = saved.rotationOrder; camera.quaternion.copy(saved.quaternion);
    camera.fov = saved.fov; camera.aspect = saved.aspect; camera.near = saved.near; camera.far = saved.far;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    if (saved.rainCamera) atmosphere.rainCamera.copy(saved.rainCamera);
    if (saved.rainVelocity) atmosphere.rainVelocity.copy(saved.rainVelocity);
  }
}

module.exports.observeRainRasterContinuity = observeRainRasterContinuity;
