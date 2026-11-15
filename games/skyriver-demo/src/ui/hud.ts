/**
 * @file hud.ts - The Skyriver DOM HUD overlay.
 *
 * This module builds the HUD with document.createElement and one injected style tag.
 * It uses zero external images, fonts, or frameworks.
 *
 * The frame bar shows in normal flight and free flight by default (owner request, 2026-11-14).
 * It has three lines: the tick, the camera pose, and the craft spawn line. The spawn line is the
 * `?spawn=` value for the craft pose, so a reported place can be opened again. The URL parameter
 * framebar=0 hides it in flight. The touch preset also hides it in flight. It still shows while paused,
 * and while the debug line is on.
 * The Copy link button copies a free-flight URL that starts at the spawn line.
 *
 * The debug line (tier, fps, draw calls) stays hidden until F3, Backquote, or ?debug=1 turns it on.
 * Press P to pause and inspect frames.
 */
import type { SkyriverHudEvent } from '../sim/session';
import type { SkyriverMode } from '../sim/systems';
import { nextControlPreset, type ControlPreset } from '../controls';

const HUD_STYLE_ID = 'skyriver-hud-style';
/** Touch hint lifetime before fade, in milliseconds. */
const HINT_FADE_MS = 5000;
/** Discovery and near-miss banner lifetime, in milliseconds. */
const CALLOUT_DURATION_MS = 2200;

