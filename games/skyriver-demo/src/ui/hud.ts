/**
 * @file hud.ts — the Skyriver HUD: a DOM overlay built in JS, with no assets and no framework.
 *
 * Plan anchors (.plans/skyriver-syncplay-demo.html, .plans/open-city.html):
 *   File Roster — "src/ui/hud.ts: Mode/speed/tier/stats DOM HUD".
 *   R5 — touch controls on mobile; mode switches are events.
 *   R8 — zero third-party assets, and no "Megacity" in user-facing strings.
 *   A5 — the mode toggle is reachable and each toggle shows exactly one event.
 *   T1 — shield display: showEvent gives shield deflection its own display instead of boost text.
 *
 * Everything is created with document.createElement and one injected <style>: no images, no fonts, no
 * framework, so the HUD adds nothing to the bundle but its own source and cannot pull a licensed
 * asset in through a back door.
 *
 * The debug line (tier, fps, draw calls) is hidden by default because it is diagnostic, not part of
 * the demo's look. Reveal it with `?debug=1` or the F3 key (main.ts owns that binding).
 */
import type { SkyriverHudEvent } from '../sim/session';
import type { SkyriverMode } from '../sim/systems';
import { nextControlPreset, type ControlPreset } from '../controls';

const HUD_STYLE_ID = 'skyriver-hud-style';
/** Touch hint lifetime before it fades, milliseconds (unless a touch comes first). */
const HINT_FADE_MS = 5000;

