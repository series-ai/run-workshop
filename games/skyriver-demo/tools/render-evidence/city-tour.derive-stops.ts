/**
 * city-tour.derive-stops.ts derives the default stops of city-tour.cjs for the Skyriver city (seed 424242).
 *
 * Run from games/skyriver-demo:
 *   npx vite-node tools/render-evidence/city-tour.derive-stops.ts -- --out tools/render-evidence/city-tour.default.json
 *
 * The --out flag is required. Its value must end with .json and must be inside the repository.
 * The script prints the absolute output path before it writes the file.
 *
 * Each candidate stop is checked by a dry run of the production simulation (advanceState, 30 Hz). The
 * dry run sends the same inputs as the page: W held for forward and orbit, Left Arrow held for orbit.
 * It runs 8 s of warm-up and 20 s of measurement. It counts shield contacts over the whole run and the
 * share of measurement ticks whose craft position lies in the named district. The browser tour repeats
 * these checks. The dry run only selects the altitudes and headings.
 *
 * Orbit geometry: at 260 m/s the free-flight yaw rate is 0.12 turns/s, so the radius is about 345 m.
 * The craft starts with its yaw at 0 (heading +Z), 345 m west of the orbit centre.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  deriveCityDistrictField,
  queryDistrictFieldAt,
  SKYRIVER_DISTRICT_ARCHETYPES,
} from '../../src/world/districtField';
import { deriveCityUrbanGrid, readUrbanGroundDeck, tourChasmDistanceM } from '../../src/world/urbanGrid';
import { deriveUrbanBuildings } from '../../src/world/urbanMasses';
import { deriveCitySolids } from '../../src/world/solids';
import { skyriverSolidQueryFor, type SkyriverSolidQuery } from '../../src/world/solidQuery';
import { SKYRIVER_FLIGHT_BOUNDS } from '../../src/world/flightBounds';
import {
  advanceState,
  createInitialState,
  createSkyriverSimConfig,
  SKYRIVER_EVENT_SHIELD_PULSE,
  type SkyriverState,
} from '../../src/sim/systems';
import type { SkyriverInput } from '../../src/sim/input';

const SEED = 424242;
const TICKS_PER_S = 30;
const WARMUP_TICKS = 8 * TICKS_PER_S;
const MEASURE_TICKS = 20 * TICKS_PER_S;
const DISTRICT_SHARE_MIN = 0.8;
const ORBIT_RADIUS_M = 345;
/** Ring check radius. The orbit radius plus a 60 m margin. */
const RING_CHECK_M = ORBIT_RADIUS_M + 60;
const CHASM_MIN_M = 2500;
const GRID_STEP_M = 500;
const STREET_CANDIDATES_TRIED = 12;
const FINE_RANK_COUNT = 40;
const ROOF_SCAN_TOP_M = 10000;
const ROOF_COARSE_STEP_M = 100;
const ROOF_SCAN_BOTTOM_M = -1000;
const ROOF_SCAN_STEP_M = 25;
const COARSE_STEP_M = 101;
const ALTITUDE_OVER_ROOF_STREET_M = 45;
const ALTITUDE_OVER_ROOF_DISTRICT_M = 100;
const SPIRE_ABOVE_TOP_M = 300;
const SPIRE_NAME = 'spire-core';
const AVENUE_CLEAR_MIN_M = 1350;
const AVENUE_CLEAR_MAX_M = 2200;
const AVENUE_HEIGHT_OVER_ROOF_M = 150;
// Start offsets along the heading, in metres. The browser starts a few metres past the spawn.
const START_OFFSETS_M: readonly number[] = [0, 15, 30, 45];

type StartMode = 'autopilot' | 'freefly';
type Mode = 'hover' | 'forward' | 'orbit';
type Spawn = readonly [number, number, number, number];

interface Stop {
  readonly name: string;
  readonly spawn: Spawn | null;
  readonly input: Mode;
  readonly note: string;
  readonly district: string | null;
}

interface DryRun {
  readonly collisions: number;
  readonly districtShare: number | null;
  readonly pathM: number;
  readonly speedMinMps: number;
  readonly speedMaxMps: number;
  readonly startOffsets: number;
}

