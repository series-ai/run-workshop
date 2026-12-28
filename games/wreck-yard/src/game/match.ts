import {
  createSyncplayRunner,
  type LocalPredictionView3D,
  type SyncplayRunner,
  type SyncplayRunnerSnapshot,
  type SyncplayRunnerStartOptions,
  type SyncplayRunnerTransport,
  type SyncplayRunnerVisibilitySource,
} from "@series-inc/rundot-syncplay/browser";
import {
  applyYardLocalPrediction,
  createYardLocalPrediction,
  type YardLocalPose,
} from "./localPrediction";
import { recordSampledInput, resetPerfInput } from "../perf/localInput";
import { beginPhase, endPhase, perfActive, perfCount } from "../perf/recorder";
import {
  decodeYardInput,
  encodeYardInput,
  NEUTRAL_INPUT,
  normalizeYardInput,
  type YardInput,
} from "../sim/input";
import { MAX_PLAYERS } from "../sim/constants";
import { createYardRuntime } from "../sim/session";
import { yardRoomOptions, YARD_INPUT_OWNERSHIP } from "../sim/session-config";
import type { YardGameState, YardState } from "../sim/state";
import {
  interpolateYard,
  projectYard,
  type YardRender,
} from "../render/presentation";

export type MatchRequest =
  | { readonly kind: "solo" }
  | { readonly kind: "quick" }
  | { readonly kind: "create" }
  | { readonly kind: "join"; readonly code: string; readonly fallbackToCreate?: boolean };

export type RoomRequest = Exclude<MatchRequest, { readonly kind: "solo" }>;

export type MatchStatus = "idle" | "connecting" | "live" | "error";

export interface MatchErrorDetails {
  readonly title: string;
  readonly message: string;
  readonly technical: string;
  readonly code?: string;
  readonly isServerError: boolean;
  readonly roomCode?: string | null;
  /** When Retry should rejoin a specific room code rather than repeating create/quick-match. */
  readonly retryRoomCode?: string;
  /** When Retry should create a fresh room after a fallback replacement room failed during startup. */
  readonly retryCreate?: boolean;
  readonly hideRetry?: boolean;
  /** Refusal subtype used by ErrorModal to pick recovery controls (code input or button emphasis). */
  readonly kind?: "room-not-found" | "room-full";
}

function shouldFallbackToCreate(request: MatchRequest | null): boolean {
  if (!request) return true;
  return request.kind === "join" ? request.fallbackToCreate === true : true;
}

export function resolveRetryRequest(lastRequest: RoomRequest, errorDetails: MatchErrorDetails | null): RoomRequest {
  if (errorDetails?.retryRoomCode) {
    return shouldFallbackToCreate(lastRequest)
      ? { kind: "join", code: errorDetails.retryRoomCode, fallbackToCreate: true }
      : { kind: "join", code: errorDetails.retryRoomCode };
  }
  if (errorDetails?.retryCreate || (lastRequest.kind === "join" && lastRequest.fallbackToCreate)) {
    return { kind: "create" };
  }
  return lastRequest;
}

export interface MatchSnapshot {
  readonly status: MatchStatus;
  readonly error: string | null;
  readonly errorDetails: MatchErrorDetails | null;
  readonly render: YardRender | null;
  readonly localSlot: number;
  readonly roomCode: string | null;
  readonly crew: CrewPresence;
  readonly reconnecting?: boolean;
}

export interface CrewPresence {
  readonly occupied: number | null;
  readonly capacity: number;
}

function crewPresence(snapshot: SyncplayRunnerSnapshot<YardRender, unknown>): CrewPresence {
  if (snapshot.status === "offline") return { occupied: 1, capacity: 1 };
  const capacity = snapshot.presence?.length || snapshot.occupancy?.maxPlayers || MAX_PLAYERS;
  if (snapshot.status === "stopped" || snapshot.status === "error") {
    return { occupied: null, capacity };
  }
  const presence = snapshot.presence;
  const occupied = presence?.length && !presence.includes("unknown")
    ? presence.filter((seat) => seat === "human" || seat === "substituted").length
    : snapshot.occupancy?.occupied ?? null;
  return { occupied, capacity };
}

function crewRender(render: YardRender, snapshot: SyncplayRunnerSnapshot<YardRender, unknown>): YardRender {
  if (snapshot.status === "offline" || snapshot.connection === "reconnecting") return render;
  const players = render.players.filter((player) => {
    const presence = snapshot.presence?.[player.slot];
    return presence === "human" || presence === "substituted"
      || ((presence === undefined || presence === "unknown") && snapshot.ready && player.slot === snapshot.localSlot);
  });
  return players.length === render.players.length ? render : { ...render, players };
}

