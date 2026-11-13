import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SignalFrame } from './cadence';
import { applySkyriverFog } from '../atmosphere';
import { skyriverDeclareStageRole } from '../stageRoles';
import { CLUBS, type ClubDefinition } from './clubs';
// The sign geometry and polygon glyphs are original CC0 study assets.
type P = readonly [number,number];
type Glyph = { outer:readonly P[]; holes?:readonly (readonly P[])[] };
const GLYPHS:Record<string,Glyph>={
 A:{outer:[[0,0],[.18,1],[.59,1],[.78,0],[.59,0],[.54,.24],[.22,.24],[.17,0]],holes:[[[.27,.44],[.49,.44],[.41,.82],[.35,.82]]]},
 F:{outer:[[0,0],[.19,0],[.19,.4],[.62,.4],[.62,.59],[.19,.59],[.19,.82],[.77,.82],[.77,1],[0,1]]},
 T:{outer:[[.28,0],[.49,0],[.49,.81],[.78,.81],[.78,1],[0,1],[0,.81],[.28,.81]]},
 E:{outer:[[0,0],[.77,0],[.77,.18],[.19,.18],[.19,.42],[.63,.42],[.63,.59],[.19,.59],[.19,.82],[.77,.82],[.77,1],[0,1]]},
 R:{outer:[[0,0],[.19,0],[.19,.39],[.39,.39],[.58,0],[.81,0],[.6,.43],[.75,.55],[.75,.84],[.59,1],[0,1]],holes:[[[.19,.58],[.49,.58],[.56,.64],[.56,.76],[.49,.82],[.19,.82]]]},
 H:{outer:[[0,0],[.19,0],[.19,.41],[.58,.41],[.58,0],[.77,0],[.77,1],[.58,1],[.58,.6],[.19,.6],[.19,1],[0,1]]},
 O:{outer:[[.13,0],[.63,0],[.77,.14],[.77,.86],[.63,1],[.13,1],[0,.86],[0,.14]],holes:[[[.24,.18],[.18,.24],[.18,.76],[.24,.82],[.52,.82],[.59,.76],[.59,.24],[.52,.18]]]},
 U:{outer:[[.15,0],[.62,0],[.77,.16],[.77,1],[.58,1],[.58,.25],[.51,.18],[.26,.18],[.19,.25],[.19,1],[0,1],[0,.16]]},
 S:{outer:[[0,.13],[.13,0],[.63,0],[.77,.14],[.77,.47],[.63,.6],[.23,.6],[.18,.65],[.18,.77],[.23,.82],[.74,.82],[.74,1],[.14,1],[0,.86],[0,.54],[.14,.4],[.55,.4],[.59,.35],[.59,.24],[.54,.18],[.03,.18]]},
 C:{outer:[[.13,0],[.64,0],[.77,.13],[.77,.31],[.58,.31],[.58,.24],[.52,.18],[.25,.18],[.18,.25],[.18,.75],[.25,.82],[.52,.82],[.58,.76],[.58,.69],[.77,.69],[.77,.87],[.64,1],[.13,1],[0,.87],[0,.13]]},
 I:{outer:[[0,0],[.77,0],[.77,.18],[.48,.18],[.48,.82],[.77,.82],[.77,1],[0,1],[0,.82],[.29,.82],[.29,.18],[0,.18]]},
 L:{outer:[[0,0],[.77,0],[.77,.18],[.19,.18],[.19,1],[0,1]]},
 B:{outer:[[0,0],[.6,0],[.77,.15],[.77,.4],[.66,.5],[.77,.6],[.77,.85],[.6,1],[0,1]],holes:[[[.19,.18],[.49,.18],[.58,.25],[.58,.34],[.49,.41],[.19,.41]],[[.19,.59],[.49,.59],[.58,.66],[.58,.75],[.49,.82],[.19,.82]]]},
 W:{outer:[[0,1],[.15,1],[.22,.26],[.32,.73],[.45,.73],[.54,.26],[.62,1],[.77,1],[.65,0],[.5,0],[.385,.47],[.27,0],[.11,0]]},
 ' ':{outer:[]},
};
function path(points:readonly P[]):THREE.Path {const p=new THREE.Path();points.forEach(([x,y],i)=>i?p.lineTo(x,y):p.moveTo(x,y));p.closePath();return p;}
function shape(points:readonly P[]):THREE.Shape {const p=path(points);const s=new THREE.Shape();s.curves=p.curves;s.currentPoint.copy(p.currentPoint);return s;}


