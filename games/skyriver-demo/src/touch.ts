/**
 * @file touch.ts — Touch flight input and chase-camera controls.
 *
 * Single finger drag steers the ship in free flight.
 * One stationary finger in the lower third boosts the engine in autopilot.
 * The HUD button boosts the engine in free flight.
 * Two fingers control chase-camera free look.
 * Releasing touch decays camera free look exponentially.
 */

import { createVirtualStick, type VirtualStick, type SteerAim } from './controls';

export interface SkyriverTouchState {
  readonly fingers: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly lookYaw: number;
  readonly lookPitch: number;
  readonly boost: boolean;
}

export interface TouchControllerOptions {
  readonly canvas: HTMLCanvasElement;
  readonly getMode: () => number;
  readonly isTouchActive: () => boolean;
  readonly canAcquireInput?: () => boolean;
}

export interface TouchController {
  readonly state: SkyriverTouchState;
  readonly steerAim: SteerAim;
  readonly ownsInput: boolean;
  update(dtSeconds: number, mode: number): void;
  reset(): void;
  dispose(): void;
}

interface PointerSlot {
  id: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

const MAX_TOUCH_SLOTS = 10;
const BOOST_ZONE_FRACTION = 2 / 3;
const DRAG_CANCEL_BOOST_PX = 6;
const LOOK_TAU_S = 0.22;
const MIN_DECAY_THRESHOLD = 0.0001;

export function createTouchController(options: TouchControllerOptions): TouchController {
  const { canvas, getMode, isTouchActive } = options;
  const virtualStick: VirtualStick = createVirtualStick();

  const slots: PointerSlot[] = [];
  for (let i = 0; i < MAX_TOUCH_SLOTS; i += 1) {
    slots.push({ id: -1, startX: 0, startY: 0, currentX: 0, currentY: 0 });
  }
  let activeCount = 0;
  let ownsInput = false;

  let cachedTop = 0;
  let cachedWidth = 1;
  let cachedHeight = 1;

  function cacheViewport(): void {
    const rect = canvas.getBoundingClientRect();
    cachedTop = rect.top;
    cachedWidth = rect.width || canvas.clientWidth || 1;
    cachedHeight = rect.height || canvas.clientHeight || 1;
  }
  cacheViewport();

  let isBoosting = false;
  let boostPointerId: number | null = null;
  let stickReturning = false;

  let aimYaw = 0;
  let aimPitch = 0;
  let lookYaw = 0;
  let lookPitch = 0;

  let centroidLastX = 0;
  let centroidLastY = 0;

  const mutableSteerAim: { yaw: number; pitch: number } = { yaw: 0, pitch: 0 };
  const diagnosticState: {
    fingers: number;
    yaw: number;
    pitch: number;
    lookYaw: number;
    lookPitch: number;
    boost: boolean;
  } = {
    fingers: 0,
    yaw: 0,
    pitch: 0,
    lookYaw: 0,
    lookPitch: 0,
    boost: false,
  };

  function findSlot(id: number): number {
    for (let i = 0; i < activeCount; i += 1) {
      if (slots[i]!.id === id) return i;
    }
    return -1;
  }

  function removeSlot(id: number): boolean {
    const index = findSlot(id);
    if (index < 0) return false;
    for (let i = index; i < activeCount - 1; i += 1) {
      const dst = slots[i]!;
      const src = slots[i + 1]!;
      dst.id = src.id;
      dst.startX = src.startX;
      dst.startY = src.startY;
      dst.currentX = src.currentX;
      dst.currentY = src.currentY;
    }
    activeCount -= 1;
    slots[activeCount]!.id = -1;
    return true;
  }

  function onPointerDown(event: PointerEvent): void {
    if (options.canAcquireInput?.() === false) return;
    const isTouch = event.pointerType === 'touch';
    if (!isTouch && !isTouchActive()) return;
    if (!isTouch && event.button !== 0) return;
    ownsInput = true;

    cacheViewport();

    let slotIndex = findSlot(event.pointerId);
    if (slotIndex < 0 && activeCount < MAX_TOUCH_SLOTS) {
      slotIndex = activeCount;
      activeCount += 1;
    }
    if (slotIndex >= 0) {
      const slot = slots[slotIndex]!;
      slot.id = event.pointerId;
      slot.startX = event.clientX;
      slot.startY = event.clientY;
      slot.currentX = event.clientX;
      slot.currentY = event.clientY;
    }

    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Browser may decline pointer capture.
    }

    if (activeCount === 1) {
      stickReturning = false;
      const y = event.clientY - cachedTop;
      // In free flight, a tap and a stationary hold do not boost.
      // A single finger drag steers. The HUD button controls boost.
      if (getMode() === 0 && cachedHeight > 0 && y >= cachedHeight * BOOST_ZONE_FRACTION) {
        isBoosting = true;
        boostPointerId = event.pointerId;
      } else {
        isBoosting = false;
        boostPointerId = null;
      }
      virtualStick.reset();
      aimYaw = 0;
      aimPitch = 0;
    } else if (activeCount === 2) {
      isBoosting = false;
      boostPointerId = null;
      virtualStick.reset();
      aimYaw = 0;
      aimPitch = 0;
      centroidLastX = (slots[0]!.currentX + slots[1]!.currentX) * 0.5;
      centroidLastY = (slots[0]!.currentY + slots[1]!.currentY) * 0.5;
    } else {
      isBoosting = false;
      boostPointerId = null;
      virtualStick.reset();
      aimYaw = 0;
      aimPitch = 0;
    }
  }