class DeriveStopsError extends Error {
  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'DeriveStopsError';
  }
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
// tools/render-evidence sits under games/skyriver-demo, which sits under games, which sits under the repository root.
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..');

function outputPath(argv: readonly string[]): string {
  const index = argv.indexOf('--out');
  if (index < 0 || index + 1 >= argv.length) {
    throw new DeriveStopsError('DERIVE_STOPS_USAGE', 'the --out flag is required, for example --out tools/render-evidence/city-tour.default.json');
  }
  const value = argv[index + 1]!;
  if (path.extname(value) !== '.json') throw new DeriveStopsError('DERIVE_STOPS_OUT', `--out must end with .json: ${value}`);
  const absolute = path.resolve(process.cwd(), value);
  const relative = path.relative(REPO_ROOT, absolute);
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new DeriveStopsError('DERIVE_STOPS_OUT', `--out must be inside the repository ${REPO_ROOT}: ${absolute}`);
  }
  return absolute;
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function main(): void {
  const out = outputPath(process.argv.slice(2));
  const field = deriveCityDistrictField(SEED);
  const solids: SkyriverSolidQuery = skyriverSolidQueryFor(deriveCitySolids(SEED).components);
  const grid = deriveCityUrbanGrid(SEED);
  const decks: { cx: number; cz: number; hw: number; hd: number; deckY: number }[] = [];
  for (let i = 0; i < grid.deckCount; i += 1) {
    const deck = readUrbanGroundDeck(grid, i);
    decks.push({ cx: deck.cx, cz: deck.cz, hw: deck.width / 2, hd: deck.depth / 2, deckY: deck.deckY });
  }
  const buildings = deriveUrbanBuildings(SEED);
  const bounds = SKYRIVER_FLIGHT_BOUNDS;

  const districtAt = (x: number, z: number): string => queryDistrictFieldAt(field, x, z).archetypeId;

  // Highest solid point in a column, or null when the column is clear. Scanned from the top down.
  // Coarse steps find the first solid from the top. Fine steps find its top inside the coarse interval.
  // A solid thinner than the coarse step can be missed. The dry run checks every chosen altitude.
  function roofAt(x: number, z: number): number | null {
    for (let y = ROOF_SCAN_TOP_M; y >= ROOF_SCAN_BOTTOM_M; y -= ROOF_COARSE_STEP_M) {
      if (solids.gap(x, y, z) <= 0) {
        for (let f = y + ROOF_COARSE_STEP_M; f >= y; f -= ROOF_SCAN_STEP_M) {
          if (solids.gap(x, f, z) <= 0) return f;
        }
        return y;
      }
    }
    return null;
  }

  // Highest roof in a disc, scanned on a square grid of columns. Null when the disc holds no solid.
  function roofMaxInDisc(cx: number, cz: number, radius: number, spacing: number): number | null {
    let best: number | null = null;
    const n = Math.ceil(radius / spacing);
    for (let i = -n; i <= n; i += 1) {
      for (let j = -n; j <= n; j += 1) {
        const dx = i * spacing;
        const dz = j * spacing;
        if (Math.hypot(dx, dz) > radius) continue;
        const roof = roofAt(cx + dx, cz + dz);
        if (roof !== null && (best === null || roof > best)) best = roof;
      }
    }
    return best;
  }

  // True when the centre and two rings lie in one named district.
  function discInside(cx: number, cz: number, radius: number, district: string): boolean {
    if (districtAt(cx, cz) !== district) return false;
    for (const r of [radius, radius / 2]) {
      for (let k = 0; k < 16; k += 1) {
        const th = (k / 16) * Math.PI * 2;
        if (districtAt(cx + r * Math.cos(th), cz + r * Math.sin(th)) !== district) return false;
      }
    }
    return true;
  }

  // True when a disc of the given radius lies inside the flight bounds.
  function insideBounds(cx: number, cz: number, radius: number): boolean {
    return cx - radius >= bounds.minX && cx + radius <= bounds.maxX
      && cz - radius >= bounds.minZ && cz + radius <= bounds.maxZ;
  }

  function deckTopNear(x: number, z: number): number {
    let bestDist = Infinity;
    let top = NaN;
    for (const d of decks) {
      const dx = Math.max(0, Math.abs(x - d.cx) - d.hw);
      const dz = Math.max(0, Math.abs(z - d.cz) - d.hd);
      const dist = Math.hypot(dx, dz);
      if (dist < bestDist) {
        bestDist = dist;
        top = d.deckY;
      }
    }
    if (!Number.isFinite(top)) throw new DeriveStopsError('DERIVE_STOPS_NO_DECK', `no ground deck near ${x},${z}`);
    return top;
  }

  // Dry run of the production simulation with the page's inputs.
  function dryRun(startMode: StartMode, spawn: Spawn | null, mode: Mode, district: string | null): DryRun {
    const config = spawn === null
      ? createSkyriverSimConfig(SEED, startMode)
      : createSkyriverSimConfig(SEED, startMode, { x: spawn[0], y: spawn[1], z: spawn[2], yawDeg: spawn[3] });
    let state: SkyriverState = createInitialState(config);
    const input: SkyriverInput = {
      throttle: mode === 'forward' || mode === 'orbit' ? 1 : 0,
      yawRate: mode === 'orbit' ? 1 : 0,
      pitchRate: 0,
      boost: false,
      modeToggle: false,
      strafe: 0,
      lift: 0,
      brake: false,
    };
    let collisions = 0;
    let measured = 0;
    let inDistrict = 0;
    let pathM = 0;
    let speedMin = Infinity;
    let speedMax = -Infinity;
    let prevX = state.flight.x;
    let prevZ = state.flight.z;
    const total = WARMUP_TICKS + MEASURE_TICKS;
    for (let tick = 1; tick <= total; tick += 1) {
      state = advanceState(state, [input], config);
      if (state.eventSeq.recent.some((event) => event.tick === state.tick && event.kind === SKYRIVER_EVENT_SHIELD_PULSE)) {
        collisions += 1;
      }
      if (tick > WARMUP_TICKS) {
        measured += 1;
        pathM += Math.hypot(state.flight.x - prevX, state.flight.z - prevZ);
        if (district !== null && districtAt(state.flight.x, state.flight.z) === district) inDistrict += 1;
        speedMin = Math.min(speedMin, state.flight.speed);
        speedMax = Math.max(speedMax, state.flight.speed);
      }
      prevX = state.flight.x;
      prevZ = state.flight.z;
    }
    return {
      collisions,
      districtShare: district === null ? null : inDistrict / measured,
      pathM,
      speedMinMps: speedMin,
      speedMaxMps: speedMax,
      startOffsets: 1,
    };
  }

  // The page starts the craft a few metres past its spawn, and the start time varies. An orbit candidate must
  // pass at every start offset along its heading (the heading is +Z at yaw 0). The result keeps the worst
  // collision count and the smallest district share.
  function dryRunRobust(spawn: Spawn, district: string | null): DryRun {
    const runs = START_OFFSETS_M.map((offset) => dryRun(
      'freefly',
      [spawn[0], spawn[1], round6(spawn[2] + offset), spawn[3]],
      'orbit',
      district,
    ));
    const shares = runs.map((run) => run.districtShare).filter((share): share is number => share !== null);
    return {
      collisions: Math.max(...runs.map((run) => run.collisions)),
      districtShare: district === null ? null : Math.min(...shares),
      pathM: Math.min(...runs.map((run) => run.pathM)),
      speedMinMps: Math.min(...runs.map((run) => run.speedMinMps)),
      speedMaxMps: Math.max(...runs.map((run) => run.speedMaxMps)),
      startOffsets: START_OFFSETS_M.length,
    };
  }

  function describe(run: DryRun): string {
    const share = run.districtShare === null ? 'not applicable' : run.districtShare.toFixed(3);
    const starts = run.startOffsets === 1
      ? 'one start'
      : `worst of ${run.startOffsets} starts, 0 to ${START_OFFSETS_M[run.startOffsets - 1]} m along the heading`;
    return `Dry run (${starts}): collisions ${run.collisions}, district share ${share}, path ${Math.round(run.pathM)} m, speed ${Math.round(run.speedMinMps)} to ${Math.round(run.speedMaxMps)} m/s.`;
  }

  function orbitSpawn(cx: number, altitude: number, cz: number): Spawn {
    // Heading +Z at yaw 0, with the centre of curvature 345 m toward +X.
    return [round6(cx - ORBIT_RADIUS_M), round6(altitude), round6(cz), 0];
  }

  // Coarse candidate centres for one district, filtered for a disc inside the district and away from the avenue.
  interface Candidate { readonly x: number; readonly z: number; readonly coarseRoof: number; readonly deck: number; }
  function candidatesFor(district: string): Candidate[] {
    const list: Candidate[] = [];
    for (let x = bounds.minX + RING_CHECK_M; x <= bounds.maxX - RING_CHECK_M; x += GRID_STEP_M) {
      for (let z = bounds.minZ + RING_CHECK_M; z <= bounds.maxZ - RING_CHECK_M; z += GRID_STEP_M) {
        if (tourChasmDistanceM(x, z) < CHASM_MIN_M + RING_CHECK_M) continue;
        if (!discInside(x, z, RING_CHECK_M, district)) continue;
        const coarse = roofMaxInDisc(x, z, RING_CHECK_M, COARSE_STEP_M);
        if (coarse === null) continue;
        const deck = deckTopNear(x, z);
        if (coarse - deck < 60) continue;
        list.push({ x, z, coarseRoof: coarse, deck });
      }
    }
    return list.sort((a, b) => a.coarseRoof - b.coarseRoof || a.x - b.x || a.z - b.z);
  }

  const stops: Stop[] = [];
  const log = (line: string): void => {
    console.log(line);
  };

  // 1. avenue-default: the autopilot start, no keys.
  const autopilot = dryRun('autopilot', null, 'hover', null);
  stops.push({
    name: 'avenue-default',
    spawn: null,
    input: 'hover',
    district: null,
    note: `Normal autopilot start (mode 0). ${describe(autopilot)}`,
  });
  log(`avenue-default ${JSON.stringify(autopilot)}`);

  // 2. avenue-freefly: the default free-flight start, written as a spawn. Kept as the stop for that start.
  const freeStart = createInitialState(createSkyriverSimConfig(SEED, 'freefly')).flight;
  const freeSpawn: Spawn = [round6(freeStart.x), round6(freeStart.y), round6(freeStart.z), round6(freeStart.yaw * 360)];
  const freeRun = dryRun('freefly', freeSpawn, 'forward', null);
  stops.push({
    name: 'avenue-freefly',
    spawn: freeSpawn,
    input: 'forward',
    district: null,
    note: `Default free-flight start (route u=0, speed cruise), written as an explicit spawn. A spawn starts level, so this differs from the default start by its route pitch. W held. ${describe(freeRun)} This start is inside the avenue, so it can be invalid.`,
  });
  log(`avenue-freefly forward ${JSON.stringify(freeRun)}`);

  // 3. street-<district>: an orbit above the roofs of a low district. A street-level path is not possible:
  //    W gives 260 m/s, so 28 s of flight covers about 7 km, and no district holds a free sweep that long at street level.
  for (const archetype of SKYRIVER_DISTRICT_ARCHETYPES) {
    // The coarse order is a guide. The fine roof of each candidate decides which are the lowest.
    const ranked = candidatesFor(archetype.id)
      .slice(0, FINE_RANK_COUNT)
      .map((cand) => ({ cand, roof: roofMaxInDisc(cand.x, cand.z, RING_CHECK_M, ROOF_SCAN_STEP_M) }))
      .filter((item): item is { cand: Candidate; roof: number } => item.roof !== null)
      .sort((a, b) => a.roof - b.roof || a.cand.x - b.cand.x || a.cand.z - b.cand.z);
    let chosen: Stop | null = null;
    let tried = 0;
    for (const { cand, roof } of ranked.slice(0, STREET_CANDIDATES_TRIED)) {
      tried += 1;
      const altitude = roof + ALTITUDE_OVER_ROOF_STREET_M;
      const spawn = orbitSpawn(cand.x, altitude, cand.z);
      const run = dryRunRobust(spawn, archetype.id);
      if (run.collisions === 0 && run.districtShare !== null && run.districtShare >= DISTRICT_SHARE_MIN) {
        chosen = {
          name: `street-${archetype.id}`,
          spawn,
          input: 'orbit',
          district: archetype.id,
          note: `District ${archetype.id}: orbit above the roofs, centre ${round6(cand.x)},${round6(cand.z)}, radius about ${ORBIT_RADIUS_M} m at 260 m/s (W and Left Arrow held). Highest roof in the disc ${round6(roof)} m, altitude ${round6(altitude)} m, ${ALTITUDE_OVER_ROOF_STREET_M} m above it. Height above the ground deck ${round6(altitude - deckTopNear(cand.x, cand.z))} m. ${describe(run)} Candidates tried ${tried}.`,
        };
        log(`${archetype.id} candidate ${tried}: ${JSON.stringify(run)}`);
        break;
      }
      log(`${archetype.id} candidate ${tried} rejected: ${JSON.stringify(run)}`);
    }
    if (chosen === null) throw new DeriveStopsError('DERIVE_STOPS_NO_STREET', archetype.id);
    stops.push(chosen);
  }

  // 4. overview-districts: an orbit above every roof in its disc, over urban districts, away from the avenue.
  const urban: Candidate[] = [];
  for (let x = bounds.minX + RING_CHECK_M; x <= bounds.maxX - RING_CHECK_M; x += GRID_STEP_M) {
    for (let z = bounds.minZ + RING_CHECK_M; z <= bounds.maxZ - RING_CHECK_M; z += GRID_STEP_M) {
      if (tourChasmDistanceM(x, z) < CHASM_MIN_M + RING_CHECK_M) continue;
      const district = districtAt(x, z);
      if (!discInside(x, z, RING_CHECK_M, district)) continue;
      const coarse = roofMaxInDisc(x, z, RING_CHECK_M, COARSE_STEP_M);
      if (coarse === null) continue;
      urban.push({ x, z, coarseRoof: coarse, deck: deckTopNear(x, z) });
    }
  }
  urban.sort((a, b) => b.coarseRoof - a.coarseRoof || a.x - b.x || a.z - b.z);
  let overDistricts: Stop | null = null;
  for (const cand of urban.slice(0, STREET_CANDIDATES_TRIED)) {
    const roof = roofMaxInDisc(cand.x, cand.z, RING_CHECK_M, ROOF_SCAN_STEP_M);
    if (roof === null) continue;
    const altitude = roof + ALTITUDE_OVER_ROOF_DISTRICT_M;
    const spawn = orbitSpawn(cand.x, altitude, cand.z);
    const run = dryRunRobust(spawn, null);
    if (run.collisions === 0) {
      overDistricts = {
        name: 'overview-districts',
        spawn,
        input: 'orbit',
        district: null,
        note: `Overview over urban districts: orbit centre ${round6(cand.x)},${round6(cand.z)}, radius about ${ORBIT_RADIUS_M} m (W and Left Arrow held). Highest roof in the disc ${round6(roof)} m, altitude ${round6(altitude)} m, ${ALTITUDE_OVER_ROOF_DISTRICT_M} m above it. ${describe(run)}`,
      };
      log(`overview-districts: ${JSON.stringify(run)}`);
      break;
    }
    log(`overview-districts candidate rejected: ${JSON.stringify(run)}`);
  }
  if (overDistricts === null) throw new DeriveStopsError('DERIVE_STOPS_NO_OVERVIEW', 'overview-districts');
  stops.push(overDistricts);

  // 5. overview-avenue: the orbit flies above every roof in its disc, so no solid lies inside the orbit at its
  //    height. The centre lies just outside the avenue corridor, so the avenue towers stand within view.
  const avenueCandidates: { x: number; z: number; chasm: number }[] = [];
  for (let x = bounds.minX + RING_CHECK_M; x <= bounds.maxX - RING_CHECK_M; x += 200) {
    for (let z = bounds.minZ + RING_CHECK_M; z <= bounds.maxZ - RING_CHECK_M; z += 200) {
      const chasm = tourChasmDistanceM(x, z);
      if (chasm < AVENUE_CLEAR_MIN_M || chasm > AVENUE_CLEAR_MAX_M) continue;
      avenueCandidates.push({ x, z, chasm });
    }
  }
  avenueCandidates.sort((a, b) => a.chasm - b.chasm || a.x - b.x || a.z - b.z);
  let avenueStop: Stop | null = null;
  for (const cand of avenueCandidates.slice(0, STREET_CANDIDATES_TRIED)) {
    const roof = roofMaxInDisc(cand.x, cand.z, RING_CHECK_M, ROOF_SCAN_STEP_M);
    const altitude = (roof ?? 0) + AVENUE_HEIGHT_OVER_ROOF_M;
    const spawn = orbitSpawn(cand.x, altitude, cand.z);
    const run = dryRunRobust(spawn, null);
    log(`overview-avenue candidate at ${round6(cand.x)},${round6(cand.z)}: ${JSON.stringify(run)}`);
    if (run.collisions === 0) {
      avenueStop = {
        name: 'overview-avenue',
        spawn,
        input: 'orbit',
        district: null,
        note: `Overview of the avenue: orbit centre ${round6(cand.x)},${round6(cand.z)}, ${round6(cand.chasm)} m from the avenue centreline. Highest roof in the disc ${round6(roof ?? 0)} m, altitude ${round6(altitude)} m, so no solid lies inside the orbit at its height. Radius about ${ORBIT_RADIUS_M} m (W and Left Arrow held). ${describe(run)}`,
      };
      break;
    }
  }
  if (avenueStop === null) throw new DeriveStopsError('DERIVE_STOPS_NO_AVENUE_VIEW', 'no valid orbit near the avenue');
  stops.push(avenueStop);

  // 6. spire-core-top: 300 m above the tallest spire-core building, orbit held over spire-core.
  const spireIndex = SKYRIVER_DISTRICT_ARCHETYPES.findIndex((a) => a.id === SPIRE_NAME);
  const spireBuildings = buildings
    .filter((b) => b.districtIndex === spireIndex)
    .sort((a, b) => b.groundY + b.heightM - (a.groundY + a.heightM) || a.id - b.id);
  let spireStop: Stop | null = null;
  for (const building of spireBuildings.slice(0, STREET_CANDIDATES_TRIED)) {
    if (!insideBounds(building.centreX, building.centreZ, RING_CHECK_M)) continue;
    if (!discInside(building.centreX, building.centreZ, RING_CHECK_M, SPIRE_NAME)) continue;
    // The altitude clears the tallest roof in the disc, not only the top of this building.
    const roof = roofMaxInDisc(building.centreX, building.centreZ, RING_CHECK_M, ROOF_SCAN_STEP_M);
    const top = Math.max(building.groundY + building.heightM, roof ?? Number.NEGATIVE_INFINITY);
    const altitude = top + SPIRE_ABOVE_TOP_M;
    const spawn = orbitSpawn(building.centreX, altitude, building.centreZ);
    const run = dryRunRobust(spawn, SPIRE_NAME);
    log(`spire-core-top candidate building ${building.id}: ${JSON.stringify(run)}`);
    if (run.collisions === 0 && run.districtShare !== null && run.districtShare >= DISTRICT_SHARE_MIN) {
      spireStop = {
        name: 'spire-core-top',
        spawn,
        input: 'orbit',
        district: SPIRE_NAME,
        note: `Spire core, high: orbit centred on spire-core building ${building.id}. Highest roof in the disc ${round6(top)} m, altitude ${round6(altitude)} m, ${SPIRE_ABOVE_TOP_M} m above it. Radius about ${ORBIT_RADIUS_M} m (W and Left Arrow held). ${describe(run)}`,
      };
      break;
    }
  }
  if (spireStop === null) throw new DeriveStopsError('DERIVE_STOPS_NO_SPIRE', 'no valid orbit above spire-core');
  stops.push(spireStop);

  // Street stops, in archetype order, are already in the list. Order: avenue, streets, overviews, spire.
  const names = new Set<string>();
  for (const stop of stops) {
    if (names.has(stop.name)) throw new DeriveStopsError('DERIVE_STOPS_DUPLICATE', stop.name);
    names.add(stop.name);
  }
  const body = `${JSON.stringify(stops, null, 2)}\n`;
  console.log(`output path: ${out}`);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, body);
  console.log(`wrote ${stops.length} stops to ${out}`);

}

main();