export function signSignalStrength(frame: SignalFrame): number {
  if (frame.event === 'none') return 0;
  return Math.max(0, Math.min(1, frame.strength * (frame.event === 'scan' ? 1.1 : 1)));
}
export function signSignalRegion(frame: SignalFrame): number {
  const id = frame.faultId < 0 ? frame.cue : Math.floor(frame.faultId / 10) + frame.faultId % 10;
  return ((id % 3) + 3) % 3;
}
export type MarqueeMetrics = { draws: number; triangles: number; width: number; height: number; projected: true };
export type MarqueeSignalRead = { signSignalStrength: number; signSignalSource: number; globalGain: number; localLoss: number };
export type Marquee = { group: THREE.Group; metrics: MarqueeMetrics; update(time: number, frame: SignalFrame): void; read(): MarqueeSignalRead; dispose(): void };
export type MarqueeIdentity = Pick<ClubDefinition, 'name' | 'descriptor' | 'tagline'>;
const DEFAULT_IDENTITY = CLUBS.find(club => club.id === 'afterhours')!;

type HologramUniforms = {
  uTime: THREE.IUniform<number>;
  uSignLocalMatrix: THREE.IUniform<THREE.Matrix4>;
  uSignAmount: THREE.IUniform<number>;
  uSignBand: THREE.IUniform<number>;
  uSignRegion: THREE.IUniform<number>;
  uSignRelock: THREE.IUniform<number>;
  uTint: THREE.IUniform<THREE.Color>;
  uDensity: THREE.IUniform<number>;
  uFace: THREE.IUniform<number>;
  uCopy: THREE.IUniform<number>;
  uCopyMap: THREE.IUniform<THREE.Texture | null>;
};

function hologramMaterial(name: string, tint: THREE.Color, density: number, face: boolean, map: THREE.Texture | null = null) {
  const controls: HologramUniforms = {
    uSignLocalMatrix: { value: new THREE.Matrix4() }, uTime: { value: 0 }, uSignAmount: { value: 0 }, uSignBand: { value: .5 }, uSignRegion: { value: 0 }, uSignRelock: { value: 0 }, uTint: { value: tint }, uDensity: { value: density },
    uFace: { value: face ? 1 : 0 }, uCopy: { value: map ? 1 : 0 }, uCopyMap: { value: map },
  };
  const material = new THREE.ShaderMaterial({
    name, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...controls },
    transparent: true, depthWrite: false, depthTest: true,
    side: THREE.DoubleSide, forceSinglePass: true,
    blending: THREE.AdditiveBlending, toneMapped: false, fog: true,
    vertexShader: `
      #include <fog_pars_vertex>
      uniform mat4 uSignLocalMatrix;
      varying vec3 vSignLocal;
      varying vec3 vSignNormal;
      varying vec3 vSignEye;
      varying vec2 vSignUv;
      void main() {
        vec3 transformed = position;
        vec4 world = modelMatrix * vec4(transformed, 1.0);
        vec4 mvPosition = viewMatrix * world;
        vSignLocal = (uSignLocalMatrix * vec4(position, 1.0)).xyz;
        vSignNormal = normalize(normalMatrix * normal);
        vSignEye = -mvPosition.xyz;
        vSignUv = uv;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform float uSignAmount;
      uniform float uSignBand;
      uniform float uSignRegion;
      uniform float uSignRelock;
      uniform vec3 uTint;
      uniform float uDensity;
      uniform float uFace;
      uniform float uCopy;
      uniform sampler2D uCopyMap;
      varying vec3 vSignLocal;
      varying vec3 vSignNormal;
      varying vec3 vSignEye;
      varying vec2 vSignUv;
      float interval(float value, float low, float high, float feather) {
        return smoothstep(low, low + feather, value) * (1.0 - smoothstep(high - feather, high, value));
      }
      void main() {
        float mask = 1.0;
        if (uCopy > 0.5) {
          mask = texture2D(uCopyMap, vSignUv).a;
          if (mask < 0.08) discard;
        }
        float rim = pow(1.0 - clamp(abs(dot(normalize(vSignNormal), normalize(vSignEye))), 0.0, 1.0), 1.35);
        float phase = vSignLocal.y * 5.3 - uTime * 0.42;
        float filterWeight = 1.0 - smoothstep(0.42, 1.15, fwidth(phase));
        float scan = mix(1.0, 0.955 + 0.045 * cos(phase * 6.2831853), filterWeight);
        float regionLow = -48.0 + uSignRegion * 11.4;
        float section = interval(vSignLocal.x, regionLow, regionLow + 12.4, .22);
        float row = 1.0 - smoothstep(.30, .58, abs(vSignLocal.y - (33.6 + uSignBand * 3.2)));
        vec2 cell = floor(vSignLocal.xy * vec2(2.8, 4.2));
        float grain = fract(sin(dot(cell, vec2(12.9898, 78.233)) + uSignRegion * 13.7) * 43758.5453);
        float wordLoss = section * mix(row * (.65 + .35 * step(.36, grain)), .74, uSignRelock);
        float copyCenter = uSignRegion > .5 && uSignRegion < 1.5 ? .235 : .75;
        float copyLoss = interval(vSignUv.x, .03 + uSignRegion * .27, .37 + uSignRegion * .27, .025)
          * interval(vSignUv.y, copyCenter - .11, copyCenter + .11, .025);
        float localLoss = uSignAmount * max(wordLoss * (1.0 - uCopy), copyLoss * uCopy * .8);
        float signal = (1.0 - .84 * localLoss) * (1.0 - .035 * uSignAmount);
        float depth = mix(0.18 + 2.4 * rim, 0.95 + 0.2 * rim, uFace);
        float alpha = uDensity * (0.76 + 0.24 * rim) * mask * signal;
        float visibility = 1.0;
        #ifdef USE_FOG
          visibility = 1.0 - skyriverFogFactor();
        #endif
        gl_FragColor = vec4(uTint * depth * scan * signal * visibility, alpha);
      }`,
  });
  applySkyriverFog(material);
  return { material, bind(object: THREE.Object3D) { object.updateMatrix(); controls.uSignLocalMatrix.value = object.matrix; }, update(time: number, amount: number, band: number, region: number, relock: number) { controls.uTime.value = time; controls.uSignAmount.value = amount; controls.uSignBand.value = band; controls.uSignRegion.value = region; controls.uSignRelock.value = relock; } };
}

