import type { StratagemId } from './sim/stratagems'

/**
 * Lightweight zero-dependency procedural Web Audio retro SFX synthesizer
 * for Heroes of the Fall Stratagems & tactical alerts.
 * Unlocks automatically on first pointer/key gesture; silently no-ops in headless/muted environments.
 */

let ctx: AudioContext | null = null
let noiseBuf: AudioBuffer | null = null
let unlockHooked = false

function ensureAudioUnlock(): void {
  if (unlockHooked || typeof window === 'undefined') return
  unlockHooked = true
  const onGesture = () => {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    if (!ctx) {
      try {
        ctx = new AC()
      } catch {
        return
      }
    }
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    if (ctx.state === 'running') {
      window.removeEventListener('pointerdown', onGesture, true)
      window.removeEventListener('keydown', onGesture, true)
    }
  }
  window.addEventListener('pointerdown', onGesture, { capture: true, passive: true })
  window.addEventListener('keydown', onGesture, { capture: true, passive: true })
}

if (typeof window !== 'undefined') {
  ensureAudioUnlock()
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  ensureAudioUnlock()
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) return null
  if (!ctx) {
    try {
      ctx = new AC()
    } catch {
      return null
    }
  }
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {})
  }
  return ctx.state === 'closed' ? null : ctx
}

function getNoiseBuffer(ac: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf
  const len = Math.floor(ac.sampleRate * 1.2)
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const data = buf.getChannelData(0)
  let seed = 0x51a7f319
  for (let i = 0; i < len; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    data[i] = ((seed >>> 16) / 32768) - 1
  }
  noiseBuf = buf
  return buf
}

