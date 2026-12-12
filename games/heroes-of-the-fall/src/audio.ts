import type { StratagemId } from './sim/stratagems'

/**
 * Lightweight zero-dependency procedural Web Audio retro SFX synthesizer
 * for Heroes of the Fall Stratagems & tactical alerts.
 * Unlocks automatically on first pointer/key gesture; silently no-ops in headless/muted environments.
 */

let ctx: AudioContext | null = null
let noiseBuf: AudioBuffer | null = null
let unlockHooked = false
let audioMuted = false
let audioPaused = false
const muteListeners = new Set<(muted: boolean) => void>()

export function isAudioMuted(): boolean {
  return audioMuted
}

export function setAudioMuted(muted: boolean): void {
  if (audioMuted === muted) return
  audioMuted = muted
  if (ctx && ctx.state !== 'closed') {
    if (muted || audioPaused) {
      if (ctx.state === 'running') void ctx.suspend().catch(() => {})
    } else if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
  }
  for (const cb of muteListeners) cb(audioMuted)
}

export function toggleAudioMuted(): boolean {
  setAudioMuted(!audioMuted)
  return audioMuted
}

export function subscribeAudioMuted(cb: (muted: boolean) => void): () => void {
  muteListeners.add(cb)
  return () => muteListeners.delete(cb)
}

export function setAudioPaused(paused: boolean): void {
  if (audioPaused === paused) return
  audioPaused = paused
  if (!ctx || ctx.state === 'closed') return
  if (paused || audioMuted) {
    if (ctx.state === 'running') void ctx.suspend().catch(() => {})
  } else if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {})
  }
}

type AudioBus = 'tactical' | 'combat'
let mixCtx: AudioContext | null = null
let tacticalBus: GainNode | null = null
let combatBus: GainNode | null = null
let activeCombatVoices = 0
const MAX_COMBAT_VOICES = 8

function getMixBus(ac: AudioContext, bus: AudioBus): AudioNode {
  if (mixCtx !== ac || !tacticalBus || !combatBus) {
    mixCtx = ac
    const comp = typeof ac.createDynamicsCompressor === 'function' ? ac.createDynamicsCompressor() : null
    const master = ac.createGain()
    master.gain.setValueAtTime(0.88, ac.currentTime)
    if (comp) {
      comp.threshold.setValueAtTime(-14, ac.currentTime)
      comp.knee.setValueAtTime(12, ac.currentTime)
      comp.ratio.setValueAtTime(4, ac.currentTime)
      comp.attack.setValueAtTime(0.004, ac.currentTime)
      comp.release.setValueAtTime(0.14, ac.currentTime)
      comp.connect(master)
    }
    master.connect(ac.destination)
    const rootOut: AudioNode = comp ?? master
    tacticalBus = ac.createGain()
    tacticalBus.gain.setValueAtTime(1.0, ac.currentTime)
    tacticalBus.connect(rootOut)
    combatBus = ac.createGain()
    combatBus.gain.setValueAtTime(0.86, ac.currentTime)
    combatBus.connect(rootOut)
  }
  return bus === 'tactical' ? tacticalBus : combatBus
}

/** Briefly duck ambient combat SFX so urgent local tactical cues (Hero hit, Skycall ready, Boss crack) cut through clearly. */
function duckCombatBus(ac: AudioContext, holdSec = 0.22, duckLevel = 0.36): void {
  getMixBus(ac, 'combat')
  if (!combatBus) return
  const now = ac.currentTime
  try {
    combatBus.gain.cancelScheduledValues(now)
    combatBus.gain.setTargetAtTime(duckLevel, now, 0.012)
    combatBus.gain.setTargetAtTime(0.86, now + holdSec, 0.09)
  } catch {
    // Non-fatal in minimal AudioContext stubs
  }
}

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
    if (!audioMuted && !audioPaused && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
    if (ctx.state === 'running') {
      window.removeEventListener('pointerdown', onGesture, true)
      window.removeEventListener('keydown', onGesture, true)
    }
  }
  const onVisibility = () => {
    if (!ctx || ctx.state === 'closed') return
    if (document.hidden) {
      if (ctx.state === 'running') void ctx.suspend().catch(() => {})
    } else if (!audioMuted && !audioPaused && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {})
    }
  }
  window.addEventListener('pointerdown', onGesture, { capture: true, passive: true })
  window.addEventListener('keydown', onGesture, { capture: true, passive: true })
  document.addEventListener('visibilitychange', onVisibility)
}

if (typeof window !== 'undefined') {
  ensureAudioUnlock()
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined' || audioMuted || audioPaused) return null
  ensureAudioUnlock()
  // Never queue oscillators/noise onto a suspended AudioContext before a user gesture
  // (otherwise every queued SFX fires simultaneously at t=0 as a clipped blast on first tap!).
  if (!ctx || ctx.state !== 'running') return null
  return ctx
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
  bus: AudioBus = 'combat',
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
  g.connect(getMixBus(ac, bus))
  if (bus === 'combat') {
    activeCombatVoices++
    osc.onended = () => {
      activeCombatVoices = Math.max(0, activeCombatVoices - 1)
    }
  }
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
  bus: AudioBus = 'combat',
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
  g.connect(getMixBus(ac, bus))
  if (bus === 'combat') {
    activeCombatVoices++
    src.onended = () => {
      activeCombatVoices = Math.max(0, activeCombatVoices - 1)
    }
  }
  src.start(t0)
  src.stop(t0 + dur + 0.03)
}

