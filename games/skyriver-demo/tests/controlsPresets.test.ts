import { describe, expect, it } from 'vitest';
import { Matrix4, Vector3 } from 'three';
import { controlDemand, mouseAimAxes } from '../src/controls';
import { resolveControllerInput } from '../src/controller';
import { decodeInput, encodeInput, SKYRIVER_NEUTRAL_INPUT } from '../src/sim/input';
import { createSkyriverRunnerSession, decodeSkyriverInputStrict } from '../src/sim/session';
import { advanceState, createInitialState, createSkyriverSimConfig, FLYER_COLLISION_RADIUS_M, SKYRIVER_EVENT_SHIELD_PULSE, SKYRIVER_FLIGHT_BOUNDS } from '../src/sim/systems';

const TICK_MS = 1000 / 30;
type Preset = 'mouse' | 'legacy';
type Aim = { yaw: number; pitch: number };

async function fly(preset: Preset, codes: readonly string[], aim: Aim = { yaw: 0, pitch: 0 }) {
  const demand = controlDemand(preset, new Set(codes), aim);
  const session = createSkyriverRunnerSession(424242, 'freefly');
  try {
    await session.start();
    const before = session.runner.getRenderState().current.flight;
    session.setSteerAxes(demand.yaw, demand.pitch);
    session.setThrottle(demand.throttle);
    session.setBoost(demand.boost);
    session.setTranslationAxes(demand.strafe, demand.lift);
    session.setBrake(demand.brake);
    const input = session.peekInput();
    session.update(TICK_MS);
    const current = session.runner.getRenderState().current;
    expect(current.tick, 'LAB-CONTROLS-TICK-FLOOR: real session tick').toBe(1);
    expect(current.flight.speed, 'LAB-CONTROLS-SPEED-FLOOR: moving craft').toBeGreaterThanOrEqual(10);
    return { before, after: current.flight, demand, input };
  } finally { await session.dispose(); }
}

function angleDelta(after: number, before: number): number {
  const delta = after - before;
  return delta - Math.round(delta);
}

