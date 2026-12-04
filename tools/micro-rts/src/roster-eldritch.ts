import type { AnimTag, MaterialId, RigPart, UnitRigSpec } from './voxel-baker.ts';

type Point = readonly [number, number, number];

function oval(mat: MaterialId, [x, y, z]: Point, [rx, ry, rz]: Point, anim?: AnimTag): RigPart {
  return { kind: 'ellipsoid', mat, x, y, z, rx, ry, rz, anim, glow: mat === 'cyan' || mat === 'muzzle' };
}

function limb(mat: MaterialId, a: Point, b: Point, ra: number, rb: number, anim?: AnimTag): RigPart {
  return { kind: 'seg', mat, a, b, ra, rb, anim };
}

function skull(x: number, z: number): RigPart[] {
  return [
    oval('bone', [x, 0, z], [1.6, 1.8, 1.6]),
    ...[-1, 1].map(side => oval('cyan', [x + 1.2, side, z], [0.55, 0.55, 0.55])),
    limb('bone', [x + 1, 0, z], [x + 1.1, 0, z - 1.6], 1, 0.65),
  ];
}

function legPair(x: number, width: number, height: number, gait: readonly [AnimTag, AnimTag]): RigPart[] {
  return [-1, 1].flatMap((side, i) => {
    const knee: Point = [x - 1, side * width, height * 0.65];
    return [
      limb('flesh', [x, side, height], knee, height * 0.38, height * 0.25, gait[i]),
      limb('bone', knee, [x + 0.8, side * (width + 0.6), 0], height * 0.25, 0.4, gait[i]),
    ];
  });
}

function ribs(x: number, z: number, width: number): RigPart[] {
  return [-1, 1].flatMap(side => [-1, 1].map(dx =>
    limb('bone', [x + dx, side * 0.4, z + 1], [x + dx + 0.5, side * width, z - 1], 0.8, 0.45)));
}

function flash(p: Point): RigPart {
  return oval('muzzle', p, [1.3, 0.85, 0.85], 'muzzle');
}

const shroud: RigPart[] = [-1, 1].map(side => ({
  kind: 'wing', mat: 'steel', a: [1, 0, 5], b: [-2, side * 3, 4], c: [-4, side * 4, 0], thickness: 0.8,
}));

