import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
export const pack = resolve(
  process.env.POPFORM_PACK ||
    fileURLToPath(new URL('../../../../jam-ready-assets/run-popform-bedroom/3D/sim/', import.meta.url)),
);
const groups = {
  Character: 'gum',
  Furniture: 'desk chair stool lamp bin plant pillow basket box speaker',
  Toys: 'dice bead block brick ball car duck bear train robot plane drum guitar',
  Stationery: 'clip eraser pencil crayon key sharpener tape pen ruler scissors book',
  Snacks: 'crumb cereal candy berry cookie mug apple donut bottle',
  Personal: 'button coin sock slipper headphones camera backpack suitcase',
};
export const catalog = Object.entries(groups).flatMap(([category, list]) =>
  list.split(' ').map((name) => ({ name, category, file: 'props/' + name + '.glb' })),
);
