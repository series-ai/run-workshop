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
  readonly armor: ArmorTier
  readonly armorPen: ArmorTier
  readonly maxHp: number
  readonly speedFx: number
  readonly rangePx: number
  readonly damage: number
  readonly atkPeriod: number
  readonly sightTiles: number
  /** Base Stratagem beacon throw / summon radius around Hero Commander in world px */
  readonly throwRangePx: number
  readonly projectileKind: 'bullet' | 'shell' | 'void-lance' | 'tesla-arc'
  readonly projectileColor: string
  readonly overkillsHusk: boolean
  /** Optional calldown speed multiplier in percent (85 = 15% faster calldown) */
  readonly calldownPct: number
  /** Optional nearby allied squad fire-rate aura */
  readonly squadAura: boolean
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
    armorPen: 'medium',
    maxHp: 325,
    speedFx: 465,
    rangePx: 70,
    damage: 22,
    atkPeriod: 17,
    sightTiles: 10,
    throwRangePx: 118,
    projectileKind: 'bullet',
    projectileColor: '#ffe17a',
    overkillsHusk: false,
    calldownPct: 100,
    squadAura: true,
    accent: '#4db8ff',
    perk: '+20% nearby squad fire rate & balanced orbital kit',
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
    armorPen: 'medium',
    maxHp: 270,
    speedFx: 560,
    rangePx: 66,
    damage: 19,
    atkPeriod: 12,
    sightTiles: 12,
    throwRangePx: 126,
    projectileKind: 'bullet',
    projectileColor: '#72d8ff',
    overkillsHusk: false,
    calldownPct: 95,
    squadAura: false,
    accent: '#4db8ff',
    perk: 'Flies over water/cliffs with twin rapid SMGs',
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
    armorPen: 'siege',
    maxHp: 255,
    speedFx: 495,
    rangePx: 102,
    damage: 46,
    atkPeriod: 28,
    sightTiles: 13,
    throwRangePx: 136,
    projectileKind: 'void-lance',
    projectileColor: '#62f2ff',
    overkillsHusk: true,
    calldownPct: 100,
    squadAura: false,
    accent: '#4db8ff',
    perk: 'Extreme 102px sniper railgun & +3 FoW sight',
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
    armorPen: 'heavy',
    maxHp: 440,
    speedFx: 390,
    rangePx: 74,
    damage: 28,
    atkPeriod: 18,
    sightTiles: 10,
    throwRangePx: 112,
    projectileKind: 'shell',
    projectileColor: '#ffbe55',
    overkillsHusk: true,
    calldownPct: 90,
    squadAura: false,
    accent: '#4db8ff',
    perk: 'Heaviest Vanguard armor & rotating gatling turret',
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
    armorPen: 'medium',
    maxHp: 340,
    speedFx: 455,
    rangePx: 54,
    damage: 26,
    atkPeriod: 15,
    sightTiles: 10,
    throwRangePx: 116,
    projectileKind: 'shell',
    projectileColor: '#ff7b3b',
    overkillsHusk: true,
    calldownPct: 100,
    squadAura: true,
    accent: '#4db8ff',
    perk: 'Incendiary lance purges husks & buffs squad cadence',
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
    armorPen: 'heavy',
    maxHp: 295,
    speedFx: 510,
    rangePx: 68,
    damage: 27,
    atkPeriod: 18,
    sightTiles: 13,
    throwRangePx: 134,
    projectileKind: 'bullet',
    projectileColor: '#56f2ff',
    overkillsHusk: false,
    calldownPct: 100,
    squadAura: false,
    accent: '#ffd24c',
    perk: '+3 Fog sight, 134px throw range & anti-armor kit',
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
    armorPen: 'siege',
    maxHp: 390,
    speedFx: 430,
    rangePx: 84,
    damage: 34,
    atkPeriod: 22,
    sightTiles: 11,
    throwRangePx: 120,
    projectileKind: 'void-lance',
    projectileColor: '#4be4ff',
    overkillsHusk: true,
    calldownPct: 92,
    squadAura: false,
    accent: '#ffd24c',
    perk: '4-legged 2-layer walker with siege prism-lance turret',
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
    armorPen: 'heavy',
    maxHp: 280,
    speedFx: 565,
    rangePx: 44,
    damage: 36,
    atkPeriod: 13,
    sightTiles: 12,
    throwRangePx: 122,
    projectileKind: 'tesla-arc',
    projectileColor: '#2ce8f5',
    overkillsHusk: true,
    calldownPct: 100,
    squadAura: false,
    accent: '#ffd24c',
    perk: 'Blistering speed & lethal crescent psi-strikes',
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
    armorPen: 'medium',
    maxHp: 265,
    speedFx: 525,
    rangePx: 78,
    damage: 25,
    atkPeriod: 17,
    sightTiles: 15,
    throwRangePx: 142,
    projectileKind: 'tesla-arc',
    projectileColor: '#9ef6ff',
    overkillsHusk: false,
    calldownPct: 90,
    squadAura: true,
    accent: '#ffd24c',
    perk: 'Longest 142px throw range, 15-tile sight & flight',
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
    armorPen: 'heavy',
    maxHp: 425,
    speedFx: 420,
    rangePx: 52,
    damage: 34,
    atkPeriod: 19,
    sightTiles: 10,
    throwRangePx: 114,
    projectileKind: 'void-lance',
    projectileColor: '#ffe074',
    overkillsHusk: true,
    calldownPct: 100,
    squadAura: true,
    accent: '#ffd24c',
    perk: 'Tower-shield frontline tank with solar halberd aura',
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
    armorPen: 'medium',
    maxHp: 350,
    speedFx: 540,
    rangePx: 58,
    damage: 30,
    atkPeriod: 14,
    sightTiles: 11,
    throwRangePx: 108,
    projectileKind: 'bullet',
    projectileColor: '#9dff3b',
    overkillsHusk: false,
    calldownPct: 100,
    squadAura: true,
    accent: '#ff66c4',
    perk: 'Fastest sprint speed & rapid acid-spine burst',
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
    armorPen: 'heavy',
    maxHp: 330,
    speedFx: 500,
    rangePx: 74,
    damage: 29,
    atkPeriod: 18,
    sightTiles: 13,
    throwRangePx: 124,
    projectileKind: 'shell',
    projectileColor: '#9dff3b',
    overkillsHusk: true,
    calldownPct: 95,
    squadAura: true,
    accent: '#ff66c4',
    perk: 'Winged bio-queen lobbing corrosive splash venom',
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
    armorPen: 'siege',
    maxHp: 460,
    speedFx: 385,
    rangePx: 78,
    damage: 38,
    atkPeriod: 24,
    sightTiles: 10,
    throwRangePx: 110,
    projectileKind: 'shell',
    projectileColor: '#b5ff4d',
    overkillsHusk: true,
    calldownPct: 100,
    squadAura: false,
    accent: '#ff66c4',
    perk: 'Highest HP (460) 6-leg siege beetle w/ acid mortar',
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
    armorPen: 'heavy',
    maxHp: 285,
    speedFx: 555,
    rangePx: 64,
    damage: 35,
    atkPeriod: 15,
    sightTiles: 12,
    throwRangePx: 118,
    projectileKind: 'bullet',
    projectileColor: '#ebffb3',
    overkillsHusk: true,
    calldownPct: 100,
    squadAura: false,
    accent: '#ff66c4',
    perk: 'High-velocity venom stinger bolts & ambush speed',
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
    armorPen: 'medium',
    maxHp: 315,
    speedFx: 460,
    rangePx: 76,
    damage: 24,
    atkPeriod: 16,
    sightTiles: 12,
    throwRangePx: 128,
    projectileKind: 'tesla-arc',
    projectileColor: '#9dff3b',
    overkillsHusk: false,
    calldownPct: 90,
    squadAura: true,
    accent: '#ff66c4',
    perk: 'Bio-arc spore siphon & −10% Stratagem calldown',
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
    armorPen: 'heavy',
    maxHp: 410,
    speedFx: 415,
    rangePx: 78,
    damage: 32,
    atkPeriod: 22,
    sightTiles: 10,
    throwRangePx: 114,
    projectileKind: 'shell',
    projectileColor: '#ff9d3b',
    overkillsHusk: true,
    calldownPct: 85,
    squadAura: false,
    accent: '#ff9642',
    perk: 'Heavy 2-layer forge mech, −15% calldown & Tank kit',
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
    armorPen: 'medium',
    maxHp: 290,
    speedFx: 585,
    rangePx: 68,
    damage: 21,
    atkPeriod: 12,
    sightTiles: 12,
    throwRangePx: 124,
    projectileKind: 'bullet',
    projectileColor: '#ffbe55',
    overkillsHusk: false,
    calldownPct: 95,
    squadAura: false,
    accent: '#ff9642',
    perk: 'Fastest ground bike (585) with twin side-blasters',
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
    armorPen: 'siege',
    maxHp: 430,
    speedFx: 430,
    rangePx: 46,
    damage: 44,
    atkPeriod: 20,
    sightTiles: 10,
    throwRangePx: 112,
    projectileKind: 'shell',
    projectileColor: '#ff782b',
    overkillsHusk: true,
    calldownPct: 90,
    squadAura: false,
    accent: '#ff9642',
    perk: 'Thermal forge-hammer shockwaves crush heavy armor',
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
    armorPen: 'medium',
    maxHp: 310,
    speedFx: 465,
    rangePx: 74,
    damage: 23,
    atkPeriod: 15,
    sightTiles: 11,
    throwRangePx: 126,
    projectileKind: 'tesla-arc',
    projectileColor: '#8eeeff',
    overkillsHusk: false,
    calldownPct: 80,
    squadAura: true,
    accent: '#ff9642',
    perk: 'Fastest −20% Stratagem calldown & twin arc drones',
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
    armorPen: 'heavy',
    maxHp: 280,
    speedFx: 505,
    rangePx: 92,
    damage: 34,
    atkPeriod: 21,
    sightTiles: 14,
    throwRangePx: 136,
    projectileKind: 'bullet',
    projectileColor: '#ffd666',
    overkillsHusk: true,
    calldownPct: 100,
    squadAura: false,
    accent: '#ff9642',
    perk: 'Cyber-falcon grants 14-tile sight & 136px throw reach',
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
    armorPen: 'heavy',
    maxHp: 305,
    speedFx: 485,
    rangePx: 74,
    damage: 28,
    atkPeriod: 18,
    sightTiles: 12,
    throwRangePx: 124,
    projectileKind: 'void-lance',
    projectileColor: '#c87dff',
    overkillsHusk: true,
    calldownPct: 100,
    squadAura: false,
    accent: '#c87dff',
    perk: 'Void-lance vaporizes Risen Husks & orbital kit',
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
    armorPen: 'siege',
    maxHp: 420,
    speedFx: 400,
    rangePx: 86,
    damage: 36,
    atkPeriod: 23,
    sightTiles: 11,
    throwRangePx: 118,
    projectileKind: 'void-lance',
    projectileColor: '#2df0b8',
    overkillsHusk: true,
    calldownPct: 92,
    squadAura: false,
    accent: '#c87dff',
    perk: '4-leg 2-layer bone throne with siege soul-cannon',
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
    armorPen: 'heavy',
    maxHp: 275,
    speedFx: 530,
    rangePx: 84,
    damage: 31,
    atkPeriod: 19,
    sightTiles: 14,
    throwRangePx: 138,
    projectileKind: 'void-lance',
    projectileColor: '#2df0b8',
    overkillsHusk: true,
    calldownPct: 95,
    squadAura: false,
    accent: '#c87dff',
    perk: 'Flying 4-winged Watcher eye with 138px throw reach',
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
    armorPen: 'medium',
    maxHp: 320,
    speedFx: 455,
    rangePx: 72,
    damage: 25,
    atkPeriod: 16,
    sightTiles: 12,
    throwRangePx: 126,
    projectileKind: 'tesla-arc',
    projectileColor: '#d470ff',
    overkillsHusk: true,
    calldownPct: 88,
    squadAura: true,
    accent: '#c87dff',
    perk: 'Swinging censer chains soulfire & −12% calldown',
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
    armorPen: 'siege',
    maxHp: 415,
    speedFx: 445,
    rangePx: 50,
    damage: 42,
    atkPeriod: 18,
    sightTiles: 11,
    throwRangePx: 116,
    projectileKind: 'void-lance',
    projectileColor: '#2df0b8',
    overkillsHusk: true,
    calldownPct: 100,
    squadAura: true,
    accent: '#c87dff',
    perk: 'Runic greatsword cleaves bosses & inspires squad',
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

/** Effective Stratagem throw/summon radius in world px (includes High Ground & Recon Flare orbital loft). */
export function getEffectiveThrowRangePx(
  chassisId: HeroChassisId,
  onHighGround: boolean,
  stratagemId: StratagemId,
): number {
  const ch = CHASSIS_BY_ID[chassisId]
  const highGroundBonus = onHighGround ? HIGH_GROUND_THROW_BONUS_PX : 0
  const flareBonus = stratagemId === 'recon-flare' ? RECON_FLARE_RANGE_BONUS_PX : 0
  return ch.throwRangePx + highGroundBonus + flareBonus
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
