import * as THREE from 'three';

export function createProjectionMedium(): THREE.DataTexture {
  const size = 128, pixels = new Uint8Array(size * size * 4);
  function hash(x: number, y: number, period: number, seed: number): number {
    const a = ((x % period) + period) % period, b = ((y % period) + period) % period;
    let value = Math.imul(a + seed, 374761393) ^ Math.imul(b + seed, 668265263);
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
  }
  function noise(x: number, y: number, frequency: number, seed: number): number {
    const px = x * frequency, py = y * frequency, ix = Math.floor(px), iy = Math.floor(py);
    const fx = px - ix, fy = py - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, frequency, seed), b = hash(ix + 1, iy, frequency, seed);
    const c = hash(ix, iy + 1, frequency, seed), d = hash(ix + 1, iy + 1, frequency, seed);
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  }
  function cloud(x: number, y: number, seed: number): number {
    return (noise(x, y, 4, seed) + .5 * noise(x, y, 8, seed + 17) + .25 * noise(x, y, 16, seed + 37) + .125 * noise(x, y, 32, seed + 71)) / 1.875;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const index = (y * size + x) * 4;
    pixels[index] = Math.round(cloud(x / size, y / size, 913) * 255);
    pixels[index + 1] = Math.round(cloud(x / size, y / size, 1709) * 255);
    pixels[index + 2] = Math.round(hash(x, y, size, 5903) * 255);
    pixels[index + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat);
  texture.name = 'afterhours.projectionMedium';
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true; texture.needsUpdate = true;
  return texture;
}
