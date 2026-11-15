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
export const URBAN_LAMP_POOL_SCALE_SHARE = 0.4;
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

/** GLSL mod: the result has the sign of the divisor. */
function flooredMod(value: number, divisor: number): number {
  return value - divisor * Math.floor(value / divisor);
}

/** The deck key of the lamp hashes, as urbanDeckKey() in render/city.ts computes it. */
export function urbanDeckKeyTwin(frame: UrbanDeckFrame): readonly [number, number] {
  return Object.freeze([flooredMod(Math.floor(frame.cxM), 997), flooredMod(Math.floor(frame.czM), 991)] as const);
}

/**
 * The lamp state hash. Every constant lives in URBAN_LAMP_HASH. The TypeScript twin (urbanLampHash) and the
 * GLSL block (URBAN_LAMP_GLSL) are both written from this table, so they cannot drift apart.
 *
 * The hash takes two whole numbers below 2^20: a lamp cell index and the deck key. It adds, multiplies and
 * takes a modulus, and every product and sum stays below 2^24. Each step is exact in 32-bit float. The last
 * step is one division by the modulus. The three states use one function with three salts.
 */
export const URBAN_LAMP_HASH = Object.freeze({
  /** A prime. Every reduced value lies in 0 .. modulus - 1. */
  modulus: 4093,
  /** The largest whole-number input: 2^20 - 1. */
  inputMax: 1048575,
  /** Round one: (p * cellMul + q * deckMul + salt) reduced, where p and q are the reduced inputs. */
  cellMul: 1987,
  deckMul: 1213,
  /** Round two: (u * squareMul + s * linearMul) reduced, where s is round one and u = s * s reduced. */
  squareMul: 1601,
  linearMul: 977,
  /** One salt per lamp state: off, intensity and accent. */
  saltOff: 2531,
  saltIntensity: 3209,
  saltAccent: 611,
});

/** The largest whole number that float32 holds exactly, plus one: 2^24. Every hash step stays below it. */
export const URBAN_LAMP_HASH_EXACT_LIMIT = 2 ** 24;

/** The three lamp states, one hash each. */
export type UrbanLampChannel = 'off' | 'intensity' | 'accent';

const URBAN_LAMP_HASH_SALT: Readonly<Record<UrbanLampChannel, number>> = Object.freeze({
  off: URBAN_LAMP_HASH.saltOff,
  intensity: URBAN_LAMP_HASH.saltIntensity,
  accent: URBAN_LAMP_HASH.saltAccent,
});

/**
 * The largest product or sum of the hash, for the largest reduced input. It must stay below
 * URBAN_LAMP_HASH_EXACT_LIMIT. The tests check it.
 */
export function urbanLampHashLargestStep(): number {
  const top = URBAN_LAMP_HASH.modulus - 1;
  const salt = Math.max(...Object.values(URBAN_LAMP_HASH_SALT));
  return Math.max(
    URBAN_LAMP_HASH.inputMax,
    top * URBAN_LAMP_HASH.cellMul,
    top * URBAN_LAMP_HASH.deckMul,
    top * URBAN_LAMP_HASH.cellMul + top * URBAN_LAMP_HASH.deckMul + salt,
    top * top,
    top * URBAN_LAMP_HASH.squareMul,
    top * URBAN_LAMP_HASH.linearMul,
    top * URBAN_LAMP_HASH.squareMul + top * URBAN_LAMP_HASH.linearMul,
  );
}

/**
 * The lamp hash of one lamp cell for one state, in [0, 1). The inputs are the lamp cell index and the deck key,
 * whole numbers from 0 to URBAN_LAMP_HASH.inputMax. Any other input throws.
 */
export function urbanLampHash(a: number, b: number, channel: UrbanLampChannel): number {
  for (const value of [a, b]) {
    if (!Number.isInteger(value) || value < 0 || value > URBAN_LAMP_HASH.inputMax) {
      throw new Error(`SKYRIVER_URBAN_LAMP_HASH_INPUT:${String(value)}`);
    }
  }
  const m = URBAN_LAMP_HASH.modulus;
  const p = flooredMod(a, m);
  const q = flooredMod(b, m);
  const s = flooredMod(p * URBAN_LAMP_HASH.cellMul + q * URBAN_LAMP_HASH.deckMul + URBAN_LAMP_HASH_SALT[channel], m);
  const u = flooredMod(s * s, m);
  const t = flooredMod(u * URBAN_LAMP_HASH.squareMul + s * URBAN_LAMP_HASH.linearMul, m);
  return t / m;
}

