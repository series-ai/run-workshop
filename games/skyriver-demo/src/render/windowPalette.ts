/** Stable building window palettes. All colours are linear and have unit luminance. */
import {
  SKYRIVER_DISTRICT_COUNT, SKYRIVER_RENDER_DISTRICTS, SKYRIVER_URBAN_DISTRICT_ID_BASE, type SkyriverRenderDistrict,
} from './districts';
import type { SkyriverDistrictHue } from './districts';
import type { SkyriverWindowShade } from '../world/windowShade';
import { SKYRIVER_DISTRICT_ARCHETYPES } from '../world/districtField';
import { quantize, linearLuminance } from './structureMaterial';

type Rgb = readonly [number, number, number];
interface PaletteSource {
  /** The shade name a district plan entry asks for. Also this row's identity in the evidence. */
  readonly shade: SkyriverWindowShade;
  /** The approved hue family this shade belongs to. A district's own three shades share its family. */
  readonly family: SkyriverDistrictHue;
  readonly primary: Rgb;
  readonly accents: readonly [Rgb, Rgb];
}

const CYAN: Rgb = [0.22, 0.95, 1];
const ICE: Rgb = [0.5, 0.68, 1];
const TEAL: Rgb = [0.28, 1, 0.76];
const MAGENTA: Rgb = [1, 0.24, 0.72];
const VIOLET: Rgb = [0.65, 0.34, 1];
const AMBER: Rgb = [1, 0.6, 0.24];

/**
 * The twelve window shades, one per packed variant row. The row index IS the variant, so this order
 * is the encoding: never reorder a row without re-recording every palette baseline.
 *
 * Six rows carry the cyan family because three districts share it and each one needs its own
 * dominant tone; magenta and amber take three rows each. A district reads four of these rows (see
 * SKYRIVER_DISTRICT_PLAN.windowShades), so the twelve rows serve five district identities without
 * widening the packed code.
 */
const PALETTE_SOURCES: readonly PaletteSource[] = [
  { shade: 'ice-pale', family: 'cyan', primary: [0.84, 0.92, 1], accents: [AMBER, CYAN] },
  { shade: 'ice-steel', family: 'cyan', primary: [0.66, 0.8, 1], accents: [CYAN, MAGENTA] },
  { shade: 'azure', family: 'cyan', primary: [0.34, 0.58, 1], accents: [CYAN, AMBER] },
  { shade: 'cyan', family: 'cyan', primary: [0.22, 0.86, 1], accents: [AMBER, VIOLET] },
  { shade: 'aqua', family: 'cyan', primary: [0.2, 0.98, 0.84], accents: [ICE, MAGENTA] },
  { shade: 'teal', family: 'cyan', primary: [0.18, 1, 0.56], accents: [ICE, AMBER] },
  { shade: 'magenta', family: 'magenta', primary: MAGENTA, accents: [ICE, AMBER] },
  { shade: 'violet', family: 'magenta', primary: VIOLET, accents: [MAGENTA, TEAL] },
  { shade: 'rose', family: 'magenta', primary: [1, 0.45, 0.55], accents: [ICE, CYAN] },
  { shade: 'amber', family: 'amber', primary: AMBER, accents: [TEAL, MAGENTA] },
  { shade: 'sodium', family: 'amber', primary: [1, 0.42, 0.1], accents: [ICE, TEAL] },
  { shade: 'sand-pale', family: 'amber', primary: [1, 0.78, 0.54], accents: [AMBER, CYAN] },
];
const frozenRgb = (rgb: Rgb): Rgb => Object.freeze([rgb[0], rgb[1], rgb[2]] as const);
export const WINDOW_PALETTE_SOURCES: readonly PaletteSource[] = Object.freeze(PALETTE_SOURCES.map((source) =>
  Object.freeze({ shade: source.shade, family: source.family, primary: frozenRgb(source.primary),
    accents: Object.freeze([frozenRgb(source.accents[0]), frozenRgb(source.accents[1])] as const) })));

