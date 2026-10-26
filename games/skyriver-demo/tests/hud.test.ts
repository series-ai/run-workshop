// @lab-runtime labUiState.test.ts#uses session mode transitions and measured startup time in UI values
// The state case drives UI values from a real session. Browser boot timing remains a separate evidence check.
/**
 * @file hud.test.ts — mode-aware help text and prominent mode badge behavior.
 *
 * Verifies the HUD contracts:
 * 1. Mode 0 (autopilot) displays truthful camera-orbit and speed controls.
 * 2. Mode 1 (free flight) displays craft-steering, throttle, and boost controls.
 * 3. Mode badge and help bar flip immediately on mode change.
 * 4. Frame inspector bar displays tick, camera pose, and dispatches pause/step callbacks.
 */
import { describe, expect, it } from 'vitest';

import {
  MODE_LABEL,
  SKYRIVER_MODE_HELP,
  createSkyriverHud,
  formatModeBadge,
  formatModeHelpDesktop,
  formatModeHelpTouch,
  formatModeToggleHint,
  type SkyriverHudState,
} from '../src/ui/hud';

describe('HUD mode-aware help contracts', () => {
  it('supplies truthful autopilot help text in mode 0', () => {
    const desktop = formatModeHelpDesktop(0, 'legacy');
    const keys = desktop.map((item) => item.key);
    expect(keys).toEqual(['wasd', 'shift z', 'm', 'f3']);

    const fullDesktop = desktop.map((item) => `${item.key}${item.label}`).join('');
    expect(fullDesktop).toContain('wasd orbit camera');
    expect(fullDesktop).toContain('shift z speed');
    expect(fullDesktop).toContain('m switch to free flight');
    expect(fullDesktop).not.toContain('steer in free flight');
    expect(fullDesktop).not.toContain('throttle in free flight');

    const touch = formatModeHelpTouch(0);
    expect(touch).toContain('two finger drag: camera');
    expect(touch).toContain('one finger or release: camera returns slowly');
    expect(touch).toContain('mode: switch to free flight');
    expect(touch).not.toContain('drag: steer');

    const toggleHint = formatModeToggleHint(0);
    expect(toggleHint).toBe('press M for free flight');
  });

  it('supplies truthful free flight help text in mode 1', () => {
    const desktop = formatModeHelpDesktop(1, 'legacy');
    const keys = desktop.map((item) => item.key);
    expect(keys).toEqual(['wasd', 'shift z', 'b', 'middle drag', 'm', 'f3']);

    const fullDesktop = desktop.map((item) => `${item.key}${item.label}`).join('');
    expect(fullDesktop).toContain('wasd steer');
    expect(fullDesktop).toContain('shift z throttle');
    expect(fullDesktop).toContain('b boost');
    expect(fullDesktop).toContain('middle drag free look');
    expect(fullDesktop).toContain('m back to autopilot');

    const touch = formatModeHelpTouch(1);
    expect(touch).toContain('one finger drag: steer');
    expect(touch).toContain('two finger drag: camera');
    expect(touch).toContain('boost: button');
    expect(touch).toContain('tap: no flight action');
    expect(touch).toContain('one finger or release: camera returns slowly');
    expect(touch).toContain('mode: back to autopilot');

    const toggleHint = formatModeToggleHint(1);
    expect(toggleHint).toBe('press M for autopilot');
  });

  it('formats mode badges correctly for active and paused states', () => {
    expect(formatModeBadge(0)).toBe('autopilot');
    expect(formatModeBadge(1)).toBe('free flight');
    expect(formatModeBadge(0, true)).toBe('paused');
    expect(formatModeBadge(1, true)).toBe('paused');
    expect(MODE_LABEL[0]).toBe('autopilot');
    expect(MODE_LABEL[1]).toBe('free flight');
  });
});

/* -------------------------------------------------------------------------------------------------
 * Minimal DOM mock for isolated node tests
 * ------------------------------------------------------------------------------------------------*/

class MockClassList {
  private readonly classes = new Set<string>();

  add(...tokens: string[]): void {
    for (const t of tokens) this.classes.add(t);
  }

  remove(...tokens: string[]): void {
    for (const t of tokens) this.classes.delete(t);
  }

  toggle(token: string, force?: boolean): boolean {
    if (force !== undefined) {
      if (force) this.classes.add(token);
      else this.classes.delete(token);
      return force;
    }
    if (this.classes.has(token)) {
      this.classes.delete(token);
      return false;
    }
    this.classes.add(token);
    return true;
  }

