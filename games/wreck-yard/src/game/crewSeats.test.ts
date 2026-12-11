import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseSyncplayFillPolicy } from '@series-inc/rundot-syncplay/node';
import { createSimulatedSyncplayMatch, type SimulatedSyncplayMatch, type SimulatedSyncplayTransport } from '@series-inc/rundot-syncplay/testing';
import type { SyncplayRunnerTransport } from '@series-inc/rundot-syncplay/browser';
import { describe, expect, it } from 'vitest';
import { TICK_RATE } from '../sim/constants';
import { encodeYardInput, NEUTRAL_INPUT } from '../sim/input';
import { yardRoomOptions } from '../sim/session-config';
import { MatchController, type MatchSnapshot } from './match';

const FRAME_MS = 1000 / TICK_RATE;
const EVIDENCE = new URL('../../test-results/seats/', import.meta.url);
const SEAT_POLICY = { recycleVacatedSeats: true, allowHumanClaimBot: false, onHumanLeave: 'empty' as const, initialBotSlots: [] };

function room(): SimulatedSyncplayMatch {
  return createSimulatedSyncplayMatch({ roomConfig: {
    ...yardRoomOptions(4), playerCount: 4, seed: 73, tickRateHz: TICK_RATE,
    hardToleranceTicks: 4, redundancyWindowTicks: 8,
    neutralInput: encodeYardInput(NEUTRAL_INPUT), seatPolicy: SEAT_POLICY,
  } });
}

async function drain() {
  for (let turn = 0; turn < 12; turn++) await Promise.resolve();
}

function fixture(match: SimulatedSyncplayMatch, id: string, occupancy: number | null = 1, metadataCapacity = 4) {
  let raw: SimulatedSyncplayTransport | undefined;
  const transport = async (): Promise<SyncplayRunnerTransport> => {
    raw = match.openTransport(id);
    const extra = {
      ...raw, roomCode: 'SEATED',
    };
    if (occupancy === null) return extra;
    return { ...extra, occupancy: { occupied: occupancy, maxPlayers: metadataCapacity, full: occupancy === metadataCapacity, locked: false } };
  };
  const controller = new MatchController({ createRoomTransport: transport, quickMatchTransport: transport, joinRoomTransport: transport });
  controller.setInput(NEUTRAL_INPUT);
  return { controller, transport: () => { if (!raw) throw new Error('Seat transport is not open.'); return raw; } };
}

type Client = ReturnType<typeof fixture>;
function driver(match: SimulatedSyncplayMatch, clients: Client[]) {
  let now = 0;
  return {
    async pump(ticks: number, authority = true) {
      for (let tick = 0; tick < ticks; tick++) {
        if (authority) match.advance(1); else match.settle(1);
        now += FRAME_MS;
        for (const { controller } of clients) controller.pump(now);
        await drain();
      }
    },
    async start(client: Client, confirm = true) {
      let settled = false;
      const pending = client.controller.start({ kind: 'create' });
      pending.then(() => { settled = true; }, () => { settled = true; });
      for (let tick = 0; tick < 50 && (!settled || (confirm && client.controller.snapshot().status !== 'live')); tick++) await this.pump(1, confirm);
      expect(settled, 'The real SDK runner must complete startup.').toBe(true);
      await pending;
      if (confirm) expect(client.controller.snapshot().status).toBe('live');
    },
  };
}

function observation(client: Client) {
  const snapshot = client.controller.snapshot();
  const render = client.controller.getRender();
  const poses = render ? [...render.poses].sort(([a], [b]) => a.localeCompare(b)) : [];
  return {
    crew: snapshot.crew, status: snapshot.status, localSlot: snapshot.localSlot,
    frame: render?.frame ?? null, avatarSlots: render?.players.length ?? null,
    visibleSlots: render?.players.map(player => player.slot) ?? [],
    poseHash: createHash('sha256').update(JSON.stringify(poses)).digest('hex'),
  };
}
async function evidence(name: string, data: unknown) {
  await mkdir(EVIDENCE, { recursive: true });
  const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
  await writeFile(new URL(`${name}-${stamp}.json`, EVIDENCE), JSON.stringify(data, null, 2));
}

