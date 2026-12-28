import type { SplatBuffers, SplatGroupCode } from "./types.js";

export function createSplatBuffers(capacity: number): SplatBuffers {
  if (!Number.isInteger(capacity) || capacity <= 0) {
    throw new Error(`Expected positive integer capacity, received ${capacity}`);
  }
  return {
    capacity,
    count: 0,
    positions: new Float32Array(capacity * 3),
    scales: new Float32Array(capacity * 3),
    quaternions: new Float32Array(capacity * 4),
    colors: new Float32Array(capacity * 3),
    opacities: new Float32Array(capacity),
    groups: new Uint8Array(capacity),
    reflectable: new Uint8Array(capacity),
  };
}

export function pushSplatRaw(
  buf: SplatBuffers,
  px: number,
  py: number,
  pz: number,
  sx: number,
  sy: number,
  sz: number,
  qx: number,
  qy: number,
  qz: number,
  qw: number,
  cr: number,
  cg: number,
  cb: number,
  opacity: number,
  group: SplatGroupCode,
  reflectable: boolean,
): void {
  const idx = buf.count;
  if (idx >= buf.capacity) {
    throw new Error(`SplatBuffers capacity exceeded (${buf.capacity})`);
  }
  const i3 = idx * 3;
  const i4 = idx * 4;
  buf.positions[i3] = px;
  buf.positions[i3 + 1] = py;
  buf.positions[i3 + 2] = pz;
  buf.scales[i3] = sx;
  buf.scales[i3 + 1] = sy;
  buf.scales[i3 + 2] = sz;
  buf.quaternions[i4] = qx;
  buf.quaternions[i4 + 1] = qy;
  buf.quaternions[i4 + 2] = qz;
  buf.quaternions[i4 + 3] = qw;
  buf.colors[i3] = cr;
  buf.colors[i3 + 1] = cg;
  buf.colors[i3 + 2] = cb;
  buf.opacities[idx] = opacity;
  buf.groups[idx] = group;
  buf.reflectable[idx] = reflectable ? 1 : 0;
  buf.count = idx + 1;
}
