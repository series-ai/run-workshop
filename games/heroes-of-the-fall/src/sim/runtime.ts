/**
 * SyncPlay KinetixRuntime ABI v1 adapter for Heroes of the Fall.
 *
 * Supports BOTH:
 *  - Local deterministic single-session execution (`createHotfSyncplaySession`)
 *  - Full multi-human networked rollback execution (`createNetworkedHotfSession`)
 *    powered by `createNetworkedSyncplayClient` over `@series-inc/rundot-syncplay`
 *    (`DevSyncplayAuthorityRoom` in local dev, Cloud Run `SyncplayAuthorityGameRoom` in hosted RUN).
 */

import {
  base64ToBytes,
  bytesToBase64,
  canonicalStringify,
  createNetworkedSyncplayClient,
  createSyncplaySession,
  decodeUtf8,
  encodeUtf8,
  type CanonicalValue,
  type NetworkedClientTransport,
  type NetworkedSyncplayClient,
  type SyncplaySession,
} from '@series-inc/rundot-syncplay'
import {
  createInstalledRuntimeAdapter,
  kinetixRuntimeAbiVersion,
  kinetixSessionConfigDigest,
  sha256Hex,
  type KinetixRuntimeIdentity,
} from '@series-inc/rundot-syncplay/core/runtime'
import type { PlanetThemeId } from '../catalog'
import type { CampaignActiveMissionId, CampaignMissionId } from './campaign'
import { decodeHotfPlatformCommand, type HotfPlatformCommand } from './platformCommands'
import { MAP_TILES_H, MAP_TILES_W, type GeneratedSector } from './sectorGen'
import {
  createInitialGameState,
  EMPTY_INPUT,
  stepHeroesFall,
  type HeroesFallInput,
  type HeroesFallState,
  type RedeemActionId,
  type SeatSpawnConfig,
} from './step'
import {
  SIM_TICK_RATE,
  STRATAGEM_BY_ID,
  type CruiserModuleId,
  type HeroChassisId,
  type PassiveModId,
  type StratagemId,
} from './stratagems'

interface SerializedHeroesFallState extends Omit<HeroesFallState, 'fogExplored' | 'fogLive'> {
  readonly fogExploredB64: string
  readonly fogLiveB64: string
}

export function serializeGameState(state: HeroesFallState): Uint8Array {
  const { fogExplored, fogLive, ...rest } = state
  const wire: SerializedHeroesFallState = {
    ...rest,
    fogExploredB64: bytesToBase64(fogExplored),
    fogLiveB64: bytesToBase64(fogLive),
  }
  return encodeUtf8(JSON.stringify(wire))
}

const VALID_THEMES = new Set<string>(['temperate', 'tundra', 'volcanic', 'desert'])
const VALID_PHASES = new Set<string>(['active', 'extracting', 'victory', 'defeat'])
const VALID_UNIT_KINDS = new Set<string>([
  'hero',
  'trooper',
  'harvester',
  'turret',
  'tesla',
  'tank',
  'E01',
  'E02',
  'E03',
  'E04',
  'E05',
  'E06',
  'E07',
  'E08',
  'E09',
  'E10',
  'K25',
  'K26',
  'S25',
  'S26',
  'V25',
  'V26',
])
const VALID_STRUCTURE_KINDS = new Set<string>([
  'monolith',
  'obelisk',
  'reliquary',
  'watchtower',
  'medpad',
  'resource',
  'refinery',
  'seaf',
])
const EXPECTED_FOG_LIVE_LEN = MAP_TILES_W * MAP_TILES_H
const EXPECTED_FOG_EXPLORED_LEN = EXPECTED_FOG_LIVE_LEN >> 3