export const WINDOW_PALETTE_VARIANT_SHARES = Object.freeze([0.5, 0.2, 0.2, 0.1] as const);
export const WINDOW_PALETTE_ONE_ACCENT_WEIGHTS = Object.freeze([0.86, 0.14, 0] as const);
export const WINDOW_PALETTE_TWO_ACCENT_WEIGHTS = Object.freeze([0.82, 0.12, 0.06] as const);
export const WINDOW_PALETTE_SATURATION = Object.freeze({ primary: 0.45, primaryStep: 0.02, primaryVariants: 7, accent: 0.62 });
const PICK_ENDS = WINDOW_PALETTE_VARIANT_SHARES.map((_, i) =>
  Math.round(WINDOW_PALETTE_VARIANT_SHARES.slice(0, i + 1).reduce((sum, share) => sum + share, 0) * 100));

const SHADE_ROW = new Map<SkyriverWindowShade, number>(PALETTE_SOURCES.map((source, row) => [source.shade, row]));
if (SHADE_ROW.size !== PALETTE_SOURCES.length) throw new Error('SKYRIVER_WINDOW_PALETTE_SHADE_DUPLICATE');

/** The four variant rows of one colour district, in variant-share order. */
type DistrictShadeRows = readonly [number, number, number, number];

/**
 * The four variant rows each colour district draws, for all eleven ids: the five loop districts
 * first (ids 0 .. 4), then the six urban archetypes (ids 5 .. 10). Each district reads its own row
 * quartet, so three cyan districts can share a family and still differ.
 *
 * The table is checked here, once, at module load: every shade name resolves, the rows a district
 * reads are distinct, and the dominant shades are unique inside each group. The loop group also
 * keeps its family rule: its first three rows carry its own family, and its fourth does not. A
 * district that lost its colour identity therefore fails to start instead of drawing the wrong city.
 * The two groups are checked apart, so a loop dominant and an urban dominant may match.
 */
function shadeRowsOf(district: SkyriverRenderDistrict): DistrictShadeRows {
  const rows = district.windowShades.map((shade) => {
    const row = SHADE_ROW.get(shade);
    if (row === undefined) throw new Error('SKYRIVER_WINDOW_PALETTE_SHADE_UNKNOWN');
    return row;
  });
  if (new Set(rows).size !== rows.length) throw new Error('SKYRIVER_WINDOW_PALETTE_SHADE_REPEATED');
  return Object.freeze([rows[0]!, rows[1]!, rows[2]!, rows[3]!] as const);
}

const LOOP_SHADE_ROWS: readonly DistrictShadeRows[] = Object.freeze(
  SKYRIVER_RENDER_DISTRICTS.slice(0, SKYRIVER_DISTRICT_COUNT).map((district) => {
    const rows = shadeRowsOf(district);
    for (const row of rows.slice(0, 3)) {
      if (PALETTE_SOURCES[row]!.family !== district.hue) throw new Error('SKYRIVER_WINDOW_PALETTE_SHADE_OFF_FAMILY');
    }
    if (PALETTE_SOURCES[rows[3]!]!.family === district.hue) throw new Error('SKYRIVER_WINDOW_PALETTE_CONTRAST_IN_FAMILY');
    return rows;
  }),
);
const URBAN_SHADE_ROWS: readonly DistrictShadeRows[] = Object.freeze(
  SKYRIVER_RENDER_DISTRICTS.slice(SKYRIVER_DISTRICT_COUNT).map(shadeRowsOf),
);
if (new Set(LOOP_SHADE_ROWS.map((rows) => rows[0])).size !== LOOP_SHADE_ROWS.length) {
  throw new Error('SKYRIVER_WINDOW_PALETTE_DOMINANT_SHARED');
}
if (new Set(URBAN_SHADE_ROWS.map((rows) => rows[0])).size !== URBAN_SHADE_ROWS.length) {
  throw new Error('SKYRIVER_WINDOW_PALETTE_URBAN_DOMINANT_SHARED');
}
/** The four rows of each colour district, by id. The packed code and the shader use this table. */
export const DISTRICT_SHADE_ROWS: readonly DistrictShadeRows[] = Object.freeze([...LOOP_SHADE_ROWS, ...URBAN_SHADE_ROWS]);

export interface WindowPaletteIdentity {
  readonly ownerQ: number;
  readonly variant: number;
  readonly accentCount: 1 | 2;
}

