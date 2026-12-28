import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import * as THREE from 'three';
import { POWER_LINE, POWER_LINE_LINK_IDS } from '../sim/powerLines';
import type { YardRender } from './presentation';
import { ART_STYLE } from './style/artStyle';
import { Toon } from './style/toonMaterial';

const RINGS = 36;
const SIDES = 6;
const CABLE_RADIUS = 0.042;

interface CableMeshData {
  readonly geometry: THREE.BufferGeometry;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly controls: readonly THREE.Vector3[];
  readonly samples: readonly THREE.Vector3[];
  readonly tangent: THREE.Vector3;
  readonly prevTangent: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly binormal: THREE.Vector3;
  readonly rotAxis: THREE.Vector3;
  readonly rotQuat: THREE.Quaternion;
  readonly segQuat: THREE.Quaternion;
  readonly segAxis: THREE.Vector3;
  readonly prevEastTip: THREE.Vector3;
  readonly westTip: THREE.Vector3;
}

function createCableMeshData(controlCount: number): CableMeshData {
  const vertexCount = (RINGS + 1) * SIDES;
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const indices: number[] = [];
  for (let ring = 0; ring < RINGS; ring += 1) {
    const base = ring * SIDES;
    const next = (ring + 1) * SIDES;
    for (let side = 0; side < SIDES; side += 1) {
      const nextSide = (side + 1) % SIDES;
      indices.push(base + side, next + side, next + nextSide);
      indices.push(base + side, next + nextSide, base + nextSide);
    }
  }
  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const normAttr = new THREE.BufferAttribute(normals, 3);
  normAttr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('normal', normAttr);
  geometry.setIndex(indices);
  return {
    geometry,
    positions,
    normals,
    controls: Array.from({ length: controlCount }, () => new THREE.Vector3()),
    samples: Array.from({ length: RINGS + 1 }, () => new THREE.Vector3()),
    tangent: new THREE.Vector3(),
    prevTangent: new THREE.Vector3(),
    normal: new THREE.Vector3(),
    binormal: new THREE.Vector3(),
    rotAxis: new THREE.Vector3(),
    rotQuat: new THREE.Quaternion(),
    segQuat: new THREE.Quaternion(),
    segAxis: new THREE.Vector3(),
    prevEastTip: new THREE.Vector3(),
    westTip: new THREE.Vector3(),
  };
}

