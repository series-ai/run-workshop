/**
 * @file shieldPulse.ts — arcade contact response: expanding wireframe shield pulse.
 *
 * Visual companion to the sim's contact response (pure tick event `skyriver.shield`).
 * On trigger, expands an additive energy shell around the flyer position for ~0.45s,
 * with fast expansion and fading opacity.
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
  update(deltaSeconds: number): void;
  dispose(): void;
}

export const SHIELD_PULSE_DURATION_S = 0.45;
export const SHIELD_PULSE_INITIAL_RADIUS_M = 16;
export const SHIELD_PULSE_MAX_SCALE = 2.4;

export function createSkyriverShieldPulse(): SkyriverShieldPulse {
  const geometry = new THREE.IcosahedronGeometry(SHIELD_PULSE_INITIAL_RADIUS_M, 2);
  const material = new THREE.MeshBasicMaterial({
    color: 0x55ccff,
    wireframe: true,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'skyriver.shieldPulse';
  mesh.visible = false;
  mesh.frustumCulled = false;
  skyriverDeclareStageRole(mesh, 'transparent');

  let active = false;
  let elapsed = 0;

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
  };
}
