export type FriendlyFireKind = 'none' | 'knockback' | 'lethal'
export type TargetProfile = 'single' | 'swarm' | 'utility'
export type ArmorTier = 'light' | 'medium' | 'heavy' | 'siege'
export type StratagemCategory = 'orbital' | 'defense' | 'reinforce' | 'tactical'
export type StratagemArrow = 'U' | 'D' | 'L' | 'R'

export type StratagemId =
  | 'micro-nova'
  | 'railcannon'
  | 'cluster-airburst'
  | 'emp-dome'
  | 'autocannon-pod'
  | 'tesla-spire'
  | 'marine-pod'
  | 'tank-airlift'
  | 'recon-flare'
  | 'nano-repair'
  | 'seaf-barrage'
  | 'hellbomb-nuke'

export interface StrikeWingConfig {
  /** Eagle-style sorties available before flying back to rearm */
  readonly maxCharges: number
  /** Short recharge delay between individual Eagle sorties (ticks) */
  readonly betweenUseTicks: number
  /** Full reload duration when empty or manually rearmed (ticks) */
  readonly rearmTicks: number
}

export type StratagemFactionId = 'vanguard' | 'neutral' | 'solaris'

export interface StratagemDoctrine {
  readonly id: StratagemFactionId
  readonly label: string
  readonly techTag: string
  readonly accent: string
  readonly secondary: string
  readonly stratagemIds: readonly StratagemId[]
}

export const STRATAGEM_DOCTRINES: readonly StratagemDoctrine[] = [
  {
    id: 'vanguard',
    label: 'Vanguard',
    techTag: 'Orbital Drop & Armor',
    accent: '#4db8ff',
    secondary: '#9ad8ff',
    stratagemIds: ['marine-pod', 'autocannon-pod', 'tank-airlift', 'nano-repair'],
  },
  {
    id: 'neutral',
    label: 'Frontier',
    techTag: 'Strike Wing & Ordnance',
    accent: '#ff9642',
    secondary: '#ffd24c',
    stratagemIds: ['micro-nova', 'cluster-airburst', 'seaf-barrage', 'hellbomb-nuke'],
  },
  {
    id: 'solaris',
    label: 'Solaris',
    techTag: 'Sun-Prism & Arc Energy',
    accent: '#ffd24c',
    secondary: '#4df8ff',
    stratagemIds: ['railcannon', 'emp-dome', 'tesla-spire', 'recon-flare'],
  },
]

export const STRATAGEM_DOCTRINE_BY_ID: Readonly<Record<StratagemFactionId, StratagemDoctrine>> = Object.fromEntries(
  STRATAGEM_DOCTRINES.map((d) => [d.id, d]),
) as Record<StratagemFactionId, StratagemDoctrine>

export interface StratagemDef {
  readonly id: StratagemId
  readonly name: string
  readonly shortName: string
  readonly faction: StratagemFactionId
  readonly category: StratagemCategory
  /** 1. Standard cooldown in 30 Hz sim ticks (ignored for Strike Wing cards which use betweenUseTicks/rearmTicks) */
  readonly cooldownTicks: number
  /** 2. Visible orbital laser activation / calldown delay in 30 Hz sim ticks */
  readonly calldownTicks: number
  /** 3. Gear/Rig slot lock (like HD2 Backpack slot): occupies Hero's Passive Slot while deployed/linked */
  readonly occupiesPassiveSlot: boolean
  /** 4. Strict mission use limit (like HD2 Orbital Laser); null = unlimited */
  readonly maxUses: number | null
  /** 5. Eagle-style multi-charge Strike Wing with short between-use delay + manual/auto Rearm */
  readonly strikeWing?: StrikeWingConfig
  /** True for non-loadout Special Stratagems (mission-granted or location-specific) */
  readonly mapBonusOnly?: boolean
  /** Origin category for non-loadout Special Stratagems */
  readonly specialSource?: 'mission' | 'location'
  /** Location trigger radius (world px) for location-specific Special Stratagems */
  readonly locationRadiusPx?: number
  /** World-pixel effect radius */
  readonly radiusPx: number
  readonly friendlyFire: FriendlyFireKind
  readonly targetProfile: TargetProfile
  readonly armorPen: ArmorTier
  readonly damage: number
  readonly overkillsHusk: boolean
  readonly accentColor: string
  readonly badge: string
  readonly summary: string
  /** Helldivers-style directional dial code (prefix-free across all stratagems). */
  readonly dialCode: readonly StratagemArrow[]
}

export const SIM_TICK_RATE = 30
export const MISSION_RESOURCE_QUOTA = 300
export const HARVESTER_REBUILD_COST = 40
export const EAGLE_REARM_TICKS = 30 * 20

export type FieldUpgradeId = 'harvester-mk2' | 'rearm-bay' | 'hero-overdrive'

export interface FieldUpgradeDef {
  readonly id: FieldUpgradeId
  readonly name: string
  readonly shortName: string
  readonly cost: number
  readonly summary: string
  readonly accent: string
}

export const FIELD_UPGRADES: readonly FieldUpgradeDef[] = [
  {
    id: 'harvester-mk2',
    name: 'Harvester Mk.II',
    shortName: 'Harvesters',
    cost: 60,
    summary: 'Repairs Harvesters, +100 HP & +45% crystal yield',
    accent: '#4df5b4',
  },
  {
    id: 'rearm-bay',
    name: 'Valkyrie Hangar',
    shortName: 'Hangar',
    cost: 75,
    summary: '−25% Skycall cooldowns & Valkyrie Wing rearm',
    accent: '#ffd24c',
  },
  {
    id: 'hero-overdrive',
    name: 'Hero Overdrive',
    shortName: 'Overdrive',
    cost: 90,
    summary: '+30% Hero passive attack damage & +60 Max HP',
    accent: '#ff6b6b',
  },
]

export const UPGRADE_BY_ID: Readonly<Record<FieldUpgradeId, FieldUpgradeDef>> = Object.fromEntries(
  FIELD_UPGRADES.map((u) => [u.id, u]),
) as Record<FieldUpgradeId, FieldUpgradeDef>

