import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { controlDemand, createVirtualStick, type ControlPreset } from '../src/controls';
import { createChasePositionDamping, createMouseFlightPresentation } from '../src/render/mouseFlight';
import { createFlightPresenter, type PresentedFlight } from '../src/render/flightPresentation';
import { applyCameraPose, createCameraPoseScratch, writeCameraPose } from '../src/render/cameraRig';
import { createSkyriverRunnerSession } from '../src/sim/session';
import { createSkyriverSimConfig, SKYRIVER_EVENT_SHIELD_PULSE } from '../src/sim/systems';
import { createSkyriverRuntime, encodeSkyriverState } from '../src/sim/runtime';
import { createSkyriverIdentity } from '../src/sim/identity';
import { boundaryFaceById, boundaryQuantize } from './support/contactBoundarySpecimens';

const DT = 1 / 30;
const signedTurn = (after: number, before: number): number => after - before - Math.round(after - before);

async function flightLab(preset: ControlPreset) {
  const session = createSkyriverRunnerSession(424242, 'freefly');
  const presenter = createFlightPresenter(424242);
  const stick = createVirtualStick();
  const presentation = createMouseFlightPresentation();
  presenter.resetTimeline(0);
  await session.start();
  const draw = (): PresentedFlight => ({ ...presenter.present(session.runner.getRenderState(), 0) });
  const step = (keys: readonly string[] = []) => {
    const aim = stick.step(DT);
    const demand = controlDemand(preset, new Set(keys), aim);
    session.setSteerAxes(demand.yaw, demand.pitch);
    session.setThrottle(demand.throttle);
    session.setBoost(demand.boost);
    session.setTranslationAxes(demand.strafe, demand.lift);
    session.setBrake(demand.brake);
    const input = { ...session.peekInput() };
    session.update(DT * 1000);
    const flight = { ...session.runner.getRenderState().current.flight };
    const shown = { ...presentation.update(draw(), DT, { yaw: 0, pitch: 0 }) };
    return { input, flight, shown, aim };
  };
  return { session, stick, presentation, draw, step };
}

function measuredCamera(flight: ReturnType<ReturnType<typeof createMouseFlightPresentation>['update']>) {
  const pose = writeCameraPose(createCameraPoseScratch(), flight,
    { orbitYaw: flight.cameraOrbitYaw, orbitPitch: flight.cameraOrbitPitch },
    { boost: flight.boostVisual, time: 0 }, createSkyriverSimConfig(424242, 'freefly').solids, 56);
  const camera = new PerspectiveCamera(pose.fov, 1440 / 810, .1, 10000);
  applyCameraPose(camera, pose);
  camera.updateMatrixWorld(true);
  const direction = camera.getWorldDirection(new Vector3());
  return { yaw: Math.atan2(direction.x, direction.z) / (2 * Math.PI), position: camera.position.clone(), fov: camera.fov };
}