describe('mouse flight preset', () => {
  it('maps W and S to throttle through the real session without steering', async () => {
    const up = await fly('mouse', ['KeyW']);
    const down = await fly('mouse', ['KeyS']);
    expect(up.input.throttle, 'LAB-MOUSE-THROTTLE-FLOOR: full forward demand').toBe(1);
    expect(down.input.throttle).toBe(-1);
    expect(up.input.yawRate).toBe(0);
    expect(up.input.pitchRate).toBe(0);
    expect(down.input.yawRate).toBe(0);
    expect(down.input.pitchRate).toBe(0);
    expect(up.after.speed - down.after.speed, 'W and S speed separation').toBeCloseTo(17.6, 3);
    expect(up.after.yaw).toBeCloseTo(up.before.yaw, 5);
    expect(down.after.pitch).toBeCloseTo(down.before.pitch, 5);
  });

  it.each([
    ['left', 100, 500, 1, 0],
    ['right', 900, 500, -1, 0],
    ['up', 500, 100, 0, 1],
    ['down', 500, 900, 0, -1],
  ] as const)('aims %s without a pointer button through the real session', async (_name, x, y, yaw, pitch) => {
    const aim = mouseAimAxes(x, y, 1000, 1000);
    const result = await fly('mouse', [], aim);
    expect(Math.max(Math.abs(result.input.yawRate), Math.abs(result.input.pitchRate)), 'LAB-MOUSE-AIM-FLOOR: full pointer demand').toBe(1);
    expect(result.input.yawRate).toBe(yaw);
    expect(result.input.pitchRate).toBe(pitch);
    expect(angleDelta(result.after.yaw, result.before.yaw)).toBeCloseTo(yaw * 0.004, 5);
    expect(result.after.pitch - result.before.pitch).toBeCloseTo(pitch * 0.002, 5);
  });

  it('uses a central dead zone and a proportional edge aim', async () => {
    const center = mouseAimAxes(500, 500, 1000, 1000);
    const dead = mouseAimAxes(460, 540, 1000, 1000);
    const half = mouseAimAxes(280, 280, 1000, 1000);
    const result = await fly('mouse', [], half);
    expect(result.input.yawRate, 'LAB-MOUSE-HALF-AIM-FLOOR: nonzero proportional demand').toBe(0.5);
    expect(center).toEqual({ yaw: 0, pitch: 0 });
    expect(dead).toEqual({ yaw: 0, pitch: 0 });
    expect(half.yaw).toBeCloseTo(0.5, 10);
    expect(half.pitch).toBeCloseTo(0.5, 10);
    expect(angleDelta(result.after.yaw, result.before.yaw)).toBeCloseTo(0.002, 5);
    expect(result.after.pitch - result.before.pitch).toBeCloseTo(0.001, 5);
  });

  it('maps A and D to lateral motion without changing heading', async () => {
    const neutral = await fly('mouse', []);
    const left = await fly('mouse', ['KeyA']);
    const right = await fly('mouse', ['KeyD']);
    const yaw = neutral.before.yaw * Math.PI * 2;
    const leftOffset = -(left.after.x - neutral.after.x) * Math.cos(yaw) + (left.after.z - neutral.after.z) * Math.sin(yaw);
    const rightOffset = -(right.after.x - neutral.after.x) * Math.cos(yaw) + (right.after.z - neutral.after.z) * Math.sin(yaw);
    expect(rightOffset, 'LAB-MOUSE-STRAFE-FLOOR: lateral travel in metres').toBeGreaterThanOrEqual(0.5);
    expect(-leftOffset, 'LAB-MOUSE-STRAFE-LEFT-FLOOR: lateral travel in metres').toBeGreaterThanOrEqual(0.5);
    expect(left.input.strafe).toBe(-1);
    expect(right.input.strafe).toBe(1);
    expect(left.input.yawRate).toBe(0);
    expect(right.input.yawRate).toBe(0);
    expect(left.after.yaw).toBeCloseTo(neutral.after.yaw, 5);
    expect(right.after.yaw).toBeCloseTo(neutral.after.yaw, 5);
    expect(leftOffset).toBeCloseTo(-rightOffset, 3);
    expect(rightOffset).toBeCloseTo(1.5, 3);
  });

  it('maps Space and C to vertical motion without changing pitch', async () => {
    const neutral = await fly('mouse', []);
    const up = await fly('mouse', ['Space']);
    const down = await fly('mouse', ['KeyC']);
    expect(up.after.y - neutral.after.y, 'LAB-MOUSE-LIFT-FLOOR: climb travel in metres').toBeGreaterThanOrEqual(0.5);
    expect(neutral.after.y - down.after.y, 'LAB-MOUSE-DIVE-FLOOR: dive travel in metres').toBeGreaterThanOrEqual(0.5);
    expect(up.input.lift).toBe(1);
    expect(down.input.lift).toBe(-1);
    expect(up.input.pitchRate).toBe(0);
    expect(down.input.pitchRate).toBe(0);
    expect(up.after.pitch).toBeCloseTo(neutral.after.pitch, 5);
    expect(down.after.pitch).toBeCloseTo(neutral.after.pitch, 5);
    expect(up.after.y - neutral.after.y).toBeCloseTo(neutral.after.y - down.after.y, 3);
    expect(up.after.y - neutral.after.y).toBeCloseTo(1.5, 3);
  });

  it.each(['ShiftLeft', 'ShiftRight'])('%s boosts with the existing flight multiplier', async code => {
    const neutral = await fly('mouse', []);
    const boosted = await fly('mouse', [code]);
    const travel = Math.hypot(neutral.after.x - neutral.before.x, neutral.after.y - neutral.before.y, neutral.after.z - neutral.before.z);
    const boostTravel = Math.hypot(boosted.after.x - boosted.before.x, boosted.after.y - boosted.before.y, boosted.after.z - boosted.before.z);
    expect(boostTravel, 'LAB-MOUSE-BOOST-TRAVEL-FLOOR: real boosted travel').toBeGreaterThanOrEqual(1);
    expect(boosted.input.boost).toBe(true);
    expect(boostTravel / travel).toBeCloseTo(1.8, 3);
  });

  it.each(['ControlLeft', 'ControlRight'])('%s brakes and overrides boost and forward throttle', async code => {
    const slow = await fly('mouse', ['KeyS']);
    const brake = await fly('mouse', [code, 'ShiftLeft', 'KeyW']);
    expect(brake.input.throttle, 'LAB-MOUSE-BRAKE-DEMAND-FLOOR: full slow demand').toBe(-1);
    expect(brake.input.brake).toBe(true);
    expect(brake.input.boost).toBe(false);
    expect(brake.after.boostT).toBe(0);
    expect(brake.after.speed).toBeLessThanOrEqual(slow.after.speed);
    expect(slow.after.speed - brake.after.speed).toBeCloseTo(2.4, 3);
  });

  it('cancels opposite demands and leaves mouse steering independent', async () => {
    const result = await fly('mouse', ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'KeyC'], { yaw: 1, pitch: -1 });
    expect(result.input.yawRate, 'LAB-MOUSE-INDEPENDENT-AIM-FLOOR: mouse demand survives keys').toBe(1);
    expect(result.input.pitchRate).toBe(-1);
    expect(result.input.throttle).toBe(0);
    expect(result.input.strafe).toBe(0);
    expect(result.input.lift).toBe(0);
  });
});

