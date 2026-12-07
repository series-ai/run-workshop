import { streetCos, streetSin, streetOffset } from "./street";
import { MathUtils } from "three";
import { createRng } from "../../scene/prng";
import { pushSplatRaw } from "../../splat/splat-buffer";
import { SPLAT_GROUP_ID, type SplatBuffers } from "../../splat/types";

export const rainImpact = { x: 0.32, z: 3.12, time: 10.47 };

export function puddleCoverage(x: number, z: number) {
  if (x < -3.8 || x > 2.5 || z < 1.0 || z > 6.5) return 0;
  const across = x + 0.49;
  const along = z - 3.57 - 0.17*across - 0.21*Math.sin(2.2*x);
  const outline = (across/2.28)**2 + (along/1.45)**2
    + 0.13*Math.sin(3.8*x + 2.5*z) + 0.065*Math.sin(7*z - 1.2*x);
  return 1 - MathUtils.smoothstep(outline, 0.86, 1.10);
}

// Sample the slab tops once. Gaps between slabs expose the darker joints.
export function layPavement(frame: SplatBuffers) {
  const rng = createRng(80421);
  const spacing = 0.067;
  for (let row = -36; row < 26; row++) {
    const near = -2.5 + row*0.70;
    const step = near < -5 ? 0.105 : spacing;
    for (let col = -4; col < 4; col++) {
      const left = col*1.36 + (row%2)*0.68;
      const stone = rng.range(0.79, 1.17);
      for (let v = 0.034; v < 0.69; v += step) {
        for (let u = 0.033; u < 1.35; u += step) {
          const sx = left + u + rng.signed(0.014);
          if (sx < -4.7 || sx > 4.6) continue;
          const sz = near + v + rng.signed(0.014);
          const x = streetOffset + streetCos*sx + streetSin*sz;
          const z = -streetSin*sx + streetCos*sz;
          const wet = puddleCoverage(x, z);
          const farLight = Math.exp(-0.18*(x-1.2)**2 - 0.06*(z+13)**2);
          const amber = Math.exp(-0.31*(x+2.2)**2 - 0.11*(z-1.2)**2);
          const blue = Math.exp(-0.19*(x-0.9)**2 - 0.037*(z-2.9)**2);
          const bevel = Math.min(u, 1.36-u, v, 0.70-v) < 0.048;
          const grain = stone*rng.range(0.81, 1.18)*(bevel ? 0.68 : 1);
          const entranceShade = 1 - .50*MathUtils.smoothstep(z, 3.6, 8.8);
          const light = entranceShade*grain*(1-0.72*wet);
          const height = -.022+.142*(1-MathUtils.smoothstep(z,.82,2.42));
          pushSplatRaw(frame, x, height, z, step*1.02, 0.008, step*.92, 0, 0, 0, 1,
            light*(0.008+0.068*amber+0.011*blue+.050*farLight),
            light*(0.010+0.033*amber+0.017*blue+.032*farLight),
            light*(0.021+0.014*amber+0.030*blue+.078*farLight),
            0.92-0.78*wet, SPLAT_GROUP_ID.alley, false);
        }
      }
    }
  }

  // A cast iron grate sits flush with the pavement beside the puddle.
  const cx = 2.19, cz = 4.64;
  for (let i = 0; i < 32; i++) {
    for (let j = 0; j < 20; j++) {
      const x = (i-15.5)*0.029, z = (j-9.5)*0.029;
      const rim = i < 2 || i > 29 || j < 2 || j > 17;
      const bar = i%4 === 1 || i%4 === 2 || j === 10;
      const metal = rim ? 0.068 : bar ? 0.047 : 0.008;
      pushSplatRaw(frame, cx+x, 0.004, cz+z, 0.026, 0.006, 0.027, 0, 0, 0, 1,
        metal*0.75, metal*0.89, metal*1.10, 1, SPLAT_GROUP_ID.alley, false);
    }
  }
}
