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
 * Lamp rules (T5c, T12a, T15a): each lamp is one pool. The pool is URBAN_LAMP_POOL_PEAK times the core
 * 1 / (1 + (d / r0)^2)^2 times a roll-off exp(-(d / R)^2) (T15a: a Gaussian, longer than the T12a sixth power).
 * Its half level lies near 10.5 m, and it is below 0.05 of the peak beyond 25 m. The core
 * radius r0 is URBAN_LAMP_POOL_SCALE_SHARE times the lamp spacing, and never more than
 * URBAN_LAMP_POOL_MAX_M, so a wide lamp spacing does not give a wide pool. A lamp is off for about
 * URBAN_LAMP_OFF_SHARE of the lamp cells. A lit lamp runs at 1 +- URBAN_LAMP_INTENSITY_SPREAD. About
 * URBAN_LAMP_ACCENT_SHARE of the lamp cells take the accent colour. The shader reads the three hashes
 * through urbanLampState, and the test checks the shares on the TypeScript twin of the hash.
 *
 * Wet ground (T12a): each lit lamp head also gives a mirror highlight on the wet deck. The highlight is
 * the glossy lobe of the distance from the head to the mirrored view ray (urbanLampGlintRaw). It is
 * stretched along the horizontal view direction, and stronger at grazing angles. Its TypeScript twin is
 * urbanLampGlintTwin, and the shader has the same function (URBAN_LAMP_GLSL).
 */

/** A deck spans its macro cell minus this inset, metres. The deck span is cell size minus inset. */
export const URBAN_DECK_INSET_M = 2;
/** The buildable span never shrinks below this, metres. */
export const URBAN_BUILDABLE_MIN_M = 80;
/** A lamp pool core radius: r0 = this share of the lamp spacing, capped at URBAN_LAMP_POOL_MAX_M. */
export const URBAN_LAMP_POOL_SCALE_SHARE = 0.75;
/** The largest core radius of a lamp pool, metres. Every urban kit spacing (28 m or more) reaches it. */
export const URBAN_LAMP_POOL_MAX_M = 20;
/**
 * The radius R of the roll-off exp(-(d / R)^2) of a lamp pool, metres. T15a: the roll-off is Gaussian and
 * longer (was exp(-(d / 13)^6), a sharp edge near 14 m that read as a disc).
 */
export const URBAN_LAMP_TAIL_RADIUS_M = 16;
/** T15a. The peak of a lamp pool, relative to the core at the lamp foot. The pool is lower and wider. */
export const URBAN_LAMP_POOL_PEAK = 0.6;
/**
 * Share of the pool centre that turns toward white (a hot centre). At the peak, the saturation falls by
 * this share. T15e: 0.5, the HEAD value. T15a had 0.3, which made the centre more saturated, so it is restored.
 */
export const URBAN_LAMP_HOT_CENTRE_SHARE = 0.5;
/** T15a. A stage facade and a deck side face take a lamp wash over this height above the deck, metres. */
export const URBAN_FACADE_WASH_HEIGHT_M = 30;
/** T15a. The wash is full at the foot and falls to zero over the upper part of URBAN_FACADE_WASH_HEIGHT_M. */
export const URBAN_FACADE_WASH_FALL_START_M = 18;
/**
 * T15e. Share of the wash at the foot of a wall, the same for every urban district. The wash is
 * URBAN_FACADE_WASH_SHARE times ( 0.5 times the mean lamp level of the deck + 0.5 times the lamp field at
 * URBAN_FACADE_PROBE_M in front of the wall ), in the lamp colour, times the height fall urbanFacadeWashTwin.
 * The mean lamp level is the cell mean (urbanLampCellMeanTableTwin in the shader form) times the lit share (1 - URBAN_LAMP_OFF_SHARE).
 */