/** Arithmetic stays below 2^24, including intermediate products. */
export function windowPaletteCodeFromQ(ownerQ: number, districtId: number): number {
  if (!Number.isInteger(ownerQ) || ownerQ < 0 || ownerQ > 65535
    || !Number.isInteger(districtId) || districtId < 0 || districtId >= DISTRICT_SHADE_ROWS.length) {
    throw new Error('SKYRIVER_WINDOW_PALETTE_IDENTITY_INVALID');
  }
  const pick = ((ownerQ * 73 + districtId * 139 + 19) % 65521) % 100;
  const choice = PICK_ENDS.findIndex((end) => pick < end);
  const second = ((ownerQ * 151 + districtId * 197 + 73) % 65521) % 2;
  return ownerQ * 32 + DISTRICT_SHADE_ROWS[districtId]![choice]! + second * 12;
}

export function windowPaletteCode(ownerSeed32: number, districtId: number): number {
  if (!Number.isFinite(ownerSeed32)) throw new Error('SKYRIVER_WINDOW_PALETTE_SEED_INVALID');
  return windowPaletteCodeFromQ(quantize(ownerSeed32), districtId);
}

/** A packed Float32 stores the owner and complete palette choice exactly. */
export function decodeWindowPalette(code: number): WindowPaletteIdentity {
  const packed = Math.fround(code);
  const ownerQ = Math.floor(packed / 32), style = packed % 32;
  if (packed !== code || !Number.isInteger(packed) || ownerQ < 0 || ownerQ > 65535 || style < 0 || style > 23) {
    throw new Error('SKYRIVER_WINDOW_PALETTE_CODE_INVALID');
  }
  return { ownerQ, variant: style % 12, accentCount: style >= 12 ? 2 : 1 };
}

/** The hash includes the canonical owner, not only the selected colour family. */
export function windowPaletteHash(code: number): number {
  decodeWindowPalette(code);
  return code;
}

function unit(rgb: Rgb, saturation: number): Rgb {
  const y = linearLuminance(rgb);
  return [1 + (rgb[0] / y - 1) * saturation, 1 + (rgb[1] / y - 1) * saturation,
    1 + (rgb[2] / y - 1) * saturation];
}

function units(identity: WindowPaletteIdentity): readonly [Rgb, Rgb, Rgb] {
  const source = WINDOW_PALETTE_SOURCES[identity.variant]!;
  return [unit(source.primary, WINDOW_PALETTE_SATURATION.primary
    + WINDOW_PALETTE_SATURATION.primaryStep * (identity.ownerQ % WINDOW_PALETTE_SATURATION.primaryVariants)),
    unit(source.accents[0], WINDOW_PALETTE_SATURATION.accent), unit(source.accents[1], WINDOW_PALETTE_SATURATION.accent)];
}

/** One room key chooses a source inside its fixed building palette. */
export function windowPaletteUnit(code: number, cellHash: number): Rgb {
  const identity = decodeWindowPalette(code);
  if (!Number.isFinite(cellHash)) throw new Error('SKYRIVER_WINDOW_PALETTE_CELL_INVALID');
  const weights = identity.accentCount === 2 ? WINDOW_PALETTE_TWO_ACCENT_WEIGHTS : WINDOW_PALETTE_ONE_ACCENT_WEIGHTS;
  const key = cellHash - Math.floor(cellHash);
  return units(identity)[key < weights[0] ? 0 : key < weights[0] + weights[1] ? 1 : 2];
}

/** The far mean uses the same identity and the actual source selection weights. */
export function windowPaletteMean(code: number): Rgb {
  const identity = decodeWindowPalette(code), rgb = units(identity);
  const weights = identity.accentCount === 2 ? WINDOW_PALETTE_TWO_ACCENT_WEIGHTS : WINDOW_PALETTE_ONE_ACCENT_WEIGHTS;
  const channel = (i: number): number => rgb[0][i]! * weights[0] + rgb[1][i]! * weights[1] + rgb[2][i]! * weights[2];
  return [channel(0), channel(1), channel(2)];
}

/** Recolour one complete emission. Occupancy and source luminance stay unchanged. */
export function recolourWindow(rgb: Rgb, unitHue: Rgb, enabled = 1): Rgb {
  const y = linearLuminance(rgb), k = Math.min(1, Math.max(0, enabled));
  return [rgb[0] + (y * unitHue[0] - rgb[0]) * k,
    rgb[1] + (y * unitHue[1] - rgb[1]) * k, rgb[2] + (y * unitHue[2] - rgb[2]) * k];
}

