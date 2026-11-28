export type FriendlyFireKind = 'none' | 'knockback' | 'lethal'
export type TargetProfile = 'single' | 'swarm' | 'utility'
export type ArmorTier = 'light' | 'medium' | 'heavy' | 'siege'
export type StratagemCategory = 'orbital' | 'defense' | 'reinforce' | 'tactical'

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

export interface StratagemDef {
  readonly id: StratagemId
  readonly name: string
  readonly shortName: string
  readonly category: StratagemCategory
  /** Clash Royale-style Orbital Charge cost (2..7 out of 10 max) */
  readonly chargeCost: number
  /** Per-card Helldivers cooldown in 30 Hz sim ticks */
  readonly cooldownTicks: number
  /** Visible orbital laser calldown delay in 30 Hz sim ticks */
  readonly calldownTicks: number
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
}

export const SIM_TICK_RATE = 30
export const MAX_CHARGE = 1000 // 10.0 Orbital Charge in fixed-point hundredths
export const CHARGE_PER_TICK = 10 // +0.30 charge/sec -> 1 full charge every ~3.3s

export const STRATAGEMS: readonly StratagemDef[] = [
  {
    id: 'micro-nova',
    name: '500kg Micro-Nova',
    shortName: '500kg Nova',
    category: 'orbital',
    chargeCost: 6,
    cooldownTicks: 30 * 24,
    calldownTicks: 30 * 3.6,
    radiusPx: 46,
    friendlyFire: 'lethal',
    targetProfile: 'swarm',
    armorPen: 'siege',
    damage: 340,
    overkillsHusk: true,
    accentColor: '#ff5c4d',
    badge: 'SIEGE · FF!',
    summary: 'Thermobaric blast deletes Monolith guards & vaporizes Risen husks. Clear the red laser!',
  },
  {
    id: 'railcannon',
    name: 'Orbital Railcannon',
    shortName: 'Railcannon',
    category: 'orbital',
    chargeCost: 5,
    cooldownTicks: 30 * 18,
    calldownTicks: 30 * 1.6,
    radiusPx: 26,
    friendlyFire: 'none',
    targetProfile: 'single',
    armorPen: 'siege',
    damage: 420,
    overkillsHusk: true,
    accentColor: '#ffaa3b',
    badge: 'ANTI-BOSS',
    summary: 'Pinpoint auto-lock beam onto the heaviest armor near beacon. Zero friendly fire.',
  },
  {
    id: 'cluster-airburst',
    name: 'Cluster Airburst',
    shortName: 'Cluster',
    category: 'orbital',
    chargeCost: 3,
    cooldownTicks: 30 * 12,
    calldownTicks: 30 * 2.2,
    radiusPx: 40,
    friendlyFire: 'lethal',
    targetProfile: 'swarm',
    armorPen: 'light',
    damage: 115,
    overkillsHusk: true,
    accentColor: '#ff7b3b',
    badge: 'SWARM · FF!',
    summary: '3-burst shrapnel sweep shreds Thrall swarms & husks; weak vs heavy armor.',
  },
  {
    id: 'emp-dome',
    name: 'EMP Static Dome',
    shortName: 'EMP Dome',
    category: 'orbital',
    chargeCost: 3,
    cooldownTicks: 30 * 14,
    calldownTicks: 30 * 1.5,
    radiusPx: 44,
    friendlyFire: 'knockback',
    targetProfile: 'utility',
    armorPen: 'light',
    damage: 25,
    overkillsHusk: false,
    accentColor: '#4be4ff',
    badge: 'STUN 6s',
    summary: 'Freezes Eldritch hordes & halts Risen Protocol timers inside static field.',
  },
  {
    id: 'autocannon-pod',
    name: 'Autocannon Turret',
    shortName: 'Sentry Pod',
    category: 'defense',
    chargeCost: 4,
    cooldownTicks: 30 * 16,
    calldownTicks: 30 * 2.4,
    radiusPx: 14,
    friendlyFire: 'knockback',
    targetProfile: 'single',
    armorPen: 'medium',
    damage: 140,
    overkillsHusk: false,
    accentColor: '#56c2ff',
    badge: 'TURRET',
    summary: 'Drops a rotating sentry turret. Pod impact crushes anything underneath!',
  },
  {
    id: 'tesla-spire',
    name: 'Tesla Arc Spire',
    shortName: 'Tesla Coil',
    category: 'defense',
    chargeCost: 4,
    cooldownTicks: 30 * 18,
    calldownTicks: 30 * 2.4,
    radiusPx: 38,
    friendlyFire: 'lethal',
    targetProfile: 'swarm',
    armorPen: 'medium',
    damage: 90,
    overkillsHusk: true,
    accentColor: '#66f0ff',
    badge: 'ARC · FF!',
    summary: 'Chains lightning to 4 nearby targets — stay outside the yellow danger ring!',
  },
  {
    id: 'marine-pod',
    name: 'Drop-Pod Squad',
    shortName: 'Drop Squad',
    category: 'reinforce',
    chargeCost: 3,
    cooldownTicks: 30 * 13,
    calldownTicks: 30 * 2.2,
    radiusPx: 14,
    friendlyFire: 'knockback',
    targetProfile: 'swarm',
    armorPen: 'light',
    damage: 110,
    overkillsHusk: false,
    accentColor: '#5ee88d',
    badge: '+3 TROOPS',
    summary: 'Drops 3 Vanguard troopers tethered to your Hero Commander.',
  },
  {
    id: 'tank-airlift',
    name: 'Siege Tank Airlift',
    shortName: 'Siege Tank',
    category: 'reinforce',
    chargeCost: 7,
    cooldownTicks: 30 * 30,
    calldownTicks: 30 * 3.5,
    radiusPx: 18,
    friendlyFire: 'knockback',
    targetProfile: 'single',
    armorPen: 'heavy',
    damage: 180,
    overkillsHusk: true,
    accentColor: '#ffd24c',
    badge: 'HEAVY TANK',
    summary: 'Airlifts an armored 2-layer Siege Tank escort with heavy cannon shells.',
  },
  {
    id: 'recon-flare',
    name: 'Recon Flare Sat',
    shortName: 'Recon Flare',
    category: 'tactical',
    chargeCost: 2,
    cooldownTicks: 30 * 10,
    calldownTicks: 30 * 1.1,
    radiusPx: 120,
    friendlyFire: 'none',
    targetProfile: 'utility',
    armorPen: 'light',
    damage: 0,
    overkillsHusk: false,
    accentColor: '#a8ff60',
    badge: 'REVEAL FOW',
    summary: 'Illuminates massive Fog of War radius for 18s & marks enemies for +25% dmg.',
  },
  {
    id: 'nano-repair',
    name: 'Nano-Repair Drop',
    shortName: 'Nano-Heal',
    category: 'tactical',
    chargeCost: 3,
    cooldownTicks: 30 * 14,
    calldownTicks: 30 * 1.6,
    radiusPx: 42,
    friendlyFire: 'none',
    targetProfile: 'utility',
    armorPen: 'light',
    damage: 0,
    overkillsHusk: false,
    accentColor: '#4df5b4',
    badge: 'HEAL +1 REF',
    summary: 'Repairs all nearby Heroes & squads and restores +1 Reinforce charge.',
  },
]

