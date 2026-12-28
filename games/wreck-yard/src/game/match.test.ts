import { createSimulatedSyncplayMatch } from '@series-inc/rundot-syncplay/testing';
import {
  SyncplayError,
  type SyncplayRunnerTransport,
  type SyncplayRunnerVisibilitySource,
} from '@series-inc/rundot-syncplay/browser';
import { describe, expect, it, vi } from 'vitest';
import { perfRecorder } from '../perf/recorder';
import { TICK_RATE } from '../sim/constants';
import { encodeYardInput, NEUTRAL_INPUT, TOOL } from '../sim/input';
import { yardRoomOptions } from '../sim/session-config';
import * as yardStep from '../sim/step';
import {
  formatMatchError,
  isIdleDisconnectError,
  isRoomExpiredError,
  MatchController,
  resolveRetryRequest,
  SOLO_HIDDEN_SUSPEND_MS,
  type MatchDeps,
} from './match';

function createVisibility(initial = true): SyncplayRunnerVisibilitySource & { setVisible(next: boolean): void } {
  let visible = initial;
  const listeners = new Set<(next: boolean) => void>();
  return {
    isVisible: () => visible,
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => { listeners.delete(onChange); };
    },
    setVisible(next: boolean) {
      if (visible === next) return;
      visible = next;
      for (const listener of listeners) listener(visible);
    },
  };
}

function deps(overrides: Partial<MatchDeps> = {}): MatchDeps {
  return {
    createRoomTransport: async () => { throw new Error('no transport in test'); },
    quickMatchTransport: async () => { throw new Error('no transport in test'); },
    joinRoomTransport: async () => { throw new Error('no transport in test'); },
    ...overrides,
  };
}

