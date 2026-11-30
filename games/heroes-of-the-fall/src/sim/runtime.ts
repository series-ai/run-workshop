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
import { decodeHotfPlatformCommand, type HotfPlatformCommand } from './platformCommands'
import type { GeneratedSector } from './sectorGen'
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

export function hydrateGameState(bytes: Uint8Array): HeroesFallState {
  const wire = JSON.parse(decodeUtf8(bytes)) as SerializedHeroesFallState
  const { fogExploredB64, fogLiveB64, ...rest } = wire
  return {
    ...rest,
    fogExplored: base64ToBytes(fogExploredB64),
    fogLive: base64ToBytes(fogLiveB64),
  }
}

export interface HotfSessionConfig {
  readonly seed: number
  readonly theme: PlanetThemeId
  readonly friendlyFireEnabled: boolean
  readonly seats: readonly SeatSpawnConfig[]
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
  getConfirmedSettlementAnchor(): ConfirmedSettlementAnchor | null
  dispose(): void
}

const ENGINE_IDENTITY_HASH = sha256Hex(encodeUtf8('heroes-of-the-fall.fixedpoint-sim.v1'))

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
      }),
    )

  return createInstalledRuntimeAdapter<HeroesFallState, HeroesFallInput, HotfPlatformCommand, HeroesFallState>({
    identity: HOTF_RUNTIME_IDENTITY,
    sessionConfigBytes: configBytes,
    stateStorage: { kind: 'detached' },
    // The authority injects `profile-snapshot` commands. The sim ignores them (see platformCommands.ts).
    decodeCommand: decodeHotfPlatformCommand,
    step(inputs) {
      current = stepHeroesFall(current, inputs, sector)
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
  )
  const playerCount = seatConfigs && seatConfigs.length > 0 ? seatConfigs.length : 1 + coopBotCount
  const session = createSyncplaySession<HeroesFallState, HeroesFallInput, unknown, HeroesFallState>(runtime, {
    playerCount,
    defaultInput: EMPTY_INPUT,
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
    getConfirmedSettlementAnchor(): ConfirmedSettlementAnchor | null {
      const st = session.getPresentationFrame()
      return {
        confirmedTick: st.frame,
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
  let heldMoveDirX = 0
  let heldMoveDirY = 0
  let activeDigest = fallbackDigest

  const client = createNetworkedSyncplayClient<HeroesFallState, HeroesFallInput, unknown, HeroesFallState>({
    transport,
    playerId,
    defaultInput: EMPTY_INPUT,
    encodeInput: encodeHotfInput,
    decodeInput: decodeHotfInput,
    // Neutral remote prediction ensures one-shot Skycalls / terminal actions are never double-predicted!
    remoteInputPrediction: 'neutral',
    snapshotBufferSize: 64,
    checksumCadenceTicks: 30,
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
        resolvedCfg.seats,
        sessionConfigBytes && sessionConfigBytes.byteLength > 0 ? sessionConfigBytes : fallbackConfigBytes,
      )
    },
    localInputForTick: () => {
      const edge = queuedEdge
      queuedEdge = EMPTY_INPUT
      const merged: HeroesFallInput = {
        ...edge,
        ...(heldMoveDirX !== 0 ? { moveDirX: heldMoveDirX } : {}),
        ...(heldMoveDirY !== 0 ? { moveDirY: heldMoveDirY } : {}),
      }
      return merged
    },
  })

  await client.whenReady()
  const localSeatIndex = client.slot >= 0 && client.slot < 4 ? client.slot : 0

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
      const hasEdge =
        localInput.playCardSlot !== 0 ||
        (localInput.playSpecialId ?? '') !== '' ||
        localInput.moveX >= 0 ||
        localInput.moveY >= 0 ||
        Boolean(localInput.rearmWing) ||
        Boolean(localInput.redeemAction) ||
        Boolean(localInput.toggleFriendlyFire) ||
        Boolean(localInput.endTutorialMode)
      if (hasEdge) {
        // Merge overlapping 60Hz edge actions cleanly so click-move + rearm + Skycall never overwrite each other before 30Hz consumption!
        queuedEdge = {
          moveX: localInput.moveX >= 0 ? localInput.moveX : queuedEdge.moveX,
          moveY: localInput.moveY >= 0 ? localInput.moveY : queuedEdge.moveY,
          playCardSlot: localInput.playCardSlot !== 0 ? localInput.playCardSlot : queuedEdge.playCardSlot,
          playSpecialId: (localInput.playSpecialId ?? '') !== '' ? localInput.playSpecialId : queuedEdge.playSpecialId,
          targetX:
            localInput.playCardSlot !== 0 || (localInput.playSpecialId ?? '') !== ''
              ? localInput.targetX
              : queuedEdge.targetX,
          targetY:
            localInput.playCardSlot !== 0 || (localInput.playSpecialId ?? '') !== ''
              ? localInput.targetY
              : queuedEdge.targetY,
          ...(localInput.rearmWing || queuedEdge.rearmWing ? { rearmWing: true } : {}),
          ...(localInput.redeemAction ? { redeemAction: localInput.redeemAction } : queuedEdge.redeemAction ? { redeemAction: queuedEdge.redeemAction } : {}),
          ...(localInput.toggleFriendlyFire || queuedEdge.toggleFriendlyFire ? { toggleFriendlyFire: true } : {}),
          ...(localInput.endTutorialMode || queuedEdge.endTutorialMode ? { endTutorialMode: true } : {}),
        }
      }
      client.pumpPaced(nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now()))
      return client.getPresentationFrame()
    },
    getState(): HeroesFallState {
      return client.getPresentationFrame()
    },
    getConfirmedSettlementAnchor(): ConfirmedSettlementAnchor | null {
      const tick = client.appliedThrough
      if (tick < 0) return null
      try {
        const stateChecksum = client.getConfirmedStateChecksum(tick)
        return { confirmedTick: tick, stateChecksum, sessionDigest: activeDigest }
      } catch {
        const st = client.getPresentationFrame()
        return {
          confirmedTick: Math.max(0, tick),
          stateChecksum: (st.runningChecksum >>> 0).toString(16).padStart(8, '0'),
          sessionDigest: activeDigest,
        }
      }
    },
    dispose(): void {
      void client.dispose()
    },
  }
}
