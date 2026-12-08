/** The stages of the first load, in order. */
export type LoadStage = 'connecting' | 'building' | 'settling' | 'ready';

export interface LoadProgress {
  readonly stage: LoadStage;
  /** Share of the whole load done, from 0 to 1. */
  readonly fraction: number;
}

/**
 * When the scene counts as settled. It renders this many frames after its bodies appear, and the
 * last `smoothFrames` of them each take at most `smoothMs`. Shaders compile and textures upload
 * during those frames, behind the loading screen. After `maxWaitMs` it counts as settled anyway,
 * so a slow device still gets to play.
 */
export const LOAD_SETTLE = { frames: 45, smoothFrames: 12, smoothMs: 40, maxWaitMs: 6000 } as const;

export interface SettleState {
  readonly frames: number;
  readonly smoothRun: number;
  readonly startedAtMs: number | null;
}

export const INITIAL_SETTLE: SettleState = { frames: 0, smoothRun: 0, startedAtMs: null };

/** One rendered frame of the scene: whether the yard is in it, and how long the frame took. */
export interface SceneFrame {
  readonly hasRender: boolean;
  readonly bodies: number;
  readonly deltaMs: number;
  readonly nowMs: number;
}

export function nextSettle(state: SettleState, frame: SceneFrame): SettleState {
  if (!frame.hasRender || frame.bodies === 0) return INITIAL_SETTLE;
  return {
    frames: state.frames + 1,
    smoothRun: frame.deltaMs <= LOAD_SETTLE.smoothMs ? state.smoothRun + 1 : 0,
    startedAtMs: state.startedAtMs ?? frame.nowMs,
  };
}

/** The scene part of the load. The room part (connecting) comes from the match status. */
export function sceneProgress(state: SettleState, nowMs: number): LoadProgress {
  if (state.startedAtMs === null) return { stage: 'building', fraction: 0.45 };
  const settled = (state.frames >= LOAD_SETTLE.frames && state.smoothRun >= LOAD_SETTLE.smoothFrames)
    || nowMs - state.startedAtMs >= LOAD_SETTLE.maxWaitMs;
  if (settled) return { stage: 'ready', fraction: 1 };
  return { stage: 'settling', fraction: 0.45 + 0.55 * Math.min(0.99, state.frames / LOAD_SETTLE.frames) };
}

/** The load as the player sees it: the room first, then the scene. */
export function loadProgress(status: 'idle' | 'connecting' | 'live' | 'error', scene: LoadProgress): LoadProgress {
  if (status !== 'live') return { stage: 'connecting', fraction: status === 'connecting' ? 0.25 : 0.1 };
  return scene;
}