function playTone(
  ac: AudioContext,
  type: OscillatorType,
  f0: number,
  f1: number,
  dur: number,
  gainPeak: number,
  delay = 0,
): void {
  const t0 = ac.currentTime + delay
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(Math.max(20, f0), t0)
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.015, dur * 0.2))
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  osc.connect(g)
  g.connect(ac.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

function playNoise(
  ac: AudioContext,
  filterType: BiquadFilterType,
  freq0: number,
  freq1: number,
  dur: number,
  gainPeak: number,
  delay = 0,
): void {
  const t0 = ac.currentTime + delay
  const src = ac.createBufferSource()
  src.buffer = getNoiseBuffer(ac)
  const flt = ac.createBiquadFilter()
  flt.type = filterType
  flt.frequency.setValueAtTime(Math.max(40, freq0), t0)
  flt.frequency.exponentialRampToValueAtTime(Math.max(40, freq1), t0 + dur)
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.linearRampToValueAtTime(gainPeak, t0 + Math.min(0.02, dur * 0.2))
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(flt)
  flt.connect(g)
  g.connect(ac.destination)
  src.start(t0)
  src.stop(t0 + dur + 0.03)
}

export function playStratagemCastSfx(stratagemId: StratagemId): void {
  const ac = getCtx()
  if (!ac) return
  // Crisp tactical beacon toss + lock chirp
  playTone(ac, 'square', 640, 1180, 0.09, 0.06, 0)
  playTone(ac, 'triangle', 920, 1480, 0.08, 0.05, 0.07)
  if (stratagemId === 'micro-nova' || stratagemId === 'cluster-airburst') {
    // Distant Eagle jet flyby whoosh
    playNoise(ac, 'bandpass', 420, 1650, 0.48, 0.06, 0.14)
  } else if (stratagemId === 'railcannon') {
    // Rising orbital capacitor charge whine
    playTone(ac, 'sawtooth', 260, 1520, 0.55, 0.055, 0.08)
  } else if (stratagemId === 'hellbomb-nuke') {
    // Urgent armed warhead triple strobe beep
    playTone(ac, 'square', 880, 880, 0.08, 0.07, 0.05)
    playTone(ac, 'square', 1100, 1100, 0.08, 0.07, 0.22)
    playTone(ac, 'square', 1320, 1320, 0.1, 0.08, 0.39)
  }
}

export function playStratagemImpactSfx(stratagemId: StratagemId): void {
  const ac = getCtx()
  if (!ac) return
  switch (stratagemId) {
    case 'hellbomb-nuke':
      playTone(ac, 'sine', 130, 26, 0.95, 0.26, 0)
      playNoise(ac, 'lowpass', 950, 95, 1.05, 0.24, 0)
      playNoise(ac, 'bandpass', 2400, 360, 0.5, 0.14, 0.04)
      break
    case 'micro-nova':
      playTone(ac, 'sine', 150, 32, 0.72, 0.22, 0)
      playNoise(ac, 'lowpass', 1100, 120, 0.78, 0.2, 0)
      break
    case 'cluster-airburst':
      for (let i = 0; i < 6; i++) {
        playTone(ac, 'triangle', 160 - i * 10, 44, 0.18, 0.11, i * 0.065)
        playNoise(ac, 'lowpass', 1600, 220, 0.2, 0.12, i * 0.065)
      }
      break
    case 'seaf-barrage':
      for (let i = 0; i < 3; i++) {
        playTone(ac, 'sine', 140, 34, 0.42, 0.18, i * 0.19)
        playNoise(ac, 'lowpass', 1250, 130, 0.46, 0.17, i * 0.19)
      }
      break
    case 'railcannon':
      playTone(ac, 'sawtooth', 1900, 140, 0.38, 0.16, 0)
      playTone(ac, 'sine', 160, 38, 0.42, 0.2, 0.02)
      playNoise(ac, 'highpass', 1800, 600, 0.28, 0.14, 0)
      break
    case 'emp-dome':
      playTone(ac, 'sawtooth', 780, 95, 0.42, 0.12, 0)
      playTone(ac, 'square', 1420, 320, 0.22, 0.07, 0.05)
      playNoise(ac, 'bandpass', 2600, 620, 0.36, 0.11, 0)
      break
    case 'marine-pod':
      for (let i = 0; i < 3; i++) {
        playTone(ac, 'triangle', 190, 48, 0.18, 0.13, i * 0.09)
        playNoise(ac, 'lowpass', 900, 160, 0.16, 0.1, i * 0.09)
      }
      break
    case 'autocannon-pod':
      playTone(ac, 'triangle', 210, 52, 0.22, 0.15, 0)
      playNoise(ac, 'lowpass', 1100, 180, 0.2, 0.12, 0)
      playTone(ac, 'square', 520, 820, 0.09, 0.06, 0.14)
      break
    case 'tesla-spire':
      // Thunderclap sky-bolt + high-voltage plasma crackle + resonant Solaris coil hum!
      playTone(ac, 'sine', 165, 34, 0.52, 0.22, 0)
      playNoise(ac, 'lowpass', 1400, 140, 0.55, 0.19, 0)
      playTone(ac, 'sawtooth', 1800, 320, 0.34, 0.13, 0.02)
      playNoise(ac, 'highpass', 2400, 900, 0.38, 0.13, 0.04)
      playTone(ac, 'square', 960, 1440, 0.14, 0.08, 0.18)
      playTone(ac, 'sawtooth', 1320, 480, 0.24, 0.09, 0.32)
      break
    case 'tank-airlift':
      playTone(ac, 'sine', 110, 30, 0.5, 0.22, 0)
      playNoise(ac, 'lowpass', 720, 110, 0.55, 0.16, 0)
      playTone(ac, 'square', 180, 90, 0.18, 0.09, 0.08)
      break
    case 'recon-flare':
      playTone(ac, 'sine', 980, 1560, 0.24, 0.08, 0)
      playTone(ac, 'triangle', 1560, 2080, 0.32, 0.06, 0.1)
      break
    case 'nano-repair':
      playTone(ac, 'sine', 523, 659, 0.18, 0.08, 0)
      playTone(ac, 'sine', 659, 784, 0.18, 0.08, 0.08)
      playTone(ac, 'sine', 784, 1046, 0.26, 0.09, 0.16)
      break
  }
}