const HUD_CSS = `
.skyriver-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  font: 500 13px/1.35 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  color: #c9d4e4;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  -webkit-user-select: none;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
}
.skyriver-hud__readout {
  position: absolute;
  top: calc(12px + env(safe-area-inset-top, 0px));
  left: calc(12px + env(safe-area-inset-left, 0px));
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
}
.skyriver-hud__badge {
  pointer-events: auto;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  padding: 5px 12px;
  border: 1.5px solid rgba(79, 210, 255, 0.7);
  border-radius: 4px;
  background: rgba(6, 16, 28, 0.85);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #cce9ff;
  box-shadow: 0 0 10px rgba(79, 210, 255, 0.25);
  transition: border-color 120ms ease-out, background 120ms ease-out, color 120ms ease-out, box-shadow 120ms ease-out;
}
.skyriver-hud__badge:hover {
  border-color: rgba(140, 232, 255, 0.95);
}
.skyriver-hud__badge:active {
  transform: scale(0.97);
}
.skyriver-hud__badge--mode-freefly {
  border-color: rgba(255, 126, 92, 0.85);
  background: rgba(32, 12, 8, 0.85);
  color: #ffd0c2;
  box-shadow: 0 0 10px rgba(255, 126, 92, 0.35);
}
.skyriver-hud__badge--mode-freefly:hover {
  border-color: rgba(255, 168, 142, 0.98);
}
.skyriver-hud__mode-hint {
  font-size: 11px;
  letter-spacing: 0.04em;
  color: #8ea2bd;
  text-transform: uppercase;
}
.skyriver-hud__mode-hint kbd {
  font: inherit;
  color: #ffffff;
  font-weight: 700;
}
.skyriver-hud__preset {
  pointer-events: auto;
  font: inherit;
  color: #cce9ff;
  background: rgba(6, 16, 28, 0.94);
  border: 1px solid rgba(79, 210, 255, 0.7);
  border-radius: 4px;
  padding: 8px 12px;
  min-height: 44px;
  cursor: pointer;
}
.skyriver-hud__preset:focus-visible { outline: 2px solid #ffffff; outline-offset: 3px; }
.skyriver-hud__preset:active { transform: scale(0.97); }
.skyriver-hud__frame-bar {
  display: none;
  flex-direction: column;
  gap: 4px;
  padding: 6px 10px;
  border: 1px solid rgba(150, 180, 220, 0.45);
  border-radius: 4px;
  background: rgba(6, 12, 22, 0.86);
  /* The bar passes clicks to the canvas. Only the buttons and the two text lines take them. */
  pointer-events: none;
}
.skyriver-hud__frame-bar--visible {
  display: flex;
}
.skyriver-hud__frame-top {
  display: flex;
  align-items: center;
  gap: 8px;
}
.skyriver-hud__frame-num {
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: #eaf1fb;
  min-width: 96px;
}
.skyriver-hud__frame-pose,
.skyriver-hud__frame-spawn {
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  color: #9fb3cc;
  text-transform: none;
  white-space: nowrap;
  /* The two text lines can be selected and copied. They are the only frame bar parts that take the mouse. */
  pointer-events: auto;
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}
.skyriver-hud__frame-btn {
  pointer-events: auto;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: #cce9ff;
  background: rgba(14, 28, 46, 0.92);
  border: 1px solid rgba(79, 210, 255, 0.65);
  border-radius: 3px;
  padding: 3px 8px;
  min-height: 26px;
  cursor: pointer;
}
.skyriver-hud__frame-btn:hover {
  background: rgba(24, 48, 76, 0.95);
  border-color: rgba(120, 225, 255, 0.9);
}
.skyriver-hud__frame-btn:active { transform: scale(0.97); }
.skyriver-hud__frame-btn--paused {
  border-color: rgba(255, 179, 0, 0.85);
  background: rgba(44, 28, 6, 0.92);
  color: #ffe08a;
}
.skyriver-hud__speed {
  font-size: 26px;
  line-height: 1;
  letter-spacing: 0.02em;
  color: #eaf1fb;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.8);
}
.skyriver-hud__speed span {
  font-size: 11px;
  color: #8ea2bd;
  margin-left: 4px;
}
.skyriver-hud__boost {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #b4c3d8;
}
.skyriver-hud__boost-bar {
  width: 88px;
  height: 6px;
  border-radius: 3px;
  border: 1px solid rgba(180, 210, 240, 0.55);
  background: rgba(6, 10, 18, 0.85);
  overflow: hidden;
}
.skyriver-hud__boost-fill {
  display: block;
  height: 100%;
  width: 0%;
  background: #4fd2ff;
  transition: width 90ms linear, background-color 140ms ease-out;
}
.skyriver-hud__boost-fill--low {
  background: #ff7e5c;
}
.skyriver-hud__boost--active {
  color: #9fe6ff;
}
.skyriver-hud__flash {
  min-height: 14px;
  font-size: 11px;
  color: #7f93ae;
  opacity: 0;
  transition: opacity 180ms ease-out;
}
.skyriver-hud__flash--on { opacity: 1; }
.skyriver-hud__nav {
  position: absolute;
  top: calc(12px + env(safe-area-inset-top, 0px));
  left: 50%;
  transform: translateX(-50%);
  display: none;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  pointer-events: none;
  max-width: min(560px, calc(100vw - 300px));
}
.skyriver-hud__nav--visible {
  display: flex;
}
.skyriver-hud__compass {
  padding: 4px 12px;
  border: 1px solid rgba(79, 210, 255, 0.45);
  border-radius: 4px;
  background: rgba(6, 14, 24, 0.80);
  font-size: 12px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.08em;
  color: #dff4ff;
  white-space: pre;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
}
.skyriver-hud__telemetry {
  padding: 3px 10px;
  border-radius: 3px;
  background: rgba(6, 12, 22, 0.72);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.06em;
  color: #b8cde4;
  white-space: nowrap;
}
.skyriver-hud__objectives {
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.06em;
  color: #8fb4d6;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.9);
  white-space: nowrap;
}
.skyriver-hud__callout {
  margin-top: 4px;
  padding: 5px 14px;
  border-radius: 4px;
  border: 1px solid rgba(79, 210, 255, 0.85);
  background: rgba(6, 20, 34, 0.92);
  color: #e6f8ff;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  box-shadow: 0 0 14px rgba(79, 210, 255, 0.35);
  opacity: 0;
  transform: translateY(-4px);
  transition: opacity 160ms ease-out, transform 160ms ease-out;
}
.skyriver-hud__callout--on {
  opacity: 1;
  transform: translateY(0);
}
.skyriver-hud__callout--pad {
  border-color: rgba(88, 242, 170, 0.9);
  background: rgba(6, 28, 20, 0.92);
  color: #caffdf;
  box-shadow: 0 0 14px rgba(88, 242, 170, 0.35);
}
.skyriver-hud__callout--gate {
  border-color: rgba(255, 196, 86, 0.92);
  background: rgba(32, 20, 6, 0.92);
  color: #ffe9bd;
  box-shadow: 0 0 14px rgba(255, 196, 86, 0.35);
}
.skyriver-hud__callout--nearmiss {
  border-color: rgba(255, 126, 92, 0.92);
  background: rgba(34, 12, 8, 0.92);
  color: #ffd5c8;
  box-shadow: 0 0 14px rgba(255, 126, 92, 0.35);
}
.skyriver-hud__fps {
  position: absolute;
  top: calc(10px + env(safe-area-inset-top, 0px));
  right: calc(12px + env(safe-area-inset-right, 0px));
  padding: 3px 8px;
  border-radius: 4px;
  background: rgba(8, 12, 20, 0.55);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.04em;
  color: #8ea2bd;
  user-select: none;
  pointer-events: none;
}
.skyriver-hud__fps--warn { color: #ffb300; }
.skyriver-hud__fps--low { color: #ff5470; }
.skyriver-hud__audio-btn {
  position: absolute;
  top: calc(38px + env(safe-area-inset-top, 0px));
  right: calc(12px + env(safe-area-inset-right, 0px));
  pointer-events: auto;
  font: inherit;
  font-size: 11px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: #b8cde4;
  background: rgba(6, 16, 28, 0.82);
  border: 1px solid rgba(120, 175, 220, 0.45);
  border-radius: 4px;
  padding: 4px 8px;
  cursor: pointer;
}
.skyriver-hud__audio-btn:hover {
  border-color: rgba(140, 225, 255, 0.85);
  color: #eaf6ff;
}
.skyriver-hud__audio-btn--muted {
  color: #8a9bb2;
  border-color: rgba(120, 140, 165, 0.35);
}
.skyriver-hud__debug {
  position: absolute;
  bottom: calc(10px + env(safe-area-inset-bottom, 0px));
  left: calc(12px + env(safe-area-inset-left, 0px));
  display: none;
  max-width: 70vw;
  padding: 5px 8px;
  border-radius: 3px;
  background: rgba(8, 12, 20, 0.6);
  font-size: 11px;
  letter-spacing: 0.02em;
  text-transform: none;
  color: #8ea2bd;
  white-space: pre-line;
}
.skyriver-hud__debug--on { display: block; }
.skyriver-hud__controls {
  display: none;
  position: absolute;
  right: calc(14px + env(safe-area-inset-right, 0px));
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  flex-direction: column;
  gap: 10px;
  pointer-events: auto;
  touch-action: none;
}
.skyriver-hud__button {
  min-width: 74px;
  min-height: 44px;
  padding: 11px 14px;
  border: 1px solid rgba(150, 180, 220, 0.4);
  border-radius: 4px;
  background: rgba(10, 16, 26, 0.6);
  color: #c9d4e4;
  font: inherit;
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  cursor: pointer;
  touch-action: none;
}
.skyriver-hud__button:active,
.skyriver-hud__button--held {
  border-color: rgba(79, 210, 255, 0.8);
  background: rgba(24, 48, 68, 0.75);
  color: #e6f6ff;
}
.skyriver-hud__hint {
  position: absolute;
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  left: 50%;
  transform: translateX(-50%);
  max-width: calc(100vw - 220px);
  white-space: nowrap;
  padding: 7px 12px;
  border: 1px solid rgba(150, 180, 220, 0.45);
  border-radius: 4px;
  background: rgba(6, 10, 18, 0.9);
  font-size: 12px;
  line-height: 1.5;
  color: #e4ecf7;
  text-align: center;
}
.skyriver-hud__hint kbd {
  font: inherit;
  color: #ffffff;
  font-weight: 700;
}
.skyriver-hud__hint-touch { display: none; }
.skyriver-hud__hint { transition: opacity 600ms ease-out; }
.skyriver-hud__hint--faded { opacity: 0; }
.skyriver-hud--preset-touch .skyriver-hud__controls { display: flex; }
.skyriver-hud--preset-touch .skyriver-hud__hint {
  top: calc(224px + env(safe-area-inset-top, 0px));
  bottom: auto;
  box-sizing: border-box;
  width: min(350px, calc(100vw - 24px));
  max-width: min(350px, calc(100vw - 24px));
  padding: 10px;
  background: rgba(4, 10, 18, 0.88);
  border-radius: 8px;
  white-space: normal;
  line-height: 1.5;
  overflow: visible;
}
@media (hover: none) and (pointer: coarse) {
  .skyriver-hud__controls { display: flex; }
  .skyriver-hud__mode-hint { display: none; }
  .skyriver-hud__hint-desktop { display: none; }
  .skyriver-hud__hint-touch { display: inline; }
  .skyriver-hud__nav {
    top: calc(54px + env(safe-area-inset-top, 0px));
    max-width: 72vw;
  }
  .skyriver-hud__hint {
    top: calc(14px + env(safe-area-inset-top, 0px));
    bottom: auto;
    max-width: 60vw;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 13px;
  }
}
@media (max-width: 760px) {
  .skyriver-hud__nav { display: none !important; }
}
@media (max-width: 520px) {
  .skyriver-hud__speed { font-size: 22px; }
  .skyriver-hud__frame-bar { box-sizing: border-box; max-width: calc(100vw - 24px); }
  .skyriver-hud__frame-top { flex-wrap: wrap; gap: 6px; }
  .skyriver-hud__frame-num { min-width: 0; font-size: 11px; }
  .skyriver-hud__frame-pose,
  .skyriver-hud__frame-spawn { font-size: 9px; }
  .skyriver-hud__frame-btn { font-size: 10px; padding: 3px 6px; }
}
.skyriver-hud__hint--controller, .skyriver-hud__hint--keys {
  top: auto;
  bottom: calc(20px + env(safe-area-inset-bottom, 0px));
  width: min(720px, calc(100vw - 32px));
  max-width: calc(100vw - 32px);
  white-space: normal;
  overflow: visible;
  text-overflow: clip;
}
@media (hover: none) and (pointer: coarse) {
  .skyriver-hud__hint--controller, .skyriver-hud__hint--keys { bottom: calc(76px + env(safe-area-inset-bottom, 0px)); }
}
`;

