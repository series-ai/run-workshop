import { describe, expect, it } from 'vitest';
import { INITIAL_SETTLE, LOAD_SETTLE, loadProgress, nextSettle, sceneProgress, type SettleState } from './loadProgress';

const run = (count: number, deltaMs: number, start: SettleState = INITIAL_SETTLE, fromMs = 0) => {
  let state = start;
  for (let index = 0; index < count; index += 1) state = nextSettle(state, { hasRender: true, bodies: 400, deltaMs, nowMs: fromMs + index * deltaMs });
  return state;
};

describe('first load progress', () => {
  it('shows the room connecting until the match is live', () => {
    expect(loadProgress('connecting', { stage: 'ready', fraction: 1 }).stage).toBe('connecting');
    expect(loadProgress('idle', { stage: 'ready', fraction: 1 }).stage).toBe('connecting');
    expect(loadProgress('live', { stage: 'settling', fraction: 0.6 }).stage).toBe('settling');
  });

  it('builds the yard until the scene has its bodies, and does not count frames before that', () => {
    const state = nextSettle(INITIAL_SETTLE, { hasRender: true, bodies: 0, deltaMs: 16, nowMs: 0 });
    expect(state).toEqual(INITIAL_SETTLE);
    expect(sceneProgress(state, 0).stage).toBe('building');
  });

  it('is ready after enough frames that end with a smooth run', () => {
    const settled = run(LOAD_SETTLE.frames, 16);
    expect(sceneProgress(settled, LOAD_SETTLE.frames * 16).stage).toBe('ready');
  });

  it('keeps waiting while frames still stutter, so the player does not see the hitches', () => {
    const smooth = run(LOAD_SETTLE.frames, 16);
    const hitch = nextSettle(smooth, { hasRender: true, bodies: 400, deltaMs: 120, nowMs: 1000 });
    expect(sceneProgress(hitch, 1000).stage).toBe('settling');
    const recovered = run(LOAD_SETTLE.smoothFrames, 16, hitch, 1100);
    expect(sceneProgress(recovered, 1300).stage).toBe('ready');
  });

  it('lets a slow device play after the longest wait', () => {
    const slow = run(20, 90);
    expect(sceneProgress(slow, LOAD_SETTLE.maxWaitMs - 1).stage).toBe('settling');
    expect(sceneProgress(slow, LOAD_SETTLE.maxWaitMs).stage).toBe('ready');
  });

  it('moves the bar forward through the stages', () => {
    const connecting = loadProgress('connecting', sceneProgress(INITIAL_SETTLE, 0)).fraction;
    const building = loadProgress('live', sceneProgress(INITIAL_SETTLE, 0)).fraction;
    const settling = sceneProgress(run(20, 16), 320).fraction;
    expect(connecting).toBeLessThan(building);
    expect(building).toBeLessThan(settling);
    expect(settling).toBeLessThan(1);
  });
});