function rosterChanged(previous: YardRender | null, current: YardRender | null): boolean {
  if (!previous || !current) return previous !== current;
  return previous.players.length !== current.players.length || previous.players.some((player, index) => {
    const next = current.players[index];
    return player.slot !== next?.slot || player.controlEpoch !== next.controlEpoch;
  });
}

export interface MatchDeps {
  readonly createRoomTransport: () => Promise<SyncplayRunnerTransport>;
  readonly quickMatchTransport: () => Promise<SyncplayRunnerTransport>;
  readonly joinRoomTransport: (code: string) => Promise<SyncplayRunnerTransport>;
  /** Optional visibility source for tests; browser runtimes use document.visibilityState automatically. */
  readonly visibilitySource?: SyncplayRunnerVisibilitySource;
}

/**
 * How long a hidden solo-occupied networked room stays connected before Syncplay's
 * `backgroundPolicy.suspend` cleanly disconnects and rejoins on visibility return.
 * Multiplayer rooms stay connected and use Syncplay's built-in hidden-tab quorum relief
 * and in-place snapshot resync.
 */
export const SOLO_HIDDEN_SUSPEND_MS = 30_000;

const IDLE_DISCONNECT_CODES = new Set([
  "transport.room-closed",
  "transport.reconnect-exhausted",
  "client.confirmed-queue-overflow",
]);

const ROOM_EXPIRED_CODES = new Set([
  "ROOM_NOT_FOUND",
  "ROOM_ENDED",
  "ROOM_CLOSING",
]);

function errorCodeOf(cause: unknown): string | undefined {
  return cause && typeof cause === "object" && "code" in cause && typeof cause.code === "string"
    ? cause.code
    : undefined;
}

function errorReasonOf(cause: unknown): string | undefined {
  return cause && typeof cause === "object" && "reason" in cause && typeof cause.reason === "string"
    ? cause.reason
    : undefined;
}

function errorRoomCodeOf(cause: unknown): string | undefined {
  let current: unknown = cause;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (typeof current === "object" && "roomCode" in current && typeof current.roomCode === "string" && current.roomCode) {
      return current.roomCode;
    }
    current = typeof current === "object" && "cause" in current ? current.cause : undefined;
  }
  return undefined;
}

export function isIdleDisconnectError(cause: unknown): boolean {
  const code = errorCodeOf(cause);
  return code !== undefined && IDLE_DISCONNECT_CODES.has(code);
}

function roomErrorMatches(cause: unknown, codes: ReadonlySet<string>, messagePattern: RegExp): boolean {
  let current: unknown = cause;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    const code = errorCodeOf(current);
    if (code !== undefined && codes.has(code)) return true;
    const reason = errorReasonOf(current);
    if (reason !== undefined && codes.has(reason)) return true;
    const message = current instanceof Error ? current.message : typeof current === "string" ? current : undefined;
    if (message && messagePattern.test(message)) return true;
    current = typeof current === "object" && "cause" in current ? current.cause : undefined;
  }
  return false;
}

function isExplicitTransportRoomClosed(cause: unknown): boolean {
  let hasRoomClosedCode = false;
  let current: unknown = cause;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (errorCodeOf(current) === "transport.room-closed") {
      hasRoomClosedCode = true;
    }
    if (typeof current === "object") {
      const kind = "kind" in current && typeof current.kind === "string" ? current.kind : undefined;
      const detail = "detail" in current && typeof current.detail === "string" ? current.detail : undefined;
      const reason = errorReasonOf(current);
      if ((hasRoomClosedCode || kind === "disconnected") && (detail === "closed" || (detail === undefined && reason === "closed"))) {
        return true;
      }
    }
    current = typeof current === "object" && "cause" in current ? current.cause : undefined;
  }
  return false;
}

export function isRoomExpiredError(cause: unknown): boolean {
  return !isSeatLostError(cause)
    && !isHistoryUnavailableError(cause)
    && (
      isExplicitTransportRoomClosed(cause)
      || roomErrorMatches(cause, ROOM_EXPIRED_CODES, /\b(?:ROOM_NOT_FOUND|ROOM_ENDED|ROOM_CLOSING)\b|\broom not found\b/i)
    );
}