/** The lamp state of one lamp cell, from its key. The shader takes the same three hashes of the same cell. */
export function urbanLampStateOfCell(a: number, b: number): UrbanLampState {
  return urbanLampState(urbanLampHash(a, b, 'off'), urbanLampHash(a, b, 'intensity'), urbanLampHash(a, b, 'accent'));
}

/** One lamp of the street light field. Its position is in deck-local metres, from the deck centre. */
export interface UrbanLampPoint {
  readonly x: number;
  readonly z: number;
  /** Which lot edge carries the lamp. An x-edge lamp stands on a lot's side along z, and the reverse. */
  readonly edge: 'x' | 'z';
  /** The hash key of the lamp, as the shader forms it: the lamp cell plus the deck key. */
  readonly key: readonly [number, number];
  readonly state: UrbanLampState;
}

/** The lamp state of a hash key: the lamp cell index and the deck key, as the shader forms them. */
function lampStateOfKey(key: readonly [number, number]): UrbanLampState {
  return urbanLampStateOfCell(key[0], key[1]);
}

/** The lot centre offsets and the lot span of one deck, as the shader derives them. */
function deckLotGeometry(frame: UrbanDeckFrame): {
  readonly n: number;
  readonly span: number;
  readonly halfM: number;
  readonly pitch: number;
  readonly segments: number;
  readonly centre: (index: number) => number;
} {
  const numbers = frame.streetGrid;
  const cellSizeM = frame.widthM + URBAN_DECK_INSET_M;
  const span = urbanLotSpanM(cellSizeM, numbers);
  const spacing = numbers.lampSpacingM;
  if (!(spacing > 0)) throw new Error(`SKYRIVER_URBAN_LAMP_SPACING:${spacing}`);
  return {
    n: numbers.lotsPerSide,
    span,
    halfM: span / 2,
    pitch: urbanLotPitchM(cellSizeM, numbers),
    segments: Math.floor(span / spacing),
    centre: (index: number) => urbanLotCentreOffsetM(index, cellSizeM, numbers),
  };
}

/**
 * Every lamp of one deck, as the lamp field of render/city.ts places it. A lamp stands on each lot
 * edge, every lampSpacingM along the edge, with one lamp at each step k from 0 to the segment count.
 * Both lot edges that face an alley carry a lamp. The list holds x-edge lamps, then z-edge lamps, lot by lot.
 */
export function urbanLampPoints(frame: UrbanDeckFrame): readonly UrbanLampPoint[] {
  const g = deckLotGeometry(frame);
  const spacing = frame.streetGrid.lampSpacingM;
  const deckKey = urbanDeckKeyTwin(frame);
  const out: UrbanLampPoint[] = [];
  const at = (k: number): number => Math.min((k + 0.5) * spacing, g.span);
  for (let jx = 0; jx < g.n; jx += 1) {
    for (let jr = 0; jr < g.n; jr += 1) {
      const cx = g.centre(jx);
      const cz = g.centre(jr);
      for (const es of [-1, 1]) {
        for (let k = 0; k <= g.segments; k += 1) {
          const key = [(2 * jx + (es > 0 ? 1 : 0)) * 64 + k + deckKey[0], 2 * jr + deckKey[1]] as const;
          out.push({ x: cx + es * g.halfM, z: cz - g.halfM + at(k), edge: 'x', key, state: lampStateOfKey(key) });
        }
      }
      for (const es of [-1, 1]) {
        for (let k = 0; k <= g.segments; k += 1) {
          const key = [jx * 64 + k + deckKey[0], 2 * (2 * jr + (es > 0 ? 1 : 0)) + 1 + deckKey[1]] as const;
          out.push({ x: cx - g.halfM + at(k), z: cz + es * g.halfM, edge: 'z', key, state: lampStateOfKey(key) });
        }
      }
    }
  }
  return Object.freeze(out);
}

/**
 * One lamp per position. A lot corner can hold two lamps of the field: the last lamp of one lot edge and
 * the first lamp of the next. The later one at the same position is dropped, and the first one stays.
 */