export const URBAN_FACADE_WASH_SHARE = 0.4;
/** T15a. The distance in front of a wall where the wash samples the lit street, metres. */
export const URBAN_FACADE_PROBE_M = 8;
/** T15a. The line of light along the top edge of a deck side face, share of the lamp pool peak. */
export const URBAN_SIDE_TOP_LINE_SHARE = 0.3;
/** T15a. Lit share of the windows in the first floors above the deck of a stage facade near the street. */
export const URBAN_NEAR_LIT_SHARE_HOT = 0.34;
export const URBAN_NEAR_LIT_SHARE_OTHER = 0.23;
/** T15a. The near-street window band: six floors of about 4.5 m. */
export const URBAN_NEAR_LIT_BAND_M = 27;
/** T15a. Vertical joint spacing of a wall with no window grid, metres. */
export const URBAN_WALL_PANEL_M = 3.5;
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
export const URBAN_LAMP_DECK_GAIN = 0.077;
/** Light gain of one lamp on a facade at deck height. */
export const URBAN_LAMP_WALL_GAIN = URBAN_LAMP_WALL_SHARE * URBAN_LAMP_DECK_GAIN;
/**
 * The lamp spacing of the gain rule: the deck and wall gains scale with sqrt(lampSpacingM / this). The
 * magenta kit (28 m) is the reference. A wider spacing has fewer lamps per street, so each lamp gives more light.
 */
export const URBAN_LAMP_REF_SPACING_M = 28;
/** Width of the mirror highlight of a lamp head on the wet deck, metres, across the view direction. */
export const URBAN_GLINT_SIGMA_M = 0.6;
/** Extra width of the highlight along the horizontal view direction, at grazing angles: sigma * (1 + this * (1 - cos)). */
export const URBAN_GLINT_STRETCH = 12;
/** Gain of the mirror highlight, relative to the lamp colour at unit luminance. */
export const URBAN_GLINT_GAIN = 12;
/** Peak of the faint sky reflection in the puddles, relative to the lamp colour at unit luminance. */
export const URBAN_GLINT_SKY_GAIN = 0.02;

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
 * T15e. The exponent of the spacing gain. The deck and the wall gains scale with (lampSpacingM / ref)^p. T15a had
 * p = 0.5 (square root). A lamp cell has one lamp per s^2 of ground, and the cell mean of the pool does not depend on
 * s when p = 2, so the deck mean stays the same for every spacing. The value is set by item 2 (see the report).
 */
export const URBAN_LAMP_SPACING_GAIN_POWER = 2;

/**
 * The gain factor of the lamp spacing: (lampSpacingM / URBAN_LAMP_REF_SPACING_M)^URBAN_LAMP_SPACING_GAIN_POWER.
 * The deck and the wall gains are multiplied by it. render/city.ts writes the same expression in GLSL (vStreetGrid.w).
 */
export function urbanLampSpacingGainTwin(spacingM: number): number {
  if (!(spacingM > 0)) throw new Error(`SKYRIVER_URBAN_LAMP_SPACING_GAIN:${spacingM}`);
  return (spacingM / URBAN_LAMP_REF_SPACING_M) ** URBAN_LAMP_SPACING_GAIN_POWER;
}

/**
 * The core radius of a lamp pool, metres: URBAN_LAMP_POOL_SCALE_SHARE times the spacing, capped at
 * URBAN_LAMP_POOL_MAX_M. render/city.ts writes the same two steps (r0, then rp = min(r0, cap)).
 */
export function urbanLampPoolRadiusM(spacingM: number): number {
  if (!(spacingM > 0)) throw new Error(`SKYRIVER_URBAN_LAMP_POOL_SPACING:${spacingM}`);
  return Math.min(URBAN_LAMP_POOL_SCALE_SHARE * spacingM, URBAN_LAMP_POOL_MAX_M);
}

/**
 * TypeScript twin of the lamp pool of render/city.ts: the core 1 / (1 + (d / r0)^2)^2 of urbanLampPool,
 * times the roll-off urbanLampTailTwin. Its value is 1 at the lamp foot.
 */
export function urbanLampPoolTwin(distanceM: number, spacingM: number): number {
  const r0 = urbanLampPoolRadiusM(spacingM);
  const u = 1 + (distanceM * distanceM) / (r0 * r0);
  return URBAN_LAMP_POOL_PEAK * (1 / (u * u)) * urbanLampTailTwin(distanceM);
}

/** TypeScript twin of urbanLampTail in URBAN_LAMP_GLSL: exp(-(d / R)^2), R = URBAN_LAMP_TAIL_RADIUS_M. */
export function urbanLampTailTwin(distanceM: number): number {
  const q = (distanceM * distanceM) / (URBAN_LAMP_TAIL_RADIUS_M * URBAN_LAMP_TAIL_RADIUS_M);
  return Math.exp(-q);
}

/** Grid of the cell average: URBAN_LAMP_CELL_GRID by URBAN_LAMP_CELL_GRID midpoints over one lamp cell. */
export const URBAN_LAMP_CELL_GRID = 200;