/** A primary is pale when its linear HSV saturation, (max - min) / max, is below this value. */
const PALE_PRIMARY_SATURATION = 0.5;
/** Chroma scale of a pale lamp: near-white light with a small tint. */
const LAMP_CHROMA_PALE = 0.5;
/** Chroma scale of a deep lamp: saturated light. Used only up to LAMP_CHANNEL_FLOOR (below). */
const LAMP_CHROMA_DEEP = 1.5;
/** No lamp channel falls below this value at unit luminance. The scale is capped to keep it so. */
const LAMP_CHANNEL_FLOOR = 0.05;

function primarySaturation(rgb: Rgb): number {
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  return max > 0 ? (max - min) / max : 0;
}

/**
 * The lamp colour of one palette primary: linear RGB at unit luminance, with the primary's hue.
 * Each channel becomes 1 + (u - 1) * s, where u is the unit channel and s the chroma scale. Scaling about
 * unit luminance keeps every ratio of channel differences, so the hue stays exactly the primary's hue.
 * The scale is LAMP_CHROMA_PALE for a pale primary and LAMP_CHROMA_DEEP for a deep one. The deep scale
 * is capped so that no channel falls below LAMP_CHANNEL_FLOOR. Nothing is clamped to zero.
 */
function lampColourOf(primary: Rgb): Rgb {
  const y = linearLuminance(primary);
  if (!(y > 0)) throw new Error('SKYRIVER_STREET_LAMP_LUMINANCE_ZERO');
  const unit = [primary[0] / y, primary[1] / y, primary[2] / y] as const;
  let scale = primarySaturation(primary) < PALE_PRIMARY_SATURATION ? LAMP_CHROMA_PALE : LAMP_CHROMA_DEEP;
  for (const u of unit) if (u < 1) scale = Math.min(scale, (1 - LAMP_CHANNEL_FLOOR) / (1 - u));
  const lamp = unit.map((u) => 1 + (u - 1) * scale) as [number, number, number];
  if (Math.abs(linearLuminance(lamp) - 1) > 1e-9) throw new Error('SKYRIVER_STREET_LAMP_LUMINANCE_DRIFT');
  return Object.freeze([lamp[0], lamp[1], lamp[2]] as const);
}

function rowOfShade(shade: SkyriverWindowShade): PaletteSource {
  const row = SHADE_ROW.get(shade);
  if (row === undefined) throw new Error('SKYRIVER_STREET_LAMP_SHADE_UNKNOWN');
  return PALETTE_SOURCES[row]!;
}

/**
 * The lamp colour of each renderer district, by id: linear RGB at unit luminance. The avenue
 * districts (ids 0 .. 4) hold zero, because they draw no street lamps. Each urban district takes the
 * lamp colour of its kit's lamp shade (lampColourOf). The tower and card shaders add no chroma to it.
 */
export const SKYRIVER_RENDER_DISTRICT_STREET_LAMP_RGB: readonly Rgb[] = Object.freeze(
  SKYRIVER_RENDER_DISTRICTS.map((district): Rgb => {
    if (district.id < SKYRIVER_URBAN_DISTRICT_ID_BASE) return Object.freeze([0, 0, 0] as const);
    const archetype = SKYRIVER_DISTRICT_ARCHETYPES[district.id - SKYRIVER_URBAN_DISTRICT_ID_BASE];
    if (archetype === undefined) throw new Error('SKYRIVER_STREET_LAMP_DISTRICT_UNKNOWN');
    return lampColourOf(rowOfShade(archetype.kit.ground.lampShade).primary);
  }),
);

/**
 * The accent lamp colour of each renderer district, by id, in the same form. An accent lamp takes the
 * kit's second sign shade. Civic-arcology has one sign shade, so its accent is the first accent of its
 * own lamp row (amber for sand-pale). Avenue ids hold zero.
 */
export const SKYRIVER_RENDER_DISTRICT_STREET_ACCENT_RGB: readonly Rgb[] = Object.freeze(
  SKYRIVER_RENDER_DISTRICTS.map((district): Rgb => {
    if (district.id < SKYRIVER_URBAN_DISTRICT_ID_BASE) return Object.freeze([0, 0, 0] as const);
    const archetype = SKYRIVER_DISTRICT_ARCHETYPES[district.id - SKYRIVER_URBAN_DISTRICT_ID_BASE];
    if (archetype === undefined) throw new Error('SKYRIVER_STREET_LAMP_DISTRICT_UNKNOWN');
    const signSecond = archetype.kit.street.signShades[1];
    if (signSecond !== undefined) return lampColourOf(rowOfShade(signSecond).primary);
    return lampColourOf(rowOfShade(archetype.kit.ground.lampShade).accents[0]);
  }),
);