/** Exact camera and frame coordinates shown in the HUD for frame reproduction. */
export interface SkyriverHudFramePose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly targetZ: number;
  readonly fov: number;
}

/**
 * The craft pose for the frame bar spawn line. It comes from the same presented pose as the
 * navigation state. Metres for x, y, z. The heading is in turns.
 */
export interface SkyriverHudCraftPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Heading in turns (one turn is 360 degrees). 0 points along +Z. Positive turns toward +X. */
  readonly yawTurns: number;
}

/** Live open-city navigation, district, stratum, and discovery telemetry. */
export interface SkyriverHudNavigationState {
  /** Heading in degrees clockwise from +Z north, in [0, 360). */
  readonly headingDeg: number;
  /** World altitude in metres. */
  readonly altitudeM: number;
  /** Vertical stratum label (for example 'mid-canyon' or 'cloud-crown'). */
  readonly stratumName: string;
  /** 2D spatial district or outer metropolitan sector name. */
  readonly districtName: string;
  /** Discovered rooftop landing pads count. */
  readonly padsVisited: number;
  /** Total rooftop landing pads in the city. */
  readonly padsTotal: number;
  /** Cleared aerial sky-gates count. */
  readonly gatesCleared: number;
  /** Total aerial sky-gates in the city. */
  readonly gatesTotal: number;
  /** Bearing in degrees [0, 360) to nearest unvisited landing pad, or null if all visited. */
  readonly nearestPadBearingDeg?: number | null;
  /** Distance in metres to nearest unvisited landing pad, or null. */
  readonly nearestPadDistanceM?: number | null;
  /** Bearing in degrees [0, 360) to nearest uncleared sky-gate, or null if all cleared. */
  readonly nearestGateBearingDeg?: number | null;
  /** Distance in metres to nearest uncleared sky-gate, or null. */
  readonly nearestGateDistanceM?: number | null;
}

/** What the HUD shows each frame. All presentation values. */
export interface SkyriverHudState {
  readonly mode: SkyriverMode;
  /** Metres per second, before the boost multiplier. */
  readonly speed: number;
  /** True while boost is held. */
  readonly boosting: boolean;
  /** Seconds of boost held. */
  readonly boostT: number;
  /** Boost seconds scale for legacy callers when boostFuel is omitted. */
  readonly boostCapacity: number;
  /** Optional remaining boost tank fraction in [0, 1]. */
  readonly boostFuel?: number;
  /** Optional active boost speed multiplier in [1, 1.8]. */
  readonly boostMultiplier?: number;
  readonly paused: boolean;
  /** Confirmed simulation tick index. */
  readonly tick?: number;
  /** Sub-tick interpolation fraction in [0, 1). */
  readonly alpha?: number;
  /** Total rendered frames. */
  readonly frame?: number;
  /** Camera position, target, and field of view for exact screenshot reproduction. */
  readonly cameraPose?: SkyriverHudFramePose;
  /** Craft position and heading, shown as the `spawn` line of the frame bar. */
  readonly craftPose?: SkyriverHudCraftPose;
  /** Open-city spatial navigation, compass, and discovery state. */
  readonly navigation?: SkyriverHudNavigationState;
}

/** The debug line fields (hidden unless the debug flag is on). */
export interface SkyriverHudDebug {
  readonly tier: string;
  readonly fps: number;
  readonly drawCalls: number;
  readonly drawCallBudget: number;
  readonly cars: number;
  readonly tick: number;
  readonly alpha: number;
  readonly adapter: string | null;
  readonly rollbacks: number;
}

export type SkyriverHudCalloutTone = 'pad' | 'gate' | 'nearmiss';

export interface SkyriverHudOptions {
  /** Where the overlay mounts. main.ts passes #app. */
  readonly root: HTMLElement;
  /** Start with the debug line visible. */
  readonly debug?: boolean;
  /** Show the frame bar in normal flight. Default true. main.ts passes false for ?framebar=0. */
  readonly frameBar?: boolean;
  /** Writes the Copy link text to the clipboard. Default is navigator.clipboard.writeText. */
  readonly writeClipboard?: (text: string) => Promise<void>;
  /** The page URL that Copy link starts from. Default is the window location. */
  readonly currentHref?: () => string;
  /** Starting flight mode (0 = autopilot, 1 = free flight). */
  readonly initialMode?: SkyriverMode;
  readonly initialPreset?: ControlPreset;
  readonly initialAudioMuted?: boolean;
  readonly onPresetChange?: (preset: ControlPreset) => void;
  /** MODE button or badge click. One tap queues one toggle. */
  readonly onModeTap: () => void;
  /** BOOST button, held: down and up are separate. */
  readonly onBoostDown: () => void;
  readonly onBoostUp: () => void;
  /** Pause / resume button in the frame inspector bar. */
  readonly onPauseToggle?: () => void;
  /** Step one simulation tick backward through recorded history. */
  readonly onStepBackTick?: () => void;
  /** Step one simulation tick forward. */
  readonly onStepTick?: () => void;
  /** Optional audio mute toggle callback. */
  readonly onAudioToggle?: () => void;
}

export interface SkyriverHud {
  readonly element: HTMLElement;
  /** Per-frame refresh. Writes only the fields that changed. */
  update(state: SkyriverHudState): void;
  setControlPreset(preset: ControlPreset): void;
  setHelpVisible(visible: boolean): void;
  setAudioMuted(muted: boolean): void;
  notifyControllerInput(): void;
  /** Debug line refresh. Cheap no-op while the line is hidden. */
  setFps(fps: number): void;
  updateDebug(debug: SkyriverHudDebug): void;
  setDebugVisible(visible: boolean): void;
  toggleDebug(): boolean;
  readonly debugVisible: boolean;
  /** Shows one deduped sim event. Called from runner.subscribeEvents. */
  showEvent(event: SkyriverHudEvent): void;
  /** Shows a discovery or near-miss banner below the compass. */
  showCallout(text: string, tone?: SkyriverHudCalloutTone): void;
  /** Total events shown. */
  readonly eventCount: number;
  dispose(): void;
}

export const MODE_LABEL: Readonly<Record<SkyriverMode, string>> = Object.freeze({
  0: 'autopilot',
  1: 'free flight',
});

export interface SkyriverHelpItem {
  readonly key: string;
  readonly label: string;
}

