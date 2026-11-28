/**
 * 5 Unique Hero Commanders — One Bespoke 3D-Rigged 8-Way Hero per Faction:
 *  - HV1: Vanguard Marshal       (vanguard) — Winged crest helm, cobalt command cape, orbital-beacon dish, pulse carbine
 *  - HS1: Solaris Archon-Templar (solaris)  — Sun-gold armor, floating solar halo, twin cyan psi-wings & dual psi-lances
 *  - HK1: Kraxen Brood-Alpha     (kraxen)   — Horned dorsal spines, bone mantis scythes, lashing spiked tail, acid-maw
 *  - HN1: Frontier Iron-Warden   (neutral)  — 2-Layer split heavy forge-mech walker + 360° independent autocannon/missile turret
 *  - HE1: Hollow Rift-Exorcist   (eldritch) — Tattered void mantle, horned skull-mask, fractured violet halo, void-reaper scythe
 */

import type { AnimTag, MaterialId, RigPart, UnitRigSpec } from './voxel-baker.ts';

type Pt = readonly [number, number, number];

function seg(mat: MaterialId, a: Pt, b: Pt, ra: number, rb = ra, anim?: AnimTag): RigPart {
  return { kind: 'seg', mat, a, b, ra, rb, anim };
}

function orb(mat: MaterialId, [x, y, z]: Pt, [rx, ry, rz]: Pt, anim?: AnimTag, glow?: boolean): RigPart {
  return { kind: 'ellipsoid', mat, x, y, z, rx, ry, rz, anim, glow: glow ?? (mat === 'muzzle') };
}

function box(mat: MaterialId, [x, y, z]: Pt, [sx, sy, sz]: Pt, anim?: AnimTag, glow?: boolean): RigPart {
  return { kind: 'box', mat, x, y, z, sx, sy, sz, anim, glow };
}