  contains(token: string): boolean {
    return this.classes.has(token);
  }

  get value(): string {
    return [...this.classes].join(' ');
  }
}

class MockNode {
  readonly children: MockNode[] = [];
  parentNode: MockNode | null = null;
  textContent: string = '';
  id: string = '';
  tagName: string = 'div';
  readonly classList = new MockClassList();
  readonly style: Record<string, string> = {};
  readonly eventListeners = new Map<string, Function[]>();

  get className(): string {
    return this.classList.value;
  }

  set className(value: string) {
    const tokens = value.split(/\s+/).filter(Boolean);
    for (const c of [...(this.classList as unknown as { classes: Set<string> }).classes]) {
      this.classList.remove(c);
    }
    for (const t of tokens) this.classList.add(t);
  }

  appendChild<T extends MockNode>(child: T): T {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  append(...items: (MockNode | string)[]): void {
    for (const item of items) {
      if (typeof item === 'string') {
        const textNode = new MockNode();
        textNode.tagName = '#text';
        textNode.textContent = item;
        this.appendChild(textNode);
      } else {
        this.appendChild(item);
      }
    }
  }

  replaceChildren(...items: (MockNode | string)[]): void {
    this.children.length = 0;
    this.append(...items);
  }

  removeChild<T extends MockNode>(child: T): T {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    child.parentNode = null;
    return child;
  }

  remove(): void {
    if (this.parentNode !== null) {
      this.parentNode.removeChild(this);
    }
  }

  addEventListener(type: string, listener: Function): void {
    const list = this.eventListeners.get(type) ?? [];
    list.push(listener);
    this.eventListeners.set(type, list);
  }

  removeEventListener(type: string, listener: Function): void {
    const list = this.eventListeners.get(type);
    if (!list) return;
    const idx = list.indexOf(listener);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatchEvent(type: string, event: Record<string, unknown> = {}): void {
    const list = this.eventListeners.get(type) ?? [];
    for (const fn of list) {
      fn({
        preventDefault: () => {},
        stopPropagation: () => {},
        ...event,
      });
    }
  }

  querySelector(selector: string): MockNode | null {
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      if (this.classList.contains(cls)) return this;
      for (const child of this.children) {
        const found = child.querySelector(selector);
        if (found !== null) return found;
      }
    }
    return null;
  }

  querySelectorAll(selector: string): MockNode[] {
    const results: MockNode[] = [];
    if (selector.startsWith('.')) {
      const cls = selector.slice(1);
      if (this.classList.contains(cls)) results.push(this);
      for (const child of this.children) {
        results.push(...child.querySelectorAll(selector));
      }
    }
    return results;
  }

  getAllText(): string {
    if (this.textContent) return this.textContent;
    return this.children.map((c) => c.getAllText()).join('');
  }
}

class MockDocument extends MockNode {
  readonly head: MockNode = new MockNode();
  readonly defaultView = {
    setTimeout: (_fn: Function, _ms?: number) => {
      return 1 as unknown as NodeJS.Timeout;
    },
    clearTimeout: (_id: any) => {},
    addEventListener: () => {},
    removeEventListener: () => {},
  };

  constructor() {
    super();
    this.tagName = '#document';
  }

  createElement(tag: string): MockNode {
    const el = new MockNode();
    el.tagName = tag.toUpperCase();
    return el;
  }

  createTextNode(text: string): MockNode {
    const el = new MockNode();
    el.tagName = '#text';
    el.textContent = text;
    return el;
  }

