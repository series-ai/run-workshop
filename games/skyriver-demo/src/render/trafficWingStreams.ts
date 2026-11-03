/** Bounded, observed wing-tip history. It never samples or changes traffic routes. */
export const TRAFFIC_WING_STREAM_CAPACITY = 96;
export const TRAFFIC_WING_STREAM_DISTANCE_M = 180;
const HISTORY_SAMPLES = 12;
const SAMPLE_SPACING_S = .04;
const FIRST_LAG_S = .08;
const SECOND_LAG_S = .16;
const GAP_S = .25;
const WRAP_JUMP_M = 100;

interface WingHistory {
  readonly times: Float64Array;
  readonly tips: Float64Array;
  count: number;
  frame: number;
  lastSeen: number;
}

export class TrafficWingStreams {
  private readonly ids = new Int32Array(TRAFFIC_WING_STREAM_CAPACITY);
  private readonly rows = new Int32Array(TRAFFIC_WING_STREAM_CAPACITY);
  private readonly distance = new Float64Array(TRAFFIC_WING_STREAM_CAPACITY);
  private readonly current = new Float64Array(TRAFFIC_WING_STREAM_CAPACITY * 6);
  private readonly previousRows = new Int32Array(TRAFFIC_WING_STREAM_CAPACITY);
  private readonly clearingRows = new Int32Array(TRAFFIC_WING_STREAM_CAPACITY);
  private readonly histories = new Map<number, WingHistory>();
  private readonly first = new Float64Array(6);
  private readonly second = new Float64Array(6);
  private candidates = 0;
  private previousCount = 0;
  private frame = 0;
  private timeS = -Infinity;
  private valid = 0;
  private firstRow = Infinity;
  private lastRow = -1;

  begin(timeS: number): void {
    if (timeS < this.timeS - 1e-8) this.histories.clear();
    this.timeS = timeS;
    this.frame += 1;
    this.candidates = 0;
  }

  offer(id: number, row: number, distanceSq: number, tips: Float64Array): void {
    if (distanceSq > TRAFFIC_WING_STREAM_DISTANCE_M ** 2) return;
    let at = 0;
    while (at < this.candidates && (this.distance[at]! < distanceSq
      || (this.distance[at] === distanceSq && this.ids[at]! <= id))) at += 1;
    if (at >= TRAFFIC_WING_STREAM_CAPACITY) return;
    const end = Math.min(this.candidates, TRAFFIC_WING_STREAM_CAPACITY - 1);
    for (let index = end; index > at; index -= 1) {
      this.ids[index] = this.ids[index - 1]!;
      this.rows[index] = this.rows[index - 1]!;
      this.distance[index] = this.distance[index - 1]!;
      for (let axis = 0; axis < 6; axis += 1) this.current[index * 6 + axis] = this.current[(index - 1) * 6 + axis]!;
    }
    this.ids[at] = id; this.rows[at] = row; this.distance[at] = distanceSq;
    for (let axis = 0; axis < 6; axis += 1) this.current[at * 6 + axis] = tips[axis]!;
    this.candidates = Math.min(TRAFFIC_WING_STREAM_CAPACITY, this.candidates + 1);
  }

