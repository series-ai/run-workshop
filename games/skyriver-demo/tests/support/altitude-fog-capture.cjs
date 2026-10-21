'use strict';

/**
 * @file altitude-fog-capture.cjs
 *
 * Headless Playwright GPU instrument for SkyriverVolumeFogPass altitude stability.
 * Measures scatter (S) and transmittance (T) deltas during camera altitude sweeps.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');

const gameRoot = path.resolve(__dirname, '../..');
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

const PLAYWRIGHT_PATH = process.env.PLAYWRIGHT_MODULE || (
  fs.existsSync('/Users/pany/.npm/_npx/705bc6b22212b352/node_modules/playwright')
    ? '/Users/pany/.npm/_npx/705bc6b22212b352/node_modules/playwright'
    : 'playwright'
);
const { chromium } = require(PLAYWRIGHT_PATH);

const POP_SIGNAL_BOUND = 0.005;
const HOLD_DRIFT_BOUND = 0.0001;
const PHYSICAL_SIZE = 63;
const EXPECTED_BLUE_NOISE_HASH = 'eacd51e51588466d345792c3105c6bb89e0ec81b30bfc26d033ce99bd6b6c602';
const CAMERA_NEAR_M = 400;
const CAMERA_FAR_M = 14000;
const GPU_WORLD_HIT_BOUND_M = 0.01;
const IDEAL_WORLD_HIT_BOUND_M = 1e-4;

const ALLOWED_TIERS = Object.freeze(['high', 'medium']);
const ALLOWED_MUTATIONS = Object.freeze(['none', 'temporal-phase', 'screen-noise', 'cone-noise', 'zero-fog']);

function helperHashes() {
  const file = path.join(__dirname, 'altitude-fog-capture.cjs');
  return {
    'altitude-fog-capture.cjs': sha256(fs.readFileSync(file)),
  };
}

function compilePassBundle() {
  const buildResult = esbuild.buildSync({
    stdin: {
      resolveDir: gameRoot,
      contents: `
        import * as THREE from 'three';
        import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
        import {
          SkyriverVolumeFogPass,
          SKYRIVER_VOLUME_PROFILES,
          SKYRIVER_NEUTRAL_FOG_PROFILE,
          SKYRIVER_VOLUME_RANGE_M,
          skyriverShaderFingerprint,
        } from './src/render/volumeFog.ts';
        window.THREE = THREE;
        window.FullScreenQuad = FullScreenQuad;
        window.__skyriverFog = {
          SkyriverVolumeFogPass,
          SKYRIVER_VOLUME_PROFILES,
          SKYRIVER_NEUTRAL_FOG_PROFILE,
          SKYRIVER_VOLUME_RANGE_M,
          skyriverShaderFingerprint,
        };
      `,
    },
    bundle: true,
    write: false,
    format: 'iife',
  });
  return buildResult.outputFiles[0].text;
}

function validateOptions(options) {
  const tiers = options.tiers || ['high', 'medium'];
  if (!Array.isArray(tiers) || tiers.length === 0 || new Set(tiers).size !== tiers.length) {
    throw new Error('INVALID_TIERS: Use a nonempty list of distinct tiers.');
  }
  for (const tier of tiers) {
    if (!ALLOWED_TIERS.includes(tier)) {
      throw new Error(`INVALID_TIER:${tier}. Allowed: ${ALLOWED_TIERS.join(', ')}`);
    }
  }

  const stepM = options.stepM !== undefined ? options.stepM : 1;
  if (!Number.isFinite(stepM) || stepM <= 0) {
    throw new Error(`INVALID_STEP:${stepM}. Must be finite positive number.`);
  }

  const altitudeStart = options.altitudeStart !== undefined ? options.altitudeStart : 100;
  const altitudeEnd = options.altitudeEnd !== undefined ? options.altitudeEnd : 2000;
  if (!Number.isFinite(altitudeStart) || !Number.isFinite(altitudeEnd) || altitudeStart >= altitudeEnd) {
    throw new Error(`INVALID_ALTITUDE_RANGE:${altitudeStart}..${altitudeEnd}`);
  }

  const mutation = options.mutation || 'none';
  if (!ALLOWED_MUTATIONS.includes(mutation)) {
    throw new Error(`INVALID_MUTATION:${mutation}. Allowed: ${ALLOWED_MUTATIONS.join(', ')}`);
  }

  const holdFrames = options.holdFrames !== undefined ? options.holdFrames : 120;
  const warmupFrames = options.warmupFrames !== undefined ? options.warmupFrames : 120;
  const holdAltitude = options.holdAltitude !== undefined ? options.holdAltitude : 500;

  return {
    tiers,
    stepM,
    altitudeStart,
    altitudeEnd,
    mutation,
    holdFrames,
    warmupFrames,
    holdAltitude,
    cameraNearM: CAMERA_NEAR_M,
    cameraFarM: CAMERA_FAR_M,
    gpuWorldHitBoundM: GPU_WORLD_HIT_BOUND_M,
    idealWorldHitBoundM: IDEAL_WORLD_HIT_BOUND_M,
    outDir: options.outDir || 'scratch/altitude-fog/before-final',
  };
}

async function runBrowserInstrument(bundleText, config) {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
  });

  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
      deviceScaleFactor: 1,
    });

    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') pageErrors.push(message.text());
    });

    await page.addScriptTag({ content: bundleText });

    const rawData = await page.evaluate(async (cfg) => {
      const {
        THREE,
        FullScreenQuad,
        __skyriverFog: {
          SkyriverVolumeFogPass,
          SKYRIVER_VOLUME_PROFILES,
          SKYRIVER_NEUTRAL_FOG_PROFILE,
          skyriverShaderFingerprint,
        },
      } = window;

      const physicalDim = 63;
      const canvas = document.createElement('canvas');
      canvas.width = physicalDim;
      canvas.height = physicalDim;
      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: false,
        powerPreference: 'high-performance',
      });
      renderer.setSize(physicalDim, physicalDim);
      const gl = renderer.getContext();

      // Precision fixture camera with near 400m and far 14000m.
      const camera = new THREE.PerspectiveCamera(60, 1, 400, 14000);

      // The selected ray ends at the fixed world point. Raster depth is a separate stress control.
      const analyticDepthBuffer = new Float32Array(1);
      const analyticDepthTexture = new THREE.DataTexture(analyticDepthBuffer, 1, 1, THREE.RedFormat, THREE.FloatType);
      analyticDepthTexture.name = 'altitude.fixedWorld.depth';
      analyticDepthTexture.minFilter = THREE.NearestFilter;
      analyticDepthTexture.magFilter = THREE.NearestFilter;
      analyticDepthTexture.generateMipmaps = false;

      // Diagnostic render target for actual GPU endpoint and depth.
      const endpointTarget = new THREE.WebGLRenderTarget(31, 31, {
        type: THREE.FloatType,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        stencilBuffer: false,
        minFilter: THREE.NearestFilter,
        magFilter: THREE.NearestFilter,
        generateMipmaps: false,
      });

      // Read target for composer pass
      const readTarget = new THREE.WebGLRenderTarget(physicalDim, physicalDim, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
      });

      const fixedBeamRecord = {
        slot: 0,
        start: [0, 2000, -1500],
        axis: [0, -1, 0],
        lengthM: 3000,
        widthStartM: 50,
        widthEndM: 600,
        colorLinear: [0.62, 0.68, 0.74],
        seed: 0,
        intensity: 1,
        softness: 0.7,
        fadeStart: 0.7,
      };

      const pass = new SkyriverVolumeFogPass({
        camera,
        depthTexture: () => analyticDepthTexture,
        depthValid: () => true,
        beamView: () => ({
          searchlightCount: 1,
          read: (slot, out) => {
            const target = out || {};
            target.slot = slot;
            if (target.start) {
              target.start[0] = fixedBeamRecord.start[0];
              target.start[1] = fixedBeamRecord.start[1];
              target.start[2] = fixedBeamRecord.start[2];
            } else {
              target.start = [fixedBeamRecord.start[0], fixedBeamRecord.start[1], fixedBeamRecord.start[2]];
            }
            if (target.axis) {
              target.axis[0] = fixedBeamRecord.axis[0];
              target.axis[1] = fixedBeamRecord.axis[1];
              target.axis[2] = fixedBeamRecord.axis[2];
            } else {
              target.axis = [fixedBeamRecord.axis[0], fixedBeamRecord.axis[1], fixedBeamRecord.axis[2]];
            }
            target.lengthM = fixedBeamRecord.lengthM;
            target.widthStartM = fixedBeamRecord.widthStartM;
            target.widthEndM = fixedBeamRecord.widthEndM;
            if (target.colorLinear) {
              target.colorLinear[0] = fixedBeamRecord.colorLinear[0];
              target.colorLinear[1] = fixedBeamRecord.colorLinear[1];
              target.colorLinear[2] = fixedBeamRecord.colorLinear[2];
            } else {
              target.colorLinear = [fixedBeamRecord.colorLinear[0], fixedBeamRecord.colorLinear[1], fixedBeamRecord.colorLinear[2]];
            }
            target.seed = fixedBeamRecord.seed;
            target.intensity = fixedBeamRecord.intensity;
            target.softness = fixedBeamRecord.softness;
            target.fadeStart = fixedBeamRecord.fadeStart;
            return target;
          },
          setSearchlightQuadEnergy: () => {},
        }),
      });

      pass.setSize(physicalDim, physicalDim);

      const bindings = pass.componentBindings();
      const origRaymarchFrag = bindings.raymarch.fragmentShader;

      // Make the diagnostic fragment shader from the production preamble.
      const stepsMarker = '  float steps =';
      const stepsIndex = origRaymarchFrag.indexOf(stepsMarker);
      if (stepsIndex === -1) {
        throw new Error('LAB_ALTITUDE_FOG_STEPS_MARKER_NOT_FOUND');
      }
      const endpointFragmentShader = origRaymarchFrag.slice(0, stepsIndex)
        + '  gl_FragColor = vec4(uCameraPosition + worldDir * rayLength, depth01);\n}';

      // Make the material and quad for the endpoint diagnostic.
      const endpointMaterial = new THREE.ShaderMaterial({
        name: 'skyriver.volume.endpointDiagnostic',
        vertexShader: bindings.raymarch.vertexShader,
        fragmentShader: endpointFragmentShader,
        uniforms: bindings.raymarch.uniforms,
        defines: { ...bindings.raymarch.defines },
        depthTest: false,
        depthWrite: false,
        transparent: false,
        blending: THREE.NoBlending,
      });
      const endpointQuad = new FullScreenQuad(endpointMaterial);

      // Mutate shader fragment source if mutation requested.
      let executedRaymarchFrag = origRaymarchFrag;
      let mutationReplacements = 0;
      let mutationChanged = false;

      const jitterRegex = /float\s+jitter\s*=\s*[^;]+;/g;
      const coneJitterRegex = /float\s+coneJitter\s*=\s*[^;]+;/g;

      function isInsideReferenceBlock(source, index) {
        const preceding = source.slice(0, index);
        const match = preceding.match(/#(?:ifdef\s+REFERENCE_MODE|if\s+defined\s*\(\s*REFERENCE_MODE\s*\)|if\s+REFERENCE_MODE|if\s+VOL_MAX_STEPS\s*>\s*\d+)[^]*$/);
        if (!match) return false;
        const block = match[0];
        const hasElse = /#(?:else|elif)/.test(block);
        const hasEndif = /#endif/.test(block);
        return !hasElse && !hasEndif;
      }

      function preserveHealthyConePhase(source) {
        const healthy = [...origRaymarchFrag.matchAll(jitterRegex)]
          .find(match => !isInsideReferenceBlock(origRaymarchFrag, match.index));
        if (!healthy) throw Error('LAB_ALTITUDE_FOG_NORMAL_PHASE_ABSENT');
        const expression = healthy[0].replace(/^float\s+jitter\s*=\s*/, '').replace(/;$/, '');
        return source.replace(coneJitterRegex, (match, offset, str) => {
          if (isInsideReferenceBlock(str, offset) || !/^float\s+coneJitter\s*=\s*jitter\s*;/.test(match)) return match;
          mutationReplacements += 1;
          return `float coneJitter = ${expression};`;
        });
      }

      if (cfg.mutation === 'screen-noise') {
        executedRaymarchFrag = preserveHealthyConePhase(executedRaymarchFrag);
        executedRaymarchFrag = executedRaymarchFrag.replace(jitterRegex, (match, offset, str) => {
          if (isInsideReferenceBlock(str, offset)) return match;
          mutationReplacements += 1;
          return 'float jitter = fract( tile * ( 255.0 / 256.0 ) + ( 0.5 / 256.0 ) );';
        });
        mutationChanged = executedRaymarchFrag !== origRaymarchFrag;
        pass.componentBindings().raymarch.fragmentShader = executedRaymarchFrag;
        pass.componentBindings().raymarch.needsUpdate = true;
      } else if (cfg.mutation === 'temporal-phase') {
        executedRaymarchFrag = preserveHealthyConePhase(executedRaymarchFrag);
        executedRaymarchFrag = executedRaymarchFrag.replace(jitterRegex, (match, offset, str) => {
          if (isInsideReferenceBlock(str, offset)) return match;
          mutationReplacements += 1;
          return 'float jitter = fract( tile * ( 255.0 / 256.0 ) + ( 0.5 / 256.0 ) + uJitterPhase / JITTER_PHASES );';
        });
        mutationChanged = executedRaymarchFrag !== origRaymarchFrag;
        pass.componentBindings().raymarch.fragmentShader = executedRaymarchFrag;
        pass.componentBindings().raymarch.needsUpdate = true;
      } else if (cfg.mutation === 'cone-noise') {
        executedRaymarchFrag = executedRaymarchFrag.replace(coneJitterRegex, (match, offset, str) => {
          if (isInsideReferenceBlock(str, offset)) return match;
          mutationReplacements += 1;
          return 'float coneJitter = tile * ( 255.0 / 256.0 ) + ( 0.5 / 256.0 );';
        });
        mutationChanged = executedRaymarchFrag !== origRaymarchFrag;
        pass.componentBindings().raymarch.fragmentShader = executedRaymarchFrag;
        pass.componentBindings().raymarch.needsUpdate = true;
      } else if (cfg.mutation === 'zero-fog') {
        const lastIdx = executedRaymarchFrag.lastIndexOf('gl_FragColor');
        if (lastIdx >= 0) {
          const semi = executedRaymarchFrag.indexOf(';', lastIdx);
          executedRaymarchFrag = executedRaymarchFrag.slice(0, lastIdx)
            + 'gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 )'
            + executedRaymarchFrag.slice(semi);
          mutationReplacements = 1;
        }
        mutationChanged = executedRaymarchFrag !== origRaymarchFrag;
        pass.componentBindings().raymarch.fragmentShader = executedRaymarchFrag;
        pass.componentBindings().raymarch.needsUpdate = true;
      }

      if (cfg.mutation !== 'none') {
        if (mutationReplacements === 0) {
          throw new Error(`MUTATION_FAILED: No jitter declarations matched for mode ${cfg.mutation}`);
        }
        if (!mutationChanged) {
          throw new Error(`MUTATION_FAILED: Shader source bytes unchanged for mode ${cfg.mutation}`);
        }
      }

      // Constant nonzero station light source
      const selectedLight = {
        source: {
          kind: 'station',
          id: 'altitude-fixed-light-0',
          sourceId: 'fixed-source-0',
          ordinal: 0,
          role: 'station',
          districtId: 0,
          position: [0, 100, -200],
          emission: [1.0, 0.8, 0.6],
          legacyEmission: [1.0, 0.8, 0.6],
          peakLuminance: 1.0,
          litAreaM2: 100,
          scatterRadiusM: 2.82,
        },
        weight: 1.0,
        score: 1.0,
        distanceM: 200,
      };

      const shaderSources = {
        originalRaymarchFragment: origRaymarchFrag,
        executedRaymarchFragment: executedRaymarchFrag,
        endpointFragment: endpointFragmentShader,
        raymarchVertex: bindings.raymarch.vertexShader,
        bilateralFragment: bindings.bilateral.fragmentShader,
        bilateralVertex: bindings.bilateral.vertexShader,
        fingerprint: skyriverShaderFingerprint(executedRaymarchFrag),
        mutationReplacements,
        mutationChanged,
      };

      const endpointBuf = new Float32Array(4);

      function computeRayPlaneHit(cam, targetPoint, uv) {
        const ndcX = uv[0] * 2 - 1;
        const ndcY = uv[1] * 2 - 1;
        const viewPt = new THREE.Vector4(ndcX, ndcY, -1, 1).applyMatrix4(cam.projectionMatrixInverse);
        const viewDir = new THREE.Vector3(viewPt.x / viewPt.w, viewPt.y / viewPt.w, viewPt.z / viewPt.w).normalize();
        const worldDir = viewDir.clone().applyQuaternion(cam.quaternion).normalize();

        if (Math.abs(worldDir.z) < 1e-7) return { hit: null, errorM: Infinity };
        const rayT = (targetPoint[2] - cam.position.z) / worldDir.z;
        const hit = cam.position.clone().add(worldDir.clone().multiplyScalar(rayT));
        const targetVec = new THREE.Vector3(...targetPoint);
        const errorM = hit.distanceTo(targetVec);
        return { hit, errorM };
      }

      function renderFrame(options) {
        const {
          frameIndex,
          altitudeY,
          targetPoint,
          wallDeltaS,
          pinPhase0,
          mode, // 'locked' | 'screen'
          volumeWidth,
          volumeHeight,
        } = options;

        const simTimeS = frameIndex / 60;
        camera.position.set(0, altitudeY, 0);

        let ordinaryUv = [0.5, 0.5];
        let alignedUv = [0.5, 0.5];
        let sampledPixel = [Math.floor((volumeWidth - 1) / 2), Math.floor((volumeHeight - 1) / 2)];
        let worldHitErrorM = 0;

        if (mode === 'screen') {
          // Camera fixed looking along world -Z
          camera.quaternion.set(0, 0, 0, 1);
          camera.updateMatrixWorld(true);
          camera.updateProjectionMatrix();

          const targetVec = new THREE.Vector3(...targetPoint);
          const pNdc = targetVec.clone().applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
          ordinaryUv = [(pNdc.x + 1) / 2, (pNdc.y + 1) / 2];

          const texelX = Math.min(volumeWidth - 1, Math.max(0, Math.floor(ordinaryUv[0] * volumeWidth)));
          const texelY = Math.min(volumeHeight - 1, Math.max(0, Math.floor(ordinaryUv[1] * volumeHeight)));
          sampledPixel = [texelX, texelY];

          const desiredUv = [(texelX + 0.5) / volumeWidth, (texelY + 0.5) / volumeHeight];
          const desiredNdcX = desiredUv[0] * 2 - 1;
          const desiredNdcY = desiredUv[1] * 2 - 1;

          // Subpixel projection shift: m[8] += projectedNdcX - desiredTexelNdcX, m[9] similarly
          const m = camera.projectionMatrix.elements;
          m[8] += pNdc.x - desiredNdcX;
          m[9] += pNdc.y - desiredNdcY;
          camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

          const pNdcAligned = targetVec.clone().applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
          alignedUv = [(pNdcAligned.x + 1) / 2, (pNdcAligned.y + 1) / 2];

          // Compute ray intersection with plane z = targetPoint[2] using exact unprojection
          const hitRes = computeRayPlaneHit(camera, targetPoint, desiredUv);
          worldHitErrorM = hitRes.errorM;
        } else {
          // Locked target: camera looks at targetPoint
          camera.lookAt(targetPoint[0], targetPoint[1], targetPoint[2]);
          camera.updateMatrixWorld(true);
          camera.updateProjectionMatrix();

          // Center texel of odd volume width/height lands at exact UV 0.5
          ordinaryUv = [0.5, 0.5];
          alignedUv = [0.5, 0.5];
          sampledPixel = [(volumeWidth - 1) / 2, (volumeHeight - 1) / 2];

          // Compute ray intersection with plane z = targetPoint[2] using same formula
          const hitRes = computeRayPlaneHit(camera, targetPoint, alignedUv);
          worldHitErrorM = hitRes.errorM;
        }

        const targetInView = new THREE.Vector3(...targetPoint).applyMatrix4(camera.matrixWorldInverse);
        const viewDepth = -targetInView.z;
        analyticDepthBuffer[0] = (camera.far - camera.near * camera.far / viewDepth) / (camera.far - camera.near);
        analyticDepthTexture.needsUpdate = true;
        const analyticDepthSample = analyticDepthBuffer[0];

        pass.update({
          wallDeltaS: wallDeltaS !== undefined ? wallDeltaS : 1 / 60,
          selected: [selectedLight],
          district: SKYRIVER_NEUTRAL_FOG_PROFILE,
          districtColourAllowed: true,
        });

        if (pinPhase0) {
          pass.jitterPhase = 0;
        }

        // Clear composer buffer so composited fog never accumulates across draws
        renderer.setRenderTarget(readTarget);
        renderer.clear(true, true, true);

        pass.render(renderer, readTarget, readTarget);

        const histTarget = pass.componentBindings().historyRead;
        renderer.setRenderTarget(histTarget);

        const fullHistoryRaster = new Float32Array(volumeWidth * volumeHeight * 4);
        gl.readPixels(0, 0, volumeWidth, volumeHeight, gl.RGBA, gl.FLOAT, fullHistoryRaster);

        const pIdx = (sampledPixel[1] * volumeWidth + sampledPixel[0]) * 4;
        const s = [fullHistoryRaster[pIdx], fullHistoryRaster[pIdx + 1], fullHistoryRaster[pIdx + 2]];
        const t = fullHistoryRaster[pIdx + 3];
        const absorption = 1.0 - t;
        const luma = 0.2126 * s[0] + 0.7152 * s[1] + 0.0722 * s[2];
        const stats = pass.stats();

        // Render the diagnostic pass into RGBA32F target at native volume size.
        if (endpointTarget.width !== volumeWidth || endpointTarget.height !== volumeHeight) {
          endpointTarget.setSize(volumeWidth, volumeHeight);
        }
        if (JSON.stringify(endpointMaterial.defines) !== JSON.stringify(bindings.raymarch.defines)) {
          endpointMaterial.defines = { ...bindings.raymarch.defines };
          endpointMaterial.needsUpdate = true;
        }
        renderer.setRenderTarget(endpointTarget);
        endpointQuad.render(renderer);

        // Read selected native pixel RGBA via gl.FLOAT: RGB actual GPU endpoint, A actual depth01.
        gl.readPixels(sampledPixel[0], sampledPixel[1], 1, 1, gl.RGBA, gl.FLOAT, endpointBuf);
        const gpuWorldEndpoint = [endpointBuf[0], endpointBuf[1], endpointBuf[2]];
        const depthSample = endpointBuf[3];
        const gpuTargetVec = new THREE.Vector3(...targetPoint);
        const gpuEndpointVec = new THREE.Vector3(...gpuWorldEndpoint);
        const gpuWorldHitErrorM = gpuEndpointVec.distanceTo(gpuTargetVec);

        const raymarchUniforms = pass.componentBindings().raymarch.uniforms;
        const uLightCount = Number(raymarchUniforms.uLightCount.value) || 0;
        const uLightColors = raymarchUniforms.uLightColor.value;
        let uploadedLightEnergy = 0;
        for (let i = 0; i < uLightCount; i += 1) {
          const c = uLightColors[i];
          if (c) uploadedLightEnergy += (c.x + c.y + c.z) * c.w;
        }

        return {
          frameRecord: {
            frameIndex,
            simTimeS,
            altitudeY,
            cameraNearM: camera.near,
            cameraFarM: camera.far,
            gpuCameraRange: raymarchUniforms.uCameraRange.value.toArray(),
            cameraPosition: camera.position.toArray(),
            quaternion: camera.quaternion.toArray(),
            projectionMatrix: Array.from(camera.projectionMatrix.elements),
            worldTarget: targetPoint,
            sampledPixel,
            sampledUv: alignedUv,
            ordinaryUv,
            worldHitErrorM,
            gpuWorldEndpoint,
            gpuWorldHitErrorM,
            gpuDepthSample: depthSample,
            analyticDepthSample,
            depthSample,
            scatter: s,
            transmittance: t,
            absorption,
            scatterLuma: luma,
            historyResets: stats.historyResets,
            lastHistoryReset: stats.lastHistoryReset,
            lastWallDeltaS: stats.lastWallDeltaS,
            selectedCount: stats.selectedCount,
            activeSearchlights: stats.activeSearchlights,
            uploadedSearchlightCount: Number(raymarchUniforms.uSearchlightCount.value),
            uploadedSearchlightEnergy: raymarchUniforms.uSearchlightColor.value.slice(0, stats.activeSearchlights)
              .reduce((sum, c) => sum + (c.x + c.y + c.z) * c.w, 0),
            volumeSize: [stats.volumeSize.width, stats.volumeSize.height],
            uploadedLightCount: uLightCount,
            uploadedLightEnergy,
            jitterPhase: stats.jitterPhase,
          },
          fullHistoryRaster,
        };
      }

      const runs = {};
      const worstPairs = {};

      for (const tierId of cfg.tiers) {
        const profile = SKYRIVER_VOLUME_PROFILES[tierId];
        pass.setProfile(profile, profile.steps);
        const volumeW = profile.spatialScale === 0.5 ? 31 : 15;
        const volumeH = volumeW;

        const deckTarget = [0, 50, -500];
        const screenTarget = [0, 1100, -3000];

        // 1. Ascent Sweep (100 -> 2000m)
        const ascentFrames = [];
        let frameIdx = 0;
        let worstAscentPair = {
          maxDelta: -1,
          deltaS: 0,
          deltaA: 0,
          frameA: null,
          frameB: null,
          rasterA: null,
          rasterB: null,
          dimensions: [volumeW, volumeH],
        };
        let prevRaster = null;

        for (let y = cfg.altitudeStart; y <= cfg.altitudeEnd; y += cfg.stepM) {
          const { frameRecord, fullHistoryRaster } = renderFrame({
            frameIndex: frameIdx,
            altitudeY: y,
            targetPoint: deckTarget,
            wallDeltaS: 1 / 60,
            pinPhase0: false,
            mode: 'locked',
            volumeWidth: volumeW,
            volumeHeight: volumeH,
          });

          if (ascentFrames.length > 0) {
            const prevFrame = ascentFrames[ascentFrames.length - 1];
            const sDelta = Math.max(
              Math.abs(frameRecord.scatter[0] - prevFrame.scatter[0]),
              Math.abs(frameRecord.scatter[1] - prevFrame.scatter[1]),
              Math.abs(frameRecord.scatter[2] - prevFrame.scatter[2]),
            );
            const aDelta = Math.abs(frameRecord.absorption - prevFrame.absorption);
            const delta = Math.max(sDelta, aDelta);

            if (delta > worstAscentPair.maxDelta) {
              worstAscentPair = {
                maxDelta: delta,
                deltaS: sDelta,
                deltaA: aDelta,
                frameA: { ...prevFrame },
                frameB: { ...frameRecord },
                rasterA: Array.from(prevRaster),
                rasterB: Array.from(fullHistoryRaster),
                dimensions: [volumeW, volumeH],
              };
            }
          }

          prevRaster = fullHistoryRaster;
          ascentFrames.push(frameRecord);
          frameIdx += 1;
        }

        worstPairs[tierId] = worstAscentPair;

        // 2. Converse Descent Sweep (2000 -> 100m)
        const descentFrames = [];
        frameIdx = 0;
        for (let y = cfg.altitudeEnd; y >= cfg.altitudeStart; y -= cfg.stepM) {
          const { frameRecord } = renderFrame({
            frameIndex: frameIdx,
            altitudeY: y,
            targetPoint: deckTarget,
            wallDeltaS: 1 / 60,
            pinPhase0: false,
            mode: 'locked',
            volumeWidth: volumeW,
            volumeHeight: volumeH,
          });
          descentFrames.push(frameRecord);
          frameIdx += 1;
        }

        // 3. Warmup Hold (at least 120 frames)
        const warmupHoldFrames = [];
        for (let i = 0; i < cfg.warmupFrames; i += 1) {
          const { frameRecord } = renderFrame({
            frameIndex: i,
            altitudeY: cfg.holdAltitude,
            targetPoint: deckTarget,
            wallDeltaS: 1 / 60,
            pinPhase0: false,
            mode: 'locked',
            volumeWidth: volumeW,
            volumeHeight: volumeH,
          });
          warmupHoldFrames.push(frameRecord);
        }

        // 4. Measured Hold (120 frames following warmup)
        const measuredHoldFrames = [];
        for (let i = 0; i < cfg.holdFrames; i += 1) {
          const { frameRecord } = renderFrame({
            frameIndex: cfg.warmupFrames + i,
            altitudeY: cfg.holdAltitude,
            targetPoint: deckTarget,
            wallDeltaS: 1 / 60,
            pinPhase0: false,
            mode: 'locked',
            volumeWidth: volumeW,
            volumeHeight: volumeH,
          });
          measuredHoldFrames.push(frameRecord);
        }

        // 5. Frozen Phase Diagnostic Sweep
        const frozenFrames = [];
        frameIdx = 0;
        for (let y = cfg.altitudeStart; y <= cfg.altitudeEnd; y += cfg.stepM) {
          const { frameRecord } = renderFrame({
            frameIndex: frameIdx,
            altitudeY: y,
            targetPoint: deckTarget,
            wallDeltaS: 1 / 60,
            pinPhase0: true,
            mode: 'locked',
            volumeWidth: volumeW,
            volumeHeight: volumeH,
          });
          frozenFrames.push(frameRecord);
          frameIdx += 1;
        }

        // 6. Screen Ascent Sweep (fixed camera quaternion identity, target [0, 1100, -3000])
        const screenAscentFrames = [];
        frameIdx = 0;
        for (let y = cfg.altitudeStart; y <= cfg.altitudeEnd; y += cfg.stepM) {
          const { frameRecord } = renderFrame({
            frameIndex: frameIdx,
            altitudeY: y,
            targetPoint: screenTarget,
            wallDeltaS: 1 / 60,
            pinPhase0: true,
            mode: 'screen',
            volumeWidth: volumeW,
            volumeHeight: volumeH,
          });
          screenAscentFrames.push(frameRecord);
          frameIdx += 1;
        }

        // 7. Screen Descent Sweep
        const screenDescentFrames = [];
        frameIdx = 0;
        for (let y = cfg.altitudeEnd; y >= cfg.altitudeStart; y -= cfg.stepM) {
          const { frameRecord } = renderFrame({
            frameIndex: frameIdx,
            altitudeY: y,
            targetPoint: screenTarget,
            wallDeltaS: 1 / 60,
            pinPhase0: true,
            mode: 'screen',
            volumeWidth: volumeW,
            volumeHeight: volumeH,
          });
          screenDescentFrames.push(frameRecord);
          frameIdx += 1;
        }

        runs[tierId] = {
          tier: tierId,
          steps: profile.steps,
          volumeSize: [volumeW, volumeH],
          ascent: ascentFrames,
          descent: descentFrames,
          warmupHold: warmupHoldFrames,
          hold: measuredHoldFrames,
          frozen: frozenFrames,
          screenAscent: screenAscentFrames,
          screenDescent: screenDescentFrames,
        };
      }

      const spatialControls = {};
      const beamControls = {};
      for (const tierId of cfg.tiers) {
        const probeProfile = SKYRIVER_VOLUME_PROFILES[tierId];
        pass.setProfile(probeProfile, probeProfile.steps);
        const probeW = probeProfile.spatialScale === 0.5 ? 31 : 15;
        pass.resetHistory('first-frame');
        const { frameRecord: spatialFrame, fullHistoryRaster: sampleGrid } = renderFrame({
          frameIndex: 0,
          altitudeY: 500,
          targetPoint: [0, 50, -500],
          wallDeltaS: 1 / 60,
          pinPhase0: false,
          mode: 'locked',
          volumeWidth: probeW,
          volumeHeight: probeW,
        });
        const seenValues = new Set();
        for (let i = 0; i < probeW * probeW; i += 1) {
          seenValues.add(sampleGrid[i * 4 + 3].toFixed(5));
        }
        spatialControls[tierId] = { frame: spatialFrame, dimensions: [probeW, probeW],
          raster: Array.from(sampleGrid), distinctSamples: seenValues.size };
        const controlPose = { frameIndex: 0, altitudeY: 800, targetPoint: [0, 1100, -3000],
          wallDeltaS: 1 / 60, pinPhase0: true, mode: 'screen', volumeWidth: probeW, volumeHeight: probeW };
        pass.resetHistory('first-frame');
        const withBeam = renderFrame(controlPose).frameRecord;
        fixedBeamRecord.intensity = 0;
        pass.resetHistory('first-frame');
        const withoutBeam = renderFrame(controlPose).frameRecord;
        fixedBeamRecord.intensity = 1;
        beamControls[tierId] = { withBeam, withoutBeam };
      }
      const primaryTier = cfg.tiers[0];
      const beamControl = beamControls[primaryTier];
      const spatialSignalDistinctSamples = spatialControls[primaryTier].distinctSamples;
      const glError = gl.getError();

      return {
        runs,
        worstPairs,
        beamControl,
        shaderSources,
        spatialSignalDistinctSamples,
        spatialControls,
        beamControls,
        glError,
        noiseSha256: pass.stats().noiseSha256,
      };
    }, config);

    // Render diff strip PNGs in browser page
    const pngStrips = {};
    for (const tierId of config.tiers) {
      const runData = rawData.runs[tierId];
      const worstPair = rawData.worstPairs[tierId];

      const dataUrl = await page.evaluate(({ ascentFrames, worst, tier, popBound }) => {
        const canvas = document.createElement('canvas');
        const count = ascentFrames.length;
        const width = 1920;
        const height = 300;
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');

        // Background
        ctx.fillStyle = '#090d16';
        ctx.fillRect(0, 0, width, height);

        // Header
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`ALTITUDE FOG POP DETECTOR - TIER: ${tier.toUpperCase()} ASCENT (100m -> 2000m, 1m/frame)`, 16, 20);

        const left = 16;
        const traceW = Math.min(1480, count);
        const swatchY = 32;
        const swatchH = 28;

        const deltaY = 66;
        const deltaH = 100;
        const maxDeltaDisplay = 0.12;

        let maxDelta = 0;
        let popCount = 0;

        // Trace and swatches
        for (let i = 0; i < count; i += 1) {
          const curr = ascentFrames[i];
          const x = left + Math.floor((i / count) * traceW);

          // Fog signal visualization swatch
          const sR = Math.min(255, Math.floor(curr.scatter[0] * 35000));
          const sG = Math.min(255, Math.floor(curr.scatter[1] * 35000));
          const sB = Math.min(255, Math.floor(curr.scatter[2] * 35000));
          ctx.fillStyle = `rgb(${sR}, ${sG}, ${sB})`;
          ctx.fillRect(x, swatchY, 1, swatchH);

          if (i > 0) {
            const prev = ascentFrames[i - 1];
            const sDelta = Math.max(
              Math.abs(curr.scatter[0] - prev.scatter[0]),
              Math.abs(curr.scatter[1] - prev.scatter[1]),
              Math.abs(curr.scatter[2] - prev.scatter[2]),
            );
            const aDelta = Math.abs(curr.absorption - prev.absorption);
            const d = Math.max(sDelta, aDelta);
            if (d > maxDelta) maxDelta = d;
            const isPop = d > popBound;
            if (isPop) popCount += 1;

            const barH = Math.min(deltaH, Math.max(1, (d / maxDeltaDisplay) * deltaH));
            ctx.fillStyle = isPop ? '#f43f5e' : '#38bdf8';
            ctx.fillRect(x, deltaY + deltaH - barH, 1, barH);

            if (isPop) {
              ctx.fillStyle = '#f43f5e';
              ctx.fillRect(x, deltaY + deltaH + 3, 1, 10);
            }
          }
        }

        ctx.fillStyle = '#cbd5e1';
        ctx.font = '9px monospace';
        ctx.fillText('FOG SIGNAL SWATCH (SIGNAL VISUALIZATION)', left + 8, swatchY + 18);

        // Threshold line
        const threshY = deltaY + deltaH - (popBound / maxDeltaDisplay) * deltaH;
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(left, threshY);
        ctx.lineTo(left + traceW, threshY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#eab308';
        ctx.fillText(`POP BOUND: ${popBound.toFixed(3)}`, left + traceW + 8, threshY + 3);

        // Altitude ticks
        ctx.fillStyle = '#64748b';
        ctx.font = '9px monospace';
        for (const alt of [100, 500, 1000, 1500, 2000]) {
          const x = left + Math.floor(((alt - 100) / (count - 1)) * traceW);
          ctx.fillRect(x, deltaY + deltaH + 16, 1, 5);
          ctx.fillText(`${alt}m`, x - 10, deltaY + deltaH + 32);
        }

        // Draw actual historyRead raster tiles at worst adjacent pair
        if (worst && worst.rasterA && worst.rasterB) {
          const tileLeft = 1540;
          const tileY = 40;
          const [dimW, dimH] = worst.dimensions;
          const scale = dimW === 31 ? 3 : 6;
          const scaledW = dimW * scale;
          const scaledH = dimH * scale;

          ctx.fillStyle = '#f8fafc';
          ctx.font = 'bold 10px monospace';
          ctx.fillText(`WORST PAIR RAW HISTORY TARGET (${dimW}x${dimH})`, tileLeft, 22);

          ctx.fillStyle = '#94a3b8';
          ctx.font = '9px monospace';
          ctx.fillText(`A: ${worst.frameA.altitudeY}m (p=${worst.frameA.jitterPhase}) vs B: ${worst.frameB.altitudeY}m (p=${worst.frameB.jitterPhase}) | Delta: ${worst.maxDelta.toFixed(6)}`, tileLeft, 34);

          // Fixed exposure visualization on fixed background 0.2
          const bg = 0.2;
          const exposure = 400;

          // Tile A
          const imgA = ctx.createImageData(dimW, dimH);
          for (let p = 0; p < dimW * dimH; p += 1) {
            const sR = worst.rasterA[p * 4];
            const sG = worst.rasterA[p * 4 + 1];
            const sB = worst.rasterA[p * 4 + 2];
            const t = worst.rasterA[p * 4 + 3];
            imgA.data[p * 4] = Math.min(255, Math.floor((sR + t * bg) * exposure));
            imgA.data[p * 4 + 1] = Math.min(255, Math.floor((sG + t * bg) * exposure));
            imgA.data[p * 4 + 2] = Math.min(255, Math.floor((sB + t * bg) * exposure));
            imgA.data[p * 4 + 3] = 255;
          }
          const offA = document.createElement('canvas');
          offA.width = dimW; offA.height = dimH;
          offA.getContext('2d').putImageData(imgA, 0, 0);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(offA, tileLeft, tileY, scaledW, scaledH);

          // Tile B
          const imgB = ctx.createImageData(dimW, dimH);
          for (let p = 0; p < dimW * dimH; p += 1) {
            const sR = worst.rasterB[p * 4];
            const sG = worst.rasterB[p * 4 + 1];
            const sB = worst.rasterB[p * 4 + 2];
            const t = worst.rasterB[p * 4 + 3];
            imgB.data[p * 4] = Math.min(255, Math.floor((sR + t * bg) * exposure));
            imgB.data[p * 4 + 1] = Math.min(255, Math.floor((sG + t * bg) * exposure));
            imgB.data[p * 4 + 2] = Math.min(255, Math.floor((sB + t * bg) * exposure));
            imgB.data[p * 4 + 3] = 255;
          }
          const offB = document.createElement('canvas');
          offB.width = dimW; offB.height = dimH;
          offB.getContext('2d').putImageData(imgB, 0, 0);
          ctx.drawImage(offB, tileLeft + scaledW + 12, tileY, scaledW, scaledH);

          // Tile Diff (|B - A| * 10)
          const imgDiff = ctx.createImageData(dimW, dimH);
          for (let p = 0; p < dimW * dimH; p += 1) {
            const diffS = Math.abs(worst.rasterB[p * 4] - worst.rasterA[p * 4]);
            const diffT = Math.abs(worst.rasterB[p * 4 + 3] - worst.rasterA[p * 4 + 3]);
            const diffVal = Math.max(diffS, diffT);
            imgDiff.data[p * 4] = Math.min(255, Math.floor(diffVal * 2550));
            imgDiff.data[p * 4 + 1] = Math.min(255, Math.floor(diffVal * 500));
            imgDiff.data[p * 4 + 2] = Math.min(255, Math.floor(diffVal * 1200));
            imgDiff.data[p * 4 + 3] = 255;
          }
          const offDiff = document.createElement('canvas');
          offDiff.width = dimW; offDiff.height = dimH;
          offDiff.getContext('2d').putImageData(imgDiff, 0, 0);
          ctx.drawImage(offDiff, tileLeft + (scaledW + 12) * 2, tileY, scaledW, scaledH);

          ctx.fillStyle = '#64748b';
          ctx.font = '8px monospace';
          ctx.fillText(`Raw historyRead buffer (${dimW}x${dimH}, fixed bg 0.20 visualization + |diff|x10)`, tileLeft, tileY + scaledH + 14);
        }

        // Summary footer
        ctx.fillStyle = popCount > 0 ? '#fda4af' : '#86efac';
        ctx.font = 'bold 11px monospace';
        ctx.fillText(
          `MAX ADJACENT DELTA: ${maxDelta.toFixed(6)} | POPS (>0.005): ${popCount} / ${count - 1} FRAMES | GATE: ${popCount > 0 ? 'RED' : 'GREEN'}`,
          16,
          height - 12,
        );

        return canvas.toDataURL('image/png');
      }, {
        ascentFrames: runData.ascent,
        worst: worstPair,
        tier: tierId,
        popBound: POP_SIGNAL_BOUND,
      });

      pngStrips[tierId] = Buffer.from(dataUrl.split(',')[1], 'base64');
    }

    return { rawData, pngStrips, pageErrors };
  } finally {
    await browser.close();
  }
}