/** Only a code with no room at all. An ended or closing room was typed correctly. */
export function isRoomNotFoundError(cause: unknown): boolean {
  return roomErrorMatches(cause, new Set(["ROOM_NOT_FOUND"]), /\bROOM_NOT_FOUND\b|\broom not found\b/i);
}

const SEAT_REASSIGNED_CODES = new Set([
  "seat-reassigned",
  "E_PARTICIPANT_EVACUATED",
]);

const SEAT_LOST_CODES = new Set([
  "seat_lost",
]);

const HISTORY_UNAVAILABLE_CODES = new Set([
  "history-unavailable",
]);

const ROOM_FULL_CODES = new Set([
  "ROOM_FULL",
  "SYNCPLAY_ROOM_FULL",
  "seat-unavailable",
]);

const ROOM_LOCKED_CODES = new Set([
  "ROOM_LOCKED",
]);

const ROOM_CLOSED_CODES = new Set([
  "ROOM_ENDED",
  "ROOM_CLOSING",
]);

export function isSeatReassignedError(cause: unknown): boolean {
  return roomErrorMatches(cause, SEAT_REASSIGNED_CODES, /\b(?:seat-reassigned|E_PARTICIPANT_EVACUATED)\b/i);
}

export function isSeatLostError(cause: unknown): boolean {
  return roomErrorMatches(cause, SEAT_LOST_CODES, /\bseat_lost\b/i);
}

export function isHistoryUnavailableError(cause: unknown): boolean {
  return roomErrorMatches(cause, HISTORY_UNAVAILABLE_CODES, /\bhistory-unavailable\b/i);
}

export function isRoomFullError(cause: unknown): boolean {
  return !isSeatReassignedError(cause)
    && roomErrorMatches(cause, ROOM_FULL_CODES, /\b(?:ROOM_FULL|seat-unavailable)\b|\broom is full\b|\bno seat available\b/i);
}

export function isRoomLockedError(cause: unknown): boolean {
  return roomErrorMatches(cause, ROOM_LOCKED_CODES, /\bROOM_LOCKED\b|\broom is locked\b/i);
}

export function isRoomClosedError(cause: unknown): boolean {
  return !isSeatLostError(cause)
    && !isHistoryUnavailableError(cause)
    && (
      isExplicitTransportRoomClosed(cause)
      || roomErrorMatches(cause, ROOM_CLOSED_CODES, /\b(?:ROOM_ENDED|ROOM_CLOSING)\b|\broom is shutting down\b/i)
    );
}

