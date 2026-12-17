import { mkdir, writeFile, readFile, copyFile } from 'node:fs/promises';
import { join } from 'node:path';
import { catalog, pack } from './catalog.mjs';
const dest = 'public/pack';
await mkdir(join(dest, 'props'), { recursive: true });
for (const item of catalog) {
  const data = await readFile(join(pack, item.file));
  if (data.toString('ascii', 0, 4) !== 'glTF') throw Error('Expected GLB. Run git lfs pull for ' + item.file);
  const json = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)));
  const primitive = json.meshes[0].primitives[0];
  item.triangles = json.accessors[primitive.indices].count / 3;
  item.bytes = data.length;
  await writeFile(join(dest, item.file), data);
}
await copyFile(join(pack, 'License.txt'), join(dest, 'License.txt'));
await writeFile(join(dest, 'catalog.json'), JSON.stringify(catalog, null, 2));
