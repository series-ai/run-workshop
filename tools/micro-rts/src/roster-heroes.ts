/**
 * 25 Unique Hero Commanders — 5 Bespoke 3D-Rigged 8-Way Heroes per Faction across all 5 Factions:
 *
 * VANGUARD (HV1..HV5):
 *  - HV1: Vanguard Marshal       — Winged crest helm, flowing cobalt cape, orbital-beacon mast, pulse carbine
 *  - HV2: Valkyrie Jump-Captain  — Swept delta jump-pack w/ amber afterburners, dual plasma SMGs (Air/Hover)
 *  - HV3: Ghost Recon-Sniper     — Hooded stealth cloak, cyan cyclops optic, long coil anti-materiel railgun
 *  - HV4: Aegis Dreadnought      — [2-Layer] Heavy power-loader walker, curved aegis riot shield & rotary gatling
 *  - HV5: Pyro-Medic Chief       — Dual fuel/nanite cryo-tanks, hazard dome visor, sweeping incendiary lance
 *
 * SOLARIS (HS1..HS5):
 *  - HS1: Solaris Archon         — Floating sun-gold armor, solar halo ring, twin cyan psi-wings & dual psi-lances
 *  - HS2: Sun-Lancer Dragoon     — [2-Layer] 4-legged golden arachnid walker w/ rotating prism-spear turret
 *  - HS3: Eclipse Shadow-Blade   — Lunging bronze/teal cloaked assassin w/ trailing scarf & wide crescent blades
 *  - HS4: Astral Oracle          — Levitating prophet encircled by orbiting triple-crystal prism ring (Air)
 *  - HS5: Dawn Bastion           — Broad golden paladin w/ towering sun tower-shield & cyan solar halberd
 *
 * KRAXEN (HK1..HK5):
 *  - HK1: Kraxen Brood-Alpha     — Horned dorsal bone spines, acid glands, spiked tail, twin ivory mantis scythes
 *  - HK2: Venom Matriarch        — Sweeping veined bio-wings, glowing acid egg-sac, horned crown (Air)
 *  - HK3: Ravager Juggernaut     — [2-Layer] 6-legged siege bull-beetle w/ twin rhino-tusks & acid-mortar turret
 *  - HK4: Spine-Stalker Assassin — Low 4-legged ambush lurker w/ towering arched scorpion-stinger tail
 *  - HK5: Spore-Weaver Shaman    — Luminescent fungal-cap crown, glowing spore-nodes & twin bio-siphon claws
 *
 * FRONTIER / NEUTRAL (HN1..HN5):
 *  - HN1: Frontier Iron-Warden   — [2-Layer] Heavy scrap-forge walker w/ furnace visor, smokestacks & autocannon
 *  - HN2: Dust-Runner Outlaw     — Desert scrap hover-chopper w/ amber thruster, brimmed hat & dual side-blasters
 *  - HN3: Forge-Hammer Smith     — Stocky exo-miner w/ molten furnace pack, welding visor & thermal forge-hammer
 *  - HN4: Chrono-Scrapper Tinker — Overhead servo-crane harness w/ twin flanking hover-drones & arc-rivet rifle
 *  - HN5: Canyon Falconer        — Desert-ochre poncho scout w/ scoped rail-carbine & soaring cyber-falcon
 *
 * THE HOLLOW CHOIR / ELDRITCH (HE1..HE5):
 *  - HE1: Hollow Rift-Exorcist   — Tattered void mantle, horned skull-mask, fractured violet halo & reaper scythe
 *  - HE2: Ossuary Sovereign      — [2-Layer] 4-legged bone-arch spider throne w/ crowned skull-lord & soul-cannon
 *  - HE3: Abyssal Seraph         — 4-winged eldritch angel w/ giant floating Watcher Eye inside spiked bone ring (Air)
 *  - HE4: Plague Cantor          — Hunched cathedral-rib cloak w/ swinging violet plague censer bell & miasma orb
 *  - HE5: Grave-Knight Revenant  — Broad horned obsidian/bone champion w/ tattered violet banner & runic greatsword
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
  // VANGUARD (HV1..HV5)
  // =========================================================================

  // HV1: Vanguard Marshal — Winged Crest Helm, Flowing Cobalt Cape & Beacon Mast
  {
    id: 'HV1',
    name: 'Vanguard Marshal',
    faction: 'vanguard',
    role: 'Hero Commander',
    layer: 'ground',
    coreW: 16,
    coreH: 16,
    parts: [
      seg('darkSteel', [0.2, -1.9, 3.8], [0.6, -2.0, 0.4], 0.95, 0.9, 'legFL'),
      box('steel', [0.9, -2.0, 0.6], [2.1, 1.5, 1.1], 'legFL'),
      seg('darkSteel', [-0.2, 1.9, 3.8], [-0.4, 2.0, 0.4], 0.95, 0.9, 'legFR'),
      box('steel', [0.1, 2.0, 0.6], [2.1, 1.5, 1.1], 'legFR'),
      box('darkSteel', [0, 0, 4.1], [3.0, 4.0, 1.1]),
      box('team', [0.1, 0, 6.0], [3.6, 4.4, 3.0]),
      box('amber', [1.8, 0, 6.2], [0.7, 1.8, 1.0], 'none', true),
      orb('steel', [0, -2.9, 7.0], [1.7, 1.4, 1.4]),
      orb('team', [0, -3.2, 7.5], [1.2, 1.0, 0.8]),
      orb('steel', [0, 2.9, 7.0], [1.7, 1.4, 1.4]),
      orb('team', [0, 3.2, 7.5], [1.2, 1.0, 0.8]),
      { kind: 'wing', mat: 'team', a: [-1.4, -2.2, 7.4], b: [-4.6, -2.8, 3.2], c: [-5.2, 0, 1.1], thickness: 0.7, anim: 'tail' },
      { kind: 'wing', mat: 'team', a: [-1.4, 2.2, 7.4], b: [-4.6, 2.8, 3.2], c: [-5.2, 0, 1.1], thickness: 0.7, anim: 'tail' },
      box('darkSteel', [-2.2, 0, 6.4], [1.6, 3.0, 2.8]),
      seg('steel', [-2.5, -1.2, 7.6], [-2.9, -1.4, 11.4], 0.45, 0.35),
      orb('amber', [-2.9, -1.4, 11.7], [0.85, 0.85, 0.85], 'bob', true),
      orb('steel', [0.2, 0, 8.9], [1.9, 1.9, 1.65]),
      box('amber', [1.7, 0, 8.9], [1.0, 2.3, 1.0], 'none', true),
      seg('amber', [0.8, 0, 10.4], [-1.4, 0, 11.4], 0.65, 0.45),
      seg('team', [0.4, -2.6, 5.8], [3.2, -2.2, 5.4], 0.85, 0.7),
      orb('cyan', [3.6, -2.2, 5.6], [0.9, 0.9, 0.7], 'bob', true),
      seg('darkSteel', [0.6, 2.7, 5.8], [5.8, 2.2, 5.8], 0.95, 0.75, 'recoil'),
      seg('steel', [2.2, 2.2, 6.4], [5.4, 2.2, 6.4], 0.55, 0.45, 'recoil'),
      orb('muzzle', [6.7, 2.2, 5.8], [1.5, 1.0, 1.0], 'muzzle', true),
    ],
  },

  // HV2: Valkyrie Jump-Captain — Swept Delta Jump-Pack, Amber Thrusters & Dual SMGs
  {
    id: 'HV2',
    name: 'Valkyrie Jump-Captain',
    faction: 'vanguard',
    role: 'Hero Striker',
    layer: 'air',
    coreW: 16,
    coreH: 16,
    baseOffsetY: 5,
    parts: [
      // Tucked aerodynamic flight legs
      seg('darkSteel', [-0.4, -1.4, 3.0], [-1.6, -1.7, 0.6], 0.8, 0.65, 'bob'),
      seg('darkSteel', [-0.4, 1.4, 3.0], [-1.6, 1.7, 0.6], 0.8, 0.65, 'bob'),
      // Sleek leaning flight-suit torso
      box('team', [0.2, 0, 4.8], [3.0, 3.6, 2.8], 'bob'),
      box('steel', [0.5, 0, 5.2], [2.4, 3.0, 1.4], 'bob'),
      // Twin swept delta jump-wings + blazing orange jet pods
      { kind: 'wing', mat: 'steel', a: [-1.0, -1.5, 5.6], b: [-5.0, -6.2, 7.4], c: [-4.4, -2.4, 3.6], thickness: 0.65, anim: 'wingL' },
      { kind: 'wing', mat: 'team', a: [-1.6, -2.2, 5.8], b: [-4.6, -5.4, 7.2], c: [-3.8, -2.8, 4.6], thickness: 0.55, anim: 'wingL' },
      { kind: 'wing', mat: 'steel', a: [-1.0, 1.5, 5.6], b: [-5.0, 6.2, 7.4], c: [-4.4, 2.4, 3.6], thickness: 0.65, anim: 'wingR' },
      { kind: 'wing', mat: 'team', a: [-1.6, 2.2, 5.8], b: [-4.6, 5.4, 7.2], c: [-3.8, 2.8, 4.6], thickness: 0.55, anim: 'wingR' },
      orb('amber', [-3.4, -1.7, 3.0], [1.1, 0.9, 1.2], 'bob', true),
      orb('amber', [-3.4, 1.7, 3.0], [1.1, 0.9, 1.2], 'bob', true),
      // Aero pilot helmet w/ cyan HUD visor
      orb('steel', [0.8, 0, 7.3], [1.8, 1.7, 1.55], 'bob'),
      box('cyan', [2.2, 0, 7.3], [0.8, 2.0, 0.9], 'bob', true),
      // Dual forward plasma SMGs
      seg('darkSteel', [0.8, -2.4, 4.8], [4.8, -2.5, 4.6], 0.75, 0.55, 'recoil'),
      seg('darkSteel', [0.8, 2.4, 4.8], [4.8, 2.5, 4.6], 0.75, 0.55, 'recoil'),
      orb('muzzle', [5.8, -2.5, 4.6], [1.2, 0.85, 0.85], 'muzzle', true),
      orb('muzzle', [5.8, 2.5, 4.6], [1.2, 0.85, 0.85], 'muzzle', true),
    ],
  },

  // HV3: Ghost Recon-Sniper — Hooded Stealth Cloak, Cyclops Optic & Long Railgun
  {
    id: 'HV3',
    name: 'Ghost Recon-Sniper',
    faction: 'vanguard',
    role: 'Hero Marksman',
    layer: 'ground',
    coreW: 16,
    coreH: 15,
    parts: [
      // Low crouched sniper stride
      seg('darkSteel', [0.6, -1.6, 3.1], [1.4, -1.9, 0.4], 0.75, 0.65, 'legFL'),
      seg('darkSteel', [-0.8, 1.6, 3.1], [-1.6, 1.9, 0.4], 0.75, 0.65, 'legFR'),
      // Slim dark stealth armor + asymmetric draped sniper poncho/cloak
      box('darkSteel', [-0.2, 0, 4.8], [2.8, 3.2, 2.8]),
      { kind: 'wing', mat: 'team', a: [0.4, -1.8, 6.6], b: [-4.2, -3.4, 3.0], c: [-4.6, 0.8, 1.2], thickness: 0.7, anim: 'tail' },
      { kind: 'wing', mat: 'steel', a: [0.2, 1.4, 6.4], b: [-3.4, 2.8, 3.4], c: [-3.8, 0.2, 1.8], thickness: 0.6, anim: 'tail' },
      // Hooded recon helm + bright cyan cyclops scope-eye + rear antenna
      orb('darkSteel', [0.1, 0, 7.6], [1.85, 1.85, 1.6]),
      orb('cyan', [1.6, 0, 7.6], [0.75, 0.95, 0.75], 'none', true),
      seg('steel', [-1.2, -1.1, 7.8], [-2.4, -1.6, 10.6], 0.35, 0.25),
      // Extra-long cyan-coil anti-materiel sniper railgun
      seg('darkSteel', [-0.4, 1.9, 5.1], [6.2, 1.6, 5.4], 0.75, 0.55, 'recoil'),
      seg('cyan', [2.2, 1.7, 5.7], [5.8, 1.6, 5.7], 0.45, 0.35, 'recoil'),
      orb('muzzle', [7.0, 1.6, 5.5], [1.4, 0.9, 0.9], 'muzzle', true),
    ],
  },

  // HV4: Aegis Dreadnought — [2-Layer] Heavy Siege Walker w/ Curved Riot Shield & Gatling
  {
    id: 'HV4',
    name: 'Aegis Dreadnought',
    faction: 'vanguard',
    role: 'Hero Juggernaut',
    layer: 'ground',
    coreW: 18,
    coreH: 17,
    twoLayer: true,
    turretPivot: [0, 0, 5.2],
    parts: [
      // Wide piston walker legs & heavy steel feet
      seg('darkSteel', [0.2, -3.2, 4.8], [0.8, -3.6, 0.5], 1.35, 1.15, 'legFL'),
      box('steel', [1.2, -3.6, 0.7], [3.4, 2.2, 1.2], 'legFL'),
      seg('darkSteel', [-0.2, 3.2, 4.8], [-0.8, 3.6, 0.5], 1.35, 1.15, 'legFR'),
      box('steel', [-0.4, 3.6, 0.7], [3.4, 2.2, 1.2], 'legFR'),
      box('darkSteel', [0, 0, 4.6], [4.8, 5.6, 2.0]),
    ],
    turretParts: [
      // Broad armored cobalt dreadnought sarcophagus hull + recessed gold visor
      box('team', [-0.2, 0, 2.4], [5.2, 5.4, 3.8]),
      box('steel', [-0.6, 0, 4.3], [4.2, 4.6, 1.2]),
      box('amber', [2.3, 0, 2.7], [0.8, 2.2, 1.1], 'none', true),
      // Massive port-side curved Aegis riot shield w/ glowing cyan barrier trim
      box('steel', [2.2, -4.2, 2.2], [2.2, 1.4, 4.8]),
      box('cyan', [3.2, -4.2, 2.2], [0.6, 0.9, 3.8], 'none', true),
      // Starboard heavy 3-barrel rotary gatling + shoulder missile box
      box('darkSteel', [-0.4, 3.6, 4.4], [2.6, 2.0, 1.8]),
      orb('amber', [1.0, 3.6, 4.4], [0.6, 0.7, 0.7], 'recoil', true),
      seg('darkSteel', [0.8, 3.8, 2.0], [6.6, 3.8, 2.0], 1.15, 0.95, 'recoil'),
      seg('steel', [2.6, 3.8, 2.5], [6.6, 3.8, 2.5], 0.55, 0.45, 'recoil'),
      orb('muzzle', [7.6, 3.8, 2.0], [1.7, 1.2, 1.2], 'muzzle', true),
    ],
  },

  // HV5: Pyro-Medic Chief — Dual Fuel/Nanite Tanks, Hazard Visor & Incendiary Lance
  {
    id: 'HV5',
    name: 'Pyro-Medic Chief',
    faction: 'vanguard',
    role: 'Hero Support',
    layer: 'ground',
    coreW: 16,
    coreH: 16,
    parts: [
      seg('darkSteel', [0.2, -1.8, 3.6], [0.5, -1.9, 0.4], 0.9, 0.85, 'legFL'),
      seg('darkSteel', [-0.2, 1.8, 3.6], [-0.5, 1.9, 0.4], 0.9, 0.85, 'legFR'),
      box('steel', [0, 0, 5.4], [3.6, 4.4, 3.2]),
      box('team', [0.8, 0, 5.8], [2.2, 3.2, 2.2]),
      // Dual oversized twin vertical pressurized fuel (amber) & nanite (cyan) backpack tanks
      seg('amber', [-2.4, -1.5, 4.0], [-2.4, -1.5, 9.2], 1.25, 1.15),
      seg('cyan', [-2.4, 1.5, 4.0], [-2.4, 1.5, 9.2], 1.25, 1.15),
      orb('steel', [-2.4, -1.5, 9.5], [1.1, 1.1, 0.8]),
      orb('steel', [-2.4, 1.5, 9.5], [1.1, 1.1, 0.8]),
      // Heavy white bio-hazard dome helmet w/ wide glowing amber mask
      orb('steel', [0.5, 0, 8.4], [2.0, 2.0, 1.75]),
      box('amber', [2.1, 0, 8.2], [0.8, 2.2, 1.2], 'none', true),
      // Wide nozzle flamethrower/nanite-projector held across chest
      seg('darkSteel', [0.6, 2.5, 5.2], [5.4, 1.8, 5.2], 1.0, 0.85, 'recoil'),
      orb('amber', [5.6, 1.8, 5.2], [1.0, 1.1, 1.1], 'recoil', true),
      orb('muzzle', [6.7, 1.8, 5.2], [1.8, 1.4, 1.3], 'muzzle', true),
    ],
  },

  // =========================================================================
  // SOLARIS (HS1..HS5)
  // =========================================================================

  // HS1: Solaris Archon — Sun-Gold Halo, Twin Cyan Psi-Wings & Dual Psi-Lances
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
      orb('cyan', [0, 0, 1.2], [2.4, 2.4, 0.8], 'bob', true),
      seg('bronze', [-0.4, 0, 1.5], [0, 0, 5.2], 2.5, 1.8, 'bob'),
      { kind: 'wing', mat: 'team', a: [0.6, -1.6, 5.2], b: [-1.4, -2.5, 1.6], c: [1.2, 0, 1.4], thickness: 0.65, anim: 'bob' },
      { kind: 'wing', mat: 'team', a: [0.6, 1.6, 5.2], b: [-1.4, 2.5, 1.6], c: [1.2, 0, 1.4], thickness: 0.65, anim: 'bob' },
      box('gold', [0.2, 0, 6.2], [3.2, 4.0, 2.8], 'bob'),
      orb('cyan', [1.7, 0, 6.4], [0.7, 1.2, 1.0], 'bob', true),
      seg('gold', [0, -2.2, 7.2], [-0.4, -4.2, 8.6], 1.2, 0.65, 'bob'),
      seg('gold', [0, 2.2, 7.2], [-0.4, 4.2, 8.6], 1.2, 0.65, 'bob'),
      { kind: 'wing', mat: 'cyan', a: [-1.2, -1.6, 7.2], b: [-4.8, -5.0, 10.6], c: [-4.6, -2.4, 5.0], thickness: 0.6, anim: 'wingL', glow: true },
      { kind: 'wing', mat: 'cyan', a: [-1.2, 1.6, 7.2], b: [-4.8, 5.0, 10.6], c: [-4.6, 2.4, 5.0], thickness: 0.6, anim: 'wingR', glow: true },
      { kind: 'ring', x: -1.3, y: 0, z: 9.6, vertical: true, r: 3.1, tube: 0.55, mat: 'gold', anim: 'bob' },
      orb('gold', [0.3, 0, 9.2], [1.7, 1.65, 1.9], 'bob'),
      box('cyan', [1.7, 0, 9.2], [0.7, 1.8, 0.7], 'bob', true),
      seg('gold', [0.6, -2.6, 5.8], [3.0, -3.1, 5.6], 0.85, 0.7, 'swingL'),
      seg('cyan', [3.0, -3.1, 5.6], [6.8, -2.4, 6.0], 0.85, 0.3, 'swingL'),
      seg('gold', [0.6, 2.6, 5.8], [3.0, 3.1, 5.6], 0.85, 0.7, 'swingR'),
      seg('cyan', [3.0, 3.1, 5.6], [6.8, 2.4, 6.0], 0.85, 0.3, 'swingR'),
      orb('muzzle', [7.1, 0, 6.0], [1.6, 1.2, 1.1], 'muzzle', true),
    ],
  },

  // HS2: Sun-Lancer Dragoon — [2-Layer] 4-Legged Golden Walker w/ Rotating Prism-Spear Turret
  {
    id: 'HS2',
    name: 'Sun-Lancer Dragoon',
    faction: 'solaris',
    role: 'Hero Siege-Walker',
    layer: 'ground',
    coreW: 18,
    coreH: 17,
    twoLayer: true,
    turretPivot: [0, 0, 5.2],
    parts: [
      // 4 splayed sculpted golden arachnid walker legs
      seg('gold', [2.2, -2.2, 4.4], [4.4, -4.6, 3.2], 1.1, 0.85, 'legFL'),
      seg('bronze', [4.4, -4.6, 3.2], [4.8, -5.0, 0.4], 0.85, 0.55, 'legFL'),
      seg('gold', [2.2, 2.2, 4.4], [4.4, 4.6, 3.2], 1.1, 0.85, 'legFR'),
      seg('bronze', [4.4, 4.6, 3.2], [4.8, 5.0, 0.4], 0.85, 0.55, 'legFR'),
      seg('gold', [-2.2, -2.2, 4.4], [-4.4, -4.6, 3.2], 1.1, 0.85, 'legBL'),
      seg('bronze', [-4.4, -4.6, 3.2], [-4.8, -5.0, 0.4], 0.85, 0.55, 'legBL'),
      seg('gold', [-2.2, 2.2, 4.4], [-4.4, 4.6, 3.2], 1.1, 0.85, 'legBR'),
      seg('bronze', [-4.4, 4.6, 3.2], [-4.8, 5.0, 0.4], 0.85, 0.55, 'legBR'),
      orb('bronze', [0, 0, 4.4], [3.4, 3.4, 1.7]),
      orb('cyan', [0, 0, 4.6], [1.8, 1.8, 1.2], 'bob', true),
    ],
    turretParts: [
      // Sleek sculpted golden prism turret + glowing cyan phase-core + twin forward lances
      orb('gold', [-0.4, 0, 2.2], [3.8, 3.2, 2.4]),
      orb('cyan', [0.4, 0, 3.4], [1.6, 1.6, 1.4], 'bob', true),
      seg('gold', [0.6, -2.6, 2.2], [6.8, -1.6, 2.4], 0.9, 0.4, 'recoil'),
      seg('gold', [0.6, 2.6, 2.2], [6.8, 1.6, 2.4], 0.9, 0.4, 'recoil'),
      seg('cyan', [1.8, 0, 2.4], [6.8, 0, 2.4], 0.85, 0.5, 'recoil'),
      seg('team', [-2.2, 0, 3.4], [-4.6, 0, 5.2], 1.0, 0.45),
      orb('muzzle', [7.6, 0, 2.4], [1.7, 1.3, 1.3], 'muzzle', true),
    ],
  },

  // HS3: Eclipse Shadow-Blade — Lunging Bronze/Teal Assassin w/ Scarf & Wide Crescent Blades
  {
    id: 'HS3',
    name: 'Eclipse Shadow-Blade',
    faction: 'solaris',
    role: 'Hero Assassin',
    layer: 'ground',
    coreW: 16,
    coreH: 15,
    parts: [
      // Wide agile ninja stance
      seg('bronze', [0.8, -2.0, 3.2], [2.0, -2.4, 0.4], 0.75, 0.65, 'legFL'),
      seg('bronze', [-0.8, 2.0, 3.2], [-2.0, 2.4, 0.4], 0.75, 0.65, 'legFR'),
      // Lean dark-bronze & royal-teal armored tunic + flowing royal-teal wind scarf
      box('bronze', [0.2, 0, 5.0], [2.8, 3.2, 2.8]),
      box('team', [0.6, 0, 5.2], [2.0, 2.2, 2.4]),
      { kind: 'wing', mat: 'team', a: [-0.8, 0, 7.0], b: [-6.0, -2.4, 6.2], c: [-5.6, 1.6, 3.2], thickness: 0.6, anim: 'tail' },
      // Sleek obsidian-bronze mask helm w/ glowing cyan brow slits
      orb('bronze', [0.6, 0, 7.6], [1.7, 1.6, 1.6]),
      seg('gold', [0.4, 0, 8.8], [-1.4, 0, 9.8], 0.55, 0.3),
      box('cyan', [2.0, 0, 7.6], [0.6, 1.8, 0.6], 'none', true),
      // Wide sweeping twin curved cyan energy crescent war-blades
      seg('cyan', [0.8, -2.4, 5.2], [4.6, -5.2, 5.8], 0.9, 0.3, 'swingL'),
      seg('cyan', [4.6, -5.2, 5.8], [6.4, -2.6, 4.4], 0.75, 0.25, 'swingL'),
      seg('cyan', [0.8, 2.4, 5.2], [4.6, 5.2, 5.8], 0.9, 0.3, 'swingR'),
      seg('cyan', [4.6, 5.2, 5.8], [6.4, 2.6, 4.4], 0.75, 0.25, 'swingR'),
      orb('muzzle', [6.2, 0, 5.2], [1.4, 1.2, 1.0], 'muzzle', true),
    ],
  },

  // HS4: Astral Oracle — Levitating Prism Mystic w/ Horizontal Orbiting Crystal Ring
  {
    id: 'HS4',
    name: 'Astral Oracle',
    faction: 'solaris',
    role: 'Hero Mystic',
    layer: 'air',
    coreW: 16,
    coreH: 16,
    baseOffsetY: 5,
    parts: [
      // Slender tapered golden levitating robes
      seg('team', [0, 0, 0.6], [0, 0, 5.6], 0.7, 2.3, 'bob'),
      seg('gold', [0, 0, 3.2], [0, 0, 6.6], 2.0, 1.7, 'bob'),
      // Tall ceremonial sun-mitre headdress + glowing white-cyan face veil
      seg('gold', [0, 0, 7.2], [-0.4, 0, 10.6], 1.6, 0.55, 'bob'),
      orb('cyan', [1.2, 0, 7.8], [0.7, 1.1, 1.0], 'bob', true),
      // Horizontal orbiting golden halo ring + 3 blazing cyan resonance prism crystals!
      { kind: 'ring', x: 0, y: 0, z: 4.8, vertical: false, r: 5.0, tube: 0.55, mat: 'gold', anim: 'bob' },
      orb('cyan', [5.0, 0, 4.8], [1.1, 1.1, 1.4], 'bob', true),
      orb('cyan', [-2.6, -4.4, 5.2], [1.0, 1.0, 1.3], 'bob', true),
      orb('cyan', [-2.6, 4.4, 5.2], [1.0, 1.0, 1.3], 'bob', true),
      orb('muzzle', [6.2, 0, 4.8], [1.5, 1.1, 1.1], 'muzzle', true),
    ],
  },

  // HS5: Dawn Bastion — Towering Sun Tower-Shield Paladin & Solar Halberd
  {
    id: 'HS5',
    name: 'Dawn Bastion',
    faction: 'solaris',
    role: 'Hero Bulwark',
    layer: 'ground',
    coreW: 17,
    coreH: 16,
    parts: [
      seg('bronze', [0.2, -2.0, 3.8], [0.5, -2.2, 0.4], 1.0, 0.9, 'legFL'),
      seg('bronze', [-0.2, 2.0, 3.8], [-0.5, 2.2, 0.4], 1.0, 0.9, 'legFR'),
      // Massive broad golden plate torso + royal-teal crest tabard
      box('gold', [0, 0, 5.8], [3.8, 4.8, 3.4]),
      box('team', [1.4, 0, 4.4], [1.4, 2.4, 3.2]),
      orb('gold', [0, -3.0, 7.2], [1.8, 1.5, 1.5]),
      orb('gold', [0, 3.0, 7.2], [1.8, 1.5, 1.5]),
      // Crested golden paladin helm w/ sweeping teal plume
      orb('gold', [0.2, 0, 9.0], [1.9, 1.8, 1.8]),
      box('cyan', [1.8, 0, 9.0], [0.7, 2.0, 0.8], 'none', true),
      seg('team', [0.2, 0, 10.6], [-2.8, 0, 11.4], 0.85, 0.45, 'tail'),
      // Towering curved golden Sun Tower-Shield on left arm w/ glowing cyan sun-core
      box('gold', [2.6, -3.6, 4.8], [1.8, 2.6, 6.2]),
      orb('cyan', [3.6, -3.6, 5.2], [0.7, 1.1, 1.8], 'none', true),
      // Massive right-hand golden & cyan solar halberd
      seg('bronze', [-1.4, 3.2, 1.6], [4.6, 3.2, 9.0], 0.6, 0.6, 'swingR'),
      seg('cyan', [3.6, 3.2, 7.8], [6.8, 2.4, 6.4], 1.2, 0.35, 'swingR'),
      orb('muzzle', [7.0, 2.4, 6.4], [1.5, 1.1, 1.1], 'muzzle', true),
    ],
  },

  // =========================================================================
  // KRAXEN (HK1..HK5)
  // =========================================================================

  // HK1: Kraxen Brood-Alpha — Horned Dorsal Crown Spines, Spiked Tail & Mantis Scythes
  {
    id: 'HK1',
    name: 'Kraxen Brood-Alpha',
    faction: 'kraxen',
    role: 'Hero Commander',
    layer: 'ground',
    coreW: 17,
    coreH: 16,
    parts: [
      seg('flesh', [-0.6, -2.4, 4.0], [-2.2, -2.8, 2.1], 1.1, 0.8, 'legFL'),
      seg('chitin', [-2.2, -2.8, 2.1], [0.4, -2.8, 0.4], 0.8, 0.65, 'legFL'),
      seg('flesh', [-0.6, 2.4, 4.0], [-2.2, 2.8, 2.1], 1.1, 0.8, 'legFR'),
      seg('chitin', [-2.2, 2.8, 2.1], [0.4, 2.8, 0.4], 0.8, 0.65, 'legFR'),
      seg('team', [-2.2, 0, 4.0], [-5.4, 0, 2.8], 1.35, 0.75, 'tail'),
      seg('bone', [-5.4, 0, 2.8], [-7.2, 0, 4.2], 0.75, 0.3, 'tail'),
      orb('team', [0.2, 0, 5.8], [3.4, 3.2, 2.5], 'meleeBody'),
      orb('acid', [-1.4, -1.9, 6.8], [1.1, 1.0, 1.0], 'bob', true),
      orb('acid', [-1.4, 1.9, 6.8], [1.1, 1.0, 1.0], 'bob', true),
      seg('bone', [0.4, 0, 7.8], [-2.4, 0, 11.4], 0.95, 0.35),
      seg('bone', [0.2, -1.8, 7.6], [-2.2, -3.6, 10.6], 0.85, 0.35),
      seg('bone', [0.2, 1.8, 7.6], [-2.2, 3.6, 10.6], 0.85, 0.35),
      orb('team', [2.8, 0, 7.2], [2.2, 2.0, 1.7], 'meleeBody'),
      orb('acid', [4.2, -1.0, 7.4], [0.6, 0.6, 0.55], 'meleeBody', true),
      orb('acid', [4.2, 1.0, 7.4], [0.6, 0.6, 0.55], 'meleeBody', true),
      seg('bone', [3.2, -1.4, 8.2], [1.4, -2.6, 10.2], 0.65, 0.25),
      seg('bone', [3.2, 1.4, 8.2], [1.4, 2.6, 10.2], 0.65, 0.25),
      seg('chitin', [1.2, -3.0, 5.8], [4.0, -4.2, 6.4], 1.1, 0.8, 'swingL'),
      seg('bone', [4.0, -4.2, 6.4], [7.2, -2.2, 3.8], 1.05, 0.35, 'swingL'),
      seg('chitin', [1.2, 3.0, 5.8], [4.0, 4.2, 6.4], 1.1, 0.8, 'swingR'),
      seg('bone', [4.0, 4.2, 6.4], [7.2, 2.2, 3.8], 1.05, 0.35, 'swingR'),
      orb('muzzle', [5.8, 0, 6.8], [1.6, 1.1, 1.1], 'muzzle', true),
    ],
  },

  // HK2: Venom Matriarch — Sweeping Veined Bio-Wings, Glowing Acid Egg-Sac & Crown
  {
    id: 'HK2',
    name: 'Venom Matriarch',
    faction: 'kraxen',
    role: 'Hero Brood-Queen',
    layer: 'air',
    coreW: 17,
    coreH: 16,
    baseOffsetY: 5,
    parts: [
      // Bulging luminescent acid-green abdomen sac trailing below
      orb('acid', [-2.4, 0, 2.4], [3.0, 2.4, 2.1], 'bob', true),
      orb('team', [-1.4, 0, 3.4], [2.4, 2.3, 1.4], 'bob'),
      // Elegant upright chitin thorax & crowned queen crest
      seg('team', [-0.4, 0, 3.4], [1.6, 0, 7.4], 2.0, 1.5, 'bob'),
      orb('bone', [2.6, 0, 7.6], [1.6, 1.8, 1.4], 'bob'),
      seg('bone', [2.2, -1.2, 8.4], [0.2, -2.8, 10.6], 0.75, 0.25, 'bob'),
      seg('bone', [2.2, 1.2, 8.4], [0.2, 2.8, 10.6], 0.75, 0.25, 'bob'),
      // Sweeping twin veined magenta + bone bat-locust wings!
      { kind: 'wing', mat: 'team', a: [0.4, -1.6, 6.2], b: [-4.6, -7.2, 9.4], c: [-5.2, -3.4, 3.8], thickness: 0.65, anim: 'wingL' },
      seg('bone', [0.6, -1.6, 6.4], [-4.6, -7.2, 9.4], 0.55, 0.3, 'wingL'),
      { kind: 'wing', mat: 'team', a: [0.4, 1.6, 6.2], b: [-4.6, 7.2, 9.4], c: [-5.2, 3.4, 3.8], thickness: 0.65, anim: 'wingR' },
      seg('bone', [0.6, 1.6, 6.4], [-4.6, 7.2, 9.4], 0.55, 0.3, 'wingR'),
      // Forward venomous mandible spitter
      seg('bone', [3.2, -1.4, 6.8], [5.4, -0.8, 6.2], 0.65, 0.3, 'recoil'),
      seg('bone', [3.2, 1.4, 6.8], [5.4, 0.8, 6.2], 0.65, 0.3, 'recoil'),
      orb('muzzle', [6.0, 0, 6.4], [1.6, 1.2, 1.1], 'muzzle', true),
    ],
  },

  // HK3: Ravager Juggernaut — [2-Layer] 6-Legged Siege Bull-Beetle w/ Rhino Tusks & Acid Mortar
  {
    id: 'HK3',
    name: 'Ravager Juggernaut',
    faction: 'kraxen',
    role: 'Hero Behemoth',
    layer: 'ground',
    coreW: 18,
    coreH: 17,
    twoLayer: true,
    turretPivot: [0, 0, 4.8],
    parts: [
      // 6 thick armored beetle legs
      seg('chitin', [3.0, -3.0, 3.4], [4.6, -5.2, 0.5], 1.15, 0.8, 'legFL'),
      seg('chitin', [3.0, 3.0, 3.4], [4.6, 5.2, 0.5], 1.15, 0.8, 'legFR'),
      seg('chitin', [0, -3.4, 3.4], [0, -5.6, 0.5], 1.15, 0.8, 'legML'),
      seg('chitin', [0, 3.4, 3.4], [0, 5.6, 0.5], 1.15, 0.8, 'legMR'),
      seg('chitin', [-3.0, -3.0, 3.4], [-4.6, -5.2, 0.5], 1.15, 0.8, 'legBL'),
      seg('chitin', [-3.0, 3.0, 3.4], [-4.6, 5.2, 0.5], 1.15, 0.8, 'legBR'),
      // Heavy low plated beetle hull
      orb('flesh', [0, 0, 3.4], [5.4, 4.0, 2.3]),
      orb('team', [0, 0, 4.4], [4.6, 3.6, 1.6]),
    ],
    turretParts: [
      // Armored dome carapace + giant curved bone rhino-tusks + dorsal glowing lime mortar-cyst
      orb('team', [-0.4, 0, 2.2], [4.4, 3.8, 2.8]),
      orb('acid', [-1.8, 0, 4.2], [2.2, 2.0, 1.8], 'bob', true),
      seg('bone', [2.6, -2.0, 1.8], [7.2, -1.6, 3.6], 1.15, 0.35, 'slam'),
      seg('bone', [2.6, 2.0, 1.8], [7.2, 1.6, 3.6], 1.15, 0.35, 'slam'),
      seg('bone', [2.4, 0, 3.4], [6.0, 0, 5.6], 1.0, 0.35, 'slam'),
      orb('muzzle', [6.4, 0, 4.4], [1.7, 1.3, 1.3], 'muzzle', true),
    ],
  },

  // HK4: Spine-Stalker Assassin — Low Scorpion Ambush Lurker w/ Towering Arched Stinger Tail
  {
    id: 'HK4',
    name: 'Spine-Stalker Assassin',
    faction: 'kraxen',
    role: 'Hero Ambush',
    layer: 'ground',
    coreW: 17,
    coreH: 15,
    parts: [
      // 4 wide crouched arachnid stalker legs
      seg('chitin', [2.0, -2.2, 2.4], [4.0, -4.6, 0.4], 0.85, 0.5, 'legFL'),
      seg('chitin', [2.0, 2.2, 2.4], [4.0, 4.6, 0.4], 0.85, 0.5, 'legFR'),
      seg('chitin', [-2.2, -2.2, 2.4], [-4.2, -4.6, 0.4], 0.85, 0.5, 'legBL'),
      seg('chitin', [-2.2, 2.2, 2.4], [-4.2, 4.6, 0.4], 0.85, 0.5, 'legBR'),
      // Low sleek magenta carapace body
      orb('team', [0, 0, 2.6], [4.2, 2.5, 1.6], 'meleeBody'),
      // Towering segmented scorpion tail arching high OVER the head with glowing lime stinger barb!
      seg('team', [-3.6, 0, 2.8], [-5.2, 0, 6.8], 1.25, 1.0, 'tail'),
      seg('bone', [-5.2, 0, 6.8], [-1.6, 0, 10.2], 1.0, 0.85, 'tail'),
      seg('team', [-1.6, 0, 10.2], [3.0, 0, 9.4], 0.9, 0.75, 'recoil'),
      seg('acid', [3.0, 0, 9.4], [5.8, 0, 7.6], 0.85, 0.25, 'recoil'),
      // Forward pincer mandibles + glowing eyes
      orb('acid', [3.6, -1.0, 3.0], [0.6, 0.6, 0.5], 'none', true),
      orb('acid', [3.6, 1.0, 3.0], [0.6, 0.6, 0.5], 'none', true),
      seg('bone', [2.8, -2.0, 2.6], [6.4, -2.8, 2.0], 0.75, 0.3, 'swingL'),
      seg('bone', [2.8, 2.0, 2.6], [6.4, 2.8, 2.0], 0.75, 0.3, 'swingR'),
      orb('muzzle', [6.4, 0, 7.4], [1.4, 1.1, 1.1], 'muzzle', true),
    ],
  },

  // HK5: Spore-Weaver Shaman — Luminescent Fungal-Cap Crown & Twin Bio-Siphon Claws
  {
    id: 'HK5',
    name: 'Spore-Weaver Shaman',
    faction: 'kraxen',
    role: 'Hero Bio-Caster',
    layer: 'ground',
    coreW: 16,
    coreH: 16,
    baseOffsetY: 3,
    parts: [
      // Sinuous pulsing root-tentacle stalk base
      seg('flesh', [-0.6, -1.8, 3.4], [-1.2, -2.6, 0.4], 0.95, 0.55, 'legFL'),
      seg('flesh', [-0.6, 1.8, 3.4], [-1.2, 2.6, 0.4], 0.95, 0.55, 'legFR'),
      seg('flesh', [1.2, 0, 3.2], [2.2, 0, 0.4], 0.95, 0.55, 'bob'),
      seg('flesh', [-0.2, 0, 2.6], [0, 0, 6.8], 2.2, 1.7, 'bob'),
      // Wide dramatic bioluminescent mushroom-cap hood w/ glowing lime spore nodules!
      orb('team', [0, 0, 8.6], [4.2, 4.4, 2.2], 'bob'),
      orb('acid', [2.6, 0, 9.0], [1.1, 1.2, 1.0], 'bob', true),
      orb('acid', [-1.8, -2.6, 9.0], [1.0, 1.0, 1.0], 'bob', true),
      orb('acid', [-1.8, 2.6, 9.0], [1.0, 1.0, 1.0], 'bob', true),
      orb('bone', [1.8, 0, 6.6], [1.2, 1.5, 1.2], 'bob'),
      // Raised twin casting claws cradling glowing spore orbs
      seg('chitin', [0.6, -2.2, 5.6], [4.0, -3.6, 6.0], 0.9, 0.65, 'swingL'),
      orb('acid', [4.6, -3.6, 6.4], [1.1, 1.1, 1.1], 'bob', true),
      seg('chitin', [0.6, 2.2, 5.6], [4.0, 3.6, 6.0], 0.9, 0.65, 'swingR'),
      orb('acid', [4.6, 3.6, 6.4], [1.1, 1.1, 1.1], 'bob', true),
      orb('muzzle', [5.6, 0, 6.2], [1.5, 1.2, 1.2], 'muzzle', true),
    ],
  },

  // =========================================================================
  // FRONTIER / NEUTRAL (HN1..HN5)
  // =========================================================================

  // HN1: Frontier Iron-Warden — [2-Layer] Heavy Scrap-Forge Mech Walker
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
      seg('darkSteel', [0, -3.4, 5.2], [-1.8, -4.0, 2.8], 1.35, 1.1, 'legFL'),
      seg('steel', [-1.8, -4.0, 2.8], [0.8, -4.0, 0.6], 1.1, 1.0, 'legFL'),
      box('darkSteel', [1.0, -4.0, 0.7], [3.6, 2.2, 1.2], 'legFL'),
      seg('darkSteel', [0, 3.4, 5.2], [-1.8, 4.0, 2.8], 1.35, 1.1, 'legFR'),
      seg('steel', [-1.8, 4.0, 2.8], [0.8, 4.0, 0.6], 1.1, 1.0, 'legFR'),
      box('darkSteel', [1.0, 4.0, 0.7], [3.6, 2.2, 1.2], 'legFR'),
      box('team', [0, 0, 4.8], [5.4, 5.6, 2.0]),
      box('bronze', [0, 0, 5.7], [4.0, 4.0, 1.0]),
    ],
    turretParts: [
      box('team', [-0.2, 0, 2.2], [5.4, 5.8, 3.6]),
      box('flesh', [-0.8, 0, 4.1], [4.0, 4.8, 1.2]),
      box('amber', [2.5, 0, 2.5], [0.9, 2.8, 1.4], 'none', true),
      seg('darkSteel', [-2.8, -1.8, 2.4], [-3.4, -2.0, 6.2], 0.75, 0.6),
      seg('darkSteel', [-2.8, 1.8, 2.4], [-3.4, 2.0, 6.2], 0.75, 0.6),
      box('chitin', [-0.2, -3.9, 3.6], [3.2, 2.2, 2.4]),
      orb('amber', [1.4, -3.9, 3.6], [0.7, 0.85, 0.85], 'recoil', true),
      box('darkSteel', [0.6, 3.8, 2.2], [3.2, 2.0, 2.0], 'recoil'),
      seg('steel', [2.0, 3.4, 2.5], [7.2, 3.4, 2.5], 0.7, 0.6, 'recoil'),
      seg('steel', [2.0, 4.2, 1.9], [7.2, 4.2, 1.9], 0.7, 0.6, 'recoil'),
      orb('muzzle', [8.0, 3.8, 2.2], [1.7, 1.2, 1.2], 'muzzle', true),
    ],
  },

  // HN2: Dust-Runner Outlaw — Rugged Hover-Chopper Bike w/ Brimmed Hat Rider & Twin Blasters
  {
    id: 'HN2',
    name: 'Dust-Runner Outlaw',
    faction: 'neutral',
    role: 'Hero Outrider',
    layer: 'ground',
    coreW: 17,
    coreH: 15,
    baseOffsetY: 3,
    parts: [
      // Long rugged scrap-iron desert hover-bike chassis + glowing amber rear jet
      box('darkSteel', [0.2, 0, 2.0], [8.6, 3.0, 1.8], 'bob'),
      box('flesh', [2.6, 0, 2.8], [3.6, 2.6, 1.4], 'bob'), // Terracotta cowling nose
      orb('cyan', [4.2, 0, 2.6], [0.8, 1.2, 0.8], 'bob', true), // Headlight
      orb('amber', [-4.6, 0, 2.0], [1.3, 1.2, 1.1], 'bob', true), // Jet exhaust
      // Outlaw rider leaning forward w/ wide-brimmed desert hat & flowing rust poncho
      box('chitin', [-0.4, 0, 4.6], [2.6, 3.2, 2.4], 'bob'),
      { kind: 'wing', mat: 'flesh', a: [-1.4, 0, 5.6], b: [-5.6, -2.0, 4.6], c: [-5.2, 2.0, 3.0], thickness: 0.6, anim: 'tail' },
      orb('bone', [0.2, 0, 6.8], [1.3, 1.3, 1.2], 'bob'),
      // Iconic wide-brimmed frontier cowboy/ranger hat!
      orb('bronze', [0.2, 0, 7.6], [2.8, 2.8, 0.65], 'bob'),
      orb('chitin', [0.2, 0, 8.3], [1.4, 1.4, 1.0], 'bob'),
      // Twin side-mounted heavy bike blasters
      seg('steel', [1.8, -2.4, 2.6], [5.8, -2.4, 2.6], 0.7, 0.55, 'recoil'),
      seg('steel', [1.8, 2.4, 2.6], [5.8, 2.4, 2.6], 0.7, 0.55, 'recoil'),
      orb('muzzle', [6.7, -2.4, 2.6], [1.2, 0.85, 0.85], 'muzzle', true),
      orb('muzzle', [6.7, 2.4, 2.6], [1.2, 0.85, 0.85], 'muzzle', true),
    ],
  },

  // HN3: Forge-Hammer Smith — Exo-Miner Brawler w/ Molten Furnace Pack & Thermal Hammer
  {
    id: 'HN3',
    name: 'Forge-Hammer Smith',
    faction: 'neutral',
    role: 'Hero Brawler',
    layer: 'ground',
    coreW: 16,
    coreH: 16,
    parts: [
      // Heavy industrial work-boots & exo-greaves
      seg('darkSteel', [0.2, -2.1, 3.6], [0.6, -2.2, 0.4], 1.1, 1.0, 'legFL'),
      seg('darkSteel', [-0.2, 2.1, 3.6], [-0.6, 2.2, 0.4], 1.1, 1.0, 'legFR'),
      // Stocky granite/terracotta heavy smith apron torso
      box('chitin', [0, 0, 5.4], [3.8, 4.8, 3.4]),
      box('flesh', [0.6, 0, 4.4], [2.4, 3.6, 2.4]),
      // Glowing molten-amber crucible furnace backpack!
      box('darkSteel', [-2.4, 0, 6.2], [2.2, 3.6, 3.4]),
      orb('amber', [-2.4, 0, 8.2], [1.4, 1.4, 1.2], 'bob', true),
      // Armored welding mask helm w/ horizontal molten slit
      orb('steel', [0.4, 0, 8.4], [1.9, 2.0, 1.7]),
      box('amber', [2.0, 0, 8.4], [0.7, 2.2, 0.8], 'none', true),
      // Massive two-handed blazing thermal Forge-Hammer!
      seg('darkSteel', [1.0, -2.6, 5.2], [4.6, 2.4, 6.4], 0.65, 0.65, 'swingR'),
      box('steel', [5.0, 2.8, 6.8], [2.8, 3.4, 2.8], 'swingR'),
      box('amber', [5.6, 2.8, 6.8], [1.6, 3.6, 1.8], 'swingR', true),
      orb('muzzle', [6.6, 2.8, 6.8], [1.6, 1.3, 1.3], 'muzzle', true),
    ],
  },

  // HN4: Chrono-Scrapper Tinker — Overhead Servo-Crane Harness & Twin Flanking Drones
  {
    id: 'HN4',
    name: 'Chrono-Scrapper Tinker',
    faction: 'neutral',
    role: 'Hero Engineer',
    layer: 'ground',
    coreW: 16,
    coreH: 16,
    parts: [
      seg('darkSteel', [0.2, -1.7, 3.4], [0.4, -1.8, 0.4], 0.85, 0.8, 'legFL'),
      seg('darkSteel', [-0.2, 1.7, 3.4], [-0.4, 1.8, 0.4], 0.85, 0.8, 'legFR'),
      box('team', [0, 0, 5.0], [3.2, 3.8, 2.8]),
      orb('ochre', [0.2, 0, 7.6], [1.7, 1.7, 1.5]),
      box('cyan', [1.6, 0, 7.6], [0.7, 2.0, 0.8], 'none', true), // Tinker goggles
      // Tall articulated overhead backpack servo-crane rig!
      box('darkSteel', [-2.0, 0, 6.0], [1.8, 3.0, 3.0]),
      seg('gold', [-2.2, 0, 7.4], [-1.0, 0, 11.2], 0.75, 0.6),
      seg('gold', [-1.0, 0, 11.2], [2.4, 0, 10.6], 0.65, 0.5),
      orb('amber', [2.8, 0, 10.4], [0.9, 0.9, 0.9], 'bob', true),
      // Two hovering utility attack drones flanking left & right!
      orb('steel', [0.6, -5.0, 7.6], [1.4, 1.4, 1.1], 'bob'),
      orb('cyan', [1.8, -5.0, 7.6], [0.7, 0.7, 0.7], 'bob', true),
      orb('steel', [0.6, 5.0, 7.6], [1.4, 1.4, 1.1], 'bob'),
      orb('cyan', [1.8, 5.0, 7.6], [0.7, 0.7, 0.7], 'bob', true),
      // Arc-rivet rifle
      seg('darkSteel', [0.8, 2.2, 5.0], [5.4, 1.8, 5.0], 0.8, 0.6, 'recoil'),
      orb('muzzle', [6.4, 1.8, 5.0], [1.4, 1.0, 1.0], 'muzzle', true),
    ],
  },

  // HN5: Canyon Falconer — Desert Poncho Scout w/ Scoped Carbine & Soaring Cyber-Falcon
  {
    id: 'HN5',
    name: 'Canyon Falconer',
    faction: 'neutral',
    role: 'Hero Ranger',
    layer: 'ground',
    coreW: 17,
    coreH: 16,
    parts: [
      seg('bronze', [0.4, -1.7, 3.6], [0.8, -1.8, 0.4], 0.8, 0.7, 'legFL'),
      seg('bronze', [-0.4, 1.7, 3.6], [-0.8, 1.8, 0.4], 0.8, 0.7, 'legFR'),
      // Flowing warm desert-ochre ranger poncho
      seg('ochre', [-0.4, 0, 3.2], [0, 0, 6.8], 2.9, 1.8),
      { kind: 'wing', mat: 'ochre', a: [0.4, -1.8, 6.6], b: [-3.8, -2.8, 3.4], c: [-4.2, 0.8, 1.6], thickness: 0.65, anim: 'tail' },
      orb('chitin', [0.2, 0, 8.2], [1.7, 1.7, 1.5]),
      box('amber', [1.6, 0, 8.2], [0.7, 1.8, 0.7], 'none', true),
      // Long scoped frontier carbine
      seg('darkSteel', [0.4, -2.1, 5.4], [6.2, -1.8, 5.4], 0.75, 0.55, 'recoil'),
      // Iconic soaring cyber-falcon hovering just above right shoulder!
      orb('steel', [1.0, 4.4, 9.6], [1.8, 1.0, 0.9], 'bob'),
      orb('amber', [2.6, 4.4, 9.6], [0.7, 0.6, 0.6], 'bob', true),
      { kind: 'wing', mat: 'gold', a: [0.8, 4.4, 9.8], b: [-1.4, 7.6, 11.4], c: [-1.6, 5.2, 8.8], thickness: 0.55, anim: 'wingR' },
      { kind: 'wing', mat: 'gold', a: [0.8, 4.4, 9.8], b: [-1.4, 1.4, 11.4], c: [-1.6, 3.4, 8.8], thickness: 0.55, anim: 'wingL' },
      orb('muzzle', [7.0, -1.8, 5.4], [1.4, 0.9, 0.9], 'muzzle', true),
    ],
  },

  // =========================================================================
  // THE HOLLOW CHOIR / ELDRITCH (HE1..HE5)
  // =========================================================================

  // HE1: Hollow Rift-Exorcist — Skull-Mask Hood, Fractured Violet Halo & Void Scythe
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
      orb('team', [-0.6, 0, 1.4], [2.2, 2.4, 0.9], 'bob', true),
      seg('steel', [-0.8, 0, 1.2], [0, 0, 5.8], 2.8, 1.7, 'bob'),
      { kind: 'wing', mat: 'steel', a: [0.4, -1.8, 6.8], b: [-4.4, -3.8, 4.2], c: [-5.2, -1.2, 0.8], thickness: 0.75, anim: 'tail' },
      { kind: 'wing', mat: 'steel', a: [0.4, 1.8, 6.8], b: [-4.4, 3.8, 4.2], c: [-5.2, 1.2, 0.8], thickness: 0.75, anim: 'tail' },
      seg('bone', [0.6, -1.8, 6.6], [1.4, -2.8, 5.0], 0.75, 0.45, 'bob'),
      seg('bone', [0.6, 1.8, 6.6], [1.4, 2.8, 5.0], 0.75, 0.45, 'bob'),
      orb('cyan', [1.4, 0, 5.8], [0.85, 1.1, 1.1], 'bob', true),
      { kind: 'ring', x: -1.4, y: 0, z: 9.2, vertical: true, r: 3.6, tube: 0.6, mat: 'team', anim: 'bob' },
      orb('steel', [-0.2, 0, 8.8], [2.1, 2.1, 2.0], 'bob'),
      orb('bone', [1.0, 0, 8.6], [1.5, 1.65, 1.6], 'bob'),
      orb('cyan', [2.2, -0.75, 8.8], [0.55, 0.55, 0.55], 'bob', true),
      orb('cyan', [2.2, 0.75, 8.8], [0.55, 0.55, 0.55], 'bob', true),
      seg('bone', [0.8, -1.4, 9.8], [-1.2, -3.2, 11.8], 0.7, 0.25, 'bob'),
      seg('bone', [0.8, 1.4, 9.8], [-1.2, 3.2, 11.8], 0.7, 0.25, 'bob'),
      seg('bone', [-1.8, 3.1, 1.6], [4.6, 3.1, 9.2], 0.65, 0.6, 'swingR'),
      seg('cyan', [4.6, 3.1, 9.2], [7.0, 1.2, 6.2], 1.1, 0.35, 'swingR'),
      seg('team', [3.8, 3.1, 8.4], [5.8, 2.2, 6.8], 0.7, 0.35, 'swingR'),
      orb('team', [3.0, -2.8, 6.2], [1.1, 1.1, 1.1], 'swingL', true),
      orb('muzzle', [6.8, 1.6, 6.8], [1.5, 1.1, 1.1], 'muzzle', true),
    ],
  },

  // HE2: Ossuary Sovereign — [2-Layer] 4-Legged Bone-Arch Spider Throne & Crowned Skull-Lord
  {
    id: 'HE2',
    name: 'Ossuary Sovereign',
    faction: 'eldritch',
    role: 'Hero Dread-Lord',
    layer: 'ground',
    coreW: 18,
    coreH: 18,
    twoLayer: true,
    turretPivot: [0, 0, 5.4],
    parts: [
      // 4 tall spider-like ivory bone-arch walker legs
      seg('bone', [2.0, -2.2, 4.8], [4.4, -4.8, 3.8], 1.0, 0.75, 'legFL'),
      seg('steel', [4.4, -4.8, 3.8], [4.8, -5.2, 0.4], 0.8, 0.5, 'legFL'),
      seg('bone', [2.0, 2.2, 4.8], [4.4, 4.8, 3.8], 1.0, 0.75, 'legFR'),
      seg('steel', [4.4, 4.8, 3.8], [4.8, 5.2, 0.4], 0.8, 0.5, 'legFR'),
      seg('bone', [-2.0, -2.2, 4.8], [-4.4, -4.8, 3.8], 1.0, 0.75, 'legBL'),
      seg('steel', [-4.4, -4.8, 3.8], [-4.8, -5.2, 0.4], 0.8, 0.5, 'legBL'),
      seg('bone', [-2.0, 2.2, 4.8], [-4.4, 4.8, 3.8], 1.0, 0.75, 'legBR'),
      seg('steel', [-4.4, 4.8, 3.8], [-4.8, 5.2, 0.4], 0.8, 0.5, 'legBR'),
      orb('steel', [0, 0, 4.8], [3.6, 3.6, 1.8]),
      orb('team', [0, 0, 4.2], [2.2, 2.2, 1.2], 'bob', true),
    ],
    turretParts: [
      // Obsidian bone-spired throne palanquin + crowned lich skull + void-teal soul-cannon
      box('steel', [-1.2, 0, 2.6], [3.2, 4.6, 4.2]),
      seg('bone', [-2.4, -2.2, 4.4], [-3.4, -3.2, 7.6], 0.75, 0.3),
      seg('bone', [-2.4, 2.2, 4.4], [-3.4, 3.2, 7.6], 0.75, 0.3),
      orb('bone', [0.6, 0, 4.4], [1.7, 1.7, 1.6]),
      orb('cyan', [2.0, -0.7, 4.5], [0.55, 0.55, 0.55], 'none', true),
      orb('cyan', [2.0, 0.7, 4.5], [0.55, 0.55, 0.55], 'none', true),
      seg('team', [0.6, 0, 2.2], [6.6, 0, 2.2], 1.3, 0.85, 'recoil'),
      orb('cyan', [6.8, 0, 2.2], [1.1, 1.1, 1.1], 'recoil', true),
      orb('muzzle', [7.8, 0, 2.2], [1.6, 1.3, 1.3], 'muzzle', true),
    ],
  },

  // HE3: Abyssal Seraph — 4-Winged Eldritch Angel w/ Giant Floating Watcher Eye Inside Bone Ring
  {
    id: 'HE3',
    name: 'Abyssal Seraph',
    faction: 'eldritch',
    role: 'Hero Watcher',
    layer: 'air',
    coreW: 17,
    coreH: 16,
    baseOffsetY: 5,
    parts: [
      // Tapered ethereal obsidian/violet spectral body
      seg('steel', [0, 0, 0.8], [0, 0, 5.2], 0.6, 2.0, 'bob'),
      // Four sweeping jagged seraph wings (upper + lower pairs!)
      { kind: 'wing', mat: 'team', a: [-0.4, -1.4, 6.2], b: [-4.6, -7.2, 10.0], c: [-4.2, -3.0, 5.6], thickness: 0.6, anim: 'wingL' },
      { kind: 'wing', mat: 'steel', a: [-0.6, -1.4, 4.4], b: [-4.8, -6.2, 4.6], c: [-4.2, -2.4, 1.6], thickness: 0.6, anim: 'wingL' },
      { kind: 'wing', mat: 'team', a: [-0.4, 1.4, 6.2], b: [-4.6, 7.2, 10.0], c: [-4.2, 3.0, 5.6], thickness: 0.6, anim: 'wingR' },
      { kind: 'wing', mat: 'steel', a: [-0.6, 1.4, 4.4], b: [-4.8, 6.2, 4.6], c: [-4.2, 2.4, 1.6], thickness: 0.6, anim: 'wingR' },
      // Iconic Ophanim spiked bone ring framing a giant glowing void-teal Watcher Eye!
      { kind: 'ring', x: 0.6, y: 0, z: 7.4, vertical: true, r: 3.4, tube: 0.6, mat: 'bone', anim: 'bob' },
      orb('cyan', [1.2, 0, 7.4], [2.1, 2.1, 2.1], 'bob', true),
      orb('steel', [2.8, 0, 7.4], [0.7, 0.9, 1.1], 'bob'), // Slit pupil
      orb('muzzle', [4.4, 0, 7.4], [1.6, 1.3, 1.3], 'muzzle', true),
    ],
  },

  // HE4: Plague Cantor — Hunched Ribbed Cathedral Cloak w/ Swinging Violet Censer Bell
  {
    id: 'HE4',
    name: 'Plague Cantor',
    faction: 'eldritch',
    role: 'Hero Necromancer',
    layer: 'ground',
    coreW: 16,
    coreH: 16,
    parts: [
      seg('steel', [-0.6, 0, 0.8], [0, 0, 6.4], 3.1, 1.9, 'bob'),
      // Arching dorsal cathedral-rib bone cage over hunched shoulders
      seg('bone', [-1.8, -2.0, 5.2], [-2.4, -2.4, 9.8], 0.7, 0.4),
      seg('bone', [-1.8, 2.0, 5.2], [-2.4, 2.4, 9.8], 0.7, 0.4),
      seg('bone', [-2.4, -2.4, 9.8], [0.4, 0, 10.8], 0.65, 0.45),
      seg('bone', [-2.4, 2.4, 9.8], [0.4, 0, 10.8], 0.65, 0.45),
      // Hunched hooded skull-visage
      orb('steel', [1.2, 0, 7.4], [1.8, 1.9, 1.7]),
      orb('cyan', [2.6, 0, 7.3], [0.6, 1.2, 0.65], 'none', true),
      // Crooked bell-staff extending forward with a massive swinging violet censer bell!
      seg('bone', [0.6, 2.4, 2.2], [4.6, 2.6, 9.2], 0.65, 0.55, 'swingR'),
      seg('steel', [4.6, 2.6, 9.2], [5.8, 2.6, 6.2], 0.4, 0.4, 'swingR'),
      orb('team', [5.8, 2.6, 5.0], [1.5, 1.5, 1.8], 'swingR', true),
      orb('cyan', [5.8, 2.6, 3.6], [1.0, 1.0, 0.9], 'bob', true),
      orb('muzzle', [6.8, 2.6, 5.0], [1.5, 1.2, 1.2], 'muzzle', true),
    ],
  },

  // HE5: Grave-Knight Revenant — Broad Horned Obsidian/Bone Champion w/ Violet Banner & Greatsword
  {
    id: 'HE5',
    name: 'Grave-Knight Revenant',
    faction: 'eldritch',
    role: 'Hero Champion',
    layer: 'ground',
    coreW: 17,
    coreH: 16,
    parts: [
      // Heavy armored greaves
      seg('steel', [0.2, -2.0, 3.8], [0.5, -2.2, 0.4], 1.05, 0.95, 'legFL'),
      seg('steel', [-0.2, 2.0, 3.8], [-0.5, 2.2, 0.4], 1.05, 0.95, 'legFR'),
      // Broad jagged obsidian + bone rib-plate cuirass
      box('steel', [0, 0, 5.8], [3.6, 4.6, 3.4]),
      seg('bone', [0, -2.8, 7.2], [-1.0, -4.4, 9.0], 1.0, 0.4),
      seg('bone', [0, 2.8, 7.2], [-1.0, 4.4, 9.0], 1.0, 0.4),
      // Tattered violet war-banner flying high from back pole!
      seg('bone', [-2.2, -1.0, 5.4], [-2.8, -1.0, 11.4], 0.45, 0.35),
      { kind: 'wing', mat: 'team', a: [-2.8, -1.0, 11.2], b: [-6.4, -1.2, 9.6], c: [-5.4, -1.0, 6.2], thickness: 0.55, anim: 'tail', glow: true },
      // Horned crowned dread-helm w/ twin void-teal visor eyes
      orb('steel', [0.3, 0, 8.8], [1.9, 1.9, 1.8]),
      orb('cyan', [1.9, -0.7, 8.8], [0.55, 0.55, 0.55], 'none', true),
      orb('cyan', [1.9, 0.7, 8.8], [0.55, 0.55, 0.55], 'none', true),
      seg('bone', [0.4, -1.4, 9.8], [1.8, -3.0, 11.8], 0.65, 0.25),
      seg('bone', [0.4, 1.4, 9.8], [1.8, 3.0, 11.8], 0.65, 0.25),
      // Colossal glowing void-teal Runic Greatsword held forward!
      seg('bone', [0.8, 2.8, 5.4], [2.4, 2.8, 5.6], 0.9, 0.8, 'swingR'),
      seg('cyan', [2.4, 2.8, 5.6], [7.6, 1.6, 7.0], 1.25, 0.35, 'swingR'),
      orb('muzzle', [7.6, 1.6, 7.0], [1.5, 1.2, 1.2], 'muzzle', true),
    ],
  },
];
