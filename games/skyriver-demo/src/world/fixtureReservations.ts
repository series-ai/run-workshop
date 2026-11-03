import type { AttachmentBox } from './cityAttachments';
import type { SkyriverSolidComponent } from './solidQuery';

/** Shared fixture eligibility and the bounds of its placement probes. */
export const FIXTURE_SUPPORT_RULES = Object.freeze({
  minY: 450, maxY: 1700, minSideM: 4.25,
  wallMinTopY: 1500, wallMaxTopY: 2100, wallMinHeightM: 120, wallMinSideM: 24,
  floorMaxHeightM: 20, mastMaxTopY: 1650,
  footOffsetM: 1.001, footProbeM: 3.01, stemOffsetM: 2, stemProbeM: 1.5,
  neighbourProbeM: 2.13, lensGapM: 20,
  wallReachM: 32, wallStemBackM: 8, wallStemRiseM: 7,
  mastRiseM: 42, mastRisePerSlotM: 2, gantryDropM: 34,
  armReachM: 24, armReachPerSlotM: 2, armEndRiseM: 7,
  reserveM: 100, entrySightPadM: 33, entrySightRadiusM: 0.5, packingMarginM: 1,
  entryEye: Object.freeze([80, 1360, 0] as const),
});

export interface FixtureReservationSource {
  readonly role: 'floor' | 'wall';
  readonly solid: SkyriverSolidComponent;
}
export interface FixtureReservation {
  readonly role: 'floor-hardware' | 'wall-hardware' | 'entry-visibility';
  readonly supportId: number | null;
  readonly box: AttachmentBox;
}

function box(minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number): AttachmentBox {
  return Object.freeze({ x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5, z: (minZ + maxZ) * 0.5,
    sx: maxX - minX, sy: maxY - minY, sz: maxZ - minZ, headingRad: 0 });
}

/** Reserve a conservative superset of all original fixture supports. No new part is a support. */
export function deriveFixtureReservations(sources: readonly FixtureReservationSource[]): readonly FixtureReservation[] {
  const rules = FIXTURE_SUPPORT_RULES, reservations: FixtureReservation[] = [];
  const sightRadius = rules.entrySightRadiusM + rules.packingMarginM;
  let sightMinX = Infinity, sightMaxX = -Infinity, sightMinY = Infinity, sightMaxY = -Infinity;
  let sightMinZ = Infinity, sightMaxZ = -Infinity;
  for (const { role, solid } of sources) {
    if (solid.maxY < rules.minY || solid.minY > rules.maxY) continue;
    const m = solid.matrix;
    const sx = Math.sqrt(m[0]! ** 2 + m[1]! ** 2 + m[2]! ** 2);
    const sy = Math.sqrt(m[4]! ** 2 + m[5]! ** 2 + m[6]! ** 2);
    const sz = Math.sqrt(m[8]! ** 2 + m[9]! ** 2 + m[10]! ** 2);
    if (sx < rules.minSideM || sz < rules.minSideM) continue;
    if (role === 'wall') {
      if (solid.maxY < rules.wallMinTopY || solid.maxY > rules.wallMaxTopY
        || sy <= rules.wallMinHeightM || Math.min(sx, sz) <= rules.wallMinSideM) continue;
      reservations.push(Object.freeze({ role: 'wall-hardware', supportId: solid.id,
        box: box(solid.minX - rules.reserveM, solid.maxX + rules.reserveM,
          solid.maxY - rules.reserveM, solid.maxY + rules.reserveM,
          solid.minZ - rules.reserveM, solid.maxZ + rules.reserveM) }));
      sightMinX = Math.min(sightMinX, rules.entryEye[0] - sightRadius, solid.minX - rules.entrySightPadM);
      sightMaxX = Math.max(sightMaxX, rules.entryEye[0] + sightRadius, solid.maxX + rules.entrySightPadM);
      sightMinY = Math.min(sightMinY, rules.entryEye[1] - sightRadius, solid.maxY - sightRadius);
      sightMaxY = Math.max(sightMaxY, rules.entryEye[1] + sightRadius, solid.maxY + sightRadius);
      sightMinZ = Math.min(sightMinZ, rules.entryEye[2] - sightRadius, solid.minZ - rules.entrySightPadM);
      sightMaxZ = Math.max(sightMaxZ, rules.entryEye[2] + sightRadius, solid.maxZ + rules.entrySightPadM);
    } else {
      if (sy > rules.floorMaxHeightM) continue;
      reservations.push(Object.freeze({ role: 'floor-hardware', supportId: solid.id,
        box: box(solid.minX - rules.reserveM, solid.maxX + rules.reserveM,
          solid.minY - rules.reserveM, solid.maxY + rules.reserveM,
          solid.minZ - rules.reserveM, solid.maxZ + rules.reserveM) }));
    }
  }
  if (Number.isFinite(sightMinX)) reservations.push(Object.freeze({ role: 'entry-visibility', supportId: null,
    box: box(sightMinX, sightMaxX, sightMinY, sightMaxY, sightMinZ, sightMaxZ) }));
  return Object.freeze(reservations);
}