function computeAdjacentDeltas(frames) {
  const sDeltas = [];
  const aDeltas = [];
  const signalDeltas = [];
  const pops = [];

  let tileCrossings = 0;
  let lastTexel = null;

  for (let i = 1; i < frames.length; i += 1) {
    const curr = frames[i];
    const prev = frames[i - 1];

    if (curr.sampledPixel) {
      if (lastTexel !== null && (curr.sampledPixel[0] !== lastTexel[0] || curr.sampledPixel[1] !== lastTexel[1])) {
        tileCrossings += 1;
      }
      lastTexel = curr.sampledPixel;
    }

    const sRgbDelta = Math.max(
      Math.abs(curr.scatter[0] - prev.scatter[0]),
      Math.abs(curr.scatter[1] - prev.scatter[1]),
      Math.abs(curr.scatter[2] - prev.scatter[2]),
    );
    const absorptionDelta = Math.abs(curr.absorption - prev.absorption);
    const signalDelta = Math.max(sRgbDelta, absorptionDelta);

    sDeltas.push(sRgbDelta);
    aDeltas.push(absorptionDelta);
    signalDeltas.push(signalDelta);

    if (signalDelta > POP_SIGNAL_BOUND) {
      pops.push({
        frameIndex: curr.frameIndex,
        altitudeY: curr.altitudeY,
        signalDelta,
        sRgbDelta,
        absorptionDelta,
        prevPhase: prev.jitterPhase,
        currPhase: curr.jitterPhase,
        sampledPixel: curr.sampledPixel,
      });
    }
  }

  const sortedSignal = [...signalDeltas].sort((a, b) => a - b);
  const sortedS = [...sDeltas].sort((a, b) => a - b);
  const sortedA = [...aDeltas].sort((a, b) => a - b);
  const p95Index = Math.floor(sortedSignal.length * 0.95);

  const meanScatterLuma = frames.reduce((acc, f) => acc + f.scatterLuma, 0) / frames.length;
  const meanAbsorption = frames.reduce((acc, f) => acc + f.absorption, 0) / frames.length;

  return {
    totalFrames: frames.length,
    popCount: pops.length,
    maxSignalDelta: sortedSignal[sortedSignal.length - 1] || 0,
    p95SignalDelta: sortedSignal[p95Index] || 0,
    maxSRgbDelta: sortedS[sortedS.length - 1] || 0,
    p95SRgbDelta: sortedS[p95Index] || 0,
    maxAbsorptionDelta: sortedA[sortedA.length - 1] || 0,
    p95AbsorptionDelta: sortedA[p95Index] || 0,
    meanScatterLuma,
    meanAbsorption,
    tileCrossings,
    samplePops: pops.slice(0, 10),
  };
}