  function onPointerMove(event: PointerEvent): void {
    const slotIndex = findSlot(event.pointerId);
    if (slotIndex < 0) return;

    const slot = slots[slotIndex]!;
    slot.currentX = event.clientX;
    slot.currentY = event.clientY;

    if (activeCount === 1) {
      const dx = slot.currentX - slot.startX;
      const dy = slot.currentY - slot.startY;
      const dist = Math.hypot(dx, dy);

      if (isBoosting && dist > DRAG_CANCEL_BOOST_PX) {
        isBoosting = false;
        boostPointerId = null;
      }

      if (!isBoosting) {
        if (getMode() === 1) {
          virtualStick.setDeflection(dx, dy, cachedWidth, cachedHeight);
          const aim = virtualStick.step(0);
          aimYaw = aim.yaw;
          aimPitch = aim.pitch;
        } else {
          aimYaw = 0;
          aimPitch = 0;
        }
      } else {
        aimYaw = 0;
        aimPitch = 0;
      }
    } else if (activeCount === 2) {
      const cx = (slots[0]!.currentX + slots[1]!.currentX) * 0.5;
      const cy = (slots[0]!.currentY + slots[1]!.currentY) * 0.5;
      const deltaX = cx - centroidLastX;
      const deltaY = cy - centroidLastY;
      centroidLastX = cx;
      centroidLastY = cy;

      // Match the controller: right and down give negative camera offsets.
      lookYaw = Math.max(-0.25, Math.min(0.25, lookYaw - (deltaX / cachedWidth) * 0.6));
      lookPitch = Math.max(-0.05, Math.min(0.05, lookPitch - (deltaY / cachedHeight) * 0.2));

      aimYaw = 0;
      aimPitch = 0;
    } else {
      aimYaw = 0;
      aimPitch = 0;
    }
  }

  function onPointerEnd(event: PointerEvent): void {
    const previousCount = activeCount;
    const removed = removeSlot(event.pointerId);
    if (!removed) return;

    cacheViewport();

    if (event.pointerId === boostPointerId) {
      isBoosting = false;
      boostPointerId = null;
    }

    try {
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore capture release error.
    }

    if (previousCount === 2 && activeCount === 1) {
      const remaining = slots[0]!;
      remaining.startX = remaining.currentX;
      remaining.startY = remaining.currentY;
      virtualStick.reset();
      aimYaw = 0;
      aimPitch = 0;
      isBoosting = false;
      boostPointerId = null;
    } else if (activeCount === 0) {
      virtualStick.release();
      stickReturning = true;
      isBoosting = false;
      boostPointerId = null;
    } else if (activeCount === 2) {
      centroidLastX = (slots[0]!.currentX + slots[1]!.currentX) * 0.5;
      centroidLastY = (slots[0]!.currentY + slots[1]!.currentY) * 0.5;
    }
  }