for (const preset of ['mouse', 'legacy'] as const) {
  describe(`${preset} virtual stick with the real session and camera`, () => {
    it.each([
      ['left', -160, 0, 1, 0], ['right', 160, 0, -1, 0],
      ['up', 0, -160, 0, 1], ['down', 0, 160, 0, -1],
    ] as const)('maps local %s deflection into the real yaw and pitch axes', async (_label, x, y, yaw, pitch) => {
      const lab = await flightLab(preset);
      try {
        const before = lab.session.runner.getRenderState().current.flight;
        lab.stick.setDeflection(x, y, 1440, 810);
        const after = lab.step();
        expect(after.flight.speed, 'LAB-V2-MAPPING-SPEED: real moving craft').toBeGreaterThanOrEqual(10);
        expect(Math.max(Math.abs(after.input.yawRate), Math.abs(after.input.pitchRate)), 'LAB-V2-MAPPING-DEMAND: full local drag').toBe(1);
        expect(after.input.yawRate).toBe(yaw);
        expect(after.input.pitchRate).toBe(pitch);
        expect(signedTurn(after.flight.yaw, before.yaw)).toBeCloseTo(yaw * .004, 5);
        expect(after.flight.pitch - before.pitch).toBeCloseTo(pitch * .002, 5);
      } finally { await lab.session.dispose(); }
    });

    it('holds without more mouse motion and eases the real turn after release', async () => {
      const lab = await flightLab(preset);
      try {
        lab.stick.setDeflection(-160, 0, 1440, 810);
        const first = lab.step(), held = lab.step();
        expect(held.input.yawRate, 'LAB-V2-HELD-DEMAND: hold keeps full turn').toBe(1);
        expect(signedTurn(held.flight.yaw, first.flight.yaw), 'LAB-V2-HELD-TURN: real positive turn').toBeGreaterThan(.0039);
        lab.stick.release();
        const release = [];
        let previous = held.flight;
        for (let tick = 1; tick <= 10; tick += 1) {
          const frame = lab.step();
          release.push({ demand: frame.input.yawRate, delta: signedTurn(frame.flight.yaw, previous.yaw) });
          previous = frame.flight;
        }
        expect(release[0]!.delta, 'LAB-V2-RELEASE-TURN: release still moves the real nose').toBeGreaterThan(.003);
        for (let tick = 0; tick < release.length; tick += 1) {
          expect(release[tick]!.demand).toBeCloseTo(Math.exp(-(tick + 1) * DT / .16), 2);
          expect(release[tick]!.delta).toBeCloseTo(.004 * release[tick]!.demand, 5);
          if (tick > 0) expect(release[tick]!.delta).toBeLessThan(release[tick - 1]!.delta);
        }
        expect(release.at(-1)!.delta).toBeLessThan(.0006);
        for (let frame = 0; frame < 90; frame += 1) lab.stick.step(DT);
        expect(lab.stick.step(DT)).toEqual({ yaw: 0, pitch: 0 });
      } finally { await lab.session.dispose(); }
    });

    it('keeps the declared 150 to 39 slide and exact tangent with its real neutral session input', async () => {
      const lab = await flightLab(preset);
      try {
        const input = lab.step().input;
        const specimen = boundaryFaceById(142, 1e-6);
        const tangent = new Vector3(specimen.direction.z, 0, -specimen.direction.x).normalize();
        const direction = specimen.direction.clone().multiplyScalar(Math.cos(9 * Math.PI / 180))
          .addScaledVector(tangent, Math.sin(9 * Math.PI / 180));
        const before = { ...specimen.state, flight: { ...specimen.state.flight, speed: 150, pitch: 0,
          yaw: boundaryQuantize(Math.atan2(direction.x, direction.z) / (2 * Math.PI)) } };
        const runtime = createSkyriverRuntime(createSkyriverIdentity(424242, 'freefly'));
        const checkpoint = runtime.hydrateCheckpoint(0, encodeSkyriverState(before));
        runtime.restore(checkpoint); runtime.release(checkpoint);
        const result = runtime.advance([{ frame: 1, inputs: [input], commands: [], checksum: true }])[0]!;
        try {
          const after = runtime.inspect(result.checkpoint);
          const forward = new Vector3(Math.sin(after.flight.yaw * Math.PI * 2) * Math.cos(after.flight.pitch * Math.PI * 2),
            Math.sin(after.flight.pitch * Math.PI * 2), Math.cos(after.flight.yaw * Math.PI * 2) * Math.cos(after.flight.pitch * Math.PI * 2));
          expect(before.flight.speed, 'LAB-V2-CONTACT-IMPACT: declared incoming speed').toBe(150);
          expect(after.eventSeq.recent.length, 'LAB-V2-CONTACT-EVENT: real SDK contact').toBeGreaterThanOrEqual(1);
          expect(after.eventSeq.recent[0]!.kind).toBe(SKYRIVER_EVENT_SHIELD_PULSE);
          expect(after.flight.speed, 'LAB-V2-CONTACT-MOTION: slide keeps 39 metres per second').toBeGreaterThanOrEqual(38.9);
          expect(after.flight.speed).toBeLessThanOrEqual(39.1);
          expect(input.yawRate).toBe(0);
          expect(input.pitchRate).toBe(0);
          expect(input.strafe).toBe(0);
          expect(input.lift).toBe(0);
          expect(Math.abs(forward.dot(specimen.normal))).toBeLessThanOrEqual(2e-5);
          expect(Math.abs(after.flight.pitch)).toBeLessThanOrEqual(.04);
          expect(createSkyriverSimConfig(424242, 'freefly').solids.gap(after.flight.x, after.flight.y, after.flight.z)).toBeGreaterThanOrEqual(14);
        } finally { runtime.release(result.checkpoint); }
      } finally { await lab.session.dispose(); }
    });

    it('uses a fine central curve and resets a released or held stick', async () => {
      const lab = await flightLab(preset);
      try {
        lab.stick.setDeflection(-80, 0, 1440, 810);
        const frame = lab.step();
        expect(frame.input.yawRate, 'LAB-V2-FINE-DEMAND: curved partial demand reaches the session').toBeGreaterThan(.28);
        expect(frame.input.yawRate).toBeCloseTo(((.5 - .08) / .92) ** 1.6, 2);
        lab.stick.setDeflection(-9, 9, 1440, 810);
        expect(lab.stick.step(DT)).toEqual({ yaw: 0, pitch: 0 });
        lab.stick.setDeflection(-160, 0, 1440, 810);
        lab.stick.release(); lab.stick.reset();
        const reset = lab.step();
        expect(reset.input.yawRate).toBe(0);
        expect(reset.input.pitchRate).toBe(0);
      } finally { await lab.session.dispose(); }
    });

    it('banks the drawn hull from real turn motion and decays after release', async () => {
      const lab = await flightLab(preset);
      try {
        lab.step();
        lab.stick.setDeflection(-160, 0, 1440, 810);
        const turn = Array.from({ length: 8 }, () => lab.step());
        expect(turn.length, 'LAB-V2-BANK-SAMPLES: real turn sample count').toBeGreaterThanOrEqual(8);
        const bank = turn.at(-1)!.shown.roll;
        expect(Math.abs(bank), 'LAB-V2-BANK-ROLL: visible bank from real yaw motion').toBeGreaterThan(.01);
        expect(bank).toBeLessThan(0);
        lab.stick.release();
        const release = Array.from({ length: 8 }, () => lab.step());
        let relaxed = release.at(-1)!.shown;
        for (let frame = 0; frame < 90; frame += 1) relaxed = lab.presentation.update(relaxed, DT, { yaw: 0, pitch: 0 });
        expect(Math.abs(relaxed.roll)).toBeLessThan(Math.abs(bank) * .1);
      } finally { await lab.session.dispose(); }
    });

    it('follows the nose with lag and returns from free look without a stored orbit', async () => {
      const lab = await flightLab(preset);
      try {
        const before = measuredCamera(lab.presentation.update(lab.draw(), DT, { yaw: 0, pitch: 0 }));
        lab.stick.setDeflection(-160, 0, 1440, 810);
        const rows = Array.from({ length: 8 }, () => lab.step());
        const turn = rows.at(-1)!, camera = measuredCamera(turn.shown);
        expect(signedTurn(turn.flight.yaw, rows[0]!.flight.yaw), 'LAB-V2-CAMERA-NOSE: real turn angle').toBeGreaterThan(.02);
        expect(signedTurn(camera.yaw, before.yaw), 'LAB-V2-CAMERA-FOLLOW: camera turns with the real nose').toBeGreaterThan(.005);
        expect(Math.abs(signedTurn(camera.yaw, turn.flight.yaw))).toBeLessThan(.04);
        const look = measuredCamera(lab.presentation.update(turn.shown, DT, { yaw: .1, pitch: .02 }));
        expect(Math.abs(signedTurn(look.yaw, camera.yaw)), 'LAB-V2-LOOK-MOTION: modifier moves the real camera').toBeGreaterThan(.001);
        let returned = turn.shown;
        for (let frame = 0; frame < 90; frame += 1) returned = lab.presentation.update(turn.shown, DT, { yaw: 0, pitch: 0 });
        const after = measuredCamera(returned);
        expect(Math.abs(signedTurn(after.yaw, turn.flight.yaw))).toBeLessThan(.005);
        expect(after.position.distanceTo(camera.position), 'LAB-V2-CAMERA-LAG: camera position changes during return').toBeGreaterThan(.1);
      } finally { await lab.session.dispose(); }
    });

    it('keeps reverse headings and reset camera history equal to a fresh restored camera', async () => {
      const lab = await flightLab(preset);
      try {
        const restored = { ...lab.draw(), yaw: .49, pitch: 0, cameraFreeFlightWeight: 1, freeWeight: 1 };
        let shown = lab.presentation.update(restored, DT, { yaw: 0, pitch: 0 });
        for (let frame = 0; frame < 90; frame += 1) shown = lab.presentation.update(restored, DT, { yaw: 0, pitch: 0 });
        const reverse = measuredCamera(shown);
        expect(Math.abs(reverse.yaw), 'LAB-V2-REVERSE-HEADING: camera faces the reverse half of the world').toBeGreaterThan(.45);
        expect(Math.abs(signedTurn(reverse.yaw, restored.yaw))).toBeLessThan(.005);
        const wrap = measuredCamera(lab.presentation.update({ ...restored, yaw: -.49 }, DT, { yaw: 0, pitch: 0 }));
        expect(Math.abs(signedTurn(wrap.yaw, reverse.yaw))).toBeLessThan(.02);
        lab.presentation.update({ ...restored, yaw: .1 }, DT, { yaw: .2, pitch: .04 });
        lab.presentation.reset();
        const actual = measuredCamera(lab.presentation.update(restored, DT, { yaw: 0, pitch: 0 }));
        const fresh = measuredCamera(createMouseFlightPresentation().update(restored, DT, { yaw: 0, pitch: 0 }));
        expect(actual.yaw).toBeCloseTo(fresh.yaw, 10);
        expect(actual.position.toArray()).toEqual(fresh.position.toArray());
        expect(actual.fov).toBeCloseTo(fresh.fov, 10);
      } finally { await lab.session.dispose(); }
    });
  });
}