export function formatMatchError(
  cause: unknown,
  context?: {
    roomCode?: string | null;
    openingRoom?: boolean;
    rejoiningAfterIdle?: boolean;
    joiningByCode?: boolean;
    creatingReplacementRoom?: boolean;
  },
): { error: string; details: MatchErrorDetails } {
  const technical = cause instanceof Error ? cause.message : String(cause);
  const code = errorCodeOf(cause);

  if (context?.rejoiningAfterIdle && isRoomExpiredError(cause)) {
    const roomLabel = context.roomCode ? `Room ${context.roomCode}` : "Your room";
    return {
      error: technical,
      details: {
        title: "Session Expired While Idle",
        message: `${roomLabel} closed while you were away. Start a new room, or dismiss to join another code.`,
        technical,
        code,
        isServerError: true,
        roomCode: context.roomCode,
        hideRetry: true,
      },
    };
  }

  if (context?.joiningByCode && isRoomNotFoundError(cause)) {
    const roomLabel = context.roomCode ? `the code ${context.roomCode}` : "that code";
    return {
      error: technical,
      details: {
        title: "Room Not Found",
        message: `No open room has ${roomLabel}. Check the code and join again, or start a new room.`,
        technical,
        code,
        isServerError: false,
        roomCode: context.roomCode,
        hideRetry: true,
        kind: "room-not-found",
      },
    };
  }

  const retryRoomCode = context?.roomCode || undefined;

  if (isSeatReassignedError(cause)) {
    const roomLabel = context?.roomCode ? `Room ${context.roomCode}` : "This room";
    return {
      error: technical,
      details: {
        title: "Seat Reassigned",
        message: `${roomLabel} reassigned your seat while you were away. Start a new room, or dismiss to join another code.`,
        technical,
        code,
        isServerError: false,
        roomCode: context?.roomCode,
        hideRetry: true,
      },
    };
  }

  if (isSeatLostError(cause)) {
    const roomLabel = context?.roomCode ? `Room ${context.roomCode}` : "This room";
    return {
      error: technical,
      details: {
        title: "Seat Expired",
        message: `${roomLabel} released your seat while you were disconnected. Retry to rejoin, or start a new room.`,
        technical,
        code,
        isServerError: false,
        roomCode: context?.roomCode,
        ...(retryRoomCode ? { retryRoomCode } : {}),
      },
    };
  }

  if (isHistoryUnavailableError(cause)) {
    const roomLabel = context?.roomCode ? `Room ${context.roomCode}` : "This room";
    return {
      error: technical,
      details: {
        title: "Room Catch-Up Unavailable",
        message: `${roomLabel} could not send a fresh snapshot yet. Retry in a moment, or start a new room.`,
        technical,
        code,
        isServerError: false,
        roomCode: context?.roomCode,
        ...(retryRoomCode ? { retryRoomCode } : {}),
      },
    };
  }

  if (isRoomFullError(cause)) {
    const roomLabel = context?.roomCode ? `Room ${context.roomCode}` : "This room";
    return {
      error: technical,
      details: {
        title: "Room Is Full",
        message: `${roomLabel} is full (${MAX_PLAYERS}/${MAX_PLAYERS} players). Retry if a spot opens, or start a new room.`,
        technical,
        code,
        isServerError: false,
        roomCode: context?.roomCode,
        ...(retryRoomCode ? { retryRoomCode } : {}),
        kind: "room-full",
      },
    };
  }

  if (isRoomLockedError(cause)) {
    const roomLabel = context?.roomCode ? `Room ${context.roomCode}` : "This room";
    return {
      error: technical,
      details: {
        title: "Room Is Locked",
        message: `${roomLabel} is locked and not accepting new players. Start a new room, or dismiss to join another code.`,
        technical,
        code,
        isServerError: false,
        roomCode: context?.roomCode,
        hideRetry: true,
      },
    };
  }

  if (isRoomClosedError(cause)) {
    const roomLabel = context?.roomCode ? `Room ${context.roomCode}` : "This room";
    return {
      error: technical,
      details: {
        title: "Room Closed",
        message: `${roomLabel} has already closed. Start a new room, or dismiss to join another code.`,
        technical,
        code,
        isServerError: false,
        roomCode: context?.roomCode,
        hideRetry: true,
      },
    };
  }

  const canRetrySameRoom = Boolean(
    retryRoomCode
    && (context?.rejoiningAfterIdle || context?.joiningByCode || !context?.openingRoom),
  );
  const retryTarget = canRetrySameRoom
    ? { retryRoomCode }
    : context?.creatingReplacementRoom
      ? { retryCreate: true as const }
      : {};

  if (isIdleDisconnectError(cause)) {
    const preSyncStartup = Boolean(context?.openingRoom && !context.rejoiningAfterIdle && !context.joiningByCode);
    const isQueueOverflow = code === "client.confirmed-queue-overflow";
    const title = preSyncStartup
      ? (isQueueOverflow ? "Could Not Catch Up" : "Room Closed Before Start")
      : "Session Expired While Idle";
    const message = isQueueOverflow
      ? preSyncStartup
        ? "Could not catch up before the match started. Retry or start a new room."
        : "Your session fell too far behind while idle. Retry to rejoin or start a new room."
      : preSyncStartup
        ? "Your connection to the room closed before the match started. Retry or start a new room."
        : "Your connection to the room closed while idle. Retry to rejoin or start a new room.";
    return {
      error: technical,
      details: {
        title,
        message,
        technical,
        code,
        isServerError: true,
        roomCode: context?.roomCode,
        ...retryTarget,
      },
    };
  }

  const isAbort = code === "runner.start-aborted";
  const isNetwork = context?.openingRoom
    || context?.rejoiningAfterIdle
    || code === "client.left"
    || code === "transport.socket-failed"
    || code === "transport.room-refused";

  if (isAbort) {
    return {
      error: technical,
      details: {
        title: "Multiplayer Server Unavailable",
        message:
          "The room could not start because the server was unavailable or the connection stopped. Check the connection. Then retry or create a new room.",
        technical,
        code,
        isServerError: true,
        roomCode: context?.roomCode,
        ...retryTarget,
      },
    };
  }

  if (isNetwork) {
    return {
      error: technical,
      details: {
        title: "Multiplayer Connection Failed",
        message:
          "Could not connect to the multiplayer room. Verify that you have an active network connection and that the game server is reachable.",
        technical,
        code,
        isServerError: true,
        roomCode: context?.roomCode,
        ...retryTarget,
      },
    };
  }

  return {
    error: technical,
    details: {
      title: "Game Error",
      message: "An unexpected issue occurred while managing the game session.",
      technical,
      code,
      isServerError: false,
      roomCode: context?.roomCode,
      ...retryTarget,
    },
  };
}

