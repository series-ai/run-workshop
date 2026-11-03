import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  buildBuildingIdentityGeometry, deriveBuildingIdentities,
  type BuildingIdentity, type BuildingIdentityAds,
} from '../src/render/buildingIdentity';
import { presentCityLayout } from '../src/render/presentationLayout';
import { deriveCityLayout } from '../src/sim/derive';
import { deriveCityMasses, deriveFacadeFaces } from '../src/world/cityGeometry';
import { AFFINE_EDGES, createAffineBox, readAffineBox, type AffineBox } from '../src/world/affine';
import { createAffineContactHit, sweepSphereAffineBox } from '../src/world/affineContact';
import type { SkyriverSolidComponent } from '../src/world/solidQuery';

const emptyAds: BuildingIdentityAds = { centres: [], normals: [], sizes: [] };
let layout: ReturnType<typeof deriveCityLayout>;
let identities: readonly BuildingIdentity[];

beforeAll(() => {
  layout = presentCityLayout(deriveCityLayout(424242));
  identities = deriveBuildingIdentities({ layout, ads: emptyAds });
}, 180000);

function letterPrism(identity: BuildingIdentity): THREE.Matrix4 {
  const right = new THREE.Vector3(...identity.worldPose.right);
  const up = new THREE.Vector3(...identity.worldPose.up);
  const normal = new THREE.Vector3(...identity.worldPose.normal);
  const centre = new THREE.Vector3(...identity.worldPose.position).addScaledVector(normal, identity.reliefDepthM * 0.5);
  return new THREE.Matrix4().makeBasis(right, up, normal)
    .scale(new THREE.Vector3(Math.abs(identity.bay[2]) * 2, Math.abs(identity.bay[3]) * 2, identity.reliefDepthM)).setPosition(centre);
}

/** Use the existing contact solver on both boxes' edges, rather than the planner's SAT. */
function contactBlockers(identity: BuildingIdentity, components: readonly SkyriverSolidComponent[]): number[] {
  const nameBox = createAffineBox(), solidBox = createAffineBox(), hit = createAffineContactHit();
  const matrix = letterPrism(identity);
  readAffineBox(matrix.elements, 0, nameBox);
  const bounds = new THREE.Box3().setFromArray(nameBox.corners);
  const intersectsEdges = (from: AffineBox, into: AffineBox): boolean => AFFINE_EDGES.some(([a, b]) => {
    const x = from.corners[a * 3]!, y = from.corners[a * 3 + 1]!, z = from.corners[a * 3 + 2]!;
    return sweepSphereAffineBox(into, x, y, z, from.corners[b * 3]! - x,
      from.corners[b * 3 + 1]! - y, from.corners[b * 3 + 2]! - z, 0, 1, hit);
  });
  const result: number[] = [];
  for (const solid of components) {
    if (solid.sourceKind === 0 && solid.sourceIndex === identity.hostMassIndex) continue;
    if (solid.maxX <= bounds.min.x || solid.minX >= bounds.max.x || solid.maxY <= bounds.min.y
      || solid.minY >= bounds.max.y || solid.maxZ <= bounds.min.z || solid.minZ >= bounds.max.z) continue;
    readAffineBox(solid.matrix, 0, solidBox);
    if (intersectsEdges(nameBox, solidBox) || intersectsEdges(solidBox, nameBox)) result.push(solid.id);
  }
  return result;
}

