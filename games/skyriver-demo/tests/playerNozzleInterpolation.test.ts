import { readFileSync } from 'node:fs';
import { transpileModule, ScriptTarget, ModuleKind } from 'typescript';
import { describe, expect, it } from 'vitest';
import { writeThrustControl } from '../src/render/thrustControl';
import { SKYRIVER_PERIODIC_SPANS } from '../src/world/flightBounds';

const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
function javascript(source: string) {
  return transpileModule(source, { compilerOptions: { target: ScriptTarget.ES2022, module: ModuleKind.None } }).outputText;
}
const start = main.indexOf('          thrustControl.yaw = thrustControl.pitch = 0;');
const end = main.indexOf('          wakePoseScratch.mode = presented.mode;', start);
if (start < 0 || end < start) throw new Error('PLAYER_CONTROL_EXECUTABLE_BLOCK_REQUIRED');
const distanceStart = main.indexOf('function acceptedFlightDistance(');
const distanceEnd = main.indexOf('\nfunction wrapDegrees360', distanceStart);
if (distanceStart < 0 || distanceEnd < distanceStart) throw new Error('PLAYER_ACCEPTED_DISTANCE_REQUIRED');
const acceptedFlightDistance = Function('SKYRIVER_PERIODIC_SPANS', javascript(main.slice(distanceStart, distanceEnd))
  + '\nreturn acceptedFlightDistance;')(SKYRIVER_PERIODIC_SPANS);
const execute = Function('rawState', 'tickHistory', 'state', 'replayOverrideState', 'steppingOneTick',
  'writeThrustControl', 'acceptedFlightDistance', 'TRAFFIC_TICK_RATE_HZ', 'thrustControl',
  javascript(main.slice(start, end)) + '\nreturn thrustControl;');

const tick = (tick: number, yaw: number, pitch: number, contactSnap = false) => ({
  tick, contactSnap, flight: { yaw, pitch, x: tick, y: 1500, z: 0 },
});
function demand(alpha: number, options: { snap?: boolean; replay?: boolean; step?: boolean; wrap?: boolean } = {}) {
  const a = tick(0, options.wrap ? 0.999 : 0, 0);
  const b = tick(1, options.wrap ? 0.000 : 0.001, 0.0005);
  const c = tick(2, options.wrap ? 0.003 : 0.004, -0.0005, options.snap);
  const raw = { previous: b, current: c }, history = [{ previous: a, current: b }, raw];
  const before = JSON.stringify({ raw, history });
  const output = execute(raw, history, { alpha }, options.replay ? raw : null, Boolean(options.step),
    writeThrustControl, acceptedFlightDistance, 30, { yaw: 99, pitch: 99 }) as { yaw: number; pitch: number };
  expect(JSON.stringify({ raw, history })).toBe(before);
  return output;
}

describe('player nozzle demand from accepted ticks', () => {
  it('interpolates both signed demands across render alpha', () => {
    for (const alpha of [0, 0.1, 0.25, 0.5, 0.75, 1]) {
      const actual = demand(alpha);
      const yawRate = (0.001 * (1 - alpha) + 0.003 * alpha) * Math.PI * 2 * 30;
      const pitchRate = (0.0005 * (1 - alpha) - 0.001 * alpha) * Math.PI * 2 * 30;
      expect(actual.yaw).toBeCloseTo(yawRate / 0.65, 12);
      expect(actual.pitch).toBeCloseTo(pitchRate / 0.55, 12);
    }
  });

  it('uses the short yaw arc across the periodic turn seam', () => {
    for (const alpha of [0, 0.5, 1]) {
      const actual = demand(alpha, { wrap: true });
      expect(actual.yaw).toBeCloseTo((0.001 * (1 - alpha) + 0.003 * alpha) * Math.PI * 2 * 30 / 0.65, 12);
    }
  });

  it('uses the current endpoint for replay and one-tick steps', () => {
    for (const options of [{ replay: true }, { step: true }]) expect(demand(0, options)).toEqual(demand(1));
  });

  it('clears demand at a physical contact snap', () => {
    for (const alpha of [0, 0.5, 1]) expect(demand(alpha, { snap: true })).toEqual({ yaw: 0, pitch: 0 });
  });
});
