/**
 * Stack-collapse cost breakdown. Opt-in: WRECK_YARD_PERF_BENCH=1 npx vitest run src/sim/stackCollapse.perf.test.ts
 *
 * Each tick is split into game code, the native physics step, and the work Syncplay adds
 * (checkpoint capture, checksum digest, rollback replay). Results go to WRECK_YARD_PERF_OUT
 * as JSON when it is set, and a summary is printed.
 */
import { writeFileSync } from 'node:fs';
import { Session, type Profiler } from 'node:inspector/promises';
import { describe, it } from 'vitest';
import { perfFrame, perfRecorder, type CpuPhase } from '../perf/recorder';
import { STORAGE } from './attractions';
import { FLOOR_Y, TICK_RATE } from './constants';
import { NEUTRAL_INPUT, type YardInput } from './input';
import { addPhysicsBodies, makePhysicsBody, readBodyMotionSnapshots, setPhysicsBodyVelocity } from './physics';
import { roadBarrelSpawn } from './roadCourse';
import { isStorageBodyFrozen } from './rubbleFreeze';
import { detachStorageCells } from './storageRuntime';
import { patchState, testSim, type YardFixture } from './testSim';

const ROLLBACK_DEPTH = 8;
const ROLLBACK_EVERY = 10;
const REPLAY_FRAME = -1;

const PHASES = [
  'sim.gameBefore', 'sim.physicsStep', 'sim.physicsLatest', 'sim.gameAfter',
  'sim.impacts', 'sim.crateBreak', 'sim.fractures', 'sim.cooling', 'sim.players', 'sim.lava', 'sim.roadCourse',
  'sim.blastDetach', 'sim.blastWake', 'sim.blastExplode', 'sim.blastSmash', 'sim.storageRelease', 'sim.retire', 'sim.rubbleFreeze',
] as const satisfies readonly CpuPhase[];

interface TickRow {
  tick: number;
  stepMs: number;
  phases: Partial<Record<(typeof PHASES)[number], number>>;
  fixtureReadMs: number;
  captureMs: number;
  digestMs: number;
  rollbackMs?: number;
  explosions: number;
  awake: number;
  manifolds: number;
  substeps: number;
  ccd: number;
  overflow: number;
  bodies: number;
  frozen: number;
}

function threeDrums(sim: YardFixture): void {
  const frontZ = STORAGE.center[2] + ((STORAGE.rows - 1) / 2) * STORAGE.spacing + STORAGE.size / 2 + 0.55;
  const sideX = STORAGE.center[0] + ((STORAGE.columns - 1) / 2) * STORAGE.spacing + STORAGE.size / 2 + 0.55;
  const addedBodies: YardFixture['state']['bodies'][number][] = [];
  const addedDrums: YardFixture['state']['contraptions']['drums'][number][] = [];
  sim.edit((physics) => {
    for (const [id, pos, detonateAt] of [
      ['stress-drum-1', [STORAGE.center[0] - 2, FLOOR_Y + 1.2, frontZ], 22],
      ['stress-drum-2', [STORAGE.center[0] + 2, FLOOR_Y + 1.2, frontZ], 25],
      ['stress-drum-3', [sideX, FLOOR_Y + 1.5, STORAGE.center[2]], 28],
    ] as const) {
      const spawn = roadBarrelSpawn(id, pos);
      addPhysicsBodies(physics, [makePhysicsBody(spawn.body, {
        position: spawn.position, rotation: spawn.rotation, linearVelocity: [0, 0, 0], angularVelocity: [0, 0, 0],
      })]);
      addedBodies.push(spawn.body);
      addedDrums.push({ bodyId: id, damage: 100, detonateAt });
    }
  });
  patchState(sim, (state) => ({
    ...state,
    bodies: [...state.bodies, ...addedBodies],
    contraptions: { ...state.contraptions, drums: [...state.contraptions.drums, ...addedDrums] },
  }));
}