function computeHoldMetrics(frames) {
  let maxDriftS = 0;
  let maxDriftA = 0;
  let maxDriftSignal = 0;
  let maxAdjacentDriftSignal = 0;

  for (let i = 1; i < frames.length; i += 1) {
    const curr = frames[i];
    const prev = frames[0];
    const sDelta = Math.max(
      Math.abs(curr.scatter[0] - prev.scatter[0]),
      Math.abs(curr.scatter[1] - prev.scatter[1]),
      Math.abs(curr.scatter[2] - prev.scatter[2]),
    );
    const aDelta = Math.abs(curr.absorption - prev.absorption);
    const signalDelta = Math.max(sDelta, aDelta);
    const adjacent = frames[i - 1];
    maxAdjacentDriftSignal = Math.max(maxAdjacentDriftSignal,
      ...curr.scatter.map((value, channel) => Math.abs(value - adjacent.scatter[channel])),
      Math.abs(curr.absorption - adjacent.absorption));

    if (sDelta > maxDriftS) maxDriftS = sDelta;
    if (aDelta > maxDriftA) maxDriftA = aDelta;
    if (signalDelta > maxDriftSignal) maxDriftSignal = signalDelta;
  }

  return {
    totalHoldFrames: frames.length,
    maxDriftS,
    maxDriftA,
    maxDriftSignal,
    maxAdjacentDriftSignal,
    passedBound: maxDriftSignal <= HOLD_DRIFT_BOUND,
  };
}