  write(arrays: readonly Float32Array[]): readonly [number, number] {
    this.firstRow = Infinity; this.lastRow = -1; this.valid = 0;
    const clearingCount = this.previousCount;
    for (let index = 0; index < clearingCount; index += 1) this.clearingRows[index] = this.previousRows[index]!;
    this.previousCount = 0;
    for (let index = 0; index < this.candidates; index += 1) {
      const state = this.histories.get(this.ids[index]!);
      if (state) state.frame = this.frame;
    }
    for (const [id, state] of this.histories) if (state.frame !== this.frame) this.histories.delete(id);
    for (let index = 0; index < this.candidates; index += 1) {
      const id = this.ids[index]!, row = this.rows[index]!, offset = index * 6;
      let state = this.histories.get(id);
      if (!state) {
        state = { times: new Float64Array(HISTORY_SAMPLES), tips: new Float64Array(HISTORY_SAMPLES * 6), count: 0, frame: this.frame, lastSeen: this.timeS };
        this.histories.set(id, state);
      }
      const last = Math.max(0, state.count - 1);
      const jump = state.count > 0 ? Math.hypot(this.current[offset]! - state.tips[last * 6]!,
        this.current[offset + 1]! - state.tips[last * 6 + 1]!, this.current[offset + 2]! - state.tips[last * 6 + 2]!) : 0;
      if (this.timeS - state.lastSeen > GAP_S || jump > WRAP_JUMP_M) state.count = 0;
      state.lastSeen = this.timeS;
      if (state.count === 0 || this.timeS - state.times[state.count - 1]! >= SAMPLE_SPACING_S - 1e-8) {
        if (state.count === HISTORY_SAMPLES) {
          state.times.copyWithin(0, 1); state.tips.copyWithin(0, 6); state.count -= 1;
        }
        state.times[state.count] = this.timeS;
        for (let axis = 0; axis < 6; axis += 1) state.tips[state.count * 6 + axis] = this.current[offset + axis]!;
        state.count += 1;
      }
      if (!this.sample(state, this.timeS - FIRST_LAG_S, this.first)
        || !this.sample(state, this.timeS - SECOND_LAG_S, this.second)) continue;
      for (let wing = 0; wing < 2; wing += 1) for (let lag = 0; lag < 2; lag += 1) {
        const source = lag === 0 ? this.first : this.second;
        const array = arrays[wing * 2 + lag]!;
        for (let axis = 0; axis < 3; axis += 1) {
          const value = Math.fround(source[wing * 3 + axis]!);
          if (array[row * 4 + axis] !== value) { array[row * 4 + axis] = value; this.touch(row); }
        }
        if (array[row * 4 + 3] !== 1) { array[row * 4 + 3] = 1; this.touch(row); }
      }
      this.previousRows[this.previousCount++] = row;
      this.valid += 1;
    }
    for (let index = 0; index < clearingCount; index += 1) {
      const row = this.clearingRows[index]!;
      let retained = false;
      for (let current = 0; current < this.previousCount; current += 1) if (this.previousRows[current] === row) { retained = true; break; }
      if (!retained) for (const array of arrays) if (array[row * 4 + 3] !== 0) { array[row * 4 + 3] = 0; this.touch(row); }
    }
    return [this.firstRow, this.lastRow];
  }

  stats(): { capacity: number; tracked: number; visible: number; samplesPerCar: number; timeS: number } {
    return { capacity: TRAFFIC_WING_STREAM_CAPACITY, tracked: this.histories.size, visible: this.valid, samplesPerCar: HISTORY_SAMPLES, timeS: this.timeS };
  }

  read(id: number): { timeS: number; sampleTimes: readonly number[]; samples: readonly number[][] } | null {
    const state = this.histories.get(id);
    if (!state) return null;
    const samples: number[][] = [];
    for (let index = 0; index < state.count; index += 1) samples.push(Array.from(state.tips.subarray(index * 6, index * 6 + 6)));
    return { timeS: this.timeS, sampleTimes: Array.from(state.times.subarray(0, state.count)), samples };
  }

  private touch(row: number): void { this.firstRow = Math.min(this.firstRow, row); this.lastRow = Math.max(this.lastRow, row); }
  private sample(state: WingHistory, target: number, out: Float64Array): boolean {
    if (state.count < 2 || target < state.times[0]! - 1e-8 || target > state.times[state.count - 1]! + 1e-8) return false;
    let end = 1;
    while (end < state.count - 1 && state.times[end]! < target) end += 1;
    const start = end - 1, span = state.times[end]! - state.times[start]!;
    const weight = Math.max(0, Math.min(1, (target - state.times[start]!) / span));
    for (let axis = 0; axis < 6; axis += 1) out[axis] = state.tips[start * 6 + axis]! + (state.tips[end * 6 + axis]! - state.tips[start * 6 + axis]!) * weight;
    return true;
  }
}
