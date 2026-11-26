import { describe, expect, it } from 'vitest';
import { createSyncplayRuntimePin } from '@series-inc/rundot-syncplay/node';
import { MAX_PLAYERS } from './constants';
import { decodeYardInput, encodeYardInput, NEUTRAL_INPUT, TOOL, type YardInput } from './input';
import { YARD_INPUT_SCHEMA, yardSessionMetadata } from './session-config';

describe('yard input codec', () => {
  it('round trips a full input', () => {
    const input: YardInput = {
      attraction: 0, attractionRequest: 0,
      tool: TOOL.torch,
      pressed: true,
      secondary: false,
      drop: true,
      use: true,
      jetpack: true,
      moveX: 1,
      moveZ: -1,
      yaw: 1570,
      pitch: -350,
    };
    expect(decodeYardInput(encodeYardInput(input))).toEqual(input);
  });

  it('decodes canonical null to the neutral input', () => {
    expect(decodeYardInput(null)).toEqual(NEUTRAL_INPUT);
    expect(NEUTRAL_INPUT.tool).toBe(TOOL.none);
    expect(NEUTRAL_INPUT.pressed).toBe(false);
  });

  it('rejects a client-supplied ray origin and direction', () => {
    const payload = { ...NEUTRAL_INPUT, ox: 1000, oy: 2000, oz: 3000, dx: 0, dy: 0, dz: -10000 };
    expect(() => decodeYardInput(payload)).toThrow('SYNCPLAY_INPUT_DECODE_INVALID');
  });

  it('mints a valid Syncplay runtime pin with YARD_INPUT_SCHEMA', () => {
    const pin = createSyncplayRuntimePin(yardSessionMetadata(MAX_PLAYERS));
    expect(pin.inputSchema).toEqual(YARD_INPUT_SCHEMA);
  });
});
