export interface CameraMark {
  yaw: number;
  pitch: number;
  distance: number;
  focus: readonly [number, number, number];
}

export function frameHandoff(loopPhase: number): CameraMark {
  const angle = loopPhase + 0.50;
  const travel = (1 - Math.cos(angle)) / 2;
  // The camera reaches the front of the counter before it reaches the bowl.
  const approach = (1 - Math.cos(angle - 0.75)) / 2;
  return {
    yaw: 0.195 - 0.32 * travel,
    pitch: 0.011 - 0.004 * Math.sin(angle),
    distance: 8.40 - 1.40 * approach,
    focus: [0.19 - 0.31 * travel, 1.65 + 0.06 * approach, 0.20 + 0.35 * approach],
  };
}