function isBackgroundSuspended(snapshot: SyncplayRunnerSnapshot<YardRender, unknown>): boolean {
  return snapshot.lifecycle.state === "running"
    && snapshot.lifecycle.mode === "networked"
    && snapshot.connection === "reconnecting"
    && snapshot.netStats === null;
}

function matchStatus(snapshot: SyncplayRunnerSnapshot<YardRender, unknown>, previous: MatchStatus): MatchStatus {
  if (isBackgroundSuspended(snapshot)) return "connecting";
  switch (snapshot.lifecycle.state) {
    case "starting": return "connecting";
    case "running":
      // The play gate opens after initial sync and stays open during catch-up.
      return snapshot.lifecycle.mode === "offline" || snapshot.status === "live" || previous === "live"
        ? "live" : "connecting";
    case "failed": return "error";
    case "idle":
    case "stopped":
    case "disposed": return "idle";
  }
}

type NetStats = SyncplayRunnerSnapshot<YardRender>["netStats"];

function recordNetworkWork(stats: NetStats, previous: NetStats): void {
  if (!stats || !previous) return;
  const confirmationMs = (stats.accumulatedConfirmationDurationMs ?? 0)
    - (previous.accumulatedConfirmationDurationMs ?? 0);
  const resimulationMs = stats.accumulatedResimulationDurationMs - previous.accumulatedResimulationDurationMs;
  const rollbacks = stats.rollbacks - previous.rollbacks;
  if (confirmationMs > 0) perfCount("syncplay.confirmationMs", confirmationMs);
  if (resimulationMs > 0) perfCount("syncplay.resimulationMs", resimulationMs);
  if (rollbacks > 0) perfCount("syncplay.rollbacks", rollbacks);
  const substitutions = stats.ownInputSubstitutions - previous.ownInputSubstitutions;
  if (substitutions > 0) perfCount("syncplay.ownInputSubstitutions", substitutions);
  const queued = stats.queuedConfirmedFrames;
  if (queued !== undefined && queued !== previous.queuedConfirmedFrames) {
    perfCount("syncplay.queuedConfirmedFrames", queued);
  }
  const backlog = stats.recoveryBacklogTicks;
  if (backlog !== undefined && (backlog !== previous.recoveryBacklogTicks || confirmationMs > 0)) {
    perfCount("syncplay.backlogTicks", backlog);
  }
}

