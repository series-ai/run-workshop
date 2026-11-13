import { skyMath } from './pinnedMath';

const SIZE = 8192;
const TAU = skyMath.PI * 2;
const STEP = TAU / SIZE;
const sine = new Float64Array(SIZE + 1);
for (let index = 0; index < SIZE; index += 1) sine[index] = skyMath.sin(index * STEP);
sine[SIZE] = sine[0]!;

/** Linear interpolation has error at most STEP squared / 8 for sine and cosine. */
export const TRAFFIC_TRIG_ERROR = STEP * STEP / 8;

function sin(angle: number): number {
  const turns = angle / TAU;
  const fraction = turns - skyMath.floor(turns);
  const f = fraction * SIZE;
  const index = skyMath.min(SIZE - 1, skyMath.floor(f));
  const blend = f - index;
  return sine[index]! + (sine[index + 1]! - sine[index]!) * blend;
}

function cos(angle: number): number { return sin(angle + skyMath.PI * 0.5); }

/** Source poses share pinned tables. The renderer and the fixed simulation use the same functions. */
export const trafficMath: typeof Math = Object.freeze(Object.defineProperties(Object.create(skyMath), {
  sin: { value: sin, enumerable: true },
  cos: { value: cos, enumerable: true },
}));
