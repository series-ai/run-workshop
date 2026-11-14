/**
 * @file urbanStreetLight.ts — the street numbers of one urban ground deck, and the lot grid they define.
 *
 * Pure: no GL object and no random draw.
 *
 * The grid (urbanGrid.ts) stores four numbers on every deck: the lots per side and the alley, street
 * and lamp spacings the grid used for that tile. The renderer writes them to one per-instance vec4.
 * The tower shader repeats the same lot formula in GLSL, so it can draw the street surface and the
 * lamp pools in deck-local metres. This module holds the TypeScript form of that formula. The grid,
 * the attribute writer and the street-light tests all call it, so the rule is written once.
 */

/** A deck spans its macro cell minus this inset, metres. The deck span is cell size minus inset. */
export const URBAN_DECK_INSET_M = 2;
/** The buildable span never shrinks below this, metres. */
export const URBAN_BUILDABLE_MIN_M = 80;
/** A lamp pool reaches this share of the lamp spacing, clamped to the metre bounds below. */
export const URBAN_LAMP_POOL_RADIUS_SHARE = 0.6;
export const URBAN_LAMP_POOL_RADIUS_MIN_M = 8;
export const URBAN_LAMP_POOL_RADIUS_MAX_M = 30;

/** The four street numbers of one deck. `lotsPerSide` is 1 to 4. */
export interface UrbanStreetNumbers {
  readonly lotsPerSide: number;
  readonly alleyWidthM: number;
  readonly streetWidthM: number;
  readonly lampSpacingM: number;
}

/** One lot, centred on the deck centre. `halfM` is half its side. Lots are square. */
export interface UrbanLotRect {
  readonly cx: number;
  readonly cz: number;
  readonly halfM: number;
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

/** The lamp pool radius for one lamp spacing, metres. */
export function urbanLampPoolRadiusM(lampSpacingM: number): number {
  const radius = URBAN_LAMP_POOL_RADIUS_SHARE * lampSpacingM;
  return Math.min(URBAN_LAMP_POOL_RADIUS_MAX_M, Math.max(URBAN_LAMP_POOL_RADIUS_MIN_M, radius));
}

/** The vec4 the tower attribute carries for one deck: n, alley, street, lamp spacing. */
export function urbanStreetAttribute(numbers: UrbanStreetNumbers): readonly [number, number, number, number] {
  return [numbers.lotsPerSide, numbers.alleyWidthM, numbers.streetWidthM, numbers.lampSpacingM];
}
