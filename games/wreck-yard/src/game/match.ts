import type { LocalPredictionView3D } from "@series-inc/rundot-syncplay";
import {
  createSyncplayRunner,
  type SyncplayRunner,
  type SyncplayRunnerSnapshot,
  type SyncplayRunnerStartOptions,
  type SyncplayRunnerTransport,
} from "@series-inc/rundot-syncplay/browser";
import {
  applyYardLocalPrediction,
  createYardLocalPrediction,
  YardLocalSmoother,
  type YardLocalPose,
} from "./localPrediction";
import { recordSampledInput, resetPerfInput } from "../perf/localInput";
import { beginPhase, endPhase, perfActive, perfCount } from "../perf/recorder";
import {
  decodeYardInput,
  encodeYardInput,
  NEUTRAL_INPUT,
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
  | { readonly kind: "join"; readonly code: string };

export type RoomRequest = Exclude<MatchRequest, { readonly kind: "solo" }>;

export type MatchStatus = "idle" | "connecting" | "live" | "error";

export interface MatchErrorDetails {
  readonly title: string;
  readonly message: string;
  readonly technical: string;
  readonly code?: string;
  readonly isServerError: boolean;
  readonly roomCode?: string | null;
  readonly hideRetry?: boolean;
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
  if (snapshot.status === 'offline') return render;
  const players = render.players.filter((player) => {
    const presence = snapshot.presence?.[player.slot];
    return presence === 'human' || presence === 'substituted'
      || ((presence === undefined || presence === 'unknown') && snapshot.ready && player.slot === snapshot.localSlot);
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
  /** Override visibility check for tests; defaults to document.visibilityState !== "hidden". */
  readonly isDocumentVisible?: () => boolean;
}

const IDLE_DISCONNECT_CODES = new Set([
  "transport.room-closed",
  "transport.reconnect-exhausted",
  "client.confirmed-queue-overflow",
]);

/**
 * How long a hidden networked tab stays connected before proactively suspending and rejoining
 * from a fresh snapshot on return:
 * - Multi-player rooms (>1 occupied seat): 30s — short Alt-Tabs stay seamless, while longer
 *   absences avoid piling up hundreds of physics frames or stalling late-joiner donor snapshots.
 * - Solo-occupied rooms (1 seat): 3 minutes — preserves the yard across normal Alt-Tabs while
 *   still suspending well before Syncplay's 16,384-frame (~9.1 min) confirmed queue overflow.
 */
export const HIDDEN_SUSPEND_MULTIPLAYER_MS = 30_000;
export const HIDDEN_SUSPEND_SOLO_ROOM_MS = 180_000;
/**
 * If OS sleep or background timer throttling prevented the hidden suspend timer from firing,
 * returning to a visible tab with at least this many queued confirmed frames rejoins from a
 * fresh snapshot immediately instead of fast-forwarding thousands of physics ticks.
 */
export const RETURN_RESYNC_MULTIPLAYER_TICKS = 600;
export const RETURN_RESYNC_SOLO_ROOM_TICKS = 3_600;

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

export function isIdleDisconnectError(cause: unknown): boolean {
  const code = errorCodeOf(cause);
  return code !== undefined && IDLE_DISCONNECT_CODES.has(code);
}

export function isRoomExpiredError(cause: unknown): boolean {
  let current: unknown = cause;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    const code = errorCodeOf(current);
    if (code !== undefined && ROOM_EXPIRED_CODES.has(code)) return true;
    const message = current instanceof Error ? current.message : typeof current === "string" ? current : undefined;
    if (message && /\b(?:ROOM_NOT_FOUND|ROOM_ENDED|ROOM_CLOSING)\b/i.test(message)) return true;
    current = typeof current === "object" && "cause" in current ? current.cause : undefined;
  }
  return false;
}

export function formatMatchError(
  cause: unknown,
  context?: { roomCode?: string | null; openingRoom?: boolean; rejoiningAfterIdle?: boolean },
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

  if (isIdleDisconnectError(cause)) {
    const message = code === "client.confirmed-queue-overflow"
      ? "Your session fell too far behind while idle. Retry to rejoin or start a new room."
      : "Your connection to the room closed while idle. Retry to rejoin or start a new room.";
    return {
      error: technical,
      details: {
        title: "Session Expired While Idle",
        message,
        technical,
        code,
        isServerError: true,
        roomCode: context?.roomCode,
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
    },
  };
}

function matchStatus(snapshot: SyncplayRunnerSnapshot<YardRender, unknown>, previous: MatchStatus): MatchStatus {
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
  private readonly localSmoother = new YardLocalSmoother();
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
  private suspendingForIdle = false;
  private hiddenSinceMs: number | null = null;
  private hiddenSuspendTimer: ReturnType<typeof setTimeout> | null = null;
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
        const input = this.inputSampler ? this.inputSampler(frame) : this.input;
        this.sampled = { input, frame };
        recordSampledInput(input, frame, slot);
        return input;
      },
      presentation: { project: projectYard, interpolate: interpolateYard },
      // Runner settings. Each one that is not a Syncplay default has a reason. Pacing, step
      // budgets and input history use the Syncplay defaults (6.0.0-rc.178): in a browser, solo
      // steps and confirmed frames each get a time budget per frame. Do not set
      // maxConfirmedFramesPerTurn: it turns off the confirmed frame time budget.
      //
      // Networked rooms run `predictionMode: "local-only"` so heavy 3D physics collapses advance
      // strictly on confirmed frames (zero full-world rollbacks), while `createLocalPrediction3D`
      // replays pending local movement/look against Syncplay's read-only PhysicsQueryView3D.
      //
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
    this.runner.subscribe((snapshot) => {
      if (this.suspendingForIdle) return;
      if (perfActive()) recordNetworkWork(snapshot.netStats, previousNetStats);
      previousNetStats = snapshot.netStats;
      const previous = this.view;
      const status = matchStatus(snapshot, previous.status);
      const selected = snapshot.interpolatedRenderState ?? snapshot.renderState;
      const withLocal = selected && snapshot.localView
        ? applyYardLocalPrediction(
            selected,
            snapshot.localSlot,
            snapshot.localView,
            this.localSmoother.sample(snapshot.localSlot, snapshot.localView, this.lastPumpMs ?? 0),
          )
        : selected;
      const render = withLocal ? crewRender(withLocal, snapshot) : null;
      const roomCode = snapshot.roomCode ?? null;
      const crew = crewPresence(snapshot);

      // A live networked room that drops or overflows its confirmed queue while idle/backgrounded
      // smoothly rejoins from a fresh snapshot on return instead of showing a Game Error.
      if (
        snapshot.lifecycle.state === "failed"
        && previous.status === "live"
        && this.request?.kind !== "solo"
        && isIdleDisconnectError(snapshot.lifecycle.error)
      ) {
        this.clearHiddenSuspendTimer();
        const target = {
          roomCode: roomCode ?? previous.roomCode ?? (this.request?.kind === "join" ? this.request.code : null),
          fallbackToCreate: this.request?.kind !== "join",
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

      if (status === "live") this.rejoiningAfterIdle = false;
      const wasRejoining = snapshot.lifecycle.state === "failed" ? this.rejoiningAfterIdle : false;
      if (snapshot.lifecycle.state === "failed") this.rejoiningAfterIdle = false;

      const failure = snapshot.lifecycle.state === "failed"
        ? formatMatchError(snapshot.lifecycle.error, {
            roomCode: roomCode ?? previous.roomCode ?? (this.request?.kind === "join" ? this.request.code : null),
            openingRoom: previous.status === "connecting" && this.request?.kind !== "solo",
            rejoiningAfterIdle: wasRejoining,
          })
        : null;

      const reconnecting = status === "connecting" && (this.rejoiningAfterIdle || this.pendingIdleRejoin !== null);
      this.view = {
        status,
        render: reconnecting ? (render ?? previous.render) : render,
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

      if (
        this.view.status === "live"
        && this.request?.kind !== "solo"
        && !this.isVisible()
        && (previous.status !== "live" || crew.occupied !== previous.crew.occupied)
      ) {
        this.scheduleHiddenSuspend();
      }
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
    this.input = input;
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
    this.clearHiddenSuspendTimer();
    this.hiddenSinceMs = null;
    this.pendingIdleRejoin = null;
    this.rejoiningAfterIdle = false;
    this.resetControls();
    this.request = request;
    // restart() replaces any active or in-flight run without emitting intermediate 'idle'/'stopped' states.
    await this.runner.restart(this.startOptions(request)).catch(() => {
      // The runner publishes failures and closes cancelled transports.
    });
  }

  /**
   * Notify the controller of document visibility changes so backgrounded networked tabs
   * suspend before accumulating a huge confirmed backlog and rejoin from a fresh snapshot on return.
   */
  onVisibilityChange(visible: boolean): void {
    if (!visible) {
      if (this.hiddenSinceMs === null) this.hiddenSinceMs = Date.now();
      this.scheduleHiddenSuspend();
      return;
    }

    const hiddenMs = this.hiddenSinceMs !== null ? Math.max(0, Date.now() - this.hiddenSinceMs) : 0;
    this.hiddenSinceMs = null;
    this.clearHiddenSuspendTimer();

    if (this.pendingIdleRejoin) {
      void this.resumePendingRejoin(this.pendingIdleRejoin.revision);
      return;
    }

    if (this.view.status === "live" && this.request?.kind !== "solo") {
      const queued = this.runner.netStats?.queuedConfirmedFrames ?? 0;
      if (hiddenMs >= this.hiddenSuspendLimitMs() || queued >= this.returnResyncThresholdTicks()) {
        this.suspendForIdle(true);
      }
    }
  }

  /** Called when the document returns to visible so a hidden-tab idle disconnect rejoins smoothly. */
  resumeIfDisconnected(): void {
    if (!this.isVisible()) return;
    this.onVisibilityChange(true);
  }

  private isMultiplayerRoom(): boolean {
    return (this.view.crew.occupied ?? 1) > 1;
  }

  private hiddenSuspendLimitMs(): number {
    return this.isMultiplayerRoom() ? HIDDEN_SUSPEND_MULTIPLAYER_MS : HIDDEN_SUSPEND_SOLO_ROOM_MS;
  }

  private returnResyncThresholdTicks(): number {
    return this.isMultiplayerRoom() ? RETURN_RESYNC_MULTIPLAYER_TICKS : RETURN_RESYNC_SOLO_ROOM_TICKS;
  }

  private clearHiddenSuspendTimer(): void {
    if (this.hiddenSuspendTimer !== null) {
      clearTimeout(this.hiddenSuspendTimer);
      this.hiddenSuspendTimer = null;
    }
  }

  private scheduleHiddenSuspend(): void {
    this.clearHiddenSuspendTimer();
    if (this.view.status !== "live" || this.request?.kind === "solo" || this.isVisible()) return;
    const startedAt = this.hiddenSinceMs ?? Date.now();
    this.hiddenSinceMs = startedAt;
    const remainingMs = Math.max(0, this.hiddenSuspendLimitMs() - (Date.now() - startedAt));
    const expectedRevision = this.sessionRevision;
    this.hiddenSuspendTimer = setTimeout(() => {
      this.hiddenSuspendTimer = null;
      if (this.sessionRevision !== expectedRevision || this.isVisible()) return;
      this.suspendForIdle(false);
    }, remainingMs);
  }

  private suspendForIdle(immediateRejoin: boolean): void {
    if (this.view.status !== "live" || this.request?.kind === "solo") return;
    this.clearHiddenSuspendTimer();
    const target = {
      roomCode: this.view.roomCode ?? (this.request?.kind === "join" ? this.request.code : null),
      fallbackToCreate: this.request?.kind !== "join",
      revision: this.sessionRevision,
    };
    this.pendingIdleRejoin = target;
    const previous = this.view;
    this.suspendingForIdle = true;
    try {
      this.runner.stop();
    } finally {
      this.suspendingForIdle = false;
    }
    this.lastPumpMs = null;
    this.localSmoother.reset();
    this.sampled = null;
    this.view = {
      status: "connecting",
      render: previous.render,
      roomCode: target.roomCode,
      crew: { occupied: null, capacity: previous.crew.capacity },
      localSlot: previous.localSlot,
      error: null,
      errorDetails: null,
      reconnecting: true,
    };
    this.publish();
    if (immediateRejoin || this.isVisible()) {
      queueMicrotask(() => { void this.resumePendingRejoin(target.revision); });
    }
  }

  private isVisible(): boolean {
    if (this.deps.isDocumentVisible) return this.deps.isDocumentVisible();
    return typeof document === "undefined" || document.visibilityState !== "hidden";
  }

  private async resumePendingRejoin(expectedRevision: number): Promise<void> {
    const target = this.pendingIdleRejoin;
    if (!target || target.revision !== expectedRevision) return;
    this.pendingIdleRejoin = null;
    this.resetControls();
    const attemptRevision = this.sessionRevision;
    this.rejoiningAfterIdle = true;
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
    this.clearHiddenSuspendTimer();
    this.hiddenSinceMs = null;
    this.pendingIdleRejoin = null;
    this.rejoiningAfterIdle = false;
    this.resetControls();
    this.request = null;
    this.runner.stop();
  }

  private resetControls(): void {
    resetPerfInput();
    this.sessionRevision += 1;
    this.lastPumpMs = null;
    this.localSmoother.reset();
    this.sampled = null;
    this.paused = false;
  }

  private publish(): void {
    for (const listener of this.listeners) listener();
  }
}