describe('keyboard flight preset', () => {
  it.each([
    ['KeyA', 1, 0], ['ArrowLeft', 1, 0],
    ['KeyD', -1, 0], ['ArrowRight', -1, 0],
    ['KeyW', 0, 1], ['ArrowUp', 0, 1],
    ['KeyS', 0, -1], ['ArrowDown', 0, -1],
  ] as const)('preserves %s steering sign and rate through the real session', async (code, yaw, pitch) => {
    const result = await fly('legacy', [code]);
    expect(Math.max(Math.abs(result.input.yawRate), Math.abs(result.input.pitchRate)), 'LAB-LEGACY-STEER-FLOOR: full keyboard demand').toBe(1);
    expect(result.input.yawRate).toBe(yaw);
    expect(result.input.pitchRate).toBe(pitch);
    expect(result.input.throttle).toBe(0);
    expect(result.input.strafe).toBe(0);
    expect(result.input.lift).toBe(0);
    expect(result.input.brake).toBe(false);
    expect(angleDelta(result.after.yaw, result.before.yaw)).toBeCloseTo(yaw * 0.004, 5);
    expect(result.after.pitch - result.before.pitch).toBeCloseTo(pitch * 0.002, 5);
  });

  it('preserves Shift and Z throttle and B boost', async () => {
    const fast = await fly('legacy', ['ShiftLeft']);
    const slow = await fly('legacy', ['KeyZ']);
    const boost = await fly('legacy', ['KeyB']);
    expect(fast.input.throttle, 'LAB-LEGACY-THROTTLE-FLOOR: full throttle demand').toBe(1);
    expect(slow.input.throttle).toBe(-1);
    expect(fast.input.boost).toBe(false);
    expect(boost.input.boost).toBe(true);
    expect(boost.after.boostT, 'LAB-LEGACY-BOOST-FLOOR: real boost time').toBeGreaterThanOrEqual(0.03);
    expect(fast.after.speed - slow.after.speed).toBeCloseTo(17.6, 3);
  });

  it('preserves drag priority per axis and cancels opposite keys', async () => {
    const drag = await fly('legacy', ['KeyA', 'KeyW'], { yaw: -0.5, pitch: 0 });
    const cancel = await fly('legacy', ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'ShiftLeft', 'KeyZ']);
    expect(drag.input.pitchRate, 'LAB-LEGACY-DRAG-FLOOR: other keyboard axis stays active').toBe(1);
    expect(drag.input.yawRate).toBe(-0.5);
    expect(angleDelta(drag.after.yaw, drag.before.yaw)).toBeCloseTo(-0.002, 5);
    expect(cancel.input.yawRate).toBe(0);
    expect(cancel.input.pitchRate).toBe(0);
    expect(cancel.input.throttle).toBe(0);
  });
});