/**
 * Mute, unbranded styling: translucent slate panels and a system monospace stack, so the HUD reads
 * over the night city without competing with the neon.
 */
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
.skyriver-hud__badge--mode-freefly {
  border-color: rgba(255, 126, 92, 0.85);
  background: rgba(32, 12, 8, 0.85);
  color: #ffd0c2;
  box-shadow: 0 0 10px rgba(255, 126, 92, 0.35);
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
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 10px;
  border: 1px solid rgba(150, 180, 220, 0.45);
  border-radius: 4px;
  background: rgba(6, 12, 22, 0.86);
  pointer-events: auto;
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
.skyriver-hud__frame-pose {
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  color: #9fb3cc;
  text-transform: none;
  white-space: nowrap;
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
  /* R13: higher-contrast boost readout (cycle-6 note). */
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
  transition: width 90ms linear;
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
.skyriver-hud__fps {
  /* Small, always-on fps readout, top-right (operator request R18). */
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
  /* T6R-2: touch buttons only on touch devices; desktop uses the keys in the hint. */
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
  /* T6R: opaque panel and near-white text (contrast > 10:1 over any frame of the city). */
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
/* T7-2: the hint fades on every device after the first input or ~5 s (cycle 3 saw it on at 20 s). */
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
/* Touch devices get touch instructions, never desktop keys (T6R P1). */
@media (hover: none) and (pointer: coarse) {
  .skyriver-hud__controls { display: flex; }
  .skyriver-hud__mode-hint { display: none; }
  .skyriver-hud__hint-desktop { display: none; }
  .skyriver-hud__hint-touch { display: inline; }
  /* T7: one line, top-centre above the shuttle — never over the lower-third boost zone. */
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
@media (max-width: 520px) {
  .skyriver-hud__speed { font-size: 22px; }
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

/** What the HUD shows each frame. All presentation values. */
export interface SkyriverHudState {
  readonly mode: SkyriverMode;
  /** Metres per second, before the boost multiplier (the sim's own `speed`). */
  readonly speed: number;
  /** True while boost is held and fuel remains. */
  readonly boosting: boolean;
  /** Seconds of boost held, 0..BOOST_MAX_SECONDS. Drives the bar. */
  readonly boostT: number;
  /** Boost seconds available, for the bar's full-scale. */
  readonly boostCapacity: number;
  readonly paused: boolean;
  /** Confirmed simulation tick index. */
  readonly tick?: number;
  /** Sub-tick interpolation fraction in [0, 1). */
  readonly alpha?: number;
  /** Total rendered frames. */
  readonly frame?: number;
  /** Camera position, target, and field of view for exact screenshot reproduction. */
  readonly cameraPose?: SkyriverHudFramePose;
}

/** The debug line's fields (hidden unless the debug flag is on). */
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

export interface SkyriverHudOptions {
  /** Where the overlay mounts. main.ts passes #app. */
  readonly root: HTMLElement;
  /** Start with the debug line visible. */
  readonly debug?: boolean;
  /** Starting flight mode (0 = autopilot, 1 = free flight). */
  readonly initialMode?: SkyriverMode;
  readonly initialPreset?: ControlPreset;
  readonly onPresetChange?: (preset: ControlPreset) => void;
  /** MODE button. One tap must queue exactly one toggle. */
  readonly onModeTap: () => void;
  /** BOOST button, held: down and up are separate, because boost is a level not a pulse. */
  readonly onBoostDown: () => void;
  readonly onBoostUp: () => void;
  /** Pause / resume button in the frame inspector bar. */
  readonly onPauseToggle?: () => void;
  /** Step one simulation tick backward through recorded history ( pauses first if running ). */
  readonly onStepBackTick?: () => void;
  /** Step one simulation tick forward ( pauses first if running ). */
  readonly onStepTick?: () => void;
}

export interface SkyriverHud {
  readonly element: HTMLElement;
  /** Per-frame refresh. Writes only the fields that changed, so it does not thrash layout. */
  update(state: SkyriverHudState): void;
  setControlPreset(preset: ControlPreset): void;
  setHelpVisible(visible: boolean): void;
  notifyControllerInput(): void;
  /** Debug line refresh. Cheap no-op while the line is hidden. */
  setFps(fps: number): void;
  updateDebug(debug: SkyriverHudDebug): void;
  setDebugVisible(visible: boolean): void;
  toggleDebug(): boolean;
  readonly debugVisible: boolean;
  /** Shows one deduped sim event. Called from runner.subscribeEvents. */
  showEvent(event: SkyriverHudEvent): void;
  /** Total events shown. The browser probe asserts one toggle emits exactly one. */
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
      Object.freeze({ key: 'wasd', label: ' orbit camera · ' }),
      Object.freeze({ key: 'shift z', label: ' speed · ' }),
      Object.freeze({ key: 'm', label: ' switch to free flight · ' }),
      Object.freeze({ key: 'f3', label: ' stats' }),
    ]),
    touch: 'two finger drag: camera · one finger or release: camera returns slowly · hold low: boost · mode: switch to free flight to steer',
    toggleHint: 'press M for free flight',
  }),
  1: Object.freeze({
    desktop: Object.freeze([
      Object.freeze({ key: 'wasd', label: ' steer · ' }),
      Object.freeze({ key: 'shift z', label: ' throttle · ' }),
      Object.freeze({ key: 'b', label: ' boost · ' }),
      Object.freeze({ key: 'middle drag', label: ' free look · ' }),
      Object.freeze({ key: 'm', label: ' back to autopilot · ' }),
      Object.freeze({ key: 'f3', label: ' stats' }),
    ]),
    touch: 'one finger drag: steer · two finger drag: camera · boost: button · tap: no flight action · one finger or release: camera returns slowly · mode: back to autopilot',
    toggleHint: 'press M for autopilot',
  }),
});

const TOUCH_MODE_HELP: Readonly<Record<SkyriverMode, readonly SkyriverHelpItem[]>> = {
  0: [
    { key: 'two finger drag', label: ' camera · ' },
    { key: 'one finger or release', label: ' camera returns slowly · ' },
    { key: 'hold low', label: ' boost · ' },
    { key: 'mode', label: ' switch to free flight to steer' },
  ],
  1: [
    { key: 'one finger drag', label: ': steer · ' },
    { key: 'two finger drag', label: ': camera · ' },
    { key: 'boost', label: ': button · ' },
    { key: 'tap', label: ': no flight action · ' },
    { key: 'one finger or release', label: ': camera returns slowly · ' },
    { key: 'mode', label: ': back to autopilot' },
  ],
};