export class MatchController {
  private readonly runner: SyncplayRunner<YardInput, YardRender, never, LocalPredictionView3D<YardLocalPose>>;
  private input: YardInput = NEUTRAL_INPUT;
  private inputSampler: ((frame: number) => YardInput) | null = null;
  private sampled: { readonly input: YardInput; readonly frame: number } | null = null;
  private view: MatchSnapshot = {
    status: "idle", error: null, errorDetails: null, render: null, localSlot: 0,
    roomCode: null, crew: { occupied: null, capacity: MAX_PLAYERS },
  };
  private lastPumpMs: number | null = null;
  /** Solo only: the pause menu holds the yard still (src/game/playGate.ts soloPaused). */
  private paused = false;
  private request: MatchRequest | null = null;
  private sessionRevision = 0;
  private pendingIdleRejoin: {
    readonly roomCode: string | null;
    readonly fallbackToCreate: boolean;
    readonly revision: number;
  } | null = null;
  private rejoiningAfterIdle = false;
  private creatingReplacementRoom = false;
  private sessionReachedLive = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: MatchDeps) {
    this.runner = createSyncplayRunner<
      YardGameState,
      YardInput,
      unknown,
      YardState,
      YardRender,
      never,
      YardLocalPose,
      LocalPredictionView3D<YardLocalPose>
    >({
      inputOwnership: YARD_INPUT_OWNERSHIP,
      runtimeFactory: createYardRuntime,
      defaultInput: NEUTRAL_INPUT,
      encodeInput: encodeYardInput,
      decodeInput: decodeYardInput,
      predictionMode: "local-only",
      localPrediction: createYardLocalPrediction(),
      localInputForTick: (slot, frame) => {
        const input = normalizeYardInput(this.inputSampler ? this.inputSampler(frame) : this.input);
        this.sampled = { input, frame };
        recordSampledInput(input, frame, slot);
        return input;
      },
      presentation: { project: projectYard, interpolate: interpolateYard },
      // Runner settings. Each one that is not a Syncplay default has a reason. Pacing, step
      // budgets, input history, 60/120Hz local prediction smoothing, and hidden-tab quorum
      // relief / in-place snapshot resync all use Syncplay defaults (6.0.0-rc.201). Do not set
      // maxConfirmedFramesPerTurn: it turns off the confirmed frame time budget.
      //
      // Networked rooms run `predictionMode: "local-only"` so heavy 3D physics collapses advance
      // strictly on confirmed frames (zero full-world rollbacks), while `createLocalPrediction3D`
      // replays pending local movement/look against Syncplay's read-only PhysicsQueryView3D.
      //
      // Hidden solo rooms (no peer donor) cleanly suspend after SOLO_HIDDEN_SUSPEND_MS and
      // rejoin automatically on visibility return or confirmed-queue overflow.
      backgroundPolicy: {
        mode: "auto",
        suspend: {
          soloAfterMs: SOLO_HIDDEN_SUSPEND_MS,
          reconnect: async ({ roomCode }, signal) => {
            this.rejoiningAfterIdle = true;
            this.creatingReplacementRoom = false;
            const targetCode = roomCode ?? (this.request?.kind === "join" ? this.request.code : undefined);
            const fallbackToCreate = shouldFallbackToCreate(this.request);
            if (targetCode) {
              try {
                return await this.deps.joinRoomTransport(targetCode);
              } catch (error) {
                if (signal.aborted || !fallbackToCreate || !isRoomExpiredError(error)) {
                  throw error;
                }
              }
            }
            if (!signal.aborted) {
              this.rejoiningAfterIdle = false;
              this.creatingReplacementRoom = true;
              this.sessionReachedLive = false;
              this.request = { kind: "create" };
              this.view = { ...this.view, roomCode: null };
            }
            return this.deps.createRoomTransport();
          },
        },
        ...(this.deps.visibilitySource ? { visibilitySource: this.deps.visibilitySource } : {}),
      },
      // The game reads only the newest render state, not the confirmed frame queue.
      retainConfirmedPresentation: false,
      // Donor snapshots for late joiners encode in a worker, not on the game thread.
      checkpointArchiveWorker: typeof Worker === "function"
        ? () => new Worker(new URL("./checkpointArchive.worker.ts", import.meta.url), { type: "module" })
        : undefined,
      performanceDiagnostics: {
        onUpdate(sample) {
          if (!perfActive()) return;
          if (sample.captureMs > 0) perfCount("syncplay.captureMs", sample.captureMs);
          if (sample.restoreMs > 0) perfCount("syncplay.restoreMs", sample.restoreMs);
          if (sample.checksumMs > 0) perfCount("syncplay.checksumMs", sample.checksumMs);
          if (sample.projectionMs > 0) perfCount("syncplay.projectionMs", sample.projectionMs);
          if (sample.predictedTicks > 0) perfCount("syncplay.predictedTicks", sample.predictedTicks);
          if (sample.replayedTicks > 0) perfCount("syncplay.replayedTicks", sample.replayedTicks);
        },
      },
    });
    let previousNetStats: NetStats = null;
    let previousDroppedTicks = 0;
    this.runner.subscribe((snapshot) => {
      if (perfActive()) recordNetworkWork(snapshot.netStats, previousNetStats);
      previousNetStats = snapshot.netStats;
      const droppedTicks = snapshot.localView?.droppedTicks ?? 0;
      if (droppedTicks > 0) {
        if (perfActive()) perfCount("syncplay.localPredictionDroppedTicks", droppedTicks);
        if (import.meta.env.DEV && droppedTicks !== previousDroppedTicks) {
          console.warn(
            `[wreck-yard] local prediction clipped ${droppedTicks} unconfirmed input ticks (pending=${snapshot.localView!.pendingCount})`,
          );
        }
      }
      previousDroppedTicks = droppedTicks;
      const previous = this.view;
      const status = matchStatus(snapshot, previous.status);
      const selected = snapshot.interpolatedRenderState ?? snapshot.renderState;
      const withLocal = selected && snapshot.localView
        ? applyYardLocalPrediction(selected, snapshot.localSlot, snapshot.localView)
        : selected;
      const render = withLocal ? crewRender(withLocal, snapshot) : null;
      const roomCode = snapshot.roomCode ?? null;
      const crew = crewPresence(snapshot);

      // A live networked room that closes or exhausts transport reconnects while idle smoothly
      // rejoins on return instead of showing a Game Error.
      if (
        snapshot.lifecycle.state === "failed"
        && previous.status === "live"
        && this.request?.kind !== "solo"
        && isIdleDisconnectError(snapshot.lifecycle.error)
      ) {
        const target = {
          roomCode: roomCode ?? previous.roomCode ?? (this.request?.kind === "join" ? this.request.code : null),
          fallbackToCreate: shouldFallbackToCreate(this.request),
          revision: this.sessionRevision,
        };
        this.pendingIdleRejoin = target;
        this.view = {
          status: "connecting",
          render: previous.render,
          roomCode: target.roomCode,
          crew: { occupied: null, capacity: crew.capacity },
          localSlot: snapshot.localSlot,
          error: null,
          errorDetails: null,
          reconnecting: true,
        };
        this.publish();
        if (this.isVisible()) {
          queueMicrotask(() => { void this.resumePendingRejoin(target.revision); });
        }
        return;
      }

      if (status === "live") {
        this.rejoiningAfterIdle = false;
        this.creatingReplacementRoom = false;
        this.sessionReachedLive = true;
      }
      const wasCreatingReplacement = snapshot.lifecycle.state === "failed" ? this.creatingReplacementRoom : false;
      const wasLiveSession = snapshot.lifecycle.state === "failed"
        ? (this.sessionReachedLive && !wasCreatingReplacement)
        : false;
      const wasRejoining = snapshot.lifecycle.state === "failed"
        ? (this.rejoiningAfterIdle || (wasLiveSession && previous.reconnecting === true))
        : false;
      const wasOpeningRoom = !wasLiveSession
        && previous.status === "connecting"
        && this.request?.kind !== "solo";
      if (snapshot.lifecycle.state === "failed") {
        this.rejoiningAfterIdle = false;
        this.creatingReplacementRoom = false;
        this.sessionReachedLive = false;
      }

      const failure = snapshot.lifecycle.state === "failed"
        ? formatMatchError(snapshot.lifecycle.error, {
            roomCode: roomCode
              ?? errorRoomCodeOf(snapshot.lifecycle.error)
              ?? (this.request?.kind === "join" ? this.request.code : previous.roomCode),
            openingRoom: wasOpeningRoom,
            rejoiningAfterIdle: wasRejoining,
            joiningByCode: this.request?.kind === "join",
            creatingReplacementRoom: wasCreatingReplacement,
          })
        : null;

      const reconnecting = status === "connecting"
        && (this.rejoiningAfterIdle || this.creatingReplacementRoom || this.pendingIdleRejoin !== null || snapshot.connection === "reconnecting");
      this.view = {
        status,
        render: reconnecting ? (previous.render ?? render) : render,
        roomCode: reconnecting ? (roomCode ?? previous.roomCode) : roomCode,
        crew,
        localSlot: snapshot.localSlot,
        error: failure?.error ?? null,
        errorDetails: failure?.details ?? null,
        reconnecting,
      };
      if (status !== previous.status || this.view.roomCode !== previous.roomCode || this.view.error !== previous.error
        || this.view.reconnecting !== previous.reconnecting
        || crew.occupied !== previous.crew.occupied || crew.capacity !== previous.crew.capacity
        || rosterChanged(previous.render, this.view.render)) this.publish();
    });
  }

  /** Status, room, and crew changes. Read frame updates through getRender(). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** The input that Syncplay read during the last pump, or null if it read none. */
  get sampledInput(): { readonly input: YardInput; readonly frame: number } | null { return this.sampled; }

  /** A new session clears presentation effects. Rollback keeps this value. */
  get sessionGeneration(): number { return this.sessionRevision; }

  setInput(input: YardInput): void {
    this.inputSampler = null;
    this.input = normalizeYardInput(input);
  }

  /**
   * Supply a per-tick input sampler called once for each scheduled simulation tick.
   * Discrete taps and bounded pulses should be sampled and consumed here so multi-tick
   * catch-up bursts after a frame stall never repeat a one-shot action.
   */
  setInputSampler(sampler: ((frame: number) => YardInput) | null): void {
    this.inputSampler = sampler;
  }

  /** The latest render state. Returns sub-tick interpolated state when active. */
  getRender(): YardRender | null {
    return this.view.render;
  }

  async start(request: MatchRequest): Promise<void> {
    this.pendingIdleRejoin = null;
    this.rejoiningAfterIdle = false;
    this.creatingReplacementRoom = false;
    this.sessionReachedLive = false;
    this.resetControls();
    this.request = request;
    // restart() replaces any active or in-flight run without emitting intermediate 'idle'/'stopped' states.
    await this.runner.restart(this.startOptions(request)).catch(() => {
      // The runner publishes failures and closes cancelled transports.
    });
  }

  /** Called when the document returns to visible so a transport-level idle disconnect rejoins smoothly. */
  resumeIfDisconnected(): void {
    if (!this.pendingIdleRejoin || !this.isVisible()) return;
    void this.resumePendingRejoin(this.pendingIdleRejoin.revision);
  }

  private isVisible(): boolean {
    if (this.deps.visibilitySource) return this.deps.visibilitySource.isVisible();
    return typeof document === "undefined" || document.visibilityState !== "hidden";
  }

  private async resumePendingRejoin(expectedRevision: number): Promise<void> {
    const target = this.pendingIdleRejoin;
    if (!target || target.revision !== expectedRevision) return;
    this.pendingIdleRejoin = null;
    this.resetControls();
    const attemptRevision = this.sessionRevision;
    this.rejoiningAfterIdle = true;
    this.creatingReplacementRoom = false;
    const connect = async (): Promise<SyncplayRunnerTransport> => {
      if (target.roomCode) {
        try {
          return await this.deps.joinRoomTransport(target.roomCode);
        } catch (error) {
          if (this.sessionRevision !== attemptRevision || !target.fallbackToCreate || !isRoomExpiredError(error)) {
            throw error;
          }
        }
      }
      if (this.sessionRevision === attemptRevision) {
        this.rejoiningAfterIdle = false;
        this.creatingReplacementRoom = true;
        this.sessionReachedLive = false;
        this.request = { kind: "create" };
        this.view = { ...this.view, roomCode: null };
      }
      return this.deps.createRoomTransport();
    };
    await this.runner.restart({ mode: "networked", connect, checksumMode: "events-only" }).catch(() => {
      // The runner publishes failures and closes cancelled transports.
    });
  }

  private startOptions(request: MatchRequest): SyncplayRunnerStartOptions<YardInput> {
    if (request.kind === "solo") {
      const room = yardRoomOptions(1);
      return {
        mode: "offline", identity: room.runtimeIdentity, sessionConfigBytes: room.sessionConfigBytes,
        playerCount: 1, localSlot: 0,
      };
    }

    const connect = () => {
      switch (request.kind) {
        case "quick": return this.deps.quickMatchTransport();
        case "create": return this.deps.createRoomTransport();
        case "join": return this.deps.joinRoomTransport(request.code);
      }
    };
    // The room still requests confirmed checksums on its own cadence.
    return { mode: "networked", connect, checksumMode: "events-only" };
  }

  /**
   * Holds a solo match still, or lets it run again. A room cannot pause for one
   * player, so this has no effect there. start() and stop() clear it.
   */
  setPaused(paused: boolean): void {
    const lifecycle = this.runner.lifecycle;
    this.paused = paused && lifecycle.state === "running" && lifecycle.mode === "offline";
  }

  isPaused(): boolean {
    return this.paused;
  }

  /** Advance by wall clock. Returns true when at least one frame was produced. */
  pump(nowMs: number): boolean {
    this.sampled = null;
    if (this.runner.status === "stopped" || this.paused) {
      // No clock while paused, so the first pump after resume does not catch up.
      this.lastPumpMs = null;
      return false;
    }
    const before = this.view.render?.frame ?? -1;
    const elapsedMs =
      this.lastPumpMs === null ? 0 : Math.max(0, nowMs - this.lastPumpMs);
    this.lastPumpMs = nowMs;
    // A throwing step halts the runner, which publishes its "error" status
    // to the subscriber above, then rethrows here.
    const timing = beginPhase('frame.pump');
    try { this.runner.update(elapsedMs); }
    finally { endPhase('frame.pump', timing); }
    return (this.view.render?.frame ?? -1) > before;
  }

  snapshot(): MatchSnapshot {
    return this.view;
  }

  dismissError(): void {
    if (this.view.status === "error") this.stop();
  }

  stop(): void {
    this.pendingIdleRejoin = null;
    this.rejoiningAfterIdle = false;
    this.creatingReplacementRoom = false;
    this.sessionReachedLive = false;
    this.resetControls();
    this.request = null;
    this.runner.stop();
  }

  private resetControls(): void {
    resetPerfInput();
    this.sessionRevision += 1;
    this.lastPumpMs = null;
    this.sampled = null;
    this.paused = false;
  }

  private publish(): void {
    for (const listener of this.listeners) listener();
  }
}