export const ELDRITCH_RIGS: readonly UnitRigSpec[] = [
  {
    id: 'E01', name: 'Thrall Husk', role: 'Swarm Undead', faction: 'eldritch', layer: 'ground', coreW: 12, coreH: 11,
    parts: [
      ...legPair(-1, 1.4, 2.6, ['legFL', 'legFR']),
      oval('flesh', [-0.6, 0, 3.8], [1.8, 2, 2]), ...ribs(-1, 4, 1.9), ...skull(1, 5.8),
      ...[-1, 1].map(side => limb('flesh', [0, side * 1.5, 4.6], [4, side * 2.6, 2], 1, 0.5, side < 0 ? 'swingL' : 'swingR')),
    ],
  },
  {
    id: 'E02', name: 'Rift Crawler', role: 'Ambush Pack', faction: 'eldritch', layer: 'ground', coreW: 13, coreH: 10,
    parts: [
      ...legPair(-2.7, 3.1, 2.3, ['legBL', 'legBR']), ...legPair(0, 4.1, 2.6, ['legML', 'legMR']),
      ...legPair(2.5, 3.1, 2.3, ['legFL', 'legFR']),
      oval('flesh', [-1, 0, 2.8], [3.5, 2.1, 1.5]), ...ribs(-1, 3.5, 2),
      oval('cyan', [3, 0, 2.6], [1.5, 1.6, 1]),
      ...[-1, 1].map(side => limb('bone', [2, side * 1.6, 3], [5, side, 2], 0.8, 0.4, 'slam')),
    ],
  },
  {
    id: 'E03', name: 'Bone Revenant', role: 'Undead Trooper', faction: 'eldritch', layer: 'ground', coreW: 13, coreH: 12,
    parts: [
      ...legPair(-0.6, 1.5, 3.3, ['legFL', 'legFR']), oval('steel', [0, 0, 4.6], [2, 2.4, 2.3]),
      ...ribs(0, 5, 2.2), oval('steel', [-0.8, 0, 7.1], [2, 2, 1.8]), ...skull(0.8, 6.7),
      limb('bone', [-1, 2.1, 4.5], [4, 2.1, 4.5], 1, 0.7, 'recoil'),
      limb('cyan', [3.5, 2.1, 4.5], [5.3, 2.1, 4.5], 0.7, 0.4, 'recoil'), flash([5.7, 2.1, 4.5]),
    ],
  },
  {
    id: 'E04', name: 'Plague Acolyte', role: 'Cultist Caster', faction: 'eldritch', layer: 'ground', coreW: 13, coreH: 12,
    parts: [
      limb('team', [-1.8, 0, 1.8], [-1.2, 0, 5], 1.5, 1.1),
      limb('steel', [-0.8, 0, 1], [0, 0, 6], 2.9, 1.5),
      oval('steel', [0, 0, 7], [2, 2.1, 2]), oval('cyan', [1.7, 0, 6.8], [0.5, 1.1, 0.55]),
      limb('team', [0, 1, 5], [2, 3, 5], 1.3, 0.8),
      limb('bone', [2, 3.8, 0.6], [2, 3.8, 6.8], 0.6, 0.65),
      oval('team', [2, 3.8, 7.3], [1.55, 1.55, 1.4]), flash([2.8, 3.8, 7.3]),
    ],
  },
  {
    id: 'E05', name: 'Void Wraith', role: 'Phase Flanker', faction: 'eldritch', layer: 'air', coreW: 14, coreH: 14,
    parts: [
      ...shroud, limb('steel', [-4, 0, 0], [0, 0, 4.3], 0.55, 2.5), ...skull(1.1, 5.2),
      ...[-1, 1].map(side => limb('bone', [0.8, side, 5.8], [-1.2, side * 2.8, 7.4], 0.8, 0.35)),
      limb('team', [-2, 1, 2], [-5.5, 1.6, 0.3], 0.85, 0.45, 'tail'),
    ],
  },
  {
    id: 'E06', name: 'Ossuary Lich', role: 'Necromancer Support', faction: 'eldritch', layer: 'air', coreW: 15, coreH: 15,
    baseOffsetY: 4,
    parts: [
      { kind: 'ring', x: -1, y: 0, z: 5.7, vertical: true, r: 4.1, tube: 0.65, mat: 'team' },
      limb('steel', [-1, 0, 0.7], [0, 0, 5.3], 1, 2), ...ribs(0, 4.8, 1.8), ...skull(0.8, 6.8),
      ...[-1, 1].map(side => oval('gold', [1.3, side * 4.4, 4], [1.2, 1.2, 1.3], 'bob')),
      flash([2.2, 4.4, 4]),
    ],
  },
  {
    id: 'E07', name: 'Flesh-Gaze Abomination', role: 'Heavy Siege Hulk', faction: 'eldritch', layer: 'ground',
    coreW: 18, coreH: 18, twoLayer: true, turretPivot: [0, 0, 5],
    parts: [
      ...legPair(-3, 4.2, 4.6, ['legBL', 'legBR']), ...legPair(3, 4.2, 4.6, ['legFL', 'legFR']),
      oval('flesh', [0, 0, 4.5], [5.1, 3.4, 2.8]), ...ribs(-2, 5.6, 3.5), ...ribs(1.7, 5.6, 3.5),
    ],
    turretParts: [
      oval('chitin', [0, 0, 2.4], [2.8, 3.2, 2.6]),
      ...[-1, 0, 1].flatMap(i => [
        limb('flesh', [1, i, 2.5], [3.4, i * 3, 3.5 - Math.abs(i)], 1.2, 0.9),
        oval('cyan', [3.6, i * 3, 3.5 - Math.abs(i)], [0.8, 1.2, 1.1]),
      ]), flash([4.7, 0, 3.5]),
    ],
  },
  {
    id: 'E08', name: 'Dread Behemoth', role: 'Eldritch Boss', faction: 'eldritch', layer: 'ground',
    coreW: 22, coreH: 20, twoLayer: true, turretPivot: [0, 0, 7.6],
    parts: [
      ...legPair(2.1, 5.3, 7, ['legFL', 'legFR']),
      limb('bone', [-1, 0, 7], [-6.6, 0, 0.4], 2.5, 0.9, 'legBL'),
      oval('steel', [0, 0, 7.4], [4.4, 3.8, 3.5]), ...ribs(-2, 8.4, 4), ...ribs(1, 8.4, 4),
    ],
    turretParts: [
      oval('steel', [-0.5, 0, 2.8], [3.4, 3.4, 2.8]),
      ...[-1, 1].map(side => limb('bone', [0, side * 2, 3.6], [-2.3, side * 3.3, 6], 1.1, 0.45)),
      limb('team', [0, 0, 2.8], [5.4, 0, 2.8], 2.1, 1.55, 'recoil'),
      oval('cyan', [5.7, 0, 2.8], [1, 1.45, 1.45], 'recoil'), flash([7.2, 0, 2.8]),
    ],
  },
];
