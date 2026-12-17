import type { AnimTag, MaterialId, RigPart, UnitRigSpec } from './voxel-baker.ts';

type Point = readonly [number, number, number];

function box(
  mat: MaterialId,
  [x, y, z]: Point,
  [sx, sy, sz]: Point,
  anim?: AnimTag,
  detail?: 'none' | 'panel' | 'rib' | 'plate',
): RigPart {
  return { kind: 'box', mat, x, y, z, sx, sy, sz, anim, detail, glow: mat === 'cyan' || mat === 'amber' || mat === 'acid' || mat === 'muzzle' };
}

function oval(
  mat: MaterialId,
  [x, y, z]: Point,
  [rx, ry, rz]: Point,
  anim?: AnimTag,
  detail?: 'none' | 'panel' | 'rib' | 'plate',
): RigPart {
  return { kind: 'ellipsoid', mat, x, y, z, rx, ry, rz, anim, detail, glow: mat === 'cyan' || mat === 'amber' || mat === 'acid' || mat === 'muzzle' };
}

function seg(mat: MaterialId, a: Point, b: Point, ra: number, rb: number, anim?: AnimTag): RigPart {
  return { kind: 'seg', mat, a, b, ra, rb, anim, glow: mat === 'cyan' || mat === 'amber' || mat === 'acid' || mat === 'muzzle' };
}

function flash(p: Point, r = 1.9): RigPart {
  return oval('muzzle', p, [r, r * 0.72, r * 0.72], 'muzzle');
}

/** Articulated tall pass-under stilt leg (hip -> outer raised knee -> planted ground foot). */
function stiltLeg(
  hip: Point,
  knee: Point,
  foot: Point,
  upperMat: MaterialId,
  lowerMat: MaterialId,
  rHip: number,
  rKnee: number,
  rFoot: number,
  anim: AnimTag,
): RigPart[] {
  return [
    seg(upperMat, hip, knee, rHip, rKnee, anim),
    oval(lowerMat, knee, [rKnee * 1.15, rKnee * 1.15, rKnee * 1.15], anim),
    seg(lowerMat, knee, foot, rKnee, rFoot, anim),
  ];
}