function knockOver(sim: YardFixture): void {
  const cells = Array.from({ length: STORAGE.columns * STORAGE.rows }, (_, i) => ({
    col: i % STORAGE.columns, row: Math.floor(i / STORAGE.columns), tier: 0,
  }));
  let nextAttractions = sim.state.attractions;
  let nextBodies = [...sim.state.bodies];
  sim.edit((physics) => {
    const out = detachStorageCells(physics, nextAttractions, nextBodies, cells, { wake: true });
    nextAttractions = out.attractions;
    nextBodies = out.bodies;
    for (let i = 0; i < 400; i += 1) {
      const id = `shipping-storage-${i}`;
      if (physics.bodyIds.has(id)) {
        setPhysicsBodyVelocity(physics, id, [((i % 7) - 3) * 1.5 / TICK_RATE, 2 / TICK_RATE, 9 / TICK_RATE]);
      }
    }
  });
  patchState(sim, (state) => ({ ...state, attractions: nextAttractions, bodies: nextBodies }));
}

/** CPU profile windows: [from, to) ticks. Self time is grouped by function and source. */
interface ProfileWindow { readonly label: string; readonly from: number; readonly to: number }
const profiles: { label: string; top: string[] }[] = [];

function summarizeProfile(profile: Profiler.Profile, label: string): void {
  const out = process.env.WRECK_YARD_PERF_OUT;
  if (out) writeFileSync(`${out}/${label.replace(/[^a-z0-9]+/gi, '-')}.cpuprofile`, JSON.stringify(profile));
  const self = new Map<string, number>();
  const byId = new Map(profile.nodes.map((node) => [node.id, node]));
  const dt = profile.timeDeltas ?? [];
  let total = 0;
  (profile.samples ?? []).forEach((id, index) => {
    const node = byId.get(id);
    if (!node) return;
    const { functionName, url, lineNumber } = node.callFrame;
    const where = url.includes('/rundot-syncplay/') ? `syncplay:${url.split('/rundot-syncplay/')[1]}`
      : url.includes('/src/') ? `game:${url.split('/src/')[1]}:${lineNumber + 1}`
        : url.startsWith('wasm://') ? 'wasm' : url || '(native)';
    const key = `${functionName || '(anonymous)'} @ ${where}`;
    const ms = (dt[index] ?? 0) / 1000;
    total += ms;
    self.set(key, (self.get(key) ?? 0) + ms);
  });
  // Inclusive time for game functions: each sample counts once for every distinct game frame on its stack.
  const parent = new Map<number, number>();
  for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
  const inclusive = new Map<string, number>();
  (profile.samples ?? []).forEach((id, index) => {
    const seen = new Set<string>();
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) {
      const frame = byId.get(at)?.callFrame;
      if (!frame || !frame.url.includes('/src/') || frame.url.includes('.test.')) continue;
      seen.add(`${frame.functionName || '(anonymous)'} @ ${frame.url.split('/src/')[1]}:${frame.lineNumber + 1}`);
    }
    for (const key of seen) inclusive.set(key, (inclusive.get(key) ?? 0) + (dt[index] ?? 0) / 1000);
  });
  const bucket = new Map<string, number>();
  for (const [key, ms] of self) {
    const kind = key.includes('@ wasm') ? 'wasm (physics engine)' : key.includes('@ syncplay:') ? 'syncplay JS'
      : key.includes('@ game:') ? 'game JS' : 'other (GC, runtime, idle)';
    bucket.set(kind, (bucket.get(kind) ?? 0) + ms);
  }
  const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 18)
    .map(([key, ms]) => `${ms.toFixed(1).padStart(7)} ms ${(100 * ms / total).toFixed(1).padStart(5)}%  ${key}`);
  const kinds = [...bucket].sort((a, b) => b[1] - a[1]).map(([k, ms]) => `${k} ${(100 * ms / total).toFixed(0)}%`).join(', ');
  const inclusiveTop = [...inclusive].sort((a, b) => b[1] - a[1]).slice(0, 24)
    .map(([key, ms]) => `${ms.toFixed(1).padStart(7)} ms ${(100 * ms / total).toFixed(1).padStart(5)}%  ${key}`);
  profiles.push({ label, top: [`total ${total.toFixed(1)} ms: ${kinds}`, ...top, 'inclusive time in game functions:', ...inclusiveTop] });
}