export const HERO_RIGS: readonly UnitRigSpec[] = [
  // =========================================================================
  // HV1: VANGUARD MARSHAL — Heroic Colonial Command Armor + Cape + Beacon Dish
  // =========================================================================
  {
    id: 'HV1',
    name: 'Vanguard Marshal',
    faction: 'vanguard',
    role: 'Hero Commander',
    layer: 'ground',
    coreW: 16,
    coreH: 16,
    parts: [
      // Heavy braced marine greaves & armored boots
      seg('darkSteel', [0.2, -1.9, 3.8], [0.6, -2.0, 0.4], 0.95, 0.9, 'legFL'),
      box('steel', [0.9, -2.0, 0.6], [2.1, 1.5, 1.1], 'legFL'),
      seg('darkSteel', [-0.2, 1.9, 3.8], [-0.4, 2.0, 0.4], 0.95, 0.9, 'legFR'),
      box('steel', [0.1, 2.0, 0.6], [2.1, 1.5, 1.1], 'legFR'),
      // Tactical waist & reinforced chestplate
      box('darkSteel', [0, 0, 4.1], [3.0, 4.0, 1.1]),
      box('team', [0.1, 0, 6.0], [3.6, 4.4, 3.0], 'none', false),
      box('amber', [1.8, 0, 6.2], [0.7, 1.8, 1.0], 'none', true), // Chest command insignia
      // Oversized heroic shoulder pauldrons with silver trim
      orb('steel', [0, -2.9, 7.0], [1.7, 1.4, 1.4]),
      orb('team', [0, -3.2, 7.5], [1.2, 1.0, 0.8]),
      orb('steel', [0, 2.9, 7.0], [1.7, 1.4, 1.4]),
      orb('team', [0, 3.2, 7.5], [1.2, 1.0, 0.8]),
      // Flowing twin-panel cobalt command cape sweeping backward
      { kind: 'wing', mat: 'team', a: [-1.4, -2.2, 7.4], b: [-4.6, -2.8, 3.2], c: [-5.2, 0, 1.1], thickness: 0.7, anim: 'tail' },
      { kind: 'wing', mat: 'team', a: [-1.4, 2.2, 7.4], b: [-4.6, 2.8, 3.2], c: [-5.2, 0, 1.1], thickness: 0.7, anim: 'tail' },
      // Backpack orbital-uplink comms mast with glowing amber beacon tip
      box('darkSteel', [-2.2, 0, 6.4], [1.6, 3.0, 2.8]),
      seg('steel', [-2.5, -1.2, 7.6], [-2.9, -1.4, 11.4], 0.45, 0.35),
      orb('amber', [-2.9, -1.4, 11.7], [0.85, 0.85, 0.85], 'bob', true),
      // Commander helmet with tall twin-finned golden crest & wrap-around visor
      orb('steel', [0.2, 0, 8.9], [1.9, 1.9, 1.65]),
      box('amber', [1.7, 0, 8.9], [1.0, 2.3, 1.0], 'none', true),
      seg('amber', [0.8, 0, 10.4], [-1.4, 0, 11.4], 0.65, 0.45, 'none'),
      // Heavy twin-rail orbital carbine (right arm) + glowing cyan wrist stratagem holo-pad (left arm)
      seg('team', [0.4, -2.6, 5.8], [3.2, -2.2, 5.4], 0.85, 0.7),
      orb('cyan', [3.6, -2.2, 5.6], [0.9, 0.9, 0.7], 'bob', true),
      seg('darkSteel', [0.6, 2.7, 5.8], [5.8, 2.2, 5.8], 0.95, 0.75, 'recoil'),
      seg('steel', [2.2, 2.2, 6.4], [5.4, 2.2, 6.4], 0.55, 0.45, 'recoil'),
      orb('muzzle', [6.7, 2.2, 5.8], [1.5, 1.0, 1.0], 'muzzle', true),
    ],
  },

  // =========================================================================
  // HS1: SOLARIS ARCHON-TEMPLAR — Sun-Gold Halo, Twin Cyan Psi-Wings & Dual Lances
  // =========================================================================
  {
    id: 'HS1',
    name: 'Solaris Archon',
    faction: 'solaris',
    role: 'Hero Commander',
    layer: 'ground',
    coreW: 16,
    coreH: 16,
    baseOffsetY: 3,
    parts: [
      // Hovering pleated sun-gold robe-skirt & luminous cyan levitation base
      orb('cyan', [0, 0, 1.2], [2.4, 2.4, 0.8], 'bob', true),
      seg('bronze', [-0.4, 0, 1.5], [0, 0, 5.2], 2.5, 1.8, 'bob'),
      { kind: 'wing', mat: 'team', a: [0.6, -1.6, 5.2], b: [-1.4, -2.5, 1.6], c: [1.2, 0, 1.4], thickness: 0.65, anim: 'bob' },
      { kind: 'wing', mat: 'team', a: [0.6, 1.6, 5.2], b: [-1.4, 2.5, 1.6], c: [1.2, 0, 1.4], thickness: 0.65, anim: 'bob' },
      // Sculpted golden templar cuirass + broad flared crescent pauldrons
      box('gold', [0.2, 0, 6.2], [3.2, 4.0, 2.8], 'bob'),
      orb('cyan', [1.7, 0, 6.4], [0.7, 1.2, 1.0], 'bob', true),
      seg('gold', [0, -2.2, 7.2], [-0.4, -4.2, 8.6], 1.2, 0.65, 'bob'),
      seg('gold', [0, 2.2, 7.2], [-0.4, 4.2, 8.6], 1.2, 0.65, 'bob'),
      // Radiant twin plasma wing-plumes fanning behind shoulders
      { kind: 'wing', mat: 'cyan', a: [-1.2, -1.6, 7.2], b: [-4.8, -5.0, 10.6], c: [-4.6, -2.4, 5.0], thickness: 0.6, anim: 'wingL', glow: true },
      { kind: 'wing', mat: 'cyan', a: [-1.2, 1.6, 7.2], b: [-4.8, 5.0, 10.6], c: [-4.6, 2.4, 5.0], thickness: 0.6, anim: 'wingR', glow: true },
      // Floating vertical golden solar halo ring behind helmet
      { kind: 'ring', x: -1.3, y: 0, z: 9.6, vertical: true, r: 3.1, tube: 0.55, mat: 'gold', anim: 'bob' },
      // Tall crested solar crown helm + glowing cyan eyes
      orb('gold', [0.3, 0, 9.2], [1.7, 1.65, 1.9], 'bob'),
      box('cyan', [1.7, 0, 9.2], [0.7, 1.8, 0.7], 'bob', true),
      // Dual blazing electric-cyan psi-lances extending forward from gauntlets
      seg('gold', [0.6, -2.6, 5.8], [3.0, -3.1, 5.6], 0.85, 0.7, 'swingL'),
      seg('cyan', [3.0, -3.1, 5.6], [6.8, -2.4, 6.0], 0.85, 0.3, 'swingL'),
      seg('gold', [0.6, 2.6, 5.8], [3.0, 3.1, 5.6], 0.85, 0.7, 'swingR'),
      seg('cyan', [3.0, 3.1, 5.6], [6.8, 2.4, 6.0], 0.85, 0.3, 'swingR'),
      orb('muzzle', [7.1, 0, 6.0], [1.6, 1.2, 1.1], 'muzzle', true),
    ],
  },

  // =========================================================================
  // HK1: KRAXEN BROOD-ALPHA — Horned Apex Champion, Dorsal Spines & Bone Scythes
  // =========================================================================
  {
    id: 'HK1',
    name: 'Kraxen Brood-Alpha',
    faction: 'kraxen',
    role: 'Hero Commander',
    layer: 'ground',
    coreW: 17,
    coreH: 16,
    parts: [
      // Powerful digitigrade raptor legs
      seg('flesh', [-0.6, -2.4, 4.0], [-2.2, -2.8, 2.1], 1.1, 0.8, 'legFL'),
      seg('chitin', [-2.2, -2.8, 2.1], [0.4, -2.8, 0.4], 0.8, 0.65, 'legFL'),
      seg('flesh', [-0.6, 2.4, 4.0], [-2.2, 2.8, 2.1], 1.1, 0.8, 'legFR'),
      seg('chitin', [-2.2, 2.8, 2.1], [0.4, 2.8, 0.4], 0.8, 0.65, 'legFR'),
      // Whipping armored bone-tipped tail
      seg('team', [-2.2, 0, 4.0], [-5.4, 0, 2.8], 1.35, 0.75, 'tail'),
      seg('bone', [-5.4, 0, 2.8], [-7.2, 0, 4.2], 0.75, 0.3, 'tail'),
      // Broad hunched vivid-magenta carapace torso + glowing acid-lime venom sacs
      orb('team', [0.2, 0, 5.8], [3.4, 3.2, 2.5], 'meleeBody'),
      orb('acid', [-1.4, -1.9, 6.8], [1.1, 1.0, 1.0], 'bob', true),
      orb('acid', [-1.4, 1.9, 6.8], [1.1, 1.0, 1.0], 'bob', true),
      // Towering swept-back dorsal bone crown spines (unmistakable alpha crest!)
      seg('bone', [0.4, 0, 7.8], [-2.4, 0, 11.4], 0.95, 0.35),
      seg('bone', [0.2, -1.8, 7.6], [-2.2, -3.6, 10.6], 0.85, 0.35),
      seg('bone', [0.2, 1.8, 7.6], [-2.2, 3.6, 10.6], 0.85, 0.35),
      // Armored alpha horned skull + bright lime predator eyes
      orb('team', [2.8, 0, 7.2], [2.2, 2.0, 1.7], 'meleeBody'),
      orb('acid', [4.2, -1.0, 7.4], [0.6, 0.6, 0.55], 'meleeBody', true),
      orb('acid', [4.2, 1.0, 7.4], [0.6, 0.6, 0.55], 'meleeBody', true),
      seg('bone', [3.2, -1.4, 8.2], [1.4, -2.6, 10.2], 0.65, 0.25),
      seg('bone', [3.2, 1.4, 8.2], [1.4, 2.6, 10.2], 0.65, 0.25),
      // Massive twin curved ivory mantis scythe-blades
      seg('chitin', [1.2, -3.0, 5.8], [4.0, -4.2, 6.4], 1.1, 0.8, 'swingL'),
      seg('bone', [4.0, -4.2, 6.4], [7.2, -2.2, 3.8], 1.05, 0.35, 'swingL'),
      seg('chitin', [1.2, 3.0, 5.8], [4.0, 4.2, 6.4], 1.1, 0.8, 'swingR'),
      seg('bone', [4.0, 4.2, 6.4], [7.2, 2.2, 3.8], 1.05, 0.35, 'swingR'),
      // Acid-bio plasma burst at maw
      orb('muzzle', [5.8, 0, 6.8], [1.6, 1.1, 1.1], 'muzzle', true),
    ],
  },

  // =========================================================================
  // HN1: FRONTIER IRON-WARDEN — 2-Layer Heavy Scrap-Forge Mech Walker (Neutral)
  // =========================================================================
  {
    id: 'HN1',
    name: 'Frontier Iron-Warden',
    faction: 'neutral',
    role: 'Hero Commander',
    layer: 'ground',
    coreW: 18,
    coreH: 17,
    twoLayer: true,
    turretPivot: [0, 0, 5.6],
    parts: [
      // Heavy reverse-jointed hydraulic walker legs + wide armored treads/feet
      seg('darkSteel', [0, -3.4, 5.2], [-1.8, -4.0, 2.8], 1.35, 1.1, 'legFL'),
      seg('steel', [-1.8, -4.0, 2.8], [0.8, -4.0, 0.6], 1.1, 1.0, 'legFL'),
      box('darkSteel', [1.0, -4.0, 0.7], [3.6, 2.2, 1.2], 'legFL'),
      seg('darkSteel', [0, 3.4, 5.2], [-1.8, 4.0, 2.8], 1.35, 1.1, 'legFR'),
      seg('steel', [-1.8, 4.0, 2.8], [0.8, 4.0, 0.6], 1.1, 1.0, 'legFR'),
      box('darkSteel', [1.0, 4.0, 0.7], [3.6, 2.2, 1.2], 'legFR'),
      // Heavy armored olive/granite pelvis & gyro ring
      box('team', [0, 0, 4.8], [5.4, 5.6, 2.0]),
      box('bronze', [0, 0, 5.7], [4.0, 4.0, 1.0]),
    ],
    turretParts: [
      // Rugged frontier armored cockpit hull + glowing molten-amber furnace visor
      box('team', [-0.2, 0, 2.2], [5.4, 5.8, 3.6]),
      box('flesh', [-0.8, 0, 4.1], [4.0, 4.8, 1.2]), // Terracotta rust top plate
      box('amber', [2.5, 0, 2.5], [0.9, 2.8, 1.4], 'none', true), // Glowing forge slit
      // Exhaust smokestacks on back
      seg('darkSteel', [-2.8, -1.8, 2.4], [-3.4, -2.0, 6.2], 0.75, 0.6),
      seg('darkSteel', [-2.8, 1.8, 2.4], [-3.4, 2.0, 6.2], 0.75, 0.6),
      // Left shoulder 4-tube frontier rocket pod
      box('chitin', [-0.2, -3.9, 3.6], [3.2, 2.2, 2.4]),
      orb('amber', [1.4, -3.9, 3.6], [0.7, 0.85, 0.85], 'recoil', true),
      // Right arm heavy twin-barrel rotary siege autocannon
      box('darkSteel', [0.6, 3.8, 2.2], [3.2, 2.0, 2.0], 'recoil'),
      seg('steel', [2.0, 3.4, 2.5], [7.2, 3.4, 2.5], 0.7, 0.6, 'recoil'),
      seg('steel', [2.0, 4.2, 1.9], [7.2, 4.2, 1.9], 0.7, 0.6, 'recoil'),
      orb('muzzle', [8.0, 3.8, 2.2], [1.7, 1.2, 1.2], 'muzzle', true),
    ],
  },

  // =========================================================================
  // HE1: HOLLOW RIFT-EXORCIST — Exiled Void-Hunter w/ Skull Helm, Halo & Scythe
  // =========================================================================
  {
    id: 'HE1',
    name: 'Hollow Rift-Exorcist',
    faction: 'eldritch',
    role: 'Hero Commander',
    layer: 'ground',
    coreW: 16,
    coreH: 16,
    baseOffsetY: 3,
    parts: [
      // Tattered obsidian void-mantle drifting over ground + eerie soulfire hem
      orb('team', [-0.6, 0, 1.4], [2.2, 2.4, 0.9], 'bob', true),
      seg('steel', [-0.8, 0, 1.2], [0, 0, 5.8], 2.8, 1.7, 'bob'),
      { kind: 'wing', mat: 'steel', a: [0.4, -1.8, 6.8], b: [-4.4, -3.8, 4.2], c: [-5.2, -1.2, 0.8], thickness: 0.75, anim: 'tail' },
      { kind: 'wing', mat: 'steel', a: [0.4, 1.8, 6.8], b: [-4.4, 3.8, 4.2], c: [-5.2, 1.2, 0.8], thickness: 0.75, anim: 'tail' },
      // Bone ribcage breastplate & spiked bone shoulder-plates
      seg('bone', [0.6, -1.8, 6.6], [1.4, -2.8, 5.0], 0.75, 0.45, 'bob'),
      seg('bone', [0.6, 1.8, 6.6], [1.4, 2.8, 5.0], 0.75, 0.45, 'bob'),
      orb('cyan', [1.4, 0, 5.8], [0.85, 1.1, 1.1], 'bob', true),
      // Floating fractured violet rift-halo arc behind hood
      { kind: 'ring', x: -1.4, y: 0, z: 9.2, vertical: true, r: 3.6, tube: 0.6, mat: 'team', anim: 'bob' },
      // Hooded obsidian cowl + gleaming horned bone skull-mask + twin void-teal eyes
      orb('steel', [-0.2, 0, 8.8], [2.1, 2.1, 2.0], 'bob'),
      orb('bone', [1.0, 0, 8.6], [1.5, 1.65, 1.6], 'bob'),
      orb('cyan', [2.2, -0.75, 8.8], [0.55, 0.55, 0.55], 'bob', true),
      orb('cyan', [2.2, 0.75, 8.8], [0.55, 0.55, 0.55], 'bob', true),
      seg('bone', [0.8, -1.4, 9.8], [-1.2, -3.2, 11.8], 0.7, 0.25, 'bob'),
      seg('bone', [0.8, 1.4, 9.8], [-1.2, 3.2, 11.8], 0.7, 0.25, 'bob'),
      // Sweeping bone-hafted Void-Reaper Scythe with blazing void-teal crescent blade
      seg('bone', [-1.8, 3.1, 1.6], [4.6, 3.1, 9.2], 0.65, 0.6, 'swingR'),
      seg('cyan', [4.6, 3.1, 9.2], [7.0, 1.2, 6.2], 1.1, 0.35, 'swingR'),
      seg('team', [3.8, 3.1, 8.4], [5.8, 2.2, 6.8], 0.7, 0.35, 'swingR'),
      // Left-hand casting sigil orb
      orb('team', [3.0, -2.8, 6.2], [1.1, 1.1, 1.1], 'swingL', true),
      orb('muzzle', [6.8, 1.6, 6.8], [1.5, 1.1, 1.1], 'muzzle', true),
    ],
  },
];