describe('translation input boundary', () => {
  it.each([
    { strafe: 0.001 }, { strafe: 1.01 }, { strafe: Number.NaN },
    { lift: -0.001 }, { lift: -1.01 }, { lift: Number.POSITIVE_INFINITY },
    { brake: 1 }, { brake: 'false' }, { brake: null },
  ])('rejects an invalid translation wire value %j', invalid => {
    const wire = { ...SKYRIVER_NEUTRAL_INPUT, ...invalid };
    expect(() => decodeInput(wire), 'LAB-TRANSLATION-CODEC-FLOOR: invalid wire is rejected').toThrow('SKYRIVER_INPUT_INVALID');
    expect(() => decodeSkyriverInputStrict(wire), 'LAB-TRANSLATION-SESSION-CODEC-FLOOR: invalid wire is rejected').toThrow('SKYRIVER_INPUT_INVALID');
  });

  it('keeps translation and brake in the deterministic wire form', () => {
    const input = { ...SKYRIVER_NEUTRAL_INPUT, strafe: 0.5, lift: -0.25, brake: true };
    const encoded = encodeInput(input);
    const decoded = decodeSkyriverInputStrict(encoded);
    expect(decoded.strafe, 'LAB-TRANSLATION-WIRE-FLOOR: nonzero lateral axis survives').toBe(0.5);
    expect(decoded.lift, 'LAB-LIFT-WIRE-FLOOR: nonzero vertical axis survives').toBe(-0.25);
    expect(decoded.brake).toBe(true);
    expect(decoded).toEqual(input);
  });

  it('clears translation and brake on input reset before the next real tick', async () => {
    const neutral = await fly('mouse', []);
    const session = createSkyriverRunnerSession(424242, 'freefly');
    try {
      await session.start();
      session.setTranslationAxes(1, -1);
      session.setBrake(true);
      expect(session.peekInput().strafe, 'LAB-RESET-STRAFE-FLOOR: held lateral demand exists').toBe(1);
      expect(session.peekInput().lift, 'LAB-RESET-LIFT-FLOOR: held vertical demand exists').toBe(-1);
      expect(session.peekInput().brake).toBe(true);
      session.resetInput();
      expect(session.peekInput().strafe).toBe(0);
      expect(session.peekInput().lift).toBe(0);
      expect(session.peekInput().brake).toBe(false);
      session.update(TICK_MS);
      const current = session.runner.getRenderState().current;
      expect(current.tick, 'LAB-RESET-TICK-FLOOR: reset reaches the real simulation').toBe(1);
      expect(current.flight).toEqual(neutral.after);
    } finally { await session.dispose(); }
  });
});