export const BOSS_RIGS: readonly UnitRigSpec[] = [
  // =========================================================================
  // 1. ELDRITCH / HOLLOW CHOIR — E09 Ossuary Stilter & E10 Abyssal Dredge-Mother
  // =========================================================================
  {
    id: 'E09',
    name: 'Ossuary Stilter',
    role: 'Boss Strider',
    faction: 'eldritch',
    layer: 'ground',
    coreW: 34,
    coreH: 40,
    baseOffsetY: 6,
    twoLayer: true,
    turretPivot: [0, 0, 18],
    parts: [
      // 4 towering bone-and-sinew pass-under stilt legs (wide open arch beneath!)
      ...stiltLeg([3, -3.5, 16.5], [7.5, -8.5, 13], [6.5, -9.5, 0], 'flesh', 'bone', 1.6, 1.2, 0.75, 'legFL'),
      ...stiltLeg([3, 3.5, 16.5], [7.5, 8.5, 13], [6.5, 9.5, 0], 'flesh', 'bone', 1.6, 1.2, 0.75, 'legFR'),
      ...stiltLeg([-4, -3.5, 16.5], [-8.5, -8, 12.5], [-7.5, -9, 0], 'flesh', 'bone', 1.6, 1.2, 0.75, 'legBL'),
      ...stiltLeg([-4, 3.5, 16.5], [-8.5, 8, 12.5], [-7.5, 9, 0], 'flesh', 'bone', 1.6, 1.2, 0.75, 'legBR'),
      // Ribcage pelvis arch
      oval('steel', [0, 0, 17], [5.8, 4.6, 3.2], 'none', 'rib'),
      ...[-1, 1].flatMap((side) =>
        [-2.5, 0.5, 3].map((dx) =>
          seg('bone', [dx, side * 1.2, 18.2], [dx + 0.5, side * 5.2, 14.5], 1.0, 0.55),
        ),
      ),
      // Hanging cyan Rift-Lantern weakpoint suspended beneath the ribcage!
      seg('steel', [0, 0, 14.5], [0, 0, 11.2], 0.65, 0.65, 'bob'),
      oval('cyan', [0, 0, 10], [2.4, 2.4, 2.8], 'bob'),
      { kind: 'ring', x: 0, y: 0, z: 10, r: 3.1, tube: 0.55, mat: 'bone', anim: 'bob' },
    ],
    turretParts: [
      // Towering gothic cathedral skull belfry + dual bone spires + void-beam crown!
      oval('steel', [-0.6, 0, 4.2], [4.8, 4.4, 4.4], 'none', 'plate'),
      // Sculpted giant skull prow
      oval('bone', [3.2, 0, 4.2], [2.8, 3.0, 3.2]),
      seg('bone', [4.5, 0, 3.2], [4.8, 0, 0.8], 1.5, 0.9),
      // Twin blazing cyan void eyes + central rift-gaze emitter
      oval('cyan', [5.2, -1.3, 4.8], [0.95, 0.85, 0.9]),
      oval('cyan', [5.2, 1.3, 4.8], [0.95, 0.85, 0.9]),
      oval('cyan', [5.8, 0, 3.6], [1.2, 1.3, 1.3], 'recoil'),
      flash([7.8, 0, 3.6], 2.2),
      // Twin cathedral rib-spires rising from crown
      ...[-1, 1].map((side) => seg('bone', [-1.8, side * 2.6, 6.2], [-3.8, side * 4.4, 13.5], 1.35, 0.55)),
      seg('team', [-2.2, 0, 6.5], [-3.2, 0, 12.2], 1.5, 0.7),
      { kind: 'ring', x: -2.6, y: 0, z: 10.2, vertical: true, r: 3.6, tube: 0.65, mat: 'team' },
    ],
  },
  {
    id: 'E10',
    name: 'Abyssal Dredge-Mother',
    role: 'Boss Siege Crawler',
    faction: 'eldritch',
    layer: 'ground',
    coreW: 38,
    coreH: 34,
    baseOffsetY: 6,
    twoLayer: true,
    turretPivot: [-1, 0, 11],
    parts: [
      // 6 gnarled spider-rib siege legs (wide arched stance)
      ...stiltLeg([5, -4.5, 9], [10.5, -9, 7.5], [9.5, -11, 0], 'flesh', 'bone', 1.7, 1.25, 0.8, 'legFL'),
      ...stiltLeg([5, 4.5, 9], [10.5, 9, 7.5], [9.5, 11, 0], 'flesh', 'bone', 1.7, 1.25, 0.8, 'legFR'),
      ...stiltLeg([0, -5.5, 9.5], [0, -11.5, 8], [0, -12.5, 0], 'flesh', 'bone', 1.8, 1.3, 0.85, 'legML'),
      ...stiltLeg([0, 5.5, 9.5], [0, 11.5, 8], [0, 12.5, 0], 'flesh', 'bone', 1.8, 1.3, 0.85, 'legMR'),
      ...stiltLeg([-5.5, -4.5, 9], [-11, -8.5, 7], [-10, -10.5, 0], 'flesh', 'bone', 1.7, 1.25, 0.8, 'legBL'),
      ...stiltLeg([-5.5, 4.5, 9], [-11, 8.5, 7], [-10, 10.5, 0], 'flesh', 'bone', 1.7, 1.25, 0.8, 'legBR'),
      // Heavy armored marrow-hull + exposed glowing cyan rear weakpoint sac
      oval('steel', [1, 0, 9.5], [8.8, 5.8, 3.8], 'none', 'rib'),
      ...[-1, 1].flatMap((side) =>
        [-4, -0.5, 3, 6].map((dx) =>
          seg('bone', [dx, side * 1.5, 11.5], [dx + 0.5, side * 6.5, 8.2], 1.1, 0.65),
        ),
      ),
      // Rear glowing necrotic sac (flank weakpoint)
      oval('flesh', [-7.5, 0, 9.2], [3.2, 3.6, 2.8]),
      oval('cyan', [-9.4, 0, 9.4], [1.5, 2.0, 1.7]),
      // Forward bone pincer mandibles
      ...[-1, 1].map((side) => seg('bone', [7.5, side * 3, 8.8], [12.5, side * 1.8, 6.8], 1.35, 0.55, 'slam')),
    ],
    turretParts: [
      // Dorsal open vertical Rift Portal ring + bone horns + twin ash-mortar stacks!
      oval('steel', [0, 0, 2.2], [5.2, 4.8, 2.6], 'none', 'plate'),
      { kind: 'ring', x: -1.5, y: 0, z: 7.4, vertical: true, r: 5.2, tube: 1.05, mat: 'team' },
      oval('cyan', [-1.5, 0, 7.4], [1.4, 3.6, 3.6], 'bob'),
      // Flanking horn-pylons & twin forward mortar barrels
      ...[-1, 1].map((side) => seg('bone', [-1.5, side * 4.5, 4], [-3, side * 6.4, 11.5], 1.3, 0.6)),
      ...[-1, 1].map((side) => seg('steel', [2, side * 2.8, 3.2], [7.2, side * 2.8, 5.4], 1.45, 1.1, 'recoil')),
      flash([8.4, -2.8, 5.8], 1.7),
      flash([8.4, 2.8, 5.8], 1.7),
    ],
  },

  // =========================================================================
  // 2. KRAXEN — K25 Acid-Spire Strider (Bile Titan) & K26 Brood-Mother Impaler
  // =========================================================================
  {
    id: 'K25',
    name: 'Acid-Spire Strider',
    role: 'Boss Strider',
    faction: 'kraxen',
    layer: 'ground',
    coreW: 36,
    coreH: 42,
    baseOffsetY: 6,
    twoLayer: true,
    turretPivot: [4, 0, 18.5],
    parts: [
      // 4 towering razor-tipped ivory stilts (classic Bile Titan silhouette!)
      ...stiltLeg([3.5, -3.5, 17.5], [8.5, -9, 15.5], [7.5, -10.5, 0], 'chitin', 'bone', 1.65, 1.15, 0.7, 'legFL'),
      ...stiltLeg([3.5, 3.5, 17.5], [8.5, 9, 15.5], [7.5, 10.5, 0], 'chitin', 'bone', 1.65, 1.15, 0.7, 'legFR'),
      ...stiltLeg([-4.5, -3.5, 17], [-9.5, -8.5, 15], [-8.5, -10, 0], 'chitin', 'bone', 1.65, 1.15, 0.7, 'legBL'),
      ...stiltLeg([-4.5, 3.5, 17], [-9.5, 8.5, 15], [-8.5, 10, 0], 'chitin', 'bone', 1.65, 1.15, 0.7, 'legBR'),
      // Hunched armored chitin carapace + dorsal bone ridges
      oval('chitin', [-1.5, 0, 19.2], [8.4, 5.2, 4.2], 'none', 'rib'),
      ...[-5.5, -2.5, 0.5, 3].map((dx) => seg('bone', [dx, 0, 22.5], [dx - 1.8, 0, 25.5], 1.2, 0.5)),
      // Glowing bioluminescent acid-lime belly sac slung low beneath (soft weakpoint!)
      oval('flesh', [-3, 0, 15.4], [5.8, 3.8, 2.8]),
      oval('acid', [-4.2, 0, 13.8], [4.6, 3.3, 2.5], 'bob'),
    ],
    turretParts: [
      // Armored crested chitin skull + sweeping tusks + glowing acid-spew jaw
      oval('chitin', [2, 0, 2.2], [4.4, 3.6, 3.2], 'none', 'plate'),
      seg('bone', [1.5, 0, 4.5], [-2.5, 0, 7.6], 1.8, 0.7),
      ...[-1, 1].map((side) => seg('bone', [4, side * 2.2, 1.5], [8.8, side * 3.0, 0.2], 1.25, 0.45, 'slam')),
      oval('acid', [5.6, 0, 1.4], [1.9, 1.9, 1.6], 'recoil'),
      flash([7.8, 0, 1.2], 2.2),
    ],
  },
  {
    id: 'K26',
    name: 'Brood-Mother Impaler',
    role: 'Boss Siege Crab',
    faction: 'kraxen',
    layer: 'ground',
    coreW: 36,
    coreH: 32,
    baseOffsetY: 6,
    twoLayer: true,
    turretPivot: [3, 0, 10.5],
    parts: [
      // 6 heavy armored crab legs
      ...stiltLeg([5, -5, 8.5], [9.5, -9.5, 7], [8.5, -11, 0], 'chitin', 'bone', 1.8, 1.35, 0.85, 'legFL'),
      ...stiltLeg([5, 5, 8.5], [9.5, 9.5, 7], [8.5, 11, 0], 'chitin', 'bone', 1.8, 1.35, 0.85, 'legFR'),
      ...stiltLeg([0, -5.8, 9], [0, -11.5, 7.5], [0, -12.5, 0], 'chitin', 'bone', 1.9, 1.4, 0.9, 'legML'),
      ...stiltLeg([0, 5.8, 9], [0, 11.5, 7.5], [0, 12.5, 0], 'chitin', 'bone', 1.9, 1.4, 0.9, 'legMR'),
      ...stiltLeg([-5.5, -5, 8.5], [-10, -9, 7], [-9.5, -10.5, 0], 'chitin', 'bone', 1.8, 1.35, 0.85, 'legBL'),
      ...stiltLeg([-5.5, 5, 8.5], [-10, 9, 7], [-9.5, 10.5, 0], 'chitin', 'bone', 1.8, 1.35, 0.85, 'legBR'),
      // Massive spiked carapace dome + glowing ochre egg-sacs on flanks
      oval('chitin', [-1.5, 0, 10.5], [8.6, 6.4, 4.8], 'none', 'plate'),
      ...[-1, 1].map((side) => oval('ochre', [-4.2, side * 5.2, 10.2], [3.6, 2.4, 2.6], 'bob')),
      ...[-4, -1, 2].map((dx) => seg('bone', [dx, 0, 14.5], [dx - 1.4, 0, 17.5], 1.3, 0.55)),
    ],
    turretParts: [
      // Recessed soft flesh throat + massive 3-tusk armored battering brow!
      oval('flesh', [1.8, 0, 1.2], [3.4, 3.6, 2.8]),
      oval('acid', [3.6, 0, 1.0], [1.4, 1.8, 1.4]),
      // Heavy hinged bone brow shield + 3 giant ground-plunging tusks
      box('chitin', [4.5, 0, 4.2], [2.4, 8.6, 4.8], 'slam', 'plate'),
      seg('bone', [5.6, 0, 3.6], [10.8, 0, -2.5], 1.8, 0.6, 'slam'),
      ...[-1, 1].map((side) => seg('bone', [5.2, side * 3.5, 3.2], [9.6, side * 4.4, -2.0], 1.5, 0.55, 'slam')),
      flash([8.2, 0, 1.2], 2.0),
    ],
  },

  // =========================================================================
  // 3. SOLARIS — S25 Zenith Tripod & S26 Astrolabe Monolith-Walker
  // =========================================================================
  {
    id: 'S25',
    name: 'Zenith Tripod',
    role: 'Boss Strider',
    faction: 'solaris',
    layer: 'ground',
    coreW: 34,
    coreH: 42,
    baseOffsetY: 6,
    twoLayer: true,
    turretPivot: [0, 0, 20.5],
    parts: [
      // 3 ultra-tall articulated bronze-and-gold tripod stilts (War of the Worlds / HD2 Harvester!)
      ...stiltLeg([3.5, -3.2, 19.5], [7.5, -7.8, 14], [6.5, -8.8, 0], 'bronze', 'gold', 1.55, 1.15, 0.75, 'legFL'),
      ...stiltLeg([3.5, 3.2, 19.5], [7.5, 7.8, 14], [6.5, 8.8, 0], 'bronze', 'gold', 1.55, 1.15, 0.75, 'legFR'),
      ...stiltLeg([-4.2, 0, 19.5], [-9.2, 0, 14], [-8.2, 0, 0], 'bronze', 'gold', 1.65, 1.2, 0.8, 'legBL'),
      // Floating golden hip-pylon ring + glowing cyan hip core
      { kind: 'ring', x: 0, y: 0, z: 19.5, r: 4.8, tube: 0.9, mat: 'gold' },
      oval('cyan', [0, 0, 18.8], [2.4, 2.4, 2.0], 'bob'),
    ],
    turretParts: [
      // Sculpted inverted sun-gold pyramid eye + orbiting cyan prism halo + blinding focal lens!
      box('gold', [-0.5, 0, 4.4], [7.6, 7.4, 5.4], 'none', 'plate'),
      box('bronze', [-1.2, 0, 7.4], [5.4, 5.4, 2.4]),
      // Crown spire tip
      seg('gold', [-0.8, 0, 8.4], [-0.8, 0, 13.5], 2.2, 0.55),
      // Orbiting electric cyan prism halo ring
      { kind: 'ring', x: -0.5, y: 0, z: 5.2, r: 6.4, tube: 0.7, mat: 'cyan', anim: 'bob' },
      // Forward recessed thermal-sweep eye lens
      box('bronze', [3.6, 0, 4.2], [1.6, 4.4, 3.2]),
      oval('cyan', [4.5, 0, 4.2], [1.5, 2.1, 1.8], 'recoil'),
      flash([6.8, 0, 4.2], 2.3),
    ],
  },
  {
    id: 'S26',
    name: 'Astrolabe Monolith-Walker',
    role: 'Boss Orrery Titan',
    faction: 'solaris',
    layer: 'ground',
    coreW: 38,
    coreH: 38,
    baseOffsetY: 6,
    twoLayer: true,
    turretPivot: [0, 0, 18],
    parts: [
      // 4 sculpted golden obelisk-legs marching around a completely open floating sun-crystal!
      ...stiltLeg([5.5, -5.5, 16.5], [9.5, -9.5, 11], [8.5, -10.5, 0], 'gold', 'bronze', 1.85, 1.45, 1.0, 'legFL'),
      ...stiltLeg([5.5, 5.5, 16.5], [9.5, 9.5, 11], [8.5, 10.5, 0], 'gold', 'bronze', 1.85, 1.45, 1.0, 'legFR'),
      ...stiltLeg([-5.5, -5.5, 16.5], [-9.5, -9.5, 11], [-8.5, -10.5, 0], 'gold', 'bronze', 1.85, 1.45, 1.0, 'legBL'),
      ...stiltLeg([-5.5, 5.5, 16.5], [-9.5, 9.5, 11], [-8.5, 10.5, 0], 'gold', 'bronze', 1.85, 1.45, 1.0, 'legBR'),
      // Upper golden sanctuary frame connecting the 4 arches
      { kind: 'ring', x: 0, y: 0, z: 16.8, r: 7.2, tube: 1.25, mat: 'gold' },
      // Suspended levitating cyan-gold sun-core inside the hollow archway!
      oval('cyan', [0, 0, 11.5], [3.2, 3.2, 3.8], 'bob'),
      { kind: 'ring', x: 0, y: 0, z: 11.5, vertical: true, r: 4.4, tube: 0.65, mat: 'gold', anim: 'bob' },
    ],
    turretParts: [
      // Intersecting golden astrolabe rings + sun-lance prism spire!
      { kind: 'ring', x: 0, y: 0, z: 4.5, r: 6.2, tube: 0.85, mat: 'gold' },
      { kind: 'ring', x: 0, y: 0, z: 5.5, vertical: true, r: 5.8, tube: 0.8, mat: 'bronze' },
      oval('gold', [0, 0, 5.2], [3.2, 3.2, 3.4]),
      seg('gold', [0, 0, 7.2], [0, 0, 13.2], 1.8, 0.55),
      oval('cyan', [0, 0, 13.4], [1.6, 1.6, 1.6], 'recoil'),
      flash([4.8, 0, 5.2], 2.1),
    ],
  },

  // =========================================================================
  // 4. VANGUARD — V25 Aegis AT-Strider (Factory Strider) & V26 Colossus Siege-Mech
  // =========================================================================
  {
    id: 'V25',
    name: 'Aegis AT-Strider',
    role: 'Boss Command Walker',
    faction: 'vanguard',
    layer: 'ground',
    coreW: 40,
    coreH: 36,
    baseOffsetY: 6,
    twoLayer: true,
    turretPivot: [-2, 0, 17],
    parts: [
      // 4 heavy hydraulic armored quad-legs with clean underbelly drop-bay clearance
      ...stiltLeg([6.5, -5.5, 11], [9.5, -8.5, 6.5], [8.5, -9.5, 0], 'darkSteel', 'steel', 2.1, 1.65, 1.35, 'legFL'),
      ...stiltLeg([6.5, 5.5, 11], [9.5, 8.5, 6.5], [8.5, 9.5, 0], 'darkSteel', 'steel', 2.1, 1.65, 1.35, 'legFR'),
      ...stiltLeg([-6.5, -5.5, 11], [-9.5, -8.5, 6.5], [-8.5, -9.5, 0], 'darkSteel', 'steel', 2.1, 1.65, 1.35, 'legBL'),
      ...stiltLeg([-6.5, 5.5, 11], [-9.5, 8.5, 6.5], [-8.5, 9.5, 0], 'darkSteel', 'steel', 2.1, 1.65, 1.35, 'legBR'),
      // Riveted angular armored Factory-Strider hull + team stripes + glowing belly drop-bay!
      box('steel', [-0.5, 0, 13.5], [16.5, 9.4, 6.2], 'none', 'panel'),
      box('team', [-0.5, 0, 15.8], [13.5, 9.8, 1.8]),
      box('cyan', [-0.5, 0, 10.2], [7.2, 4.6, 1.2], 'bob'), // glowing underbelly drop-bay
      // Armored command head-cab + glowing amber visor + twin chin gatlings
      box('steel', [9.5, 0, 13.2], [4.8, 6.4, 5.2], 'none', 'panel'),
      box('amber', [11.8, 0, 14.0], [1.2, 4.6, 1.4]),
      ...[-1, 1].map((side) => seg('darkSteel', [10.5, side * 2.2, 10.4], [14.6, side * 2.2, 9.8], 0.9, 0.65, 'recoil')),
    ],
    turretParts: [
      // Heavy dorsal artillery siege cannon turret mounted atop the spine!
      box('steel', [-0.8, 0, 2.2], [6.8, 5.6, 3.8], 'none', 'panel'),
      box('team', [-1.8, 0, 3.8], [4.2, 4.4, 1.4]),
      seg('darkSteel', [2.2, 0, 2.5], [11.8, 0, 3.0], 1.35, 0.95, 'recoil'),
      box('steel', [9.8, 0, 2.9], [2.4, 2.4, 2.2], 'recoil'),
      flash([13.2, 0, 3.0], 2.2),
    ],
  },
  {
    id: 'V26',
    name: 'Colossus Siege-Mech',
    role: 'Boss Dreadnought',
    faction: 'vanguard',
    layer: 'ground',
    coreW: 32,
    coreH: 38,
    baseOffsetY: 6,
    twoLayer: true,
    turretPivot: [0, 0, 15.5],
    parts: [
      // 2 massive reverse-joint hydraulic bipedal legs (tight ground footprint, towering silhouette!)
      ...stiltLeg([0, -4.6, 14], [-3.8, -6.4, 8.2], [1.2, -6.8, 0], 'steel', 'darkSteel', 2.4, 1.9, 1.65, 'legFL'),
      ...stiltLeg([0, 4.6, 14], [-3.8, 6.4, 8.2], [1.2, 6.8, 0], 'steel', 'darkSteel', 2.4, 1.9, 1.65, 'legFR'),
      // Heavy armored pelvis + cobalt knee guards
      box('darkSteel', [0, 0, 14.5], [6.2, 9.8, 3.4]),
      ...[-1, 1].map((side) => box('team', [-2.2, side * 6.4, 8.6], [3.2, 2.4, 2.8], side < 0 ? 'legFL' : 'legFR')),
    ],
    turretParts: [
      // Broad slab-armored mech torso + glowing cobalt cockpit + rear amber heat-sink vent!
      box('steel', [0, 0, 4.2], [7.8, 10.6, 7.2], 'none', 'panel'),
      box('team', [0.8, 0, 7.6], [6.4, 9.4, 2.0]),
      box('cyan', [4.0, 0, 4.8], [1.2, 5.2, 2.4]), // cockpit visor
      box('amber', [-4.2, 0, 4.5], [1.4, 5.6, 4.2], 'bob'), // rear overheat vent weakpoint!
      // Twin arm rotary autocannons
      ...[-1, 1].flatMap((side) => [
        box('darkSteel', [1.8, side * 7.4, 3.4], [4.8, 3.0, 3.0]),
        seg('darkSteel', [4.2, side * 7.4, 3.4], [9.6, side * 7.4, 3.4], 1.15, 0.85, 'recoil'),
      ]),
      // Dual shoulder missile pods
      ...[-1, 1].map((side) => box('team', [-0.6, side * 6.6, 9.2], [4.6, 3.4, 3.4], 'none', 'panel')),
      flash([10.8, -7.4, 3.4], 1.8),
      flash([10.8, 7.4, 3.4], 1.8),
    ],
  },
];
