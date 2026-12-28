import { canonicalParse, canonicalStringify } from '@series-inc/rundot-syncplay/browser';
import {
  createMemoizedGameByteSectionEncoder,
  decodeRleBytes,
  encodeRleBytes,
  type PhysicsInstalledRuntimeAdapter3DOptions,
} from '@series-inc/rundot-syncplay/physics/3d';
import type { YardInput } from './input';
import { PHYSICS_CAPACITY } from './physics';
import { FLOODLIGHT_LENSES } from './floodlights';
import { MAX_PLAYERS } from './constants';
import { CRATE_PIECE_CAP, isCratePiece } from './cratePieceBudget';
import { ROAD, ROAD_WORKER_FSM } from './roadCourse';
import { isYardMaterial } from './materials';
import { assertShowcase } from './showcase';
import { CRATE_ARROWS, MAX_PAINT_MARKS, type CrateFace, type CrateFaces, type YardBody, type YardGameState } from './state';
import { assertStorageHeights, isStorageCrateFused, STORAGE_CRATE_SPAWNS } from './storageStack';


const utf8 = new TextEncoder();
const text = new TextDecoder('utf-8', { fatal: true });

const bodySectionEncoder = createMemoizedGameByteSectionEncoder<YardBody>((body) => {
  const { voxels, ...fields } = body;
  const header = utf8.encode(canonicalStringify(fields));
  const runs = encodeVoxelRuns(voxels);
  const bytes = new Uint8Array(4 + header.length + runs.length);
  new DataView(bytes.buffer).setUint32(0, header.length);
  bytes.set(header, 4);
  bytes.set(runs, 4 + header.length);
  return bytes;
});

const topologySectionEncoder = createMemoizedGameByteSectionEncoder<YardGameState['bodyIds']>((ids) =>
  utf8.encode(canonicalStringify(ids)),
);

function bodySection(body: YardBody) {
  return bodySectionEncoder.encode(body);
}

function topologySection(ids: YardGameState['bodyIds']) {
  return topologySectionEncoder.encode(ids);
}

type WithoutVoxels<Body> = Body extends YardBody ? Omit<Body, 'voxels'> : never;
type BodyFields = WithoutVoxels<YardBody>;
type GameHeader = Omit<YardGameState, 'bodies' | 'bodyIds'>;

/**
 * Run-length voxels via Syncplay's canonical LEB128 RLE (`encodeRleBytes` / `decodeRleBytes`).
 * Yard grids are mostly long runs, so this is 10 to 50 times smaller than raw.
 */
export function encodeVoxelRuns(voxels: Uint8Array): Uint8Array {
  return encodeRleBytes(voxels);
}