describe('MatchController', () => {
  it('starts solo play live on slot 0 and advances with wall-clock pumps', async () => {
    const controller = new MatchController(deps());
    await controller.start({ kind: 'solo' });
    expect(controller.snapshot().status).toBe('live');
    expect(controller.snapshot().localSlot).toBe(0);
    controller.setInput({ ...NEUTRAL_INPUT, tool: TOOL.hand });
    for (let i = 0; i <= 30; i += 1) controller.pump(i * 33.4);
    expect(controller.snapshot().render?.frame ?? 0).toBeGreaterThanOrEqual(28);
    controller.stop();
    expect(controller.snapshot().status).toBe('idle');
  });

  it('keeps simulation time when display frames take 50 milliseconds', async () => {
    const controller = new MatchController(deps());
    await controller.start({ kind: 'solo' });
    // A fixed clock makes every step read as light, so a slow test machine does not turn on the heavy-step limit.
    const lightClock = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      controller.setInput(NEUTRAL_INPUT);
      for (let i = 0; i <= 20; i++) controller.pump(i * 50);
      expect(controller.snapshot().render?.frame ?? 0).toBeGreaterThanOrEqual(28);
    } finally {
      lightClock.mockRestore();
      controller.stop();
    }
  });

  it('shows a failed step as an error status, and rethrows it', async () => {
    const controller = new MatchController(deps());
    await controller.start({ kind: 'solo' });
    const step = vi.spyOn(yardStep, 'stepYard').mockImplementation(() => {
      throw new Error('WRECK_YARD_TEST_STEP_FAILED');
    });
    try {
      expect(() => {
        for (let i = 0; i <= 3; i += 1) controller.pump(i * 34);
      }).toThrow();
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().error).toContain('WRECK_YARD_TEST_STEP_FAILED');
    } finally {
      step.mockRestore();
      controller.stop();
    }
  });

  it('holds a paused solo match still, and resumes with no burst of frames', async () => {
    const controller = new MatchController(deps());
    await controller.start({ kind: 'solo' });
    try {
      controller.setInput(NEUTRAL_INPUT);
      for (let i = 0; i <= 10; i += 1) controller.pump(i * 33.4);
      const before = controller.snapshot().render!.frame;
      controller.setPaused(true);
      expect(controller.isPaused()).toBe(true);
      for (let i = 11; i <= 100; i += 1) controller.pump(i * 33.4);
      expect(controller.snapshot().render!.frame).toBe(before);
      controller.setPaused(false);
      // Three seconds passed while paused; the first pump after resume must not catch up.
      controller.pump(101 * 33.4);
      controller.pump(102 * 33.4);
      expect(controller.snapshot().render!.frame - before).toBeLessThanOrEqual(1);
    } finally { controller.stop(); }
  });

  it('clears the pause on a new start, and never pauses a room', async () => {
    const controller = new MatchController(deps({ joinRoomTransport: () => new Promise(() => { /* never connects */ }) }));
    await controller.start({ kind: 'solo' });
    controller.setPaused(true);
    await controller.start({ kind: 'solo' });
    expect(controller.isPaused()).toBe(false);
    void controller.start({ kind: 'join', code: 'ROOM' });
    controller.setPaused(true);
    expect(controller.isPaused()).toBe(false);
    controller.stop();
  });

  it('surfaces a rejected transport as an error with the message', async () => {
    const controller = new MatchController(deps({ createRoomTransport: async () => { throw new Error('room rejected'); } }));
    await controller.start({ kind: 'create' });
    expect(controller.snapshot().status).toBe('error');
    expect(controller.snapshot().error).toBe('room rejected');
    expect(controller.snapshot().errorDetails?.isServerError).toBe(true);
    expect(controller.snapshot().errorDetails?.title).toBe('Multiplayer Connection Failed');
  });

  it('surfaces runner start-aborted errors with helpful multiplayer server details', async () => {
    const abortErr = new Error('Runner start was aborted. Start the runner again when the required resources are available.');
    Object.assign(abortErr, { code: 'runner.start-aborted' });
    const controller = new MatchController(deps({ quickMatchTransport: async () => { throw abortErr; } }));
    await controller.start({ kind: 'quick' });
    expect(controller.snapshot().status).toBe('error');
    expect(controller.snapshot().error).toContain('Runner start was aborted');
    expect(controller.snapshot().errorDetails?.isServerError).toBe(true);
    expect(controller.snapshot().errorDetails?.title).toBe('Multiplayer Server Unavailable');
    expect(controller.snapshot().errorDetails?.message).toContain('retry or create a new room');
  });

  it('allows dismissing errors and resets state to idle', async () => {
    const controller = new MatchController(deps({ createRoomTransport: async () => { throw new Error('room rejected'); } }));
    await controller.start({ kind: 'create' });
    expect(controller.snapshot().status).toBe('error');
    controller.dismissError();
    expect(controller.snapshot().status).toBe('idle');
    expect(controller.snapshot().error).toBeNull();
    expect(controller.snapshot().errorDetails).toBeNull();
  });

  it('does not let an aborted earlier start overwrite a newer start', async () => {
    let rejectFirst!: () => void;
    const controller = new MatchController(deps({
      quickMatchTransport: () => new Promise((_, reject) => {
        rejectFirst = () => reject(new Error('Runner start was aborted.'));
      }),
    }));

    const first = controller.start({ kind: 'quick' });
    const second = controller.start({ kind: 'solo' });
    rejectFirst();
    await Promise.all([first, second]);

    expect(controller.snapshot().status).toBe('live');
    expect(controller.snapshot().error).toBeNull();
    controller.stop();
  });

  it('switches matches without publishing an idle state', async () => {
    const controller = new MatchController(deps());
    await controller.start({ kind: 'solo' });
    const statuses: ReturnType<MatchController['snapshot']>['status'][] = [];
    const unsubscribe = controller.subscribe(() => statuses.push(controller.snapshot().status));
    try {
      await controller.start({ kind: 'solo' });
      expect(statuses[0]).toBe('connecting');
      expect(statuses.at(-1)).toBe('live');
      expect(statuses).not.toContain('idle');
    } finally {
      unsubscribe();
      controller.stop();
    }
  });

  it('stays live across multi-tick authority bursts instead of bouncing back to connecting', async () => {
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 73,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    let reconnectingHandler: (() => void) | undefined;
    const transport = async (): Promise<SyncplayRunnerTransport> => {
      const raw = match.openTransport('owner');
      return {
        ...raw,
        roomCode: 'STABLE',
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
        onConnectionEvent: (handler) => {
          reconnectingHandler = () => handler({ kind: 'reconnecting' });
        },
      };
    };
    const controller = new MatchController(deps({ createRoomTransport: transport }));
    try {
      const pending = controller.start({ kind: 'create' });
      let now = 0;
      for (let i = 0; i < 10; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
      await pending;
      expect(controller.snapshot().status).toBe('live');

      perfRecorder.start();
      // Simulate a frame hiccup / transport reconnect catch-up where the runner enters 'syncing'.
      reconnectingHandler?.();
      expect(controller.snapshot().status).toBe('live');
      match.advance(8);
      now += 1000 / TICK_RATE;
      controller.pump(now);
      expect(controller.snapshot().status).toBe('live');
      const { counterSummary } = perfRecorder.export();
      expect(counterSummary['syncplay.confirmationMs']?.max).toBeGreaterThan(0);
      expect(counterSummary['syncplay.rollbacks']).toBeUndefined();
      expect(counterSummary['syncplay.backlogTicks']).toBeDefined();
    } finally {
      perfRecorder.clear();
      controller.stop();
    }
  });

  it('smoothly rejoins the same room when a live session ends with transport.room-closed', async () => {
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 81,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    let disconnect!: () => void;
    let clientSeq = 0;
    const open = (code: string): SyncplayRunnerTransport => {
      const raw = match.openTransport(`p-${clientSeq += 1}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
        onConnectionEvent: (handler) => {
          disconnect = () => handler({ kind: 'disconnected', reason: 'lost', detail: 'ended' });
        },
      };
    };
    const joinedCodes: string[] = [];
    const created = vi.fn(async () => open('STAY01'));
    const joined = vi.fn(async (code: string) => {
      joinedCodes.push(code);
      return open(code);
    });
    const controller = new MatchController(deps({
      createRoomTransport: created,
      joinRoomTransport: joined,
      visibilitySource: createVisibility(true),
    }));
    const statuses: ReturnType<MatchController['snapshot']>['status'][] = [];
    const unsubscribe = controller.subscribe(() => statuses.push(controller.snapshot().status));
    let now = 0;
    const pumpLive = async () => {
      // Rooms apply at most 4 confirmed frames per turn, so a rejoin catches up over more pumps.
      for (let i = 0; i < 30; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const first = controller.start({ kind: 'create' });
      await pumpLive();
      await first;
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('STAY01');

      statuses.length = 0;
      disconnect();
      expect(controller.snapshot().status).toBe('connecting');
      expect(controller.snapshot().reconnecting).toBe(true);
      expect(controller.snapshot().error).toBeNull();

      await pumpLive();
      expect(joinedCodes).toEqual(['STAY01']);
      expect(created).toHaveBeenCalledTimes(1);
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('STAY01');
      expect(controller.snapshot().reconnecting).toBe(false);
      expect(statuses).not.toContain('error');
    } finally {
      unsubscribe();
      controller.stop();
    }
  });

  it('falls back to a fresh room when a created room expired while idle', async () => {
    const makeMatch = (seed: number) => createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    const firstMatch = makeMatch(91);
    const secondMatch = makeMatch(92);
    let activeMatch = firstMatch;
    let disconnect!: () => void;
    let createCalls = 0;
    const created = vi.fn(async (): Promise<SyncplayRunnerTransport> => {
      createCalls += 1;
      const targetMatch = createCalls === 1 ? firstMatch : secondMatch;
      activeMatch = targetMatch;
      const code = createCalls === 1 ? 'OLD001' : 'NEW002';
      const raw = targetMatch.openTransport(`owner-${createCalls}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
        onConnectionEvent: (handler) => {
          disconnect = () => handler({ kind: 'disconnected', reason: 'lost', detail: 'ended' });
        },
      };
    });
    const joined = vi.fn(async () => {
      const cause = Object.assign(new Error('Room not found'), { code: 'ROOM_NOT_FOUND' });
      const wrapped = Object.assign(new Error('Room not found'), { code: 'transport.room-refused', cause });
      throw wrapped;
    });
    const controller = new MatchController(deps({
      createRoomTransport: created,
      joinRoomTransport: joined,
      visibilitySource: createVisibility(true),
    }));
    const statuses: ReturnType<MatchController['snapshot']>['status'][] = [];
    const unsubscribe = controller.subscribe(() => statuses.push(controller.snapshot().status));
    let now = 0;
    const pumpLive = async () => {
      for (let i = 0; i < 20; i += 1) {
        activeMatch.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const start = controller.start({ kind: 'create' });
      await pumpLive();
      await start;
      expect(controller.snapshot().roomCode).toBe('OLD001');

      statuses.length = 0;
      disconnect();
      await pumpLive();

      expect(joined).toHaveBeenCalledWith('OLD001');
      expect(created).toHaveBeenCalledTimes(2);
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('NEW002');
      expect(statuses).not.toContain('error');
    } finally {
      unsubscribe();
      controller.stop();
    }
  });

  it('shows a calm Session Expired While Idle prompt when an explicitly joined friend room expires', async () => {
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 95,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    let disconnect!: () => void;
    let joinCalls = 0;
    const created = vi.fn(async (): Promise<SyncplayRunnerTransport> => {
      throw new Error('should not auto-create when friend room expires');
    });
    const joined = vi.fn(async (code: string): Promise<SyncplayRunnerTransport> => {
      joinCalls += 1;
      if (joinCalls === 1) {
        const raw = match.openTransport('guest-1');
        return {
          ...raw,
          roomCode: code,
          occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
          onConnectionEvent: (handler) => {
            disconnect = () => handler({ kind: 'disconnected', reason: 'lost', detail: 'ended' });
          },
        };
      }
      const cause = Object.assign(new Error('Room has ended'), { code: 'ROOM_ENDED' });
      throw Object.assign(new Error('Room has ended'), { code: 'transport.room-refused', cause });
    });
    const controller = new MatchController(deps({
      createRoomTransport: created,
      joinRoomTransport: joined,
      visibilitySource: createVisibility(true),
    }));
    let now = 0;
    const pump = async () => {
      for (let i = 0; i < 20; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const start = controller.start({ kind: 'join', code: 'FRIEND' });
      await pump();
      await start;
      expect(controller.snapshot().status).toBe('live');

      disconnect();
      await pump();

      expect(created).not.toHaveBeenCalled();
      expect(joined).toHaveBeenCalledTimes(2);
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().errorDetails?.title).toBe('Session Expired While Idle');
      expect(controller.snapshot().errorDetails?.message).toContain('Room FRIEND');
      expect(controller.snapshot().errorDetails?.hideRetry).toBe(true);
    } finally {
      controller.stop();
    }
  });

  it('defers idle rejoin while the tab is hidden and rejoins when visibility returns', async () => {
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 99,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    const visibility = createVisibility(true);
    let disconnect!: () => void;
    let seq = 0;
    const open = (code: string): SyncplayRunnerTransport => {
      const raw = match.openTransport(`vis-${seq += 1}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
        onConnectionEvent: (handler) => {
          disconnect = () => handler({ kind: 'disconnected', reason: 'lost', detail: 'reconnect-exhausted' });
        },
      };
    };
    const joined = vi.fn(async (code: string) => open(code));
    const controller = new MatchController(deps({
      createRoomTransport: async () => open('HIDDEN'),
      joinRoomTransport: joined,
      visibilitySource: visibility,
    }));
    let now = 0;
    const pump = async () => {
      for (let i = 0; i < 20; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const start = controller.start({ kind: 'create' });
      await pump();
      await start;
      expect(controller.snapshot().status).toBe('live');

      // Tab goes backgrounded and reconnect attempts exhaust.
      visibility.setVisible(false);
      disconnect();
      await Promise.resolve();
      await Promise.resolve();
      expect(controller.snapshot().status).toBe('connecting');
      expect(controller.snapshot().reconnecting).toBe(true);
      expect(joined).not.toHaveBeenCalled();

      // Returning to visible triggers smooth rejoin.
      visibility.setVisible(true);
      controller.resumeIfDisconnected();
      await pump();
      expect(joined).toHaveBeenCalledWith('HIDDEN');
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('HIDDEN');

      // Stopping while hidden cancels any queued rejoin.
      visibility.setVisible(false);
      disconnect();
      controller.stop();
      visibility.setVisible(true);
      controller.resumeIfDisconnected();
      await Promise.resolve();
      expect(joined).toHaveBeenCalledTimes(1);
      expect(controller.snapshot().status).toBe('idle');
    } finally {
      controller.stop();
    }
  });

  it('formats idle disconnect codes cleanly and recognizes nested room-expired causes', () => {
    const closed = Object.assign(new Error('SYNCPLAY_TRANSPORT_DISCONNECTED'), { code: 'transport.room-closed' });
    expect(formatMatchError(closed, { roomCode: 'ABC123' }).details.title).toBe('Session Expired While Idle');

    const exhausted = Object.assign(new Error('SYNCPLAY_TRANSPORT_DISCONNECTED'), { code: 'transport.reconnect-exhausted' });
    expect(formatMatchError(exhausted, { roomCode: 'ABC123' }).details.title).toBe('Session Expired While Idle');

    const overflow = Object.assign(new Error('Confirmed frame queue exceeded 16384 unapplied frames'), {
      code: 'client.confirmed-queue-overflow',
    });
    expect(isIdleDisconnectError(overflow)).toBe(true);
    const formattedOverflow = formatMatchError(overflow, { roomCode: 'DVLZGA' });
    expect(formattedOverflow.details.title).toBe('Session Expired While Idle');
    expect(formattedOverflow.details.message).toContain('too far behind while idle');

    const startupOverflow = formatMatchError(overflow, { roomCode: 'DVLZGA', openingRoom: true });
    expect(startupOverflow.details.title).toBe('Could Not Catch Up');
    expect(startupOverflow.details.message).not.toContain('while idle');
    expect(startupOverflow.details.message).not.toContain('rejoin');
    expect(startupOverflow.details.retryRoomCode).toBeUndefined();

    const replacementOverflow = formatMatchError(overflow, { roomCode: 'DVLZGA', openingRoom: true, creatingReplacementRoom: true });
    expect(replacementOverflow.details.title).toBe('Could Not Catch Up');
    expect(replacementOverflow.details.retryCreate).toBe(true);
    expect(resolveRetryRequest({ kind: 'quick' }, replacementOverflow.details)).toEqual({ kind: 'create' });

    const nestedNotFound = Object.assign(new Error('Room not found'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('Room not found'), { code: 'ROOM_NOT_FOUND' }),
    });
    expect(isRoomExpiredError(nestedNotFound)).toBe(true);
    expect(isRoomExpiredError(new Error('network offline'))).toBe(false);
  });

  it('offers a mistyped room code again instead of a network failure', () => {
    // The room server's text, as the transport rejects with it (no nested code).
    const refused = Object.assign(new Error('Room not found with code: LNAS5P'), { code: 'transport.room-refused' });
    expect(isRoomExpiredError(refused)).toBe(true);

    const joining = formatMatchError(refused, { roomCode: 'LNAS5P', openingRoom: true, joiningByCode: true });
    expect(joining.details).toMatchObject({
      title: 'Room Not Found',
      kind: 'room-not-found',
      roomCode: 'LNAS5P',
      hideRetry: true,
      isServerError: false,
    });
    expect(joining.details.message).toContain('LNAS5P');

    // A new room that cannot open stays a connection failure.
    expect(formatMatchError(refused, { roomCode: 'LNAS5P', openingRoom: true }).details.title).toBe('Multiplayer Connection Failed');

    // Room-full refusal explains capacity, keeps Retry targeting that exact room code, and emphasizes New room.
    const full = Object.assign(new Error('Room is full'), { code: 'transport.room-refused' });
    const fullFormatted = formatMatchError(full, { roomCode: 'LNAS5T', openingRoom: true, joiningByCode: true });
    expect(fullFormatted.details).toMatchObject({
      title: 'Room Is Full',
      kind: 'room-full',
      roomCode: 'LNAS5T',
      retryRoomCode: 'LNAS5T',
      isServerError: false,
    });
    expect(fullFormatted.details.message).toContain('LNAS5T');
    expect(fullFormatted.details.message).toContain('4/4');
    expect(fullFormatted.details.hideRetry).toBeUndefined();
    expect(resolveRetryRequest({ kind: 'create' }, fullFormatted.details)).toEqual({ kind: 'join', code: 'LNAS5T', fallbackToCreate: true });
    expect(resolveRetryRequest({ kind: 'quick' }, fullFormatted.details)).toEqual({ kind: 'join', code: 'LNAS5T', fallbackToCreate: true });
    expect(resolveRetryRequest({ kind: 'join', code: 'LNAS5T', fallbackToCreate: true }, fullFormatted.details)).toEqual({ kind: 'join', code: 'LNAS5T', fallbackToCreate: true });
    expect(resolveRetryRequest({ kind: 'join', code: 'LNAS5T' }, fullFormatted.details)).toEqual({ kind: 'join', code: 'LNAS5T' });
    const noRoomErr = formatMatchError(new Error('create timeout'), { roomCode: null, openingRoom: true });
    expect(resolveRetryRequest({ kind: 'join', code: 'CR0001', fallbackToCreate: true }, noRoomErr.details)).toEqual({ kind: 'create' });

    const seatUnavailable = Object.assign(new Error('transport refused'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('No seat available'), { code: 'seat-unavailable' }),
    });
    expect(formatMatchError(seatUnavailable, { roomCode: 'LNAS5T', openingRoom: true, joiningByCode: true }).details.title).toBe('Room Is Full');

    // Permanent seat reassignment (even when wrapped with host code ROOM_FULL) must NOT claim 4/4 or offer Retry.
    const reassignedWithRoomFull = Object.assign(new Error('Room room-1 refused the join (seat-reassigned)'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('Room room-1 refused the join (seat-reassigned)'), { code: 'ROOM_FULL' }),
    });
    const reassignedFormatted = formatMatchError(reassignedWithRoomFull, { roomCode: 'LNAS5T', openingRoom: true, joiningByCode: true });
    expect(reassignedFormatted.details).toMatchObject({
      title: 'Seat Reassigned',
      roomCode: 'LNAS5T',
      isServerError: false,
      hideRetry: true,
    });
    expect(reassignedFormatted.details.kind).toBeUndefined();
    expect(reassignedFormatted.details.retryRoomCode).toBeUndefined();

    const evacuated = Object.assign(new Error('Slot has been evacuated'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('E_PARTICIPANT_EVACUATED'), { code: 'E_PARTICIPANT_EVACUATED' }),
    });
    expect(formatMatchError(evacuated, { roomCode: 'LNAS5T' }).details).toMatchObject({
      title: 'Seat Reassigned',
      isServerError: false,
      hideRetry: true,
    });

    // seat_lost (even when host sends ROOM_ENDED) means the player's seat expired while the room may still be open -> Retry joins that code.
    const seatLost = Object.assign(new Error('Room room-1 has no seat for this player (seat_lost)'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('Room room-1 has no seat for this player (seat_lost)'), { code: 'ROOM_ENDED' }),
    });
    expect(isRoomExpiredError(seatLost)).toBe(false);
    const seatLostFormatted = formatMatchError(seatLost, { roomCode: 'LNAS5T' });
    expect(seatLostFormatted.details).toMatchObject({
      title: 'Seat Expired',
      roomCode: 'LNAS5T',
      retryRoomCode: 'LNAS5T',
      isServerError: false,
    });
    expect(seatLostFormatted.details.hideRetry).toBeUndefined();
    expect(resolveRetryRequest({ kind: 'create' }, seatLostFormatted.details)).toEqual({ kind: 'join', code: 'LNAS5T', fallbackToCreate: true });

    // Host ROOM_ENDED with "has no seat for this player (gone)" means the room actually ended -> Room Closed (hideRetry), NOT Seat Expired.
    const roomGone = Object.assign(new Error('Room room-1 has no seat for this player (gone)'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('Room room-1 has no seat for this player (gone)'), { code: 'ROOM_ENDED', reason: 'gone' }),
    });
    expect(isRoomExpiredError(roomGone)).toBe(true);
    const roomGoneFormatted = formatMatchError(roomGone, { roomCode: 'LNAS5T', openingRoom: true, joiningByCode: true });
    expect(roomGoneFormatted.details).toMatchObject({
      title: 'Room Closed',
      roomCode: 'LNAS5T',
      isServerError: false,
      hideRetry: true,
    });
    expect(roomGoneFormatted.details.retryRoomCode).toBeUndefined();

    // Temporary history-unavailable refusal (even when host sends ROOM_CLOSING) keeps Retry targeting that code.
    const historyUnavailable = Object.assign(new Error('Room room-1 refused the join (history-unavailable)'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('Room room-1 refused the join (history-unavailable)'), { code: 'ROOM_CLOSING' }),
    });
    expect(isRoomExpiredError(historyUnavailable)).toBe(false);
    const historyFormatted = formatMatchError(historyUnavailable, { roomCode: 'LNAS5T', openingRoom: true, joiningByCode: true });
    expect(historyFormatted.details).toMatchObject({
      title: 'Room Catch-Up Unavailable',
      roomCode: 'LNAS5T',
      retryRoomCode: 'LNAS5T',
      isServerError: false,
    });
    expect(historyFormatted.details.hideRetry).toBeUndefined();

    const locked = Object.assign(new Error('Room is locked'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('Room is locked'), { code: 'ROOM_LOCKED' }),
    });
    expect(formatMatchError(locked, { roomCode: 'LNAS5T', openingRoom: true, joiningByCode: true }).details).toMatchObject({
      title: 'Room Is Locked',
      roomCode: 'LNAS5T',
      isServerError: false,
      hideRetry: true,
    });

    // A room that genuinely ended or is shutting down is not a mistyped code, and clearly states the room closed.
    for (const endedCode of ['ROOM_ENDED', 'ROOM_CLOSING']) {
      const ended = Object.assign(new Error('transport refused'), {
        code: 'transport.room-refused',
        cause: Object.assign(new Error(endedCode), { code: endedCode }),
      });
      const formatted = formatMatchError(ended, { roomCode: 'LNAS5T', openingRoom: true, joiningByCode: true });
      expect(formatted.details).toMatchObject({
        title: 'Room Closed',
        roomCode: 'LNAS5T',
        isServerError: false,
        hideRetry: true,
      });
      expect(formatted.details.kind).toBeUndefined();
    }
  });

  it('keeps a hidden multiplayer tab connected for Syncplay in-place resync without dropping its seat', async () => {
    vi.useFakeTimers();
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 101,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    const peerVisibility = createVisibility(true);
    const visibility = createVisibility(true);
    let seq = 0;
    const open = (code: string): SyncplayRunnerTransport => {
      const raw = match.openTransport(`mp-vis-${seq += 1}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 2, maxPlayers: 4, full: false, locked: false },
      };
    };
    const peerController = new MatchController(deps({
      joinRoomTransport: async (code) => open(code),
      visibilitySource: peerVisibility,
    }));
    const joined = vi.fn(async (code: string) => open(code));
    const controller = new MatchController(deps({
      createRoomTransport: async () => open('CREW22'),
      joinRoomTransport: joined,
      visibilitySource: visibility,
    }));
    let now = 0;
    const pumpBoth = async (ticks = 25) => {
      for (let i = 0; i < ticks; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        peerController.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const startA = controller.start({ kind: 'create' });
      await pumpBoth();
      await startA;
      const startB = peerController.start({ kind: 'join', code: 'CREW22' });
      await pumpBoth();
      await startB;
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().crew.occupied).toBe(2);

      // Multiplayer rooms stay connected past SOLO_HIDDEN_SUSPEND_MS and rely on Syncplay's
      // built-in hidden-tab quorum relief and in-place snapshot resync.
      visibility.setVisible(false);
      vi.advanceTimersByTime(SOLO_HIDDEN_SUSPEND_MS * 2);
      match.advance(1);
      expect(controller.snapshot().status).toBe('live');
      expect(joined).not.toHaveBeenCalled();

      visibility.setVisible(true);
      await pumpBoth(20);
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('CREW22');
      expect(joined).not.toHaveBeenCalled();
    } finally {
      peerController.stop();
      controller.stop();
      vi.useRealTimers();
    }
  });

  it('suspends a hidden solo-occupied room after SOLO_HIDDEN_SUSPEND_MS via Syncplay backgroundPolicy and rejoins on return', async () => {
    vi.useFakeTimers();
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 102,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    const visibility = createVisibility(true);
    let seq = 0;
    const open = (code: string): SyncplayRunnerTransport => {
      const raw = match.openTransport(`solo-room-${seq += 1}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
      };
    };
    const joined = vi.fn(async (code: string) => open(code));
    const controller = new MatchController(deps({
      createRoomTransport: async () => open('ALONE1'),
      joinRoomTransport: joined,
      visibilitySource: visibility,
    }));
    let now = 0;
    const pump = async () => {
      for (let i = 0; i < 20; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const start = controller.start({ kind: 'create' });
      await pump();
      await start;
      expect(controller.snapshot().status).toBe('live');
      const frozenRender = controller.snapshot().render;

      // Brief Alt-Tab keeps the solo room live.
      visibility.setVisible(false);
      vi.advanceTimersByTime(SOLO_HIDDEN_SUSPEND_MS - 5_000);
      match.advance(1);
      expect(controller.snapshot().status).toBe('live');

      // Crossing SOLO_HIDDEN_SUSPEND_MS suspends cleanly while preserving the frozen frame.
      // Syncplay rc.196+ slows a solo hidden room to 1 confirmed tick per 10s (10 * TICK_RATE host ticks).
      vi.advanceTimersByTime(5_000);
      for (let t = 0; t < 10 * TICK_RATE && controller.snapshot().status === 'live'; t += 1) {
        match.advance(1);
      }
      expect(controller.snapshot().status).toBe('connecting');
      expect(controller.snapshot().reconnecting).toBe(true);
      expect(controller.snapshot().render).toBe(frozenRender);
      expect(joined).not.toHaveBeenCalled();

      visibility.setVisible(true);
      await pump();
      expect(joined).toHaveBeenCalledWith('ALONE1');
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().reconnecting).toBe(false);
    } finally {
      controller.stop();
      vi.useRealTimers();
    }
  });

  it('never suspends offline solo sessions when hidden', async () => {
    vi.useFakeTimers();
    const visibility = createVisibility(false);
    const controller = new MatchController(deps({ visibilitySource: visibility }));
    try {
      await controller.start({ kind: 'solo' });
      visibility.setVisible(false);
      vi.advanceTimersByTime(SOLO_HIDDEN_SUSPEND_MS * 4);
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().reconnecting).toBe(false);
    } finally {
      controller.stop();
      vi.useRealTimers();
    }
  });

  it('preserves new-room idle fallback after Retry rejoins a created room, while keeping explicit joins on expiry modal', async () => {
    const makeMatch = (seed: number) => createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    const firstMatch = makeMatch(121);
    const secondMatch = makeMatch(122);
    let activeMatch = firstMatch;
    let disconnect!: () => void;
    let seq = 0;
    const open = (match: ReturnType<typeof makeMatch>, code: string): SyncplayRunnerTransport => {
      activeMatch = match;
      const raw = match.openTransport(`retry-owner-${seq += 1}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
        onConnectionEvent: (handler) => {
          disconnect = () => handler({ kind: 'disconnected', reason: 'lost', detail: 'ended' });
        },
      };
    };

    let createCalls = 0;
    let joinCalls = 0;
    const joinedCodes: string[] = [];
    const created = vi.fn(async () => {
      createCalls += 1;
      return createCalls === 1 ? open(firstMatch, 'CR0001') : open(secondMatch, 'CR0002');
    });
    const joined = vi.fn(async (code: string) => {
      joinCalls += 1;
      joinedCodes.push(code);
      if (joinCalls === 1) {
        // First auto-rejoin fails with temporary history-unavailable, surfacing Retry targeting CR0001.
        const cause = Object.assign(new Error('Room CR0001 refused the join (history-unavailable)'), { code: 'ROOM_CLOSING' });
        throw Object.assign(new Error('Room CR0001 refused the join (history-unavailable)'), { code: 'transport.room-refused', cause });
      }
      if (joinCalls === 2) {
        // User clicks Retry -> rejoins CR0001.
        return open(firstMatch, code);
      }
      if (joinCalls === 3) {
        // Later CR0001 expires -> ROOM_NOT_FOUND must fall back to creating CR0002.
        const cause = Object.assign(new Error('Room not found'), { code: 'ROOM_NOT_FOUND' });
        throw Object.assign(new Error('Room not found'), { code: 'transport.room-refused', cause });
      }
      if (joinCalls === 4) {
        // Auto-rejoin of replacement room CR0002 times out.
        throw new Error('Timed out reconnecting to room');
      }
      // Final manual Retry must rejoin CR0002, not expired CR0001.
      return open(secondMatch, code);
    });

    const controller = new MatchController(deps({
      createRoomTransport: created,
      joinRoomTransport: joined,
      visibilitySource: createVisibility(true),
    }));
    let now = 0;
    const pumpLive = async () => {
      for (let i = 0; i < 30; i += 1) {
        activeMatch.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const initialRequest = { kind: 'create' as const };
      const first = controller.start(initialRequest);
      await pumpLive();
      await first;
      expect(controller.snapshot().roomCode).toBe('CR0001');

      disconnect();
      await Promise.resolve();
      await Promise.resolve();
      await pumpLive();
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().errorDetails?.title).toBe('Room Catch-Up Unavailable');
      expect(controller.snapshot().errorDetails?.retryRoomCode).toBe('CR0001');

      const retryReq = resolveRetryRequest(initialRequest, controller.snapshot().errorDetails);
      expect(retryReq).toEqual({ kind: 'join', code: 'CR0001', fallbackToCreate: true });
      const retried = controller.start(retryReq);
      await pumpLive();
      await retried;
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('CR0001');

      // Now CR0001 expires while idle -> created-room policy must still create CR0002.
      disconnect();
      await pumpLive();
      expect(created).toHaveBeenCalledTimes(2);
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('CR0002');

      // Now CR0002 disconnects and its auto-rejoin times out; Retry must target CR0002, not CR0001.
      disconnect();
      await Promise.resolve();
      await Promise.resolve();
      await pumpLive();
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().errorDetails?.roomCode).toBe('CR0002');
      expect(controller.snapshot().errorDetails?.retryRoomCode).toBe('CR0002');

      const finalRetryReq = resolveRetryRequest(retryReq, controller.snapshot().errorDetails);
      expect(finalRetryReq).toEqual({ kind: 'join', code: 'CR0002', fallbackToCreate: true });
      const finalRetried = controller.start(finalRetryReq);
      await pumpLive();
      await finalRetried;
      expect(joinedCodes.at(-1)).toBe('CR0002');
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('CR0002');
    } finally {
      controller.stop();
    }
  });

  it('keeps explicit friend joins on the expiry modal after Retry rejoins the same code', async () => {
    const friendMatch = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 124,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    let disconnect!: () => void;
    let seq = 0;
    const openFriend = (code: string): SyncplayRunnerTransport => {
      const raw = friendMatch.openTransport(`friend-retry-${seq += 1}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 2, maxPlayers: 4, full: false, locked: false },
        onConnectionEvent: (handler) => {
          disconnect = () => handler({ kind: 'disconnected', reason: 'lost', detail: 'ended' });
        },
      };
    };

    let joinCalls = 0;
    const created = vi.fn(async () => openFriend('UNEXPECTED'));
    const joined = vi.fn(async (code: string) => {
      joinCalls += 1;
      if (joinCalls === 1) return openFriend(code);
      if (joinCalls === 2) {
        const cause = Object.assign(new Error('Room FRND01 refused the join (history-unavailable)'), { code: 'ROOM_CLOSING' });
        throw Object.assign(new Error('Room FRND01 refused the join (history-unavailable)'), { code: 'transport.room-refused', cause });
      }
      if (joinCalls === 3) return openFriend(code);
      const cause = Object.assign(new Error('Room not found'), { code: 'ROOM_NOT_FOUND' });
      throw Object.assign(new Error('Room not found'), { code: 'transport.room-refused', cause });
    });

    const controller = new MatchController(deps({
      createRoomTransport: created,
      joinRoomTransport: joined,
      visibilitySource: createVisibility(true),
    }));
    let now = 0;
    const pumpLive = async () => {
      for (let i = 0; i < 30; i += 1) {
        friendMatch.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const explicitJoin = { kind: 'join' as const, code: 'FRND01' };
      const first = controller.start(explicitJoin);
      await pumpLive();
      await first;

      disconnect();
      await Promise.resolve();
      await Promise.resolve();
      await pumpLive();
      expect(controller.snapshot().errorDetails?.title).toBe('Room Catch-Up Unavailable');

      const retryReq = resolveRetryRequest(explicitJoin, controller.snapshot().errorDetails);
      expect(retryReq).toEqual({ kind: 'join', code: 'FRND01' });
      const retried = controller.start(retryReq);
      await pumpLive();
      await retried;
      expect(controller.snapshot().status).toBe('live');

      // Explicit join must NOT auto-create a new room when FRND01 later expires.
      disconnect();
      await Promise.resolve();
      await Promise.resolve();
      await pumpLive();
      expect(created).not.toHaveBeenCalled();
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().errorDetails?.title).toBe('Session Expired While Idle');
      expect(controller.snapshot().errorDetails?.hideRetry).toBe(true);
    } finally {
      controller.stop();
    }
  });

  it('targets the new room code when leaving one live room to join a full room', async () => {
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 123,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    const controller = new MatchController(deps({
      createRoomTransport: async () => ({
        ...match.openTransport('owner-old'),
        roomCode: 'OLD001',
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
      }),
      joinRoomTransport: async (code) => {
        const cause = Object.assign(new Error(`Room ${code} is full`), { code: 'ROOM_FULL' });
        throw Object.assign(new Error(`Room ${code} is full`), { code: 'transport.room-refused', cause });
      },
    }));
    let now = 0;
    try {
      const startOld = controller.start({ kind: 'create' });
      for (let i = 0; i < 20; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
      await startOld;
      expect(controller.snapshot().roomCode).toBe('OLD001');

      await controller.start({ kind: 'join', code: 'FULL02' });
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().errorDetails?.roomCode).toBe('FULL02');
      expect(controller.snapshot().errorDetails?.retryRoomCode).toBe('FULL02');
      expect(resolveRetryRequest({ kind: 'join', code: 'FULL02' }, controller.snapshot().errorDetails)).toEqual({
        kind: 'join',
        code: 'FULL02',
      });
    } finally {
      controller.stop();
    }
  });

  it('repeats create or quick-match on Retry when a newly opened room closes before its first sync', async () => {
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 125,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    let createCalls = 0;
    const joined = vi.fn(async (code: string) => {
      throw new Error(`unexpected join to closed room ${code}`);
    });
    const created = vi.fn(async (): Promise<SyncplayRunnerTransport> => {
      createCalls += 1;
      const raw = match.openTransport(`presync-${createCalls}`);
      if (createCalls === 1) {
        return {
          ...raw,
          roomCode: 'CLOSE1',
          occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
          onConnectionEvent: (handler) => {
            queueMicrotask(() => handler({ kind: 'disconnected', reason: 'lost', detail: 'ended' }));
          },
        };
      }
      return {
        ...raw,
        roomCode: 'FRESH2',
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
      };
    });

    const controller = new MatchController(deps({
      createRoomTransport: created,
      joinRoomTransport: joined,
    }));
    try {
      const initialRequest = { kind: 'create' as const };
      await controller.start(initialRequest);
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().errorDetails?.code).toBe('transport.room-closed');
      expect(controller.snapshot().errorDetails?.title).toBe('Room Closed Before Start');
      expect(controller.snapshot().errorDetails?.message).not.toContain('rejoin');
      expect(controller.snapshot().errorDetails?.retryRoomCode).toBeUndefined();

      const retryReq = resolveRetryRequest(initialRequest, controller.snapshot().errorDetails);
      expect(retryReq).toEqual({ kind: 'create' });
      expect(resolveRetryRequest({ kind: 'quick' }, controller.snapshot().errorDetails)).toEqual({ kind: 'quick' });

      const retryStart = controller.start(retryReq);
      let now = 0;
      for (let i = 0; i < 20; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
      await retryStart;
      expect(joined).not.toHaveBeenCalled();
      expect(created).toHaveBeenCalledTimes(2);
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('FRESH2');
    } finally {
      controller.stop();
    }
  });

  it('repeats create on Retry when an idle-recovery replacement room fails before its first sync (for both create and quick)', async () => {
    for (const initialRequest of [{ kind: 'create' as const }, { kind: 'quick' as const }]) {
      const makeMatch = (seed: number) => createSimulatedSyncplayMatch({
        roomConfig: {
          ...yardRoomOptions(4),
          playerCount: 4,
          seed,
          tickRateHz: TICK_RATE,
          hardToleranceTicks: 2,
          redundancyWindowTicks: 8,
          neutralInput: encodeYardInput(NEUTRAL_INPUT),
        },
      });
      const firstMatch = makeMatch(126);
      const secondMatch = makeMatch(127);
      const thirdMatch = makeMatch(128);
      let activeMatch = firstMatch;
      let disconnect!: () => void;
      let createCalls = 0;
      const joinedCodes: string[] = [];

      const openFirst = (): SyncplayRunnerTransport => {
        activeMatch = firstMatch;
        const raw = firstMatch.openTransport(`rep-1-${initialRequest.kind}`);
        return {
          ...raw,
          roomCode: 'CR0001',
          occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
          onConnectionEvent: (handler) => {
            disconnect = () => handler({ kind: 'disconnected', reason: 'lost', detail: 'ended' });
          },
        };
      };

      const created = vi.fn(async (): Promise<SyncplayRunnerTransport> => {
        createCalls += 1;
        if (initialRequest.kind === 'create' && createCalls === 1) {
          return openFirst();
        }
        const replacementAttempt = initialRequest.kind === 'create' ? createCalls - 1 : createCalls;
        if (replacementAttempt === 1) {
          activeMatch = secondMatch;
          const raw = secondMatch.openTransport(`rep-2-${initialRequest.kind}`);
          return {
            ...raw,
            roomCode: 'CR0002',
            occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
            onConnectionEvent: (handler) => {
              queueMicrotask(() => handler({ kind: 'disconnected', reason: 'lost', detail: 'socket-failed' }));
            },
          };
        }
        activeMatch = thirdMatch;
        const raw = thirdMatch.openTransport(`rep-3-${initialRequest.kind}`);
        return {
          ...raw,
          roomCode: 'CR0003',
          occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
        };
      });

      const quick = vi.fn(async () => openFirst());

      const joined = vi.fn(async (code: string) => {
        joinedCodes.push(code);
        const cause = Object.assign(new Error('Room not found'), { code: 'ROOM_NOT_FOUND' });
        throw Object.assign(new Error('Room not found'), { code: 'transport.room-refused', cause });
      });

      const controller = new MatchController(deps({
        createRoomTransport: created,
        quickMatchTransport: quick,
        joinRoomTransport: joined,
        visibilitySource: createVisibility(true),
      }));
      let now = 0;
      const pumpLive = async () => {
        for (let i = 0; i < 30; i += 1) {
          activeMatch.advance(1);
          now += 1000 / TICK_RATE;
          controller.pump(now);
          await Promise.resolve();
        }
      };
      try {
        const first = controller.start(initialRequest);
        await pumpLive();
        await first;
        expect(controller.snapshot().roomCode).toBe('CR0001');

        // CR0001 disconnects -> ROOM_NOT_FOUND -> fallback creates CR0002 -> CR0002 fails before first sync.
        disconnect();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(controller.snapshot().status).toBe('error');
        expect(controller.snapshot().errorDetails?.retryRoomCode).toBeUndefined();

        const retryReq = resolveRetryRequest(initialRequest, controller.snapshot().errorDetails);
        expect(retryReq).toEqual({ kind: 'create' });
        const retryStart = controller.start(retryReq);
        await pumpLive();
        await retryStart;
        expect(joinedCodes).toEqual(['CR0001']);
        expect(controller.snapshot().status).toBe('live');
        expect(controller.snapshot().roomCode).toBe('CR0003');
      } finally {
        controller.stop();
      }
    }
  });

  it('keeps same-room Retry when a background-suspended solo room fails to reconnect', async () => {
    vi.useFakeTimers();
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 129,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    const visibility = createVisibility(true);
    let seq = 0;
    const open = (code: string): SyncplayRunnerTransport => {
      const raw = match.openTransport(`susp-retry-${seq += 1}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
      };
    };
    let joinCalls = 0;
    const joined = vi.fn(async (code: string) => {
      joinCalls += 1;
      if (joinCalls === 1) {
        // Auto-resume transport closes with lost/ended before first sync while room ALONE2 is still alive.
        const raw = open(code);
        return {
          ...raw,
          onConnectionEvent: (handler: Parameters<NonNullable<SyncplayRunnerTransport['onConnectionEvent']>>[0]) => {
            queueMicrotask(() => handler({ kind: 'disconnected', reason: 'lost', detail: 'ended' }));
          },
        };
      }
      if (joinCalls === 2) throw new Error('network timeout on manual retry');
      return open(code);
    });
    const controller = new MatchController(deps({
      createRoomTransport: async () => open('ALONE2'),
      joinRoomTransport: joined,
      visibilitySource: visibility,
    }));
    let now = 0;
    const pump = async () => {
      for (let i = 0; i < 20; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const initialRequest = { kind: 'create' as const };
      const start = controller.start(initialRequest);
      await pump();
      await start;
      expect(controller.snapshot().roomCode).toBe('ALONE2');

      visibility.setVisible(false);
      vi.advanceTimersByTime(SOLO_HIDDEN_SUSPEND_MS);
      match.advance(1);
      expect(controller.snapshot().status).toBe('connecting');
      expect(controller.snapshot().reconnecting).toBe(true);

      // Auto-resume emits lost/ended before first sync (transport.room-closed); Retry must still target ALONE2.
      visibility.setVisible(true);
      for (let i = 0; i < 15; i += 1) await Promise.resolve();
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().errorDetails?.code).toBe('transport.room-closed');
      expect(controller.snapshot().errorDetails?.roomCode).toBe('ALONE2');
      expect(controller.snapshot().errorDetails?.retryRoomCode).toBe('ALONE2');

      // Manual Retry #1 hits a transient timeout; Retry #2 must still rejoin ALONE2.
      const retryReq1 = resolveRetryRequest(initialRequest, controller.snapshot().errorDetails);
      expect(retryReq1).toEqual({ kind: 'join', code: 'ALONE2', fallbackToCreate: true });
      await controller.start(retryReq1);
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().errorDetails?.roomCode).toBe('ALONE2');
      expect(controller.snapshot().errorDetails?.retryRoomCode).toBe('ALONE2');

      const retryReq2 = resolveRetryRequest(initialRequest, controller.snapshot().errorDetails);
      expect(retryReq2).toEqual({ kind: 'join', code: 'ALONE2', fallbackToCreate: true });
      const retried = controller.start(retryReq2);
      await pump();
      await retried;
      expect(joined).toHaveBeenLastCalledWith('ALONE2');
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('ALONE2');
    } finally {
      controller.stop();
      vi.useRealTimers();
    }
  });

  it('repeats create or quick-match on Retry when a transport emits reconnecting and then socket-failed before first sync', async () => {
    for (const initialRequest of [{ kind: 'create' as const }, { kind: 'quick' as const }]) {
      const match = createSimulatedSyncplayMatch({
        roomConfig: {
          ...yardRoomOptions(4),
          playerCount: 4,
          seed: 130,
          tickRateHz: TICK_RATE,
          hardToleranceTicks: 2,
          redundancyWindowTicks: 8,
          neutralInput: encodeYardInput(NEUTRAL_INPUT),
        },
      });
      const openFlaky = async (): Promise<SyncplayRunnerTransport> => {
        const raw = match.openTransport(`presync-reconn-${initialRequest.kind}`);
        return {
          ...raw,
          roomCode: 'CLOSE1',
          occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
          onConnectionEvent: (handler) => {
            queueMicrotask(() => {
              handler({ kind: 'reconnecting' });
              handler({ kind: 'disconnected', reason: 'lost', detail: 'socket-failed' });
            });
          },
        };
      };
      const controller = new MatchController(deps({
        createRoomTransport: openFlaky,
        quickMatchTransport: openFlaky,
      }));
      try {
        await controller.start(initialRequest);
        expect(controller.snapshot().status).toBe('error');
        expect(controller.snapshot().errorDetails?.retryRoomCode).toBeUndefined();
        expect(resolveRetryRequest(initialRequest, controller.snapshot().errorDetails)).toEqual(initialRequest);
      } finally {
        controller.stop();
      }
    }
  });

  it('hides Retry and reports room closure when a suspended room resume transport explicitly closes', async () => {
    vi.useFakeTimers();
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 131,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    const visibility = createVisibility(true);
    let seq = 0;
    const open = (code: string): SyncplayRunnerTransport => {
      const raw = match.openTransport(`explicit-close-${seq += 1}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
      };
    };
    const controller = new MatchController(deps({
      createRoomTransport: async () => open('ALONE3'),
      joinRoomTransport: async (code) => ({
        ...open(code),
        onConnectionEvent: (handler) => {
          queueMicrotask(() => {
            const error = new SyncplayError('SYNCPLAY_TRANSPORT_DISCONNECTED', {
              code: 'transport.room-closed',
              roomCode: code,
              cause: Object.freeze({ reason: 'closed', detail: 'closed' }),
            });
            handler({ kind: 'disconnected', reason: 'closed', detail: 'closed', roomCode: code, error });
          });
        },
      }),
      visibilitySource: visibility,
    }));
    let now = 0;
    const pump = async () => {
      for (let i = 0; i < 20; i += 1) {
        match.advance(1);
        now += 1000 / TICK_RATE;
        controller.pump(now);
        await Promise.resolve();
      }
    };
    try {
      const start = controller.start({ kind: 'create' });
      await pump();
      await start;
      expect(controller.snapshot().roomCode).toBe('ALONE3');

      visibility.setVisible(false);
      vi.advanceTimersByTime(SOLO_HIDDEN_SUSPEND_MS);
      match.advance(1);
      expect(controller.snapshot().status).toBe('connecting');

      visibility.setVisible(true);
      for (let i = 0; i < 15; i += 1) await Promise.resolve();
      expect(controller.snapshot().status).toBe('error');
      expect(controller.snapshot().errorDetails).toMatchObject({
        title: 'Session Expired While Idle',
        roomCode: 'ALONE3',
        hideRetry: true,
      });
      expect(controller.snapshot().errorDetails?.retryRoomCode).toBeUndefined();
    } finally {
      controller.stop();
      vi.useRealTimers();
    }
  });
});
