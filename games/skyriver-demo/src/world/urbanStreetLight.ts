/**
 * @file urbanStreetLight.ts — the street numbers of one urban ground deck, the lot grid they define,
 * and the lamp rules of the street light.
 *
 * Pure: no GL object and no random draw.
 *
 * The grid (urbanGrid.ts) stores four numbers on every deck: the lots per side and the alley, street
 * and lamp spacings the grid used for that tile. The renderer writes them to one per-instance vec4.
 * The tower shader repeats the same lot formula in GLSL, so it can draw the street surface, the lamp
 * pools and the wall light in deck-local metres. This module holds the TypeScript form of that formula.
 * The grid, the attribute writer and the street-light tests all call it, so the rule is written once.
 *
 * Lamp rules (T5c): each lamp is one pool with the shape 1 / (1 + (r / r0)^2)^2. A lamp is off for about
 * URBAN_LAMP_OFF_SHARE of the lamp cells. A lit lamp runs at 1 +- URBAN_LAMP_INTENSITY_SPREAD. About
 * URBAN_LAMP_ACCENT_SHARE of the lamp cells take the accent colour. The shader reads the three hashes
 * through urbanLampState, and the test checks the shares on the TypeScript twin of the hash.
 */

/** A deck spans its macro cell minus this inset, metres. The deck span is cell size minus inset. */
export const URBAN_DECK_INSET_M = 2;
/** The buildable span never shrinks below this, metres. */
export const URBAN_BUILDABLE_MIN_M = 80;
/** A lamp pool scale: r0 = this share of the lamp spacing. The pool falls to a quarter at r0. */
export const URBAN_LAMP_POOL_SCALE_SHARE = 0.6;
/** Lamp head height above the deck, metres. The wall light falls off as exp(-h / this). */
export const URBAN_LAMP_HEIGHT_M = 9;
/** Share of lamp cells that are off. */
export const URBAN_LAMP_OFF_SHARE = 0.1;
/** A lit lamp runs at 1 +- this value. */
export const URBAN_LAMP_INTENSITY_SPREAD = 0.25;
/** Share of lamp cells that take the accent colour. */
export const URBAN_LAMP_ACCENT_SHARE = 0.08;
/** The wall light peak, as a share of the deck pool peak. */
export const URBAN_LAMP_WALL_SHARE = 0.4;
/** Light gain of one lamp on the deck, relative to a lamp colour of unit luminance. */
export const URBAN_LAMP_DECK_GAIN = 0.29;
/** Light gain of one lamp on a facade at deck height. */
export const URBAN_LAMP_WALL_GAIN = URBAN_LAMP_WALL_SHARE * URBAN_LAMP_DECK_GAIN;

/** The role of one tower instance in the urban frame attribute. Avenue instances hold zero. */
export const URBAN_FRAME_ROLE_DECK = 1;
export const URBAN_FRAME_ROLE_STAGE = 2;

/** The four street numbers of one deck. `lotsPerSide` is 1 to 4. */
export interface UrbanStreetNumbers {
  readonly lotsPerSide: number;
  readonly alleyWidthM: number;
  readonly streetWidthM: number;
  readonly lampSpacingM: number;
}

/** The deck a stage box stands on: its centre, its width, and the street numbers of its grid. */
export interface UrbanDeckFrame {
  readonly cxM: number;
  readonly czM: number;
  readonly widthM: number;
  readonly streetGrid: UrbanStreetNumbers;
}

/** One lot, centred on the deck centre. `halfM` is half its side. Lots are square. */
export interface UrbanLotRect {
  readonly cx: number;
  readonly cz: number;
  readonly halfM: number;
}

/** The state of one lamp cell, from three hashes in [0, 1). */
export interface UrbanLampState {
  readonly on: boolean;
  /** Multiplies the lamp light. 1 +- URBAN_LAMP_INTENSITY_SPREAD. */
  readonly intensity: number;
  readonly accent: boolean;
}