/** Evaluates a uniform Catmull-Rom point into `out` without allocations. */
function catmullRomInto(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  p3: THREE.Vector3,
  t: number,
  out: THREE.Vector3,
): void {
  const t2 = t * t;
  const t3 = t2 * t;
  out.set(
    0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    0.5 * ((2 * p1.z) + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  );
}

const COS_RING = Array.from({ length: SIDES }, (_, s) => Math.cos((s / SIDES) * Math.PI * 2));
const SIN_RING = Array.from({ length: SIDES }, (_, s) => Math.sin((s / SIDES) * Math.PI * 2));

function updateCableGeometry(data: CableMeshData): void {
  const { controls, samples, positions, normals, tangent, prevTangent, normal, binormal, rotAxis, rotQuat } = data;
  const segCount = controls.length - 1;
  for (let i = 0; i <= RINGS; i += 1) {
    const u = (i / RINGS) * segCount;
    const idx = Math.min(segCount - 1, Math.floor(u));
    const localT = u - idx;
    const p0 = controls[Math.max(0, idx - 1)]!;
    const p1 = controls[idx]!;
    const p2 = controls[idx + 1]!;
    const p3 = controls[Math.min(segCount, idx + 2)]!;
    catmullRomInto(p0, p1, p2, p3, localT, samples[i]!);
  }

  // Initial parallel-transport frame at ring 0.
  tangent.subVectors(samples[1]!, samples[0]!);
  if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0);
  else tangent.normalize();
  if (Math.abs(tangent.y) < 0.9) normal.set(0, 1, 0).cross(tangent).normalize();
  else normal.set(1, 0, 0).cross(tangent).normalize();
  binormal.crossVectors(tangent, normal).normalize();
  prevTangent.copy(tangent);

  for (let ring = 0; ring <= RINGS; ring += 1) {
    const center = samples[ring]!;
    if (ring > 0) {
      if (ring < RINGS) tangent.subVectors(samples[ring + 1]!, samples[ring - 1]!);
      else tangent.subVectors(samples[ring]!, samples[ring - 1]!);
      if (tangent.lengthSq() > 1e-8) {
        tangent.normalize();
        const dot = Math.max(-1, Math.min(1, prevTangent.dot(tangent)));
        if (dot < 0.99999) {
          rotAxis.crossVectors(prevTangent, tangent);
          if (rotAxis.lengthSq() > 1e-10) {
            rotAxis.normalize();
            rotQuat.setFromAxisAngle(rotAxis, Math.acos(dot));
            normal.applyQuaternion(rotQuat).normalize();
          }
        }
        binormal.crossVectors(tangent, normal).normalize();
        normal.crossVectors(binormal, tangent).normalize();
        prevTangent.copy(tangent);
      }
    }

    for (let side = 0; side < SIDES; side += 1) {
      const c = COS_RING[side]!;
      const s = SIN_RING[side]!;
      const nx = normal.x * c + binormal.x * s;
      const ny = normal.y * c + binormal.y * s;
      const nz = normal.z * c + binormal.z * s;
      const out = (ring * SIDES + side) * 3;
      normals[out] = nx;
      normals[out + 1] = ny;
      normals[out + 2] = nz;
      positions[out] = center.x + nx * CABLE_RADIUS;
      positions[out + 1] = center.y + ny * CABLE_RADIUS;
      positions[out + 2] = center.z + nz * CABLE_RADIUS;
    }
  }

  (data.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  (data.geometry.attributes.normal as THREE.BufferAttribute).needsUpdate = true;
}

function PowerCable({ linkIds, renderRef, name }: {
  linkIds: readonly string[];
  renderRef: MutableRefObject<YardRender | null>;
  name: string;
}) {
  // N capsule segments yield N + 1 joint/endpoint control nodes along the cable.
  const data = useMemo(() => createCableMeshData(linkIds.length + 1), [linkIds.length]);
  const meshRef = useRef<THREE.Mesh>(null);
  const startCapRef = useRef<THREE.Mesh>(null);
  const endCapRef = useRef<THREE.Mesh>(null);

  useEffect(() => () => {
    data.geometry.dispose();
  }, [data]);

  useFrame(() => {
    const poses = renderRef.current?.poses;
    if (!meshRef.current || !poses) return;
    const { controls, segQuat, segAxis, prevEastTip, westTip } = data;
    const halfSpan = POWER_LINE.segmentHalfSpan;
    for (let i = 0; i < linkIds.length; i += 1) {
      const pose = poses.get(linkIds[i]!);
      if (!pose) {
        meshRef.current.visible = false;
        if (startCapRef.current) startCapRef.current.visible = false;
        if (endCapRef.current) endCapRef.current.visible = false;
        return;
      }
      segQuat.set(pose.rotation[0], pose.rotation[1], pose.rotation[2], pose.rotation[3]);
      segAxis.set(0, halfSpan, 0).applyQuaternion(segQuat);
      westTip.set(pose.position[0] - segAxis.x, pose.position[1] - segAxis.y, pose.position[2] - segAxis.z);
      if (i === 0) {
        controls[0]!.copy(westTip);
      } else {
        controls[i]!.addVectors(prevEastTip, westTip).multiplyScalar(0.5);
      }
      prevEastTip.set(pose.position[0] + segAxis.x, pose.position[1] + segAxis.y, pose.position[2] + segAxis.z);
      if (i === linkIds.length - 1) {
        controls[linkIds.length]!.copy(prevEastTip);
      }
    }
    updateCableGeometry(data);
    meshRef.current.visible = true;
    if (startCapRef.current) {
      startCapRef.current.visible = true;
      startCapRef.current.position.copy(controls[0]!);
    }
    if (endCapRef.current) {
      endCapRef.current.visible = true;
      endCapRef.current.position.copy(controls[linkIds.length]!);
    }
  });

  return (
    <group name={name}>
      <mesh ref={meshRef} geometry={data.geometry} visible={false} castShadow frustumCulled={false}>
        <Toon color={ART_STYLE.palette.ink} />
      </mesh>
      <mesh ref={startCapRef} visible={false} castShadow>
        <sphereGeometry args={[0.055, 10, 8]} />
        <Toon color={ART_STYLE.palette.mustard} />
      </mesh>
      <mesh ref={endCapRef} visible={false} castShadow>
        <sphereGeometry args={[0.055, 10, 8]} />
        <Toon color={ART_STYLE.palette.mustard} />
      </mesh>
    </group>
  );
}

/** Renders the physical bendy overhead power cables spanning between the utility poles. */
export const PowerLines = memo(function PowerLines({ renderRef }: { renderRef: MutableRefObject<YardRender | null> }) {
  return (
    <group name="power-lines">
      {POWER_LINE_LINK_IDS.map((linkIds, index) => (
        <PowerCable key={index} name={`power-line-${index}`} linkIds={linkIds} renderRef={renderRef} />
      ))}
    </group>
  );
});