describe('crew seats with the real SDK authority and Yard runtime', () => {
  it('uses transport occupancy until confirmed seat presence is known', async () => {
    const match = room();
    const owner = fixture(match, 'owner');
    const drive = driver(match, [owner]);
    try {
      await drive.start(owner, false);
      const unknownPresence = observation(owner);
      expect(match.room.confirmedThrough).toBe(-1);
      await drive.pump(12);
      const confirmed = observation(owner);
      await evidence('fallback', { unknownPresence, confirmed, authority: match.room.netcodeStats() });
      expect(unknownPresence.crew).toEqual({ occupied: 1, capacity: 4 });
      expect(unknownPresence.visibleSlots).toEqual([unknownPresence.localSlot]);
      expect(confirmed.crew).toEqual({ occupied: 1, capacity: 4 });
      expect(confirmed.avatarSlots).toBe(1);
      expect(confirmed.visibleSlots).toEqual([confirmed.localSlot]);
      expect(confirmed.frame).toBeGreaterThan(0);
    } finally { owner.controller.stop(); }
  });

  it('reports unknown occupancy without a metadata fallback before confirmation', async () => {
    const match = room();
    const owner = fixture(match, 'owner', null);
    const drive = driver(match, [owner]);
    try {
      await drive.start(owner, false);
      const unknownPresence = observation(owner);
      expect(match.room.confirmedThrough).toBe(-1);
      await drive.pump(12);
      const confirmed = observation(owner);
      await evidence('unknown', { unknownPresence, confirmed, authority: match.room.netcodeStats() });
      expect(unknownPresence.crew).toEqual({ occupied: null, capacity: 4 });
      expect(unknownPresence.visibleSlots).toEqual([unknownPresence.localSlot]);
      expect(confirmed.crew).toEqual({ occupied: 1, capacity: 4 });
    } finally { owner.controller.stop(); }
  });

  it('publishes joins, leaves, reused seats, and occupied substituted inputs', async () => {
    const match = room();
    const owner = fixture(match, 'owner');
    const guest = fixture(match, 'guest', 2);
    const newcomer = fixture(match, 'newcomer', 2);
    const drive = driver(match, [owner, guest, newcomer]);
    const publications: { status: MatchSnapshot['status']; crew: MatchSnapshot['crew'] }[] = [];
    const unsubscribe = owner.controller.subscribe(() => {
      const { status, crew } = owner.controller.snapshot();
      publications.push({ status, crew });
    });
    try {
      await drive.start(owner);
      await drive.pump(12);
      const alone = observation(owner);
      await drive.start(guest);
      await drive.pump(14);
      const joined = observation(owner);
      const guestSlot = guest.controller.snapshot().localSlot;
      guest.controller.stop();
      await drive.pump(14);
      const left = observation(owner);
      await drive.start(newcomer);
      await drive.pump(14);
      const reused = observation(owner);
      const newSlot = newcomer.controller.snapshot().localSlot;
      const beforeLoss = match.room.netcodeStats().substitutedTicksBySlot[newSlot] ?? 0;
      newcomer.transport().uplink.lossRate = 1;
      await drive.pump(16);
      const substituted = observation(owner);
      const stats = match.room.netcodeStats();
      const afterLoss = stats.substitutedTicksBySlot[newSlot] ?? 0;
      const tail = match.room.confirmedTail();
      await evidence('membership', {
        seatPolicy: SEAT_POLICY, alone, joined, left, reused, substituted,
        guestSlot, newSlot, beforeLoss, afterLoss, publications, authority: stats,
        confirmedTailHash: createHash('sha256').update(JSON.stringify(tail)).digest('hex'),
        latestConfirmedFrame: tail.at(-1),
        limits: ['Local simulated authority. This does not prove deployed backend seat policy.'],
      });
      expect(alone.crew).toEqual({ occupied: 1, capacity: 4 });
      expect(alone.visibleSlots).toEqual([0]);
      expect(joined.crew).toEqual({ occupied: 2, capacity: 4 });
      expect(joined.visibleSlots).toEqual([0, guestSlot]);
      expect(left.crew).toEqual({ occupied: 1, capacity: 4 });
      expect(left.visibleSlots).toEqual([0]);
      expect(newSlot).toBe(guestSlot);
      expect(reused.crew).toEqual({ occupied: 2, capacity: 4 });
      expect(reused.visibleSlots).toEqual([0, newSlot]);
      expect(afterLoss).toBeGreaterThan(beforeLoss);
      expect(stats.occupiedSlots).toEqual([0, newSlot]);
      expect(tail.at(-1)?.substitutedSlots).toContain(newSlot);
      expect(substituted.crew).toEqual({ occupied: 2, capacity: 4 });
      expect(substituted.visibleSlots).toEqual([0, newSlot]);
      expect(publications.some((entry) => entry.status === 'live' && entry.crew?.occupied === 2)).toBe(true);
      const occupiedSequence = publications.filter((entry) => entry.status === 'live').map((entry) => entry.crew?.occupied);
      const firstTwo = occupiedSequence.indexOf(2);
      expect(firstTwo).toBeGreaterThanOrEqual(0);
      expect(occupiedSequence.slice(firstTwo + 1)).toContain(1);
    } finally {
      unsubscribe();
      for (const client of [newcomer, guest, owner]) client.controller.stop();
    }
  });

  it('publishes a sparse roster change with equal occupancy and preserves a nonzero local slot', async () => {
    const match = room();
    const owner = fixture(match, 'owner');
    const first = fixture(match, 'first', 2);
    const second = fixture(match, 'second', 2);
    const drive = driver(match, [owner, first, second]);
    const publications: { occupied: number | null; slots: readonly number[] }[] = [];
    const unsubscribe = owner.controller.subscribe(() => {
      publications.push({ occupied: owner.controller.snapshot().crew.occupied,
        slots: owner.controller.getRender()?.players.map(player => player.slot) ?? [] });
    });
    try {
      await drive.start(owner);
      await drive.start(first);
      await drive.pump(14);
      expect(first.controller.snapshot().localSlot).toBe(1);
      expect(observation(owner).visibleSlots).toEqual([0, 1]);
      publications.length = 0;
      // Join slot 2 without advancing authority time or pumping the observer.
      await driver(match, [second]).start(second, false);
      expect(second.controller.snapshot().localSlot).toBe(2);
      first.controller.stop();
      await drive.pump(20);
      expect(observation(owner).crew).toEqual({ occupied: 2, capacity: 4 });
      expect(observation(owner).visibleSlots).toEqual([0, 2]);
      expect(observation(second).visibleSlots).toEqual([0, 2]);
      expect(publications.some(entry => entry.occupied === 2 && entry.slots.join(',') === '0,2')).toBe(true);
      owner.controller.stop();
      await drive.pump(16);
      const alone = observation(second);
      expect(alone.localSlot).toBe(2);
      expect(alone.crew).toEqual({ occupied: 1, capacity: 4 });
      expect(alone.visibleSlots).toEqual([2]);
    } finally {
      unsubscribe();
      for (const client of [second, first, owner]) client.controller.stop();
    }
  });

  it('uses confirmed engine capacity when room metadata reports one seat', async () => {
    const match = room();
    const owner = fixture(match, 'owner', 1, 1);
    const drive = driver(match, [owner]);
    try {
      await drive.start(owner);
      await drive.pump(12);
      const confirmed = observation(owner);
      await evidence('capacity-metadata-gap', {
        transportMetadata: { occupied: 1, maxPlayers: 1 },
        confirmed, authorityCapacity: match.room.playerCount,
        authority: match.room.netcodeStats(),
        limit: 'This reproduces the local acknowledgement metadata gap. It does not change SDK or room capacity.',
      });
      expect(match.room.playerCount).toBe(4);
      expect(confirmed.avatarSlots).toBe(1);
      expect(confirmed.status).toBe('live');
      expect(confirmed.crew).toEqual({ occupied: 1, capacity: 4 });
    } finally { owner.controller.stop(); }
  });

  it('clears network crew on stop and reports one offline player after restart', async () => {
    const match = room();
    const owner = fixture(match, 'owner');
    const drive = driver(match, [owner]);
    try {
      await drive.start(owner);
      await drive.pump(12);
      const networked = observation(owner);
      owner.controller.stop();
      const stopped = observation(owner);
      await owner.controller.start({ kind: 'solo' });
      for (let tick = 0; tick < 4; tick++) owner.controller.pump(tick * FRAME_MS);
      const solo = observation(owner);
      await evidence('solo-reset', { networked, stopped, solo });
      expect(networked.crew).toEqual({ occupied: 1, capacity: 4 });
      expect(stopped.crew).toEqual({ occupied: null, capacity: 4 });
      expect(solo.crew).toEqual({ occupied: 1, capacity: 1 });
      expect(solo.avatarSlots).toBe(1);
    } finally { owner.controller.stop(); }
  });

  it('rundot/rooms.config.json configures fillPolicy.seats to hold vacated seats for 180s before recycling', async () => {
    const raw = JSON.parse(await readFile(new URL('../../rundot/rooms.config.json', import.meta.url), 'utf8')) as {
      rooms: Array<Record<string, unknown>>;
    };
    const deterministicRoom = raw.rooms.find((entry) => entry.type === 'deterministic');
    expect(deterministicRoom).toBeDefined();
    const parsed = parseSyncplayFillPolicy({
      room: deterministicRoom!,
      tickRateHz: TICK_RATE,
      removedKeys: 'refuse',
    });
    expect(parsed.directory).toBe('private');
    expect(parsed.admission).toBe('direct');
    expect(parsed.queue).toBe('pair');
    expect(parsed.start).toEqual({ kind: 'immediate' });
    expect(parsed.seatPolicy).toEqual({
      ...SEAT_POLICY,
      seatHoldTicks: 180 * TICK_RATE,
    });
  });

  it('lets a departed player rejoin within holdSeconds even after a newcomer joins', async () => {
    const heldPolicy = { ...SEAT_POLICY, seatHoldTicks: 180 * TICK_RATE };
    const match = createSimulatedSyncplayMatch({ roomConfig: {
      ...yardRoomOptions(4), playerCount: 4, seed: 73, tickRateHz: TICK_RATE,
      hardToleranceTicks: 4, redundancyWindowTicks: 8,
      neutralInput: encodeYardInput(NEUTRAL_INPUT), seatPolicy: heldPolicy,
    } });
    const owner = fixture(match, 'owner');
    const guest = fixture(match, 'guest', 2);
    const newcomer = fixture(match, 'newcomer', 2);
    const drive = driver(match, [owner, guest, newcomer]);
    try {
      await drive.start(owner);
      await drive.start(guest);
      await drive.pump(12);
      const guestSlot = guest.controller.snapshot().localSlot;
      expect(guestSlot).toBe(1);

      // Guest leaves intentionally; newcomer joins during the hold window and takes an untouched slot.
      guest.controller.stop();
      await drive.pump(12);
      await drive.start(newcomer);
      await drive.pump(12);
      expect(newcomer.controller.snapshot().localSlot).toBe(2);

      // Guest rejoins the same room within holdSeconds and reclaims their held seat instead of getting seat-reassigned.
      await drive.start(guest);
      await drive.pump(12);
      expect(guest.controller.snapshot().status).toBe('live');
      expect(guest.controller.snapshot().localSlot).toBe(guestSlot);
      expect(observation(owner).visibleSlots).toEqual([0, 1, 2]);
    } finally {
      for (const client of [newcomer, guest, owner]) client.controller.stop();
    }
  });
});