export const STRATAGEMS: readonly StratagemDef[] = [
  // ---- FRONTIER (Hazard Orange / Molten Amber — Valkyrie Wing & Heavy Ordnance) ----
  {
    id: 'micro-nova',
    name: 'Sunburst Warhead',
    shortName: 'Sunburst',
    faction: 'neutral',
    category: 'orbital',
    cooldownTicks: 600,
    calldownTicks: 102,
    occupiesPassiveSlot: false,
    maxUses: null,
    strikeWing: { maxCharges: 2, betweenUseTicks: 165, rearmTicks: EAGLE_REARM_TICKS },
    radiusPx: 46,
    friendlyFire: 'lethal',
    targetProfile: 'swarm',
    armorPen: 'siege',
    damage: 340,
    overkillsHusk: true,
    accentColor: '#ff9642',
    badge: 'VALKYRIE x2 · FF!',
    summary: 'Frontier Valkyrie bomb (2 sorties) deletes guards & Risen husks. Rearm to refill.',
    dialCode: ['U', 'R', 'D', 'D', 'D'],
  },
  {
    id: 'cluster-airburst',
    name: 'Cluster Airburst',
    shortName: 'Cluster',
    faction: 'neutral',
    category: 'orbital',
    cooldownTicks: 480,
    calldownTicks: 60,
    occupiesPassiveSlot: false,
    maxUses: null,
    strikeWing: { maxCharges: 3, betweenUseTicks: 120, rearmTicks: EAGLE_REARM_TICKS },
    radiusPx: 40,
    friendlyFire: 'lethal',
    targetProfile: 'swarm',
    armorPen: 'light',
    damage: 115,
    overkillsHusk: true,
    accentColor: '#ff9642',
    badge: 'VALKYRIE x3 · FF!',
    summary: 'Frontier Valkyrie sweep (3 sorties) shreds swarms & husks. Rearm to refill.',
    dialCode: ['U', 'R', 'D', 'R'],
  },
  {
    id: 'seaf-barrage',
    name: 'Bastion Artillery',
    shortName: 'Bastion Shell',
    faction: 'neutral',
    category: 'orbital',
    cooldownTicks: 270,
    calldownTicks: 78,
    occupiesPassiveSlot: false,
    maxUses: 5,
    mapBonusOnly: true,
    specialSource: 'mission',
    radiusPx: 50,
    friendlyFire: 'lethal',
    targetProfile: 'swarm',
    armorPen: 'siege',
    damage: 310,
    overkillsHusk: true,
    accentColor: '#ff9642',
    badge: 'SECTOR x5 · FF!',
    summary: 'Frontier sector artillery battery (5 siege shells). Huge blast radius — stand clear!',
    dialCode: ['R', 'U', 'U', 'D'],
  },
  {
    id: 'hellbomb-nuke',
    name: 'Rift Breacher',
    shortName: 'Breacher',
    faction: 'neutral',
    category: 'orbital',
    cooldownTicks: 450,
    calldownTicks: 120,
    occupiesPassiveSlot: false,
    maxUses: null,
    mapBonusOnly: true,
    specialSource: 'location',
    locationRadiusPx: 72,
    radiusPx: 62,
    friendlyFire: 'lethal',
    targetProfile: 'single',
    armorPen: 'siege',
    damage: 980,
    overkillsHusk: true,
    accentColor: '#ff9642',
    badge: 'ZONE CHARGE · FF!',
    summary: 'Frontier demolition charge armed inside a Rift Monolith zone. Drop & sprint clear!',
    dialCode: ['D', 'U', 'L', 'D', 'U', 'R'],
  },
  // ---- SOLARIS (Sun-Gold & Electric Cyan — Orbital Prisms, Arc & Astral Tech) ----
  {
    id: 'railcannon',
    name: 'Orbital Railcannon',
    shortName: 'Railcannon',
    faction: 'solaris',
    category: 'orbital',
    cooldownTicks: 720,
    calldownTicks: 45,
    occupiesPassiveSlot: false,
    maxUses: 3,
    radiusPx: 26,
    friendlyFire: 'none',
    targetProfile: 'single',
    armorPen: 'siege',
    damage: 440,
    overkillsHusk: true,
    accentColor: '#ffd24c',
    badge: '3 USES · BOSS',
    summary: 'Solaris pinpoint sun-prism beam auto-locks heaviest armor & bosses. Zero friendly fire.',
    dialCode: ['R', 'U', 'D', 'D', 'R'],
  },
  {
    id: 'emp-dome',
    name: 'EMP Static Dome',
    shortName: 'EMP Dome',
    faction: 'solaris',
    category: 'orbital',
    cooldownTicks: 450,
    calldownTicks: 42,
    occupiesPassiveSlot: false,
    maxUses: null,
    radiusPx: 44,
    friendlyFire: 'knockback',
    targetProfile: 'utility',
    armorPen: 'light',
    damage: 25,
    overkillsHusk: false,
    accentColor: '#ffd24c',
    badge: 'STUN 6s',
    summary: 'Solaris prism static field freezes hordes, strips boss shields & halts Risen timers.',
    dialCode: ['R', 'R', 'L', 'D'],
  },
  {
    id: 'tesla-spire',
    name: 'Tesla Arc Spire',
    shortName: 'Tesla Spire',
    faction: 'solaris',
    category: 'defense',
    cooldownTicks: 600,
    calldownTicks: 72,
    occupiesPassiveSlot: true,
    maxUses: null,
    radiusPx: 38,
    friendlyFire: 'lethal',
    targetProfile: 'swarm',
    armorPen: 'medium',
    damage: 90,
    overkillsHusk: true,
    accentColor: '#ffd24c',
    badge: 'RIG · ARC · FF!',
    summary: 'Solaris high-voltage arc obelisk slams down with a sky-bolt & chains lightning to 4 targets.',
    dialCode: ['D', 'U', 'R', 'L', 'R'],
  },
  {
    id: 'recon-flare',
    name: 'Recon Flare Sat',
    shortName: 'Recon Flare',
    faction: 'solaris',
    category: 'tactical',
    cooldownTicks: 360,
    calldownTicks: 33,
    occupiesPassiveSlot: false,
    maxUses: null,
    radiusPx: 120,
    friendlyFire: 'none',
    targetProfile: 'utility',
    armorPen: 'light',
    damage: 0,
    overkillsHusk: false,
    accentColor: '#ffd24c',
    badge: 'REVEAL FOW',
    summary: 'Solaris astral prism flare burns away Fog of War for 18s & marks enemies for +25% dmg.',
    dialCode: ['U', 'R', 'U'],
  },
  // ---- VANGUARD (Cobalt Blue & Steel — Drop Pods, Armor & Field Logistics) ----
  {
    id: 'marine-pod',
    name: 'Drop-Pod Squad',
    shortName: 'Drop Squad',
    faction: 'vanguard',
    category: 'reinforce',
    cooldownTicks: 540,
    calldownTicks: 66,
    occupiesPassiveSlot: false,
    maxUses: null,
    radiusPx: 14,
    friendlyFire: 'knockback',
    targetProfile: 'swarm',
    armorPen: 'light',
    damage: 110,
    overkillsHusk: false,
    accentColor: '#4db8ff',
    badge: '+3 TROOPS',
    summary: 'Vanguard orbital drop pods deploy 3 troopers tethered to your Hero Commander.',
    dialCode: ['U', 'D', 'R', 'L'],
  },
  {
    id: 'autocannon-pod',
    name: 'Autocannon Turret',
    shortName: 'Sentry Pod',
    faction: 'vanguard',
    category: 'defense',
    cooldownTicks: 540,
    calldownTicks: 72,
    occupiesPassiveSlot: true,
    maxUses: null,
    radiusPx: 14,
    friendlyFire: 'knockback',
    targetProfile: 'single',
    armorPen: 'medium',
    damage: 140,
    overkillsHusk: false,
    accentColor: '#4db8ff',
    badge: 'RIG · TURRET',
    summary: 'Vanguard rotating kinetic sentry turret. Remote link occupies Hero Passive Slot.',
    dialCode: ['D', 'U', 'R', 'U'],
  },
  {
    id: 'tank-airlift',
    name: 'Siege Tank Airlift',
    shortName: 'Siege Tank',
    faction: 'vanguard',
    category: 'reinforce',
    cooldownTicks: 960,
    calldownTicks: 105,
    occupiesPassiveSlot: true,
    maxUses: 2,
    radiusPx: 18,
    friendlyFire: 'knockback',
    targetProfile: 'single',
    armorPen: 'heavy',
    damage: 180,
    overkillsHusk: true,
    accentColor: '#4db8ff',
    badge: 'RIG · 2 USES',
    summary: 'Vanguard VTOL Dropship airlifts a heavy 2-layer Siege Tank (2 uses, Passive Slot).',
    dialCode: ['L', 'D', 'R', 'U', 'D'],
  },
  {
    id: 'nano-repair',
    name: 'Nano-Repair Drop',
    shortName: 'Nano-Heal',
    faction: 'vanguard',
    category: 'tactical',
    cooldownTicks: 600,
    calldownTicks: 48,
    occupiesPassiveSlot: false,
    maxUses: 4,
    radiusPx: 42,
    friendlyFire: 'none',
    targetProfile: 'utility',
    armorPen: 'light',
    damage: 0,
    overkillsHusk: false,
    accentColor: '#4db8ff',
    badge: '4 USES · HEAL',
    summary: 'Vanguard med-pod repairs Heroes, Harvesters & squads and restores +1 Reinforce charge.',
    dialCode: ['U', 'L', 'D', 'U'],
  },
]

