import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Box3, Vector3 } from 'three';
import { createHash } from 'node:crypto';
const items = JSON.parse(await readFile('public/pack/catalog.json', 'utf8'));
const seen = new Map();
assert.equal(items.length, 52);
for (const item of items) {
  const data = await readFile('public/pack/' + item.file);
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(data).buffer, '');
  const mesh = scene.getObjectByName(item.name);
  assert(mesh?.isMesh && mesh.material.vertexColors);
  const box = new Box3().setFromObject(mesh);
  const size = box.getSize(new Vector3());
  assert(Math.abs(box.min.y) < 1e-5 && Math.abs(Math.max(...size.toArray()) - 1) < 1e-5, item.name);
  assert(item.bytes < 150 * 1024 && item.triangles === mesh.geometry.index.count / 3, item.name);
  const hash = createHash('sha256');
  for (const key of ['position', 'color']) hash.update(mesh.geometry.attributes[key].array);
  const id = hash.digest('hex');
  if (seen.has(id)) console.error('Duplicate:', seen.get(id), item.name);
  seen.set(id, item.name);
}
assert.equal(seen.size, items.length);
console.log('Passed GLB load, size, pivot, colors and uniqueness checks for', seen.size, 'models');