export function decodeVoxelRuns(runs: Uint8Array, length: number): Uint8Array {
  try {
    return decodeRleBytes(runs, { expectedLength: length });
  } catch (error) {
    throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** A decoded crate face must have one of the shapes the renderer draws. */
function isCrateFace(value: unknown): value is CrateFace {
  if (typeof value !== 'object' || value === null || !('tone' in value)) return false;
  if (value.tone === 'dark') return Object.keys(value).length === 1;
  if (value.tone !== 'light' || !('arrow' in value)) return false;
  return CRATE_ARROWS.some((arrow) => arrow === value.arrow) && Object.keys(value).length === 2;
}

/** Two crate faces and a frame tone, each with a shape that the renderer draws. */
function isCrateFaces(value: unknown): value is CrateFaces {
  if (typeof value !== 'object' || value === null || !('east' in value) || !('south' in value) || !('frame' in value)) return false;
  if (!isCrateFace(value.east) || !isCrateFace(value.south) || Object.keys(value).length !== 3) return false;
  // The frame follows one of the two faces. It can never take a tone from neither.
  return value.frame === value.east.tone || value.frame === value.south.tone;
}

/** The crate fields of a decoded body, after the check has passed. */
export type CheckedCrateFields =
  | {
    readonly storageBay: 'storage' | 'returns'; readonly crateFaces: CrateFaces; readonly renderModel?: 'shipping-crate';
    readonly crateOrigin?: readonly [number, number, number]; readonly crateShell?: true;
  }
  | {
    readonly storageBay?: undefined; readonly crateFaces?: undefined; readonly renderModel?: undefined;
    readonly crateOrigin?: undefined; readonly crateShell?: undefined;
  };

/** Voxels along each side of a whole crate. A smashed piece lies inside one. */
const CRATE_CELLS = 12;

/**
 * Checks the piece fields of a smashed crate (sim/crateBreak.ts). A piece has a bay,
 * is not a whole crate, and sits inside its crate. Only a piece can be a shell.
 */
function assertCratePieceFields(body: object, id: string): void {
  const origin = 'crateOrigin' in body ? body.crateOrigin : undefined;
  const shell = 'crateShell' in body ? body.crateShell : undefined;
  const bay = 'storageBay' in body ? body.storageBay : undefined;
  const renderModel = 'renderModel' in body ? body.renderModel : undefined;
  if (origin !== undefined) {
    const dims = 'dims' in body && typeof body.dims === 'object' && body.dims !== null ? body.dims : {};
    const extent = ['x', 'y', 'z'].map((axis) => (axis in dims ? (dims as Record<string, unknown>)[axis] : undefined));
    const inside = Array.isArray(origin) && origin.length === 3 && origin.every((cell, axis) => {
      const size = extent[axis];
      return Number.isInteger(cell) && cell >= 0 && Number.isInteger(size) && cell + (size as number) <= CRATE_CELLS;
    });
    if (!inside || bay === undefined || renderModel !== undefined) {
      throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: crate origin ${JSON.stringify(origin)} of ${id}`);
    }
  }
  if (shell !== undefined && (shell !== true || origin === undefined)) {
    throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: crate shell ${String(shell)} of ${id}`);
  }
}

/**
 * Checks the crate fields of one decoded body. The body is untrusted until this runs.
 * A body with a bay has faces. A body with faces has a bay. A shipping crate has both.
 */
export function assertCrateBodyFields(body: unknown): asserts body is CheckedCrateFields {
  if (typeof body !== 'object' || body === null) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: body is not an object');
  const bay = 'storageBay' in body ? body.storageBay : undefined;
  const faces = 'crateFaces' in body ? body.crateFaces : undefined;
  const id = 'id' in body ? String(body.id) : '?';
  const renderModel = 'renderModel' in body ? body.renderModel : undefined;
  if (renderModel !== undefined && renderModel !== 'shipping-crate') {
    throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: render model ${String(renderModel)} of ${id}`);
  }
  assertCratePieceFields(body, id);
  if (bay === undefined && faces === undefined) {
    if (renderModel === 'shipping-crate') throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: shipping crate ${id} has no bay`);
    return;
  }
  if (bay !== 'storage' && bay !== 'returns') throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: bay ${String(bay)} of ${id}`);
  if (!isCrateFaces(faces)) throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: faces of ${id}`);
}

