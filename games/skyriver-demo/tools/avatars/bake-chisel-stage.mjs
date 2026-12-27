import { build } from 'esbuild';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const source = process.argv[2];
if (!source) throw new Error('Pass the run-workshop checkout with the built Chisel packs.');
const showcase = resolve(source, 'games/run-chisel-showcase');
const stage = resolve(source, 'tools/run-chisel-packs/out/jam-stage');
const output = new URL('../../public/assets/avatars/chisel-stage.glb', import.meta.url);
const clubsPath = fileURLToPath(new URL('../../src/render/holograms/clubs.ts', import.meta.url));
const presets = {
  afterhours: 'cyber_neon_hacker',
  circuit: 'cyber_netrunner',
  'low-orbit': 'cyber_corp_exec',
};
const layerByRegion = {
  skin: 'skin', hair: 'hair', primary: 'outfit', secondary: 'outfit',
  accent: 'trim', metal: 'trim', eye: 'trim',
};

// Three's binary exporter reads its output Blob with FileReader.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};

const temp = await mkdtemp(join(tmpdir(), 'skyriver-chisel-'));
try {
  const bundle = join(temp, 'chisel.mjs');
  await build({
    stdin: {
      resolveDir: showcase,
      contents: `
        export { BufferGeometry, Group, MeshStandardMaterial, SkinnedMesh } from 'three';
        export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
        export { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
        export { createRigInstance, findSkinnedPart, getCoreRig, mergeParts } from './src/avatar/polyRig';
        export { PolyPartIndex, resolveVisibleParts, selectionFromPreset } from './src/avatar/composePolyAvatar';
        export { PALETTE_REGIONS } from '@chisel/contracts/palette';
        export { CLUBS, COSTUME_LAYERS, costumeParts } from ${JSON.stringify(clubsPath)};
      `,
    },
    tsconfig: join(showcase, 'tsconfig.json'),
    bundle: true, platform: 'node', format: 'esm', outfile: bundle,
  });

  const {
    BufferGeometry, Group, MeshStandardMaterial, SkinnedMesh, GLTFLoader, GLTFExporter,
    createRigInstance, findSkinnedPart, getCoreRig, mergeParts, PolyPartIndex, resolveVisibleParts, selectionFromPreset,
    PALETTE_REGIONS, CLUBS, COSTUME_LAYERS, costumeParts,
  } = await import(pathToFileURL(bundle));
  const packs = ['core', 'cyberpunk'];
  const catalogs = await Promise.all(packs.map(async pack =>
    JSON.parse(await readFile(join(showcase, 'public/catalog', pack, 'catalog.json'), 'utf8'))));
  const [core, cyberpunk] = catalogs;
  const index = new PolyPartIndex(catalogs);
  const loader = new GLTFLoader();
  const gltfs = new Map();
  for (const [pack, file] of [['core', core.rigModelPath], ['cyberpunk', 'cyberpunk-parts.glb']]) {
    const bytes = await readFile(join(stage, `run-chisel-${pack}/3D/characters`, file));
    gltfs.set(pack, await loader.parseAsync(Uint8Array.from(bytes).buffer, ''));
  }
  const coreGltf = gltfs.get('core');
  const dance = coreGltf.animations.find(clip => clip.name === 'Dance_Loop');
  if (!dance) throw new Error('The Chisel Core GLB needs Dance_Loop.');
  const rig = createRigInstance(getCoreRig(coreGltf));
  const group = new Group();
  group.add(rig.root);
  const material = new MeshStandardMaterial({ name: 'Projection source' });

  for (const club of CLUBS) {
    const preset = cyberpunk.presets.find(entry => entry.id === presets[club.id]);
    if (!preset) throw new Error(`No Chisel preset for ${club.id}.`);
    const selection = selectionFromPreset(preset);
    const { parts, extraCovered } = resolveVisibleParts(selection, index);
    const meshes = parts.map(part => findSkinnedPart(gltfs.get(part.pack), part.nodeName));
    const merged = mergeParts(meshes, selection.body, selection.proportions.build, selection.head, extraCovered, selection.proportions);
    const uv = merged.getAttribute('uv');
    const indicesByLayer = new Map(COSTUME_LAYERS.map(layer => [layer, []]));
    for (let offset = 0; offset < merged.index.count; offset += 3) {
      const triangle = [0, 1, 2].map(corner => merged.index.getX(offset + corner));
      const layers = triangle.map(vertex => layerByRegion[PALETTE_REGIONS[Math.floor(uv.getX(vertex) * PALETTE_REGIONS.length)]]);
      if (!layers[0] || !layers.every(layer => layer === layers[0])) {
        throw new Error(`Unexpected Chisel palette region in ${preset.id}.`);
      }
      indicesByLayer.get(layers[0]).push(...triangle);
    }
    const names = costumeParts(club);
    for (const [layerIndex, layer] of COSTUME_LAYERS.entries()) {
      const indices = indicesByLayer.get(layer);
      if (!indices.length) throw new Error(`No ${layer} layer in ${preset.id}.`);
      const geometry = new BufferGeometry();
      for (const [name, attribute] of Object.entries(merged.attributes)) geometry.setAttribute(name, attribute);
      geometry.setIndex(indices);
      const mesh = new SkinnedMesh(geometry, material);
      mesh.name = names[layerIndex];
      mesh.bind(rig.skeleton, rig.root.matrix);
      group.add(mesh);
    }
    console.log(`${club.id} · ${preset.id} · ${merged.index.count / 3} triangles`);
  }

  const binary = await new GLTFExporter().parseAsync(group, { binary: true, animations: [dance] });
  await writeFile(output, Buffer.from(binary));
} finally {
  await rm(temp, { recursive: true, force: true });
}