export const STRATAGEM_BY_ID: Readonly<Record<StratagemId, StratagemDef>> = Object.fromEntries(
  STRATAGEMS.map((s) => [s.id, s]),
) as Record<StratagemId, StratagemDef>

/** 4 Starter Skycalls unlocked immediately for fresh recruits (also used in Boot Camp). */
export const STARTER_SKYCALL_IDS: readonly [StratagemId, StratagemId, StratagemId, StratagemId] = [
  'cluster-airburst',
  'marine-pod',
  'autocannon-pod',
  'nano-repair',
]

/** All 10 loadout-equippable Skycalls (excludes map-granted Bastion Artillery & zone Rift Breacher). */
export const LOADOUT_SKYCALL_IDS: readonly StratagemId[] = STRATAGEMS.filter((s) => !s.mapBonusOnly).map((s) => s.id)

/** Permanent unlock cost in Bounty Marks (0 = starter / free sector special). */
export const SKYCALL_UNLOCK_COST: Readonly<Record<StratagemId, number>> = {
  'cluster-airburst': 0,
  'marine-pod': 0,
  'autocannon-pod': 0,
  'nano-repair': 0,
  'seaf-barrage': 0,
  'hellbomb-nuke': 0,
  'recon-flare': 100,
  'emp-dome': 140,
  'micro-nova': 180,
  'tesla-spire': 220,
  railcannon: 260,
  'tank-airlift': 320,
}

export type CruiserModuleId = 'rearm-catapult' | 'beacon-relay' | 'hull-plating' | 'ordnance-bay'

export interface CruiserModuleDef {
  readonly id: CruiserModuleId
  readonly name: string
  readonly shortName: string
  readonly maxTier: number
  readonly costs: readonly [number, number]
  readonly tierLabels: readonly [string, string]
  readonly summary: string
  readonly accent: string
}

/** 4 Permanent Orbital Cruiser Modules purchased with Rift Shards. */
export const CRUISER_MODULES: readonly CruiserModuleDef[] = [
  {
    id: 'rearm-catapult',
    name: 'Valkyrie Launch Rails',
    shortName: 'Launch Rails',
    maxTier: 2,
    costs: [3, 6],
    tierLabels: ['−10% CD & Rearm', '−20% CD & Rearm'],
    summary: 'Cuts all Skycall cooldowns and Valkyrie Wing rearm times.',
    accent: '#ffd24c',
  },
  {
    id: 'beacon-relay',
    name: 'Orbital Beacon Relay',
    shortName: 'Beacon Relay',
    maxTier: 2,
    costs: [3, 6],
    tierLabels: ['+18px Throw Range', '+36px Throw Range'],
    summary: 'Extends Hero Skycall beacon throw radius across every sector.',
    accent: '#4db8ff',
  },
  {
    id: 'hull-plating',
    name: 'Drop-Pod Bulkheads',
    shortName: 'Bulkheads',
    maxTier: 2,
    costs: [3, 6],
    tierLabels: ['+40 HP & +1 Drop', '+80 HP & +2 Drops'],
    summary: 'Boosts Hero Max HP and adds bonus squad reinforcement pods.',
    accent: '#4df5b4',
  },
  {
    id: 'ordnance-bay',
    name: 'Expanded Ordnance Bay',
    shortName: 'Ordnance Bay',
    maxTier: 2,
    costs: [4, 8],
    tierLabels: ['+35 Salvage & +1 Use', '+70 Salvage & +2 Uses'],
    summary: 'Starts missions with bonus Salvage and extra limited Skycall uses.',
    accent: '#ff9642',
  },
]

export const CRUISER_MODULE_BY_ID: Readonly<Record<CruiserModuleId, CruiserModuleDef>> = Object.fromEntries(
  CRUISER_MODULES.map((m) => [m.id, m]),
) as Record<CruiserModuleId, CruiserModuleDef>

/**
 * Resolve a guaranteed valid 4-card Skycall deck respecting unlocked Skycalls.
 * Boot Camp always uses the 4 starter Skycalls; live drops honor customDeck or
 * the Hero's defaultDeck filtered to unlocked cards (backfilled from starters).
 */
export function resolveEffectiveDeck(
  chassisId: HeroChassisId,
  unlockedIds: readonly StratagemId[],
  customDeck: readonly StratagemId[] | null,
  tutorialMode = false,
): readonly [StratagemId, StratagemId, StratagemId, StratagemId] {
  if (tutorialMode) return STARTER_SKYCALL_IDS
  const unlocked = new Set<StratagemId>([...STARTER_SKYCALL_IDS, ...unlockedIds])
  const out: StratagemId[] = []
  const pushValid = (sid: StratagemId) => {
    const def = STRATAGEM_BY_ID[sid]
    if (!def || def.mapBonusOnly) return
    if (!unlocked.has(sid)) return
    if (out.includes(sid)) return
    if (out.length < 4) out.push(sid)
  }
  if (customDeck) {
    for (const sid of customDeck) pushValid(sid)
  }
  const ch = CHASSIS_BY_ID[chassisId]
  for (const sid of ch.defaultDeck) pushValid(sid)
  for (const sid of STARTER_SKYCALL_IDS) pushValid(sid)
  return [out[0]!, out[1]!, out[2]!, out[3]!]
}

export type HeroFactionId = 'vanguard' | 'solaris' | 'kraxen' | 'neutral' | 'eldritch'