/**
 * T15e. The mean of the pool twin over one lamp cell: a square of side spacingM with its lamp at the centre. The
 * average is a midpoint sum over URBAN_LAMP_CELL_GRID squared points. The pool value is urbanLampPoolTwin, so the
 * peak, the core and the roll-off are all included. The lamp state (lit share, intensity) is not included.
 */
export function urbanLampCellMeanTwin(spacingM: number): number {
  if (!(spacingM > 0)) throw new Error(`SKYRIVER_URBAN_LAMP_CELL_SPACING:${spacingM}`);
  const n = URBAN_LAMP_CELL_GRID;
  const h = spacingM / n;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const x = -spacingM / 2 + (i + 0.5) * h;
    for (let j = 0; j < n; j += 1) {
      const z = -spacingM / 2 + (j + 0.5) * h;
      sum += urbanLampPoolTwin(Math.hypot(x, z), spacingM);
    }
  }
  return sum / (n * n);
}

/**
 * T15e. Knots of the cell mean for the shader. The shader cannot integrate, so it reads the cell mean from a
 * table: the numeric cell mean (urbanLampCellMeanTwin) at each knot spacing, computed once at module load, with
 * linear interpolation between knots. The knots cover every lamp spacing of the district kits (28 to 64 m). A
 * spacing outside the knots takes the value of the nearest knot.
 */
export const URBAN_LAMP_CELL_MEAN_KNOT_START_M = 24;
export const URBAN_LAMP_CELL_MEAN_KNOT_STEP_M = 4;
export const URBAN_LAMP_CELL_MEAN_KNOT_COUNT = 12;
export const URBAN_LAMP_CELL_MEAN_KNOTS: readonly number[] = Object.freeze(
  Array.from({ length: URBAN_LAMP_CELL_MEAN_KNOT_COUNT }, (_, index) =>
    urbanLampCellMeanTwin(URBAN_LAMP_CELL_MEAN_KNOT_START_M + index * URBAN_LAMP_CELL_MEAN_KNOT_STEP_M)),
);

/**
 * T15e. TypeScript twin of urbanLampCellMean in URBAN_LAMP_GLSL: the knot table with linear interpolation. It is
 * the sum form that the GLSL uses: knot 0 plus each knot difference times clamp(t - i, 0, 1).
 */
export function urbanLampCellMeanTableTwin(spacingM: number): number {
  if (!(spacingM > 0)) throw new Error(`SKYRIVER_URBAN_LAMP_CELL_SPACING:${spacingM}`);
  const t = (spacingM - URBAN_LAMP_CELL_MEAN_KNOT_START_M) / URBAN_LAMP_CELL_MEAN_KNOT_STEP_M;
  let mean = URBAN_LAMP_CELL_MEAN_KNOTS[0]!;
  for (let i = 0; i + 1 < URBAN_LAMP_CELL_MEAN_KNOT_COUNT; i += 1) {
    mean += (URBAN_LAMP_CELL_MEAN_KNOTS[i + 1]! - URBAN_LAMP_CELL_MEAN_KNOTS[i]!) * Math.min(Math.max(t - i, 0), 1);
  }
  return mean;
}

/** The GLSL body of urbanLampCellMean: one line for each knot interval, from the same knot table. */
const URBAN_LAMP_CELL_MEAN_GLSL_LINES: readonly string[] = Object.freeze(
  Array.from({ length: URBAN_LAMP_CELL_MEAN_KNOT_COUNT - 1 }, (_, i) =>
    `  mean += ${(URBAN_LAMP_CELL_MEAN_KNOTS[i + 1]! - URBAN_LAMP_CELL_MEAN_KNOTS[i]!).toFixed(9)} * clamp( t - ${i.toFixed(1)}, 0.0, 1.0 );`),
);

/**
 * T15e. Display-domain luminance correction of a lamp colour. The street is read through the sRGB encoding and the
 * Rec. 709 weights, so two colours of equal linear luminance can give different display luminance. The
 * correction is 1 / encodedLuma(rgb), with encodedLuma the Rec. 709 weights on the sRGB encoding of each channel. It
 * is 1 for a colour whose encoded luminance is 1, and the colour times the correction keeps its hue.
 */