/** Checks that a decoded body names a yard material. The body is untrusted until this runs. */
export function assertBodyMaterial(body: unknown): void {
  const material = typeof body === 'object' && body !== null && 'material' in body ? body.material : undefined;
  if (!isYardMaterial(material)) {
    const id = typeof body === 'object' && body !== null && 'id' in body ? String(body.id) : '?';
    throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: material ${String(material)} of ${id}`);
  }
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isPoint = (value: unknown): value is [number, number, number] =>
  Array.isArray(value) && value.length === 3 && value.every(isFiniteNumber);
const hasKeys = (value: object, keys: readonly string[]): boolean =>
  Object.keys(value).length === keys.length && keys.every((key) => key in value);

/**
 * Checks the floodlight fields of decoded contraptions: one entry per lamp in mast
 * order, a damage from 0 to 1, a broken lamp at full damage, recent smashes that
 * name a broken lamp, and a lights-out time only while every lamp is out.
 */
export function assertLampFields(contraptions: unknown): void {
  const value = typeof contraptions === 'object' && contraptions !== null ? contraptions : {};
  const lamps = 'lamps' in value ? value.lamps : undefined;
  interface SavedLamp { readonly lampId: string; readonly brokenAt: number | null }
  const isLamp = (entry: unknown, index: number): entry is SavedLamp => typeof entry === 'object' && entry !== null
    && hasKeys(entry, ['lampId', 'damage', 'flickerFrame', 'brokenAt'])
    && 'lampId' in entry && entry.lampId === FLOODLIGHT_LENSES[index]?.lampId
    && 'damage' in entry && isFiniteNumber(entry.damage) && entry.damage >= 0 && entry.damage <= 1
    && 'flickerFrame' in entry && Number.isInteger(entry.flickerFrame)
    && 'brokenAt' in entry && (entry.brokenAt === null || (Number.isInteger(entry.brokenAt) && entry.damage === 1));
  if (!Array.isArray(lamps) || lamps.length !== FLOODLIGHT_LENSES.length || !lamps.every(isLamp)) {
    throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: lamps ${JSON.stringify(lamps)}`);
  }
  const savedLamps: readonly SavedLamp[] = lamps;
  const broken = savedLamps.flatMap((lamp) => (lamp.brokenAt === null ? [] : [lamp.lampId]));
  const recent = 'lampSmashes' in value ? value.lampSmashes : undefined;
  const isSmash = (entry: unknown) => typeof entry === 'object' && entry !== null && hasKeys(entry, ['lampId', 'at', 'frame'])
    && 'lampId' in entry && broken.some((id) => id === entry.lampId)
    && 'frame' in entry && Number.isInteger(entry.frame) && 'at' in entry && isPoint(entry.at);
  if (!Array.isArray(recent) || !recent.every(isSmash)) {
    throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: lamp smashes ${JSON.stringify(recent)}`);
  }
  const until = 'lightsOutUntil' in value ? value.lightsOutUntil : undefined;
  // Lights out holds only while all four lamps are out. It ends on time, also when a lamp cannot come back yet.
  if (!(until === null || (Number.isInteger(until) && broken.length === savedLamps.length))) {
    throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: lights out ${JSON.stringify(until)}`);
  }
  const relit = 'relitFrame' in value ? value.relitFrame : undefined;
  if (!Number.isInteger(relit)) throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: relit frame ${JSON.stringify(relit)}`);
  const crates = 'crateBreaks' in value ? value.crateBreaks : undefined;
  const isCrateBreak = (entry: unknown) => typeof entry === 'object' && entry !== null && hasKeys(entry, ['crateId', 'at', 'frame'])
    && 'crateId' in entry && typeof entry.crateId === 'string' && 'at' in entry && isPoint(entry.at) && 'frame' in entry && Number.isInteger(entry.frame);
  if (!Array.isArray(crates) || !crates.every(isCrateBreak)) throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: crate breaks ${JSON.stringify(crates)}`);
}

/** Checks decoded impacts: a body id, two yard materials, a point, a speed, and a frame. */
export function assertImpacts(impacts: unknown): void {
  const isImpact = (entry: unknown) => typeof entry === 'object' && entry !== null
    && hasKeys(entry, ['bodyId', 'materials', 'at', 'speed', 'frame'])
    && 'bodyId' in entry && typeof entry.bodyId === 'string'
    && 'materials' in entry && Array.isArray(entry.materials) && entry.materials.length === 2 && entry.materials.every(isYardMaterial)
    && 'at' in entry && isPoint(entry.at)
    && 'speed' in entry && isFiniteNumber(entry.speed) && entry.speed >= 0
    && 'frame' in entry && Number.isInteger(entry.frame);
  if (!Array.isArray(impacts) || !impacts.every(isImpact)) {
    throw new Error(`WRECK_YARD_STATE_BYTES_INVALID: impacts ${JSON.stringify(impacts)}`);
  }
}

function assertPlayerSeatFields(players: unknown): void {
  if (!Array.isArray(players) || players.length < 1 || players.length > MAX_PLAYERS
    || !players.every((player: unknown, slot: number) => typeof player === 'object' && player !== null
      && 'slot' in player && player.slot === slot && 'active' in player && typeof player.active === 'boolean'
      && 'controlEpoch' in player && (player.controlEpoch === null
        || (typeof player.controlEpoch === 'number' && Number.isSafeInteger(player.controlEpoch) && player.controlEpoch >= 0)))) {
    throw new Error('WRECK_YARD_STATE_BYTES_INVALID: player seats');
  }
}