export const HERO_FACTIONS: ReadonlyArray<{
  readonly id: HeroFactionId
  readonly label: string
  readonly shortLabel: string
  readonly accent: string
}> = [
  { id: 'vanguard', label: 'Vanguard', shortLabel: 'Vanguard', accent: '#4db8ff' },
  { id: 'solaris', label: 'Solaris', shortLabel: 'Solaris', accent: '#ffd24c' },
  { id: 'kraxen', label: 'Kraxen', shortLabel: 'Kraxen', accent: '#ff66c4' },
  { id: 'neutral', label: 'Frontier', shortLabel: 'Frontier', accent: '#ff9642' },
  { id: 'eldritch', label: 'Hollow Choir', shortLabel: 'Hollow', accent: '#c87dff' },
]

export type HeroChassisId =
  // Vanguard (5)
  | 'marshal'
  | 'valkyrie-captain'
  | 'ghost-sniper'
  | 'aegis-dread'
  | 'pyro-medic'
  // Solaris (5)
  | 'templar'
  | 'sun-dragoon'
  | 'eclipse-blade'
  | 'astral-oracle'
  | 'dawn-bastion'
  // Kraxen (5)
  | 'brood-alpha'
  | 'venom-matriarch'
  | 'ravager-beetle'
  | 'spine-stalker'
  | 'spore-shaman'
  // Frontier / Neutral (5)
  | 'siege-tech'
  | 'dust-outlaw'
  | 'forge-smith'
  | 'chrono-tinker'
  | 'canyon-falconer'
  // Hollow Choir / Eldritch (5)
  | 'rift-exorcist'
  | 'ossuary-sovereign'
  | 'abyssal-seraph'
  | 'plague-cantor'
  | 'grave-knight'

export type PassiveModId =
  | 'command-aura'
  | 'fast-uplink'
  | 'servo-arm'
  | 'nano-plating'
  | 'overcharge-core'
  | 'thruster-pack'

export interface PassiveModDef {
  readonly id: PassiveModId
  readonly name: string
  readonly shortName: string
  readonly summary: string
  readonly accent: string
  readonly bonusHp: number
  readonly regenPerHalfSec: number
  readonly throwBonusPx: number
  readonly sightBonusTiles: number
  readonly calldownPct: number
  readonly cooldownPct: number
  readonly damagePct: number
  readonly penStepUp: boolean
  readonly overkillsHusk: boolean
  readonly speedPct: number
  readonly betweenUsePct: number
  readonly squadAura: boolean
}

/**
 * 6 Universal Passives — equippable in the Passive Slot of ANY of the 25 Heroes!
 * Note: Rig-Slot Stratagems (Sentry Pod, Tesla Coil, Siege Tank) temporarily occupy
 * this slot while their active remote link is deployed on the battlefield.
 */
export const PASSIVE_MODS: readonly PassiveModDef[] = [
  {
    id: 'command-aura',
    name: 'Tactical Cadence',
    shortName: 'Cadence',
    summary: 'Nearby allied squads fire +25% faster',
    accent: '#4db8ff',
    bonusHp: 0,
    regenPerHalfSec: 0,
    throwBonusPx: 0,
    sightBonusTiles: 0,
    calldownPct: 100,
    cooldownPct: 100,
    damagePct: 100,
    penStepUp: false,
    overkillsHusk: false,
    speedPct: 100,
    betweenUsePct: 100,
    squadAura: true,
  },
  {
    id: 'fast-uplink',
    name: 'Orbital Relay',
    shortName: 'Relay',
    summary: '−20% Skycall drop delay & −15% cooldown/rearm',
    accent: '#ffd24c',
    bonusHp: 0,
    regenPerHalfSec: 0,
    throwBonusPx: 0,
    sightBonusTiles: 0,
    calldownPct: 80,
    cooldownPct: 85,
    damagePct: 100,
    penStepUp: false,
    overkillsHusk: false,
    speedPct: 100,
    betweenUsePct: 100,
    squadAura: false,
  },
  {
    id: 'servo-arm',
    name: 'Servo-Thrower',
    shortName: 'Thrower',
    summary: '+28px Skycall throw range & +2 Fog sight',
    accent: '#a8ff60',
    bonusHp: 0,
    regenPerHalfSec: 0,
    throwBonusPx: 28,
    sightBonusTiles: 2,
    calldownPct: 100,
    cooldownPct: 100,
    damagePct: 100,
    penStepUp: false,
    overkillsHusk: false,
    speedPct: 100,
    betweenUsePct: 100,
    squadAura: false,
  },
  {
    id: 'nano-plating',
    name: 'Reactive Plating',
    shortName: 'Plating',
    summary: '+80 Max HP & regenerates +6 HP/s out of combat',
    accent: '#4df5b4',
    bonusHp: 80,
    regenPerHalfSec: 3,
    throwBonusPx: 0,
    sightBonusTiles: 0,
    calldownPct: 100,
    cooldownPct: 100,
    damagePct: 100,
    penStepUp: false,
    overkillsHusk: false,
    speedPct: 100,
    betweenUsePct: 100,
    squadAura: false,
  },
  {
    id: 'overcharge-core',
    name: 'Overcharge Rounds',
    shortName: 'Overcharge',
    summary: '+25% attack dmg, +1 armor pen & purges Husks',
    accent: '#ff6b6b',
    bonusHp: 0,
    regenPerHalfSec: 0,
    throwBonusPx: 0,
    sightBonusTiles: 0,
    calldownPct: 100,
    cooldownPct: 100,
    damagePct: 125,
    penStepUp: true,
    overkillsHusk: true,
    speedPct: 100,
    betweenUsePct: 100,
    squadAura: false,
  },
  {
    id: 'thruster-pack',
    name: 'Kinetic Stride',
    shortName: 'Stride',
    summary: '+18% Hero speed & −20% Valkyrie sortie delay',
    accent: '#c87dff',
    bonusHp: 0,
    regenPerHalfSec: 0,
    throwBonusPx: 0,
    sightBonusTiles: 0,
    calldownPct: 100,
    cooldownPct: 100,
    damagePct: 100,
    penStepUp: false,
    overkillsHusk: false,
    speedPct: 118,
    betweenUsePct: 80,
    squadAura: false,
  },
]

export const PASSIVE_BY_ID: Readonly<Record<PassiveModId, PassiveModDef>> = Object.fromEntries(
  PASSIVE_MODS.map((p) => [p.id, p]),
) as Record<PassiveModId, PassiveModDef>

export function stepUpArmorPen(pen: ArmorTier): ArmorTier {
  if (pen === 'light') return 'medium'
  if (pen === 'medium') return 'heavy'
  return 'siege'
}

export interface HeroChassisDef {
  readonly id: HeroChassisId
  readonly faction: HeroFactionId
  readonly factionName: string
  readonly name: string
  readonly shortName: string
  readonly roleTag: string
  readonly spriteId: string
  readonly twoLayer: boolean
  readonly isAir: boolean
  /** Intrinsic Hero defense */
  readonly armor: ArmorTier
  readonly maxHp: number
  /** Intrinsic Hero passive attack */
  readonly weaponName: string
  readonly armorPen: ArmorTier
  readonly rangePx: number
  readonly damage: number
  readonly atkPeriod: number
  readonly projectileKind: 'bullet' | 'shell' | 'void-lance' | 'tesla-arc'
  readonly projectileColor: string
  readonly overkillsHusk: boolean
  /** Intrinsic mobility & vision */
  readonly speedFx: number
  readonly sightTiles: number
  /** Base Stratagem beacon throw / summon radius around Hero Commander in world px */
  readonly throwRangePx: number
  readonly accent: string
  readonly perk: string
  /** 6-card Clash Royale cycling deck (4 in hand + 2 queued) */
  readonly defaultDeck: readonly [StratagemId, StratagemId, StratagemId, StratagemId, StratagemId, StratagemId]
}