  function onPointerCancel(event: PointerEvent): void {
    if (findSlot(event.pointerId) < 0) return;
    activeCount = 0;
    virtualStick.reset();
    stickReturning = false;
    aimYaw = 0;
    aimPitch = 0;
    isBoosting = false;
    boostPointerId = null;
  }

  canvas.addEventListener('pointerdown', onPointerDown, { passive: true });
  canvas.addEventListener('pointermove', onPointerMove, { passive: true });
  canvas.addEventListener('pointerup', onPointerEnd, { passive: true });
  canvas.addEventListener('pointercancel', onPointerCancel, { passive: true });
  canvas.addEventListener('lostpointercapture', onPointerCancel, { passive: true });

  const win = canvas.ownerDocument.defaultView;
  win?.addEventListener('resize', cacheViewport);

  return {
    get ownsInput(): boolean { return ownsInput; },
    get state(): SkyriverTouchState {
      return diagnosticState;
    },

    get steerAim(): SteerAim {
      mutableSteerAim.yaw = aimYaw;
      mutableSteerAim.pitch = aimPitch;
      return mutableSteerAim;
    },

    update(dtSeconds: number, mode: number): void {
      if (activeCount === 0) {
        if (stickReturning) {
          if (mode === 1) {
            const aim = virtualStick.step(dtSeconds);
            aimYaw = aim.yaw;
            aimPitch = aim.pitch;
            if (aim.yaw === 0 && aim.pitch === 0) {
              stickReturning = false;
            }
          } else {
            virtualStick.reset();
            aimYaw = 0;
            aimPitch = 0;
            stickReturning = false;
          }
        } else {
          aimYaw = 0;
          aimPitch = 0;
        }
      } else if (activeCount === 1) {
        if (mode !== 1 || isBoosting) {
          aimYaw = 0;
          aimPitch = 0;
        }
      } else {
        aimYaw = 0;
        aimPitch = 0;
      }

      if (activeCount !== 2 && dtSeconds > 0 && (lookYaw !== 0 || lookPitch !== 0)) {
        const decay = Math.exp(-dtSeconds / LOOK_TAU_S);
        lookYaw *= decay;
        lookPitch *= decay;
        if (Math.abs(lookYaw) < MIN_DECAY_THRESHOLD) lookYaw = 0;
        if (Math.abs(lookPitch) < MIN_DECAY_THRESHOLD) lookPitch = 0;
      }

      diagnosticState.fingers = activeCount;
      diagnosticState.yaw = aimYaw;
      diagnosticState.pitch = aimPitch;
      diagnosticState.lookYaw = lookYaw;
      diagnosticState.lookPitch = lookPitch;
      diagnosticState.boost = isBoosting;
    },

    reset(): void {
      ownsInput = false;
      activeCount = 0;
      for (let i = 0; i < MAX_TOUCH_SLOTS; i += 1) {
        slots[i]!.id = -1;
      }
      virtualStick.reset();
      stickReturning = false;
      aimYaw = 0;
      aimPitch = 0;
      isBoosting = false;
      boostPointerId = null;
      lookYaw = 0;
      lookPitch = 0;

      diagnosticState.fingers = 0;
      diagnosticState.yaw = 0;
      diagnosticState.pitch = 0;
      diagnosticState.lookYaw = 0;
      diagnosticState.lookPitch = 0;
      diagnosticState.boost = false;
    },

    dispose(): void {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerEnd);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('lostpointercapture', onPointerCancel);
      win?.removeEventListener('resize', cacheViewport);
    },
  };
}
