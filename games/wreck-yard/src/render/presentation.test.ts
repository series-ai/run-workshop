import { describe, expect, it } from 'vitest';
import { initialState, testSim } from '../sim/testSim';
import { interpolateYard, projectYard } from './presentation';

const context = { localSlot: 0, status: 'offline' as const };

describe('presentation', () => {
  it('projects one pose per yard body and no shell bodies', () => {
    const state = initialState(1);
    const render = projectYard(state, context);
    for (const body of state.bodies) expect(render.poses.has(body.id), body.id).toBe(true);
    expect(render.poses.size).toBe(state.world.bodies.filter((body) => !body.id.startsWith('shell:')).length);
    expect(render.poses.has('storage-elevator')).toBe(true);
    expect([...render.poses.keys()].some((id) => id.startsWith('shell:'))).toBe(false);
  });

  it('interpolates positions at alpha 0.5 to the midpoint', () => {
    const state = initialState(1);
    const moved = { ...state, frame: 1, world: { ...state.world, bodies: state.world.bodies.map((b) => (b.id === 'ballast-box' ? { ...b, x: b.x + 1 } : b)) } };
    const a = projectYard(state, context);
    const b = projectYard(moved, context);
    const mid = interpolateYard(a, b, 0.5);
    expect(mid.poses.get('ballast-box')!.position[0]).toBeCloseTo(a.poses.get('ballast-box')!.position[0] + 0.5, 9);
    expect(mid.bodies).toBe(b.bodies);
  });

  it('keeps hover out of serialized state', () => {
    const sim = testSim(1);
    const save = sim.save();
    expect(sim.snapshot(save).game.map((part) => new TextDecoder().decode(part)).join('')).not.toContain('hover');
    sim.release(save);
  });

  it('shows a new seat controller at its spawn without interpolating from the previous player', () => {
    const state = initialState(1);
    const player = state.players[0]!;
    const before = projectYard({ ...state, players: [{ ...player, controlEpoch: 1, x: 12 }] }, context);
    const after = projectYard({ ...state, players: [{ ...player, controlEpoch: 2, x: -12 }] }, context);
    expect(interpolateYard(before, after, 0.5).players[0]!.position).toEqual(after.players[0]!.position);
  });
  it('interpolates the suspension and continuous wheel rotation', () => {
    const state = initialState(1);
    const before = projectYard({ ...state, buggyWheels: [{ compression: 0.02, steerAngleTurns: 0, spinTurns: 0.95, grounded: true }] }, context);
    const after = projectYard({ ...state, buggyWheels: [{ compression: 0.12, steerAngleTurns: 0.06, spinTurns: 1.05, grounded: true }] }, context);
    const wheel = interpolateYard(before, after, 0.5).buggyWheels![0]!;
    expect(wheel.compression).toBeCloseTo(0.07);
    expect(wheel.steerAngleTurns).toBeCloseTo(0.03);
    expect(wheel.spinTurns).toBeCloseTo(1.0);
  });

  it('reuses current poses without copying when every body is stationary or alpha is 1', () => {
    const state = initialState(1);
    const a = projectYard(state, context);
    const b = projectYard({ ...state, frame: 1 }, context);
    expect(a.poses.get('ballast-box')).toBe(b.poses.get('ballast-box'));
    expect(interpolateYard(a, b, 0.5).poses).toBe(b.poses);
    expect(interpolateYard(a, b, 1)).toBe(b);
  });

  it('keeps stationary body pose references identical when another body moves', () => {
    const state = initialState(1);
    const moved = {
      ...state,
      frame: 1,
      world: {
        ...state.world,
        bodies: state.world.bodies.map((b) => (b.id === 'ballast-box' ? { ...b, x: b.x + 1 } : b)),
      },
    };
    const a = projectYard(state, context);
    const b = projectYard(moved, context);
    const mid = interpolateYard(a, b, 0.5);
    expect(mid.poses.get('ballast-box')).not.toBe(b.poses.get('ballast-box'));
    expect(mid.poses.get('steel-gantry')).toBe(b.poses.get('steel-gantry'));
    expect(a.poses.get('steel-gantry')).toBe(b.poses.get('steel-gantry'));
  });

  it('snaps a body that keeps its id after a voxel crop instead of lerping across its re-centered origin', () => {
    const state = initialState(1);
    const cropped = {
      ...state,
      frame: 1,
      bodies: state.bodies.map((b) => (b.id === 'steel-gantry' ? { ...b, dims: { x: 13, y: b.dims.y, z: b.dims.z } } : b)),
      world: {
        ...state.world,
        bodies: state.world.bodies.map((b) => (b.id === 'steel-gantry' ? { ...b, x: b.x - 0.44 } : b)),
      },
    };
    const before = projectYard(state, context);
    const after = projectYard(cropped, context);
    const mid = interpolateYard(before, after, 0.5);
    expect(mid.poses.get('steel-gantry')).toBe(after.poses.get('steel-gantry'));
    expect(mid.poses.get('steel-gantry')!.position[0]).toBeCloseTo(after.poses.get('steel-gantry')!.position[0], 9);
  });

});