function generateHtmlReport(report) {
  const formatNum = (n, dec = 6) => Number(n).toFixed(dec);

  const tierSections = report.tiers.map((tier) => {
    const data = report.results[tier];
    return `
      <section class="tier-card">
        <h2>Tier: ${tier.toUpperCase()} (${data.steps} Steps, Volume Size: ${data.volumeSize.join('x')})</h2>

        <h3>Diff Strip and Raw History Rasters</h3>
        <p class="caption">Top: Fog signal visualization swatch. Middle: Adjacent delta trace. Right: Actual historyRead target raster tiles at worst adjacent pair with difference tile.</p>
        <img src="diff-strip-${tier}.png" alt="Diff strip for ${tier}" class="diff-strip-img" />

        <h3>Ascent, Descent, Screen, and Hold Metrics</h3>
        <table>
          <thead>
            <tr>
              <th>Assay</th>
              <th>Frames</th>
              <th>Max Signal Delta</th>
              <th>P95 Signal Delta</th>
              <th>Max S RGB Delta</th>
              <th>Max Absorption Delta</th>
              <th>Pops (&gt;${POP_SIGNAL_BOUND})</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Locked Ascent (100m -&gt; 2000m)</strong></td>
              <td>${data.ascent.totalFrames}</td>
              <td class="${data.ascent.maxSignalDelta > POP_SIGNAL_BOUND ? 'fail' : 'pass'}">${formatNum(data.ascent.maxSignalDelta)}</td>
              <td>${formatNum(data.ascent.p95SignalDelta)}</td>
              <td>${formatNum(data.ascent.maxSRgbDelta)}</td>
              <td>${formatNum(data.ascent.maxAbsorptionDelta)}</td>
              <td class="${data.ascent.popCount > 0 ? 'fail' : 'pass'}">${data.ascent.popCount}</td>
              <td><span class="badge ${data.ascent.popCount > 0 ? 'badge-fail' : 'badge-pass'}">${data.ascent.popCount > 0 ? 'RED' : 'GREEN'}</span></td>
            </tr>
            <tr>
              <td><strong>Locked Descent (2000m -&gt; 100m)</strong></td>
              <td>${data.descent.totalFrames}</td>
              <td class="${data.descent.maxSignalDelta > POP_SIGNAL_BOUND ? 'fail' : 'pass'}">${formatNum(data.descent.maxSignalDelta)}</td>
              <td>${formatNum(data.descent.p95SignalDelta)}</td>
              <td>${formatNum(data.descent.maxSRgbDelta)}</td>
              <td>${formatNum(data.descent.maxAbsorptionDelta)}</td>
              <td class="${data.descent.popCount > 0 ? 'fail' : 'pass'}">${data.descent.popCount}</td>
              <td><span class="badge ${data.descent.popCount > 0 ? 'badge-fail' : 'badge-pass'}">${data.descent.popCount > 0 ? 'RED' : 'GREEN'}</span></td>
            </tr>
            <tr>
              <td><strong>Screen Ascent (Subpixel Aligned)</strong></td>
              <td>${data.screenAscent.totalFrames}</td>
              <td class="${data.screenAscent.maxSignalDelta > POP_SIGNAL_BOUND ? 'fail' : 'pass'}">${formatNum(data.screenAscent.maxSignalDelta)}</td>
              <td>${formatNum(data.screenAscent.p95SignalDelta)}</td>
              <td>${formatNum(data.screenAscent.maxSRgbDelta)}</td>
              <td>${formatNum(data.screenAscent.maxAbsorptionDelta)}</td>
              <td class="${data.screenAscent.popCount > 0 ? 'fail' : 'pass'}">${data.screenAscent.popCount}</td>
              <td><span class="badge ${data.screenAscent.popCount > 0 ? 'badge-fail' : 'badge-pass'}">${data.screenAscent.popCount > 0 ? 'RED' : 'GREEN'}</span></td>
            </tr>
            <tr>
              <td><strong>Screen Descent (Subpixel Aligned)</strong></td>
              <td>${data.screenDescent.totalFrames}</td>
              <td class="${data.screenDescent.maxSignalDelta > POP_SIGNAL_BOUND ? 'fail' : 'pass'}">${formatNum(data.screenDescent.maxSignalDelta)}</td>
              <td>${formatNum(data.screenDescent.p95SignalDelta)}</td>
              <td>${formatNum(data.screenDescent.maxSRgbDelta)}</td>
              <td>${formatNum(data.screenDescent.maxAbsorptionDelta)}</td>
              <td class="${data.screenDescent.popCount > 0 ? 'fail' : 'pass'}">${data.screenDescent.popCount}</td>
              <td><span class="badge ${data.screenDescent.popCount > 0 ? 'badge-fail' : 'badge-pass'}">${data.screenDescent.popCount > 0 ? 'RED' : 'GREEN'}</span></td>
            </tr>
            <tr>
              <td><strong>Frozen-Phase Diagnostic</strong></td>
              <td>${data.frozen.totalFrames}</td>
              <td class="${data.frozen.maxSignalDelta > POP_SIGNAL_BOUND ? 'fail' : 'pass'}">${formatNum(data.frozen.maxSignalDelta)}</td>
              <td>${formatNum(data.frozen.p95SignalDelta)}</td>
              <td>${formatNum(data.frozen.maxSRgbDelta)}</td>
              <td>${formatNum(data.frozen.maxAbsorptionDelta)}</td>
              <td class="${data.frozen.popCount > 0 ? 'fail' : 'pass'}">${data.frozen.popCount}</td>
              <td><span class="badge ${data.frozen.popCount > 0 ? 'badge-fail' : 'badge-pass'}">${data.frozen.popCount > 0 ? 'RED' : 'CLEAN'}</span></td>
            </tr>
            <tr>
              <td><strong>Measured Hold (120 Post-Warmup)</strong></td>
              <td>${data.hold.totalHoldFrames}</td>
              <td class="${data.hold.maxDriftSignal > HOLD_DRIFT_BOUND ? 'fail' : 'pass'}">${formatNum(data.hold.maxDriftSignal)}</td>
              <td>-</td>
              <td>${formatNum(data.hold.maxDriftS)}</td>
              <td>${formatNum(data.hold.maxDriftA)}</td>
              <td>-</td>
              <td><span class="badge ${data.hold.passedBound ? 'badge-pass' : 'badge-fail'}">${data.hold.passedBound ? 'GREEN' : 'DRIFTING'}</span></td>
            </tr>
          </tbody>
        </table>
      </section>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Altitude Fog Pop Detector Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace; margin: 20px; background: #0b0f19; color: #f1f5f9; }
    h1, h2, h3 { color: #f8fafc; }
    h1 { border-bottom: 2px solid #334155; padding-bottom: 8px; font-size: 20px; }
    .meta-box { background: #1e293b; padding: 12px 16px; border-radius: 6px; margin-bottom: 16px; font-size: 12px; line-height: 1.5; }
    .tier-card { background: #131d2e; border: 1px solid #334155; border-radius: 6px; padding: 16px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0 16px 0; font-size: 12px; }
    th, td { padding: 6px 10px; text-align: left; border: 1px solid #334155; }
    th { background: #1e293b; color: #94a3b8; }
    tr:nth-child(even) { background: #0f172a; }
    .pass { color: #4ade80; font-weight: bold; }
    .fail { color: #f43f5e; font-weight: bold; }
    .badge { padding: 3px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; }
    .badge-pass { background: #064e3b; color: #34d399; }
    .badge-fail { background: #881337; color: #f43f5e; }
    .diff-strip-img { width: 100%; height: auto; border: 1px solid #475569; border-radius: 4px; display: block; margin: 6px 0 12px 0; image-rendering: pixelated; }
    .caption { font-size: 11px; color: #94a3b8; margin: 2px 0 6px 0; }
  </style>
</head>
<body>
  <h1>Altitude Fog Pop Detector Report</h1>

  <div class="meta-box">
    <strong>Timestamp:</strong> ${report.timestamp}<br>
    <strong>Source Manifest Digest:</strong> ${report.sourceManifestDigest}<br>
    <strong>Shader Fingerprint:</strong> ${report.sourceShaderSha256.fingerprint}<br>
    <strong>Original Raymarch Fragment Hash:</strong> ${report.sourceShaderSha256.originalRaymarchFragment}<br>
    <strong>Executed Raymarch Fragment Hash:</strong> ${report.sourceShaderSha256.executedRaymarchFragment}<br>
    <strong>Endpoint Diagnostic Fragment Hash:</strong> ${report.sourceShaderSha256.endpointFragment}<br>
    <strong>Mutation Mode:</strong> ${report.mutationMode} (replacements: ${report.sourceShaderSha256.mutationReplacements}, changed: ${report.sourceShaderSha256.mutationChanged})<br>
    <strong>Helper SHA-256:</strong> ${JSON.stringify(report.helperSha256)}<br>
    <strong>Blue Noise Tile SHA-256:</strong> ${report.noiseSha256}<br>
    <strong>Distinct Output Signal Samples:</strong> ${report.spatialSignalDistinctSamples}<br>
    <strong>Overall Verdict:</strong> <span class="${report.overallPass ? 'pass' : 'fail'}">${report.verdict}</span>
  </div>

  <h2>Precision Fixture and World Ray Alignment</h2>
  <div class="meta-box">
    <p>Precision fixture camera: near <strong>${report.cameraNearM}m</strong>, far <strong>${report.cameraFarM}m</strong>, target depths &gt;= 502m.</p>
    <p>Ideal world ray hit bound: &lt; <strong>${report.idealWorldHitBoundM}m</strong> (nonnegative finite error). Status: <strong>${report.companions.worldRayFloorPassed ? 'PASS' : 'FAIL'}</strong>.</p>
    <p>GPU world ray hit bound: &lt; <strong>${report.gpuWorldHitBoundM}m</strong> (nonnegative finite error). Status: <strong>${report.companions.gpuWorldRayFloorPassed ? 'PASS' : 'FAIL'}</strong>.</p>
    <p>For screen ascent and descent runs, fixed camera orientation looks along world -Z towards target [0, 1100, -3000].</p>
    <p>Target projects across volume texels. To prevent nearest-texel ray direction error, we compute ordinary NDC coordinates, find enclosing texel center, and apply projection shift: <code>m[8] += projectedNdcX - desiredTexelNdcX</code> and <code>m[9] += projectedNdcY - desiredTexelNdcY</code>.</p>
    <p>A 1x1 R32F texture supplies the depth of the fixed world point. The normal fog shader stays unchanged. The ideal ray error is below 1e-4 metres. The separate GPU diagnostic checks the actual endpoint within 0.01 metres. Raster depth captures remain separate stress evidence.</p>
  </div>

  <h2>Positive Literal Floors and Companions</h2>
  <div class="meta-box">
    Population Floor (&gt;=1900 frames): ${report.companions.populationFloorPassed ? 'PASS' : 'FAIL'} (${report.results[report.tiers[0]].ascent.totalFrames} frames)<br>
    Travel Floor (&gt;=1900m elevation): ${report.companions.travelFloorPassed ? 'PASS' : 'FAIL'} (${report.config.altitudeEnd - report.config.altitudeStart}m)<br>
    Signal Floor (each frame: max scatter &gt;=1e-6, absorption &gt;=0.05): ${report.companions.signalFloorPassed ? 'PASS' : 'FAIL'} (mean scatter luma = ${formatNum(report.results[report.tiers[0]].ascent.meanScatterLuma)}, absorption = ${formatNum(report.results[report.tiers[0]].ascent.meanAbsorption)})<br>
    Tile Crossings Floor (&gt;=8 crossings per tier): ${report.companions.tileCrossingsFloorPassed ? 'PASS' : 'FAIL'} (${report.results[report.tiers[0]].screenAscent.tileCrossings} crossings)<br>
    Spatial Signal Floor (&gt;=50 samples): ${report.companions.spatialSignalFloorPassed ? 'PASS' : 'FAIL'} (${report.spatialSignalDistinctSamples} samples)<br>
    Depth Raster Floor (0 &lt; depth &lt; 1): ${report.companions.depthFloorPassed ? 'PASS' : 'FAIL'}<br>
    Ideal World Ray Floor (&lt;1e-4m): ${report.companions.worldRayFloorPassed ? 'PASS' : 'FAIL'}<br>
    GPU World Ray Floor (&lt;0.01m): ${report.companions.gpuWorldRayFloorPassed ? 'PASS' : 'FAIL'}<br>
    Finite Numerical Values Floor: ${report.companions.finiteValuesFloorPassed ? 'PASS' : 'FAIL'}
  </div>

  <h2>Controls for each tier</h2>
  <pre>${JSON.stringify({ companionsByTier: report.companionsByTier,
    beamControls: report.beamControlMetricsByTier,
    spatialSamples: report.spatialSignalDistinctSamplesByTier }, null, 2)}</pre>
  ${tierSections}
</body>
</html>`;
}

async function captureAltitudeFog(userOptions = {}) {
  const options = validateOptions(userOptions);
  const { computeSourceManifest } = require(path.join(gameRoot, 'tools/generate-city-snapshot.cjs'));

  const initialManifest = computeSourceManifest(gameRoot);
  const initialHelpers = helperHashes();
  const bundleText = compilePassBundle();

  const { rawData, pngStrips, pageErrors } = await runBrowserInstrument(bundleText, options);
  assert.deepEqual(pageErrors, [], `LAB_ALTITUDE_FOG_BROWSER_ERRORS:${pageErrors.join(';')}`);

  // Re-verify source and helper hashes at capture completion
  const endManifest = computeSourceManifest(gameRoot);
  const endHelpers = helperHashes();
  assert.equal(endManifest.digest, initialManifest.digest, 'LAB_ALTITUDE_FOG_SOURCE_CHANGED_DURING_CAPTURE');
  assert.deepEqual(endHelpers, initialHelpers, 'LAB_ALTITUDE_FOG_HELPER_CHANGED_DURING_CAPTURE');

  // Verify blue noise hash
  assert.equal(rawData.noiseSha256, EXPECTED_BLUE_NOISE_HASH, 'LAB_ALTITUDE_FOG_UNEXPECTED_BLUE_NOISE_HASH');

  const shaderHashes = {
    fingerprint: rawData.shaderSources.fingerprint,
    originalRaymarchFragment: sha256(rawData.shaderSources.originalRaymarchFragment),
    executedRaymarchFragment: sha256(rawData.shaderSources.executedRaymarchFragment),
    endpointFragment: sha256(rawData.shaderSources.endpointFragment),
    raymarchVertex: sha256(rawData.shaderSources.raymarchVertex),
    bilateralFragment: sha256(rawData.shaderSources.bilateralFragment),
    bilateralVertex: sha256(rawData.shaderSources.bilateralVertex),
    mutationReplacements: rawData.shaderSources.mutationReplacements,
    mutationChanged: rawData.shaderSources.mutationChanged,
  };

  const results = {};
  for (const tierId of options.tiers) {
    const run = rawData.runs[tierId];
    results[tierId] = {
      tier: tierId,
      steps: run.steps,
      volumeSize: run.volumeSize,
      worstPair: rawData.worstPairs[tierId],
      ascent: computeAdjacentDeltas(run.ascent),
      descent: computeAdjacentDeltas(run.descent),
      warmupHold: computeAdjacentDeltas(run.warmupHold),
      hold: computeHoldMetrics(run.hold),
      frozen: computeAdjacentDeltas(run.frozen),
      screenAscent: computeAdjacentDeltas(run.screenAscent),
      screenDescent: computeAdjacentDeltas(run.screenDescent),
    };
  }

  // Each tier supplies its own positive controls.
  const runNames = ['ascent', 'descent', 'warmupHold', 'hold', 'frozen', 'screenAscent', 'screenDescent'];
  const movingNames = ['ascent', 'descent', 'frozen', 'screenAscent', 'screenDescent'];
  const vectors = { scatter: 3, cameraPosition: 3, quaternion: 4, projectionMatrix: 16,
    worldTarget: 3, sampledPixel: 2, sampledUv: 2, ordinaryUv: 2, volumeSize: 2,
    gpuWorldEndpoint: 3, gpuCameraRange: 2 };
  const scalars = ['frameIndex', 'simTimeS', 'altitudeY', 'cameraNearM', 'cameraFarM',
    'worldHitErrorM', 'gpuWorldHitErrorM', 'depthSample', 'gpuDepthSample', 'analyticDepthSample',
    'transmittance', 'absorption', 'scatterLuma', 'historyResets', 'lastWallDeltaS',
    'selectedCount', 'activeSearchlights', 'uploadedSearchlightCount', 'uploadedSearchlightEnergy',
    'uploadedLightCount', 'uploadedLightEnergy', 'jitterPhase'];
  const finiteFrame = frame => frame && scalars.every(key => Number.isFinite(frame[key]))
    && Object.entries(vectors).every(([key, length]) => Array.isArray(frame[key])
      && frame[key].length === length && frame[key].every(Number.isFinite));
  const positiveSignal = frame => frame.scatter.every(value => value >= 0)
    && Math.max(...frame.scatter) >= 1e-6 && frame.transmittance >= 0 && 1 - frame.transmittance >= 0.05;
  const positiveSources = frame => frame.selectedCount >= 1 && frame.uploadedLightCount >= 1
    && frame.uploadedLightEnergy > 0 && frame.activeSearchlights >= 1
    && frame.uploadedSearchlightCount >= 1 && frame.uploadedSearchlightEnergy > 0;
  const validDepth = frame => frame.depthSample > 0 && frame.depthSample < 0.9999999;
  const validWorldRay = frame => Number.isFinite(frame.worldHitErrorM)
    && frame.worldHitErrorM >= 0 && frame.worldHitErrorM < 1e-4;
  const validGpuWorldRay = frame => Array.isArray(frame.gpuWorldEndpoint)
    && frame.gpuWorldEndpoint.length === 3
    && frame.gpuWorldEndpoint.every(Number.isFinite)
    && Number.isFinite(frame.gpuWorldHitErrorM)
    && frame.gpuWorldHitErrorM >= 0
    && frame.gpuWorldHitErrorM < 0.01
    && Math.hypot(...frame.gpuWorldEndpoint.map((value, i) => value - frame.worldTarget[i])) < 0.01
    && frame.cameraNearM === 400 && frame.cameraFarM === 14000
    && frame.gpuCameraRange[0] === 400 && frame.gpuCameraRange[1] === 14000
    && frame.gpuDepthSample === frame.depthSample && frame.gpuDepthSample === frame.analyticDepthSample;
  const companionsByTier = {};
  const beamControlMetricsByTier = {};
  for (const tierId of options.tiers) {
    const run = rawData.runs[tierId];
    const allFrames = runNames.flatMap(name => run[name]);
    const spatial = rawData.spatialControls[tierId];
    const { withBeam, withoutBeam } = rawData.beamControls[tierId];
    const controlFrames = [spatial.frame, withBeam, withoutBeam];
    const endpointSteps = runNames.flatMap(name => run[name].slice(1).map((frame, i) =>
      Math.hypot(...frame.gpuWorldEndpoint.map((value, c) => value - run[name][i].gpuWorldEndpoint[c]))));
    results[tierId].gpuEndpointMaxErrorM = Math.max(...allFrames.map(frame => frame.gpuWorldHitErrorM));
    results[tierId].gpuEndpointMaxStepM = Math.max(...endpointSteps);
    const rgbDifference = withBeam.scatter.map((value, channel) => value - withoutBeam.scatter[channel]);
    const sameInputs = ['cameraPosition', 'quaternion', 'projectionMatrix', 'worldTarget',
      'sampledPixel', 'sampledUv', 'simTimeS', 'lastWallDeltaS', 'volumeSize', 'depthSample',
      'gpuWorldEndpoint', 'gpuWorldHitErrorM',
      'uploadedLightCount', 'uploadedLightEnergy'].every(key => JSON.stringify(withBeam[key]) === JSON.stringify(withoutBeam[key]));
    const beamPassed = finiteFrame(withBeam) && finiteFrame(withoutBeam)
      && rgbDifference.every(Number.isFinite) && rgbDifference.every(value => value >= 0)
      && Math.max(...rgbDifference) >= 0.01 && withBeam.transmittance === withoutBeam.transmittance
      && sameInputs && positiveSources(withBeam) && withoutBeam.activeSearchlights === 0
      && withoutBeam.uploadedSearchlightCount >= 1 && withoutBeam.uploadedSearchlightEnergy === 0
      && withoutBeam.uploadedLightCount >= 1 && withoutBeam.uploadedLightEnergy > 0;
    beamControlMetricsByTier[tierId] = { rgbDifference, maxDifference: Math.max(...rgbDifference),
      sameTransmittance: withBeam.transmittance === withoutBeam.transmittance, sameInputs, passed: beamPassed };
    const tierCompanions = {
      populationFloorPassed: movingNames.every(name => run[name].length >= 1901)
        && run.hold.length >= 120 && run.warmupHold.length >= 120,
      travelFloorPassed: movingNames.every(name => run[name].length > 0
        && Math.abs(run[name][run[name].length - 1].altitudeY - run[name][0].altitudeY) >= 1900),
      signalFloorPassed: allFrames.length > 0 && allFrames.every(positiveSignal)
        && controlFrames.every(positiveSignal),
      sourceEnergyFloorPassed: allFrames.length > 0 && allFrames.every(positiveSources)
        && positiveSources(spatial.frame) && positiveSources(withBeam),
      tileCrossingsFloorPassed: results[tierId].screenAscent.tileCrossings >= 8
        && results[tierId].screenDescent.tileCrossings >= 8,
      spatialSignalFloorPassed: spatial.distinctSamples >= 50
        && spatial.raster.length === run.volumeSize[0] * run.volumeSize[1] * 4,
      depthFloorPassed: allFrames.length > 0 && allFrames.every(validDepth) && controlFrames.every(validDepth),
      worldRayFloorPassed: allFrames.length > 0 && allFrames.every(validWorldRay) && controlFrames.every(validWorldRay),
      gpuWorldRayFloorPassed: allFrames.length > 0 && allFrames.every(validGpuWorldRay) && controlFrames.every(validGpuWorldRay),
      gpuEndpointStepFloorPassed: endpointSteps.length > 0 && endpointSteps.every(value => Number.isFinite(value) && value < 0.01),
      finiteValuesFloorPassed: allFrames.length > 0 && allFrames.every(finiteFrame)
        && controlFrames.every(finiteFrame) && spatial.raster.every(Number.isFinite)
        && rawData.worstPairs[tierId].rasterA.every(Number.isFinite)
        && rawData.worstPairs[tierId].rasterB.every(Number.isFinite),
      beamControlFloorPassed: beamPassed,
      shaderFloorPassed: rawData.glError === 0,
    };
    companionsByTier[tierId] = tierCompanions;
    results[tierId].companions = tierCompanions;
    results[tierId].beamControl = beamControlMetricsByTier[tierId];
    results[tierId].spatialSignalDistinctSamples = spatial.distinctSamples;
  }
  const companionNames = Object.keys(companionsByTier[options.tiers[0]]);
  const companions = Object.fromEntries(companionNames.map(name => [name,
    options.tiers.length > 0 && options.tiers.every(tierId => companionsByTier[tierId][name])]));

  // Derive overall verdict dynamically from data
  let overallPass = true;
  for (const tierId of options.tiers) {
    const res = results[tierId];
    if (res.ascent.popCount > 0) overallPass = false;
    if (res.descent.popCount > 0) overallPass = false;
    if (!res.hold.passedBound) overallPass = false;
    if (res.screenAscent.popCount > 0) overallPass = false;
    if (res.screenDescent.popCount > 0) overallPass = false;
  }
  if (!Object.values(companions).every(Boolean)) {
    overallPass = false;
  }

  const report = {
    timestamp: new Date().toISOString(),
    sourceManifestDigest: initialManifest.digest,
    helperSha256: initialHelpers,
    sourceShaderSha256: shaderHashes,
    mutationMode: options.mutation,
    cameraNearM: CAMERA_NEAR_M,
    cameraFarM: CAMERA_FAR_M,
    gpuWorldHitBoundM: GPU_WORLD_HIT_BOUND_M,
    idealWorldHitBoundM: IDEAL_WORLD_HIT_BOUND_M,
    fixture: {
      depthSource: 'R32F perspective depth of the fixed world point; unchanged fog shader',
      cameraNearM: CAMERA_NEAR_M,
      cameraFarM: CAMERA_FAR_M,
      gpuWorldHitBoundM: GPU_WORLD_HIT_BOUND_M,
      idealWorldHitBoundM: IDEAL_WORLD_HIT_BOUND_M,
    },
    noiseSha256: rawData.noiseSha256,
    spatialSignalDistinctSamples: rawData.spatialSignalDistinctSamples,
    glError: rawData.glError,
    config: options,
    tiers: options.tiers,
    companions,
    companionsByTier,
    beamControlMetricsByTier,
    spatialSignalDistinctSamplesByTier: Object.fromEntries(options.tiers.map(tierId => [tierId, rawData.spatialControls[tierId].distinctSamples])),
    overallPass,
    verdict: overallPass ? 'GREEN (PASS)' : 'RED (FAIL)',
    results,
    rawData: {
      runs: rawData.runs,
      beamControl: rawData.beamControl,
      beamControls: rawData.beamControls,
      spatialControls: rawData.spatialControls,
    },
  };

  // Write artifacts
  const outDirResolved = path.resolve(gameRoot, options.outDir);
  fs.mkdirSync(outDirResolved, { recursive: true });

  for (const tierId of options.tiers) {
    if (pngStrips[tierId]) {
      fs.writeFileSync(path.join(outDirResolved, `diff-strip-${tierId}.png`), pngStrips[tierId]);
    }
  }

  const htmlReport = generateHtmlReport(report);
  fs.writeFileSync(path.join(outDirResolved, 'report.html'), htmlReport, 'utf8');
  fs.writeFileSync(path.join(outDirResolved, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

  return report;
}

if (require.main === module) {
  (async () => {
    try {
      const report = await captureAltitudeFog();
      console.log('Capture completed successfully.');
      console.log('Overall Verdict:', report.verdict);
      if (!report.overallPass) {
        process.exit(1);
      }
    } catch (err) {
      console.error('Capture failed:', err);
      process.exit(1);
    }
  })();
}

module.exports = {
  captureAltitudeFog,
  POP_SIGNAL_BOUND,
  HOLD_DRIFT_BOUND,
  PHYSICAL_SIZE,
  CAMERA_NEAR_M,
  CAMERA_FAR_M,
  GPU_WORLD_HIT_BOUND_M,
  IDEAL_WORLD_HIT_BOUND_M,
};