export function urbanLampDisplayCorrectionTwin(rgb: UrbanLinearRgb): number {
  const encode = (x: number): number => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
  if (!(rgb[0] >= 0 && rgb[1] >= 0 && rgb[2] >= 0)) throw new Error('SKYRIVER_URBAN_LAMP_COLOUR_NEGATIVE');
  const encodedLuma = 0.2126 * encode(rgb[0]) + 0.7152 * encode(rgb[1]) + 0.0722 * encode(rgb[2]);
  if (!(encodedLuma > 0)) throw new Error('SKYRIVER_URBAN_LAMP_COLOUR_BLACK');
  return 1 / encodedLuma;
}

/** GLSL smoothstep of the same form. */
function smoothstepTwin(edge0: number, edge1: number, x: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/**
 * T15a. TypeScript twin of urbanFacadeWash in URBAN_LAMP_GLSL: the wash of a facade or a deck side at height h
 * above the deck, as a share of the foot level. Positive below URBAN_FACADE_WASH_HEIGHT_M, zero at and above it,
 * and it never rises with height. Uses the lamp height constant for the first fall.
 */
export function urbanFacadeWashTwin(heightM: number): number {
  if (!(heightM >= 0)) throw new Error(`SKYRIVER_URBAN_WASH_HEIGHT:${heightM}`);
  return Math.exp(-heightM / URBAN_LAMP_HEIGHT_M) * (1 - smoothstepTwin(URBAN_FACADE_WASH_FALL_START_M, URBAN_FACADE_WASH_HEIGHT_M, heightM));
}

/** A three-vector, in metres. */
export type UrbanVec3 = readonly [number, number, number];

/** The frame of one ground point for the mirror highlight. The shader holds the same four values (StreetGlint). */
export interface UrbanGlintFrame {
  /** Unit direction of the mirrored view ray: the view ray with its vertical part reversed. */
  readonly mirror: UrbanVec3;
  /** Unit horizontal direction of the view ray, or zero when the view is vertical. */
  readonly along: UrbanVec3;
  /** Cosine of the angle between the up normal and the direction to the eye. */
  readonly cosView: number;
}

/** The mirror frame of a ground point seen from an eye. The eye must not lie on the ground plane. */
export function urbanGlintFrameOf(ground: UrbanVec3, eye: UrbanVec3): UrbanGlintFrame {
  const toEye: [number, number, number] = [eye[0] - ground[0], eye[1] - ground[1], eye[2] - ground[2]];
  const len = Math.hypot(toEye[0], toEye[1], toEye[2]);
  if (!(len > 0)) throw new Error('SKYRIVER_URBAN_GLINT_EYE_ON_GROUND');
  const view = [toEye[0] / len, toEye[1] / len, toEye[2] / len] as const;
  const hLen = Math.hypot(view[0], view[2]);
  const hScale = 1 / Math.max(hLen, 1e-4);
  return Object.freeze({
    mirror: Object.freeze([-view[0], view[1], -view[2]] as const),
    along: Object.freeze([view[0] * hScale, 0, view[2] * hScale] as const),
    cosView: view[1],
  });
}

/**
 * The glossy lobe of one lamp head for one ground point, before the lamp state and the gain. `w` is the head
 * relative to the ground point. The lobe is the distance from the head to the mirrored view ray, measured
 * across the view and along the view (stretched by URBAN_GLINT_STRETCH at grazing angles). Zero when the head
 * lies behind the ground point on the mirrored ray. TypeScript twin of urbanLampGlint.
 */
export function urbanLampGlintRaw(w: UrbanVec3, frame: UrbanGlintFrame): number {
  const along = w[0] * frame.mirror[0] + w[1] * frame.mirror[1] + w[2] * frame.mirror[2];
  if (!(along > 0)) return 0;
  const e = [w[0] - frame.mirror[0] * along, w[1] - frame.mirror[1] * along, w[2] - frame.mirror[2] * along] as const;
  const ea = e[0] * frame.along[0] + e[1] * frame.along[1] + e[2] * frame.along[2];
  const eb = Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2] - ea * ea, 0);
  const graze = 1 - frame.cosView;
  const s = URBAN_GLINT_SIGMA_M;
  const sa = s * (1 + URBAN_GLINT_STRETCH * graze);
  const lobe = Math.exp(-(ea * ea) / (sa * sa) - eb / (s * s));
  return lobe * (0.3 + 0.7 * graze * graze);
}

