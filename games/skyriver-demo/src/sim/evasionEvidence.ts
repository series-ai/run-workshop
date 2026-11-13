/** Source-bound traffic paths for deterministic evasion evidence. */
import { advanceState, createInitialState, type SkyriverSimConfig } from './systemsCore';
import { SKYRIVER_NEUTRAL_INPUT } from './input';
import { PlayerEvasionCoordinator } from './playerEvasion';
import type { TrafficForecast, TrafficForecastSample } from '../world/trafficForecast';
import { createFiniteTrafficNeighborhood } from '../world/trafficNeighborhood';

export const EVASION_EVIDENCE_SCENARIOS = ['ambient', 'crossing', 'head-on', 'overtake'] as const;
export type EvasionEvidenceScenario = (typeof EVASION_EVIDENCE_SCENARIOS)[number];

/** Build one fixed threat from the real neutral flight path and the actual source hull reach. */
export function createEvasionEvidenceForecast(config: SkyriverSimConfig, scenario: EvasionEvidenceScenario): TrafficForecast {
  const base = config.trafficForecast;
  if (scenario === 'ambient') return base;
  const emptyQuery = Object.freeze({ count: 0, complete: true, examined: 0 });
  const baselineConfig = { ...config, evasionCoordinator: new PlayerEvasionCoordinator(),
    trafficForecast: { ...base, query: () => emptyQuery, neighborhood: createFiniteTrafficNeighborhood([], base) } };
  const baseline = [createInitialState(baselineConfig)];
  for (let tick = 1; tick <= 64; tick += 1) {
    baseline.push(advanceState(baseline[tick - 1]!, [SKYRIVER_NEUTRAL_INPUT], baselineConfig));
  }
  const target = baseline[63]!.flight, previous = baseline[62]!.flight, next = baseline[64]!.flight;
  const vx = (next.x - previous.x) * 15, vy = (next.y - previous.y) * 15, vz = (next.z - previous.z) * 15;
  const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
  if (speed < 1) throw new Error('SKYRIVER_EVASION_EVIDENCE_PATH_NOT_MOVING');
  const dx = vx / speed, dy = vy / speed, dz = vz / speed;
  const direction = scenario === 'head-on' ? -100 : 70;
  const sourceVx = scenario === 'crossing' ? dz * 100 : dx * direction;
  const sourceVy = scenario === 'crossing' ? 0 : dy * direction;
  const sourceVz = scenario === 'crossing' ? -dx * 100 : dz * direction;
  const collisionTimeS = 63 / 30;
  const sourceX = target.x - sourceVx * collisionTimeS;
  const sourceY = target.y - sourceVy * collisionTimeS;
  const sourceZ = target.z - sourceVz * collisionTimeS;
  const radiusM = base.radiusM(0), errorM = 0.25;
  const result = { count: 0, complete: true, examined: 1 };
  const position = (timeS: number, out: { x: number; y: number; z: number }): void => {
    out.x = sourceX + sourceVx * timeS;
    out.y = sourceY + sourceVy * timeS;
    out.z = sourceZ + sourceVz * timeS;
  };
  const sample = (timeS: number, out: TrafficForecastSample): void => {
    position(timeS, out);
    out.id = 0; out.vx = sourceVx; out.vy = sourceVy; out.vz = sourceVz;
    out.radiusM = radiusM; out.errorM = errorM; out.accelerationBoundMps2 = 0;
    out.sourceStream = -1; out.sourceOrigin = 0;
  };
  const neighborhood = createFiniteTrafficNeighborhood([0], {
    sample: (_id, timeS, out) => sample(timeS, out),
    position: (_id, timeS, out) => position(timeS, out), radiusM: () => radiusM,
    segmentErrorM: () => errorM,
  });
  return Object.freeze({
    count: base.count, cpuCount: base.cpuCount, isolatedSourceId: 0,
    sample(id, timeS, out) { if (id === 0) sample(timeS, out); else base.sample(id, timeS, out); },
    position(id, timeS, out) { if (id === 0) position(timeS, out); else base.position(id, timeS, out); },
    radiusM(id) { return id === 0 ? radiusM : base.radiusM(id); },
    segmentErrorM(id, durationS, timeS) { return id === 0 ? errorM : base.segmentErrorM(id, durationS, timeS); },
    neighborhood,
    query(center, reachM, timeS, out) {
      const x = sourceX + sourceVx * timeS - center.x;
      const y = sourceY + sourceVy * timeS - center.y;
      const z = sourceZ + sourceVz * timeS - center.z;
      const reach = reachM + radiusM + errorM;
      const inside = x * x + y * y + z * z <= reach * reach;
      result.complete = !inside || out.length > 0;
      result.count = inside && result.complete ? 1 : 0;
      if (result.count > 0) sample(timeS, out[0]!);
      return result;
    },
  } satisfies TrafficForecast);
}
