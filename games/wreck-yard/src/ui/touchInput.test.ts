import { expect, it } from 'vitest';
import { NEUTRAL_INPUT, TOOL } from '../sim/input';
import { consumeTouchSample, neutralTouchInput, queueTouchPrimary, touchPrimary } from './touchInput';

it.each([TOOL.hammer, TOOL.spray])('keeps a short primary tap for tool %s until the game samples it', (tool) => {
  const input = neutralTouchInput();
  queueTouchPrimary(input);
  input.primary = false;
  expect(touchPrimary(input, tool)).toBe(true);
  consumeTouchSample(input, { ...NEUTRAL_INPUT, tool, pressed: true }, 1);
  expect(touchPrimary(input, tool)).toBe(false);
});