describe('chase lens position with the real city authority', () => {
  it('lags clear lens travel, sweeps every final boom, and clears its history on reset', async () => {
    const lab = await flightLab('mouse');
    const config = createSkyriverSimConfig(424242, 'freefly');
    const damping = createChasePositionDamping();
    const poseFor = (flight: PresentedFlight, yaw = 0) => writeCameraPose(createCameraPoseScratch(), flight,
      { orbitYaw: yaw, orbitPitch: 0 }, { boost: flight.boostVisual, time: 0 }, config.solids, 56);
    const vector = (point: { x: number; y: number; z: number }) => new Vector3(point.x, point.y, point.z);
    try {
      const initial = lab.draw(), pose = poseFor(initial);
      damping.apply(pose, initial, DT, config.solids);
      const before = vector(pose.position);
      lab.step(); lab.step();
      const flight = lab.draw(), raw = poseFor(flight), desired = vector(raw.position);
      damping.apply(raw, flight, DT, config.solids);
      const lagged = vector(raw.position);
      expect(config.boxes.length, 'LAB-V2-LENS-CITY: real city component count').toBeGreaterThan(100);
      expect(desired.distanceTo(before), 'LAB-V2-LENS-TRAVEL: real craft changes the desired lens').toBeGreaterThan(1);
      expect(lagged.distanceTo(before), 'LAB-V2-LENS-LAG-MOTION: damped lens moves').toBeGreaterThan(.1);
      expect(lagged.distanceTo(desired), 'LAB-V2-LENS-LAG: lens stays behind the desired pose').toBeGreaterThan(.1);
      expect(lagged.distanceTo(before)).toBeLessThan(desired.distanceTo(before));
      for (let sample = 0; sample <= 60; sample += 1) {
        const next = poseFor(flight, -.35 + sample * .7 / 60);
        damping.apply(next, flight, DT, config.solids);
        expect(config.solids.gap(next.position.x, next.position.y, next.position.z), 'LAB-V2-LENS-CLEARANCE: real sphere gap').toBeGreaterThanOrEqual(8 - 1e-5);
        expect(config.solids.sweep(flight.x, flight.y, flight.z, next.position.x, next.position.y, next.position.z, 8)).toBeNull();
      }
      damping.reset();
      const restored = poseFor(initial), expected = poseFor(initial);
      damping.apply(restored, initial, DT, config.solids);
      expect(restored.position).toEqual(expected.position);
      expect(restored.target).toEqual(expected.target);
    } finally { await lab.session.dispose(); }
  });
});
