/**
 * The time of the frame that the browser will show, in performance.now() milliseconds.
 * Syncplay computes the interpolation alpha from the pump time. A clock read later in the
 * frame moves with the work that runs before the pump, so motion advances unevenly between frames.
 */
export function frameClockMs(timeline: { readonly currentTime: CSSNumberish | null } = document.timeline): number {
  const time = timeline.currentTime;
  if (typeof time !== 'number') throw new Error('WRECK_YARD_FRAME_CLOCK_UNAVAILABLE');
  return time;
}
