/**
 * @file flightAudio.ts - Procedural WebAudio synthesizer for Skyriver flight.
 *
 * All SFX and audio playback have been removed per user instruction.
 * All methods operate as safe no-ops while maintaining interface compatibility.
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

export function createSkyriverFlightAudio(initialMuted = true): SkyriverFlightAudio {
  let muted = initialMuted;

  return {
    get muted(): boolean {
      return muted;
    },

    unlock(): void {
      // Safe no-op: SFX removed.
    },

    setMuted(nextMuted: boolean): void {
      muted = nextMuted;
    },

    toggleMuted(): boolean {
      muted = !muted;
      return muted;
    },

    update(_state: FlightAudioUpdate): void {
      // Safe no-op: SFX removed.
    },

    playShieldContact(_intensity = 1): void {
      // Safe no-op: SFX removed.
    },

    playPadTouchdown(): void {
      // Safe no-op: SFX removed.
    },

    playGateClear(): void {
      // Safe no-op: SFX removed.
    },

    playNearMiss(_panRight = 0): void {
      // Safe no-op: SFX removed.
    },

    dispose(): void {
      // Safe no-op: SFX removed.
    },
  };
}
