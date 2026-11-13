/**
 * @file frameTimeline.ts - Opt-in diagnostic frame timeline.
 * Bounded circular buffer for frame and outside event diagnostics.
 */

/**
 * Phase cost nesting documentation:
 * 1. The totalCpuMs value measures the full frame callback.
 * 2. The following costs do not overlap:
 *    - sessionUpdateCostMs measures simulation update.
 *    - shuttleLightingCostMs measures shuttle lighting update.
 *    - trafficListenerCostMs measures traffic frame listener.
 *    - scenePreparationCostMs measures scene and lighting preparation.
 *    - composerCostMs measures composer render submission.
 *    - hudCostMs measures HUD updates.
 * 3. Probe costs are nested in shuttle lighting and the traffic listener.
 */

export const FRAME_CAPACITY = 4096;
export const OUTSIDE_EVENT_CAPACITY = 512;

export interface OutsideEventRecord {
  readonly name: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly durationMs: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface FrameRecord {
  readonly frameIndex: number;
  readonly nowMs: number;
  readonly rafIntervalMs: number;
  readonly startMs: number;
  readonly endMs: number;
  readonly totalCpuMs: number;

  readonly sessionUpdateCostMs: number;
  readonly shuttleLightingCostMs: number;
  readonly probeRingCostMs: number;
  readonly trafficListenerCostMs: number;
  readonly scenePreparationCostMs: number;
  readonly composerCostMs: number;
  readonly hudCostMs: number;

  readonly phaseCosts: Readonly<Record<string, number>>;

  readonly tier: string;
  readonly qualityStep?: string;
  readonly uFadeK: number;
  readonly bloomStrength: number;
  readonly activeHullRows: number;
  readonly activeImpostorRows: number;
  readonly countsChanged: boolean;
  readonly labelCounts: Readonly<Record<string, number>> | null;

  readonly alpha: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly tick: number;
  readonly mode: number;
  readonly boost: number;
  readonly contactPulse: number;

  readonly hullCapacities: Readonly<Record<string, number>> | null;
  readonly impostorCapacity: number | null;
}

export interface FrameFinishMetadata {
  readonly totalCpuMs?: number;
  readonly rafIntervalMs?: number;

  readonly sessionUpdateCostMs?: number;
  readonly shuttleLightingCostMs?: number;
  readonly probeRingCostMs?: number;
  readonly trafficListenerCostMs?: number;
  readonly scenePreparationCostMs?: number;
  readonly composerCostMs?: number;
  readonly hudCostMs?: number;

  readonly tier?: string;
  readonly qualityStep?: string;
  readonly uFadeK?: number;
  readonly bloomStrength?: number;
  readonly activeHullRows?: number;
  readonly activeImpostorRows?: number;
  readonly countsChanged?: boolean;
  readonly labelCounts?: Readonly<Record<string, number>> | null;

  readonly alpha?: number;
  readonly x?: number;
  readonly y?: number;
  readonly z?: number;
  readonly tick?: number;
  readonly mode?: number;
  readonly boost?: number;
  readonly contactPulse?: number;

  readonly hullCapacities?: Readonly<Record<string, number>> | null;
  readonly impostorCapacity?: number | null;
}

export interface TimelineReadResult {
  readonly frames: readonly FrameRecord[];
  readonly events: readonly OutsideEventRecord[];
  readonly outsideEvents: readonly OutsideEventRecord[];
  readonly frameCapacity: number;
  readonly outsideEventCapacity: number;
  readonly overwrittenFrames: number;
  readonly overwrittenEvents: number;
  readonly overwrittenCount: number;
}

class RingBuffer<T> {
  private readonly items: (T | null)[];
  private head = 0;
  private size = 0;
  private overwritten = 0;

  constructor(readonly capacity: number) {
    this.items = new Array<T | null>(capacity).fill(null);
  }

  push(item: T): void {
    if (this.size < this.capacity) {
      this.items[this.size] = item;
      this.size += 1;
    } else {
      this.items[this.head] = item;
      this.head = (this.head + 1) % this.capacity;
      this.overwritten += 1;
    }
  }

  read(): T[] {
    const result = new Array<T>(this.size);
    for (let i = 0; i < this.size; i += 1) {
      const index = (this.head + i) % this.capacity;
      result[i] = { ...(this.items[index] as T) };
    }
    return result;
  }

  clear(): void {
    this.items.fill(null);
    this.head = 0;
    this.size = 0;
    this.overwritten = 0;
  }

  get overwrittenCount(): number {
    return this.overwritten;
  }

  get count(): number {
    return this.size;
  }
}

interface ActiveFrameState {
  frameIndex: number;
  nowMs: number;
  rafIntervalMs: number;
  startMs: number;
  phaseCosts: Record<string, number>;
}

export class FrameTimeline {
  private enabled = false;
  private frameCounter = 0;
  private currentFrame: ActiveFrameState | null = null;
  private readonly frameBuffer = new RingBuffer<FrameRecord>(FRAME_CAPACITY);
  private readonly outsideEventBuffer = new RingBuffer<OutsideEventRecord>(OUTSIDE_EVENT_CAPACITY);

  constructor() {
    this.enabled = FrameTimeline.detectUrlOptIn();
  }

