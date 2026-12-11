import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { MatchSnapshot } from '../game/match';
import { initialGate } from '../game/playGate';
import { computeFrameRate, FpsCounter } from './FpsCounter';
import { Hud } from './Hud';
import { PlayGate } from './PlayGate';
import type { PlayGateApi } from './usePlayGate';

function stubGate(view: PlayGateApi['state']['view'] = 'playing'): PlayGateApi {
  const base = initialGate({ pointerLock: true, fullscreen: 'toggleable' }, { active: false, pointerLocked: false });
  return {
    state: { ...base, cursorNeeded: false, hasPlayed: true, view },
    port: {
      kind: 'none',
      caps: { pointerLock: true, fullscreen: 'toggleable' },
      getState: vi.fn(async () => ({ active: false, pointerLocked: false })),
      requestFullscreen: vi.fn(async () => ({ active: false, pointerLocked: false })),
      setPointerLock: vi.fn(async () => ({ active: false, pointerLocked: false })),
      exitFullscreen: vi.fn(async () => ({ active: false, pointerLocked: false })),
      onState: () => () => {},
      onPointer: null,
    },
    engage: vi.fn(async () => {}),
    engageForMatch: vi.fn(async (start: () => void) => { start(); }),
    exitFullscreen: vi.fn(async () => {}),
    toggleFullscreen: vi.fn(async () => {}),
    chooseDrag: vi.fn(),
    chooseController: vi.fn(),
    pause: vi.fn(),
    chooseCapture: vi.fn(async () => {}),
    setOrbit: vi.fn(),
    onClearInput: () => () => {},
  };
}

const LIVE_SNAPSHOT: MatchSnapshot = {
  status: 'live',
  error: null,
  errorDetails: null,
  render: null,
  localSlot: 0,
  roomCode: 'ABC123',
  crew: { occupied: 1, capacity: 4 },
};

describe('computeFrameRate', () => {
  it('returns null for fewer than 2 timestamps or non-positive span', () => {
    expect(computeFrameRate([])).toBeNull();
    expect(computeFrameRate([100])).toBeNull();
    expect(computeFrameRate([100, 100])).toBeNull();
    expect(computeFrameRate([200, 100])).toBeNull();
  });

  it('computes 60 FPS and 144 FPS windows accurately', () => {
    const sixty = computeFrameRate([0, 16.6667, 33.3333, 50]);
    expect(sixty?.fps).toBeCloseTo(60, 1);
    expect(sixty?.frameMs).toBeCloseTo(16.67, 1);

    const step144 = 1000 / 144;
    const samples144 = Array.from({ length: 73 }, (_, i) => i * step144);
    const highRefresh = computeFrameRate(samples144);
    expect(highRefresh?.fps).toBeCloseTo(144, 1);
    expect(highRefresh?.frameMs).toBeCloseTo(6.94, 1);
  });
});

describe('FPS counter HUD and Pause settings', () => {
  it('keeps the FPS counter off by default in Hud', () => {
    const html = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: LIVE_SNAPSHOT,
        tool: 'hand',
        onTool: vi.fn(),
        quality: 'high',
        onQuality: vi.fn(),
        onStart: vi.fn(),
        onRetry: vi.fn(),
        gate: stubGate('playing'),
      }),
    );
    expect(html).not.toContain('yard-fps');
    expect(html).not.toContain('aria-label="Frame rate"');
  });

  it('renders the FPS counter in Hud when showFps is enabled', () => {
    const html = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: LIVE_SNAPSHOT,
        tool: 'hand',
        onTool: vi.fn(),
        quality: 'high',
        onQuality: vi.fn(),
        showFps: true,
        onStart: vi.fn(),
        onRetry: vi.fn(),
        gate: stubGate('playing'),
      }),
    );
    expect(html).toContain('class="yard-fps"');
    expect(html).toContain('aria-label="Frame rate"');
    expect(html).toContain('>FPS<');
  });

  it('positions FpsCounter in touch mode without overlapping bottom controls', () => {
    const html = renderToStaticMarkup(createElement(FpsCounter, { touchControls: true }));
    expect(html).toContain('yard-fps--touch');
  });

  it('shows FPS: Off by default in the Pause settings menu and FPS: On when enabled', () => {
    vi.stubGlobal('window', {});
    try {
      const offHtml = renderToStaticMarkup(
        createElement(PlayGate, {
          gate: stubGate('paused'),
          roomCode: 'ABC123',
          onJoin: vi.fn(),
          quality: 'high',
          onQuality: vi.fn(),
          showFps: false,
          onShowFps: vi.fn(),
          onLeave: vi.fn(),
        }),
      );
      expect(offHtml).toContain('aria-pressed="false"');
      expect(offHtml).toContain('>FPS: Off<');

      const onHtml = renderToStaticMarkup(
        createElement(PlayGate, {
          gate: stubGate('paused'),
          roomCode: 'ABC123',
          onJoin: vi.fn(),
          quality: 'high',
          onQuality: vi.fn(),
          showFps: true,
          onShowFps: vi.fn(),
          onLeave: vi.fn(),
        }),
      );
      expect(onHtml).toContain('>FPS: On<');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
