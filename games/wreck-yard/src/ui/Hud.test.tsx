import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { formatMatchError, type MatchSnapshot } from '../game/match';
import { initialGate } from '../game/playGate';
import { ErrorModal } from './ErrorModal';
import { Hud } from './Hud';
import type { PlayGateApi } from './usePlayGate';

function stubGate(): PlayGateApi {
  return {
    state: initialGate({ pointerLock: true, fullscreen: 'toggleable' }, { active: false, pointerLocked: false }),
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

function renderErrorUi(cause: unknown, context?: Parameters<typeof formatMatchError>[1]): string {
  const formatted = formatMatchError(cause, context);
  const snapshot: MatchSnapshot = {
    status: 'error',
    error: formatted.error,
    errorDetails: formatted.details,
    render: null,
    localSlot: 0,
    roomCode: null,
    crew: { occupied: null, capacity: 4 },
  };
  return renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      createElement(Hud, {
        snapshot,
        tool: 'hand',
        onTool: vi.fn(),
        quality: 'high',
        onQuality: vi.fn(),
        onStart: vi.fn(),
        onRetry: vi.fn(),
        gate: stubGate(),
      }),
      createElement(ErrorModal, {
        details: formatted.details,
        onNewRoom: vi.fn(),
        onRetry: vi.fn(),
        onJoin: vi.fn(),
        onDismiss: vi.fn(),
      }),
    ),
  );
}

describe('Hud + ErrorModal recovery controls', () => {
  it('omits background gate buttons and renders no Retry button anywhere for permanent seat reassignment', () => {
    const reassigned = Object.assign(new Error('Room room-1 refused the join (seat-reassigned)'), {
      code: 'transport.room-refused',
      cause: Object.assign(new Error('Room room-1 refused the join (seat-reassigned)'), { code: 'ROOM_FULL' }),
    });
    const html = renderErrorUi(reassigned, { roomCode: 'LNAS5T', openingRoom: true, joiningByCode: true });

    expect(html).not.toContain('>Retry<');
    expect(html).toContain('class="yard-gate" aria-hidden="true"');
    const gateSection = html.split('<div role="alertdialog"')[0]!;
    expect(gateSection).not.toContain('<button');
    expect(gateSection).not.toContain('<input');
    expect((html.match(/yard-button--primary/g) ?? []).length).toBe(1);
    expect((html.match(/data-controller-default/g) ?? []).length).toBe(1);
  });

  it('renders exactly one Retry button inside ErrorModal (none in background Hud) when Retry is allowed', () => {
    const full = Object.assign(new Error('Room is full'), { code: 'transport.room-refused' });
    const html = renderErrorUi(full, { roomCode: 'LNAS5T', openingRoom: true, joiningByCode: true });

    expect((html.match(/>Retry</g) ?? []).length).toBe(1);
    const gateSection = html.split('<div role="alertdialog"')[0]!;
    expect(gateSection).not.toContain('<button');
    expect((html.match(/yard-button--primary/g) ?? []).length).toBe(1);
    expect((html.match(/data-controller-default/g) ?? []).length).toBe(1);
  });

  it('renders gate New room and join controls normally when idle (no error modal open)', () => {
    const idle: MatchSnapshot = {
      status: 'idle',
      error: null,
      errorDetails: null,
      render: null,
      localSlot: 0,
      roomCode: null,
      crew: { occupied: null, capacity: 4 },
    };
    const html = renderToStaticMarkup(
      createElement(Hud, {
        snapshot: idle,
        tool: 'hand',
        onTool: vi.fn(),
        quality: 'high',
        onQuality: vi.fn(),
        onStart: vi.fn(),
        onRetry: vi.fn(),
        gate: stubGate(),
      }),
    );

    expect(html).toContain('>New room<');
    expect(html).not.toContain('aria-hidden="true"><section');
    expect(html).not.toContain('>Retry<');
  });
});