async function run(name: string, players: number, ticks: number, setup: (sim: YardFixture) => void, windows: readonly ProfileWindow[] = []): Promise<TickRow[]> {
  const sim = testSim(players);
  const session = process.env.WRECK_YARD_PERF_PROFILE ? new Session() : undefined;
  if (session) {
    session.connect();
    await session.post('Profiler.enable');
    await session.post('Profiler.setSamplingInterval', { interval: 50 });
  }
  const inputs: YardInput[] = Array.from({ length: players }, () => NEUTRAL_INPUT);
  // Warm up the JIT on an idle yard before the scenario starts.
  for (let tick = 0; tick < 20; tick += 1) sim.step(inputs);
  setup(sim);
  const ring: ReturnType<YardFixture['save']>[] = [];
  const rows: TickRow[] = [];
  perfRecorder.start({ capacity: 65_536, maxDurationMs: 60_000 });
  try {
    for (let tick = 0; tick < ticks; tick += 1) {
      const window = windows.find((w) => w.from === tick);
      if (session && window) await session.post('Profiler.start');
      perfFrame(tick, tick);
      const explosionsBefore = sim.state.stats.explosions;
      const t0 = performance.now();
      sim.step(inputs);
      const stepMs = performance.now() - t0;
      const explosions = sim.state.stats.explosions - explosionsBefore;
      const ending = windows.find((w) => w.to === tick + 1);
      if (session && ending) summarizeProfile((await session.post('Profiler.stop')).profile, `${name}: ${ending.label} ticks ${ending.from}-${ending.to - 1}`);
      const c0 = performance.now();
      const save = sim.save();
      const captureMs = performance.now() - c0;
      const d0 = performance.now();
      sim.commitment(save);
      const digestMs = performance.now() - d0;
      ring.push(save);
      if (ring.length > ROLLBACK_DEPTH + 1) sim.release(ring.shift()!);
      let rollbackMs: number | undefined;
      if (tick > 0 && tick % ROLLBACK_EVERY === 0 && ring.length === ROLLBACK_DEPTH + 1) {
        perfFrame(REPLAY_FRAME, REPLAY_FRAME);
        const r0 = performance.now();
        sim.restore(ring[0]!);
        for (let i = 0; i < ROLLBACK_DEPTH; i += 1) sim.step(inputs);
        rollbackMs = performance.now() - r0;
      }
      const counters = sim.physics.world.readCounters();
      const profile = sim.physics.world.readStepProfile();
      const storage = sim.state.bodies.filter((body) => body.storageBay === 'storage');
      rows.push({
        tick, stepMs, phases: {}, fixtureReadMs: 0, captureMs, digestMs, rollbackMs, explosions,
        awake: counters.awakeBodyCount,
        manifolds: profile.manifoldCount,
        substeps: profile.substepCount,
        ccd: profile.continuousSweepCount,
        overflow: profile.colorCounts[23] ?? 0,
        bodies: sim.state.bodies.length,
        frozen: storage.filter((body) => isStorageBodyFrozen(sim.physics, body.id)).length,
      });
    }
  } finally {
    for (const save of ring) sim.release(save);
    session?.disconnect();
  }
  const report = perfRecorder.export();
  perfRecorder.stop();
  if (report.overwrittenRecords > 0) throw new Error(`${name}: perf recorder overflowed`);
  for (const record of report.records) {
    if (record.kind !== 'phase' || record.simFrame < 0) continue;
    const row = rows[record.simFrame];
    if (!row || !(PHASES as readonly string[]).includes(record.label)) continue;
    const label = record.label as (typeof PHASES)[number];
    row.phases[label] = (row.phases[label] ?? 0) + record.durationMs;
  }
  for (const row of rows) {
    const p = row.phases;
    row.fixtureReadMs = Math.max(0, row.stepMs - (p['sim.gameBefore'] ?? 0) - (p['sim.physicsStep'] ?? 0)
      - (p['sim.physicsLatest'] ?? 0) - (p['sim.gameAfter'] ?? 0));
  }
  return rows;
}