export interface SkyriverModeHelp {
  readonly desktop: readonly SkyriverHelpItem[];
  readonly touch: string;
  readonly toggleHint: string;
}

export const SKYRIVER_MODE_HELP: Readonly<Record<SkyriverMode, SkyriverModeHelp>> = Object.freeze({
  0: Object.freeze({
    desktop: Object.freeze([
      Object.freeze({ key: 'wasd', label: ' orbit camera \u00b7 ' }),
      Object.freeze({ key: 'shift z', label: ' speed \u00b7 ' }),
      Object.freeze({ key: 'm', label: ' switch to free flight \u00b7 ' }),
      Object.freeze({ key: 'f3', label: ' stats' }),
    ]),
    touch: 'two finger drag: camera \u00b7 one finger or release: camera returns slowly \u00b7 hold low: boost \u00b7 mode: switch to free flight to steer',
    toggleHint: 'press M for free flight',
  }),
  1: Object.freeze({
    desktop: Object.freeze([
      Object.freeze({ key: 'wasd', label: ' steer \u00b7 ' }),
      Object.freeze({ key: 'shift z', label: ' throttle \u00b7 ' }),
      Object.freeze({ key: 'b', label: ' boost \u00b7 ' }),
      Object.freeze({ key: 'middle drag', label: ' free look \u00b7 ' }),
      Object.freeze({ key: 'm', label: ' back to autopilot \u00b7 ' }),
      Object.freeze({ key: 'f3', label: ' stats' }),
    ]),
    touch: 'one finger drag: steer \u00b7 two finger drag: camera \u00b7 boost: button \u00b7 tap: no flight action \u00b7 one finger or release: camera returns slowly \u00b7 mode: back to autopilot',
    toggleHint: 'press M for autopilot',
  }),
});

const TOUCH_MODE_HELP: Readonly<Record<SkyriverMode, readonly SkyriverHelpItem[]>> = {
  0: [
    { key: 'two finger drag', label: ' camera \u00b7 ' },
    { key: 'one finger or release', label: ' camera returns slowly \u00b7 ' },
    { key: 'hold low', label: ' boost \u00b7 ' },
    { key: 'mode', label: ' switch to free flight to steer' },
  ],
  1: [
    { key: 'one finger drag', label: ': steer \u00b7 ' },
    { key: 'two finger drag', label: ': camera \u00b7 ' },
    { key: 'boost', label: ': button \u00b7 ' },
    { key: 'tap', label: ': no flight action \u00b7 ' },
    { key: 'one finger or release', label: ': camera returns slowly \u00b7 ' },
    { key: 'mode', label: ': back to autopilot' },
  ],
};

const MOUSE_MODE_HELP: Readonly<Record<SkyriverMode, readonly SkyriverHelpItem[]>> = {
  0: [
    { key: 'drag', label: ' orbit camera \u00b7 ' },
    { key: 'shift', label: ' boost \u00b7 ' },
    { key: 'm', label: ' switch to free flight \u00b7 ' },
    { key: 'f3', label: ' stats' },
  ],
  1: [
    { key: 'mouse drag', label: ' steer; release to center \u00b7 ' },
    { key: 'w s', label: ' throttle \u00b7 ' },
    { key: 'a d', label: ' strafe \u00b7 ' },
    { key: 'space c', label: ' climb / dive \u00b7 ' },
    { key: 'shift', label: ' boost \u00b7 ' },
    { key: 'ctrl / alt', label: ' brake \u00b7 ' },
    { key: 'middle drag', label: ' free look \u00b7 ' },
    { key: 'm', label: ' back to autopilot \u00b7 ' },
    { key: 'f3', label: ' stats' },
  ],
};

const CARDINALS: readonly string[] = Object.freeze(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);

export function normalizeCompassDegrees(deg: number): number {
  const wrapped = deg % 360;
  return wrapped < 0 ? wrapped + 360 : wrapped;
}

export function formatCardinalDirection(deg: number): string {
  const norm = normalizeCompassDegrees(deg);
  const idx = Math.round(norm / 45) % 8;
  return CARDINALS[idx] ?? 'N';
}

