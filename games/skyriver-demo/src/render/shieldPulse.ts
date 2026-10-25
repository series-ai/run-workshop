/**
 * @file shieldPulse.ts — arcade contact response: building-surface impact shield pulse.
 *
 * Visual companion to the sim's contact response (pure tick event `skyriver.shield`).
 * On trigger, anchors a flat radial/hexagonal wireframe energy ripple onto the struck
 * building surface at the contact point for ~0.45s, expanding along the wall face.
 *
 * Kept outside `city.group` so it does not alter tower draw-batch hashes.
 * Set `mesh.visible = false` when inactive so it consumes zero draw calls during cruise.
 */
import * as THREE from 'three';
import { skyriverDeclareStageRole } from './stageRoles';

export interface SkyriverShieldPulse {
  readonly mesh: THREE.Mesh;
  readonly active: boolean;
  trigger(origin: { readonly x: number; readonly y: number; readonly z: number }): void;
  orient?(nx: number, ny: number, nz: number): void;
  update(deltaSeconds: number): void;
  dispose(): void;
}

export const SHIELD_PULSE_DURATION_S = 0.45;
export const SHIELD_PULSE_INITIAL_RADIUS_M = 6.2;
export const SHIELD_PULSE_MAX_SCALE = 2.2;

function createSurfaceImpactGeometry(radiusM: number): THREE.BufferGeometry {
  const geo = new THREE.RingGeometry(radiusM * 0.12, radiusM, 18, 4);
  const pos = geo.attributes.position!;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const rNorm = Math.min(1, Math.hypot(x, y) / Math.max(radiusM, 1e-3));
    const domeZ = Math.cos(rNorm * Math.PI * 0.5) * 0.42 + 0.08;
    pos.setZ(i, domeZ);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export function createSkyriverShieldPulse(): SkyriverShieldPulse {
  const geometry = createSurfaceImpactGeometry(SHIELD_PULSE_INITIAL_RADIUS_M);
  const material = new THREE.MeshBasicMaterial({
    color: 0x55ccff,
    wireframe: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'skyriver.shieldPulse';
  mesh.visible = false;
  mesh.frustumCulled = false;
  skyriverDeclareStageRole(mesh, 'transparent');

  let active = false;
  let elapsed = 0;
  const normalVec = new THREE.Vector3(0, 0, 1);
  const defaultAxis = new THREE.Vector3(0, 0, 1);

  return {
    get mesh() {
      return mesh;
    },
    get active() {
      return active;
    },
    trigger(origin: { readonly x: number; readonly y: number; readonly z: number }) {
      active = true;
      elapsed = 0;
      mesh.visible = true;
      mesh.position.set(origin.x, origin.y, origin.z);
      mesh.scale.setScalar(1.0);
      material.opacity = 0.95;
    },
    update(deltaSeconds: number) {
      if (!active) return;
      elapsed += deltaSeconds;
      if (elapsed >= SHIELD_PULSE_DURATION_S) {
        active = false;
        mesh.visible = false;
        material.opacity = 0;
        return;
      }
      const progress = elapsed / SHIELD_PULSE_DURATION_S;
      const easeOut = 1 - Math.pow(1 - progress, 2);
      const currentScale = 1.0 + easeOut * (SHIELD_PULSE_MAX_SCALE - 1.0);
      mesh.scale.setScalar(currentScale);
      material.opacity = Math.max(0, (1.0 - progress) * 0.95);
    },
    dispose() {
      active = false;
      mesh.visible = false;
      geometry.dispose();
      material.dispose();
      if (mesh.parent) {
        mesh.parent.remove(mesh);
      }
    },
    orient(nx: number, ny: number, nz: number) {
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-4) {
        normalVec.set(nx / len, ny / len, nz / len);
        mesh.quaternion.setFromUnitVectors(defaultAxis, normalVec);
      }
    },
  };
}