const MOUSE_MODE_HELP: Readonly<Record<SkyriverMode, readonly SkyriverHelpItem[]>> = {
  0: [
    { key: 'drag', label: ' orbit camera · ' },
    { key: 'shift', label: ' boost · ' },
    { key: 'm', label: ' switch to free flight · ' },
    { key: 'f3', label: ' stats' },
  ],
  1: [
    { key: 'mouse drag', label: ' steer; release to center · ' },
    { key: 'w s', label: ' throttle · ' },
    { key: 'a d', label: ' strafe · ' },
    { key: 'space c', label: ' climb / dive · ' },
    { key: 'shift', label: ' boost · ' },
    { key: 'ctrl / alt', label: ' brake · ' },
    { key: 'middle drag', label: ' free look · ' },
    { key: 'm', label: ' back to autopilot · ' },
    { key: 'f3', label: ' stats' },
  ],
};

export function formatModeBadge(mode: SkyriverMode, paused = false): string {
  if (paused) return 'paused';
  return MODE_LABEL[mode] ?? 'autopilot';
}

export function formatModeHelpDesktop(mode: SkyriverMode, preset: ControlPreset = 'mouse'): readonly SkyriverHelpItem[] {
  if (preset === 'controller') return [
    { key: 'left stick', label: mode === 1 ? ' steer · ' : ' orbit camera · ' },
    { key: 'right stick', label: ' look · ' },
    { key: 'RT', label: ' throttle · ' }, { key: 'LT / B', label: ' brake · ' },
    { key: 'A', label: ' boost · ' }, { key: 'Y', label: ' mode · ' }, { key: 'X', label: ' center look · ' },
    { key: 'D-pad left / right', label: ' controls · ' }, { key: 'D-pad up / down', label: ' show / hide help' },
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
  const stepBackBtn = element(doc, 'button', 'skyriver-hud__frame-btn skyriver-hud__step-back-btn', 'Back (,)');
  stepBackBtn.type = 'button';
  const stepBtn = element(doc, 'button', 'skyriver-hud__frame-btn skyriver-hud__step-btn', 'Step (.)');
  stepBtn.type = 'button';
  frameTop.append(frameNum, pauseBtn, stepBackBtn, stepBtn);
  const framePose = element(doc, 'div', 'skyriver-hud__frame-pose', '');
  frameBar.append(frameTop, framePose);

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

  const debugLine = element(doc, 'div', 'skyriver-hud__debug');
  const fpsChip = element(doc, 'div', 'skyriver-hud__fps');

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
    explicitHelp = null;
    presetButton.textContent = presetLabel(preset);
    presetButton.ariaLabel = `Controls: ${presetButton.textContent}. Change preset`;
    renderModeHelp(lastMode ?? initialMode);
    hint.classList.remove('skyriver-hud__hint--faded');
    resetHintFadeTimer();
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

  pauseBtn.addEventListener('click', onPauseClick);
  stepBackBtn.addEventListener('click', onStepBackClick);
  stepBtn.addEventListener('click', onStepClick);

  const onPointerDownFade = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' || preset === 'touch') {
      hint.classList.remove('skyriver-hud__hint--faded');
      resetHintFadeTimer();
      return;
    }
    fadeHint();
  };
  const onKeyDownFade = (event: KeyboardEvent): void => {
    if (event.code !== 'KeyM' && event.code !== 'F3' && event.code !== 'KeyP' && event.code !== 'Comma' && event.code !== 'Period') {
      fadeHint();
    }
  };

  options.root.addEventListener('pointerdown', onPointerDownFade, { capture: true });
  doc.defaultView?.addEventListener('keydown', onKeyDownFade);

  element_.append(readout, fpsChip, debugLine, controls, hint);
  options.root.appendChild(element_);

  let debugVisible = options.debug === true;
  debugLine.classList.toggle('skyriver-hud__debug--on', debugVisible);

  let eventCount = 0;
  let flashTimer: number | null = null;

  // Last-written values, so a 60 Hz update only touches the DOM when a field really changed.
  let lastMode: SkyriverMode | null = null;
  let lastSpeedText = '';
  let lastBoosting: boolean | null = null;
  let lastBoostPercent = -1;
  let lastPaused: boolean | null = null;
  let lastFrameNumText = '';
  let lastFramePoseText = '';
  let lastDebugText = '';
  let lastFpsText = '';

  function onModeClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    options.onModeTap();
  }

  function onBoostDown(event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    boostButton.classList.add('skyriver-hud__button--held');
    // Keeps the up event on this button even if the finger slides off it.
    if (boostButton.setPointerCapture !== undefined) {
      try {
        boostButton.setPointerCapture(event.pointerId);
      } catch {
        // A browser that refuses capture still delivers pointerup on the document path.
      }
    }
    options.onBoostDown();
  }

  function onBoostUp(event: PointerEvent): void {
    event.stopPropagation();
    boostButton.classList.remove('skyriver-hud__button--held');
    options.onBoostUp();
  }

  modeButton.addEventListener('click', onModeClick);
  boostButton.addEventListener('pointerdown', onBoostDown);
  boostButton.addEventListener('pointerup', onBoostUp);
  boostButton.addEventListener('pointercancel', onBoostUp);
  boostButton.addEventListener('lostpointercapture', onBoostUp);

  return {
    setControlPreset,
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

      const speedText = String(Math.round(state.speed * (state.mode === 1 && state.boosting ? 1.8 : 1)));
      if (speedText !== lastSpeedText) {
        lastSpeedText = speedText;
        speedValue.textContent = speedText;
      }

      if (state.boosting !== lastBoosting) {
        lastBoosting = state.boosting;
        boost.classList.toggle('skyriver-hud__boost--active', state.boosting);
      }

      const percent = state.boostCapacity > 0
        ? Math.round(Math.min(state.boostT / state.boostCapacity, 1) * 100)
        : 0;
      if (percent !== lastBoostPercent) {
        lastBoostPercent = percent;
        boostFill.style.width = `${percent}%`;
      }

      if (state.paused !== lastPaused) {
        lastPaused = state.paused;
        modeBadge.textContent = state.paused ? 'paused' : formatModeBadge(state.mode);
        pauseBtn.textContent = state.paused ? 'Resume (P)' : 'Pause (P)';
        pauseBtn.classList.toggle('skyriver-hud__frame-btn--paused', state.paused);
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
        const poseText = `cam ${Math.round(cp.x)},${Math.round(cp.y)},${Math.round(cp.z)} · aim ${yawDeg}°,${pitchDeg}° · fov ${Math.round(cp.fov)}`;
        if (poseText !== lastFramePoseText) {
          lastFramePoseText = poseText;
          framePose.textContent = poseText;
        }
      }
    },

    setFps(fps: number): void {
      // Always-on top-right fps chip (operator request); full debug panel stays opt-in.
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
    },

    toggleDebug(): boolean {
      debugVisible = !debugVisible;
      debugLine.classList.toggle('skyriver-hud__debug--on', debugVisible);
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

    get eventCount(): number {
      return eventCount;
    },

    dispose(): void {
      if (flashTimer !== null) clearTimeout(flashTimer);
      if (hintTimer !== null && doc.defaultView != null) {
        doc.defaultView.clearTimeout(hintTimer);
      }
      options.root.removeEventListener('pointerdown', onPointerDownFade, { capture: true });
      doc.defaultView?.removeEventListener('keydown', onKeyDownFade);
      modeButton.removeEventListener('click', onModeClick);
      presetButton.removeEventListener('click', onPresetClick);
      pauseBtn.removeEventListener('click', onPauseClick);
      stepBackBtn.removeEventListener('click', onStepBackClick);
      stepBtn.removeEventListener('click', onStepClick);
      boostButton.removeEventListener('pointerdown', onBoostDown);
      boostButton.removeEventListener('pointerup', onBoostUp);
      boostButton.removeEventListener('pointercancel', onBoostUp);
      boostButton.removeEventListener('lostpointercapture', onBoostUp);
      element_.remove();
    },
  };
}