const literal = (value: number): string => Number.isInteger(value) ? value + '.0' : String(value);
const vec3 = (rgb: Rgb): string => `vec3(${rgb.map(literal).join(', ')})`;

/** Generated from the same palette rows and district plan as the CPU functions. */
export const WINDOW_PALETTE_GLSL = /* glsl */ `
float windowPaletteCodeFromQ(float q, float district) {
  float pick = mod(mod(q * 73.0 + district * 139.0 + 19.0, 65521.0), 100.0);
  float choice = 3.0;
${PICK_ENDS.slice(0, -1).map((end, i) => `  ${i === 0 ? 'if' : 'else if'} (pick < ${literal(end)}) choice = ${literal(i)};`).join('\n')}
  float variant = 0.0;
${DISTRICT_SHADE_ROWS.map((rows, i) => `  if (district > ${literal(i - 0.5)} && district < ${literal(i + 0.5)}) variant = `
  + `choice < 0.5 ? ${literal(rows[0])} : choice < 1.5 ? ${literal(rows[1])}`
  + ` : choice < 2.5 ? ${literal(rows[2])} : ${literal(rows[3])};`).join('\n')}
  float second = mod(mod(q * 151.0 + district * 197.0 + 73.0, 65521.0), 2.0);
  return q * 32.0 + variant + second * 12.0;
}
vec3 windowPaletteSource(float variant, float slot) {
${WINDOW_PALETTE_SOURCES.map((source, i) => `  if (variant < ${literal(i + 0.5)}) {
    if (slot < 0.5) return ${vec3(source.primary)};
    if (slot < 1.5) return ${vec3(source.accents[0])};
    return ${vec3(source.accents[1])};
  }`).join('\n')}
  return vec3(1.0);
}
vec3 windowPaletteSlot(float code, float slot) {
  float style = mod(code, 32.0);
  vec3 source = windowPaletteSource(mod(style, 12.0), slot);
  float saturation = slot < 0.5 ? ${literal(WINDOW_PALETTE_SATURATION.primary)}
    + ${literal(WINDOW_PALETTE_SATURATION.primaryStep)} * mod(floor(code / 32.0), ${literal(WINDOW_PALETTE_SATURATION.primaryVariants)})
    : ${literal(WINDOW_PALETTE_SATURATION.accent)};
  return mix(vec3(1.0), source / dot(source, vec3(0.2126, 0.7152, 0.0722)), saturation);
}
vec3 windowPaletteWeights(float code) {
  return mod(code, 32.0) < 12.0 ? ${vec3(WINDOW_PALETTE_ONE_ACCENT_WEIGHTS)} : ${vec3(WINDOW_PALETTE_TWO_ACCENT_WEIGHTS)};
}
vec3 windowPaletteUnit(float code, float cellHash) {
  vec3 weights = windowPaletteWeights(code);
  float key = fract(cellHash);
  float slot = key < weights.x ? 0.0 : (key < weights.x + weights.y ? 1.0 : 2.0);
  return windowPaletteSlot(code, slot);
}
vec3 windowPaletteMean(float code) {
  vec3 weights = windowPaletteWeights(code);
  return windowPaletteSlot(code, 0.0) * weights.x
    + windowPaletteSlot(code, 1.0) * weights.y + windowPaletteSlot(code, 2.0) * weights.z;
}
vec3 recolourWindow(vec3 source, vec3 unitHue, float enabled) {
  if (enabled <= 0.0) return source;
  float retainedY = dot(source, vec3(0.2126, 0.7152, 0.0722));
  vec3 colour = mix(source, retainedY * unitHue, enabled);
  // Use the exact Rec.709 coefficient ratio for the chroma change.
  colour.g = source.g - ((colour.r - source.r) * 1063.0 + (colour.b - source.b) * 361.0) / 3576.0;
  uint beforeWord = floatBitsToUint(retainedY);
  uint afterWord = floatBitsToUint(dot(colour, vec3(0.2126, 0.7152, 0.0722)));
  // Correct one green step if the GPU sum exceeds the one-step limit.
  if (max(beforeWord, afterWord) - min(beforeWord, afterWord) > 1u) {
    colour.g = uintBitsToFloat(floatBitsToUint(colour.g) + (beforeWord > afterWord ? 1u : 0xffffffffu));
  }
  return colour;
}
`;