function translationContactSpecimen(axis: 'strafe' | 'lift', demand: number) {
  const config = createSkyriverSimConfig(424242, 'freefly');
  const initial = createInitialState(config);
  const q = (value: number): number => Math.round(value * 1e6) / 1e6;
  for (const box of config.boxes) {
    if (box.maxY - box.minY < 64) continue;
    const matrix = new Matrix4().fromArray(box.matrix);
    const inverse = matrix.clone().invert().elements;
    for (const sign of [-1, 1]) {
      const face = new Vector3(axis === 'strafe' ? sign * 0.5 : 0, axis === 'lift' ? sign * 0.5 : 0, 0).applyMatrix4(matrix);
      const normal = axis === 'strafe'
        ? new Vector3(inverse[0]!, inverse[4]!, inverse[8]!).normalize().multiplyScalar(sign)
        : new Vector3(0, sign, 0);
      if (axis === 'lift' && demand !== -sign) continue;
      const start = face.clone().addScaledVector(normal, FLYER_COLLISION_RADIUS_M + 0.5);
      if (start.y < SKYRIVER_FLIGHT_BOUNDS.minY + 16 || start.y > SKYRIVER_FLIGHT_BOUNDS.maxY - 16) continue;
      if (config.solids.gap(start.x, start.y, start.z) < FLYER_COLLISION_RADIUS_M + 0.45) continue;
      const forward = axis === 'strafe'
        ? new Vector3(-normal.z * demand, 0, normal.x * demand)
        : new Vector3(box.matrix[0]!, 0, box.matrix[2]!).normalize();
      const end = start.clone().addScaledVector(forward, 12.4 / 30).addScaledVector(normal, -1.5);
      const hit = config.solids.sweep(start.x, start.y, start.z, end.x, end.y, end.z, FLYER_COLLISION_RADIUS_M);
      if (hit === null || hit.fraction > 0.75) continue;
      return { config, hit, state: { ...initial, flight: { ...initial.flight,
        x: q(start.x), y: q(start.y), z: q(start.z),
        yaw: q(Math.atan2(forward.x, forward.z) / (2 * Math.PI)), pitch: 0, speed: 10,
      } } };
    }
  }
  throw new Error(`REAL_TRANSLATION_CONTACT_SPECIMEN_MISSING:${axis}:${demand}`);
}

describe('translation against real city contact surfaces', () => {
  it.each([
    ['strafe', -1], ['strafe', 1], ['lift', -1], ['lift', 1],
  ] as const)('sweeps %s demand %s through the contact solver', (axis, demand) => {
    const { config, hit, state } = translationContactSpecimen(axis, demand);
    const input = { ...SKYRIVER_NEUTRAL_INPUT, throttle: -1, [axis]: demand };
    const after = advanceState(state, [input], config);
    expect(config.boxes.length, 'LAB-TRANSLATION-SOLID-FLOOR: real city component population').toBeGreaterThanOrEqual(100);
    expect(config.solids.gap(state.flight.x, state.flight.y, state.flight.z), 'LAB-TRANSLATION-START-FLOOR: lawful clear start').toBeGreaterThanOrEqual(14.45);
    expect(hit.fraction, 'LAB-TRANSLATION-HIT-FLOOR: contact lies ahead of the start').toBeGreaterThan(0);
    expect(after.tick, 'LAB-TRANSLATION-CONTACT-TICK-FLOOR: real simulation tick').toBe(1);
    expect(after.eventSeq.recent.filter(event => event.kind === SKYRIVER_EVENT_SHIELD_PULSE).length,
      'LAB-TRANSLATION-CONTACT-FLOOR: translation makes a real shield contact').toBeGreaterThanOrEqual(1);
    expect(config.solids.gap(after.flight.x, after.flight.y, after.flight.z), 'Translation ends outside the full solid set').toBeGreaterThanOrEqual(FLYER_COLLISION_RADIUS_M);
    expect(after.contactSnap, 'A lawful translation contact retains its swept path').toBe(false);
    let from = state.flight;
    for (const point of [...after.contactPath, { ...after.flight, t: 1 }]) {
      for (let step = 1; step <= 32; step += 1) {
        const fraction = step / 32;
        const x = from.x + (point.x - from.x) * fraction;
        const y = from.y + (point.y - from.y) * fraction;
        const z = from.z + (point.z - from.z) * fraction;
        expect(config.solids.gap(x, y, z), `Swept translation path clears the full solid set at ${step}/32`).toBeGreaterThanOrEqual(FLYER_COLLISION_RADIUS_M - 1e-5);
      }
      from = { ...from, x: point.x, y: point.y, z: point.z };
    }
  });
});