/**
 * TypeScript twin of the mirror highlight of one lamp head on the wet deck (urbanLampGlint in the shader,
 * times the lamp state). The head stands URBAN_LAMP_HEIGHT_M above the deck. The result is 0 for an off lamp,
 * and 1 at the peak of the lobe at unit intensity, before URBAN_GLINT_GAIN.
 */
export function urbanLampGlintTwin(ground: UrbanVec3, eye: UrbanVec3, lamp: { readonly x: number; readonly z: number }, state: UrbanLampState): number {
  if (!state.on) return 0;
  const frame = urbanGlintFrameOf(ground, eye);
  const w: UrbanVec3 = [lamp.x - ground[0], URBAN_LAMP_HEIGHT_M, lamp.z - ground[2]];
  return state.intensity * urbanLampGlintRaw(w, frame);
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
const float URBAN_LAMP_POOL_MAX_M = ${glslLiteral(URBAN_LAMP_POOL_MAX_M)};
const float URBAN_LAMP_TAIL_RADIUS_M = ${glslLiteral(URBAN_LAMP_TAIL_RADIUS_M)};
const float URBAN_LAMP_REF_SPACING_M = ${glslLiteral(URBAN_LAMP_REF_SPACING_M)};
const float URBAN_GLINT_SIGMA_M = ${glslLiteral(URBAN_GLINT_SIGMA_M)};
const float URBAN_GLINT_STRETCH = ${glslLiteral(URBAN_GLINT_STRETCH)};
const float URBAN_GLINT_GAIN = ${glslLiteral(URBAN_GLINT_GAIN)};
const float URBAN_GLINT_SKY_GAIN = ${glslLiteral(URBAN_GLINT_SKY_GAIN)};
const float URBAN_LAMP_POOL_PEAK = ${glslLiteral(URBAN_LAMP_POOL_PEAK)};
const float URBAN_LAMP_HOT_CENTRE_SHARE = ${glslLiteral(URBAN_LAMP_HOT_CENTRE_SHARE)};
const float URBAN_FACADE_WASH_HEIGHT_M = ${glslLiteral(URBAN_FACADE_WASH_HEIGHT_M)};
const float URBAN_FACADE_WASH_FALL_START_M = ${glslLiteral(URBAN_FACADE_WASH_FALL_START_M)};
const float URBAN_SIDE_TOP_LINE_SHARE = ${glslLiteral(URBAN_SIDE_TOP_LINE_SHARE)};
const float URBAN_FACADE_WASH_SHARE = ${glslLiteral(URBAN_FACADE_WASH_SHARE)};
const float URBAN_FACADE_PROBE_M = ${glslLiteral(URBAN_FACADE_PROBE_M)};
// T15e. The mean lamp level of one lamp cell: the knot table of the TypeScript module (the numeric cell mean at
// each knot spacing) with linear interpolation. TypeScript twin: urbanLampCellMeanTableTwin.
float urbanLampCellMean( float spacing ) {
  float t = ( spacing - ${URBAN_LAMP_CELL_MEAN_KNOT_START_M.toFixed(1)} ) / ${URBAN_LAMP_CELL_MEAN_KNOT_STEP_M.toFixed(1)};
  float mean = ${URBAN_LAMP_CELL_MEAN_KNOTS[0]!.toFixed(9)};
${URBAN_LAMP_CELL_MEAN_GLSL_LINES.join('\n')}
  return mean;
}
const float URBAN_NEAR_LIT_SHARE_HOT = ${glslLiteral(URBAN_NEAR_LIT_SHARE_HOT)};
const float URBAN_NEAR_LIT_SHARE_OTHER = ${glslLiteral(URBAN_NEAR_LIT_SHARE_OTHER)};
const float URBAN_NEAR_LIT_BAND_M = ${glslLiteral(URBAN_NEAR_LIT_BAND_M)};
const float URBAN_WALL_PANEL_M = ${glslLiteral(URBAN_WALL_PANEL_M)};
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
// The roll-off of a lamp pool beyond its core: exp(-(d / R)^2). TypeScript twin: urbanLampTailTwin.
float urbanLampTail( float d ) {
  float q = d * d / ( URBAN_LAMP_TAIL_RADIUS_M * URBAN_LAMP_TAIL_RADIUS_M );
  return exp( -q );
}
// The wash of a facade or a deck side at height h above the deck. Zero at and above URBAN_FACADE_WASH_HEIGHT_M,
// and it never rises with height. TypeScript twin: urbanFacadeWashTwin.
float urbanFacadeWash( float h ) {
  float t = clamp( ( h - URBAN_FACADE_WASH_FALL_START_M ) / ( URBAN_FACADE_WASH_HEIGHT_M - URBAN_FACADE_WASH_FALL_START_M ), 0.0, 1.0 );
  return exp( -h / URBAN_LAMP_HEIGHT_M ) * ( 1.0 - t * t * ( 3.0 - 2.0 * t ) );
}
// The mirror frame of one ground point. mirror is the unit mirrored view ray (up), along the unit horizontal
// view direction (zero when vertical), cosView the cosine between up and the eye, and gate the puddle mask
// (zero on a facade, so only the deck top shows the highlight). TypeScript twin: UrbanGlintFrame.
struct StreetGlint {
  vec3 mirror;
  vec3 along;
  float cosView;
  float gate;
};
// The glossy lobe of one lamp head. w is the head relative to the ground point, in metres. The lobe is the
// distance from the head to the mirrored view ray, stretched along the view at grazing angles, and zero when
// the head lies behind the ground point on that ray. TypeScript twin: urbanLampGlintRaw.
float urbanLampGlint( vec3 w, StreetGlint G ) {
  float a = dot( w, G.mirror );
  float front = step( 0.0, a );
  vec3 e = w - G.mirror * a;
  float ea = dot( e, G.along );
  float eb = max( dot( e, e ) - ea * ea, 0.0 );
  float graze = 1.0 - G.cosView;
  float s = URBAN_GLINT_SIGMA_M;
  float sa = s * ( 1.0 + URBAN_GLINT_STRETCH * graze );
  float lobe = exp( -( ea * ea ) / ( sa * sa ) - eb / ( s * s ) );
  return front * lobe * ( 0.3 + 0.7 * graze * graze );
}
`;

/**
 * T12g. The share of the kit deck tint in the street base colour. The rest is neutral dark asphalt, the
 * same for every district. The planner limit is 0.15. At 0.15 the saturation spread between two districts
 * is 0.069 (limit 0.06, test SL-l). At 0.12 it is 0.056, so the share is 0.12.
 */
export const URBAN_ASPHALT_TINT_SHARE = 0.12;
/** Linear luminance of the neutral asphalt on the street. The lots are 10 % brighter. */
export const URBAN_ASPHALT_STREET_LUMA = 0.003;
export const URBAN_ASPHALT_LOT_LUMA = 0.0033;
/** Linear luminance of the dashed centre line. */
export const URBAN_ASPHALT_DASH_LUMA = 0.001;
/** Linear luminance of the dark concrete on a deck side face. No district tint. */
export const URBAN_DECK_SIDE_LUMA = 0.01;

/** Linear RGB, three channels. */
export type UrbanLinearRgb = readonly [number, number, number];

/**
 * The street base colour of one deck: neutral asphalt at `luma`, with the kit tint at its share. The tint is
 * scaled to `luma` first, so the tint moves the chroma only and the luminance stays `luma`. TypeScript twin of
 * `urbanAsphalt` in the city shader. Throws on a tint channel that is not positive.
 */
export function urbanAsphaltTwin(tint: UrbanLinearRgb, luma: number): UrbanLinearRgb {
  const [r, g, b] = tint;
  if (!(r > 0 && g > 0 && b > 0)) throw new Error('URBAN_ASPHALT_TINT_NOT_POSITIVE');
  if (!(luma > 0)) throw new Error('URBAN_ASPHALT_LUMA_NOT_POSITIVE');
  const tintLuma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const k = luma / tintLuma;
  const share = URBAN_ASPHALT_TINT_SHARE;
  return [
    luma + (r * k - luma) * share,
    luma + (g * k - luma) * share,
    luma + (b * k - luma) * share,
  ];
}

/** GLSL of the same function. The constants come from this module, so the shader and the twin share them. */
export const URBAN_ASPHALT_GLSL = /* glsl */ `
vec3 urbanAsphalt( vec3 tint, float luma ) {
  float tintLuma = dot( tint, vec3( 0.2126, 0.7152, 0.0722 ) );
  vec3 unit = tint * ( luma / max( tintLuma, 1e-6 ) );
  return mix( vec3( luma ), unit, ${URBAN_ASPHALT_TINT_SHARE.toFixed(2)} );
}
`;
