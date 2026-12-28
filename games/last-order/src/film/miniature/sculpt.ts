import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

import { joint, type Joint } from "./handoff";

export type V = readonly [number, number, number];
export type Finish = "paint" | "iron" | "brass" | "wood" | "cloth" | "ceramic" | "paper" | "glass" | "light" | "skin" | "stone" | "food";
export interface Surface {
  color: string;
  finish: Finish;
  glow?: number;
  /** Multiplier for surface samples per square metre. */
  density?: number;
}

export interface Part {
  geometry: THREE.BufferGeometry;
  surface: Surface;
  subject: string;
  motion: Joint;
}

export class Sculpt {
  readonly parts: Part[] = [];
  subject = "alley";
  motion: Joint = joint.still;

  mesh(geometry: THREE.BufferGeometry, surface: Surface) {
    this.parts.push({ geometry, surface, subject: this.subject, motion:this.motion });
  }

  private place(geometry: THREE.BufferGeometry, center: V, surface: Surface, rotation: V = [0, 0, 0]) {
    geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    geometry.translate(...center);
    this.mesh(geometry, surface);
  }

  oval(center: V, radii: V, surface: Surface, rotation?: V) {
    const shape = new THREE.SphereGeometry(1, 28, 18);
    shape.scale(...radii);
    this.place(shape, center, surface, rotation);
  }

  box(center: V, size: V, surface: Surface, radius = 0, rotation?: V) {
    const shape = radius > 0
      ? new RoundedBoxGeometry(...size, 2, Math.min(radius, Math.min(...size) * .49))
      : new THREE.BoxGeometry(...size);
    this.place(shape, center, surface, rotation);
  }

  rod(start: V, end: V, rStart: number, rEnd: number, surface: Surface) {
    const a = new THREE.Vector3(...start), b = new THREE.Vector3(...end);
    const axis = b.clone().sub(a);
    const shape = new THREE.CylinderGeometry(rEnd, rStart, axis.length(), 20, 1);
    shape.userData.strandRadius = Math.max(rStart, rEnd);
    shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()));
    shape.translate(...a.lerp(b, .5).toArray());
    this.mesh(shape, surface);
  }

  tube(points: readonly V[], radius: number, surface: Surface) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    const shape = new THREE.TubeGeometry(curve, Math.max(8, points.length * 5), radius, 10, false);
    shape.userData.strandRadius = radius;
    this.mesh(shape, surface);
  }

  ring(center: V, normal: V, majorRadius: number, tubeRadius: number, surface: Surface) {
    const shape = new THREE.TorusGeometry(majorRadius, tubeRadius, 10, 48);
    shape.userData.strandRadius = tubeRadius;
    shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...normal).normalize()));
    shape.translate(...center);
    this.mesh(shape, surface);
  }

  lathe(center: V, profile: readonly (readonly [number, number])[], surface: Surface, rotation?: V) {
    const shape = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 48);
    this.place(shape, center, surface, rotation);
  }
}