export const HIGH_GROUND_THROW_BONUS_PX = 32
export const RECON_FLARE_RANGE_BONUS_PX = 160

export const HERO_CHASSIS: readonly HeroChassisDef[] = [
  // ===================== VANGUARD (HV1..HV5) =====================
  {
    id: 'marshal',
    faction: 'vanguard',
    factionName: 'Vanguard',
    name: 'Vanguard Marshal',
    shortName: 'Marshal',
    roleTag: 'Command',
    spriteId: 'HV1',
    twoLayer: false,
    isAir: false,
    armor: 'medium',
    maxHp: 325,
    weaponName: 'Twin-Rail Carbine',
    armorPen: 'medium',
    speedFx: 465,
    rangePx: 70,
    damage: 22,
    atkPeriod: 17,
    sightTiles: 10,
    throwRangePx: 118,
    projectileKind: 'bullet',
    projectileColor: '#ffe17a',
    overkillsHusk: false,
    accent: '#4db8ff',
    perk: 'Balanced mid-range carbine & medium power armor',
    defaultDeck: ['cluster-airburst', 'marine-pod', 'micro-nova', 'recon-flare', 'autocannon-pod', 'nano-repair'],
  },
  {
    id: 'valkyrie-captain',
    faction: 'vanguard',
    factionName: 'Vanguard',
    name: 'Valkyrie Jump-Captain',
    shortName: 'Valkyrie',
    roleTag: 'Jump-Jet',
    spriteId: 'HV2',
    twoLayer: false,
    isAir: true,
    armor: 'light',
    maxHp: 270,
    weaponName: 'Twin Plasma SMGs',
    armorPen: 'medium',
    speedFx: 560,
    rangePx: 66,
    damage: 19,
    atkPeriod: 12,
    sightTiles: 12,
    throwRangePx: 126,
    projectileKind: 'bullet',
    projectileColor: '#72d8ff',
    overkillsHusk: false,
    accent: '#4db8ff',
    perk: 'Flies over water/cliffs with rapid twin SMGs',
    defaultDeck: ['cluster-airburst', 'recon-flare', 'emp-dome', 'marine-pod', 'micro-nova', 'nano-repair'],
  },
  {
    id: 'ghost-sniper',
    faction: 'vanguard',
    factionName: 'Vanguard',
    name: 'Ghost Recon-Sniper',
    shortName: 'Ghost',
    roleTag: 'Marksman',
    spriteId: 'HV3',
    twoLayer: false,
    isAir: false,
    armor: 'light',
    maxHp: 255,
    weaponName: 'Coil Anti-Materiel Rail',
    armorPen: 'siege',
    speedFx: 495,
    rangePx: 102,
    damage: 46,
    atkPeriod: 28,
    sightTiles: 13,
    throwRangePx: 136,
    projectileKind: 'void-lance',
    projectileColor: '#62f2ff',
    overkillsHusk: true,
    accent: '#4db8ff',
    perk: '102px siege railgun punches heavy bosses & Husks',
    defaultDeck: ['railcannon', 'recon-flare', 'emp-dome', 'micro-nova', 'autocannon-pod', 'nano-repair'],
  },
  {
    id: 'aegis-dread',
    faction: 'vanguard',
    factionName: 'Vanguard',
    name: 'Aegis Dreadnought',
    shortName: 'Aegis',
    roleTag: '2L Walker',
    spriteId: 'HV4',
    twoLayer: true,
    isAir: false,
    armor: 'heavy',
    maxHp: 440,
    weaponName: 'Rotary Siege Gatling',
    armorPen: 'heavy',
    speedFx: 390,
    rangePx: 74,
    damage: 28,
    atkPeriod: 18,
    sightTiles: 10,
    throwRangePx: 112,
    projectileKind: 'shell',
    projectileColor: '#ffbe55',
    overkillsHusk: true,
    accent: '#4db8ff',
    perk: 'Heavy 440 HP armor & 360° rotary gatling turret',
    defaultDeck: ['autocannon-pod', 'tank-airlift', 'marine-pod', 'nano-repair', 'micro-nova', 'railcannon'],
  },
  {
    id: 'pyro-medic',
    faction: 'vanguard',
    factionName: 'Vanguard',
    name: 'Pyro-Medic Chief',
    shortName: 'Pyro-Med',
    roleTag: 'Support',
    spriteId: 'HV5',
    twoLayer: false,
    isAir: false,
    armor: 'medium',
    maxHp: 340,
    weaponName: 'Incendiary Splash Lance',
    armorPen: 'medium',
    speedFx: 455,
    rangePx: 54,
    damage: 26,
    atkPeriod: 15,
    sightTiles: 10,
    throwRangePx: 116,
    projectileKind: 'shell',
    projectileColor: '#ff7b3b',
    overkillsHusk: true,
    accent: '#4db8ff',
    perk: 'Close-range splash flame lance vaporizes Husks',
    defaultDeck: ['nano-repair', 'marine-pod', 'cluster-airburst', 'autocannon-pod', 'emp-dome', 'micro-nova'],
  },

  // ===================== SOLARIS (HS1..HS5) =====================
  {
    id: 'templar',
    faction: 'solaris',
    factionName: 'Solaris',
    name: 'Solaris Archon',
    shortName: 'Archon',
    roleTag: 'Command',
    spriteId: 'HS1',
    twoLayer: false,
    isAir: false,
    armor: 'medium',
    maxHp: 295,
    weaponName: 'Dual Psi-Lances',
    armorPen: 'heavy',
    speedFx: 510,
    rangePx: 68,
    damage: 27,
    atkPeriod: 18,
    sightTiles: 13,
    throwRangePx: 134,
    projectileKind: 'bullet',
    projectileColor: '#56f2ff',
    overkillsHusk: false,
    accent: '#ffd24c',
    perk: 'Armor-piercing psi-lances & 13-tile Fog vision',
    defaultDeck: ['railcannon', 'tesla-spire', 'emp-dome', 'recon-flare', 'marine-pod', 'nano-repair'],
  },
  {
    id: 'sun-dragoon',
    faction: 'solaris',
    factionName: 'Solaris',
    name: 'Sun-Lancer Dragoon',
    shortName: 'Dragoon',
    roleTag: '2L Walker',
    spriteId: 'HS2',
    twoLayer: true,
    isAir: false,
    armor: 'heavy',
    maxHp: 390,
    weaponName: 'Solar Prism Cannon',
    armorPen: 'siege',
    speedFx: 430,
    rangePx: 84,
    damage: 34,
    atkPeriod: 22,
    sightTiles: 11,
    throwRangePx: 120,
    projectileKind: 'void-lance',
    projectileColor: '#4be4ff',
    overkillsHusk: true,
    accent: '#ffd24c',
    perk: 'Heavy 2-layer strider with siege prism-lance turret',
    defaultDeck: ['railcannon', 'tank-airlift', 'tesla-spire', 'emp-dome', 'micro-nova', 'nano-repair'],
  },
  {
    id: 'eclipse-blade',
    faction: 'solaris',
    factionName: 'Solaris',
    name: 'Eclipse Shadow-Blade',
    shortName: 'Eclipse',
    roleTag: 'Assassin',
    spriteId: 'HS3',
    twoLayer: false,
    isAir: false,
    armor: 'light',
    maxHp: 280,
    weaponName: 'Crescent Psi-Blades',
    armorPen: 'heavy',
    speedFx: 565,
    rangePx: 44,
    damage: 36,
    atkPeriod: 13,
    sightTiles: 12,
    throwRangePx: 122,
    projectileKind: 'tesla-arc',
    projectileColor: '#2ce8f5',
    overkillsHusk: true,
    accent: '#ffd24c',
    perk: 'Blistering speed & lethal close crescent strikes',
    defaultDeck: ['emp-dome', 'railcannon', 'cluster-airburst', 'recon-flare', 'tesla-spire', 'nano-repair'],
  },
  {
    id: 'astral-oracle',
    faction: 'solaris',
    factionName: 'Solaris',
    name: 'Astral Oracle',
    shortName: 'Oracle',
    roleTag: 'Air Mystic',
    spriteId: 'HS4',
    twoLayer: false,
    isAir: true,
    armor: 'light',
    maxHp: 265,
    weaponName: 'Resonance Prism Arc',
    armorPen: 'medium',
    speedFx: 525,
    rangePx: 78,
    damage: 25,
    atkPeriod: 17,
    sightTiles: 15,
    throwRangePx: 142,
    projectileKind: 'tesla-arc',
    projectileColor: '#9ef6ff',
    overkillsHusk: false,
    accent: '#ffd24c',
    perk: 'Flying mystic with 15-tile sight & 142px throw reach',
    defaultDeck: ['recon-flare', 'emp-dome', 'tesla-spire', 'railcannon', 'nano-repair', 'micro-nova'],
  },
  {
    id: 'dawn-bastion',
    faction: 'solaris',
    factionName: 'Solaris',
    name: 'Dawn Bastion',
    shortName: 'Bastion',
    roleTag: 'Paladin',
    spriteId: 'HS5',
    twoLayer: false,
    isAir: false,
    armor: 'heavy',
    maxHp: 425,
    weaponName: 'Solar Halberd Beam',
    armorPen: 'heavy',
    speedFx: 420,
    rangePx: 52,
    damage: 34,
    atkPeriod: 19,
    sightTiles: 10,
    throwRangePx: 114,
    projectileKind: 'void-lance',
    projectileColor: '#ffe074',
    overkillsHusk: true,
    accent: '#ffd24c',
    perk: 'Heavy 425 HP tower-shield paladin w/ solar halberd',
    defaultDeck: ['marine-pod', 'nano-repair', 'tesla-spire', 'emp-dome', 'railcannon', 'tank-airlift'],
  },

  // ===================== KRAXEN (HK1..HK5) =====================
  {
    id: 'brood-alpha',
    faction: 'kraxen',
    factionName: 'Kraxen',
    name: 'Kraxen Brood-Alpha',
    shortName: 'Alpha',
    roleTag: 'Command',
    spriteId: 'HK1',
    twoLayer: false,
    isAir: false,
    armor: 'medium',
    maxHp: 350,
    weaponName: 'Acid-Spine Burst',
    armorPen: 'medium',
    speedFx: 540,
    rangePx: 58,
    damage: 30,
    atkPeriod: 14,
    sightTiles: 11,
    throwRangePx: 108,
    projectileKind: 'bullet',
    projectileColor: '#9dff3b',
    overkillsHusk: false,
    accent: '#ff66c4',
    perk: 'High-HP fast predator firing rapid acid spines',
    defaultDeck: ['cluster-airburst', 'emp-dome', 'marine-pod', 'tesla-spire', 'micro-nova', 'nano-repair'],
  },
  {
    id: 'venom-matriarch',
    faction: 'kraxen',
    factionName: 'Kraxen',
    name: 'Venom Matriarch',
    shortName: 'Matriarch',
    roleTag: 'Air Queen',
    spriteId: 'HK2',
    twoLayer: false,
    isAir: true,
    armor: 'medium',
    maxHp: 330,
    weaponName: 'Corrosive Globules',
    armorPen: 'heavy',
    speedFx: 500,
    rangePx: 74,
    damage: 29,
    atkPeriod: 18,
    sightTiles: 13,
    throwRangePx: 124,
    projectileKind: 'shell',
    projectileColor: '#9dff3b',
    overkillsHusk: true,
    accent: '#ff66c4',
    perk: 'Winged bio-queen lobbing splash corrosive venom',
    defaultDeck: ['marine-pod', 'cluster-airburst', 'recon-flare', 'micro-nova', 'nano-repair', 'emp-dome'],
  },
  {
    id: 'ravager-beetle',
    faction: 'kraxen',
    factionName: 'Kraxen',
    name: 'Ravager Juggernaut',
    shortName: 'Ravager',
    roleTag: '2L Beast',
    spriteId: 'HK3',
    twoLayer: true,
    isAir: false,
    armor: 'heavy',
    maxHp: 460,
    weaponName: 'Acid Mortar Cyst',
    armorPen: 'siege',
    speedFx: 385,
    rangePx: 78,
    damage: 38,
    atkPeriod: 24,
    sightTiles: 10,
    throwRangePx: 110,
    projectileKind: 'shell',
    projectileColor: '#b5ff4d',
    overkillsHusk: true,
    accent: '#ff66c4',
    perk: 'Highest 460 HP heavy beetle with siege acid mortar',
    defaultDeck: ['tank-airlift', 'micro-nova', 'cluster-airburst', 'nano-repair', 'autocannon-pod', 'railcannon'],
  },
  {
    id: 'spine-stalker',
    faction: 'kraxen',
    factionName: 'Kraxen',
    name: 'Spine-Stalker Assassin',
    shortName: 'Stalker',
    roleTag: 'Scorpion',
    spriteId: 'HK4',
    twoLayer: false,
    isAir: false,
    armor: 'light',
    maxHp: 285,
    weaponName: 'Venom Stinger Barb',
    armorPen: 'heavy',
    speedFx: 555,
    rangePx: 64,
    damage: 35,
    atkPeriod: 15,
    sightTiles: 12,
    throwRangePx: 118,
    projectileKind: 'bullet',
    projectileColor: '#ebffb3',
    overkillsHusk: true,
    accent: '#ff66c4',
    perk: 'High-velocity heavy-pen stinger bolts & ambush speed',
    defaultDeck: ['railcannon', 'cluster-airburst', 'emp-dome', 'recon-flare', 'micro-nova', 'nano-repair'],
  },
  {
    id: 'spore-shaman',
    faction: 'kraxen',
    factionName: 'Kraxen',
    name: 'Spore-Weaver Shaman',
    shortName: 'Shaman',
    roleTag: 'Bio-Caster',
    spriteId: 'HK5',
    twoLayer: false,
    isAir: false,
    armor: 'medium',
    maxHp: 315,
    weaponName: 'Spore-Siphon Arc',
    armorPen: 'medium',
    speedFx: 460,
    rangePx: 76,
    damage: 24,
    atkPeriod: 16,
    sightTiles: 12,
    throwRangePx: 128,
    projectileKind: 'tesla-arc',
    projectileColor: '#9dff3b',
    overkillsHusk: false,
    accent: '#ff66c4',
    perk: 'Long 76px bio-arc siphon & 128px throw reach',
    defaultDeck: ['emp-dome', 'nano-repair', 'tesla-spire', 'recon-flare', 'cluster-airburst', 'marine-pod'],
  },

  // ===================== FRONTIER / NEUTRAL (HN1..HN5) =====================
  {
    id: 'siege-tech',
    faction: 'neutral',
    factionName: 'Frontier',
    name: 'Frontier Iron-Warden',
    shortName: 'Warden',
    roleTag: '2L Mech',
    spriteId: 'HN1',
    twoLayer: true,
    isAir: false,
    armor: 'heavy',
    maxHp: 410,
    weaponName: 'Twin Rotary Autocannon',
    armorPen: 'heavy',
    speedFx: 415,
    rangePx: 78,
    damage: 32,
    atkPeriod: 22,
    sightTiles: 10,
    throwRangePx: 114,
    projectileKind: 'shell',
    projectileColor: '#ff9d3b',
    overkillsHusk: true,
    accent: '#ff9642',
    perk: 'Heavy 2-layer forge mech firing explosive shells',
    defaultDeck: ['autocannon-pod', 'tank-airlift', 'micro-nova', 'nano-repair', 'cluster-airburst', 'railcannon'],
  },
  {
    id: 'dust-outlaw',
    faction: 'neutral',
    factionName: 'Frontier',
    name: 'Dust-Runner Outlaw',
    shortName: 'Outlaw',
    roleTag: 'Hover-Bike',
    spriteId: 'HN2',
    twoLayer: false,
    isAir: false,
    armor: 'light',
    maxHp: 290,
    weaponName: 'Twin Side-Blasters',
    armorPen: 'medium',
    speedFx: 585,
    rangePx: 68,
    damage: 21,
    atkPeriod: 12,
    sightTiles: 12,
    throwRangePx: 124,
    projectileKind: 'bullet',
    projectileColor: '#ffbe55',
    overkillsHusk: false,
    accent: '#ff9642',
    perk: 'Fastest ground bike (585) w/ rapid twin blasters',
    defaultDeck: ['cluster-airburst', 'recon-flare', 'autocannon-pod', 'micro-nova', 'marine-pod', 'nano-repair'],
  },
  {
    id: 'forge-smith',
    faction: 'neutral',
    factionName: 'Frontier',
    name: 'Forge-Hammer Smith',
    shortName: 'Smith',
    roleTag: 'Brawler',
    spriteId: 'HN3',
    twoLayer: false,
    isAir: false,
    armor: 'heavy',
    maxHp: 430,
    weaponName: 'Thermal Forge-Hammer',
    armorPen: 'siege',
    speedFx: 430,
    rangePx: 46,
    damage: 44,
    atkPeriod: 20,
    sightTiles: 10,
    throwRangePx: 112,
    projectileKind: 'shell',
    projectileColor: '#ff782b',
    overkillsHusk: true,
    accent: '#ff9642',
    perk: '430 HP heavy brawler with siege shockwave slams',
    defaultDeck: ['micro-nova', 'autocannon-pod', 'nano-repair', 'emp-dome', 'tank-airlift', 'cluster-airburst'],
  },
  {
    id: 'chrono-tinker',
    faction: 'neutral',
    factionName: 'Frontier',
    name: 'Chrono-Scrapper Tinker',
    shortName: 'Tinker',
    roleTag: 'Engineer',
    spriteId: 'HN4',
    twoLayer: false,
    isAir: false,
    armor: 'medium',
    maxHp: 310,
    weaponName: 'Twin Drone Arc-Rifle',
    armorPen: 'medium',
    speedFx: 465,
    rangePx: 74,
    damage: 23,
    atkPeriod: 15,
    sightTiles: 11,
    throwRangePx: 126,
    projectileKind: 'tesla-arc',
    projectileColor: '#8eeeff',
    overkillsHusk: false,
    accent: '#ff9642',
    perk: 'Instant twin-drone arc fire & 126px throw reach',
    defaultDeck: ['autocannon-pod', 'tesla-spire', 'emp-dome', 'nano-repair', 'tank-airlift', 'recon-flare'],
  },
  {
    id: 'canyon-falconer',
    faction: 'neutral',
    factionName: 'Frontier',
    name: 'Canyon Falconer',
    shortName: 'Falconer',
    roleTag: 'Ranger',
    spriteId: 'HN5',
    twoLayer: false,
    isAir: false,
    armor: 'light',
    maxHp: 280,
    weaponName: 'Scoped Rail-Carbine',
    armorPen: 'heavy',
    speedFx: 505,
    rangePx: 92,
    damage: 34,
    atkPeriod: 21,
    sightTiles: 14,
    throwRangePx: 136,
    projectileKind: 'bullet',
    projectileColor: '#ffd666',
    overkillsHusk: true,
    accent: '#ff9642',
    perk: '92px scoped carbine, 14-tile sight & 136px throw',
    defaultDeck: ['recon-flare', 'railcannon', 'cluster-airburst', 'marine-pod', 'autocannon-pod', 'nano-repair'],
  },

  // ===================== THE HOLLOW CHOIR / ELDRITCH (HE1..HE5) =====================
  {
    id: 'rift-exorcist',
    faction: 'eldritch',
    factionName: 'Hollow Choir',
    name: 'Hollow Rift-Exorcist',
    shortName: 'Exorcist',
    roleTag: 'Command',
    spriteId: 'HE1',
    twoLayer: false,
    isAir: false,
    armor: 'medium',
    maxHp: 305,
    weaponName: 'Void-Reaper Scythe',
    armorPen: 'heavy',
    speedFx: 485,
    rangePx: 74,
    damage: 28,
    atkPeriod: 18,
    sightTiles: 12,
    throwRangePx: 124,
    projectileKind: 'void-lance',
    projectileColor: '#c87dff',
    overkillsHusk: true,
    accent: '#c87dff',
    perk: 'Heavy-pen void-lance vaporizes Risen Husks',
    defaultDeck: ['micro-nova', 'railcannon', 'emp-dome', 'tesla-spire', 'recon-flare', 'nano-repair'],
  },
  {
    id: 'ossuary-sovereign',
    faction: 'eldritch',
    factionName: 'Hollow Choir',
    name: 'Ossuary Sovereign',
    shortName: 'Sovereign',
    roleTag: '2L Throne',
    spriteId: 'HE2',
    twoLayer: true,
    isAir: false,
    armor: 'heavy',
    maxHp: 420,
    weaponName: 'Void Soul-Cannon',
    armorPen: 'siege',
    speedFx: 400,
    rangePx: 86,
    damage: 36,
    atkPeriod: 23,
    sightTiles: 11,
    throwRangePx: 118,
    projectileKind: 'void-lance',
    projectileColor: '#2df0b8',
    overkillsHusk: true,
    accent: '#c87dff',
    perk: '420 HP 2-layer bone throne w/ 86px siege soul-beam',
    defaultDeck: ['railcannon', 'micro-nova', 'tank-airlift', 'tesla-spire', 'emp-dome', 'nano-repair'],
  },
  {
    id: 'abyssal-seraph',
    faction: 'eldritch',
    factionName: 'Hollow Choir',
    name: 'Abyssal Seraph',
    shortName: 'Seraph',
    roleTag: 'Air Angel',
    spriteId: 'HE3',
    twoLayer: false,
    isAir: true,
    armor: 'light',
    maxHp: 275,
    weaponName: 'Watcher Gaze Beam',
    armorPen: 'heavy',
    speedFx: 530,
    rangePx: 84,
    damage: 31,
    atkPeriod: 19,
    sightTiles: 14,
    throwRangePx: 138,
    projectileKind: 'void-lance',
    projectileColor: '#2df0b8',
    overkillsHusk: true,
    accent: '#c87dff',
    perk: 'Flying 4-winged Watcher eye with 84px gaze beam',
    defaultDeck: ['recon-flare', 'railcannon', 'emp-dome', 'micro-nova', 'tesla-spire', 'nano-repair'],
  },
  {
    id: 'plague-cantor',
    faction: 'eldritch',
    factionName: 'Hollow Choir',
    name: 'Plague Cantor',
    shortName: 'Cantor',
    roleTag: 'Caster',
    spriteId: 'HE4',
    twoLayer: false,
    isAir: false,
    armor: 'medium',
    maxHp: 320,
    weaponName: 'Soulfire Censer Bell',
    armorPen: 'medium',
    speedFx: 455,
    rangePx: 72,
    damage: 25,
    atkPeriod: 16,
    sightTiles: 12,
    throwRangePx: 126,
    projectileKind: 'tesla-arc',
    projectileColor: '#d470ff',
    overkillsHusk: true,
    accent: '#c87dff',
    perk: 'Fast soulfire arc bell purges Husks at 72px',
    defaultDeck: ['emp-dome', 'tesla-spire', 'cluster-airburst', 'nano-repair', 'micro-nova', 'recon-flare'],
  },
  {
    id: 'grave-knight',
    faction: 'eldritch',
    factionName: 'Hollow Choir',
    name: 'Grave-Knight Revenant',
    shortName: 'Revenant',
    roleTag: 'Champion',
    spriteId: 'HE5',
    twoLayer: false,
    isAir: false,
    armor: 'heavy',
    maxHp: 415,
    weaponName: 'Runic Greatsword',
    armorPen: 'siege',
    speedFx: 445,
    rangePx: 50,
    damage: 42,
    atkPeriod: 18,
    sightTiles: 11,
    throwRangePx: 116,
    projectileKind: 'void-lance',
    projectileColor: '#2df0b8',
    overkillsHusk: true,
    accent: '#c87dff',
    perk: '415 HP heavy champion cleaving bosses for 42 dmg',
    defaultDeck: ['micro-nova', 'marine-pod', 'emp-dome', 'railcannon', 'nano-repair', 'cluster-airburst'],
  },
]