export function hydrateGameState(bytes: Uint8Array): HeroesFallState {
  const raw = JSON.parse(decodeUtf8(bytes)) as unknown
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('HOTF_CHECKPOINT_INVALID: payload is not an object')
  }
  const wire = raw as Partial<SerializedHeroesFallState>
  if (
    typeof wire.frame !== 'number' ||
    !Number.isInteger(wire.frame) ||
    wire.frame < 0 ||
    typeof wire.seed !== 'number' ||
    !Number.isInteger(wire.seed) ||
    wire.seed < 1 ||
    typeof wire.theme !== 'string' ||
    !VALID_THEMES.has(wire.theme) ||
    typeof wire.phase !== 'string' ||
    !VALID_PHASES.has(wire.phase) ||
    !Array.isArray(wire.seats) ||
    wire.seats.length === 0 ||
    !Array.isArray(wire.units) ||
    !Array.isArray(wire.structures) ||
    typeof wire.fogExploredB64 !== 'string' ||
    typeof wire.fogLiveB64 !== 'string'
  ) {
    throw new Error('HOTF_CHECKPOINT_INVALID: missing or invalid required state fields')
  }
  const isNumericMap = (v: unknown): boolean => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false
    for (const val of Object.values(v as Record<string, unknown>)) {
      if (typeof val !== 'number' || !Number.isFinite(val)) return false
    }
    return true
  }
  for (const s of wire.seats) {
    if (
      !s ||
      typeof s !== 'object' ||
      Array.isArray(s) ||
      !Array.isArray(s.loadout) ||
      s.loadout.length === 0 ||
      s.loadout.some(
        (sid: unknown) => typeof sid !== 'string' || !Object.prototype.hasOwnProperty.call(STRATAGEM_BY_ID, sid),
      ) ||
      !isNumericMap(s.cardCooldowns) ||
      !isNumericMap(s.usesLeft) ||
      !isNumericMap(s.wingCharges)
    ) {
      throw new Error('HOTF_CHECKPOINT_INVALID: malformed seat record')
    }
  }
  for (const u of wire.units) {
    if (
      !u ||
      typeof u !== 'object' ||
      Array.isArray(u) ||
      typeof u.id !== 'number' ||
      !Number.isInteger(u.id) ||
      typeof u.hp !== 'number' ||
      !Number.isFinite(u.hp) ||
      typeof u.maxHp !== 'number' ||
      !Number.isFinite(u.maxHp) ||
      typeof u.xFx !== 'number' ||
      !Number.isFinite(u.xFx) ||
      typeof u.yFx !== 'number' ||
      !Number.isFinite(u.yFx) ||
      typeof u.kind !== 'string' ||
      !VALID_UNIT_KINDS.has(u.kind) ||
      (u.team !== 'ally' && u.team !== 'eldritch')
    ) {
      throw new Error('HOTF_CHECKPOINT_INVALID: malformed unit record')
    }
  }
  for (const st of wire.structures) {
    if (
      !st ||
      typeof st !== 'object' ||
      Array.isArray(st) ||
      typeof st.id !== 'number' ||
      !Number.isInteger(st.id) ||
      typeof st.hp !== 'number' ||
      !Number.isFinite(st.hp) ||
      typeof st.maxHp !== 'number' ||
      !Number.isFinite(st.maxHp) ||
      typeof st.x !== 'number' ||
      !Number.isFinite(st.x) ||
      typeof st.y !== 'number' ||
      !Number.isFinite(st.y) ||
      typeof st.kind !== 'string' ||
      !VALID_STRUCTURE_KINDS.has(st.kind) ||
      typeof st.team !== 'string'
    ) {
      throw new Error('HOTF_CHECKPOINT_INVALID: malformed structure record')
    }
  }
  const { fogExploredB64, fogLiveB64, ...rest } = wire as SerializedHeroesFallState
  const fogExplored = base64ToBytes(fogExploredB64)
  const fogLive = base64ToBytes(fogLiveB64)
  if (fogExplored.length < EXPECTED_FOG_EXPLORED_LEN || fogLive.length < EXPECTED_FOG_LIVE_LEN) {
    throw new Error('HOTF_CHECKPOINT_INVALID: truncated fog buffers')
  }
  return {
    ...rest,
    outcomeFrame: typeof rest.outcomeFrame === 'number' && Number.isFinite(rest.outcomeFrame) ? rest.outcomeFrame : undefined,
    campaignMission:
      typeof rest.campaignMission === 'number' &&
      Number.isInteger(rest.campaignMission) &&
      rest.campaignMission >= 0 &&
      rest.campaignMission <= 5
        ? (rest.campaignMission as 0 | 1 | 2 | 3 | 4 | 5)
        : 0,
    bossesSlain: typeof rest.bossesSlain === 'number' && Number.isFinite(rest.bossesSlain) ? rest.bossesSlain : 0,
    medpadCalibrated: Boolean(rest.medpadCalibrated),
    breachesCountered: typeof rest.breachesCountered === 'number' && Number.isFinite(rest.breachesCountered) ? rest.breachesCountered : 0,
    breachCooldownTicks: typeof rest.breachCooldownTicks === 'number' && Number.isFinite(rest.breachCooldownTicks) ? rest.breachCooldownTicks : 0,
    nextPatrolFrame: typeof rest.nextPatrolFrame === 'number' && Number.isFinite(rest.nextPatrolFrame) ? rest.nextPatrolFrame : rest.frame + 600,
    upgrades: {
      'harvester-mk2': Boolean(rest.upgrades?.['harvester-mk2']),
      'rearm-bay': Boolean(rest.upgrades?.['rearm-bay']),
      'hero-overdrive': Boolean(rest.upgrades?.['hero-overdrive']),
    },
    husks: Array.isArray(rest.husks) ? rest.husks : [],
    beacons: Array.isArray(rest.beacons) ? rest.beacons : [],
    flares: Array.isArray(rest.flares) ? rest.flares : [],
    breaches: Array.isArray(rest.breaches) ? rest.breaches : [],
    bossHazards: Array.isArray(rest.bossHazards) ? rest.bossHazards : [],
    projectiles: Array.isArray(rest.projectiles) ? rest.projectiles : [],
    decals: Array.isArray(rest.decals) ? rest.decals : [],
    events: Array.isArray(rest.events) ? rest.events : [],
    fogExplored,
    fogLive,
  }
}

