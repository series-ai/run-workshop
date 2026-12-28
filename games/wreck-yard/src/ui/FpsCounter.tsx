import { useEffect, useState } from 'react';

const WINDOW_MS = 500;
const UPDATE_INTERVAL_MS = 250;
const STALE_GAP_MS = 1000;

export interface FrameRateReading {
  readonly fps: number;
  readonly frameMs: number;
}

/** Computes average FPS and frame time from monotonically increasing RAF timestamps. */
export function computeFrameRate(timestampsMs: readonly number[]): FrameRateReading | null {
  if (timestampsMs.length < 2) return null;
  const span = timestampsMs[timestampsMs.length - 1]! - timestampsMs[0]!;
  if (!Number.isFinite(span) || span <= 0) return null;
  const frameMs = span / (timestampsMs.length - 1);
  return { fps: 1000 / frameMs, frameMs };
}

/**
 * Lightweight frame-rate readout mounted only while enabled in settings.
 * Measures presented requestAnimationFrame cadence over a rolling 500 ms window.
 */
export function FpsCounter({ touchControls = false }: { touchControls?: boolean }) {
  const [reading, setReading] = useState<FrameRateReading | null>(null);

  useEffect(() => {
    const timestamps: number[] = [];
    let lastUpdate = 0;
    let rafId = 0;

    const onFrame = (now: number) => {
      const previous = timestamps.length > 0 ? timestamps[timestamps.length - 1]! : null;
      if (previous !== null && now - previous > STALE_GAP_MS) {
        timestamps.length = 0;
      }
      timestamps.push(now);
      while (timestamps.length > 2 && now - timestamps[0]! > WINDOW_MS) {
        timestamps.shift();
      }
      if (now - lastUpdate >= UPDATE_INTERVAL_MS) {
        const next = computeFrameRate(timestamps);
        if (next) {
          setReading(next);
          lastUpdate = now;
        }
      }
      rafId = window.requestAnimationFrame(onFrame);
    };

    rafId = window.requestAnimationFrame(onFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  return (
    <div
      className={`yard-fps${touchControls ? ' yard-fps--touch' : ''}`}
      role="status"
      aria-live="off"
      aria-label="Frame rate"
    >
      <span className="yard-fps__value">{reading ? Math.round(reading.fps) : '—'}</span>
      <span className="yard-fps__unit">FPS</span>
      {reading ? <span className="yard-fps__ms">{reading.frameMs.toFixed(1)} ms</span> : null}
    </div>
  );
}
