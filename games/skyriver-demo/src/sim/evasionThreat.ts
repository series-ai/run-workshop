import { skyMath as Math } from '../world/pinnedMath';
import { relativeChordDistanceSquared, type NeighborhoodView, type NeighborhoodCounts } from '../world/trafficNeighborhood';
interface GuardBaseline {
  readonly player: Float64Array;
  readonly accepted: Float64Array;
}
function pairDistanceSquared(player: Float64Array, accepted: Float64Array, a: number, b: number): number {
  const ai = a * 6, bi = b * 6;
  return relativeChordDistanceSquared((a < 0 ? player[0]! : accepted[ai]!) - accepted[bi]!, (a < 0 ? player[1]! : accepted[ai + 1]!) - accepted[bi + 1]!, (a < 0 ? player[2]! : accepted[ai + 2]!) - accepted[bi + 2]!, (a < 0 ? player[3]! : accepted[ai + 3]!) - accepted[bi + 3]!, (a < 0 ? player[4]! : accepted[ai + 4]!) - accepted[bi + 4]!, (a < 0 ? player[5]! : accepted[ai + 5]!) - accepted[bi + 5]!);
}
/** Test only the current accepted segment. The caller supplies a fresh two-point neighborhood. */
export function currentEvasionThreats(view: NeighborhoodView, player: Float64Array, controlled: ReadonlySet<number>, playerRadiusM: number, counts: NeighborhoodCounts, baseline?: GuardBaseline): {
  conflicts: number;
  newOrWorsenedConflicts: number;
  minimumGapM: number | null;
} {
  let conflicts = 0, newOrWorsenedConflicts = 0, minimum = Infinity;
  for (let a = -1; a < view.count; a++) {
    for (let b = Math.max(a + 1, 0); b < view.count; b++) {
      if (a >= 0 && !controlled.has(view.ids[a]!) && !controlled.has(view.ids[b]!))
        continue;
      counts.edgesTested++;
      counts.safetySegmentChecks++;
      const distanceSquared = pairDistanceSquared(player, view.accepted, a, b);
      const distance = Math.sqrt(distanceSquared);
      const reach = (a < 0 ? playerRadiusM : view.radiusM[a]! + view.errorM[a]! + view.segmentErrorM[a]!)
        + view.radiusM[b]! + view.errorM[b]! + view.segmentErrorM[b]! + 2.06;
      minimum = Math.min(minimum, distance - reach);
      if (distance < reach) {
        conflicts++;
        const before = baseline ? pairDistanceSquared(baseline.player, baseline.accepted, a, b) : Infinity;
        if (before >= reach * reach || distanceSquared + 1e-8 < before)
          newOrWorsenedConflicts++;
      }
    }
  }
  return { conflicts, newOrWorsenedConflicts, minimumGapM: Number.isFinite(minimum) ? minimum : null };
}