export interface HotfSessionConfig {
  readonly seed: number
  readonly theme: PlanetThemeId
  readonly friendlyFireEnabled: boolean
  readonly seats: readonly SeatSpawnConfig[]
  /** A solo campaign mission. `seats` then holds only the player, and the mission rules pick the bots. */
  readonly campaignMission?: CampaignActiveMissionId
}

export interface ConfirmedSettlementAnchor {
  readonly confirmedTick: number
  readonly stateChecksum: string
  readonly sessionDigest: string
}

export interface HotfSyncplaySession {
  readonly session: SyncplaySession<HeroesFallState, HeroesFallInput, unknown, HeroesFallState> | null
  readonly networkedClient?: NetworkedSyncplayClient<HeroesFallState, HeroesFallInput>
  readonly sector: GeneratedSector
  readonly isNetworked: boolean
  readonly localSeatIndex: number
  readonly sessionDigest: string
  stepWithLocalInput(localInput: HeroesFallInput, nowMs?: number): HeroesFallState
  getState(): HeroesFallState
  getConfirmedSettlementAnchor(targetTick?: number): ConfirmedSettlementAnchor | null
  dispose(): void
}

const ENGINE_IDENTITY_HASH = sha256Hex(encodeUtf8('heroes-of-the-fall.fixedpoint-sim.v1'))

export const HOTF_SYNCPLAY_INPUT_OWNERSHIP = 'adopt' as const

export const HOTF_RUNTIME_IDENTITY: KinetixRuntimeIdentity = {
  abiVersion: kinetixRuntimeAbiVersion,
  tickRate: SIM_TICK_RATE as 30,
  inputSchemaId: 'heroes-of-the-fall.input.v1',
  stateSchemaId: 'heroes-of-the-fall.state.v1',
  deterministicVersion: 'hotf-sim-v1',
  engineIdentityHash: ENGINE_IDENTITY_HASH,
}

export function encodeHotfSessionConfig(config: HotfSessionConfig): {
  readonly bytes: Uint8Array
  readonly digest: string
} {
  const bytes = encodeUtf8(canonicalStringify(config as unknown as CanonicalValue))
  return { bytes, digest: kinetixSessionConfigDigest(bytes) }
}