describe('building identity geometry on the current city', () => {
  it('keeps the real authority and selects a bounded repeatable set of distinct buildings', () => {
    const before = JSON.stringify(layout.boxes);
    const masses = deriveCityMasses(layout);
    const repeated = deriveBuildingIdentities({ layout, ads: emptyAds });
    expect(identities.length).toBe(24);
    expect(new Set(identities.map(row => row.word)).size).toBe(24);
    expect(new Set(identities.map(row => row.buildingId)).size).toBe(24);
    expect(new Set(identities.map(row => row.hostMassIndex)).size).toBe(24);
    expect(new Set(identities.map(row => row.font))).toEqual(new Set(['geometric', 'optimer', 'mono']));
    for (const identity of identities) {
      expect(identity.word).toMatch(/^[A-Z]+$/);
      expect(masses[identity.hostMassIndex]!.layer ?? 0).toBeLessThan(2);
      expect(deriveFacadeFaces(layout)).toContain(identity.face);
    }
    expect(identities.find(row => row.word === 'WARDEN')?.font).toBe('geometric');
    expect(identities.find(row => row.word === 'VELA')?.font).toBe('optimer');
    expect(identities.find(row => row.word === 'MERIDIAN')?.font).toBe('mono');
    expect(repeated).toEqual(identities);
    expect(deriveBuildingIdentities({ layout, ads: emptyAds, maxCount: 3 })).toEqual(identities.slice(0, 3));
    expect(deriveBuildingIdentities({ layout, ads: emptyAds, maxCount: 0 })).toEqual([]);
    expect(JSON.stringify(layout.boxes)).toBe(before);
  });

  it('fits every actual letter inside one real mass face and its signed local wall reservation', () => {
    const masses = deriveCityMasses(layout);
    const solids = new Map(layout.boxes.filter(row => row.sourceKind === 0).map(row => [row.sourceIndex, row]));
    for (const identity of identities) {
      const mass = masses[identity.hostMassIndex]!;
      const matrix = new THREE.Matrix4().fromArray(solids.get(identity.hostMassIndex)!.matrix);
      const inverse = matrix.clone().invert();
      const geometry = buildBuildingIdentityGeometry([identity]);
      try {
        const positions = geometry.getAttribute('position');
        const normal = new THREE.Vector3(...identity.worldPose.normal);
        const wall = new THREE.Vector3(...identity.worldPose.position).addScaledVector(normal, -0.08);
        const bounds = { minU: Infinity, maxU: -Infinity, minY: Infinity, maxY: -Infinity,
          minRelief: Infinity, maxRelief: -Infinity };
        const decoded = identity.bay[2] > 0 ? identity.bay[3] > 0 ? 0 : 1 : identity.bay[3] > 0 ? 2 : 3;
        const xNormal = decoded < 2;
        for (let index = 0; index < positions.count; index += 1) {
          const world = new THREE.Vector3().fromBufferAttribute(positions, index);
          const local = world.clone().applyMatrix4(inverse);
          const u = xNormal ? local.z * mass.depth : local.x * mass.width;
          const y = local.y * mass.height;
          bounds.minU = Math.min(bounds.minU, u); bounds.maxU = Math.max(bounds.maxU, u);
          bounds.minY = Math.min(bounds.minY, y); bounds.maxY = Math.max(bounds.maxY, y);
          const relief = world.sub(wall).dot(normal);
          bounds.minRelief = Math.min(bounds.minRelief, relief); bounds.maxRelief = Math.max(bounds.maxRelief, relief);
          expect(Math.abs(u - identity.bay[0]), `${identity.word}: horizontal bay`).toBeLessThan(Math.abs(identity.bay[2]) - 3.9);
          expect(Math.abs(y - identity.bay[1]), `${identity.word}: vertical bay`).toBeLessThan(Math.abs(identity.bay[3]) - 2.9);
          expect(Math.abs(local.y)).toBeLessThan(0.501);
          expect(Math.abs(xNormal ? local.z : local.x)).toBeLessThan(0.501);
          const outward = (xNormal ? local.x : local.z) * identity.face.outward;
          expect(outward).toBeGreaterThan(0.5);
          expect((outward - 0.5) * (xNormal ? mass.width : mass.depth)).toBeLessThan(0.6);
        }
        expect(bounds.maxU - bounds.minU).toBeCloseTo(identity.widthM, 2);
        expect(bounds.maxY - bounds.minY).toBeCloseTo(identity.heightM, 2);
        expect(bounds.minRelief).toBeCloseTo(0.08, 2);
        expect(bounds.maxRelief).toBeCloseTo(0.58, 2);
        expect(identity.wallRect.u0).toBeGreaterThan(identity.face.u0);
        expect(identity.wallRect.u1).toBeLessThan(identity.face.u1);
        expect(identity.wallRect.y0).toBeGreaterThan(identity.face.y0);
        expect(identity.wallRect.y1).toBeLessThan(identity.face.y1);
      } finally { geometry.dispose(); }
    }
  });

  it('removes a real selected face when a final world-space ad covers its whole available wall', () => {
    const target = identities[0]!;
    const face = target.face;
    const wallWidth = face.u1 - face.u0 + 1000;
    const wallHeight = face.y1 - face.y0 + 1000;
    const ad = new THREE.PlaneGeometry(wallWidth, wallHeight);
    const normal = new THREE.Vector3(...target.worldPose.normal);
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    const centre = new THREE.Vector3(...target.worldPose.position);
    try {
      ad.applyQuaternion(rotation).translate(centre.x, centre.y, centre.z);
      const bounds = ad.getAttribute('position');
      const uploadedCentre = new THREE.Vector3();
      for (let index = 0; index < bounds.count; index += 1) uploadedCentre.add(new THREE.Vector3().fromBufferAttribute(bounds, index));
      uploadedCentre.divideScalar(bounds.count);
      const ads: BuildingIdentityAds = { centres: uploadedCentre.toArray(), normals: [normal.x, normal.z], sizes: [wallWidth, wallHeight] };
      const replanned = deriveBuildingIdentities({ layout, ads });
      expect(replanned.length).toBe(24);
      expect(replanned.some(row => row.hostMassIndex === target.hostMassIndex)).toBe(false);
      expect(replanned).not.toEqual(identities);
    } finally { ad.dispose(); }
  });

  it('keeps every complete reserved letter volume clear of all current physical masses and trims', () => {
    expect(layout.boxes.length).toBeGreaterThan(22000);
    for (const identity of identities) expect(contactBlockers(identity, layout.boxes), identity.word).toEqual([]);
  });

  it('rejects a previously clear host when a real affine trim blocks its letters', () => {
    const target = identities[0]!;
    expect(contactBlockers(target, layout.boxes)).toEqual([]);
    const source = layout.boxes.find(row => row.sourceKind === 1)!;
    const matrix = letterPrism(target);
    const scale = new THREE.Vector3().setFromMatrixScale(matrix);
    matrix.scale(new THREE.Vector3((target.face.u1 - target.face.u0 + 1000) * 3 / scale.x,
      (target.face.y1 - target.face.y0 + 1000) * 3 / scale.y, 1));
    const packed = matrix.elements.map(Math.fround);
    const box = new THREE.BoxGeometry(1, 1, 1);
    let blocker: SkyriverSolidComponent;
    try {
      box.applyMatrix4(new THREE.Matrix4().fromArray(packed));
      box.computeBoundingBox();
      const bounds = box.boundingBox!;
      blocker = { ...source, matrix: Object.freeze(packed), minX: bounds.min.x, maxX: bounds.max.x,
        minY: bounds.min.y, maxY: bounds.max.y, minZ: bounds.min.z, maxZ: bounds.max.z };
    } finally { box.dispose(); }
    const blocked = { ...layout, boxes: layout.boxes.map(row => row.id === source.id ? blocker : row) };
    expect(contactBlockers(target, blocked.boxes)).toContain(source.id);
    const replanned = deriveBuildingIdentities({ layout: blocked, ads: emptyAds });
    expect(replanned.length).toBe(24);
    expect(replanned.some(row => row.hostMassIndex === target.hostMassIndex)).toBe(false);
    for (const identity of replanned) expect(contactBlockers(identity, blocked.boxes), identity.word).toEqual([]);
  });

  it('builds real extruded stock fonts with lit outward caps and dark returns in one group-free batch', () => {
    const geometry = buildBuildingIdentityGeometry(identities);
    try {
      expect(geometry.index).toBeNull();
      expect(geometry.groups).toEqual([]);
      const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
      expect(position.count).toBeGreaterThan(10000);
      expect(position.count).toBeLessThan(500000);
      expect(position.count % 3).toBe(0);
      const dimensions: Readonly<Record<string, number>> = { position: 3, normal: 3, aDetailLocal: 3,
        aDetailKind: 1, aDetailSlot: 1, aDetailLens: 1, aDetailColor: 3, aDetailGlow: 3, aDetailStroke: 1 };
      expect(Object.keys(geometry.attributes).sort()).toEqual(Object.keys(dimensions).sort());
      for (const [name, size] of Object.entries(dimensions)) {
        const attribute = geometry.getAttribute(name);
        expect(attribute.itemSize, name).toBe(size);
        expect(attribute.count, name).toBe(position.count);
        expect(Array.from(attribute.array).every(Number.isFinite), name).toBe(true);
      }
      let offset = 0, fronts = 0, sides = 0, backs = 0;
      const glow = geometry.getAttribute('aDetailGlow'), color = geometry.getAttribute('aDetailColor');
      for (const identity of identities) {
        const single = buildBuildingIdentityGeometry([identity]);
        const count = single.getAttribute('position').count;
        single.dispose();
        const outward = new THREE.Vector3(...identity.worldPose.normal);
        for (let index = offset; index < offset + count; index += 1) {
          const n = new THREE.Vector3().fromBufferAttribute(normal, index);
          const alignment = n.dot(outward);
          const emitted = new THREE.Vector3().fromBufferAttribute(glow, index);
          expect(n.length()).toBeCloseTo(1, 5);
          if (emitted.lengthSq() > 0) {
            fronts += 1;
            expect(alignment).toBeGreaterThan(0.999);
            expect(emitted.toArray()).toEqual(identity.glowColor.map(Math.fround));
            expect(new THREE.Vector3().fromBufferAttribute(color, index).toArray()).toEqual(identity.faceColor.map(Math.fround));
          } else if (alignment < -0.999) {
            backs += 1;
            expect(emitted.lengthSq()).toBe(0);
            expect(new THREE.Vector3().fromBufferAttribute(color, index).toArray(), `${identity.word}:rear-albedo`)
              .toEqual(identity.sideColor.map(Math.fround));
          } else {
            sides += 1;
            expect(emitted.lengthSq()).toBe(0);
            expect(new THREE.Vector3().fromBufferAttribute(color, index).toArray(), `${identity.word}:side-albedo`)
              .toEqual(identity.sideColor.map(Math.fround));
          }
          expect(geometry.getAttribute('aDetailKind').getX(index)).toBe(1);
          expect(geometry.getAttribute('aDetailSlot').getX(index)).toBe(-1);
          expect(geometry.getAttribute('aDetailLens').getX(index)).toBe(0);
        }
        offset += count;
      }
      expect(fronts).toBeGreaterThan(1000);
      expect(sides).toBeGreaterThan(1000);
      expect(backs).toBeGreaterThan(1000);
    } finally { geometry.dispose(); }
  });
});
