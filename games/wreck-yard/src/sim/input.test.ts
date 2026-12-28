import { describe, expect, it } from 'vitest';
import { createSyncplayRuntimePin } from '@series-inc/rundot-syncplay/node';
import { MAX_PLAYERS } from './constants';
import {
  decodeYardInput,
  encodeYardInput,
  NEUTRAL_INPUT,
  normalizeSignedZero,
  normalizeYardInput,
  TOOL,
  type YardInput,
} from './input';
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

  it('normalizes signed zero on every numeric yard field without altering neutral or bounds validation', () => {
    expect(Object.is(normalizeSignedZero(-0), -0)).toBe(false);
    expect(normalizeSignedZero(-0)).toBe(0);
    expect(Number.isNaN(normalizeSignedZero(Number.NaN))).toBe(true);
    expect(normalizeSignedZero(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);

    const signedZeroInput: YardInput = {
      ...NEUTRAL_INPUT,
      attraction: -0 as YardInput['attraction'],
      attractionRequest: -0,
      tool: -0 as YardInput['tool'],
      moveX: -0,
      moveZ: -0,
      yaw: Math.round(-0.0002 * 1000),
      pitch: -0,
    };
    expect(Object.is(signedZeroInput.yaw, -0)).toBe(true);
    const normalized = normalizeYardInput(signedZeroInput);
    for (const key of ['attraction', 'attractionRequest', 'tool', 'moveX', 'moveZ', 'yaw', 'pitch'] as const) {
      expect(normalized[key]).toBe(0);
      expect(Object.is(normalized[key], -0)).toBe(false);
    }

    const encoded = encodeYardInput(signedZeroInput);
    const decoded = decodeYardInput(encoded);
    for (const key of ['attraction', 'attractionRequest', 'tool', 'moveX', 'moveZ', 'yaw', 'pitch'] as const) {
      expect(Object.is(decoded[key], -0)).toBe(false);
    }

    // Neutral input encodes identically to NEUTRAL_INPUT even when passed with signed zeros.
    const neutralWithSignedZero: YardInput = { ...NEUTRAL_INPUT, moveX: -0, moveZ: -0, yaw: -0, pitch: -0 };
    const encodedNeutral = encodeYardInput(neutralWithSignedZero);
    expect(encodedNeutral).toEqual(encodeYardInput(NEUTRAL_INPUT));
    if (encodedNeutral && typeof encodedNeutral === 'object') {
      for (const value of Object.values(encodedNeutral)) {
        if (typeof value === 'number') expect(Object.is(value, -0)).toBe(false);
      }
    }

    // Out-of-bounds and non-finite inputs remain rejected by codec validation.
    expect(() => encodeYardInput({ ...NEUTRAL_INPUT, yaw: 3201 })).toThrow();
    expect(() => encodeYardInput({ ...NEUTRAL_INPUT, pitch: -1501 })).toThrow();
    expect(() => encodeYardInput({ ...NEUTRAL_INPUT, moveX: 2 })).toThrow();
    expect(() => encodeYardInput({ ...NEUTRAL_INPUT, yaw: Number.NaN })).toThrow();
    expect(() => encodeYardInput({ ...NEUTRAL_INPUT, pitch: Number.POSITIVE_INFINITY })).toThrow();
  });

  it('rejects a client-supplied ray origin and direction', () => {
    const payload = { ...NEUTRAL_INPUT, ox: 1000, oy: 2000, oz: 3000, dx: 0, dy: 0, dz: -10000 };
    expect(() => decodeYardInput(payload)).toThrow('SYNCPLAY_INPUT_DECODE_INVALID');
    expect(() => encodeYardInput(payload as YardInput)).toThrow();
  });

  it('mints a valid Syncplay runtime pin with YARD_INPUT_SCHEMA and wireProtocol 3', () => {
    const metadata = yardSessionMetadata(MAX_PLAYERS);
    expect(metadata.wireProtocol).toBe(3);
    const pin = createSyncplayRuntimePin(metadata);
    expect(pin.inputSchema).toEqual(YARD_INPUT_SCHEMA);
    expect(pin.wireProtocol).toBe(3);
  });
});
