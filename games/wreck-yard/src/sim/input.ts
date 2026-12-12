import { defineSyncplayInputCodec } from '@series-inc/rundot-syncplay/browser';
import type { AttractionCommand } from './attractions';

export const TOOL = { hand: 0, torch: 1, none: 2, hammer: 3, spray: 4 } as const;
export type Tool = (typeof TOOL)[keyof typeof TOOL];

export interface YardInput {
  readonly attraction: AttractionCommand;
  readonly attractionRequest: number;
  readonly tool: Tool;
  readonly pressed: boolean;
  /** The gravity gun's punt (right mouse button). */
  readonly secondary: boolean;
  /** Release a held body without a velocity boost. */
  readonly drop: boolean;
  /** Use (E or F): press a contraption button, get in or out of the buggy. */
  readonly use: boolean;
  readonly jetpack: boolean;
  /** Strafe: -1 (left) to 1 (right) */
  readonly moveX: number;
  /** Forward/backward: -1 (backward) to 1 (forward) */
  readonly moveZ: number;
  /** Aim yaw in milliradians (-3200 to 3200). */
  readonly yaw: number;
  /** Aim pitch in milliradians (-1500 to 1500). */
  readonly pitch: number;
}

export const ANGLE_SCALE = 1000; // milliradians
export const LOOK_PITCH_LIMIT = 1.45; // radians

/** Convert IEEE-754 negative zero to +0 while leaving invalid or non-finite values untouched for validation. */
export function normalizeSignedZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/** Canonicalize all numeric yard input fields before local prediction, sampling, or wire encoding. */
export function normalizeYardInput(input: YardInput): YardInput {
  const attraction = normalizeSignedZero(input.attraction) as AttractionCommand;
  const attractionRequest = normalizeSignedZero(input.attractionRequest);
  const tool = normalizeSignedZero(input.tool) as Tool;
  const moveX = normalizeSignedZero(input.moveX);
  const moveZ = normalizeSignedZero(input.moveZ);
  const yaw = normalizeSignedZero(input.yaw);
  const pitch = normalizeSignedZero(input.pitch);
  if (
    Object.is(attraction, input.attraction)
    && Object.is(attractionRequest, input.attractionRequest)
    && Object.is(tool, input.tool)
    && Object.is(moveX, input.moveX)
    && Object.is(moveZ, input.moveZ)
    && Object.is(yaw, input.yaw)
    && Object.is(pitch, input.pitch)
  ) {
    return input;
  }
  return { ...input, attraction, attractionRequest, tool, moveX, moveZ, yaw, pitch };
}

const {
  neutralInput: NEUTRAL_INPUT,
  encodeInput: encodeRawYardInput,
  decodeInput: decodeYardInput,
} = defineSyncplayInputCodec<YardInput>({
  attraction: { kind: 'int', min: 0, max: 5, neutral: 0 },
  attractionRequest: { kind: 'int', min: 0, max: 65535, neutral: 0 },
  tool: { kind: 'enum', values: Object.values(TOOL), neutral: TOOL.none },
  pressed: { kind: 'boolean', neutral: false },
  secondary: { kind: 'boolean', neutral: false },
  drop: { kind: 'boolean', neutral: false },
  use: { kind: 'boolean', neutral: false },
  jetpack: { kind: 'boolean', neutral: false },
  moveX: { kind: 'int', min: -1, max: 1, neutral: 0 },
  moveZ: { kind: 'int', min: -1, max: 1, neutral: 0 },
  yaw: { kind: 'int', min: -3200, max: 3200, neutral: 0 },
  pitch: { kind: 'int', min: -1500, max: 1500, neutral: 0 },
});

export { NEUTRAL_INPUT, decodeYardInput };

export function encodeYardInput(input: YardInput): ReturnType<typeof encodeRawYardInput> {
  return encodeRawYardInput(normalizeYardInput(input));
}