export function decodeHotfSessionConfig(bytes: Uint8Array): HotfSessionConfig {
  return JSON.parse(decodeUtf8(bytes)) as HotfSessionConfig
}

/**
 * Compact canonical wire codec for `HeroesFallInput`.
 * Idle ticks encode as `null` (0 overhead); neutral substitute `null` decodes to `EMPTY_INPUT`.
 */
export function encodeHotfInput(input: HeroesFallInput): CanonicalValue {
  const sp = input.playSpecialId ?? ''
  const hasAction =
    input.playCardSlot !== 0 ||
    sp !== '' ||
    input.moveX >= 0 ||
    input.moveY >= 0 ||
    (input.moveDirX ?? 0) !== 0 ||
    (input.moveDirY ?? 0) !== 0 ||
    Boolean(input.rearmWing) ||
    Boolean(input.redeemAction) ||
    Boolean(input.toggleFriendlyFire) ||
    Boolean(input.endTutorialMode)
  if (!hasAction) return null
  const out: Record<string, CanonicalValue> = {}
  if (input.playCardSlot !== 0) {
    out.c = input.playCardSlot
    out.tx = Math.trunc(input.targetX)
    out.ty = Math.trunc(input.targetY)
  }
  if (sp !== '') {
    out.sp = sp
    out.tx = Math.trunc(input.targetX)
    out.ty = Math.trunc(input.targetY)
  }
  if (input.moveX >= 0 && input.moveY >= 0) {
    out.mx = Math.trunc(input.moveX)
    out.my = Math.trunc(input.moveY)
  }
  if ((input.moveDirX ?? 0) !== 0) out.dx = Math.max(-127, Math.min(127, Math.trunc(input.moveDirX ?? 0)))
  if ((input.moveDirY ?? 0) !== 0) out.dy = Math.max(-127, Math.min(127, Math.trunc(input.moveDirY ?? 0)))
  if (input.rearmWing) out.rw = true
  if (input.redeemAction) out.rd = input.redeemAction
  if (input.toggleFriendlyFire) out.ff = true
  if (input.endTutorialMode) out.et = true
  return out
}

export function decodeHotfInput(encoded: CanonicalValue): HeroesFallInput {
  if (!encoded || typeof encoded !== 'object' || Array.isArray(encoded)) {
    return EMPTY_INPUT
  }
  const r = encoded as Record<string, unknown>
  const playCardSlotRaw = typeof r.c === 'number' ? Math.trunc(r.c) : 0
  const playCardSlot = (playCardSlotRaw >= 1 && playCardSlotRaw <= 5 ? playCardSlotRaw : 0) as 0 | 1 | 2 | 3 | 4 | 5
  const playSpecialId = (typeof r.sp === 'string' ? r.sp : '') as StratagemId | ''
  return {
    playCardSlot,
    playSpecialId,
    targetX: typeof r.tx === 'number' ? Math.trunc(r.tx) : 0,
    targetY: typeof r.ty === 'number' ? Math.trunc(r.ty) : 0,
    moveX: typeof r.mx === 'number' ? Math.trunc(r.mx) : -1,
    moveY: typeof r.my === 'number' ? Math.trunc(r.my) : -1,
    ...(typeof r.dx === 'number' ? { moveDirX: Math.trunc(r.dx) } : {}),
    ...(typeof r.dy === 'number' ? { moveDirY: Math.trunc(r.dy) } : {}),
    ...(r.rw === true ? { rearmWing: true } : {}),
    ...(typeof r.rd === 'string' && r.rd.length > 0 ? { redeemAction: r.rd as RedeemActionId } : {}),
    ...(r.ff === true ? { toggleFriendlyFire: true } : {}),
    ...(r.et === true ? { endTutorialMode: true } : {}),
  }
}