export function uniqueLampPositions(points: readonly UrbanLampPoint[]): readonly UrbanLampPoint[] {
  const seen = new Set<string>();
  const out: UrbanLampPoint[] = [];
  for (const point of points) {
    const key = `${point.x},${point.z}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(point);
  }
  return Object.freeze(out);
}

/**
 * The lamps that the shader sums for one deck point: the eight candidates of render/city.ts
 * (urbanLampField). The point takes the lamps on the two lot columns and the two lot rows that face it
 * across its nearest boundary on each axis. Each candidate lamp sits at the step k that the point selects.
 */
export function urbanLampCandidates(frame: UrbanDeckFrame, x: number, z: number): readonly UrbanLampPoint[] {
  const g = deckLotGeometry(frame);
  const spacing = frame.streetGrid.lampSpacingM;
  const deckKey = urbanDeckKeyTwin(frame);
  const clampIndex = (v: number): number => Math.min(Math.max(v, 0), g.n - 1);
  const ix = clampIndex(Math.floor(x / g.pitch + 0.5 * (g.n - 1) + 0.5));
  const iz = clampIndex(Math.floor(z / g.pitch + 0.5 * (g.n - 1) + 0.5));
  const sx = x - g.centre(ix) >= 0 ? 1 : -1;
  const sz = z - g.centre(iz) >= 0 ? 1 : -1;
  const inRange = (j: number): boolean => j >= 0 && j <= g.n - 1;
  const out: UrbanLampPoint[] = [];
  const xEdge = (jx: number, es: number, jr: number): void => {
    if (!inRange(jx) || !inRange(jr)) return;
    const cz = g.centre(jr);
    const k = Math.min(Math.max(Math.floor((z - cz + g.halfM) / spacing), 0), g.segments);
    const key = [(2 * jx + (es > 0 ? 1 : 0)) * 64 + k + deckKey[0], 2 * jr + deckKey[1]] as const;
    out.push({ x: g.centre(jx) + es * g.halfM, z: cz - g.halfM + Math.min((k + 0.5) * spacing, g.span), edge: 'x', key, state: lampStateOfKey(key) });
  };
  const zEdge = (jz: number, es: number, jc: number): void => {
    if (!inRange(jz) || !inRange(jc)) return;
    const cx = g.centre(jc);
    const k = Math.min(Math.max(Math.floor((x - cx + g.halfM) / spacing), 0), g.segments);
    const key = [jc * 64 + k + deckKey[0], 2 * (2 * jz + (es > 0 ? 1 : 0)) + 1 + deckKey[1]] as const;
    out.push({ x: cx - g.halfM + Math.min((k + 0.5) * spacing, g.span), z: g.centre(jz) + es * g.halfM, edge: 'z', key, state: lampStateOfKey(key) });
  };
  xEdge(ix, sx, iz);
  xEdge(ix, sx, iz + sz);
  xEdge(ix + sx, -sx, iz);
  xEdge(ix + sx, -sx, iz + sz);
  zEdge(iz, sz, ix);
  zEdge(iz, sz, ix + sx);
  zEdge(iz + sz, -sz, ix);
  zEdge(iz + sz, -sz, ix + sx);
  return Object.freeze(out);
}

/**
 * TypeScript twin of the lamp pool of render/city.ts (urbanLampPool): 1 / (1 + (d / r0)^2)^2, with
 * r0 = URBAN_LAMP_POOL_SCALE_SHARE times the lamp spacing.
 */
export function urbanLampPoolTwin(distanceM: number, spacingM: number): number {
  const r0 = URBAN_LAMP_POOL_SCALE_SHARE * spacingM;
  const u = 1 + (distanceM * distanceM) / (r0 * r0);
  return 1 / (u * u);
}

const glslLiteral = (value: number): string => (Number.isInteger(value) ? `${value}.0` : String(value));

/** The GLSL name of each constant of URBAN_LAMP_HASH. A key that is missing here is a compile-time error. */
const URBAN_LAMP_HASH_GLSL_NAME: Readonly<Record<keyof typeof URBAN_LAMP_HASH, string>> = Object.freeze({
  modulus: 'URBAN_LAMP_HASH_MOD',
  inputMax: 'URBAN_LAMP_HASH_INPUT_MAX',
  cellMul: 'URBAN_LAMP_HASH_CELL_MUL',
  deckMul: 'URBAN_LAMP_HASH_DECK_MUL',
  squareMul: 'URBAN_LAMP_HASH_SQUARE_MUL',
  linearMul: 'URBAN_LAMP_HASH_LINEAR_MUL',
  saltOff: 'URBAN_LAMP_HASH_SALT_OFF',
  saltIntensity: 'URBAN_LAMP_HASH_SALT_INTENSITY',
  saltAccent: 'URBAN_LAMP_HASH_SALT_ACCENT',
});

/** The constants of URBAN_LAMP_HASH, as GLSL const floats. */
export const URBAN_LAMP_HASH_GLSL_CONSTANTS: readonly string[] = Object.freeze(
  (Object.keys(URBAN_LAMP_HASH) as (keyof typeof URBAN_LAMP_HASH)[]).map(
    (key) => `const float ${URBAN_LAMP_HASH_GLSL_NAME[key]} = ${glslLiteral(URBAN_LAMP_HASH[key])};`,
  ),
);

/** GLSL twin of urbanLampState and urbanLampHash. Generated from the same constants, so the shader cannot drift. */
export const URBAN_LAMP_GLSL = /* glsl */ `
const float URBAN_LAMP_POOL_SCALE = ${glslLiteral(URBAN_LAMP_POOL_SCALE_SHARE)};
const float URBAN_LAMP_HEIGHT_M = ${glslLiteral(URBAN_LAMP_HEIGHT_M)};
const float URBAN_LAMP_OFF_SHARE = ${glslLiteral(URBAN_LAMP_OFF_SHARE)};
const float URBAN_LAMP_INTENSITY_SPREAD = ${glslLiteral(URBAN_LAMP_INTENSITY_SPREAD)};
const float URBAN_LAMP_ACCENT_SHARE = ${glslLiteral(URBAN_LAMP_ACCENT_SHARE)};
${URBAN_LAMP_HASH_GLSL_CONSTANTS.join('\n')}
// Returns vec3( on, intensity, accent ). The hashes are lamp hash values in [0, 1).
vec3 urbanLampState( float hashOff, float hashIntensity, float hashAccent ) {
  return vec3(
    step( URBAN_LAMP_OFF_SHARE, hashOff ),
    1.0 + URBAN_LAMP_INTENSITY_SPREAD * ( 2.0 * hashIntensity - 1.0 ),
    step( 1.0 - URBAN_LAMP_ACCENT_SHARE, hashAccent )
  );
}
// Exact modulus of a whole number below 2^24. The quotient is corrected by one step each way, so a division
// that rounds low or high on the GPU cannot change the remainder.
float urbanExactMod( float x, float m ) {
  float r = x - m * floor( x / m );
  r -= m * step( m, r );
  r += m * ( 1.0 - step( 0.0, r ) );
  return r;
}
// One lamp hash of a cell (a whole-number pair). The steps are those of urbanLampHash in urbanStreetLight.ts.
float urbanLampHash( vec2 cell, float salt ) {
  float p = urbanExactMod( cell.x, URBAN_LAMP_HASH_MOD );
  float q = urbanExactMod( cell.y, URBAN_LAMP_HASH_MOD );
  float s = urbanExactMod( p * URBAN_LAMP_HASH_CELL_MUL + q * URBAN_LAMP_HASH_DECK_MUL + salt, URBAN_LAMP_HASH_MOD );
  float u = urbanExactMod( s * s, URBAN_LAMP_HASH_MOD );
  float t = urbanExactMod( u * URBAN_LAMP_HASH_SQUARE_MUL + s * URBAN_LAMP_HASH_LINEAR_MUL, URBAN_LAMP_HASH_MOD );
  return t / URBAN_LAMP_HASH_MOD;
}
// The lamp state of a cell, vec3( on, intensity, accent ). The same as urbanLampStateOfCell.
vec3 urbanLampCellState( vec2 cell ) {
  return urbanLampState(
    urbanLampHash( cell, URBAN_LAMP_HASH_SALT_OFF ),
    urbanLampHash( cell, URBAN_LAMP_HASH_SALT_INTENSITY ),
    urbanLampHash( cell, URBAN_LAMP_HASH_SALT_ACCENT )
  );
}
`;
