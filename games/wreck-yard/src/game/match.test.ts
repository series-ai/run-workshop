import { createSimulatedSyncplayMatch } from '@series-inc/rundot-syncplay/testing';
import type { SyncplayRunnerTransport } from '@series-inc/rundot-syncplay/browser';
import { describe, expect, it, vi } from 'vitest';
import { perfRecorder } from '../perf/recorder';
import { TICK_RATE } from '../sim/constants';
import { encodeYardInput, NEUTRAL_INPUT, TOOL } from '../sim/input';
import { yardRoomOptions } from '../sim/session-config';
import * as yardStep from '../sim/step';
import {
  formatMatchError,
  HIDDEN_SUSPEND_MULTIPLAYER_MS,
  HIDDEN_SUSPEND_SOLO_ROOM_MS,
  isIdleDisconnectError,
  isRoomExpiredError,
  MatchController,
  type MatchDeps,
} from './match';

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
      isDocumentVisible: () => true,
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
      isDocumentVisible: () => true,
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
      isDocumentVisible: () => true,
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
    let visible = true;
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
      isDocumentVisible: () => visible,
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
      visible = false;
      disconnect();
      await Promise.resolve();
      await Promise.resolve();
      expect(controller.snapshot().status).toBe('connecting');
      expect(controller.snapshot().reconnecting).toBe(true);
      expect(joined).not.toHaveBeenCalled();

      // Returning to visible triggers smooth rejoin.
      visible = true;
      controller.resumeIfDisconnected();
      await pump();
      expect(joined).toHaveBeenCalledWith('HIDDEN');
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('HIDDEN');

      // Stopping while hidden cancels any queued rejoin.
      visible = false;
      disconnect();
      controller.stop();
      visible = true;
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

    const nestedNotFound = Object.assign(new Error('Room not found'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('Room not found'), { code: 'ROOM_NOT_FOUND' }),
    });
    expect(isRoomExpiredError(nestedNotFound)).toBe(true);
    expect(isRoomExpiredError(new Error('network offline'))).toBe(false);
  });

  it('proactively suspends a hidden multiplayer tab after 30s and rejoins cleanly on return', async () => {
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
    let visible = true;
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
      isDocumentVisible: () => true,
    }));
    const joined = vi.fn(async (code: string) => open(code));
    const controller = new MatchController(deps({
      createRoomTransport: async () => open('CREW22'),
      joinRoomTransport: joined,
      isDocumentVisible: () => visible,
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
      const frozenRender = controller.snapshot().render;

      // Short Alt-Tab (< 30s) keeps the session live without suspending.
      visible = false;
      controller.onVisibilityChange(false);
      vi.advanceTimersByTime(HIDDEN_SUSPEND_MULTIPLAYER_MS - 5_000);
      expect(controller.snapshot().status).toBe('live');

      // Crossing the 30s multiplayer hidden threshold suspends cleanly and holds the last frame.
      vi.advanceTimersByTime(5_000);
      expect(controller.snapshot().status).toBe('connecting');
      expect(controller.snapshot().reconnecting).toBe(true);
      expect(controller.snapshot().render).toBe(frozenRender);
      expect(joined).not.toHaveBeenCalled();

      // Returning to visible rejoins the same room from a fresh snapshot served by the active peer.
      visible = true;
      controller.onVisibilityChange(true);
      await pumpBoth(40);
      expect(joined).toHaveBeenCalledWith('CREW22');
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().roomCode).toBe('CREW22');
      expect(controller.snapshot().reconnecting).toBe(false);
    } finally {
      peerController.stop();
      controller.stop();
      vi.useRealTimers();
    }
  });

  it('preserves a solo-occupied room across a 1-minute Alt-Tab and suspends after 3 minutes hidden', async () => {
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
    let visible = true;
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
      isDocumentVisible: () => visible,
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

      // 60s hidden while alone keeps the room alive so the yard is preserved.
      visible = false;
      controller.onVisibilityChange(false);
      vi.advanceTimersByTime(60_000);
      expect(controller.snapshot().status).toBe('live');

      // Reaching 3 minutes hidden suspends well before Syncplay's 9-minute queue overflow.
      vi.advanceTimersByTime(HIDDEN_SUSPEND_SOLO_ROOM_MS - 60_000);
      expect(controller.snapshot().status).toBe('connecting');
      expect(controller.snapshot().reconnecting).toBe(true);

      visible = true;
      controller.onVisibilityChange(true);
      await pump();
      expect(joined).toHaveBeenCalledWith('ALONE1');
      expect(controller.snapshot().status).toBe('live');
    } finally {
      controller.stop();
      vi.useRealTimers();
    }
  });

  it('triggers immediate fresh-snapshot resync on wake after OS sleep freezes timers', async () => {
    vi.useFakeTimers();
    const match = createSimulatedSyncplayMatch({
      roomConfig: {
        ...yardRoomOptions(4),
        playerCount: 4,
        seed: 103,
        tickRateHz: TICK_RATE,
        hardToleranceTicks: 2,
        redundancyWindowTicks: 8,
        neutralInput: encodeYardInput(NEUTRAL_INPUT),
      },
    });
    let visible = true;
    let seq = 0;
    const open = (code: string): SyncplayRunnerTransport => {
      const raw = match.openTransport(`sleep-${seq += 1}`);
      return {
        ...raw,
        roomCode: code,
        occupancy: { occupied: 1, maxPlayers: 4, full: false, locked: false },
      };
    };
    const joined = vi.fn(async (code: string) => open(code));
    const controller = new MatchController(deps({
      createRoomTransport: async () => open('SLEEP1'),
      joinRoomTransport: joined,
      isDocumentVisible: () => visible,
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

      // Simulate OS sleep: wall clock jumps 5 minutes without timers firing, then tab wakes visible.
      visible = false;
      controller.onVisibilityChange(false);
      vi.setSystemTime(Date.now() + HIDDEN_SUSPEND_SOLO_ROOM_MS + 60_000);
      visible = true;
      controller.onVisibilityChange(true);
      await pump();

      expect(joined).toHaveBeenCalledWith('SLEEP1');
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().reconnecting).toBe(false);
    } finally {
      controller.stop();
      vi.useRealTimers();
    }
  });

  it('never suspends offline solo sessions when hidden', async () => {
    vi.useFakeTimers();
    const controller = new MatchController(deps({ isDocumentVisible: () => false }));
    try {
      await controller.start({ kind: 'solo' });
      controller.onVisibilityChange(false);
      vi.advanceTimersByTime(HIDDEN_SUSPEND_SOLO_ROOM_MS * 2);
      expect(controller.snapshot().status).toBe('live');
      expect(controller.snapshot().reconnecting).toBe(false);
    } finally {
      controller.stop();
      vi.useRealTimers();
    }
  });
});
