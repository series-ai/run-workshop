import { describe, expect, it } from 'vitest';
import {
  cyclePlayTool,
  isThrusterHeld,
  shouldBlockTabDuringPlay,
  shouldYieldSpaceToButton,
  toolForKey,
} from './keyBindings';

describe('key bindings', () => {
  it('fires the thruster from Space and both delete keys', () => {
    for (const code of ['Space', 'Backspace', 'Delete']) expect(isThrusterHeld(new Set([code]))).toBe(true);
    expect(isThrusterHeld(new Set(['KeyW']))).toBe(false);
  });

  it('selects all four play tools from keys 1 through 4', () => {
    expect(toolForKey('Digit1', 'torch', 'torch')).toBe('hand');
    expect(toolForKey('Digit2', 'orbit', 'hand')).toBe('torch');
    expect(toolForKey('Digit3', 'hand', 'hand')).toBe('hammer');
    expect(toolForKey('Digit4', 'hand', 'hand')).toBe('spray');
    expect(toolForKey('Digit5', 'hand', 'hand')).toBeNull();
  });

  it('toggles orbit with O and returns to the last play tool', () => {
    expect(toolForKey('KeyO', 'torch', 'torch')).toBe('orbit');
    expect(toolForKey('KeyO', 'orbit', 'torch')).toBe('torch');
  });

  it('ignores tool and orbit hotkeys while driving the buggy', () => {
    expect(toolForKey('KeyO', 'hand', 'hand', true)).toBeNull();
    expect(toolForKey('Digit2', 'hand', 'hand', true)).toBeNull();
  });

  it('yields Space to focused buttons only behind menus, never during live play', () => {
    expect(shouldYieldSpaceToButton('Space', true, false)).toBe(true);
    expect(shouldYieldSpaceToButton('Space', true, true)).toBe(false);
    expect(shouldYieldSpaceToButton('Space', false, false)).toBe(false);
    expect(shouldYieldSpaceToButton('KeyO', true, false)).toBe(false);
  });

  it('blocks Tab during pointer-locked gameplay so focus cannot walk onto the Orbit button', () => {
    expect(shouldBlockTabDuringPlay('Tab', true, 'playing', 'capture')).toBe(true);
    expect(shouldBlockTabDuringPlay('Tab', true, 'playing', 'drag')).toBe(false);
    expect(shouldBlockTabDuringPlay('Tab', false, 'paused', 'capture')).toBe(false);
    expect(shouldBlockTabDuringPlay('KeyW', true, 'playing', 'capture')).toBe(false);
  });

  it('cycles all play tools and wraps in both directions', () => {
    const torch = cyclePlayTool('hand', 1);
    const hammer = cyclePlayTool(torch, 1);
    const spray = cyclePlayTool(hammer, 1);
    expect([torch, hammer, spray, cyclePlayTool(spray, 1)]).toEqual(['torch', 'hammer', 'spray', 'hand']);
    expect(cyclePlayTool('hand', -1)).toBe('spray');
  });
});