export function createHeroesFallRuntime(
  sector: GeneratedSector,
  playerChassis: HeroChassisId = 'marshal',
  coopBotCount = 3,
  playerPassive: PassiveModId = 'command-aura',
  friendlyFireEnabled = true,
  tutorialMode = false,
  initialState?: HeroesFallState,
  playerDeck?: readonly StratagemId[],
  cruiserModules?: Readonly<Partial<Record<CruiserModuleId, number>>>,
  seatConfigs?: readonly SeatSpawnConfig[],
  explicitConfigBytes?: Uint8Array,
  onStepState?: (next: HeroesFallState) => void,
  campaignMission: CampaignMissionId = 0,
) {
  let current: HeroesFallState =
    initialState ??
    createInitialGameState(
      sector,
      playerChassis,
      coopBotCount,
      playerPassive,
      friendlyFireEnabled,
      tutorialMode,
      playerDeck,
      cruiserModules,
      seatConfigs,
      campaignMission,
    )
  const frameOffset = current.frame
  const configBytes =
    explicitConfigBytes ??
    encodeUtf8(
      JSON.stringify({
        game: 'heroes-of-the-fall',
        seed: sector.seed,
        theme: sector.theme,
        playerChassis,
        playerPassive,
        coopBotCount,
        friendlyFireEnabled,
        playerDeck: playerDeck ?? null,
        cruiserModules: cruiserModules ?? null,
        seatConfigs: seatConfigs ?? null,
        ...(campaignMission ? { campaignMission } : {}),
      }),
    )

  return createInstalledRuntimeAdapter<HeroesFallState, HeroesFallInput, HotfPlatformCommand, HeroesFallState>({
    identity: HOTF_RUNTIME_IDENTITY,
    sessionConfigBytes: configBytes,
    stateStorage: { kind: 'detached' },
    // Apply server-injected `profile-snapshot` commands and live SyncPlay seat-ownership changes deterministically!
    decodeCommand: decodeHotfPlatformCommand,
    step(inputs, commands, context) {
      current = stepHeroesFall(current, inputs, sector, {
        seats: context?.seats,
        commands,
      })
      onStepState?.(current)
    },
    captureState() {
      return current
    },
    restoreState(state) {
      current = state
    },
    frameOf(state) {
      return state.frame - frameOffset
    },
    inspectState(state) {
      return state
    },
    projectState(state) {
      return state
    },
    checksumBytes(state) {
      const buf = new Uint8Array(4)
      const v = state.runningChecksum >>> 0
      buf[0] = v & 0xff
      buf[1] = (v >>> 8) & 0xff
      buf[2] = (v >>> 16) & 0xff
      buf[3] = (v >>> 24) & 0xff
      return buf
    },
    serializeState(state) {
      return serializeGameState(state)
    },
    hydrateState(_frame, bytes) {
      return hydrateGameState(bytes)
    },
  })
}

export function createHotfSyncplaySession(
  sector: GeneratedSector,
  playerChassis: HeroChassisId = 'marshal',
  coopBotCount = 3,
  playerPassive: PassiveModId = 'command-aura',
  friendlyFireEnabled = true,
  tutorialMode = false,
  initialState?: HeroesFallState,
  playerDeck?: readonly StratagemId[],
  cruiserModules?: Readonly<Partial<Record<CruiserModuleId, number>>>,
  seatConfigs?: readonly SeatSpawnConfig[],
  campaignMission: CampaignMissionId = 0,
): HotfSyncplaySession {
  const runtime = createHeroesFallRuntime(
    sector,
    playerChassis,
    coopBotCount,
    playerPassive,
    friendlyFireEnabled,
    tutorialMode,
    initialState,
    playerDeck,
    cruiserModules,
    seatConfigs,
    undefined,
    undefined,
    campaignMission,
  )
  const playerCount = seatConfigs && seatConfigs.length > 0 ? seatConfigs.length : 1 + coopBotCount
  const session = createSyncplaySession<HeroesFallState, HeroesFallInput, unknown, HeroesFallState>(runtime, {
    playerCount,
    defaultInput: EMPTY_INPUT,
    inputOwnership: HOTF_SYNCPLAY_INPUT_OWNERSHIP,
    snapshotBufferSize: 32,
    checksumIntervalFrames: 30,
  })
  const digest = runtime.sessionConfigDigest

  return {
    session,
    sector,
    isNetworked: false,
    localSeatIndex: 0,
    sessionDigest: digest,
    stepWithLocalInput(localInput: HeroesFallInput): HeroesFallState {
      session.setInput(0, localInput)
      for (let i = 1; i < playerCount; i++) session.setInput(i, EMPTY_INPUT)
      session.stepFrames(1)
      return session.getPresentationFrame()
    },
    getState(): HeroesFallState {
      return session.getPresentationFrame()
    },
    getConfirmedSettlementAnchor(targetTick?: number): ConfirmedSettlementAnchor | null {
      const st = session.getPresentationFrame()
      const tick = targetTick ?? st.outcomeFrame ?? st.frame
      return {
        confirmedTick: tick,
        stateChecksum: (st.runningChecksum >>> 0).toString(16).padStart(8, '0'),
        sessionDigest: digest,
      }
    },
    dispose(): void {
      // Local session requires no network teardown
    },
  }
}