export const CHASSIS_BY_ID: Readonly<Record<HeroChassisId, HeroChassisDef>> = Object.fromEntries(
  HERO_CHASSIS.map((c) => [c.id, c]),
) as Record<HeroChassisId, HeroChassisDef>

export const HEROES_BY_FACTION: Readonly<Record<HeroFactionId, readonly HeroChassisDef[]>> = {
  vanguard: HERO_CHASSIS.filter((h) => h.faction === 'vanguard'),
  solaris: HERO_CHASSIS.filter((h) => h.faction === 'solaris'),
  kraxen: HERO_CHASSIS.filter((h) => h.faction === 'kraxen'),
  neutral: HERO_CHASSIS.filter((h) => h.faction === 'neutral'),
  eldritch: HERO_CHASSIS.filter((h) => h.faction === 'eldritch'),
}

/** Pure integer square root (shared deterministic math — zero Math.sqrt). */
export function isqrtInt(n: number): number {
  if (n <= 0) return 0
  let x = n
  let y = (x + 1) >>> 1
  while (y < x) {
    x = y
    y = (x + Math.floor(n / x)) >>> 1
  }
  return x
}

/** Effective Stratagem throw/summon radius in world px (includes Universal Passive, High Ground & Recon Flare orbital loft). */
export function getEffectiveThrowRangePx(
  chassisId: HeroChassisId,
  onHighGround: boolean,
  stratagemId: StratagemId,
  passiveId: PassiveModId = 'command-aura',
): number {
  if (stratagemId === 'hellbomb-nuke') return 56
  const ch = CHASSIS_BY_ID[chassisId]
  const passive = PASSIVE_BY_ID[passiveId]
  const highGroundBonus = onHighGround ? HIGH_GROUND_THROW_BONUS_PX : 0
  const flareBonus = stratagemId === 'recon-flare' ? RECON_FLARE_RANGE_BONUS_PX : 0
  return ch.throwRangePx + passive.throwBonusPx + highGroundBonus + flareBonus
}

