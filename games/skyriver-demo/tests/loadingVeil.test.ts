// @lab-runtime labUiState.test.ts#uses session mode transitions and measured startup time in UI values
// The state case drives UI values from a real session. Browser boot timing remains a separate evidence check.
/**
 * @file loadingVeil.test.ts — the startup loading veil reports real boot phases.
 *
 * The veil replaced a single static "Loading city..." line. Its value rests on two promises: every
 * stage names work this build really performs at that boundary, and the step/elapsed readouts stay
 * truthful. This test pins the stage identity and order plus the formatter edges.
 */
import { describe, expect, it } from 'vitest';

import {
  SKYRIVER_LOADING_STAGE,
  SKYRIVER_LOADING_STAGES,
  createLoadingVeil,
  formatLoadingElapsed,
  formatLoadingStep,
} from '../src/ui/loadingVeil';

describe('startup loading veil stages', () => {
  it('describes the boot as ordered, distinct phases', () => {
    expect(SKYRIVER_LOADING_STAGES.length).toBeGreaterThanOrEqual(3);
    const labels = SKYRIVER_LOADING_STAGES.map((stage) => stage.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it('gives every phase a descriptive label and a detail of what that work is', () => {
    for (const stage of SKYRIVER_LOADING_STAGES) {
      expect(stage.label.length).toBeGreaterThanOrEqual(12);
      expect(stage.label.trim().split(/\s+/).length).toBeGreaterThanOrEqual(2);
      expect(stage.detail.length).toBeGreaterThanOrEqual(24);
      // R8: no "Megacity" in user-facing strings.
      expect(`${stage.label} ${stage.detail}`.toLowerCase()).not.toContain('megacity');
    }
  });

  it('names each phase by position, so no call site depends on a bare number', () => {
    expect(SKYRIVER_LOADING_STAGE.verifyingSnapshot).toBe(0);
    expect(SKYRIVER_LOADING_STAGE.raisingSkyline).toBe(1);
    expect(SKYRIVER_LOADING_STAGE.warmingFirstFrame).toBe(2);
    expect(SKYRIVER_LOADING_STAGE.raisingSkyline).toBeLessThan(SKYRIVER_LOADING_STAGES.length);
    expect(SKYRIVER_LOADING_STAGE.warmingFirstFrame).toBe(SKYRIVER_LOADING_STAGES.length - 1);
  });

  it('counts steps in one-based terms and clamps an out-of-range index', () => {
    expect(formatLoadingStep(0)).toBe(`Step 1 of ${SKYRIVER_LOADING_STAGES.length}`);
    expect(formatLoadingStep(1)).toBe(`Step 2 of ${SKYRIVER_LOADING_STAGES.length}`);
    expect(formatLoadingStep(99)).toBe(`Step ${SKYRIVER_LOADING_STAGES.length} of ${SKYRIVER_LOADING_STAGES.length}`);
    expect(formatLoadingStep(-4)).toBe('Step 1 of 3');
    expect(formatLoadingStep(Number.NaN)).toBe('Step 1 of 3');
  });

  it('reports elapsed wall time in seconds and minutes, and never invents progress', () => {
    expect(formatLoadingElapsed(0)).toBe('0.0s');
    expect(formatLoadingElapsed(400)).toBe('0.4s');
    expect(formatLoadingElapsed(12500)).toBe('12.5s');
    expect(formatLoadingElapsed(59000)).toBe('59.0s');
    expect(formatLoadingElapsed(65000)).toBe('1m 5s');
    expect(formatLoadingElapsed(Number.NaN)).toBe('0.0s');
    expect(formatLoadingElapsed(-1200)).toBe('0.0s');
  });
});

/* -------------------------------------------------------------------------------------------------
 * DOM and anchor integration tests
 * ------------------------------------------------------------------------------------------------*/

class MockClassList {
  private readonly classes = new Set<string>();

  add(...tokens: string[]): void {
    for (const t of tokens) this.classes.add(t);
  }

  remove(...tokens: string[]): void {
    for (const t of tokens) this.classes.delete(t);
  }

  get value(): string {
    return [...this.classes].join(' ');
  }
}

class MockElement {
  readonly children: MockElement[] = [];
  parentNode: MockElement | null = null;
  textContent: string = '';
  id: string = '';
  className: string = '';
  readonly classList = new MockClassList();
  readonly attributes = new Map<string, string>();

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | undefined {
    return this.attributes.get(name);
  }

  appendChild<T extends MockElement>(child: T): T {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  append(...items: MockElement[]): void {
    for (const item of items) {
      this.appendChild(item);
    }
  }

  removeChild<T extends MockElement>(child: T): T {
    const idx = this.children.indexOf(child);
    if (idx >= 0) this.children.splice(idx, 1);
    child.parentNode = null;
    return child;
  }
}

class MockDocument {
  readonly head = new MockElement();
  private readonly elementsById = new Map<string, MockElement>();

  createElement(_tag: string): MockElement {
    return new MockElement();
  }

  getElementById(id: string): MockElement | null {
    return this.elementsById.get(id) ?? null;
  }
}

function createMockRoot(): { root: HTMLElement; doc: MockDocument } {
  const doc = new MockDocument();
  const root = new MockElement();
  (root as unknown as { ownerDocument: MockDocument }).ownerDocument = doc;
  return { root: root as unknown as HTMLElement, doc };
}

describe('startup loading veil DOM and anchor behavior', () => {
  it('creates the veil and renders initial stage and elapsed time', () => {
    const { root } = createMockRoot();
    const veil = createLoadingVeil(root, { anchorMs: 0 });

    expect(veil.element).toBeDefined();
    expect((root as unknown as MockElement).children).toContain(veil.element as unknown as MockElement);

    const elapsedEl = (veil.element as unknown as MockElement).children.find(
      (c) => c.className === 'skyriver-veil-elapsed',
    );
    expect(elapsedEl).toBeDefined();
    expect(elapsedEl?.textContent).toContain('elapsed');

    veil.dispose();
    expect((root as unknown as MockElement).children).not.toContain(veil.element as unknown as MockElement);
  });

  // @lab-companion labUiState.test.ts#uses session mode transitions and measured startup time in UI values
  it('updates stage details when setStage is called', () => {
    const { root } = createMockRoot();
    const veil = createLoadingVeil(root);

    veil.setStage(SKYRIVER_LOADING_STAGE.raisingSkyline);

    const stageEl = (veil.element as unknown as MockElement).children.find(
      (c) => c.className === 'skyriver-veil-stage',
    );
    expect(stageEl?.textContent).toBe(SKYRIVER_LOADING_STAGES[1].label);

    veil.dispose();
  });

  it('sets and freezes elapsed time when setElapsedMs is called', () => {
    const { root } = createMockRoot();
    const veil = createLoadingVeil(root);

    veil.setElapsedMs(1420);

    const elapsedEl = (veil.element as unknown as MockElement).children.find(
      (c) => c.className === 'skyriver-veil-elapsed',
    );
    expect(elapsedEl?.textContent).toBe('1.4s elapsed');

    veil.dispose();
  });
});