describe('controller flight through the real session', () => {
  function pad(leftX = 0, leftY = 0, buttons: Record<string, { pressed: boolean; value: number }> = {}) {
    return [{ index: 0, id: 'RUN controller', connected: true, axes: { leftX, leftY, rightX: 0, rightY: 0 }, buttons }];
  }

  async function apply(session: ReturnType<typeof createSkyriverRunnerSession>, raw: unknown) {
    const { demand } = resolveControllerInput(raw);
    session.setSteerAxes(demand.yaw, demand.pitch);
    session.setThrottle(demand.throttle);
    session.setTranslationAxes(demand.strafe, demand.lift);
    session.setBoost(demand.boost);
    session.setBrake(demand.brake);
    session.update(TICK_MS);
    return session.runner.getRenderState().current.flight;
  }

  it.each([
    [-0.8, 0, 1, 0], [0.8, 0, -1, 0], [0, -0.8, 0, 1], [0, 0.8, 0, -1],
    [-0.44, -0.44, 0.5, 0.5], [-0.08, 0.08, 0, 0],
  ])('maps left stick %s %s to the mouse curve in the real flight', async (x, y, yaw, pitch) => {
    const session = createSkyriverRunnerSession(424242, 'freefly');
    try {
      await session.start();
      const before = session.runner.getRenderState().current.flight;
      const after = await apply(session, pad(x, y));
      expect(after.speed, 'LAB-CONTROLLER-SPEED-FLOOR: real moving flight').toBeGreaterThanOrEqual(10);
      expect(session.peekInput().yawRate).toBeCloseTo(yaw, 5);
      expect(session.peekInput().pitchRate).toBeCloseTo(pitch, 5);
      expect(angleDelta(after.yaw, before.yaw)).toBeCloseTo(yaw * 0.004, 5);
      expect(after.pitch - before.pitch).toBeCloseTo(pitch * 0.002, 5);
    } finally { await session.dispose(); }
  });

  it.each(['release', 'disconnect', 'invalid'])('centers after %s before the next real tick', async kind => {
    const session = createSkyriverRunnerSession(424242, 'freefly');
    try {
      await session.start();
      const turned = await apply(session, pad(-0.8, -0.8, { a: { pressed: true, value: 1 } }));
      expect(turned.boostT, 'LAB-CONTROLLER-HELD-FLOOR: controller reaches real flight').toBeGreaterThanOrEqual(0.03);
      const after = await apply(session, kind === 'release' ? pad() : kind === 'disconnect' ? [] : pad(Number.NaN));
      expect(session.peekInput().yawRate).toBe(0);
      expect(session.peekInput().pitchRate).toBe(0);
      expect(session.peekInput().boost).toBe(false);
      expect(after.yaw).toBe(turned.yaw);
      expect(after.pitch).toBe(turned.pitch);
      expect(after.boostT).toBe(0);
    } finally { await session.dispose(); }
  });

  it.each(['b', 'leftTrigger'])('%s brakes before boost and right trigger in real flight', async brake => {
    const session = createSkyriverRunnerSession(424242, 'freefly');
    try {
      await session.start();
      const before = await apply(session, pad(0, 0, { rightTrigger: { pressed: true, value: 1 }, a: { pressed: true, value: 1 } }));
      expect(before.boostT, 'LAB-CONTROLLER-BOOST-FLOOR: real boost time').toBeGreaterThanOrEqual(0.03);
      const after = await apply(session, pad(0, 0, { rightTrigger: { pressed: true, value: 1 }, a: { pressed: true, value: 1 }, [brake]: { pressed: true, value: 1 } }));
      expect(session.peekInput().throttle).toBe(-1);
      expect(session.peekInput().brake).toBe(true);
      expect(session.peekInput().boost).toBe(false);
      expect(after.boostT).toBe(0);
      expect(before.speed - after.speed, 'LAB-CONTROLLER-BRAKE-FLOOR: speed decreases').toBeGreaterThanOrEqual(1);
    } finally { await session.dispose(); }
  });
});
