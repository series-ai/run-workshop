export type MotionMode = 'signal' | 'held' | 'smooth';
export const POSE_PHASES = [.08, .33, .58, .83] as const;
type PoseIndex = 0 | 1 | 2 | 3;
type FaultKind = 'band' | 'relock' | 'scan';
type Fault = { at: number; duration: number; kind: FaultKind; gain: number; band: number; echo?: true };
type Cue = { pose: PoseIndex; hold: number; faults: readonly Fault[] };
// These are authored game timings. Short faults can occur inside a stable pose.
export const SIGNAL_CUES: readonly Cue[] = [
  { pose: 0, hold: 1.62, faults: [
    { at: .48, duration: .048, kind: 'band', gain: .72, band: .76 },
    { at: 1.18, duration: .068, kind: 'scan', gain: .55, band: .31 },
  ] },
  { pose: 1, hold: .78, faults: [{ at: .003, duration: .08, kind: 'band', gain: 1, band: .39 }] },
  { pose: 2, hold: 1.34, faults: [{ at: .39, duration: .06, kind: 'band', gain: .8, band: .58 }] },
  { pose: 3, hold: 1.93, faults: [
    { at: .003, duration: .10, kind: 'relock', gain: 1, band: .68, echo: true },
    { at: 1.15, duration: .045, kind: 'scan', gain: .68, band: .22 },
  ] },
  { pose: 2, hold: .61, faults: [{ at: .28, duration: .055, kind: 'band', gain: .66, band: .84 }] },
  { pose: 1, hold: 1.52, faults: [
    { at: .003, duration: .12, kind: 'scan', gain: 1, band: .25 },
    { at: .87, duration: .055, kind: 'band', gain: .76, band: .51 },
  ] },
];
export const SIGNAL_SECONDS = SIGNAL_CUES.reduce((total, cue) => total + cue.hold, 0);
export const EVEN_HOLD_SECONDS = 1.25;
export function cycleSeconds(mode: MotionMode): number { return mode === 'signal' ? SIGNAL_SECONDS : 5; }
export type SignalFrame = { pose: number; samplePhase: number; cue: number; localTime: number; strength: number; band: number; shear: number; brightness: number; event: FaultKind | 'none'; faultId: number };
function smooth(a: number, b: number, t: number): number { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x); }
function pulse(t: number, start: number, end: number): number { return smooth(start, start + .012, t) * (1 - smooth(end - .012, end, t)); }
export function sampleSignal(time: number, mode: MotionMode, clipDuration: number): SignalFrame {
  const t = ((time % cycleSeconds(mode)) + cycleSeconds(mode)) % cycleSeconds(mode);
  if (mode !== 'signal') {
    const phase = (t % clipDuration) / clipDuration;
    let nearest = 0, best = Infinity;
    for (const index of [0, 1, 2, 3] as const) { const delta = Math.abs(phase - POSE_PHASES[index]); const distance = Math.min(delta, 1 - delta); if (distance < best) { best = distance; nearest = index; } }
    const pose = mode === 'smooth' ? nearest : Math.floor(t / EVEN_HOLD_SECONDS) % 4, localTime = t % EVEN_HOLD_SECONDS;
    return { pose, samplePhase: mode === 'smooth' ? phase : POSE_PHASES[pose]!, cue: pose, localTime, strength: 0, band: .5, shear: 0, brightness: mode === 'held' && localTime < .08 ? .82 + localTime * 2.25 : 1, event: 'none', faultId: -1 };
  }
  let start = 0, cueIndex = 0;
  for (let i = 0; i < SIGNAL_CUES.length; i++) { const cue = SIGNAL_CUES[i]!; cueIndex = i; if (t < start + cue.hold) break; start += cue.hold; }
  const cue = SIGNAL_CUES[cueIndex]!, localTime = Math.max(0, t - start);
  const faultIndex = cue.faults.findIndex(fault => localTime >= fault.at && localTime < fault.at + fault.duration + .052);
  const fault = cue.faults[faultIndex];
  const age = fault ? localTime - fault.at : 0;
  const strength = fault ? fault.gain * (pulse(age, 0, fault.duration) + .28 * pulse(age, fault.duration + .018, fault.duration + .052)) : 0;
  const echo = fault?.echo && age > .025 && age < .052;
  const pose = echo ? SIGNAL_CUES[(cueIndex + SIGNAL_CUES.length - 1) % SIGNAL_CUES.length]!.pose : cue.pose;
  const band = fault ? fault.kind === 'scan' ? fault.band + .4 * Math.min(1, age / fault.duration) : fault.band : .5;
  return { pose, samplePhase: POSE_PHASES[pose], cue: cueIndex, localTime, strength, band, shear: strength * ((cueIndex + faultIndex) % 2 ? .004 : -.003), brightness: 1 - .035 * strength, event: fault?.kind ?? 'none', faultId: fault ? cueIndex * 10 + faultIndex : -1 };
}
export function poseTime(pose: number, mode: MotionMode, clipDuration: number): number {
  if (mode === 'smooth') return POSE_PHASES[pose]! * clipDuration;
  if (mode === 'held') return pose * EVEN_HOLD_SECONDS + .18;
  let start = 0;
  for (const cue of SIGNAL_CUES) { if (cue.pose === pose) return start + .22; start += cue.hold; }
  throw new Error('The requested pose is missing from the signal track.');
}