export function playStratagemCastSfx(stratagemId: StratagemId): void {
  const ac = getCtx()
  if (!ac) return
  // Crisp tactical beacon toss + lock chirp on tactical priority bus
  playTone(ac, 'square', 640, 1180, 0.09, 0.06, 0, 'tactical')
  playTone(ac, 'triangle', 920, 1480, 0.08, 0.05, 0.07, 'tactical')
  if (stratagemId === 'micro-nova' || stratagemId === 'cluster-airburst') {
    // Distant Valkyrie jet flyby whoosh
    playNoise(ac, 'bandpass', 420, 1650, 0.48, 0.06, 0.14, 'combat')
  } else if (stratagemId === 'railcannon') {
    // Rising orbital capacitor charge whine
    playTone(ac, 'sawtooth', 260, 1520, 0.55, 0.055, 0.08, 'tactical')
  } else if (stratagemId === 'hellbomb-nuke') {
    // Urgent armed warhead triple strobe beep
    playTone(ac, 'square', 880, 880, 0.08, 0.07, 0.05, 'tactical')
    playTone(ac, 'square', 1100, 1100, 0.08, 0.07, 0.22, 'tactical')
    playTone(ac, 'square', 1320, 1320, 0.1, 0.08, 0.39, 'tactical')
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

let lastExplosionMs = 0
export function playExplosionSfx(size: 'sm' | 'lg' | 'monolith' | 'boss'): void {
  const ac = getCtx()
  if (!ac) return
  const now = performance.now()
  const minGap = size === 'sm' ? 120 : size === 'lg' ? 85 : 0
  if (now - lastExplosionMs < minGap) return
  // Voice-budget guard: drop low-priority small/medium pops when combat bus is already dense
  if ((size === 'sm' || size === 'lg') && activeCombatVoices >= MAX_COMBAT_VOICES) return
  lastExplosionMs = now

  if (size === 'boss') {
    playTone(ac, 'sine', 120, 22, 0.9, 0.2, 0, 'combat')
    playNoise(ac, 'lowpass', 1100, 85, 0.92, 0.18, 0, 'combat')
    playTone(ac, 'triangle', 523, 1046, 0.26, 0.085, 0.2, 'tactical')
    return
  }
  if (size === 'monolith') {
    playTone(ac, 'sine', 140, 28, 0.72, 0.18, 0, 'combat')
    playNoise(ac, 'lowpass', 1200, 110, 0.76, 0.16, 0, 'combat')
    playTone(ac, 'triangle', 660, 220, 0.36, 0.075, 0.04, 'combat')
    return
  }
  if (size === 'lg') {
    playTone(ac, 'triangle', 155, 38, 0.3, 0.11, 0, 'combat')
    playNoise(ac, 'lowpass', 1050, 150, 0.32, 0.095, 0, 'combat')
    return
  }
  // Crisp micro-pop for small eldritch kills
  playTone(ac, 'triangle', 220, 68, 0.1, 0.045, 0, 'combat')
  playNoise(ac, 'bandpass', 1350, 280, 0.1, 0.038, 0, 'combat')
}

export function playBossCrackSfx(): void {
  const ac = getCtx()
  if (!ac) return
  // Duck ambient combat bus briefly so metallic armor fracture + weakpoint chime cuts cleanly through blasts
  duckCombatBus(ac, 0.26, 0.34)
  playNoise(ac, 'highpass', 2400, 680, 0.22, 0.12, 0, 'tactical')
  playTone(ac, 'sawtooth', 620, 110, 0.22, 0.095, 0, 'tactical')
  playTone(ac, 'triangle', 880, 1320, 0.16, 0.08, 0.06, 'tactical')
  playTone(ac, 'sine', 1320, 1760, 0.2, 0.07, 0.14, 'tactical')
}

export function playKillstreakSfx(tier: 1 | 2 | 3 | 4): void {
  const ac = getCtx()
  if (!ac) return
  const baseNotes: readonly number[] =
    tier === 1
      ? [523, 659, 784]
      : tier === 2
        ? [587, 740, 880, 1175]
        : tier === 3
          ? [659, 831, 988, 1319]
          : [784, 988, 1175, 1568]
  baseNotes.forEach((freq, i) => {
    playTone(ac, i === baseNotes.length - 1 ? 'triangle' : 'square', freq, freq * 1.015, 0.13 + i * 0.015, 0.045, i * 0.055, 'combat')
  })
}

let lastHeroHitMs = 0
export function playHeroHitSfx(): void {
  const ac = getCtx()
  if (!ac) return
  const now = performance.now()
  if (now - lastHeroHitMs < 460) return
  lastHeroHitMs = now
  // Local Hero damage gets priority ducking over AI combat noise!
  duckCombatBus(ac, 0.22, 0.38)
  playTone(ac, 'sawtooth', 165, 58, 0.14, 0.095, 0, 'tactical')
  playNoise(ac, 'lowpass', 720, 180, 0.11, 0.07, 0, 'tactical')
}

let lastMarchMs = 0
export function playMarchOrderSfx(): void {
  const ac = getCtx()
  if (!ac) return
  const now = performance.now()
  if (now - lastMarchMs < 90) return
  lastMarchMs = now
  playTone(ac, 'triangle', 520, 740, 0.055, 0.04, 0, 'tactical')
}

let lastReadyPingMs = 0
export function playCardReadySfx(): void {
  const ac = getCtx()
  if (!ac) return
  const now = performance.now()
  if (now - lastReadyPingMs < 240) return
  lastReadyPingMs = now
  duckCombatBus(ac, 0.18, 0.48)
  playTone(ac, 'sine', 880, 1175, 0.09, 0.055, 0, 'tactical')
  playTone(ac, 'triangle', 1175, 1568, 0.13, 0.055, 0.065, 'tactical')
}

export function playTerminalSfx(kind: 'key' | 'step' | 'fault' | 'grant'): void {
  const ac = getCtx()
  if (!ac) return
  if (kind === 'key') {
    playTone(ac, 'square', 680, 520, 0.038, 0.035, 0, 'tactical')
    return
  }
  if (kind === 'step') {
    playTone(ac, 'triangle', 740, 1110, 0.075, 0.055, 0, 'tactical')
    return
  }
  if (kind === 'fault') {
    playTone(ac, 'sawtooth', 180, 92, 0.24, 0.11, 0, 'tactical')
    playNoise(ac, 'bandpass', 920, 240, 0.22, 0.08, 0, 'tactical')
    return
  }
  // ACCESS GRANTED dual chime
  playTone(ac, 'triangle', 587, 880, 0.12, 0.07, 0, 'tactical')
  playTone(ac, 'triangle', 880, 1175, 0.16, 0.075, 0.09, 'tactical')
  playTone(ac, 'sine', 1175, 1568, 0.26, 0.07, 0.18, 'tactical')
}

export function playUiClickSfx(tone: 'tick' | 'tab' | 'equip' | 'ready' | 'unlock' | 'upgrade' | 'error' = 'tick'): void {
  const ac = getCtx()
  if (!ac) return
  switch (tone) {
    case 'tick':
      playTone(ac, 'triangle', 620, 740, 0.04, 0.03, 0, 'tactical')
      break
    case 'tab':
      playTone(ac, 'square', 460, 620, 0.045, 0.03, 0, 'tactical')
      break
    case 'equip':
      playTone(ac, 'square', 520, 780, 0.06, 0.045, 0, 'tactical')
      playTone(ac, 'triangle', 780, 1046, 0.09, 0.05, 0.05, 'tactical')
      break
    case 'ready':
      playTone(ac, 'triangle', 660, 990, 0.08, 0.055, 0, 'tactical')
      playTone(ac, 'sine', 990, 1320, 0.14, 0.055, 0.07, 'tactical')
      break
    case 'unlock':
      playTone(ac, 'triangle', 523, 659, 0.1, 0.065, 0, 'tactical')
      playTone(ac, 'triangle', 659, 784, 0.1, 0.065, 0.07, 'tactical')
      playTone(ac, 'triangle', 784, 1046, 0.18, 0.075, 0.14, 'tactical')
      playTone(ac, 'sine', 1046, 1568, 0.24, 0.06, 0.22, 'tactical')
      break
    case 'upgrade':
      playTone(ac, 'sawtooth', 330, 495, 0.1, 0.05, 0, 'tactical')
      playTone(ac, 'triangle', 495, 740, 0.12, 0.065, 0.08, 'tactical')
      playTone(ac, 'sine', 740, 1110, 0.22, 0.065, 0.16, 'tactical')
      break
    case 'error':
      playTone(ac, 'sawtooth', 195, 130, 0.14, 0.07, 0, 'tactical')
      break
  }
}

export function playOutcomeFanfareSfx(victory: boolean): void {
  const ac = getCtx()
  if (!ac) return
  duckCombatBus(ac, 0.65, 0.2)
  if (victory) {
    playTone(ac, 'triangle', 392, 392, 0.14, 0.075, 0, 'tactical')
    playTone(ac, 'triangle', 523, 523, 0.14, 0.08, 0.11, 'tactical')
    playTone(ac, 'triangle', 659, 659, 0.16, 0.085, 0.22, 'tactical')
    playTone(ac, 'triangle', 784, 784, 0.42, 0.095, 0.34, 'tactical')
    playTone(ac, 'sine', 1046, 1046, 0.45, 0.065, 0.38, 'tactical')
  } else {
    playTone(ac, 'sawtooth', 262, 220, 0.26, 0.07, 0, 'tactical')
    playTone(ac, 'sawtooth', 220, 175, 0.32, 0.075, 0.22, 'tactical')
    playTone(ac, 'sine', 146, 98, 0.55, 0.09, 0.46, 'tactical')
  }
}