export function createMarquee(identity: MarqueeIdentity = DEFAULT_IDENTITY): Marquee {
  if (!identity.name.trim() || !identity.descriptor.trim() || !identity.tagline.trim())
    throw new Error('Marquee copy must be nonempty.');
  for (const letter of identity.name) if (!GLYPHS[letter]) throw new Error(`Missing marquee glyph: ${letter}`);
  const group = new THREE.Group();
  group.name = `${identity.name.toLowerCase().replaceAll(' ', '-')}.marquee`;
  const volumeParts: THREE.BufferGeometry[] = [];
  const faceParts: THREE.BufferGeometry[] = [];
  const geometry: THREE.BufferGeometry[] = [];
  const textures: THREE.Texture[] = [];
  const surfaces: ReturnType<typeof hologramMaterial>[] = [];

  function part(parts: THREE.BufferGeometry[], item: THREE.BufferGeometry) {
    const flat = item.index ? item.toNonIndexed() : item;
    if (flat !== item) item.dispose();
    parts.push(flat);
  }

  const shear = new THREE.Matrix4().set(1,.12,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1);
  let cursor = -47.65;
  for (const letter of identity.name) {
    const glyph = GLYPHS[letter];
    if (!glyph) throw new Error('Missing marquee glyph.');
    if (glyph.outer.length === 0) { cursor += 3.54; continue; }
    const contour = shape(glyph.outer);
    for (const hole of glyph.holes ?? []) contour.holes.push(path(hole));
    const volume = new THREE.ExtrudeGeometry(contour, {
      depth: .55, steps: 1, bevelEnabled: true, bevelSize: .013,
      bevelThickness: .055, bevelSegments: 1, curveSegments: 1,
    });
    volume.applyMatrix4(shear);
    volume.scale(4.25, 4.25, 1);
    volume.translate(cursor, 33.2, 11.13);
    part(volumeParts, volume);
    const face = new THREE.ShapeGeometry(contour, 1);
    face.applyMatrix4(shear);
    face.scale(4.25, 4.25, 1);
    face.translate(cursor, 33.2, 11.755);
    part(faceParts, face);
    cursor += 3.54;
  }
  if (identity.name !== DEFAULT_IDENTITY.name) {
    const wordmarkBounds = new THREE.Box3();
    for (const item of [...volumeParts, ...faceParts]) {
      item.computeBoundingBox();
      wordmarkBounds.union(item.boundingBox!);
    }
    const fit = 32 / (wordmarkBounds.max.x - wordmarkBounds.min.x);
    for (const item of [...volumeParts, ...faceParts]) {
      item.translate(-wordmarkBounds.min.x, 0, 0);
      item.scale(fit, 1, 1);
      item.translate(-47.65, 0, 0);
    }
  }

  // The open clock and ticks float with the projected lettering.
  const arc = new THREE.TorusGeometry(1.86, .075, 5, 52, Math.PI * 1.72);
  arc.rotateZ(Math.PI * .14);
  arc.translate(-51.4, 35.8, 11.65);
  part(faceParts, arc);
  for (let tick = 0; tick < 12; tick++) {
    const item = new THREE.BoxGeometry(.065, tick % 3 === 0 ? .23 : .12, .055);
    item.translate(0, 1.48, 0);
    item.rotateZ(-tick * Math.PI / 6);
    item.translate(-51.4, 35.8, 11.68);
    part(faceParts, item);
  }

  const volumeSurface = hologramMaterial('marquee.lightVolume', new THREE.Color(6.0,1.55,.22), .25, false);
  const faceSurface = hologramMaterial('marquee.lightFace', new THREE.Color(2.05,.61,.155), .60, true);
  surfaces.push(volumeSurface, faceSurface);
  for (const [name, parts, surface] of [
    ['marquee.lightVolume', volumeParts, volumeSurface],
    ['marquee.lightFace', faceParts, faceSurface],
  ] as const) {
    const item = mergeGeometries(parts, false);
    if (!item) throw new Error('Marquee light geometry did not merge.');
    parts.forEach(source => source.dispose());
    item.computeBoundingSphere();
    const object = new THREE.Mesh(item, surface.material);
    object.name = name;
    surface.bind(object);
    skyriverDeclareStageRole(object, 'transparent');
    group.add(object);
    geometry.push(item);
  }

  const handGeometry = new THREE.ShapeGeometry(shape([[0,-.15],[.1,.12],[.065,1.3],[0,1.49],[-.065,1.3],[-.1,.12]]));
  const handSurface = hologramMaterial('marquee.clockHand', new THREE.Color(2.8,.52,.1), .74, true);
  const hand = new THREE.Mesh(handGeometry, handSurface.material);
  hand.name = 'marquee.clockHand';
  hand.position.set(-51.4, 35.8, 11.78);
  handSurface.bind(hand);
  skyriverDeclareStageRole(hand, 'transparent');
  group.add(hand);
  geometry.push(handGeometry);
  surfaces.push(handSurface);

  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Marquee copy canvas is unavailable.');
  function copyLine(ctx: CanvasRenderingContext2D, text: string, y: number, size: number, width: number) {
    ctx.font = `700 ${size}px Arial`;
    ctx.fillStyle = '#ffffff';
    const measured = ctx.measureText(text).width;
    ctx.save();
    ctx.translate(32, y);
    ctx.scale(width / measured, 1);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  copyLine(context, identity.descriptor, 85, 60, 1430);
  copyLine(context, identity.tagline, 216, 46, 1190);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 2;
  textures.push(texture);
  const copyGeometry = new THREE.PlaneGeometry(36.6, 6.1);
  const copySurface = hologramMaterial('marquee.projectedCopy', new THREE.Color(1.65,.57,.175), .7, true, texture);
  const copy = new THREE.Mesh(copyGeometry, copySurface.material);
  copy.name = 'marquee.projectedCopy';
  copy.position.set(-31.8, 29.2, 11.8);
  copySurface.bind(copy);
  skyriverDeclareStageRole(copy, 'transparent');
  group.add(copy);
  geometry.push(copyGeometry);
  surfaces.push(copySurface);

  group.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(group);
  let triangles = 0;
  group.traverse(object => {
    if (object instanceof THREE.Mesh) triangles += (object.geometry.index?.count ?? object.geometry.getAttribute('position').count) / 3;
  });
  const metrics: MarqueeMetrics = {
    draws: 4, triangles, width: bounds.max.x - bounds.min.x,
    height: bounds.max.y - bounds.min.y, projected: true,
  };

  group.userData.metrics = metrics;
  let amount = 0, region = 0;
  return {
    group, metrics,
    update(time, frame) {
      amount = signSignalStrength(frame); region = signSignalRegion(frame);
      hand.rotation.z = -.28 - time * .065;
      hand.updateMatrix();
      const band = Math.max(0, Math.min(1, frame.band));
      const relock = frame.event === 'relock' ? 1 : 0;
      for (const surface of surfaces) surface.update(time, amount, band, region, relock);
    },
    read() { return { signSignalStrength: amount, signSignalSource: region, globalGain: 1 - .035 * amount, localLoss: .84 * amount }; },
    dispose() {
      group.removeFromParent();
      geometry.forEach(item => item.dispose());
      textures.forEach(texture => texture.dispose());
      surfaces.forEach(surface => surface.material.dispose());
    },
  };
}