  getElementById(id: string): MockNode | null {
    const find = (node: MockNode): MockNode | null => {
      if (node.id === id) return node;
      for (const child of node.children) {
        const found = find(child);
        if (found !== null) return found;
      }
      return null;
    };
    return find(this);
  }
}

describe('HUD live DOM flip on mode toggle', () => {
  it('updates the badge, help text, frame readout, and pause/step controls', () => {
    const doc = new MockDocument();
    const root = doc.createElement('div') as unknown as HTMLElement;
    (root as any).ownerDocument = doc;

    let pauseToggles = 0;
    let stepBackClicks = 0;
    let stepClicks = 0;
    const hud = createSkyriverHud({
      root,
      initialPreset: 'legacy',
      initialMode: 0,
      onModeTap: () => {},
      onBoostDown: () => {},
      onBoostUp: () => {},
      onPauseToggle: () => { pauseToggles += 1; },
      onStepBackTick: () => { stepBackClicks += 1; },
      onStepTick: () => { stepClicks += 1; },
    });

    const rootNode = root as unknown as MockNode;
    const badge = rootNode.querySelector('.skyriver-hud__badge');
    const modeHint = rootNode.querySelector('.skyriver-hud__mode-hint');
    const hintDesktop = rootNode.querySelector('.skyriver-hud__hint-desktop');
    const hintTouch = rootNode.querySelector('.skyriver-hud__hint-touch');
    const frameNum = rootNode.querySelector('.skyriver-hud__frame-num');
    const framePose = rootNode.querySelector('.skyriver-hud__frame-pose');
    const pauseBtn = rootNode.querySelector('.skyriver-hud__pause-btn');
    const stepBackBtn = rootNode.querySelector('.skyriver-hud__step-back-btn');
    const stepBtn = rootNode.querySelector('.skyriver-hud__step-btn');

    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe('autopilot');
    expect(badge?.classList.contains('skyriver-hud__badge--mode-freefly')).toBe(false);
    expect(modeHint?.getAllText()).toBe('press m for free flight');
    expect(hintDesktop?.getAllText()).toContain('wasd orbit camera');
    expect(hintTouch?.textContent).toBe('wasd orbit camera · shift z speed · m switch to free flight · f3 stats');
    expect(frameNum?.textContent).toBe('TICK 0.00');
    expect(pauseBtn?.textContent).toBe('Pause (P)');
    expect(stepBackBtn?.textContent).toBe('Back (,)');
    expect(stepBtn?.textContent).toBe('Step (.)');

    const freeFlightState: SkyriverHudState = {
      mode: 1,
      speed: 25,
      boosting: false,
      boostT: 0,
      boostCapacity: 3,
      paused: false,
      tick: 142,
      alpha: 0.25,
      frame: 280,
      cameraPose: {
        x: 10,
        y: 1012,
        z: 340,
        targetX: 10,
        targetY: 1012,
        targetZ: 440,
        fov: 62,
      },
    };
    hud.update(freeFlightState);

    expect(badge?.textContent).toBe('free flight');
    expect(badge?.classList.contains('skyriver-hud__badge--mode-freefly')).toBe(true);
    expect(modeHint?.getAllText()).toBe('press m for autopilot');
    expect(hintDesktop?.getAllText()).toContain('wasd steer');
    expect(hintDesktop?.getAllText()).toContain('b boost');
    expect(hintTouch?.textContent).toBe('wasd steer · shift z throttle · b boost · middle drag free look · m back to autopilot · f3 stats');
    expect(frameNum?.textContent).toBe('TICK 142.25');
    expect(framePose?.textContent).toBe('cam 10,1012,340 · aim 0°,0° · fov 62');

    const autopilotState: SkyriverHudState = {
      mode: 0,
      speed: 20,
      boosting: false,
      boostT: 0,
      boostCapacity: 3,
      paused: false,
      tick: 143,
      alpha: 0,
    };
    hud.update(autopilotState);

    expect(badge?.textContent).toBe('autopilot');
    expect(badge?.classList.contains('skyriver-hud__badge--mode-freefly')).toBe(false);
    expect(modeHint?.getAllText()).toBe('press m for free flight');
    expect(hintDesktop?.getAllText()).toContain('wasd orbit camera');
    expect(hintTouch?.textContent).toBe('wasd orbit camera · shift z speed · m switch to free flight · f3 stats');
    expect(frameNum?.textContent).toBe('TICK 143.00');

    const pausedState: SkyriverHudState = {
      ...autopilotState,
      paused: true,
    };
    hud.update(pausedState);
    expect(badge?.textContent).toBe('paused');
    expect(pauseBtn?.textContent).toBe('Resume (P)');
    expect(pauseBtn?.classList.contains('skyriver-hud__frame-btn--paused')).toBe(true);

    pauseBtn?.dispatchEvent('click');
    stepBackBtn?.dispatchEvent('click');
    stepBtn?.dispatchEvent('click');
    expect(pauseToggles).toBe(1);
    expect(stepBackClicks).toBe(1);
    expect(stepClicks).toBe(1);

    hud.dispose();
  });
});