const stat = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  const mean = values.reduce((sum, v) => sum + v, 0) / Math.max(1, values.length);
  return `${mean.toFixed(2).padStart(7)} ${pick(0.95).toFixed(2).padStart(7)} ${pick(1).toFixed(2).padStart(7)}`;
};

function summarize(name: string, rows: TickRow[], windows: readonly [string, number, number][], run: string): string {
  const lines = [`\n=== ${name} (mean / p95 / max ms per tick)`];
  for (const [label, from, to] of windows) {
    const slice = rows.slice(from, to);
    if (slice.length === 0) continue;
    const ph = (key: (typeof PHASES)[number]) => stat(slice.map((r) => r.phases[key] ?? 0));
    const rollbacks = slice.flatMap((r) => (r.rollbackMs === undefined ? [] : [r.rollbackMs]));
    const blastRows = slice.filter((r) => r.explosions > 0).map((r) => r.tick);
    lines.push(`-- ${label} ticks ${from}-${to - 1}`
      + (blastRows.length ? ` | blasts@[${blastRows.join(',')}]` : '')
      + ` | awake max ${Math.max(...slice.map((r) => r.awake))}`
      + ` | manifolds max ${Math.max(...slice.map((r) => r.manifolds))}`
      + ` | bodies ${slice.at(-1)!.bodies} | frozen ${slice.at(-1)!.frozen}`);
    lines.push(`   step total        ${stat(slice.map((r) => r.stepMs))}`);
    lines.push(`   game before       ${ph('sim.gameBefore')}`);
    lines.push(`   physics step      ${ph('sim.physicsStep')}`);
    lines.push(`   contact read      ${ph('sim.physicsLatest')}`);
    lines.push(`   game after        ${ph('sim.gameAfter')}`);
    lines.push(`     blast detach    ${ph('sim.blastDetach')}`);
    lines.push(`     blast wake      ${ph('sim.blastWake')}`);
    lines.push(`     blast explode   ${ph('sim.blastExplode')}`);
    lines.push(`     blast smash     ${ph('sim.blastSmash')}`);
    lines.push(`     storage release ${ph('sim.storageRelease')}`);
    lines.push(`     impacts         ${ph('sim.impacts')}`);
    lines.push(`     crateBreak      ${ph('sim.crateBreak')}`);
    lines.push(`     fractures       ${ph('sim.fractures')}`);
    lines.push(`     cooling+freeze  ${ph('sim.cooling')}`);
    lines.push(`       retire        ${ph('sim.retire')}`);
    lines.push(`       rubbleFreeze  ${ph('sim.rubbleFreeze')}`);
    lines.push(`   fixture read      ${stat(slice.map((r) => r.fixtureReadMs))}`);
    lines.push(`   ckpt capture      ${stat(slice.map((r) => r.captureMs))}`);
    lines.push(`   ckpt digest       ${stat(slice.map((r) => r.digestMs))}`);
    if (rollbacks.length) lines.push(`   rollback ${ROLLBACK_DEPTH} ticks  ${stat(rollbacks)}`);
  }
  const worst = [...rows].sort((a, b) => b.stepMs - a.stepMs).slice(0, 8);
  lines.push('-- worst ticks: tick step = before + physics + contacts + after (crateBreak, fractures, cooling) | awake manifolds');
  for (const r of worst) {
    const p = r.phases;
    const f = (v?: number) => (v ?? 0).toFixed(1);
    lines.push(`   ${String(r.tick).padStart(4)} ${r.stepMs.toFixed(1).padStart(6)} = ${f(p['sim.gameBefore'])} + ${f(p['sim.physicsStep'])}`
      + ` + ${f(p['sim.physicsLatest'])} + ${f(p['sim.gameAfter'])} (${f(p['sim.crateBreak'])}, ${f(p['sim.fractures'])}, ${f(p['sim.cooling'])})`
      + ` | ${r.awake} ${r.manifolds}`);
  }
  for (const profile of profiles.filter((p) => p.label.startsWith(`${run}:`))) {
    lines.push(`-- CPU profile, ${profile.label}`, ...profile.top.map((line) => `   ${line}`));
  }
  return lines.join('\n');
}

