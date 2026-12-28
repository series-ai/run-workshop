import { expect, it } from 'vitest';
import { frameClockMs } from './frameClock';

it('reads the frame timestamp from the document timeline', () => {
  expect(frameClockMs({ currentTime: 1234.5 })).toBe(1234.5);
});

it('fails loudly when the timeline has no frame time', () => {
  expect(() => frameClockMs({ currentTime: null })).toThrow('WRECK_YARD_FRAME_CLOCK_UNAVAILABLE');
});