/** Deterministic integer clamp of a Stratagem drop target onto the Hero's summon/throw circle. */
export function clampStratagemTarget(
  originX: number,
  originY: number,
  targetX: number,
  targetY: number,
  maxRangePx: number,
  worldW: number,
  worldH: number,
): { readonly x: number; readonly y: number; readonly clamped: boolean; readonly distPx: number } {
  const rx = Math.max(16, Math.min(worldW - 16, targetX | 0))
  const ry = Math.max(16, Math.min(worldH - 16, targetY | 0))
  const dx = rx - (originX | 0)
  const dy = ry - (originY | 0)
  const dist2 = dx * dx + dy * dy
  const distPx = isqrtInt(dist2)
  if (dist2 <= maxRangePx * maxRangePx || distPx === 0) {
    return { x: rx, y: ry, clamped: false, distPx }
  }
  const cx = (originX | 0) + Math.trunc((dx * maxRangePx) / distPx)
  const cy = (originY | 0) + Math.trunc((dy * maxRangePx) / distPx)
  return {
    x: Math.max(16, Math.min(worldW - 16, cx)),
    y: Math.max(16, Math.min(worldH - 16, cy)),
    clamped: true,
    distPx,
  }
}

/** Integer armor multiplier in percent (100 = 1.0x) */
export function armorDamagePercent(pen: ArmorTier, targetArmor: ArmorTier): number {
  const rank: Record<ArmorTier, number> = { light: 0, medium: 1, heavy: 2, siege: 3 }
  const diff = rank[pen] - rank[targetArmor]
  if (diff >= 1) return 125
  if (diff === 0) return 100
  if (diff === -1) return 60
  return 30
}