export const STRATAGEM_BY_ID: Readonly<Record<StratagemId, StratagemDef>> = Object.fromEntries(
  STRATAGEMS.map((s) => [s.id, s]),
) as Record<StratagemId, StratagemDef>

export type HeroChassisId = 'marshal' | 'templar' | 'siege-tech'

export interface HeroChassisDef {
  readonly id: HeroChassisId
  readonly name: string
  readonly spriteId: string
  readonly maxHp: number
  readonly speedFx: number
  readonly rangePx: number
  readonly damage: number
  readonly sightTiles: number
  readonly accent: string
  readonly perk: string
  /** 6-card Clash Royale cycling deck (4 in hand + 2 queued) */
  readonly defaultDeck: readonly [StratagemId, StratagemId, StratagemId, StratagemId, StratagemId, StratagemId]
}

export const HERO_CHASSIS: readonly HeroChassisDef[] = [
  {
    id: 'marshal',
    name: 'Vanguard Marshal',
    spriteId: 'V12',
    maxHp: 320,
    speedFx: 460,
    rangePx: 68,
    damage: 22,
    sightTiles: 10,
    accent: '#4db8ff',
    perk: '+15% squad fire rate & balanced orbital kit',
    defaultDeck: ['cluster-airburst', 'marine-pod', 'micro-nova', 'recon-flare', 'autocannon-pod', 'nano-repair'],
  },
  {
    id: 'templar',
    name: 'Solaris Templar',
    spriteId: 'S12',
    maxHp: 290,
    speedFx: 500,
    rangePx: 64,
    damage: 26,
    sightTiles: 13,
    accent: '#ffd24c',
    perk: '+3 Fog of War sight radius & pinpoint anti-armor',
    defaultDeck: ['railcannon', 'tesla-spire', 'emp-dome', 'recon-flare', 'marine-pod', 'nano-repair'],
  },
  {
    id: 'siege-tech',
    name: 'Iron Siege-Tech',
    spriteId: 'V17',
    maxHp: 380,
    speedFx: 410,
    rangePx: 74,
    damage: 28,
    sightTiles: 10,
    accent: '#ff9642',
    perk: 'Heavy armor chassis & Tank/Turret drop kit',
    defaultDeck: ['autocannon-pod', 'tank-airlift', 'micro-nova', 'nano-repair', 'cluster-airburst', 'railcannon'],
  },
]

export const CHASSIS_BY_ID: Readonly<Record<HeroChassisId, HeroChassisDef>> = Object.fromEntries(
  HERO_CHASSIS.map((c) => [c.id, c]),
) as Record<HeroChassisId, HeroChassisDef>

/** Integer armor multiplier in percent (100 = 1.0x) */
export function armorDamagePercent(pen: ArmorTier, targetArmor: ArmorTier): number {
  const rank: Record<ArmorTier, number> = { light: 0, medium: 1, heavy: 2, siege: 3 }
  const diff = rank[pen] - rank[targetArmor]
  if (diff >= 1) return 125
  if (diff === 0) return 100
  if (diff === -1) return 60
  return 30
}
