import { beforeAll, describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { TrafficInteraction, newTrafficMotionResult } from '../src/render/trafficInteraction';
import { createTrafficEscortClearance, type TrafficWorldPoint } from '../src/render/trafficBlockClearance';
import { motionBank } from '../src/render/thrustControl';

const STEP = 1 / 30;
const source = (_id: number, time: number, out: TrafficWorldPoint) => {
  out.x = -100 + 80 * time; out.y = 20000; out.z = 0;
  return out;
};
let clearance: ReturnType<typeof createTrafficEscortClearance>;
beforeAll(() => { clearance = createTrafficEscortClearance(424242); }, 60000);

function create() { return new TrafficInteraction(source, clearance, 1); }
function update(interaction: TrafficInteraction, time: number) {
  interaction.setPlayerMotion({ timeS: time, position: { x: 0, y: 20000, z: 0 },
    velocity: { x: 0, y: 0, z: 0 }, radiusM: 8 });
  interaction.begin(time); interaction.consider(0, 8, time);
  return resolve(interaction, time);
}
function resolve(interaction: TrafficInteraction, time: number) {
  const result = newTrafficMotionResult();
  interaction.resolve(0, time, source(0, time, { x: 0, y: 0, z: 0 }), result, true);
  const evidence = new Float64Array(16);
  interaction.writeEvidence(0, time, result, evidence);
  return { time, ...result, active: interaction.has(0), evidence: Array.from(evidence) };
}
function trace(interaction = create()) {
  return Array.from({ length: 181 }, (_, tick) => update(interaction, tick * STEP));
}
const derivative = (rows: Vector3[]) => rows.slice(1).map((row, i) => row.clone().sub(rows[i]!).divideScalar(STEP));
const maximum = (rows: Vector3[]) => Math.max(...rows.map(row => row.length()));

describe('accepted traffic response motion', () => {
  it.each(['straight', 'curved'] as const)('keeps native %s motion when a sensor admits between fixed ticks', kind => {
    const sample = kind === 'straight' ? source : (_id: number, time: number, out: TrafficWorldPoint) => {
      const angle = 0.05 * time + 0.01 * time * time;
      out.x = -100 + 1600 * Math.sin(angle); out.y = 20000; out.z = 1600 * (1 - Math.cos(angle));
      return out;
    };
    const interaction = new TrafficInteraction(sample, clearance, 1);
    const at = (time: number) => {
      const out = newTrafficMotionResult();
      interaction.resolve(0, time, sample(0, time, { x: 0, y: 0, z: 0 }), out, true);
      return out;
    };
    interaction.setPlayerMotion({ timeS: 0, position: { x: 0, y: 20000, z: 40 },
      velocity: { x: 0, y: 0, z: 0 }, radiusM: 8 });
    interaction.begin(0); interaction.consider(0, 8, 0);
    expect(interaction.has(0)).toBe(false);
    const time = 0.08, before = at(time);
    interaction.setPlayerMotion({ timeS: time, position: { x: 0, y: 20000, z: 0 },
      velocity: { x: 0, y: 0, z: 0 }, radiusM: 8 });
    interaction.begin(time);
    expect(interaction.has(0)).toBe(true);
    const after = at(time);
    expect(new Vector3(after.x, after.y, after.z).distanceTo(new Vector3(before.x, before.y, before.z))).toBeLessThan(0.002);
    expect(new Vector3(after.vx, after.vy, after.vz).distanceTo(new Vector3(before.vx, before.vy, before.vz))).toBeLessThan(0.01);
    expect(Math.abs(after.bank - before.bank)).toBeLessThan(0.001);
    if (kind === 'curved') expect(Math.abs(before.bank)).toBeGreaterThan(0.2);
    const a = at(time - 0.001), b = at(time + 0.001);
    const tangent = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z).divideScalar(0.002);
    expect(tangent.x).toBeGreaterThan(79.9);
    expect(tangent.distanceTo(new Vector3(after.vx, after.vy, after.vz))).toBeLessThan(0.01);
  });

  it('keeps native bank, angular rate, and acceleration at curved-source admission', () => {
    const curve = (_id: number, time: number, out: TrafficWorldPoint) => {
      const angle = 0.2 * time + 0.02 * time * time;
      out.x = -100 + 400 * Math.sin(angle); out.y = 20000; out.z = 400 * (1 - Math.cos(angle));
    };
    const interaction = new TrafficInteraction(curve, clearance, 1);
    const position = { x: -100, y: 20000, z: 0 };
    const native = newTrafficMotionResult(), admitted = newTrafficMotionResult();
    interaction.resolve(0, 0, position, native, true);
    const renderedBank = (motion: ReturnType<typeof newTrafficMotionResult>) => motion.bank
      ?? motionBank(motion.yawRate, Math.hypot(motion.vx, motion.vy, motion.vz));
    expect(Math.abs(renderedBank(native))).toBeGreaterThan(0.2);
    expect(Math.abs(native.yawRate)).toBeGreaterThan(0.1);
    expect(Math.abs(native.acceleration)).toBeGreaterThan(10);
    interaction.setPlayerMotion({ timeS: 0, position: { x: 0, y: 20000, z: 12 },
      velocity: { x: 0, y: 0, z: 0 }, radiusM: 8 });
    interaction.begin(0); interaction.consider(0, 8, 0);
    expect(interaction.has(0)).toBe(true);
    interaction.resolve(0, 0, position, admitted, true);
    for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yawRate', 'acceleration'] as const) {
      expect(admitted[key], key).toBeCloseTo(native[key], 10);
    }
    expect(renderedBank(admitted)).toBeCloseTo(renderedBank(native), 10);
  });

  it('keeps bank continuous when a recovered curved source returns to native motion', () => {
    const curve = (_id: number, time: number, out: TrafficWorldPoint) => {
      out.x = -100 + 80 * time; out.y = 20000; out.z = 12 * Math.sin(time * 0.4);
    };
    const interaction = new TrafficInteraction(curve, clearance, 1);
    let previous: ReturnType<typeof newTrafficMotionResult> | null = null;
    let wasActive = false, releases = 0, nonzeroBank = 0;
    for (let tick = 0; tick <= 1800; tick++) {
      const time = tick * STEP;
      interaction.setPlayerMotion({ timeS: time, position: { x: 0, y: 20000, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }, radiusM: 8 });
      interaction.begin(time); interaction.consider(0, 8, time);
      const position = { x: 0, y: 0, z: 0 }, motion = newTrafficMotionResult();
      curve(0, time, position);
      interaction.resolve(0, time, position, motion, true);
      const active = interaction.has(0);
      if (active && Math.abs(motion.bank) > 0.02) nonzeroBank++;
      if (wasActive && !active && previous !== null) {
        releases++;
        expect(Math.abs(motion.bank - previous.bank) / STEP).toBeLessThanOrEqual(0.550001);
        const speed = Math.hypot(previous.vx, previous.vy, previous.vz);
        expect(Math.hypot(motion.x - previous.x, motion.y - previous.y, motion.z - previous.z))
          .toBeLessThanOrEqual(speed * STEP + 0.05);
      }
      previous = motion; wasActive = active;
    }
    expect(nonzeroBank).toBeGreaterThan(10);
    expect(releases).toBe(1);
  });

  it.each(['ramp', 'rapid'] as const)('releases a physically quiet response within two seconds under %s native bank', kind => {
    const curve = (_id: number, time: number, out: TrafficWorldPoint) => {
      const elapsed = Math.max(0, time - 15);
      out.x = -100 + 80 * time; out.y = 20000;
      out.z = kind === 'ramp' ? 0.0785 * elapsed ** 3 : 0.3 * (Math.sin(6 * elapsed) - 6 * elapsed);
    };
    const interaction = new TrafficInteraction(curve, clearance, 1);
    const native = new TrafficInteraction(curve, clearance, 1);
    let quietTime: number | null = null, releaseTime: number | null = null;
    let priorBank = 0, priorNativeBank = 0, wasActive = false, activeSamples = 0;
    const nativeRamp: number[] = [];
    const rows: { time: number; active: boolean; bank: number; nativeBank: number; positionError: number; velocityError: number }[] = [];
    for (let tick = 0; tick <= 1200; tick++) {
      const time = tick * STEP, position = { x: 0, y: 0, z: 0 };
      curve(0, time, position);
      const reference = newTrafficMotionResult(), motion = newTrafficMotionResult();
      native.resolve(0, time, position, reference, true);
      interaction.setPlayerMotion({ timeS: time, position: { x: 0, y: 20000, z: 0 },
        velocity: { x: 0, y: 0, z: 0 }, radiusM: 8 });
      interaction.begin(time); interaction.consider(0, 8, time);
      interaction.resolve(0, time, position, motion, true);
      const active = interaction.has(0), evidence = new Float64Array(16);
      interaction.writeEvidence(0, time, motion, evidence);
      if (active) activeSamples++;
      const positionError = Math.hypot(motion.x - reference.x, motion.y - reference.y, motion.z - reference.z);
      const velocityError = Math.hypot(motion.vx - reference.vx, motion.vy - reference.vy, motion.vz - reference.vz);
      rows.push({ time, active, bank: motion.bank, nativeBank: reference.bank, positionError, velocityError });
      if (quietTime === null && active && evidence[13] === 2 && positionError < 0.025 && velocityError < 0.02) quietTime = time;
      if (quietTime !== null && time > quietTime && time <= quietTime + 2) {
        nativeRamp.push((reference.bank - priorNativeBank) / STEP);
      }
      if (wasActive && !active && releaseTime === null) {
        releaseTime = time;
        // A completed release can occur before the stricter observation threshold.
        if (quietTime === null) quietTime = time;
        if (kind === 'ramp') expect(Math.abs(motion.bank - priorBank) / STEP).toBeLessThanOrEqual(0.550001);
        // Remove the native route's own bank change before measuring the release step.
        expect(Math.abs((motion.bank - priorBank) - (reference.bank - priorNativeBank))).toBeLessThan(0.01);
        expect(positionError).toBeLessThan(0.03);
      }
      priorBank = motion.bank; priorNativeBank = reference.bank; wasActive = active;
      if (quietTime !== null && time > quietTime + 2.1) break;
    }
    if (process.env.SKYRIVER_RELEASE_TRACE) writeFileSync(process.env.SKYRIVER_RELEASE_TRACE + '-' + kind + '.json',
      JSON.stringify({ quietTime, releaseTime, nativeRamp, rows }, null, 2) + '\n');
    expect(activeSamples).toBeGreaterThan(100);
    expect(quietTime).not.toBeNull();
    expect(nativeRamp.length).toBeGreaterThanOrEqual(59);
    if (kind === 'ramp') expect(Math.min(...nativeRamp)).toBeGreaterThanOrEqual(0.02);
    else expect(Math.max(...nativeRamp.map(Math.abs))).toBeGreaterThan(0.55);
    expect(releaseTime).not.toBeNull();
    expect(releaseTime! - quietTime!).toBeLessThanOrEqual(2);
  });

  it('bounds actual path acceleration and jerk through admission, escape, and recovery', () => {
    const rows = trace();
    expect(rows.filter(row => row.active).length).toBeGreaterThan(120);
    const positions = rows.map(row => new Vector3(row.x, row.y, row.z));
    const acceleration = derivative(derivative(positions)), jerk = derivative(acceleration);
    const measured = { maxAcceleration: maximum(acceleration), maxJerk: maximum(jerk),
      minimumPlayerDistance: Math.min(...positions.map(position => Math.hypot(position.x, position.z))) };
    if (process.env.SKYRIVER_MOTION_TRACE) writeFileSync(process.env.SKYRIVER_MOTION_TRACE,
      JSON.stringify({ measured, rows }, null, 2) + '\n');
    // A linear source has no native curvature. Offset and phase bounds add.
    expect(measured.maxAcceleration).toBeLessThanOrEqual(90.5);
    expect(measured.maxJerk).toBeLessThanOrEqual(282);
    expect(measured.minimumPlayerDistance).toBeGreaterThanOrEqual(16);
    for (const row of rows) expect(clearance.isClear(row.x, row.y, row.z, 8)).toBe(true);
    for (let i = 1; i < rows.length; i++) {
      expect(Math.abs(rows[i]!.bank - rows[i - 1]!.bank) / STEP).toBeLessThanOrEqual(0.550001);
    }
  });

  it('bounds the separate response offset acceleration and jerk', () => {
    const offsets = trace().map(row => new Vector3(...row.evidence.slice(10, 13) as [number, number, number]));
    const acceleration = derivative(derivative(offsets)), jerk = derivative(acceleration);
    expect(maximum(offsets)).toBeGreaterThan(1);
    expect(maximum(acceleration)).toBeLessThanOrEqual(45.01);
    expect(maximum(jerk)).toBeLessThanOrEqual(140.1);
  });

  it('uses the derivative of the accepted fractional path for velocity and heading', () => {
    const interaction = create();
    update(interaction, 0);
    let count = 0;
    for (let tick = 1; tick < 90; tick++) {
      const time = (tick + 0.5) * STEP;
      const centre = update(interaction, time);
      const epsilon = 1e-3;
      const before = resolve(interaction, time - epsilon), after = resolve(interaction, time + epsilon);
      const tangent = new Vector3(after.x - before.x, after.y - before.y, after.z - before.z).divideScalar(2 * epsilon);
      const velocity = new Vector3(centre.vx, centre.vy, centre.vz);
      const ulp = (n: number) => n === 0 ? 2 ** -149 : 2 ** (Math.floor(Math.log2(Math.abs(n))) - 23);
      const roundoff = ['x', 'y', 'z'].map((axis, index) => {
        const a = before[axis as 'x' | 'y' | 'z'], b = after[axis as 'x' | 'y' | 'z'];
        return a === b && velocity.getComponent(index) === 0 ? 0 : (ulp(a) + ulp(b)) / (2 * epsilon);
      });
      // Endpoints use Float32 clearance. A cubic central difference adds J*h*h/6.
      const errorBound = Math.hypot(...roundoff) + 282 * epsilon * epsilon / 6 + 1e-6;
      expect(tangent.distanceTo(velocity)).toBeLessThanOrEqual(errorBound);
      expect('headingX' in centre && 'headingY' in centre && 'headingZ' in centre).toBe(true);
      if ('headingX' in centre && 'headingY' in centre && 'headingZ' in centre) {
        const heading = new Vector3(Number(centre.headingX), Number(centre.headingY), Number(centre.headingZ));
        expect(heading.length()).toBeGreaterThan(0.5);
        expect(heading.normalize().dot(tangent.normalize())).toBeGreaterThan(0.9999);
      }
      count++;
    }
    expect(count).toBe(89);
  });

  it('repeats one time exactly and reproduces the path after a rewind', () => {
    const interaction = create(), first = trace(interaction);
    expect(update(interaction, 6)).toEqual(update(interaction, 6));
    const replay = trace(interaction);
    expect(replay).toEqual(first);
    expect(trace()).toEqual(first);
  });

  it('keeps fixed accepted endpoints equal at 30, 60, and 120 render frames per second', () => {
    const expected = trace();
    for (const rate of [60, 120]) {
      const interaction = create(), actual: ReturnType<typeof update>[] = [];
      for (let frame = 0; frame <= 6 * rate; frame++) {
        const fixed = frame % (rate / 30) === 0;
        const time = fixed ? (frame / (rate / 30)) * STEP : frame / rate;
        const row = update(interaction, time);
        if (fixed) actual.push(row);
      }
      expect(actual).toEqual(expected);
    }
  });
});
