import { useEffect, useRef, useState } from 'react';
import './Hud.css';
import type { LoadProgress, LoadStage } from './loadProgress';

const STAGE_TEXT: Record<LoadStage, string> = {
  connecting: 'Connecting to the room',
  building: 'Building the yard',
  settling: 'Warming up the torches',
  ready: 'Ready',
};

/** Time (ms) of the fade out. It agrees with the CSS transition on .yard-loading. */
const FADE_MS = 450;

/**
 * Covers the first load. The yard builds, compiles its shaders, and settles under this screen,
 * so the player sees no menu flash, no camera jump, and no bodies that pop in. It shows only once:
 * after it fades out, or after a load error, it does not come back.
 */
export function LoadingScreen({ progress, failed, onShown }: {
  progress: LoadProgress;
  /** The load failed: the error modal takes over, so this screen goes away now. */
  failed: boolean;
  /** Called once after the screen first paints, so the host can drop its own preloader. */
  onShown: () => void;
}) {
  const [phase, setPhase] = useState<'shown' | 'fading' | 'gone'>('shown');
  const shown = useRef(onShown);
  // The bar never moves back, also when the scene restarts its settle count.
  const [fraction, setFraction] = useState(progress.fraction);
  useEffect(() => setFraction((value) => Math.max(value, progress.fraction)), [progress.fraction]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => shown.current()));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (failed) { setPhase('gone'); return; }
    if (progress.stage !== 'ready' || phase !== 'shown') return;
    setPhase('fading');
  }, [failed, progress.stage, phase]);

  useEffect(() => {
    if (phase !== 'fading') return;
    const timer = window.setTimeout(() => setPhase('gone'), FADE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === 'gone') return null;
  return (
    <div className={`yard-loading${phase === 'fading' ? ' yard-loading--out' : ''}`} role="status" aria-live="polite" aria-busy={phase === 'shown'}>
      <div className="yard-loading__plate">
        <div className="yard-gate__stripe" />
        <h1 className="yard-gate__title">Wreck<br />Yard</h1>
        <p className="yard-gate__sub">Torch it. Toss it. Sink it.</p>
        <div className="yard-loading__bar" aria-hidden="true">
          <div className="yard-loading__fill" style={{ width: `${(fraction * 100).toFixed(1)}%` }} />
        </div>
        <p className="yard-loading__stage">{STAGE_TEXT[progress.stage]}<span className="yard-loading__dots" /></p>
      </div>
    </div>
  );
}