/** The side of one lot, metres. The lots fill the buildable span less the alleys. */
export function urbanLotSpanM(cellSizeM: number, numbers: UrbanStreetNumbers): number {
  const buildableSpan = Math.max(URBAN_BUILDABLE_MIN_M, cellSizeM - numbers.streetWidthM);
  return (buildableSpan - numbers.alleyWidthM * (numbers.lotsPerSide - 1)) / numbers.lotsPerSide;
}

/** The distance from one lot centre to the next, metres: the lot side plus one alley. */
export function urbanLotPitchM(cellSizeM: number, numbers: UrbanStreetNumbers): number {
  return urbanLotSpanM(cellSizeM, numbers) + numbers.alleyWidthM;
}

/** The centre of lot `index` along one axis, from the deck centre, metres. `index` is 0 to n-1. */
export function urbanLotCentreOffsetM(index: number, cellSizeM: number, numbers: UrbanStreetNumbers): number {
  return (index - (numbers.lotsPerSide - 1) / 2) * urbanLotPitchM(cellSizeM, numbers);
}

/** Every lot of the deck, row by row, relative to the deck centre. */
export function urbanLotRects(cellSizeM: number, numbers: UrbanStreetNumbers): readonly UrbanLotRect[] {
  const halfM = urbanLotSpanM(cellSizeM, numbers) / 2;
  const rects: UrbanLotRect[] = [];
  for (let px = 0; px < numbers.lotsPerSide; px += 1) {
    for (let pz = 0; pz < numbers.lotsPerSide; pz += 1) {
      rects.push({
        cx: urbanLotCentreOffsetM(px, cellSizeM, numbers),
        cz: urbanLotCentreOffsetM(pz, cellSizeM, numbers),
        halfM,
      });
    }
  }
  return rects;
}

/**
 * The state of one lamp cell. The three hashes are independent draws in [0, 1). The lamp is off when
 * its hash is below the off share. The accent applies to the top share of its hash.
 */
export function urbanLampState(hashOff: number, hashIntensity: number, hashAccent: number): UrbanLampState {
  for (const h of [hashOff, hashIntensity, hashAccent]) {
    if (!(h >= 0 && h < 1)) throw new Error('SKYRIVER_URBAN_LAMP_HASH_RANGE');
  }
  return Object.freeze({
    on: hashOff >= URBAN_LAMP_OFF_SHARE,
    intensity: 1 + URBAN_LAMP_INTENSITY_SPREAD * (2 * hashIntensity - 1),
    accent: hashAccent >= 1 - URBAN_LAMP_ACCENT_SHARE,
  });
}

/**
 * TypeScript twin of skyHash12 (atmosphere.ts, SKYRIVER_HASH_GLSL): fract(sin(dot(p, (127.1, 311.7)))
 * * 43758.5453123). The shader runs in single precision, so the two agree in distribution, not bit for bit.
 */
export function skyHash12Twin(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

const glslLiteral = (value: number): string => (Number.isInteger(value) ? `${value}.0` : String(value));

/** GLSL twin of urbanLampState. Generated from the same constants, so the shader cannot drift. */
export const URBAN_LAMP_GLSL = /* glsl */ `
const float URBAN_LAMP_POOL_SCALE = ${glslLiteral(URBAN_LAMP_POOL_SCALE_SHARE)};
const float URBAN_LAMP_HEIGHT_M = ${glslLiteral(URBAN_LAMP_HEIGHT_M)};
const float URBAN_LAMP_OFF_SHARE = ${glslLiteral(URBAN_LAMP_OFF_SHARE)};
const float URBAN_LAMP_INTENSITY_SPREAD = ${glslLiteral(URBAN_LAMP_INTENSITY_SPREAD)};
const float URBAN_LAMP_ACCENT_SHARE = ${glslLiteral(URBAN_LAMP_ACCENT_SHARE)};
// Returns vec3( on, intensity, accent ). The hashes are skyHash12 values in [0, 1).
vec3 urbanLampState( float hashOff, float hashIntensity, float hashAccent ) {
  return vec3(
    step( URBAN_LAMP_OFF_SHARE, hashOff ),
    1.0 + URBAN_LAMP_INTENSITY_SPREAD * ( 2.0 * hashIntensity - 1.0 ),
    step( 1.0 - URBAN_LAMP_ACCENT_SHARE, hashAccent )
  );
}
`;
