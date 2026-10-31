/**
 * @file flightAudio.ts - Procedural WebAudio synthesizer for Skyriver flight.
 *
 * This module builds all flight audio with WebAudio nodes. It uses zero external audio files.
 * If AudioContext is unavailable, all methods operate as safe no-ops.
 */
import type { TrafficPassByState } from '../render/trafficTypes';

export interface FlightAudioUpdate {
  readonly speedMps: number;
  readonly boostVisual: number;
  readonly altitudeM: number;
  readonly paused: boolean;
  readonly passBy: TrafficPassByState | null;
}

export interface SkyriverFlightAudio {
  readonly muted: boolean;
  unlock(): void;
  setMuted(muted: boolean): void;
  toggleMuted(): boolean;
  update(state: FlightAudioUpdate): void;
  playShieldContact(intensity?: number): void;
  playPadTouchdown(): void;
  playGateClear(): void;
  playNearMiss(panRight?: number): void;
  dispose(): void;
}

type AudioContextConstructor = new () => AudioContext;

function resolveAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof globalThis === 'undefined') return null;
  const g = globalThis as unknown as {
    AudioContext?: AudioContextConstructor;
    webkitAudioContext?: AudioContextConstructor;
  };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

function createNoiseBuffer(ctx: AudioContext, durationSeconds = 2): AudioBuffer {
  const length = Math.max(1024, Math.floor(ctx.sampleRate * durationSeconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const channel = buffer.getChannelData(0);
  // Deterministic pink-ish noise buffer so every session has smooth spectral density.
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let seed = 0x51a7f00d;
  for (let i = 0; i < length; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.96300 * b1 + white * 0.2965164;
    b2 = 0.57000 * b2 + white * 1.0526913;
    channel[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.1848) * 0.22));
  }
  return buffer;
}

