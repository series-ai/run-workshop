import { describe, expect, it } from 'vitest';
import { cyclePlayTool, isThrusterHeld, toolForKey } from './keyBindings';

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

  it('cycles all play tools and wraps in both directions', () => {
    const torch = cyclePlayTool('hand', 1);
    const hammer = cyclePlayTool(torch, 1);
    const spray = cyclePlayTool(hammer, 1);
    expect([torch, hammer, spray, cyclePlayTool(spray, 1)]).toEqual(['torch', 'hammer', 'spray', 'hand']);
    expect(cyclePlayTool('hand', -1)).toBe('spray');
  });
});
