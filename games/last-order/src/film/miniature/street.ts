import type { SplatBuffers } from "../../splat/types";

// The shop projects from the left wall where the lane bends toward the next block.
const yaw = -0.145;
export const streetCos = Math.cos(yaw);
export const streetSin = Math.sin(yaw);
export const streetOffset = 1.03;

// Intersect the camera ray with the inside faces of the two walls and the ends of the lane.
export function limitStreetDistance(x: number, z: number, dx: number, dz: number, requested: number) {
  const across = streetCos*(x-streetOffset) - streetSin*z;
  const along = streetSin*(x-streetOffset) + streetCos*z;
  const lateral = streetCos*dx - streetSin*dz;
  const forward = streetSin*dx + streetCos*dz;
  let range = requested;
  if (Math.abs(lateral) > 0.0001) {
    const wall = lateral > 0 ? 3.35 : -3.55;
    range = Math.min(range, (wall-across)/lateral);
  }
  if (Math.abs(forward) > 0.0001) {
    const end = forward > 0 ? 14 : -26;
    range = Math.min(range, (end-along)/forward);
  }
  return Math.max(.2, range);
}

export function alignStreet(frame: SplatBuffers, first: number) {
  const halfCos = Math.cos(yaw/2), halfSin = Math.sin(yaw/2);
  for (let i=first; i<frame.count; i++) {
    const p=i*3, q=i*4;
    const x=frame.positions[p]!, z=frame.positions[p+2]!;
    frame.positions[p] = streetOffset + streetCos*x + streetSin*z;
    frame.positions[p+2] = -streetSin*x + streetCos*z;
    const qx=frame.quaternions[q]!, qy=frame.quaternions[q+1]!;
    const qz=frame.quaternions[q+2]!, qw=frame.quaternions[q+3]!;
    frame.quaternions[q] = halfCos*qx + halfSin*qz;
    frame.quaternions[q+1] = halfCos*qy + halfSin*qw;
    frame.quaternions[q+2] = halfCos*qz - halfSin*qx;
    frame.quaternions[q+3] = halfCos*qw - halfSin*qy;
  }
}