describe.skipIf(!process.env.WRECK_YARD_PERF_BENCH)('stack collapse cost breakdown', () => {
  it('measures three fuel drums against the 400-crate stack', { timeout: 600_000 }, async () => {
    const rows = await run('drums', 4, 330, threeDrums, [
      { label: 'blasts', from: 1, to: 8 }, { label: 'flight + landing', from: 45, to: 100 },
    ]);
    if (process.env.WRECK_YARD_PERF_OUT) writeFileSync(`${process.env.WRECK_YARD_PERF_OUT}/drums.json`, JSON.stringify(rows));
    { const text = summarize('three drums, 4 players', rows, [
      ['whole run', 0, rows.length], ['blast burst', 0, 20], ['follow-on', 20, 45], ['flight + landing', 45, 100], ['settle', 100, 200], ['late', 200, 330],
    ], 'drums'); if (process.env.WRECK_YARD_PERF_OUT) writeFileSync(`${process.env.WRECK_YARD_PERF_OUT}/${rows.length}.txt`, text); console.log(text); }
  });

  it('measures knocking over the whole 400-crate stack', { timeout: 600_000 }, async () => {
    const rows = await run('knockover', 1, 400, knockOver, [{ label: 'fall + landing', from: 15, to: 60 }]);
    if (process.env.WRECK_YARD_PERF_OUT) writeFileSync(`${process.env.WRECK_YARD_PERF_OUT}/knockover.json`, JSON.stringify(rows));
    { const text = summarize('whole-stack knockover, 1 player', rows, [
      ['whole run', 0, rows.length], ['release', 0, 15], ['fall + first landing', 15, 60], ['pile settles', 60, 150], ['settle', 150, 250], ['late', 250, 400],
    ], 'knockover'); if (process.env.WRECK_YARD_PERF_OUT) writeFileSync(`${process.env.WRECK_YARD_PERF_OUT}/${rows.length}.txt`, text); console.log(text); }
  });
  it('measures the engine cost of switching settled crates between dynamic and static', () => {
    const sim = testSim(1);
    knockOver(sim);
    for (let tick = 0; tick < 200; tick += 1) sim.step([NEUTRAL_INPUT]);
    const storage = new Set(sim.state.bodies.filter((body) => body.storageBay === 'storage').map((body) => body.id));
    const rows = readBodyMotionSnapshots(sim.physics, storage).slice(0, 120);
    const handles = rows.map((row) => row.nativeId);
    const kinds = rows.map((row) => row.kind);
    const time = (kind: 'static' | 'dynamic') => {
      const start = performance.now();
      for (const handle of handles) sim.physics.world.setBodyType(handle, kind);
      return (performance.now() - start) / handles.length;
    };
    const toDynamic = time('dynamic');
    const toStatic = time('static');
    const toDynamicAgain = time('dynamic');
    const toStaticAgain = time('static');
    const text = `\n=== setBodyType cost, ${handles.length} storage crates in a ${sim.state.bodies.length}-body world`
      + ` (start kinds: ${kinds.filter((k) => k === 'static').length} static)\n`
      + `   to dynamic ${toDynamic.toFixed(3)} ms/call, to static ${toStatic.toFixed(3)} ms/call,`
      + ` again ${toDynamicAgain.toFixed(3)} / ${toStaticAgain.toFixed(3)} ms/call`;
    if (process.env.WRECK_YARD_PERF_OUT) writeFileSync(`${process.env.WRECK_YARD_PERF_OUT}/setBodyType.txt`, text);
    console.log(text);
  });
});
