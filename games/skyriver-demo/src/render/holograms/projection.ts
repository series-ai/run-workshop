import * as THREE from 'three';
import type { SignalFrame } from './cadence';
import { applySkyriverFog } from '../atmosphere';

type ProjectionLayer = 'volume' | 'cover' | 'hair' | 'accent';

function inject(source: string, stage: 'vertex' | 'fragment', anchor: string, replacement: string): string {
  if (!source.includes(anchor)) throw new Error(`Projection ${stage} shader is missing ${anchor}.`);
  return source.replace(anchor, replacement);
}

function projectionVertex(source: string): string {
  const shader={vertexShader:source};
    shader.vertexShader = inject(shader.vertexShader, 'vertex', '#include <common>', '#include <common>\nvarying vec3 vProjectionWorld;varying vec3 vProjectionLocal;uniform float uSignalShear;uniform float uSignalBand;uniform float uModelMin;uniform float uModelHeight;');
    shader.vertexShader = inject(shader.vertexShader, 'vertex', '#include <skinning_vertex>', '#include <skinning_vertex>\nfloat signalY=(transformed.y-uModelMin)/uModelHeight;float signalRow=1.0-smoothstep(.055,.085,abs(signalY-uSignalBand));transformed.x+=uSignalShear*uModelHeight*signalRow;vProjectionLocal=transformed;vProjectionWorld=(modelMatrix*vec4(transformed,1.0)).xyz;');
  return shader.vertexShader;
}

export function createProjectionSurface(medium: THREE.Texture, bodyGain = 1, edgeGain = 1, layer: ProjectionLayer = 'volume') {
  const uniforms = { uMediumMap: { value: medium }, uMediumPhase: { value: 0 }, uProjectionTime: { value: 0 }, uProjectionPulse: { value: 1 }, uProjectionDensity: { value: .88 }, uProjectionEdgeGain: { value: 1 }, uBodyGain:{value:bodyGain}, uToneEdge:{value:edgeGain}, uSignalAmount:{value:0}, uSignalBand:{value:.5}, uSignalShear:{value:0}, uModelMin:{value:0}, uModelHeight:{value:2} };
  const material = new THREE.MeshStandardMaterial({ name: `afterhours.projection.${layer}`, color: 0x124bba, emissive: 0x163f80, roughness: .8, metalness: 0, transparent: true, opacity: .88, depthTest: true, depthWrite: true, side: THREE.FrontSide });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = projectionVertex(shader.vertexShader);
    shader.fragmentShader = inject(shader.fragmentShader, 'fragment', '#include <common>', `#include <common>
      varying vec3 vProjectionWorld;varying vec3 vProjectionLocal;uniform float uBodyGain;uniform float uToneEdge;uniform float uSignalAmount;uniform float uSignalBand;uniform float uModelMin;uniform float uModelHeight;uniform sampler2D uMediumMap;uniform float uMediumPhase;uniform float uProjectionTime;uniform float uProjectionPulse;uniform float uProjectionDensity;uniform float uProjectionEdgeGain;`);
    shader.fragmentShader = inject(shader.fragmentShader, 'fragment', '#include <opaque_fragment>', `
      vec3 projectionView = normalize(vViewPosition);
      float projectionRim = pow(1.0 - clamp(abs(dot(normal, projectionView)), 0.0, 1.0), 1.55);
      vec3 projectionKey = normalize((viewMatrix * vec4(0.6, 0.8, 0.4, 0.0)).xyz);
      float projectionFace = 0.24 + 0.76 * max(0.0, dot(normal, projectionKey));
      float projectionPhase = vProjectionWorld.y * 3.8 - uProjectionTime * 0.6;
      float projectionFilter = 1.0 - smoothstep(0.25, 1.1, fwidth(projectionPhase));
      float projectionLines = mix(1.0, 0.91 + 0.09 * cos(projectionPhase * 6.2831853), projectionFilter);
      float projectionFlow = 0.975 + 0.025 * sin(vProjectionWorld.y * 0.8 - uProjectionTime * 1.4 + sin(vProjectionWorld.x * 0.6));
      vec3 projectionBody = vec3(0.016, 0.19, 1.32) * (0.4 + projectionFace * 0.8) * uBodyGain;
      vec3 projectionEdge = vec3(0.055, 0.73, 2.15) * projectionRim * uProjectionEdgeGain * uToneEdge;
      float signalHeight=(vProjectionLocal.y-uModelMin)/uModelHeight;
      float signalBand=1.0-smoothstep(.055,.085,abs(signalHeight-uSignalBand));
      float signalPatch=.65+.35*smoothstep(-.4,.5,sin(vProjectionLocal.x*17.0+vProjectionLocal.z*11.0));
      float signalLoss=uSignalAmount*signalBand*signalPatch;
      vec2 cloudA = vec2(vProjectionWorld.x + vProjectionWorld.z * .37, vProjectionWorld.y - vProjectionWorld.z * .21) * .045;
      vec2 cloudB = vec2(vProjectionWorld.z - vProjectionWorld.x * .29, vProjectionWorld.y + vProjectionWorld.x * .17) * .085;
      cloudA += vec2(cos(uMediumPhase), sin(uMediumPhase)) * .055;
      cloudB += vec2(sin(uMediumPhase + 1.7), cos(uMediumPhase + 1.7)) * .04;
      vec4 mediumA = texture2D(uMediumMap, cloudA);
      vec4 mediumB = texture2D(uMediumMap, cloudB);
      float cloud = smoothstep(.24, .72, mix(mediumA.r, mediumB.g, .4));
      float transmission = .20 + .80 * cloud;
      transmission = mix(transmission, max(.5, transmission), projectionRim * .45);
      float fineNoise = .92 + .08 * mediumB.b;
      outgoingLight = (projectionBody + projectionEdge) * projectionLines * projectionFlow * uProjectionPulse * (1.0-.35*signalLoss) * (.72 + .28 * cloud) * fineNoise;
      diffuseColor.a = uProjectionDensity * (.70 + .18 * projectionRim) * transmission * fineNoise * (1.0-.90*signalLoss);
      #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `afterhours.projection.v5.${layer}`;
  applySkyriverFog(material);
  return { material, renderOrder: layer === 'accent' ? 5 : layer === 'volume' ? 4 : 3, update(time: number, frame: SignalFrame, cycleDuration: number) { uniforms.uMediumPhase.value=time/cycleDuration*Math.PI*2; uniforms.uProjectionTime.value=time; uniforms.uProjectionPulse.value=frame.brightness; uniforms.uSignalAmount.value=frame.strength; uniforms.uSignalBand.value=frame.band; uniforms.uSignalShear.value=frame.shear; }, setModelBounds(min:number,height:number){uniforms.uModelMin.value=min;uniforms.uModelHeight.value=height;}, setDensity(density: number, additive = false) { uniforms.uProjectionDensity.value = density; uniforms.uProjectionEdgeGain.value = additive ? 3.4 : 1; material.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending; material.depthWrite = true; }, dispose() { material.dispose(); } };
}
