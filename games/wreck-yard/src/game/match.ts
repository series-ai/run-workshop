import {
  createSyncplayRunner,
  type SyncplayRunner,
  type SyncplayRunnerSnapshot,
  type SyncplayRunnerStartOptions,
  type SyncplayRunnerTransport,
} from "@series-inc/rundot-syncplay/browser";
import { recordSampledInput, resetPerfInput } from "../perf/localInput";
import { beginPhase, endPhase, perfActive, perfCount } from "../perf/recorder";
import {
  decodeYardInput,
  encodeYardInput,
  NEUTRAL_INPUT,
  type YardInput,
} from "../sim/input";
import { MAX_PLAYERS, TICK_RATE } from "../sim/constants";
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

function crewPresence(snapshot: SyncplayRunnerSnapshot<YardRender>): CrewPresence {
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

function crewRender(render: YardRender, snapshot: SyncplayRunnerSnapshot<YardRender>): YardRender {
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
  readonly denseRubbleProfile?: boolean;
  /** Override visibility check for tests; defaults to document.visibilityState !== "hidden". */
  readonly isDocumentVisible?: () => boolean;
}

const IDLE_DISCONNECT_CODES = new Set([
  "transport.room-closed",
  "transport.reconnect-exhausted",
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
    return {
      error: technical,
      details: {
        title: "Session Expired While Idle",
        message: "Your connection to the room closed while idle. Retry to rejoin or start a new room.",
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

function matchStatus(snapshot: SyncplayRunnerSnapshot<YardRender>, previous: MatchStatus): MatchStatus {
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

const TICK_MS = 1000 / TICK_RATE;
/** Solo: a smoothed sim step longer than half a tick limits a pump to one step. */
const HEAVY_SOLO_STEP_MS = TICK_MS / 2;
/** Weight of the newest pump in the smoothed solo step time. */
const SOLO_STEP_SMOOTHING = 0.25;
/** Most confirmed frames a room applies in one turn (default profile). */
const ROOM_CONFIRMED_FRAMES_PER_TURN = 4;

export class MatchController {
  private readonly runner: SyncplayRunner<YardInput, YardRender, never>;
  private input: YardInput = NEUTRAL_INPUT;
  private sampled: { readonly input: YardInput; readonly frame: number } | null = null;
  private view: MatchSnapshot = {
    status: "idle", error: null, errorDetails: null, render: null, localSlot: 0,
    roomCode: null, crew: { occupied: null, capacity: MAX_PLAYERS },
  };
  private lastPumpMs: number | null = null;
  /** Smoothed wall time (ms) of one sim step in solo play. See HEAVY_SOLO_STEP_MS. */
  private soloStepMs = 0;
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
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: MatchDeps) {
    this.runner = createSyncplayRunner<
      YardGameState,
      YardInput,
      unknown,
      YardState,
      YardRender,
      never
    >({
      inputOwnership: YARD_INPUT_OWNERSHIP,
      runtimeFactory: createYardRuntime,
      defaultInput: NEUTRAL_INPUT,
      encodeInput: encodeYardInput,
      decodeInput: decodeYardInput,
      localInputForTick: (slot, frame) => {
        this.sampled = { input: this.input, frame };
        recordSampledInput(this.input, frame, slot);
        return this.input;
      },
      presentation: { project: projectYard, interpolate: interpolateYard },
      // Runner settings. Each one that is not a Syncplay default has a reason. TEMPORARY marks a
      // setting that Syncplay will replace with a better default; the number is the item in the
      // Syncplay optimization thread. Remove the setting when that item ships.
      //
      // The game reads only the newest render state, not the confirmed frame queue.
      retainConfirmedPresentation: false,
      // Donor snapshots for late joiners encode in a worker, not on the game thread.
      checkpointArchiveWorker: typeof Worker === "function"
        ? () => new Worker(new URL("./checkpointArchive.worker.ts", import.meta.url), { type: "module" })
        : undefined,
      // TEMPORARY (item 3, a solo step time budget): at most 2 solo steps per frame (default 8).
      // pump() also limits a frame to 1 step while steps are heavy.
      maxOfflineStepsPerUpdate: 2,
      // TEMPORARY (item 4, limited room defaults): a turn applies at most this many confirmed
      // frames (default: all), and the rest wait for the next turn. So a frame in a heavy collapse
      // does not run many sim steps at once. Dense rubble (a slow device) takes 2.
      maxConfirmedFramesPerTurn: deps.denseRubbleProfile ? 2 : ROOM_CONFIRMED_FRAMES_PER_TURN,
      // TEMPORARY (item 4): a slow device predicts at most 4 ticks (default 8).
      ...(deps.denseRubbleProfile ? { maxPredictionTicks: 4 } : {}),
      // TEMPORARY (item 5, limited input history): keep 128 frames of input history (default:
      // all, about 1.4 KiB per tick, 76 MiB in a 30-minute match). The game does not call
      // exportReplay(), which needs the full history.
      maxInputRetentionFrames: 128,
      // TEMPORARY (item 4): at most 2 paced prediction steps per pump (default 4).
      pacing: { maxStepsPerPump: 2 },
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
      if (perfActive()) recordNetworkWork(snapshot.netStats, previousNetStats);
      previousNetStats = snapshot.netStats;
      const previous = this.view;
      const status = matchStatus(snapshot, previous.status);
      const selected = snapshot.interpolatedRenderState ?? snapshot.renderState;
      const render = selected ? crewRender(selected, snapshot) : null;
      const roomCode = snapshot.roomCode ?? null;
      const crew = crewPresence(snapshot);

      // A live networked room that drops while idle/backgrounded (transport.room-closed or
      // transport.reconnect-exhausted) smoothly rejoins on return instead of showing a Game Error.
      if (
        snapshot.lifecycle.state === "failed"
        && previous.status === "live"
        && this.request?.kind !== "solo"
        && isIdleDisconnectError(snapshot.lifecycle.error)
      ) {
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
    this.input = input;
  }

  /** The latest render state. Returns sub-tick interpolated state when active. */
  getRender(): YardRender | null {
    return this.view.render;
  }

  async start(request: MatchRequest): Promise<void> {
    this.pendingIdleRejoin = null;
    this.rejoiningAfterIdle = false;
    this.resetControls();
    this.request = request;
    // restart() replaces any active or in-flight run without emitting intermediate 'idle'/'stopped' states.
    await this.runner.restart(this.startOptions(request)).catch(() => {
      // The runner publishes failures and closes cancelled transports.
    });
  }

  /** Called when the document returns to visible so a hidden-tab idle disconnect rejoins smoothly. */
  resumeIfDisconnected(): void {
    const target = this.pendingIdleRejoin;
    if (!target || !this.isVisible()) return;
    void this.resumePendingRejoin(target.revision);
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
    // TEMPORARY (Syncplay item 3, a solo step time budget in the runner): while sim steps are
    // heavy, one solo pump runs at most one step. The sim then runs a little slower than the wall
    // clock, and a heavy tick does not make the next frame two ticks long. Rooms keep the full
    // delta, because it drives the network clock.
    const lifecycle = this.runner.lifecycle;
    const solo = "mode" in lifecycle && lifecycle.mode === "offline";
    const deltaMs = solo && this.soloStepMs > HEAVY_SOLO_STEP_MS ? Math.min(elapsedMs, TICK_MS) : elapsedMs;
    // A throwing step halts the runner, which publishes its "error" status
    // to the subscriber above, then rethrows here.
    const timing = beginPhase('frame.pump');
    const startedMs = performance.now();
    try { this.runner.update(deltaMs); }
    finally { endPhase('frame.pump', timing); }
    const steps = (this.view.render?.frame ?? -1) - before;
    if (solo && steps > 0) {
      const stepMs = (performance.now() - startedMs) / steps;
      this.soloStepMs += (stepMs - this.soloStepMs) * SOLO_STEP_SMOOTHING;
    }
    return steps > 0;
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
    this.resetControls();
    this.request = null;
    this.runner.stop();
  }

  private resetControls(): void {
    resetPerfInput();
    this.sessionRevision += 1;
    this.lastPumpMs = null;
    this.soloStepMs = 0;
    this.sampled = null;
    this.paused = false;
  }

  private publish(): void {
    for (const listener of this.listeners) listener();
  }
}