function signedAngleDeltaDeg(targetDeg: number, headingDeg: number): number {
  let diff = normalizeCompassDegrees(targetDeg) - normalizeCompassDegrees(headingDeg);
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

/**
 * Formats a compact 21-slot monospace compass tape around the current heading,
 * embedding relative bearing markers for the nearest unvisited pad (\u25c6) and sky-gate (\u25ce).
 */
export function formatCompassTape(
  headingDeg: number,
  padBearingDeg?: number | null,
  gateBearingDeg?: number | null,
): string {
  const norm = normalizeCompassDegrees(headingDeg);
  const slots = new Array<string>(21).fill('\u00b7');
  const halfSpanSlots = 10;
  const degPerSlot = 6;

  for (let i = -halfSpanSlots; i <= halfSpanSlots; i += 1) {
    const slotDeg = normalizeCompassDegrees(Math.round(norm / degPerSlot) * degPerSlot + i * degPerSlot);
    const slotIdx = i + halfSpanSlots;
    if (slotDeg % 90 === 0) {
      slots[slotIdx] = slotDeg === 0 ? 'N' : slotDeg === 90 ? 'E' : slotDeg === 180 ? 'S' : 'W';
    } else if (slotDeg % 30 === 0) {
      slots[slotIdx] = '|';
    }
  }

  if (gateBearingDeg !== undefined && gateBearingDeg !== null && Number.isFinite(gateBearingDeg)) {
    const rel = signedAngleDeltaDeg(gateBearingDeg, norm);
    const slot = Math.max(0, Math.min(20, Math.round(halfSpanSlots + rel / degPerSlot)));
    slots[slot] = '\u25ce';
  }
  if (padBearingDeg !== undefined && padBearingDeg !== null && Number.isFinite(padBearingDeg)) {
    const rel = signedAngleDeltaDeg(padBearingDeg, norm);
    const slot = Math.max(0, Math.min(20, Math.round(halfSpanSlots + rel / degPerSlot)));
    slots[slot] = '\u25c6';
  }

  const headingStr = String(Math.round(norm) % 360).padStart(3, '0');
  const cardinal = formatCardinalDirection(norm).padEnd(2, ' ');
  return `${slots.slice(0, 10).join('')} [${headingStr}\u00b0 ${cardinal}] ${slots.slice(11).join('')}`;
}

function formatDistanceCompact(distanceM: number): string {
  if (distanceM >= 1000) {
    return `${(distanceM / 1000).toFixed(1)}KM`;
  }
  return `${Math.round(distanceM)}M`;
}

export function formatModeBadge(mode: SkyriverMode, paused = false): string {
  if (paused) return 'paused';
  return MODE_LABEL[mode] ?? 'autopilot';
}

export function formatModeHelpDesktop(mode: SkyriverMode, preset: ControlPreset = 'mouse'): readonly SkyriverHelpItem[] {
  if (preset === 'controller') return [
    { key: 'left stick', label: mode === 1 ? ' steer \u00b7 ' : ' orbit camera \u00b7 ' },
    { key: 'right stick', label: ' look \u00b7 ' },
    { key: 'RT', label: ' throttle \u00b7 ' }, { key: 'LT / B', label: ' brake \u00b7 ' },
    { key: 'A', label: ' boost \u00b7 ' }, { key: 'Y', label: ' mode \u00b7 ' }, { key: 'X', label: ' center look \u00b7 ' },
    { key: 'D-pad left / right', label: ' controls \u00b7 ' }, { key: 'D-pad up / down', label: ' show / hide help' },
  ];
  if (preset === 'touch') return TOUCH_MODE_HELP[mode];
  if (preset === 'mouse') return MOUSE_MODE_HELP[mode];
  return (SKYRIVER_MODE_HELP[mode] ?? SKYRIVER_MODE_HELP[0]).desktop;
}

export function formatModeHelpTouch(mode: SkyriverMode, preset: ControlPreset = 'touch'): string {
  if (preset === 'touch') return (SKYRIVER_MODE_HELP[mode] ?? SKYRIVER_MODE_HELP[0]).touch;
  return formatModeHelpDesktop(mode, preset).map(item => item.key + item.label).join('');
}

export function formatModeToggleHint(mode: SkyriverMode): string {
  return (SKYRIVER_MODE_HELP[mode] ?? SKYRIVER_MODE_HELP[0]).toggleHint;
}

/** How long the Copy link result text stays on the button, in milliseconds. */
const COPY_RESULT_MS = 2000;
const POSE_AXIS_NAMES = ['x', 'y', 'z'] as const;

/**
 * The ?spawn= yaw in whole degrees, in the range (-180, 180]. The input is a heading in turns. 0
 * points along +Z and positive turns point toward +X. A heading of 180 degrees returns 180.
 */
export function craftSpawnYawDeg(yawTurns: number): number {
  if (!Number.isFinite(yawTurns)) {
    throw new Error(`SKYRIVER_HUD_POSE_INVALID: yawTurns=${yawTurns} is not finite`);
  }
  const wrapped = (((yawTurns * 360) % 360) + 360) % 360;
  const signed = wrapped > 180 ? wrapped - 360 : wrapped;
  return Math.round(signed);
}

/**
 * The value after `spawn ` in the frame bar, and the value for ?spawn=x,y,z,yawDeg. x, y, and z
 * have one decimal. The yaw is in whole degrees. A value that is not finite throws, so a bad pose
 * is loud and never shows as NaN.
 */
export function formatSpawnValue(pose: SkyriverHudCraftPose): string {
  const coords = [pose.x, pose.y, pose.z].map((value, index) => {
    if (!Number.isFinite(value)) {
      throw new Error(`SKYRIVER_HUD_POSE_INVALID: ${POSE_AXIS_NAMES[index]}=${value} is not finite`);
    }
    const text = value.toFixed(1);
    return text === '-0.0' ? '0.0' : text;
  });
  return `${coords[0]},${coords[1]},${coords[2]},${craftSpawnYawDeg(pose.yawTurns)}`;
}

/**
 * The Copy link URL. It keeps the origin, the path, and the other query parameters. It sets
 * mode=freefly and spawn=<spawnValue>, and it drops any older spawn or mode value and any hash.
 */
export function buildSpawnLinkUrl(href: string, spawnValue: string): string {
  const url = new URL(href);
  const params = new URLSearchParams(url.search);
  params.delete('spawn');
  params.delete('mode');
  params.set('mode', 'freefly');
  params.set('spawn', spawnValue);
  return `${url.origin}${url.pathname}?${params.toString()}`;
}

function defaultWriteClipboard(text: string): Promise<void> {
  return navigator.clipboard.writeText(text);
}

function installStyle(doc: Document): void {
  if (doc.getElementById(HUD_STYLE_ID) !== null) return;
  const style = doc.createElement('style');
  style.id = HUD_STYLE_ID;
  style.textContent = HUD_CSS;
  doc.head.appendChild(style);
}

function element<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createSkyriverHud(options: SkyriverHudOptions): SkyriverHud {
  const doc = options.root.ownerDocument;
  installStyle(doc);

  const initialMode = options.initialMode ?? 0;
  const element_ = element(doc, 'div', 'skyriver-hud');

  const readout = element(doc, 'div', 'skyriver-hud__readout');
  const modeBadge = element(doc, 'div', 'skyriver-hud__badge', formatModeBadge(initialMode));
  if (initialMode === 1) {
    modeBadge.classList.add('skyriver-hud__badge--mode-freefly');
  }
  const modeHint = element(doc, 'div', 'skyriver-hud__mode-hint');
  let preset = options.initialPreset ?? 'mouse';
  const presetButton = element(doc, 'button', 'skyriver-hud__preset');
  presetButton.type = 'button';

  const frameBar = element(doc, 'div', 'skyriver-hud__frame-bar');
  const frameTop = element(doc, 'div', 'skyriver-hud__frame-top');
  const frameNum = element(doc, 'span', 'skyriver-hud__frame-num', 'TICK 0.00');
  const pauseBtn = element(doc, 'button', 'skyriver-hud__frame-btn skyriver-hud__pause-btn', 'Pause (P)');
  pauseBtn.type = 'button';
  const copyLinkBtn = element(doc, 'button', 'skyriver-hud__frame-btn skyriver-hud__copy-link-btn', 'Copy link');
  copyLinkBtn.type = 'button';
  const stepBackBtn = element(doc, 'button', 'skyriver-hud__frame-btn skyriver-hud__step-back-btn', 'Back (,)');
  stepBackBtn.type = 'button';
  const stepBtn = element(doc, 'button', 'skyriver-hud__frame-btn skyriver-hud__step-btn', 'Step (.)');
  stepBtn.type = 'button';
  frameTop.append(frameNum, pauseBtn, copyLinkBtn, stepBackBtn, stepBtn);
  const framePose = element(doc, 'div', 'skyriver-hud__frame-pose', '');
  const frameSpawn = element(doc, 'div', 'skyriver-hud__frame-spawn', '');
  frameBar.append(frameTop, framePose, frameSpawn);

  const speed = element(doc, 'div', 'skyriver-hud__speed');
  const speedValue = doc.createElement('b');
  const speedUnit = doc.createElement('span');
  speedUnit.textContent = 'm/s';
  speed.append(speedValue, speedUnit);

  const boost = element(doc, 'div', 'skyriver-hud__boost');
  const boostLabel = doc.createElement('span');
  boostLabel.textContent = 'boost';
  const boostBar = element(doc, 'div', 'skyriver-hud__boost-bar');
  const boostFill = element(doc, 'i', 'skyriver-hud__boost-fill');
  boostBar.appendChild(boostFill);
  boost.append(boostLabel, boostBar);

  const flash = element(doc, 'div', 'skyriver-hud__flash');
  readout.append(modeBadge, modeHint, presetButton, frameBar, speed, boost, flash);

  const navCluster = element(doc, 'div', 'skyriver-hud__nav');
  const compassBar = element(doc, 'div', 'skyriver-hud__compass', '');
  const telemetryBar = element(doc, 'div', 'skyriver-hud__telemetry', '');
  const objectivesBar = element(doc, 'div', 'skyriver-hud__objectives', '');
  const calloutBanner = element(doc, 'div', 'skyriver-hud__callout', '');
  navCluster.append(compassBar, telemetryBar, objectivesBar, calloutBanner);

  const debugLine = element(doc, 'div', 'skyriver-hud__debug');
  const fpsChip = element(doc, 'div', 'skyriver-hud__fps');

  let audioMuted = options.initialAudioMuted === true;
  const audioBtn = element(
    doc,
    'button',
    'skyriver-hud__audio-btn',
    audioMuted ? 'Muted (N)' : 'Audio On (N)',
  );
  audioBtn.type = 'button';
  audioBtn.hidden = options.onAudioToggle === undefined;
  audioBtn.classList.toggle('skyriver-hud__audio-btn--muted', audioMuted);

  const controls = element(doc, 'div', 'skyriver-hud__controls');
  const modeButton = element(doc, 'button', 'skyriver-hud__button', 'mode');
  modeButton.type = 'button';
  const boostButton = element(doc, 'button', 'skyriver-hud__button', 'boost');
  boostButton.type = 'button';
  controls.append(modeButton, boostButton);

  const hint = element(doc, 'div', 'skyriver-hud__hint');
  const hintDesktop = element(doc, 'span', 'skyriver-hud__hint-desktop');
  const hintTouch = element(doc, 'span', 'skyriver-hud__hint-touch');
  hint.append(hintDesktop, hintTouch);

  function renderPresetControls(): void {
    element_.classList.toggle('skyriver-hud--preset-touch', preset === 'touch');
    hint.classList.toggle('skyriver-hud__hint--controller', preset === 'controller');
    hint.classList.toggle('skyriver-hud__hint--keys', preset === 'mouse' || preset === 'legacy');
    boostButton.hidden = preset === 'controller';
    boostButton.disabled = preset === 'controller';
  }
  renderPresetControls();

  function renderModeHelp(mode: SkyriverMode): void {
    hintDesktop.replaceChildren();
    for (const item of formatModeHelpDesktop(mode, preset)) {
      hintDesktop.append(element(doc, 'kbd', '', item.key), doc.createTextNode(item.label));
    }
    hintTouch.textContent = formatModeHelpTouch(mode, preset);

    modeHint.replaceChildren();
    if (preset === 'touch') {
      modeHint.append(
        doc.createTextNode('mode: '),
        element(doc, 'kbd', '', mode === 0 ? 'switch to free flight to steer' : 'back to autopilot'),
      );
    } else {
      modeHint.append(
        doc.createTextNode('press '),
        element(doc, 'kbd', '', preset === 'controller' ? 'Y' : 'm'),
        doc.createTextNode(mode === 0 ? ' for free flight' : ' for autopilot'),
      );
    }
  }

  renderModeHelp(initialMode);

  let explicitHelp: boolean | null = null;
  const fadeHint = (): void => { if (explicitHelp === null) hint.classList.add('skyriver-hud__hint--faded'); };
  let hintTimer = doc.defaultView?.setTimeout(fadeHint, HINT_FADE_MS) ?? null;

  function resetHintFadeTimer(): void {
    if (hintTimer !== null) doc.defaultView?.clearTimeout(hintTimer);
    hintTimer = explicitHelp === null ? doc.defaultView?.setTimeout(fadeHint, HINT_FADE_MS) ?? null : null;
  }

  function presetLabel(p: ControlPreset): string {
    if (p === 'touch') return 'Touch flight';
    if (p === 'mouse') return 'Mouse flight';
    if (p === 'controller') return 'Controller flight';
    return 'Keyboard flight';
  }

  function setControlPreset(next: ControlPreset): void {
    preset = next;
    renderPresetControls();
    syncFrameBarVisibility();
    explicitHelp = null;
    presetButton.textContent = presetLabel(preset);
    presetButton.ariaLabel = `Controls: ${presetButton.textContent}. Change preset`;
    renderModeHelp(lastMode ?? initialMode);
    hint.classList.remove('skyriver-hud__hint--faded');
    resetHintFadeTimer();
  }

  function setAudioMuted(nextMuted: boolean): void {
    audioMuted = nextMuted;
    audioBtn.textContent = audioMuted ? 'Muted (N)' : 'Audio On (N)';
    audioBtn.classList.toggle('skyriver-hud__audio-btn--muted', audioMuted);
  }

  function onPresetClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const next = nextControlPreset(preset);
    setControlPreset(next);
    options.onPresetChange?.(next);
  }
  renderPresetControls();
  presetButton.textContent = presetLabel(preset);
  presetButton.ariaLabel = `Controls: ${presetButton.textContent}. Change preset`;
  presetButton.addEventListener('click', onPresetClick);

  function onPauseClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    options.onPauseToggle?.();
  }

  function onStepBackClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    options.onStepBackTick?.();
  }

  function onStepClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    options.onStepTick?.();
  }

  function onAudioClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    options.onAudioToggle?.();
  }

  pauseBtn.addEventListener('click', onPauseClick);
  copyLinkBtn.addEventListener('click', onCopyLinkClick);
  stepBackBtn.addEventListener('click', onStepBackClick);
  stepBtn.addEventListener('click', onStepClick);
  audioBtn.addEventListener('click', onAudioClick);

  const onPointerDownFade = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || preset === 'touch') {
      hint.classList.remove('skyriver-hud__hint--faded');
      resetHintFadeTimer();
      return;
    }
    fadeHint();
  };
  const onKeyDownFade = (event: KeyboardEvent): void => {
    if (
      event.code !== 'KeyM' &&
      event.code !== 'F3' &&
      event.code !== 'KeyP' &&
      event.code !== 'KeyN' &&
      event.code !== 'Comma' &&
      event.code !== 'Period'
    ) {
      fadeHint();
    }
  };

  options.root.addEventListener('pointerdown', onPointerDownFade, { capture: true });
  doc.defaultView?.addEventListener('keydown', onKeyDownFade);

  element_.append(readout, navCluster, fpsChip, audioBtn, debugLine, controls, hint);
  options.root.appendChild(element_);

  let debugVisible = options.debug === true;
  debugLine.classList.toggle('skyriver-hud__debug--on', debugVisible);

  let eventCount = 0;
  let flashTimer: number | null = null;
  let calloutTimer: number | null = null;

  let lastMode: SkyriverMode | null = null;
  let lastSpeedText = '';
  let lastBoosting: boolean | null = null;
  let lastBoostPercent = -1;
  let lastBoostLow: boolean | null = null;
  let lastPaused: boolean | null = null;
  let lastFrameBarVisible = false;
  let lastFrameNumText = '';
  let lastFramePoseText = '';
  let lastFrameSpawnText = '';
  /** The last spawn value, read by Copy link. Null until the first craft pose arrives. */
  let lastSpawnValue: string | null = null;
  let copyResetTimer: number | null = null;
  let lastNavVisible = false;
  let lastCompassText = '';
  let lastTelemetryText = '';
  let lastObjectivesText = '';
  let lastDebugText = '';
  let lastFpsText = '';

  // The frame bar shows in flight unless framebar=0. It always shows while paused or with the debug line on.
  const frameBarInFlight = options.frameBar !== false;
  function syncFrameBarVisibility(): void {
    // The touch preset keeps the bar off in flight: on a narrow screen it pushes the speed and boost
    // readouts under the touch help panel.
    const visible = (frameBarInFlight && preset !== 'touch') || debugVisible || lastPaused === true;
    if (visible !== lastFrameBarVisible) {
      lastFrameBarVisible = visible;
      frameBar.classList.toggle('skyriver-hud__frame-bar--visible', visible);
    }
  }
  syncFrameBarVisibility();

  function showCopyResult(text: string): void {
    copyLinkBtn.textContent = text;
    if (copyResetTimer !== null) clearTimeout(copyResetTimer);
    copyResetTimer = setTimeout(() => {
      copyLinkBtn.textContent = 'Copy link';
      copyResetTimer = null;
    }, COPY_RESULT_MS) as unknown as number;
  }

  function onCopyLinkClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const spawnValue = lastSpawnValue;
    const readHref = options.currentHref ?? (() => {
      const view = doc.defaultView;
      if (view === null) throw new Error('SKYRIVER_HUD_NO_WINDOW: cannot read the page URL');
      return view.location.href;
    });
    const writeClipboard = options.writeClipboard ?? defaultWriteClipboard;
    // Any failure below shows Copy failed and logs the cause. Nothing fails silently.
    Promise.resolve()
      .then(() => {
        if (spawnValue === null) throw new Error('SKYRIVER_HUD_NO_POSE: no craft pose yet, nothing to copy');
        return writeClipboard(buildSpawnLinkUrl(readHref(), spawnValue));
      })
      .then(
        () => showCopyResult('Copied'),
        (error: unknown) => {
          console.error('[skyriver] Copy link failed:', error);
          showCopyResult('Copy failed');
        },
      );
  }

  function onModeClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    options.onModeTap();
  }

  function onBoostDown(event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    boostButton.classList.add('skyriver-hud__button--held');
    if (boostButton.setPointerCapture !== undefined) {
      try {
        boostButton.setPointerCapture(event.pointerId);
      } catch {
        // Ignore refused pointer capture.
      }
    }
    options.onBoostDown();
  }

  function onBoostUp(event: PointerEvent): void {
    event.stopPropagation();
    boostButton.classList.remove('skyriver-hud__button--held');
    options.onBoostUp();
  }

  modeBadge.addEventListener('click', onModeClick);
  modeButton.addEventListener('click', onModeClick);
  boostButton.addEventListener('pointerdown', onBoostDown);
  boostButton.addEventListener('pointerup', onBoostUp);
  boostButton.addEventListener('pointercancel', onBoostUp);
  boostButton.addEventListener('lostpointercapture', onBoostUp);

  return {
    setControlPreset,
    setAudioMuted,
    setHelpVisible(visible: boolean): void {
      explicitHelp = visible;
      hint.classList.toggle('skyriver-hud__hint--faded', !visible);
      if (hintTimer !== null) doc.defaultView?.clearTimeout(hintTimer);
      hintTimer = null;
    },
    notifyControllerInput: fadeHint,
    element: element_,

    update(state: SkyriverHudState): void {
      if (state.mode !== lastMode) {
        lastMode = state.mode;
        modeBadge.textContent = state.paused ? 'paused' : formatModeBadge(state.mode);
        modeBadge.classList.toggle('skyriver-hud__badge--mode-freefly', state.mode === 1);
        renderModeHelp(state.mode);
        hint.classList.toggle('skyriver-hud__hint--faded', explicitHelp === false);
        resetHintFadeTimer();
      }

      const activeMultiplier = state.mode === 1
        ? (state.boostMultiplier ?? (state.boosting ? 1.8 : 1))
        : 1;
      const speedText = String(Math.round(state.speed * activeMultiplier));
      if (speedText !== lastSpeedText) {
        lastSpeedText = speedText;
        speedValue.textContent = speedText;
      }

      if (state.boosting !== lastBoosting) {
        lastBoosting = state.boosting;
        boost.classList.toggle('skyriver-hud__boost--active', state.boosting);
      }

      const percent = state.boostFuel !== undefined
        ? Math.round(Math.max(0, Math.min(1, state.boostFuel)) * 100)
        : (state.boostCapacity > 0
          ? Math.round(Math.min(state.boostT / state.boostCapacity, 1) * 100)
          : 0);
      if (percent !== lastBoostPercent) {
        lastBoostPercent = percent;
        boostFill.style.width = `${percent}%`;
      }
      const boostLow = state.boostFuel !== undefined && state.boostFuel < 0.25;
      if (boostLow !== lastBoostLow) {
        lastBoostLow = boostLow;
        boostFill.classList.toggle('skyriver-hud__boost-fill--low', boostLow);
      }

      if (state.paused !== lastPaused) {
        lastPaused = state.paused;
        modeBadge.textContent = state.paused ? 'paused' : formatModeBadge(state.mode);
        pauseBtn.textContent = state.paused ? 'Resume (P)' : 'Pause (P)';
        pauseBtn.classList.toggle('skyriver-hud__frame-btn--paused', state.paused);
        syncFrameBarVisibility();
      }

      if (state.tick !== undefined) {
        const alphaVal = state.alpha ?? 0;
        const frameNumText = `TICK ${(state.tick + alphaVal).toFixed(2)}`;
        if (frameNumText !== lastFrameNumText) {
          lastFrameNumText = frameNumText;
          frameNum.textContent = frameNumText;
        }
      }

      if (state.cameraPose !== undefined) {
        const cp = state.cameraPose;
        const dx = cp.targetX - cp.x;
        const dy = cp.targetY - cp.y;
        const dz = cp.targetZ - cp.z;
        const yawDeg = Math.round((Math.atan2(dx, dz) * 180) / Math.PI);
        const pitchDeg = Math.round((Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI);
        const poseText = `cam ${Math.round(cp.x)},${Math.round(cp.y)},${Math.round(cp.z)} \u00b7 aim ${yawDeg}\u00b0,${pitchDeg}\u00b0 \u00b7 fov ${Math.round(cp.fov)}`;
        if (poseText !== lastFramePoseText) {
          lastFramePoseText = poseText;
          framePose.textContent = poseText;
        }
      }

      if (state.craftPose !== undefined) {
        const spawnValue = formatSpawnValue(state.craftPose);
        lastSpawnValue = spawnValue;
        const spawnText = `spawn ${spawnValue}`;
        if (spawnText !== lastFrameSpawnText) {
          lastFrameSpawnText = spawnText;
          frameSpawn.textContent = spawnText;
        }
      }

      const nav = state.navigation;
      const navVisible = nav !== undefined;
      if (navVisible !== lastNavVisible) {
        lastNavVisible = navVisible;
        navCluster.classList.toggle('skyriver-hud__nav--visible', navVisible);
      }
      if (nav !== undefined) {
        const compassText = formatCompassTape(
          nav.headingDeg,
          nav.nearestPadBearingDeg,
          nav.nearestGateBearingDeg,
        );
        if (compassText !== lastCompassText) {
          lastCompassText = compassText;
          compassBar.textContent = compassText;
        }

        const altStr = `${Math.round(nav.altitudeM)}M`;
        const telemetryText = `ALT ${altStr} \u00b7 ${nav.stratumName} \u00b7 ${nav.districtName}`;
        if (telemetryText !== lastTelemetryText) {
          lastTelemetryText = telemetryText;
          telemetryBar.textContent = telemetryText;
        }

        const parts = [`PADS ${nav.padsVisited}/${nav.padsTotal} \u00b7 GATES ${nav.gatesCleared}/${nav.gatesTotal}`];
        if (
          nav.nearestPadDistanceM !== undefined &&
          nav.nearestPadDistanceM !== null &&
          nav.nearestPadBearingDeg !== undefined &&
          nav.nearestPadBearingDeg !== null
        ) {
          parts.push(`\u25c6 ${formatDistanceCompact(nav.nearestPadDistanceM)} ${formatCardinalDirection(nav.nearestPadBearingDeg)}`);
        }
        if (
          nav.nearestGateDistanceM !== undefined &&
          nav.nearestGateDistanceM !== null &&
          nav.nearestGateBearingDeg !== undefined &&
          nav.nearestGateBearingDeg !== null
        ) {
          parts.push(`\u25ce ${formatDistanceCompact(nav.nearestGateDistanceM)} ${formatCardinalDirection(nav.nearestGateBearingDeg)}`);
        }
        const objectivesText = parts.join('   ');
        if (objectivesText !== lastObjectivesText) {
          lastObjectivesText = objectivesText;
          objectivesBar.textContent = objectivesText;
        }
      }
    },

    setFps(fps: number): void {
      const fpsText = `${Math.round(fps)} fps`;
      if (fpsText === lastFpsText) return;
      lastFpsText = fpsText;
      fpsChip.textContent = fpsText;
      const state = fps >= 50 ? '' : fps >= 30 ? 'skyriver-hud__fps--warn' : 'skyriver-hud__fps--low';
      fpsChip.className = `skyriver-hud__fps${state ? ` ${state}` : ''}`;
    },

    updateDebug(debug: SkyriverHudDebug): void {
      if (!debugVisible) return;
      const budget = debug.drawCalls <= debug.drawCallBudget ? 'ok' : 'OVER';
      const text = [
        `tier ${debug.tier}  fps ${debug.fps.toFixed(1)}`,
        `draw ${debug.drawCalls}/${debug.drawCallBudget} ${budget}  cars ${debug.cars}`,
        `tick ${debug.tick}  alpha ${debug.alpha.toFixed(2)}  rollbacks ${debug.rollbacks}`,
        debug.adapter === null ? 'adapter unavailable' : `gpu ${debug.adapter}`,
      ].join('\n');
      if (text !== lastDebugText) {
        lastDebugText = text;
        debugLine.textContent = text;
      }
    },

    setDebugVisible(visible: boolean): void {
      debugVisible = visible;
      debugLine.classList.toggle('skyriver-hud__debug--on', visible);
      syncFrameBarVisibility();
    },

    toggleDebug(): boolean {
      debugVisible = !debugVisible;
      debugLine.classList.toggle('skyriver-hud__debug--on', debugVisible);
      syncFrameBarVisibility();
      return debugVisible;
    },

    get debugVisible(): boolean {
      return debugVisible;
    },

    showEvent(event: SkyriverHudEvent): void {
      eventCount += 1;
      flash.textContent = event.kind === 'mode'
        ? `${MODE_LABEL[event.mode]} engaged`
        : event.kind === 'shield'
          ? 'shield deflection'
          : event.edge === 'start'
            ? 'boost'
            : 'boost released';
      flash.classList.add('skyriver-hud__flash--on');
      if (flashTimer !== null) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        flash.classList.remove('skyriver-hud__flash--on');
        flashTimer = null;
      }, 900) as unknown as number;
    },

    showCallout(text: string, tone: SkyriverHudCalloutTone = 'pad'): void {
      calloutBanner.textContent = text;
      calloutBanner.classList.toggle('skyriver-hud__callout--pad', tone === 'pad');
      calloutBanner.classList.toggle('skyriver-hud__callout--gate', tone === 'gate');
      calloutBanner.classList.toggle('skyriver-hud__callout--nearmiss', tone === 'nearmiss');
      calloutBanner.classList.add('skyriver-hud__callout--on');
      if (calloutTimer !== null) clearTimeout(calloutTimer);
      calloutTimer = setTimeout(() => {
        calloutBanner.classList.remove('skyriver-hud__callout--on');
        calloutTimer = null;
      }, CALLOUT_DURATION_MS) as unknown as number;
    },

    get eventCount(): number {
      return eventCount;
    },

    dispose(): void {
      if (flashTimer !== null) clearTimeout(flashTimer);
      if (calloutTimer !== null) clearTimeout(calloutTimer);
      if (copyResetTimer !== null) clearTimeout(copyResetTimer);
      if (hintTimer !== null && doc.defaultView != null) {
        doc.defaultView.clearTimeout(hintTimer);
      }
      options.root.removeEventListener('pointerdown', onPointerDownFade, { capture: true });
      doc.defaultView?.removeEventListener('keydown', onKeyDownFade);
      modeBadge.removeEventListener('click', onModeClick);
      modeButton.removeEventListener('click', onModeClick);
      presetButton.removeEventListener('click', onPresetClick);
      pauseBtn.removeEventListener('click', onPauseClick);
      copyLinkBtn.removeEventListener('click', onCopyLinkClick);
      stepBackBtn.removeEventListener('click', onStepBackClick);
      stepBtn.removeEventListener('click', onStepClick);
      audioBtn.removeEventListener('click', onAudioClick);
      boostButton.removeEventListener('pointerdown', onBoostDown);
      boostButton.removeEventListener('pointerup', onBoostUp);
      boostButton.removeEventListener('pointercancel', onBoostUp);
      boostButton.removeEventListener('lostpointercapture', onBoostUp);
      element_.remove();
    },
  };
}
