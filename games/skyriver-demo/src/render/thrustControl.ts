export interface ThrustControl {
  yaw: number;
  pitch: number;
}

const clamp = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value));

/** Signed angular velocity from two accepted horizontal motion vectors. */
export function motionYawRate(ax: number, az: number, bx: number, bz: number, dt: number): number {
  if (dt <= 0 || Math.hypot(ax, az) < 0.01 || Math.hypot(bx, bz) < 0.01) return 0;
  return Math.atan2(az * bx - ax * bz, ax * bx + az * bz) / dt;
}

/** A bounded visual control demand. It does not change the flight simulation. */
export function writeThrustControl(yawRate: number, pitchRate: number, out: ThrustControl): void {
  out.yaw = clamp(yawRate / 0.65, 1);
  out.pitch = clamp(pitchRate / 0.55, 1);
}

/** Bank follows lateral acceleration. Keep the near hull inside its swept sphere. */
export function motionBank(yawRate: number, speed: number): number {
  return -clamp(Math.atan(yawRate * speed / 15.7), 0.35);
}
