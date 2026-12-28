import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { model } from './models.mjs';
import { catalog, pack } from './catalog.mjs';
// Three uses FileReader to serialize a binary blob.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
await mkdir(join(pack, 'props'), { recursive: true });
for (const { name, file } of catalog) {
  const mesh = model(name);
  mesh.name = name;
  mesh.geometry = mergeVertices(mesh.geometry);
  const bytes = await new GLTFExporter().parseAsync(mesh, { binary: true });
  await writeFile(join(pack, file), new Uint8Array(bytes));
}
console.log('Exported', catalog.length, 'models to', pack);