function assertPaintMarks(paint: unknown, playerCount: number): void {
  if (paint === undefined) return;
  const isMark = (mark: unknown) => typeof mark === 'object' && mark !== null
    && (hasKeys(mark, ['position', 'normal', 'slot'])
      || (hasKeys(mark, ['position', 'normal', 'slot', 'bodyId'])
        && 'bodyId' in mark && typeof mark.bodyId === 'string' && mark.bodyId.length > 0))
    && 'position' in mark && isPoint(mark.position)
    && 'normal' in mark && isPoint(mark.normal)
    && Math.abs(Math.hypot(...mark.normal) - 1) < 1e-4
    && 'slot' in mark && typeof mark.slot === 'number' && Number.isInteger(mark.slot)
    && mark.slot >= 0 && mark.slot < playerCount;
  if (!Array.isArray(paint) || paint.length > MAX_PAINT_MARKS || !paint.every(isMark)) {
    throw new Error('WRECK_YARD_STATE_BYTES_INVALID: paint marks');
  }
}

/** Check the saved equipment state before it enters the simulation. */
function assertRoadFields(contraptions: unknown): void {
  const road = typeof contraptions === 'object' && contraptions !== null && 'roadCourse' in contraptions ? contraptions.roadCourse : undefined;
  if (typeof road !== 'object' || road === null || !hasKeys(road, ['slots', 'worker', 'resetFrame'])
    || !('slots' in road) || !Array.isArray(road.slots) || road.slots.length !== ROAD.slots.length
    || !road.slots.every((id: unknown) => id === null || typeof id === 'string')
    || !('resetFrame' in road) || !Number.isSafeInteger(road.resetFrame)
    || !('worker' in road) || typeof road.worker !== 'object' || road.worker === null) {
    throw new Error('WRECK_YARD_STATE_BYTES_INVALID: road course');
  }
  const worker = road.worker;
  if (!hasKeys(worker, ['agent', 'job']) || !('agent' in worker) || typeof worker.agent !== 'object' || worker.agent === null
    || !('job' in worker)) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: road worker');
  const agent = worker.agent;
  if (!('state' in agent) || !ROAD_WORKER_FSM.states.some((state) => state.id === agent.state)
    || !('transitionsTaken' in agent) || !Number.isSafeInteger(agent.transitionsTaken)
    || Number(agent.transitionsTaken) < 0 || !('actionLog' in agent) || !Array.isArray(agent.actionLog)
    || agent.actionLog.length !== 0) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: road worker');
  const job = worker.job;
  if (job !== null && (typeof job !== 'object' || !hasKeys(job, ['slot', 'bodyId', 'leg'])
    || !('slot' in job) || typeof job.slot !== 'number' || !Number.isInteger(job.slot) || job.slot < 0 || job.slot >= ROAD.slots.length
    || !('bodyId' in job) || typeof job.bodyId !== 'string' || !('leg' in job) || (job.leg !== 'lane' && job.leg !== 'slot'))) {
    throw new Error('WRECK_YARD_STATE_BYTES_INVALID: road delivery');
  }
  const delivering = agent.state === 'collect' || agent.state === 'deliver';
  if (delivering !== (job !== null)) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: road worker phase');
}

