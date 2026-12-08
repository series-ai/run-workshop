import { expect, it } from 'vitest';
import { ControllerInputState, type ControllerButton, type ControllerPad } from './controllerInput';

function sample(...pressed: ControllerButton[]): ControllerPad {
  return {
    axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0 },
    buttons: Object.fromEntries(pressed.map((button) => [button, { pressed: true, value: 1 }])),
  } as ControllerPad;
}

it('cycles tools on bumper presses and toggles Orbit with Select', () => {
  const input = new ControllerInputState();
  input.update(sample());
  input.update(sample('rightBumper'));
  expect(input.frame.tool).toBe('next');
  input.update(sample('rightBumper'));
  expect(input.frame.tool).toBeNull();
  input.update(sample('leftBumper'));
  expect(input.frame.tool).toBe('previous');
  input.update(sample('select'));
  expect(input.frame.tool).toBe('orbit');
});

it('clears short pending taps from frame on consume while keeping held buttons', () => {
  const input = new ControllerInputState();
  input.update(sample());
  // Tap X (use) and hold RT (primary), then release X before the next poll.
  input.update(sample('x', 'rightTrigger'));
  input.update(sample('rightTrigger'));
  expect(input.frame.use).toBe(true);
  expect(input.frame.primary).toBe(true);
  // Consuming on tick 1 of a multi-tick catch-up clears the short tap, not the held trigger.
  input.consume();
  expect(input.frame.use).toBe(false);
  expect(input.frame.primary).toBe(true);
});