  static detectUrlOptIn(): boolean {
    if (typeof window === 'undefined' || !window.location || !window.location.search) {
      return false;
    }
    try {
      const search = window.location.search;
      const params = new URLSearchParams(search);
      return params.get('frametime') === '1';
    } catch {
      return false;
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  enable(): void {
    this.enabled = true;
  }

  disable(): void {
    this.enabled = false;
  }

  dispose(): void {
    this.disable();
    this.clear();
  }

  clear(): void {
    this.currentFrame = null;
    this.frameBuffer.clear();
    this.outsideEventBuffer.clear();
  }

  begin(nowMs?: number): void {
    if (!this.enabled) return;
    const timestamp = nowMs ?? (typeof performance !== 'undefined' ? performance.now() : 0);
    this.frameCounter += 1;
    this.currentFrame = {
      frameIndex: this.frameCounter,
      nowMs: timestamp,
      rafIntervalMs: 0,
      startMs: typeof performance === 'undefined' ? 0 : performance.now(),
      phaseCosts: {},
    };
  }

  setRafInterval(intervalMs: number): void {
    if (!this.enabled || this.currentFrame === null) return;
    this.currentFrame.rafIntervalMs = intervalMs;
  }

  addPhaseCost(phase: string, costMs: number): void {
    if (!this.enabled || this.currentFrame === null) return;
    const current = this.currentFrame.phaseCosts[phase] ?? 0;
    this.currentFrame.phaseCosts[phase] = current + costMs;
  }

  start(phase: string): number {
    if (!this.enabled) return 0;
    return typeof performance !== 'undefined' ? performance.now() : 0;
  }

  end(phase: string, startMs: number): number {
    if (!this.enabled) return 0;
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    const duration = Math.max(0, now - startMs);
    this.addPhaseCost(phase, duration);
    return duration;
  }

  recordEvent(
    name: string,
    startMs: number,
    endMs: number,
    metadata?: Readonly<Record<string, unknown>>,
  ): void {
    if (!this.enabled) return;
    const durationMs = Math.max(0, endMs - startMs);
    const record: OutsideEventRecord = {
      name,
      startMs,
      endMs,
      durationMs,
      ...(metadata !== undefined ? { metadata } : {}),
    };
    this.outsideEventBuffer.push(record);
  }

  finish(metadata?: FrameFinishMetadata): FrameRecord | null {
    if (!this.enabled || this.currentFrame === null) return null;

    const current = this.currentFrame;
    this.currentFrame = null;

    const phases = current.phaseCosts;

    const record: FrameRecord = {
      frameIndex: current.frameIndex,
      nowMs: current.nowMs,
      startMs: current.startMs,
      endMs: typeof performance === 'undefined' ? 0 : performance.now(),
      rafIntervalMs: metadata?.rafIntervalMs ?? current.rafIntervalMs,
      totalCpuMs: metadata?.totalCpuMs ?? 0,

      sessionUpdateCostMs: metadata?.sessionUpdateCostMs ?? (phases.sessionUpdateCostMs ?? 0),
      shuttleLightingCostMs: metadata?.shuttleLightingCostMs ?? (phases.shuttleLightingCostMs ?? 0),
      probeRingCostMs: metadata?.probeRingCostMs ?? (phases.probeRingCostMs ?? 0),
      trafficListenerCostMs: metadata?.trafficListenerCostMs ?? (phases.trafficListenerCostMs ?? 0),
      scenePreparationCostMs: metadata?.scenePreparationCostMs ?? (phases.scenePreparationCostMs ?? 0),
      composerCostMs: metadata?.composerCostMs ?? (phases.composerCostMs ?? 0),
      hudCostMs: metadata?.hudCostMs ?? (phases.hudCostMs ?? 0),

      phaseCosts: Object.freeze({ ...phases }),

      tier: metadata?.tier ?? 'high',
      qualityStep: metadata?.qualityStep,
      uFadeK: metadata?.uFadeK ?? 1,
      bloomStrength: metadata?.bloomStrength ?? 0,
      activeHullRows: metadata?.activeHullRows ?? 0,
      activeImpostorRows: metadata?.activeImpostorRows ?? 0,
      countsChanged: metadata?.countsChanged ?? false,
      labelCounts: metadata?.labelCounts ?? null,

      alpha: metadata?.alpha ?? 0,
      x: metadata?.x ?? 0,
      y: metadata?.y ?? 0,
      z: metadata?.z ?? 0,
      tick: metadata?.tick ?? 0,
      mode: metadata?.mode ?? 0,
      boost: metadata?.boost ?? 0,
      contactPulse: metadata?.contactPulse ?? 0,

      hullCapacities: metadata?.hullCapacities ?? null,
      impostorCapacity: metadata?.impostorCapacity ?? null,
    };

    this.frameBuffer.push(record);
    return record;
  }

  read(): TimelineReadResult {
    const frames = this.frameBuffer.read();
    const events = this.outsideEventBuffer.read();
    const overwrittenFrames = this.frameBuffer.overwrittenCount;
    const overwrittenEvents = this.outsideEventBuffer.overwrittenCount;

    return {
      frames,
      events,
      outsideEvents: events,
      frameCapacity: FRAME_CAPACITY,
      outsideEventCapacity: OUTSIDE_EVENT_CAPACITY,
      overwrittenFrames,
      overwrittenEvents,
      overwrittenCount: overwrittenFrames + overwrittenEvents,
    };
  }
}

const singletonInstance = new FrameTimeline();

export function getFrameTimeline(): FrameTimeline { return singletonInstance; }