export function createSkyriverFlightAudio(initialMuted = false): SkyriverFlightAudio {
  const Ctor = resolveAudioContextConstructor();
  let muted = initialMuted;
  let disposed = false;

  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let engineOscA: OscillatorNode | null = null;
  let engineOscB: OscillatorNode | null = null;
  let engineFilter: BiquadFilterNode | null = null;
  let engineGain: GainNode | null = null;
  let boostFilter: BiquadFilterNode | null = null;
  let boostGain: GainNode | null = null;
  let windFilter: BiquadFilterNode | null = null;
  let windGain: GainNode | null = null;
  let passByFilter: BiquadFilterNode | null = null;
  let passByPanner: StereoPannerNode | null = null;
  let passByGain: GainNode | null = null;
  let noiseSourceA: AudioBufferSourceNode | null = null;
  let noiseSourceB: AudioBufferSourceNode | null = null;
  let noiseSourceC: AudioBufferSourceNode | null = null;

  function ensureGraph(): AudioContext | null {
    if (disposed || muted || Ctor === null) return null;
    if (ctx !== null) return ctx;
    try {
      const nextCtx = new Ctor();
      const master = nextCtx.createGain();
      master.gain.value = 0.22;
      master.connect(nextCtx.destination);

      const noiseBuffer = createNoiseBuffer(nextCtx, 2.5);

      // Twin-turbine engine voice.
      const oscA = nextCtx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 62;
      const oscB = nextCtx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = 93.4;

      const eFilter = nextCtx.createBiquadFilter();
      eFilter.type = 'lowpass';
      eFilter.frequency.value = 240;
      eFilter.Q.value = 1.8;

      const eGain = nextCtx.createGain();
      eGain.gain.value = 0.0;

      oscA.connect(eFilter);
      oscB.connect(eFilter);
      eFilter.connect(eGain);
      eGain.connect(master);
      oscA.start();
      oscB.start();

      // Boost afterburner roar.
      const bNoise = nextCtx.createBufferSource();
      bNoise.buffer = noiseBuffer;
      bNoise.loop = true;
      const bFilter = nextCtx.createBiquadFilter();
      bFilter.type = 'bandpass';
      bFilter.frequency.value = 340;
      bFilter.Q.value = 0.9;
      const bGain = nextCtx.createGain();
      bGain.gain.value = 0.0;
      bNoise.connect(bFilter);
      bFilter.connect(bGain);
      bGain.connect(master);
      bNoise.start();

      // Wind and rain rush.
      const wNoise = nextCtx.createBufferSource();
      wNoise.buffer = noiseBuffer;
      wNoise.loop = true;
      const wFilter = nextCtx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = 680;
      wFilter.Q.value = 0.7;
      const wGain = nextCtx.createGain();
      wGain.gain.value = 0.0;
      wNoise.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(master);
      wNoise.start(0, 0.7);

      // Traffic pass-by Doppler voice.
      const pNoise = nextCtx.createBufferSource();
      pNoise.buffer = noiseBuffer;
      pNoise.loop = true;
      const pFilter = nextCtx.createBiquadFilter();
      pFilter.type = 'bandpass';
      pFilter.frequency.value = 420;
      pFilter.Q.value = 2.4;
      const pGain = nextCtx.createGain();
      pGain.gain.value = 0.0;
      bNoise.playbackRate.value = 1.0;

      pNoise.connect(pFilter);
      if (typeof nextCtx.createStereoPanner === 'function') {
        const panner = nextCtx.createStereoPanner();
        panner.pan.value = 0;
        pFilter.connect(panner);
        panner.connect(pGain);
        passByPanner = panner;
      } else {
        pFilter.connect(pGain);
      }
      pGain.connect(master);
      pNoise.start(0, 1.3);

      ctx = nextCtx;
      masterGain = master;
      engineOscA = oscA;
      engineOscB = oscB;
      engineFilter = eFilter;
      engineGain = eGain;
      boostFilter = bFilter;
      boostGain = bGain;
      windFilter = wFilter;
      windGain = wGain;
      passByFilter = pFilter;
      passByGain = pGain;
      noiseSourceA = bNoise;
      noiseSourceB = wNoise;
      noiseSourceC = pNoise;
      return ctx;
    } catch {
      return null;
    }
  }

  function unlock(): void {
    if (disposed || muted) return;
    const active = ensureGraph();
    if (active !== null && active.state === 'suspended') {
      void active.resume().catch(() => {});
    }
  }

  function playToneSequence(
    notesHz: readonly number[],
    stepSec: number,
    durationSec: number,
    type: OscillatorType,
    peakGain: number,
  ): void {
    if (disposed || muted || ctx === null || masterGain === null || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    for (let i = 0; i < notesHz.length; i += 1) {
      const start = now + i * stepSec;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(notesHz[i]!, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peakGain, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
      osc.connect(gain);
      gain.connect(masterGain);
      osc.start(start);
      osc.stop(start + durationSec + 0.02);
    }
  }

  return {
    get muted(): boolean {
      return muted;
    },

    unlock,

    setMuted(nextMuted: boolean): void {
      muted = nextMuted;
      if (ctx !== null && masterGain !== null) {
        const now = ctx.currentTime;
        masterGain.gain.setTargetAtTime(muted ? 0 : 0.22, now, 0.03);
      }
      if (!muted) unlock();
    },

    toggleMuted(): boolean {
      this.setMuted(!muted);
      return muted;
    },

    update(state: FlightAudioUpdate): void {
      if (disposed || ctx === null || masterGain === null) return;
      const now = ctx.currentTime;
      if (muted || state.paused || ctx.state !== 'running') {
        engineGain?.gain.setTargetAtTime(0, now, 0.04);
        boostGain?.gain.setTargetAtTime(0, now, 0.04);
        windGain?.gain.setTargetAtTime(0, now, 0.04);
        passByGain?.gain.setTargetAtTime(0, now, 0.04);
        return;
      }

      const speedNorm = Math.max(0, Math.min(1.5, state.speedMps / 140));
      const boost = Math.max(0, Math.min(1, state.boostVisual));

      // Turbine pitch and filter cutoff rise with airspeed and boost.
      const baseHz = 54 + speedNorm * 46 + boost * 28;
      engineOscA?.frequency.setTargetAtTime(baseHz, now, 0.05);
      engineOscB?.frequency.setTargetAtTime(baseHz * 1.503, now, 0.05);
      engineFilter?.frequency.setTargetAtTime(190 + speedNorm * 380 + boost * 420, now, 0.05);
      engineGain?.gain.setTargetAtTime(0.11 + speedNorm * 0.10 + boost * 0.08, now, 0.05);

      // Boost afterburner noise.
      boostFilter?.frequency.setTargetAtTime(280 + boost * 460, now, 0.04);
      boostGain?.gain.setTargetAtTime(boost * 0.24, now, 0.04);

      // Wind and rain rush scale with speed and open-sky altitude.
      const altFactor = Math.max(0.75, Math.min(1.35, 0.9 + state.altitudeM / 4500));
      windFilter?.frequency.setTargetAtTime((480 + speedNorm * 720) * altFactor, now, 0.06);
      windGain?.gain.setTargetAtTime(0.03 + speedNorm * 0.14, now, 0.06);

      // Traffic Doppler pass-by voice.
      const pass = state.passBy;
      if (pass !== null && pass.distanceM < 130) {
        const proximity = Math.max(0, 1 - pass.distanceM / 130);
        const speedWeight = Math.max(0.2, Math.min(1.4, pass.relativeSpeedMps / 95));
        // Negative rangeRateMps means approaching (higher pitch); positive means receding (lower pitch).
        const dopplerShift = Math.max(0.55, Math.min(1.75, 1 - pass.rangeRateMps / 260));
        passByFilter?.frequency.setTargetAtTime(360 * dopplerShift + proximity * 220, now, 0.03);
        passByGain?.gain.setTargetAtTime(proximity * proximity * speedWeight * 0.26, now, 0.03);
        if (passByPanner !== null) {
          passByPanner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pass.panRight)), now, 0.03);
        }
      } else {
        passByGain?.gain.setTargetAtTime(0, now, 0.05);
      }
    },

    playShieldContact(intensity = 1): void {
      if (disposed || muted || ctx === null || masterGain === null || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const gainScale = Math.max(0.25, Math.min(1, intensity));
      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      const outGain = ctx.createGain();

      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(340, now);
      carrier.frequency.exponentialRampToValueAtTime(115, now + 0.28);

      mod.type = 'triangle';
      mod.frequency.setValueAtTime(510, now);
      modGain.gain.setValueAtTime(220 * gainScale, now);
      modGain.gain.exponentialRampToValueAtTime(8, now + 0.24);

      outGain.gain.setValueAtTime(0.32 * gainScale, now);
      outGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(outGain);
      outGain.connect(masterGain);

      mod.start(now);
      carrier.start(now);
      mod.stop(now + 0.32);
      carrier.stop(now + 0.32);
    },

    playPadTouchdown(): void {
      playToneSequence([523.25, 659.25, 783.99, 987.77], 0.065, 0.32, 'triangle', 0.22);
    },

    playGateClear(): void {
      playToneSequence([783.99, 987.77, 1174.66, 1567.98], 0.048, 0.24, 'sine', 0.20);
    },

    playNearMiss(panRight = 0): void {
      if (disposed || muted || ctx === null || masterGain === null || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(145, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.19);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.20);

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.setValueAtTime(Math.max(-1, Math.min(1, panRight)), now);
        osc.connect(panner);
        panner.connect(gain);
      } else {
        osc.connect(gain);
      }
      gain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.22);
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      try {
        engineOscA?.stop();
        engineOscB?.stop();
        noiseSourceA?.stop();
        noiseSourceB?.stop();
        noiseSourceC?.stop();
      } catch {
        // Ignore stop errors on already-stopped nodes.
      }
      if (ctx !== null) {
        void ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}
