import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { YardRender } from './presentation';
import { INITIAL_SETTLE, nextSettle, sceneProgress, type LoadProgress } from '../ui/loadProgress';

/**
 * Watches the first frames of the yard behind the loading screen and reports how far the scene
 * is from ready. It reports only when the stage or the shown percent changes, and it stops at
 * 'ready', so it does not cause a React render each frame.
 */
export function LoadSettle({ renderRef, bodiesCountRef, onProgress }: {
  renderRef: React.MutableRefObject<YardRender | null>;
  bodiesCountRef: React.MutableRefObject<number>;
  onProgress: (progress: LoadProgress) => void;
}) {
  const state = useRef(INITIAL_SETTLE);
  const last = useRef('');
  useFrame((_, delta) => {
    if (last.current.startsWith('ready')) return;
    const nowMs = performance.now();
    state.current = nextSettle(state.current, { hasRender: renderRef.current !== null, bodies: bodiesCountRef.current, deltaMs: delta * 1000, nowMs });
    const progress = sceneProgress(state.current, nowMs);
    const key = `${progress.stage}:${Math.round(progress.fraction * 100)}`;
    if (key === last.current) return;
    last.current = key;
    onProgress(progress);
  });
  return null;
}
