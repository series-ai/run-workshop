import * as T from 'three';

/** Merge simple colored primitives into one flat-shaded non-indexed BufferGeometry (0 external deps). */
export function mergeColoredParts(parts) {
  const positions = [];
  const normals = [];
  const colors = [];
  const col = new T.Color();

  for (const part of parts) {
    const nonIdx = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    if (!nonIdx.getAttribute('normal')) nonIdx.computeVertexNormals();
    const pos = nonIdx.getAttribute('position');
    const nor = nonIdx.getAttribute('normal');
    col.setHex(part.color);
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      colors.push(col.r, col.g, col.b);
    }
    if (nonIdx !== part.geo) nonIdx.dispose();
    part.geo.dispose();
  }

  const out = new T.BufferGeometry();
  out.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  return out;
}

const ink = 0x303050,
  milk = 0xfff3d5,
  red = 0xf94855,
  yellow = 0xffb523;
const teal = 0x15bdaf,
  blue = 0x4978ef,
  brown = 0xb26036,
  pink = 0xfa67a3;
const paint = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, flatShading: true });

export function sculpt() {
  const parts = [];
  function put(geo, color, x, y, z, angle = 0) {
    parts.push({ geo: geo.rotateZ(angle).translate(x, y, z), color });
  }
  const box = (c, x, y, z, w, h, d, a = 0) => put(new T.BoxGeometry(w, h, d), c, x, y, z, a);
  const oval = (c, x, y, z, w, h = w, d = w) =>
    put(new T.IcosahedronGeometry(0.5, 1).scale(w, h, d), c, x, y, z);
  const disc = (c, x, y, z, w, h, a = 0) => put(new T.CylinderGeometry(w / 2, w / 2, h, 18), c, x, y, z, a);
  const ring = (c, x, y, z, r, t, upright = false) =>
    put(new T.TorusGeometry(r, t, 7, 22).rotateX(upright ? 0 : Math.PI / 2), c, x, y, z);
  const taper = (c, x, y, z, top, bottom, h, a = 0) =>
    put(new T.CylinderGeometry(top / 2, bottom / 2, h, 16), c, x, y, z, a);
  const pad = (c, outline, y, h) => {
    const shape = new T.Shape(outline.map(([x, z]) => new T.Vector2(x, -z)));
    const body = new T.ExtrudeGeometry(shape, {
      depth: h,
      bevelSegments: 2,
      bevelSize: 0.024,
      bevelThickness: 0.018,
    });
    put(body.rotateX(-Math.PI / 2), c, 0, y, 0);
  };
  return { put, box, oval, disc, ring, taper, pad, finish: () => new T.Mesh(mergeColoredParts(parts), paint) };
}

