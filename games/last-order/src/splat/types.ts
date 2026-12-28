export const SPLAT_GROUP_ID = {
  alley: 0, stall: 1, steam: 6, rain: 7, ripples: 8, reflection: 10,
} as const;

export type SplatGroupCode = (typeof SPLAT_GROUP_ID)[keyof typeof SPLAT_GROUP_ID];
export type Vec3Tuple = readonly [number, number, number];

export interface SplatBuffers {
  readonly capacity: number;
  count: number;
  readonly positions: Float32Array;
  readonly scales: Float32Array;
  readonly quaternions: Float32Array;
  readonly colors: Float32Array;
  readonly opacities: Float32Array;
  readonly groups: Uint8Array;
  readonly reflectable: Uint8Array;
}