export const yardGameCodec = {
  kind: 'sections',
  maxSections: PHYSICS_CAPACITY.bodies + 2,
  maxSectionBytes: 256 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
  encode(game: YardGameState) {
    const { bodies, bodyIds, ...header } = game;
    return [utf8.encode(canonicalStringify(header)), topologySection(bodyIds), ...bodies.map(bodySection)];
  },
  decode(frame, sections) {
    const [headerBytes, idsBytes, ...parts] = sections;
    if (headerBytes === undefined || idsBytes === undefined) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: sections');
    const header = canonicalParse<GameHeader>(text.decode(headerBytes.copyBytes()));
    if (header.frame !== frame) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: frame');
    const timers = header.splinterTimers;
    if (timers !== undefined && (typeof timers !== 'object' || timers === null || Array.isArray(timers)
      || Object.keys(timers).length > CRATE_PIECE_CAP || !Object.values(timers).every((timer) =>
        Array.isArray(timer) && timer.length === 2 && Number.isSafeInteger(timer[0]) && timer[0] >= 0 && timer[0] <= frame
        && (timer[1] === null || (Number.isSafeInteger(timer[1]) && timer[1] >= timer[0] && timer[1] <= frame))))) {
      throw new Error('WRECK_YARD_STATE_BYTES_INVALID: splinter timers');
    }
    assertPlayerSeatFields(header.players);
    assertPaintMarks(header.paint, header.players.length);
    assertShowcase(header.showcase);
    assertStorageHeights(header.attractions?.storageHeights);
    assertRoadFields(header.contraptions);
    assertLampFields(header.contraptions);
    assertImpacts(header.impacts);
    const bodyIds = canonicalParse<YardGameState['bodyIds']>(text.decode(idsBytes.copyBytes()));
    if (!Array.isArray(bodyIds) || bodyIds.length > PHYSICS_CAPACITY.bodies || !bodyIds.every((entry, index) =>
      Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && typeof entry[1] === 'string'
      && /^[1-9][0-9]{0,19}$/.test(entry[1]) && BigInt(entry[1]) <= 0xffffffffffffffffn
      && (index === 0 || bodyIds[index - 1]![0] < entry[0]))) {
      throw new Error('WRECK_YARD_STATE_BYTES_INVALID: body names');
    }
    const pending = header.attractions.pendingStorageCrates;
    if (pending !== undefined) {
      const liveIds = new Set(bodyIds.map(([name]) => name));
      if (!Array.isArray(pending) || pending.length > STORAGE_CRATE_SPAWNS.length
        || !pending.every((index, position) => {
          if (!Number.isSafeInteger(index) || index < 0 || index >= STORAGE_CRATE_SPAWNS.length
            || (position > 0 && index <= pending[position - 1]!)) return false;
          const id = STORAGE_CRATE_SPAWNS[index]!.body.id;
          return !liveIds.has(id) && !isStorageCrateFused(header.attractions.storageHeights, id);
        })) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: pending storage crates');
    }
    const bodies = parts.map((section) => {
      const bytes = section.copyBytes();
      if (bytes.length < 5) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: body section');
      const end = 4 + new DataView(bytes.buffer).getUint32(0);
      if (end >= bytes.length) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: body header');
      const fields = canonicalParse<BodyFields>(text.decode(bytes.subarray(4, end)));
      assertBodyMaterial(fields);
      assertCrateBodyFields(fields);
      if (fields.collider !== undefined && fields.collider !== 'cylinder') throw new Error('WRECK_YARD_STATE_BYTES_INVALID: collider');
      const { x, y, z } = fields.dims;
      const volume = x * y * z;
      if (![x, y, z].every((axis) => Number.isSafeInteger(axis) && axis > 0) || volume > 1024 * 1024) {
        throw new Error('WRECK_YARD_STATE_BYTES_INVALID: body dimensions');
      }
      const body: YardBody = { ...fields, voxels: decodeVoxelRuns(bytes.subarray(end), volume) };
      return body;
    });
    const pieceIds = new Set<string>();
    for (const body of bodies) {
      if (isCratePiece(body)) pieceIds.add(body.id);
    }
    const pieceOrder = header.cratePieceOrder;
    if (pieceIds.size === 0) {
      if (pieceOrder !== undefined) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: crate piece order');
    } else {
      if (!Array.isArray(pieceOrder) || pieceOrder.length > CRATE_PIECE_CAP || pieceOrder.length !== pieceIds.size) {
        throw new Error('WRECK_YARD_STATE_BYTES_INVALID: crate piece order');
      }
      const seenPieces = new Set<string>();
      for (const id of pieceOrder) {
        if (typeof id !== 'string' || !pieceIds.has(id) || seenPieces.has(id)) {
          throw new Error('WRECK_YARD_STATE_BYTES_INVALID: crate piece order');
        }
        seenPieces.add(id);
      }
    }
    if (timers !== undefined) {
      for (const id of Object.keys(timers)) {
        if (!pieceIds.has(id)) throw new Error('WRECK_YARD_STATE_BYTES_INVALID: splinter timers');
      }
    }
    return Object.freeze({ ...header, bodyIds, bodies });
  },
} satisfies PhysicsInstalledRuntimeAdapter3DOptions<YardGameState, YardInput>['gameCodec'];