export function model(name) {
  const { put, box, oval, disc, ring, taper, pad, finish } = sculpt();
  const pair = [-1, 1];
  switch (name) {
    case 'gum':
      oval(0xff3987, 0, 0, 0, 1);
      for (let i = 0; i < 12; i++)
        oval(
          i % 2 ? 0xff639e : 0xf83883,
          Math.cos(i * 2.4) * 0.37,
          Math.sin(i * 2.4) * 0.37,
          Math.sin(i * 4) * 0.21,
          0.33,
        );
      for (const side of [-1, 1]) {
        oval(0xfff9f3, side * 0.164, 0.05, 0.45, 0.28, 0.31, 0.19);
        oval(0x292039, side * 0.16, 0.05, 0.538, 0.13, 0.16, 0.065);
        oval(0xffffff, side * 0.16 - 0.02, 0.085, 0.57, 0.045);
      }
      oval(0x421a3f, 0, -0.13, 0.489, 0.127, 0.11, 0.048);
      oval(0xff7c89, 0, -0.15, 0.507, 0.086, 0.044, 0.02);
      break;
    case 'basket':
      box(yellow, 0, 0, 0, 0.9, 0.08, 0.65);
      for (const i of pair) {
        box(teal, i * 0.46, 0.27, 0, 0.08, 0.54, 0.66);
        for (let j = 0; j < 4; j++) box(yellow, 0, 0.09 + 0.14 * j, i * 0.31, 0.95, 0.09, 0.06);
      }
      ring(brown, 0, 0.47, 0, 0.43, 0.04, true);
      break;
    case 'sharpener':
      box(teal, 0, 0, 0, 0.72, 0.42, 1);
      box(ink, 0, 0.215, 0, 0.45, 0.02, 0.86);
      box(milk, 0.11, 0.24, 0, 0.28, 0.04, 0.85);
      disc(ink, 0.1, 0.274, 0, 0.09, 0.04);
      oval(ink, 0, 0, 0.5, 0.29, 0.29, 0.03);
      break;
    case 'suitcase':
      box(brown, 0, 0, 0, 1, 0.66, 0.36);
      for (const i of pair) {
        box(yellow, i * 0.3, 0, 0, 0.09, 0.69, 0.4);
        box(ink, i * 0.15, 0.39, 0, 0.06, 0.16, 0.07);
      }
      box(ink, 0, 0.46, 0, 0.35, 0.06, 0.08);
      box(teal, 0, 0, 0.19, 0.22, 0.16, 0.03, -0.23);
      break;
    case 'berry':
      for (let i = 0; i < 7; i++)
        oval(0x884fd5, Math.sin(i * 2.4) * 0.26, 0.3 - i * 0.095, Math.cos(i * 2.4) * 0.26, 0.47);
      oval(teal, 0, 0.49, 0, 0.57, 0.16, 0.31);
      break;
    case 'pillow': {
      // Pinch the corners and pull the fabric down at the tuft.
      const cushion = new T.SphereGeometry(1, 32, 14);
      const pos = cushion.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        const puff = 1 + 1.32 * x * x * z * z;
        const height = 0.22 - 0.085 * Math.exp(-12 * (x * x + z * z));
        pos.setXYZ(i, x * puff * 0.49, y * height, z * puff * 0.35);
      }
      cushion.computeVertexNormals();
      put(cushion, 0xffaccf, 0, 0, 0);
      const seam = new T.TorusGeometry(1, 0.032, 5, 32).rotateX(Math.PI / 2);
      const edge = seam.getAttribute('position');
      for (let i = 0; i < edge.count; i++) {
        const x = edge.getX(i), z = edge.getZ(i);
        const puff = 1 + 0.33 * Math.sin(2 * Math.atan2(z, x)) ** 2;
        edge.setXYZ(i, x * puff * 0.49, edge.getY(i) * 0.5, z * puff * 0.35);
      }
      seam.computeVertexNormals();
      put(seam, 0xe53c80, 0, 0, 0);
      oval(0xe53c80, 0, 0.154, 0, 0.15, 0.068, 0.15);
      break;
    }
    case 'backpack':
      ring(ink, 0, 0.41, 0, 0.14, 0.035, true);
      oval(blue, 0, 0, 0, 0.84, 1, 0.56);
      box(blue, 0, -0.19, 0, 0.72, 0.5, 0.41);
      box(teal, 0, -0.22, 0.24, 0.55, 0.28, 0.21);
      box(yellow, 0, -0.13, 0.35, 0.52, 0.035, 0.04);
      box(milk, 0, 0.14, 0.28, 0.18, 0.16, 0.04);
      break;
    case 'candy':
      put(new T.SphereGeometry(0.25, 20, 12).scale(1.15, 1, 1), 0xff3085, 0, 0, 0);
      for (const side of pair) {
        const foil = new T.CylinderGeometry(0.21, 0.055, 0.23, 16, 3);
        const pos = foil.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
          const twist = y * 3;
          const fold = Math.cos(8 * Math.atan2(z, x));
          const r = 0.82 + 0.18 * fold;
          pos.setXYZ(i, r * (x * Math.cos(twist) - z * Math.sin(twist)),
            y + 0.016 * fold, r * (x * Math.sin(twist) + z * Math.cos(twist)));
        }
        foil.computeVertexNormals();
        put(foil, pink, side * 0.378, 0, 0, -side * Math.PI / 2);
        disc(yellow, side * 0.278, 0, 0, 0.192, 0.055, Math.PI / 2);
        put(new T.TorusGeometry(0.219, 0.032, 6, 20).rotateY(Math.PI / 2), milk, side * 0.109, 0, 0, 0.28);
      }
      break;
    case 'desk':
      box(0xba603f, 0, 68.75, 0, 136, 6.5, 82);
      box(0xffce82, 0, 73, 0, 136, 2, 82);
      for (const side of pair) {
        for (const end of pair) box(0x88503d, side * 60, 33, end * 34, 7, 66, 7);
        box(teal, side * 34, 59, 0, 65, 13, 78);
        box(0xffdf90, side * 34, 59, 40, 18, 3, 3);
      }
      for (let i = -3; i <= 3; i++) box(0xf6b96b, 0, 74.01, i * 11, 136, 0.02, 0.3);
      break;
    case 'pencil':
      disc(yellow, 0, 0, 0, 0.114, 0.78, Math.PI / 2);
      taper(milk, -0.445, 0, 0, 0.033, 0.114, 0.12, Math.PI / 2);
      taper(ink, -0.52, 0, 0, 0, 0.04, 0.05, Math.PI / 2);
      disc(milk, 0.37, 0, 0, 0.13, 0.065, Math.PI / 2);
      disc(pink, 0.445, 0, 0, 0.12, 0.09, Math.PI / 2);
      break;
    case 'crayon':
      disc(red, 0, 0, 0, 0.168, 0.84, Math.PI / 2);
      taper(red, -0.49, 0, 0, 0.054, 0.168, 0.14, Math.PI / 2);
      disc(pink, 0, 0, 0, 0.183, 0.676, Math.PI / 2);
      for (const i of pair) disc(ink, i * 0.28, 0, 0, 0.19, 0.04, Math.PI / 2);
      break;
    case 'pen':
      disc(blue, 0, 0, 0, 0.1, 0.9, Math.PI / 2);
      taper(ink, -0.492, 0, 0, 0.02, 0.1, 0.094, Math.PI / 2);
      disc(teal, 0.3, 0, 0, 0.136, 0.37, Math.PI / 2);
      box(milk, 0.276, 0.076, 0, 0.32, 0.044, 0.05);
      break;
    case 'clip':
      for (const i of pair) {
        box(blue, 0, 0, i * 0.18, 0.76, 0.05, 0.05);
        box(blue, i * 0.38, 0, 0, 0.05, 0.056, 0.39);
      }
      box(blue, 0.055, 0, 0.04, 0.64, 0.05, 0.05);
      box(blue, -0.25, 0, -0.04, 0.05, 0.056, 0.2);
      box(blue, -0.05, 0, -0.12, 0.43, 0.05, 0.05);
      break;
    case 'key':
      ring(yellow, -0.28, 0, 0, 0.18, 0.055);
      box(yellow, 0.19, 0, 0, 0.62, 0.085, 0.1);
      for (const i of pair) box(yellow, 0.36 + 0.09 * i, 0, 0.08, 0.07, 0.076, 0.2);
      break;
    case 'scissors':
      for (const side of pair) {
        const y = side * 0.027;
        const loop = new T.TorusGeometry(0.111, 0.042, 7, 20).rotateX(Math.PI / 2).scale(1.17, 1, 1);
        put(loop, red, -0.327, y, side * 0.156);
        pad(red, [[-0.23, side * 0.091], [-0.19, side * 0.147],
          [0.003, side * 0.028], [-0.034, -side * 0.024]], y - 0.012, 0.024);
        pad(side > 0 ? 0xb8d7ec : 0x7795bb, [[-0.082, side * 0.017],
          [-0.045, side * 0.054], [0.405, -side * 0.138],
          [0.473, -side * 0.196], [0.39, -side * 0.181]], y - 0.007, 0.014);
      }
      disc(ink, -0.012, 0, 0, 0.132, 0.117);
      disc(yellow, -0.012, 0.064, 0, 0.088, 0.022);
      break;
    case 'ruler':
      pad(0xffbf28, [[-0.47, -0.126], [0.47, -0.126], [0.47, 0.126], [-0.47, 0.126]], -0.023, 0.046);
      box(0xffec88, 0, 0.042, 0.068, 0.94, 0.006, 0.114);
      for (let i = 0; i <= 20; i++) {
        const length = i % 5 === 0 ? 0.142 : i % 2 === 0 ? 0.094 : 0.056;
        box(ink, (i - 10) * 0.044, 0.046, 0.127 - length / 2, i % 5 ? 0.012 : 0.021, 0.008, length);
      }
      disc(brown, -0.406, 0.044, -0.067, 0.09, 0.01);
      disc(ink, -0.406, 0.05, -0.067, 0.064, 0.008);
      box(0xf18a22, 0.06, 0.043, -0.083, 0.77, 0.009, 0.029);
      break;
    case 'eraser':
      box(pink, 0, 0, 0, 1, 0.14, 0.34);
      box(blue, 0.18, 0, 0, 0.4, 0.16, 0.36);
      break;
    case 'tape': {
      const roll = new T.LatheGeometry([
        new T.Vector2(0.244, -0.134), new T.Vector2(0.409, -0.134),
        new T.Vector2(0.425, -0.118), new T.Vector2(0.425, 0.118),
        new T.Vector2(0.409, 0.134), new T.Vector2(0.244, 0.134),
      ], 32);
      put(roll, teal, 0, 0, 0);
      const core = new T.LatheGeometry([
        new T.Vector2(0.252, 0.136), new T.Vector2(0.198, 0.136),
        new T.Vector2(0.198, -0.136), new T.Vector2(0.252, -0.136),
      ], 32);
      put(core, milk, 0, 0, 0);
      put(new T.LatheGeometry([
        new T.Vector2(0.197, 0.123), new T.Vector2(0.197, -0.123),
      ], 32), brown, 0, 0, 0);
      put(new T.TorusGeometry(0.34, 0.007, 5, 32).rotateX(Math.PI / 2), 0x64ebd6, 0, 0.134, 0);
      box(teal, 0.3, 0, 0.414, 0.62, 0.265, 0.033);
      put(new T.BoxGeometry(0.193, 0.255, 0.034).rotateY(-0.55), 0x61edce, 0.684, 0, 0.462);
      break;
    }
    case 'cereal':
    case 'donut':
      ring(brown, 0, 0, 0, 0.34, 0.16);
      ring(name === 'donut' ? pink : milk, 0, 0.09, 0, 0.34, 0.11);
      if (name === 'donut')
        for (let j = 0; j < 9; j++)
          box(
            [milk, yellow, teal][j % 3],
            0.34 * Math.cos(j * 0.698),
            0.201,
            0.34 * Math.sin(j * 0.698),
            0.075,
            0.024,
            0.032,
            (j % 2) * 0.45,
          );
      break;
    case 'cookie':
      disc(0xd18a44, 0, 0, 0, 1, 0.15);
      oval(0xffbd65, 0, 0.065, 0, 1, 0.14, 1);
      for (const [x, z] of [
        [-0.29, -0.13],
        [0.05, -0.31],
        [0.24, 0.13],
        [-0.09, 0.26],
        [-0.055, -0.045],
      ])
        oval(0x773f2b, x, 0.114, z, 0.137, 0.074, 0.137);
      break;
    case 'coin':
    case 'button':
      disc(name === 'button' ? blue : yellow, 0, 0, 0, 1, 0.17);
      ring(name === 'button' ? teal : brown, 0, 0.09, 0, 0.41, 0.035);
      if (name !== 'coin')
        for (const i of pair)
          for (const j of pair) disc(name === 'button' ? ink : brown, i * 0.16, 0.09, j * 0.16, 0.13, 0.05);
      break;
    case 'apple':

    case 'plant':
      if (name === 'plant') disc(0xf27844, 0, 0, 0, 0.55, 0.4);
      else {
        oval(red, 0, 0, 0, 0.86);
        disc(brown, 0, 0.44, 0, 0.06, 0.25, -0.2);
      }
      for (const i of pair) oval(teal, i * 0.15, 0.46, 0, 0.33, name === 'plant' ? 0.64 : 0.2, 0.28);
      break;
    case 'lamp':
      disc(teal, 0, 0, 0, 0.55, 0.09);
      disc(ink, 0, 0.31, 0, 0.067, 0.62);
      oval(milk, 0, 0.55, 0, 0.29);
      taper(yellow, 0, 0.724, 0, 0.42, 0.86, 0.47);
      disc(milk, 0, 0.5, 0, 0.876, 0.047);
      disc(milk, 0, 0.961, 0, 0.435, 0.035);
      disc(yellow, 0, 0.48, 0.25, 0.022, 0.31);
      oval(red, 0, 0.32, 0.25, 0.085);
      break;
    case 'bottle':
      disc(blue, 0, 0, 0, 0.47, 0.67);
      taper(blue, 0, 0.41, 0, 0.19, 0.47, 0.16);
      disc(teal, 0, 0.52, 0, 0.23, 0.14);
      disc(milk, 0, 0.01, 0, 0.475, 0.29);
      oval(red, 0, 0.01, 0.237, 0.15, 0.18, 0.029);
      break;
    case 'mug':
    case 'bin':
    case 'drum':
      taper(
        name === 'mug' ? blue : name === 'bin' ? teal : red,
        0,
        0,
        0,
        0.69,
        name === 'bin' ? 0.48 : 0.69,
        0.62,
      );
      disc(milk, 0, 0.31, 0, 0.73, 0.045);
      disc(name === 'drum' ? milk : ink, 0, 0.34, 0, 0.57, 0.015);
      if (name === 'mug') ring(blue, 0.35, 0, 0, 0.18, 0.055, true);
      if (name === 'drum') {
        disc(yellow, 0, -0.29, 0, 0.73, 0.06);
        for (let i = 0; i < 8; i++)
          disc(
            yellow,
            0.341 * Math.cos((i * Math.PI) / 4),
            0,
            0.341 * Math.sin((i * Math.PI) / 4),
            0.04,
            0.59,
          );
      }
      break;
    case 'duck':
    case 'bear':
    case 'robot': {
      const c = name === 'duck' ? yellow : name === 'bear' ? brown : teal;
      oval(c, 0, 0, 0, 0.8, 0.73, 0.77);
      if (name === 'robot') {
        box(c, 0, 0.45, 0, 0.71, 0.51, 0.55);
        disc(ink, 0, 0.775, 0, 0.04, 0.16);
        oval(red, 0, 0.864, 0, 0.136);
        box(yellow, 0, -0.024, 0.377, 0.238, 0.143, 0.04);
      } else oval(c, 0, 0.43, 0, 0.67);
      for (const i of pair) {
        oval(ink, i * 0.135, 0.5, 0.29, 0.09);
        oval(c, i * 0.35, 0, 0.06, 0.27, 0.35, 0.35);
        if (name === 'bear') oval(c, i * 0.23, 0.69, 0, 0.24);
      }
      if (name === 'robot') box(ink, 0, 0.366, 0.28, 0.18, 0.035, 0.025);
      else oval(name === 'duck' ? 0xff742b : milk, 0, 0.37, 0.32, 0.32, 0.14, 0.24);
      if (name === 'bear') oval(ink, 0, 0.408, 0.426, 0.104, 0.076, 0.061);
      break;
    }
    case 'plane':
      oval(yellow, 0, 0, 0, 1.24, 0.29, 0.27);
      oval(blue, -0.1, 0.12, 0, 0.36, 0.21, 0.2);
      oval(red, -0.12, 0, 0, 0.36, 0.085, 1.38);
      oval(red, 0.45, 0.025, 0, 0.21, 0.063, 0.6);
      oval(red, 0.46, 0.12, 0, 0.21, 0.36, 0.07);
      oval(ink, -0.605, 0, 0, 0.06, 0.51, 0.08);
      oval(milk, -0.64, 0, 0, 0.1);
      break;
    case 'train':
      box(ink, 0, -0.04, 0, 1, 0.12, 0.47);
      disc(teal, -0.19, 0.145, 0, 0.37, 0.58, Math.PI / 2);
      disc(yellow, -0.49, 0.145, 0, 0.31, 0.05, Math.PI / 2);
      disc(ink, -0.32, 0.38, 0, 0.128, 0.25);
      disc(red, -0.32, 0.51, 0, 0.21, 0.065);
      box(red, 0.279, 0.245, 0, 0.38, 0.53, 0.41);
      box(milk, 0.279, 0.34, 0, 0.23, 0.191, 0.425);
      box(yellow, 0.275, 0.54, 0, 0.47, 0.08, 0.5);
      for (const i of pair)
        for (const x of [-0.33, 0, 0.33]) {
          oval(red, x, -0.11, i * 0.227, 0.285, 0.285, 0.105);
          oval(yellow, x, -0.11, i * 0.275, 0.119, 0.119, 0.04);
        }
      break;
    case 'car':
      box(red, 0, 0, 0, 1, 0.23, 0.48);
      box(blue, 0.06, 0.18, 0, 0.5, 0.22, 0.4);
      box(red, 0.06, 0.3, 0, 0.55, 0.056, 0.445);
      box(red, 0.06, 0.18, 0, 0.047, 0.24, 0.416);
      for (const i of pair) {
        box(yellow, -0.5, 0.03, i * 0.15, 0.04, 0.088, 0.12);
        for (const j of pair) {
          oval(ink, i * 0.31, -0.12, j * 0.23, 0.28, 0.28, 0.14);
          oval(milk, i * 0.31, -0.12, j * 0.295, 0.14, 0.14, 0.04);
        }
      }
      break;
    case 'chair':
    case 'stool':
      disc(teal, 0, 0, 0, 0.72, 0.12);
      for (const i of pair) for (const j of pair) box(brown, i * 0.22, -0.3, j * 0.22, 0.08, 0.6, 0.08);
      if (name === 'chair') box(teal, 0, 0.34, -0.32, 0.67, 0.75, 0.09);
      break;
    case 'book':
      box(milk, 0.028, 0, 0, 0.88, 0.183, 0.643);
      for (const side of pair) {
        pad(red, [[-0.447, -0.333], [0.466, -0.333], [0.466, 0.333], [-0.447, 0.333]],
          side * 0.111 - 0.012, 0.024);
        box(0xe7bc83, 0.03, side * 0.032, 0, 0.88, 0.009, 0.647);
      }
      put(new T.CylinderGeometry(0.141, 0.141, 0.715, 20).rotateX(Math.PI / 2).scale(0.69, 1, 1),
        0xa82051, -0.412, 0, 0);
      for (const side of pair) box(yellow, -0.414, 0, side * 0.244, 0.19, 0.291, 0.037);
      box(yellow, 0.093, 0.143, -0.064, 0.527, 0.012, 0.268);
      box(milk, 0.093, 0.15, -0.064, 0.48, 0.009, 0.221);
      box(0xa82051, 0.093, 0.156, -0.099, 0.326, 0.007, 0.036);
      box(red, 0.093, 0.156, -0.024, 0.196, 0.007, 0.022);
      box(teal, 0.264, 0.049, 0.372, 0.119, 0.027, 0.208);
      break;
    case 'box':
    case 'brick': {
      const h = 0.53;
      box(0xe29a53, 0, 0, 0, 0.94, h, 0.65);
      for (const i of pair) box(teal, 0, (i * h) / 2, 0, 1, 0.06, 0.7);
      if (name === 'brick') for (const i of pair) disc(teal, 0.23 * i, 0.34, 0, 0.25, 0.12);
      break;
    }
    case 'camera':
    case 'speaker':
      box(name === 'camera' ? ink : blue, 0, 0, 0, 1, 0.72, 0.49);
      ring(milk, 0, 0, 0.25, 0.23, 0.05, true);
      oval(ink, 0, 0, 0.24, 0.4, 0.4, 0.17);
      if (name === 'camera') {
        box(yellow, -0.29, 0.4, 0, 0.19, 0.095, 0.16);
        box(milk, 0.27, 0.25, 0.25, 0.245, 0.13, 0.025);
        oval(blue, 0, 0, 0.31, 0.246, 0.246, 0.081);
      } else {
        box(blue, 0, 0.518, 0, 1, 0.316, 0.49);
        oval(ink, 0, 0.479, 0.244, 0.263, 0.263, 0.09);
        for (const i of pair) oval(yellow, i * 0.35, 0.48, 0.25, 0.081);
      }
      break;
    case 'guitar': {
      const body = new T.Shape();
      body.moveTo(0, -0.42);
      for (const side of pair) {
        const half = new T.Shape();
        half.moveTo(0, -0.42);
        half.bezierCurveTo(0.39, -0.42, 0.554, -0.1, 0.309, 0.137);
        half.bezierCurveTo(0.145, 0.298, 0.37, 0.35, 0.316, 0.532);
        half.bezierCurveTo(0.28, 0.672, 0.146, 0.697, 0, 0.697);
        const points = half.getPoints(7);
        if (side > 0) points.reverse();
        for (const point of points.slice(1)) body.lineTo(side * point.x, point.y);
      }
      const shell = new T.ExtrudeGeometry(body, {
        depth: 0.216, bevelSegments: 1, bevelSize: 0.023, bevelThickness: 0.022,
      });
      put(shell, 0xb44928, 0, 0, -0.119);
      put(new T.ShapeGeometry(body), 0xffad32, 0, 0, 0.12);
      put(new T.CircleGeometry(0.155, 24), brown, 0, 0.246, 0.123);
      put(new T.CircleGeometry(0.137, 24), milk, 0, 0.246, 0.125);
      put(new T.CircleGeometry(0.116, 24), 0x421f32, 0, 0.246, 0.127);
      box(0x643044, 0, 0.926, 0.078, 0.156, 1, 0.126);
      for (let i = 0; i < 8; i++) box(0xd98b58, 0, 0.49 + 0.114 * i, 0.143, 0.155, 0.014, 0.011);
      box(0xb44928, 0, 1.53, 0.073, 0.214, 0.326, 0.135);
      box(yellow, 0, 1.46, 0.15, 0.15, 0.032, 0.044);
      box(milk, 0, 1.369, 0.145, 0.174, 0.041, 0.029);
      box(0x643044, 0, -0.104, 0.142, 0.351, 0.087, 0.048);
      box(milk, 0, -0.084, 0.169, 0.228, 0.024, 0.018);
      for (const side of pair) {
        for (let i = 0; i < 3; i++) {
          oval(yellow, side * 0.133, 1.436 + 0.098 * i, 0.074, 0.107, 0.071, 0.074);
          box(milk, side * (0.011 + i * 0.022), 0.686, 0.163, 0.009, 1.546, 0.01);
        }
      }
      break;
    }
    case 'headphones':
      ring(ink, 0, 0, 0, 0.38, 0.055, true);
      for (const i of pair) oval(blue, i * 0.33, -0.16, 0, 0.22, 0.36, 0.38);
      break;
    case 'dice':
      box(milk, 0, 0, 0, 1, 1, 1);
      oval(ink, 0.5, 0, 0, 0.04, 0.19, 0.19);
      for (const i of [-1, 0, 1]) {
        disc(ink, i * 0.27, 0.5, i * 0.27, 0.16, 0.02);
        if (i) oval(red, i * 0.25, i * 0.25, 0.5, 0.18, 0.18, 0.04);
      }
      break;
    case 'block':
      box(teal, 0, 0, 0, 1, 1, 1);
      for (const i of pair) box(milk, 0.14 * i, 0, 0.5, 0.09, 0.74, 0.04 + i * 0.004, i * 0.35);
      box(milk, 0, -0.06, 0.5, 0.33, 0.08, 0.05);
      break;
    case 'sock':
      pad(
        milk,
        [
          [-0.18, -0.79],
          [0.16, -0.79],
          [0.16, 0.07],
          [0.48, 0.19],
          [0.53, 0.29],
          [0.5, 0.4],
          [0.42, 0.47],
          [-0.04, 0.36],
          [-0.16, 0.29],
          [-0.2, 0.16],
        ],
        0,
        0.07,
      );
      pad(
        0xf45b65,
        [
          [0.36, 0.144],
          [0.48, 0.19],
          [0.54, 0.29],
          [0.51, 0.4],
          [0.42, 0.48],
          [0.29, 0.44],
        ],
        -0.006,
        0.082,
      );
      pad(
        teal,
        [
          [-0.2, 0.145],
          [-0.09, 0.17],
          [-0.026, 0.26],
          [-0.04, 0.364],
          [-0.164, 0.294],
        ],
        -0.006,
        0.082,
      );
      box(teal, -0.01, 0.035, -0.75, 0.43, 0.15, 0.13);
      for (const z of [-0.608, -0.51]) box(red, -0.01, 0.035, z, 0.398, 0.12, 0.047);
      break;
    case 'slipper': {
      const sole = [
        [-0.19, -0.43],
        [-0.11, -0.5],
        [0.11, -0.5],
        [0.19, -0.43],
        [0.25, 0.23],
        [0.22, 0.39],
        [0.13, 0.47],
        [0, 0.49],
        [-0.13, 0.47],
        [-0.22, 0.39],
        [-0.25, 0.23],
      ];
      pad(0x6844ac, sole, 0, 0.055);
      pad(0xb298ff, sole, 0.07, 0.05);
      oval(0x623fa6, 0, 0.123, -0.213, 0.362, 0.047, 0.48);
      oval(0xff91bb, 0, 0.194, 0.216, 0.58, 0.445, 0.59);
      for (const i of pair) {
        oval(milk, i * 0.11, 0.384, 0.123, 0.138, 0.294, 0.12);
        oval(pink, i * 0.11, 0.405, 0.163, 0.068, 0.19, 0.06);
        oval(ink, i * 0.106, 0.326, 0.38, 0.057);
      }
      oval(milk, 0, 0.273, 0.48, 0.17, 0.095, 0.055);
      oval(0xbb3267, 0, 0.31, 0.49, 0.064, 0.045, 0.038);
      break;
    }
    case 'bead':
      ring(0x9464ef, 0, 0, 0, 0.31, 0.194);
      break;
    case 'crumb':
      oval(0xd58a31, 0, 0, 0, 0.83, 0.55, 0.67);
      oval(yellow, -0.14, 0.099, -0.04, 0.63, 0.5, 0.52);
      oval(0xffcf68, 0.21, 0.09, 0.14, 0.44, 0.35, 0.44);
      break;
    case 'ball':
      oval(pink, 0, 0, 0, 1);
      ring(milk, 0, 0, 0, 0.46, 0.06);
      ring(yellow, 0, 0, 0, 0.46, 0.052, true);
      break;
    default:
      throw new Error('Unknown model ' + name);
  }
  const mesh = finish();
  const geo = mesh.geometry;
  geo.computeBoundingBox();
  const size = geo.boundingBox.getSize(new T.Vector3());
  const scale = 1 / Math.max(size.x, size.y, size.z);
  geo
    .center()
    .translate(0, size.y / 2, 0)
    .scale(scale, scale, scale);
  return mesh;
}
