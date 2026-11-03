import type * as THREE from 'three';

export type StudyVariant = 'district' | 'slabs';
export type StudyLayer = 'platforms' | 'bridges' | 'transit' | 'names' | 'ads' | 'details';
export type StudyView = 'arrival' | 'public' | 'transit' | 'aerial';
export type Point3 = readonly [number, number, number];
export interface CameraView { readonly position: Point3; readonly target: Point3; }
export interface StudyBlock {
  readonly root: THREE.Group;
  readonly layers: Readonly<Record<StudyLayer, THREE.Group>>;
  readonly views: Readonly<Record<StudyView, CameraView>>;
  readonly metrics: { readonly buildings: number; readonly bridges: number; readonly parts: number; readonly windows: number; };
  update(timeSeconds: number): void;
  setNight(night: boolean): void;
  dispose(): void;
}