/**
 * Create a live multi-human SyncPlay rollback session connected over `transport`
 * (`DevSyncplayAuthorityRoom` in local dev, Cloud Run `SyncplayAuthorityGameRoom` in hosted RUN).
 *
 * Resolves once `session-start` arrives from the authority with this client's authoritative
 * `localSeatIndex` (`0..3`). Every human controls their own Hero seat while unoccupied seats
 * run deterministic AI companions.
 */
export async function createNetworkedHotfSession(
  transport: NetworkedClientTransport,
  sector: GeneratedSector,
  config: HotfSessionConfig,
  playerId?: string,
): Promise<HotfSyncplaySession> {
  const { bytes: fallbackConfigBytes, digest: fallbackDigest } = encodeHotfSessionConfig(config)
  let queuedEdge: HeroesFallInput = EMPTY_INPUT
  // Dedicated FIFO cast queue inside the networked session so delayed pumpPaced ticks never overwrite an unconsumed cast!
  const queuedCasts: Array<{
    readonly playCardSlot: HeroesFallInput['playCardSlot']
    readonly playSpecialId?: StratagemId
    readonly targetX: number
    readonly targetY: number
  }> = []
  let heldMoveDirX = 0
  let heldMoveDirY = 0
  let activeDigest = fallbackDigest
  // Track delivered event multiplicities per frame so multi-tick pumps never drop intermediate VFX,
  // rollbacks never duplicate already-played effects, AND rollback-added events on an already-delivered frame still fire!
  const deliveredCountsByFrame = new Map<number, Map<string, number>>()
  const pendingDeltaEvents: HeroesFallState['events'][number][] = []
  let cachedOutcomeAnchor: ConfirmedSettlementAnchor | null = null

  const eventSig = (ev: HeroesFallState['events'][number]): string =>
    `${ev.kind}|${ev.stratagemId ?? ''}|${ev.x}|${ev.y}|${ev.fromX ?? ''}|${ev.fromY ?? ''}|${ev.text ?? ''}`

  const CHECKSUM_CADENCE_TICKS = 30

  const client = createNetworkedSyncplayClient<HeroesFallState, HeroesFallInput, unknown, HeroesFallState>({
    transport,
    playerId,
    defaultInput: EMPTY_INPUT,
    inputOwnership: HOTF_SYNCPLAY_INPUT_OWNERSHIP,
    encodeInput: encodeHotfInput,
    decodeInput: decodeHotfInput,
    // Neutral remote prediction ensures one-shot Skycalls / terminal actions are never double-predicted!
    remoteInputPrediction: 'neutral',
    // Retain every frame inside the buffer window so confirmed cadence checkpoints stay readable for rdm-settle!
    snapshotRetention: 'window',
    snapshotBufferSize: 120,
    checksumCadenceTicks: CHECKSUM_CADENCE_TICKS,
    maxPredictionTicks: 10,
    pacing: {
      pingIntervalMs: 1000,
      targetLeadTicks: 2,
      maxStepsPerPump: 4,
    },
    runtimeFactory: (_identity, sessionConfigBytes) => {
      let resolvedCfg = config
      try {
        if (sessionConfigBytes && sessionConfigBytes.byteLength > 0) {
          resolvedCfg = decodeHotfSessionConfig(sessionConfigBytes)
          activeDigest = kinetixSessionConfigDigest(sessionConfigBytes)
        }
      } catch {
        resolvedCfg = config
      }
      const p0 = resolvedCfg.seats[0]
      return createHeroesFallRuntime(
        sector,
        p0?.chassis ?? 'marshal',
        Math.max(0, resolvedCfg.seats.length - 1),
        p0?.passive ?? 'command-aura',
        resolvedCfg.friendlyFireEnabled,
        false,
        undefined,
        p0?.deck,
        p0?.cruiserModules,
        resolvedCfg.campaignMission ? undefined : resolvedCfg.seats,
        sessionConfigBytes && sessionConfigBytes.byteLength > 0 ? sessionConfigBytes : fallbackConfigBytes,
        (stepped) => {
          if (stepped.events.length === 0) return
          let delivered = deliveredCountsByFrame.get(stepped.frame)
          if (!delivered) {
            delivered = new Map<string, number>()
            deliveredCountsByFrame.set(stepped.frame, delivered)
            if (deliveredCountsByFrame.size > 96) {
              const oldest = deliveredCountsByFrame.keys().next().value
              if (oldest !== undefined) deliveredCountsByFrame.delete(oldest)
            }
          }
          const seenThisStep = new Map<string, number>()
          for (const ev of stepped.events) {
            const sig = eventSig(ev)
            const nextCount = (seenThisStep.get(sig) ?? 0) + 1
            seenThisStep.set(sig, nextCount)
            const already = delivered.get(sig) ?? 0
            if (nextCount > already) {
              delivered.set(sig, nextCount)
              pendingDeltaEvents.push(ev)
            }
          }
        },
        resolvedCfg.campaignMission ?? 0,
      )
    },
    localInputForTick: () => {
      const edge = queuedEdge
      queuedEdge = EMPTY_INPUT
      const nextCast = queuedCasts.shift()
      const merged: HeroesFallInput = {
        ...edge,
        ...(nextCast
          ? {
              playCardSlot: nextCast.playCardSlot,
              ...(nextCast.playSpecialId ? { playSpecialId: nextCast.playSpecialId } : {}),
              targetX: nextCast.targetX,
              targetY: nextCast.targetY,
            }
          : {}),
        ...(heldMoveDirX !== 0 ? { moveDirX: heldMoveDirX } : {}),
        ...(heldMoveDirY !== 0 ? { moveDirY: heldMoveDirY } : {}),
      }
      return merged
    },
  })

  await client.whenReady()
  const localSeatIndex = client.slot >= 0 && client.slot < 4 ? client.slot : 0

  /**
   * Resolve a hosted SyncPlay settlement anchor matching the exact `checksum-report` wire contract:
   *  - `confirmedTick` MUST be cadence-aligned (`tick % CHECKSUM_CADENCE_TICKS === 0`, >= outcome tick `outcomeFrame - 1`)
   *  - `stateChecksum` MUST be `getConfirmedStateChecksum(confirmedTick + 1)`, which returns the exact
   *    `session.getWireStateChecksum(confirmedTick + 1)` that `networked-client` reported for `tick: confirmedTick`.
   */
  const resolveConfirmedAnchor = (targetOutcomeFrame?: number): ConfirmedSettlementAnchor | null => {
    const applied = client.appliedThrough
    if (applied < 0) return null
    const outcomeTick =
      targetOutcomeFrame !== undefined ? Math.max(0, targetOutcomeFrame - 1) : applied
    const cadenceTick =
      targetOutcomeFrame !== undefined
        ? Math.ceil(outcomeTick / CHECKSUM_CADENCE_TICKS) * CHECKSUM_CADENCE_TICKS
        : Math.floor(applied / CHECKSUM_CADENCE_TICKS) * CHECKSUM_CADENCE_TICKS
    if (cadenceTick > applied) return null
    if (cachedOutcomeAnchor && (targetOutcomeFrame === undefined || cachedOutcomeAnchor.confirmedTick === cadenceTick)) {
      return cachedOutcomeAnchor
    }
    try {
      const stateChecksum = client.getConfirmedStateChecksum(cadenceTick + 1)
      const anchor: ConfirmedSettlementAnchor = { confirmedTick: cadenceTick, stateChecksum, sessionDigest: activeDigest }
      if (targetOutcomeFrame !== undefined) cachedOutcomeAnchor = anchor
      return anchor
    } catch {
      // If `cadenceTick` somehow aged out before settlement read it, advance deterministically by cadence steps
      // so every peer picks the same retained cadence tick & matching `getConfirmedStateChecksum(t + 1)` hash.
      for (let t = cadenceTick + CHECKSUM_CADENCE_TICKS; t <= applied; t += CHECKSUM_CADENCE_TICKS) {
        try {
          const stateChecksum = client.getConfirmedStateChecksum(t + 1)
          const anchor: ConfirmedSettlementAnchor = { confirmedTick: t, stateChecksum, sessionDigest: activeDigest }
          if (targetOutcomeFrame !== undefined) cachedOutcomeAnchor = anchor
          return anchor
        } catch {
          // Try next retained cadence tick
        }
      }
      // Strictly refuse to substitute a presentation hash for a confirmed settlement tick.
      return null
    }
  }

  return {
    session: null,
    networkedClient: client,
    sector,
    isNetworked: true,
    localSeatIndex,
    get sessionDigest() {
      return activeDigest
    },
    stepWithLocalInput(localInput: HeroesFallInput, nowMs?: number): HeroesFallState {
      heldMoveDirX = localInput.moveDirX ?? 0
      heldMoveDirY = localInput.moveDirY ?? 0
      const hasCast = localInput.playCardSlot !== 0 || (localInput.playSpecialId ?? '') !== ''
      if (hasCast && queuedCasts.length < 4) {
        queuedCasts.push({
          playCardSlot: localInput.playCardSlot,
          ...(localInput.playSpecialId ? { playSpecialId: localInput.playSpecialId } : {}),
          targetX: localInput.targetX,
          targetY: localInput.targetY,
        })
      }
      const hasNonCastEdge =
        localInput.moveX >= 0 ||
        localInput.moveY >= 0 ||
        Boolean(localInput.rearmWing) ||
        Boolean(localInput.redeemAction) ||
        Boolean(localInput.toggleFriendlyFire) ||
        Boolean(localInput.endTutorialMode)
      if (hasNonCastEdge) {
        // Merge overlapping 60Hz edge actions cleanly so click-move + rearm + terminal never overwrite each other before 30Hz consumption!
        queuedEdge = {
          ...queuedEdge,
          moveX: localInput.moveX >= 0 ? localInput.moveX : queuedEdge.moveX,
          moveY: localInput.moveY >= 0 ? localInput.moveY : queuedEdge.moveY,
          ...(localInput.rearmWing || queuedEdge.rearmWing ? { rearmWing: true } : {}),
          ...(localInput.redeemAction ? { redeemAction: localInput.redeemAction } : queuedEdge.redeemAction ? { redeemAction: queuedEdge.redeemAction } : {}),
          ...(localInput.toggleFriendlyFire || queuedEdge.toggleFriendlyFire ? { toggleFriendlyFire: true } : {}),
          ...(localInput.endTutorialMode || queuedEdge.endTutorialMode ? { endTutorialMode: true } : {}),
        }
      }
      client.pumpPaced(nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now()))
      const presented = client.getPresentationFrame()
      // Eagerly capture & freeze the confirmed settlement anchor as soon as the outcome tick is confirmed!
      if (!cachedOutcomeAnchor && (presented.phase === 'victory' || presented.phase === 'defeat')) {
        const outcomeTick = presented.outcomeFrame ?? presented.frame
        resolveConfirmedAnchor(outcomeTick)
      }
      if (pendingDeltaEvents.length > 0) {
        const out = pendingDeltaEvents.splice(0, pendingDeltaEvents.length)
        return { ...presented, events: out }
      }
      return presented.events.length > 0 ? { ...presented, events: [] } : presented
    },
    getState(): HeroesFallState {
      return client.getPresentationFrame()
    },
    getConfirmedSettlementAnchor(targetTick?: number): ConfirmedSettlementAnchor | null {
      return resolveConfirmedAnchor(targetTick)
    },
    dispose(): void {
      void client.dispose()
    },
  }
}
