import type {
  GatedCall,
  InstanceAirlockTicket,
  MultiplayerApi,
  Protocol,
  ServerPlayer,
  ServerRoom,
} from '@series-inc/rundot-game-sdk'
import {
  bytesToBase64,
  canonicalStringify,
  createNetworkedSyncplayClient,
  decodeUtf8,
  encodeUtf8,
  type CanonicalValue,
  type NetworkedClientTransport,
  type NetworkedSyncplayClient,
} from '@series-inc/rundot-syncplay'
import {
  createInstalledRuntimeAdapter,
  kinetixRuntimeAbiVersion,
  kinetixSessionConfigDigest,
  sha256Hex,
  type KinetixRuntimeIdentity,
} from '@series-inc/rundot-syncplay/core/runtime'
import type { DropPlan } from './meta'
import {
  DEFAULT_CRUISER_MODULES,
  isServerSimulationActive,
  parseAdmissionProfileSnapshot,
  type CareerStats,
  type MissionPayoutBreakdown,
} from './persist'
import {
  encodeHotfSessionConfig,
  HOTF_RUNTIME_IDENTITY,
  HOTF_SYNCPLAY_INPUT_OWNERSHIP,
  type HotfSessionConfig,
} from './sim/runtime'
import { decodeHotfPlatformCommand, type HotfPlatformCommand } from './sim/platformCommands'
import type { SeatSpawnConfig } from './sim/step'
import {
  CHASSIS_BY_ID,
  HERO_FACTIONS,
  HEROES_BY_FACTION,
  resolveEffectiveDeck,
  STARTER_SKYCALL_IDS,
  type CruiserModuleId,
  type HeroChassisId,
  type PassiveModId,
  type StratagemId,
} from './sim/stratagems'

export const BRIDGE_ROOM_TYPE = 'orbital_bridge' as const
export const MISSION_ROOM_TYPE = 'sector_mission' as const

/** Every gated call that the staged airlock launch (Path A) makes. */
const STAGED_LOBBY_CALLS: readonly GatedCall[] = [
  'multiplayer.createStagedLobby',
  'multiplayer.commitStagedLobby',
  'multiplayer.joinRoomWithAirlockTicket',
  'multiplayer.cancelStagedLobby',
]

const SESSION_MSG_TYPE = 'rdm'
const BINARY_SESSION_MSG_TYPE = 'rdm-bin'
const SETTLEMENT_MSG_TYPE = 'rdm-settle'

export interface SquadMemberSeat {
  readonly seatIndex: number
  readonly profileId: string | null
  readonly displayName: string
  readonly isHuman: boolean
  readonly isSelf: boolean
  readonly isHost: boolean
  readonly ready: boolean
  readonly connected: boolean
  readonly chassis: HeroChassisId
  readonly passive: PassiveModId
  readonly deck: readonly StratagemId[]
  readonly cruiserModules: Readonly<Record<CruiserModuleId, number>>
}

export type SquadRoomPhase = 'bridge' | 'airlock-launching' | 'in-mission' | 'returning-to-bridge'

export interface SquadRoomSnapshot {
  readonly mode: 'live-room' | 'local-squad'
  readonly phase: SquadRoomPhase
  readonly bridgeRoomId: string | null
  readonly bridgeCode: string | null
  readonly missionRoomId: string | null
  readonly missionCode: string | null
  readonly isHost: boolean
  readonly members: readonly SquadMemberSeat[]
  readonly humanCount: number
  readonly allHumansReady: boolean
  readonly serverPersistenceActive: boolean
  readonly statusText: string | null
}

export interface RoomSettlementPayload {
  readonly runId: string
  readonly confirmedTick: number
  readonly stateChecksum: string
  readonly sessionDigest?: string
  readonly playerInputs: Readonly<Record<string, Readonly<Record<string, number>>>>
}

export interface HotfRoomTransport extends NetworkedClientTransport {
  readonly roomId: string
  readonly roomCode: string
  readonly playerId: string
  reportSettlement(payload: RoomSettlementPayload): void
  close(): void
}

export interface MissionLaunchOutcome {
  readonly usedLiveRoom: boolean
  readonly missionRoomId: string | null
  readonly missionCode: string | null
  readonly missionTransport: HotfRoomTransport | null
  readonly sessionConfig: HotfSessionConfig
  readonly lobbyId: string | null
  readonly ticket: InstanceAirlockTicket | null
  readonly stampedPlan: DropPlan
}

type BridgeWireMessage =
  | {
      readonly type: 'hotf:member_kit'
      readonly profileId: string
      readonly chassis: HeroChassisId
      readonly passive: PassiveModId
      readonly deck: readonly StratagemId[]
      readonly ready: boolean
      readonly cruiserModules?: Readonly<Record<CruiserModuleId, number>>
      /** True when this member's access gate requires sign-in for Path A staged-lobby calls. */
      readonly stagedNeedsSignIn?: boolean
    }
  | {
      readonly type: 'hotf:drop_plan'
      readonly plan: DropPlan
      readonly friendlyFire: boolean
    }
  | {
      readonly type: 'hotf:launch_lobby'
      readonly launchId: string
      readonly lobbyId: string
      readonly plan: DropPlan
      readonly friendlyFire: boolean
    }
  | {
      readonly type: 'hotf:launch_room_code'
      readonly launchId: string
      readonly roomCode: string
      readonly plan: DropPlan
      readonly friendlyFire: boolean
      /** Set after a good staged launch. Only a member that could not use this lobby joins by the code. */
      readonly fallbackForLobbyId?: string
    }

interface PeerKitState {
  chassis: HeroChassisId
  passive: PassiveModId
  deck: readonly StratagemId[]
  ready: boolean
  cruiserModules: Readonly<Record<CruiserModuleId, number>>
  stagedNeedsSignIn?: boolean
}

type SdkApi = typeof import('@series-inc/rundot-game-sdk/api').default

let sdkPromise: Promise<SdkApi> | null = null
function getSdk(): Promise<SdkApi> {
  if (!sdkPromise) {
    sdkPromise = import('@series-inc/rundot-game-sdk/api').then((m) => m.default)
  }
  return sdkPromise
}

async function getMultiplayerApi(): Promise<MultiplayerApi | null> {
  if (typeof window === 'undefined') return null
  try {
    const sdk = await getSdk()
    const hasDevServer = Boolean(
      (window as unknown as { __RUNDOT_MULTIPLAYER_DEV_SERVER__?: string }).__RUNDOT_MULTIPLAYER_DEV_SERVER__,
    )
    if (!hasDevServer && (!sdk.isAvailable() || sdk.isMock())) return null
    return sdk.realtime ?? null
  } catch {
    return null
  }
}

function safeLeaveRoom(room: ServerRoom<Protocol> | null): void {
  if (!room) return
  try {
    room.leave()
  } catch {
    // Non-fatal
  }
}

function makeIdempotencyKey(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function buildSyncplayRuntimeMetadata(
  identity: KinetixRuntimeIdentity,
  sessionConfigBytes: Uint8Array,
): Record<string, unknown> {
  return {
    syncplayRuntime: {
      inputOwnership: HOTF_SYNCPLAY_INPUT_OWNERSHIP,
      runtimeIdentity: { ...identity },
      sessionConfigBytes: bytesToBase64(sessionConfigBytes),
      sessionConfigDigest: kinetixSessionConfigDigest(sessionConfigBytes),
    },
  }
}

const BRIDGE_ENGINE_HASH = sha256Hex(encodeUtf8('heroes-of-the-fall.orbital-bridge.v1'))
const BRIDGE_RUNTIME_IDENTITY: KinetixRuntimeIdentity = {
  abiVersion: kinetixRuntimeAbiVersion,
  tickRate: 10,
  inputSchemaId: 'hotf.bridge.input.v1',
  stateSchemaId: 'hotf.bridge.state.v1',
  deterministicVersion: 'hotf-bridge-v1',
  engineIdentityHash: BRIDGE_ENGINE_HASH,
}

/**
 * Wraps a `ServerRoom<Protocol>` into a `NetworkedClientTransport` speaking the official
 * `rdm` / `rdm-bin` / `rdm-settle` channels, buffering early messages until `onMessage` attaches
 * so `session-start` is never dropped.
 */
export function createServerRoomTransport(
  room: ServerRoom<Protocol>,
  onRawRdmInspect?: (parsed: unknown) => void,
): HotfRoomTransport {
  let messageHandler: ((text: string) => void) | undefined
  let binaryHandler: ((bytes: Uint8Array) => void) | undefined
  const earlyFrames: Array<{ kind: 'text'; text: string } | { kind: 'binary'; bytes: Uint8Array }> = []
  let draining = false
  let closed = false

  const drain = () => {
    if (draining) return
    draining = true
    try {
      while (earlyFrames.length > 0) {
        const head = earlyFrames[0]!
        if (head.kind === 'text') {
          if (!messageHandler) break
          earlyFrames.shift()
          messageHandler(head.text)
        } else {
          if (!binaryHandler) break
          earlyFrames.shift()
          binaryHandler(head.bytes)
        }
      }
    } finally {
      draining = false
    }
  }

  room.onRaw(SESSION_MSG_TYPE, (data: unknown) => {
    const text = typeof data === 'string' ? data : JSON.stringify(data)
    if (onRawRdmInspect) {
      try {
        onRawRdmInspect(typeof data === 'string' ? JSON.parse(data) : data)
      } catch {
        // Ignore non-JSON frames
      }
    }
    if (messageHandler && earlyFrames.length === 0 && !draining) {
      messageHandler(text)
      return
    }
    if (earlyFrames.length < 4096) {
      earlyFrames.push({ kind: 'text', text })
      drain()
    }
  })

  const binRoom = room as unknown as {
    supportsBinaryMessages?: boolean
    sendBinaryMessage?: (type: string, bytes: Uint8Array) => void
    onBinaryMessage?: (type: string, cb: (bytes: Uint8Array) => void) => void
  }
  const supportsBinary =
    binRoom.supportsBinaryMessages === true &&
    typeof binRoom.sendBinaryMessage === 'function' &&
    typeof binRoom.onBinaryMessage === 'function'

  if (supportsBinary) {
    binRoom.onBinaryMessage!(BINARY_SESSION_MSG_TYPE, (bytes: Uint8Array) => {
      if (binaryHandler && earlyFrames.length === 0 && !draining) {
        binaryHandler(bytes)
        return
      }
      if (earlyFrames.length < 4096) {
        earlyFrames.push({ kind: 'binary', bytes: bytes.slice() })
        drain()
      }
    })
  }

  return {
    roomId: room.roomId,
    roomCode: room.roomCode,
    playerId: room.playerId,
    send(text: string): void {
      if (closed) return
      room.sendRaw(SESSION_MSG_TYPE, text)
    },
    onMessage(handler: (text: string) => void): void {
      messageHandler = handler
      drain()
    },
    ...(supportsBinary
      ? {
          sendBinary(bytes: Uint8Array): void {
            if (closed) return
            binRoom.sendBinaryMessage!(BINARY_SESSION_MSG_TYPE, bytes)
          },
          onBinaryMessage(handler: (bytes: Uint8Array) => void): void {
            binaryHandler = handler
            drain()
          },
        }
      : {}),
    reportSettlement(payload: RoomSettlementPayload): void {
      if (closed) return
      room.sendRaw(SETTLEMENT_MSG_TYPE, canonicalStringify(payload as unknown as CanonicalValue))
    },
    close(): void {
      if (closed) return
      closed = true
      safeLeaveRoom(room)
    },
  }
}

/** Deterministic AI companion roster matching `createInitialGameState` seat backfill. */
export function buildAiCompanionSeats(
  hostChassis: HeroChassisId,
  seed: number,
  startSeatIndex: number,
): readonly SquadMemberSeat[] {
  const hostFaction = CHASSIS_BY_ID[hostChassis].faction
  const otherFactions = HERO_FACTIONS.map((f) => f.id).filter((f) => f !== hostFaction)
  const out: SquadMemberSeat[] = []
  for (let idx = startSeatIndex; idx < 4; idx++) {
    const fi = (idx - 1) % otherFactions.length
    const pool = HEROES_BY_FACTION[otherFactions[fi]!]
    const bot = pool[(seed + (idx - 1)) % pool.length]!
    out.push({
      seatIndex: idx,
      profileId: null,
      displayName: bot.shortName,
      isHuman: false,
      isSelf: false,
      isHost: false,
      ready: true,
      connected: true,
      chassis: bot.id,
      passive: 'command-aura',
      deck: bot.defaultDeck.slice(0, 4),
      cruiserModules: { ...DEFAULT_CRUISER_MODULES },
    })
  }
  return out
}

interface BridgeSimState {
  readonly frame: number
  readonly seq: number
  readonly kitsBySlot: Readonly<Record<string, Extract<BridgeWireMessage, { type: 'hotf:member_kit' }>>>
  readonly dropPlan: Extract<BridgeWireMessage, { type: 'hotf:drop_plan' }> | null
  readonly latestLaunch:
    | Extract<BridgeWireMessage, { type: 'hotf:launch_lobby' }>
    | Extract<BridgeWireMessage, { type: 'hotf:launch_room_code' }>
    | null
}

/**
 * Unified Syncplay Squad Coordinator for Heroes of the Fall.
 *
 * Manages:
 *  - Persistent `orbital_bridge` deterministic Syncplay room (6-char code, live 4-seat roster,
 *    ready-up, host DropPlan synced over official `rdm` protocol)
 *  - Bridge -> Mission launch:
 *      - Hosted RUN Cloud Run: staged airlock (`createStagedLobby` -> `commitStagedLobby` -> `joinRoomWithAirlockTicket`)
 *      - Local Vite dev server (`rundotMultiplayerPlugin`, port 9027) / fallback: direct `sector_mission` room code handoff
 *  - Server-stamped `admissionSnapshot` ingestion (unlocked Skycalls, active_deck, Cruiser tiers)
 *  - Quorum + `soloPolicy` mission settlement (`rdm-settle` -> `settle_mission_contract`)
 *  - Mission -> Bridge return (`preserveSquad: true`) keeping the persistent `orbital_bridge` room alive!
 *  - Seamless local-squad fallback when running standalone/offline.
 */
export class HotfSquadCoordinator {
  private bridgeRoom: ServerRoom<Protocol> | null = null
  private bridgeTransport: HotfRoomTransport | null = null
  private bridgeClient: NetworkedSyncplayClient<BridgeSimState, BridgeWireMessage | null> | null = null
  private bridgePumpTimer: number | null = null
  private bridgeOutboundQueue: BridgeWireMessage[] = []
  private seenLaunchIds = new Set<string>()
  /** The last staged lobby that this member could not use, and the last fallback code. They can arrive in any order. */
  private missedLobbyId: string | null = null
  private lobbyFallback: { readonly lobbyId: string; readonly join: () => void } | null = null

  private missionRoom: ServerRoom<Protocol> | null = null
  private missionTransport: HotfRoomTransport | null = null
  private phase: SquadRoomPhase = 'bridge'
  private serverPersistenceActive = false
  private statusText: string | null = null
  private localProfileId: string | null = null
  private localName = 'Commander'
  private localReady = true
  private localStagedNeedsSignIn = false
  private localKit: PeerKitState = {
    chassis: 'marshal',
    passive: 'command-aura',
    deck: [...STARTER_SKYCALL_IDS],
    ready: true,
    cruiserModules: { ...DEFAULT_CRUISER_MODULES },
  }
  private currentPlan: DropPlan = {
    theme: 'temperate',
    chassis: 'marshal',
    passive: 'command-aura',
    deck: null,
    seed: 17,
  }
  private currentFriendlyFire = true
  private peerKits = new Map<string, PeerKitState>()
  private listeners = new Set<(snap: SquadRoomSnapshot) => void>()
  private remotePlanHandler: ((plan: DropPlan, friendlyFire: boolean) => void) | null = null
  private remoteLaunchHandler: ((outcome: MissionLaunchOutcome, friendlyFire: boolean) => void) | null = null

  subscribe(listener: (snap: SquadRoomSnapshot) => void): () => void {
    this.listeners.add(listener)
    listener(this.getSnapshot())
    return () => {
      this.listeners.delete(listener)
    }
  }

  onRemotePlan(handler: (plan: DropPlan, friendlyFire: boolean) => void): void {
    this.remotePlanHandler = handler
  }

  onRemoteMissionLaunch(handler: (outcome: MissionLaunchOutcome, friendlyFire: boolean) => void): void {
    this.remoteLaunchHandler = handler
  }

  private emit(): void {
    const snap = this.getSnapshot()
    for (const fn of this.listeners) fn(snap)
  }

  /** Single canonical ordered human ID list (seat 0 = Host) shared by UI, DropPlan sync, and launch admission. */
  private resolveOrderedHumanIds(room: ServerRoom<Protocol>): string[] {
    const orderedIds: string[] = []
    const confirmedSeats = this.bridgeClient?.ready ? this.bridgeClient.confirmedSeats : []
    for (const cs of confirmedSeats) {
      if (cs.kind === 'human' && cs.owner && !orderedIds.includes(cs.owner)) {
        orderedIds.push(cs.owner)
      }
    }
    for (const p of room.players) {
      if (p.id && !orderedIds.includes(p.id)) orderedIds.push(p.id)
    }
    for (const pid of this.peerKits.keys()) {
      if (pid && !orderedIds.includes(pid)) orderedIds.push(pid)
    }
    if (room.playerId && !orderedIds.includes(room.playerId)) {
      orderedIds.push(room.playerId)
    }
    return orderedIds
  }

  /** Single canonical host check (seat 0 owner from confirmed seats, matching roster UI and launch guards). */
  private isLocalHost(): boolean {
    const room = this.bridgeRoom
    if (!room) return true
    const hasConfirmedHuman =
      this.bridgeClient?.confirmedSeats.some((cs) => cs.kind === 'human' && Boolean(cs.owner)) ?? false
    if (!hasConfirmedHuman) {
      // Before confirmed seats arrive on join, trust room.isCreator so a joining guest never mistakes itself for Host!
      return Boolean(room.isCreator)
    }
    const orderedIds = this.resolveOrderedHumanIds(room)
    if (orderedIds.length > 0) return orderedIds[0] === room.playerId
    return Boolean(room.isCreator)
  }

  getSnapshot(): SquadRoomSnapshot {
    const room = this.bridgeRoom
    const mode: 'live-room' | 'local-squad' = room ? 'live-room' : 'local-squad'
    const humans: SquadMemberSeat[] = []

    if (room) {
      const playersById = new Map<string, ServerPlayer>()
      for (const p of room.players) playersById.set(p.id, p)
      const orderedIds = this.resolveOrderedHumanIds(room)

      orderedIds.slice(0, 4).forEach((pid, idx) => {
        const isSelf = pid === room.playerId
        const p = playersById.get(pid)
        const kit = isSelf ? this.localKit : this.peerKits.get(pid)
        humans.push({
          seatIndex: idx,
          profileId: pid,
          displayName: p?.username || (isSelf ? this.localName : `Trooper ${idx + 1}`),
          isHuman: true,
          isSelf,
          isHost: idx === 0,
          ready: isSelf ? (orderedIds.length <= 1 ? true : this.localReady) : (kit?.ready ?? true),
          connected: true,
          chassis: kit?.chassis ?? 'marshal',
          passive: kit?.passive ?? 'command-aura',
          deck: kit?.deck ?? [...STARTER_SKYCALL_IDS],
          cruiserModules: kit?.cruiserModules ?? { ...DEFAULT_CRUISER_MODULES },
        })
      })
    } else {
      humans.push({
        seatIndex: 0,
        profileId: this.localProfileId,
        displayName: this.localName,
        isHuman: true,
        isSelf: true,
        isHost: true,
        ready: true,
        connected: true,
        chassis: this.localKit.chassis,
        passive: this.localKit.passive,
        deck: this.localKit.deck,
        cruiserModules: this.localKit.cruiserModules,
      })
    }

    const isHost = this.isLocalHost()
    const aiBackfill = buildAiCompanionSeats(this.localKit.chassis, this.currentPlan.seed, humans.length)
    const members = [...humans, ...aiBackfill].slice(0, 4)
    const humanCount = humans.length
    const allHumansReady = humanCount <= 1 || humans.every((m) => m.ready)

    return {
      mode,
      phase: this.phase,
      bridgeRoomId: room?.roomId ?? null,
      bridgeCode: room?.roomCode ?? null,
      missionRoomId: this.missionRoom?.roomId ?? null,
      missionCode: this.missionRoom?.roomCode ?? null,
      isHost,
      members,
      humanCount,
      allHumansReady,
      serverPersistenceActive: this.serverPersistenceActive,
      statusText: this.statusText,
    }
  }

  /** Build canonical 4-seat `HotfSessionConfig` from the live Bridge roster. */
  buildSessionConfig(plan: DropPlan, friendlyFire: boolean): HotfSessionConfig {
    const snap = this.getSnapshot()
    const seats: SeatSpawnConfig[] = snap.members.map((m) => ({
      isHuman: m.isHuman,
      // Only apply host DropPlan's chassis/passive to the host seat; each non-host human keeps their own personal kit!
      chassis: m.isHost ? plan.chassis : m.chassis,
      passive: m.isHost ? plan.passive : m.passive,
      deck: m.deck.length === 4 ? [...m.deck] : [...STARTER_SKYCALL_IDS],
      cruiserModules: m.cruiserModules,
    }))
    return {
      seed: plan.seed,
      theme: plan.theme,
      friendlyFireEnabled: friendlyFire,
      seats,
    }
  }

  /** Sync local Hero, Passive, Deck & Cruiser tiers into coordinator + broadcast if in a live Bridge room. */
  syncLocalState(plan: DropPlan, career: CareerStats, friendlyFire: boolean): void {
    this.currentPlan = plan
    this.currentFriendlyFire = friendlyFire
    const effectiveDeck = resolveEffectiveDeck(plan.chassis, career.unlockedSkycalls, plan.deck, false)
    this.localKit = {
      chassis: plan.chassis,
      passive: plan.passive,
      deck: effectiveDeck,
      ready: this.localReady,
      cruiserModules: career.cruiserModules,
    }
    if (this.bridgeRoom) {
      this.enqueueBridgeWire({
        type: 'hotf:member_kit',
        profileId: this.bridgeRoom.playerId,
        chassis: this.localKit.chassis,
        passive: this.localKit.passive,
        deck: this.localKit.deck,
        ready: this.localReady,
        cruiserModules: this.localKit.cruiserModules,
        stagedNeedsSignIn: this.localStagedNeedsSignIn,
      })
      if (this.isLocalHost()) {
        this.enqueueBridgeWire({ type: 'hotf:drop_plan', plan, friendlyFire })
      }
    }
    this.emit()
  }

  toggleReady(): void {
    this.localReady = !this.localReady
    this.localKit = { ...this.localKit, ready: this.localReady }
    if (this.bridgeRoom) {
      this.enqueueBridgeWire({
        type: 'hotf:member_kit',
        profileId: this.bridgeRoom.playerId,
        chassis: this.localKit.chassis,
        passive: this.localKit.passive,
        deck: this.localKit.deck,
        ready: this.localReady,
        cruiserModules: this.localKit.cruiserModules,
        stagedNeedsSignIn: this.localStagedNeedsSignIn,
      })
    }
    this.emit()
  }

  /** Connect to or create a persistent `orbital_bridge` Syncplay room if hosted MP or dev server is available. */
  async init(initialPlan: DropPlan, career: CareerStats, friendlyFire: boolean): Promise<SquadRoomSnapshot> {
    this.serverPersistenceActive = await isServerSimulationActive()
    if (typeof window !== 'undefined') {
      try {
        const sdk = await getSdk()
        if (sdk.isAvailable()) {
          const prof = sdk.getProfile?.()
          if (prof) {
            if (prof.id) this.localProfileId = prof.id
            if (prof.name || prof.username) this.localName = prof.name || prof.username || 'Commander'
          }
          this.localStagedNeedsSignIn = STAGED_LOBBY_CALLS.some((call) => sdk.accessGate.requiresSignIn(call))
        }
      } catch {
        // Offline/local preview
      }
    }
    this.syncLocalState(initialPlan, career, friendlyFire)

    const mp = await getMultiplayerApi()
    if (!mp) {
      this.emit()
      return this.getSnapshot()
    }

    try {
      const bridgeCfgBytes = encodeUtf8(canonicalStringify({ kind: 'hotf-orbital-bridge', v: 1 }))
      const room = await mp.createRoom<Protocol>(BRIDGE_ROOM_TYPE, {
        criteria: { seed: initialPlan.seed, theme: initialPlan.theme },
        createOptions: {
          isPrivate: true,
          maxPlayers: 4,
          metadata: buildSyncplayRuntimeMetadata(BRIDGE_RUNTIME_IDENTITY, bridgeCfgBytes),
        },
      })
      this.attachBridgeRoom(room)
      this.statusText = `Squad Bridge ${room.roomCode} live`
    } catch {
      // Graceful fallback when no multiplayer room server is reachable
      this.bridgeRoom = null
      this.statusText = null
    }
    this.emit()
    return this.getSnapshot()
  }

  /** Join a live 6-char `orbital_bridge` room code. Returns true if joined via Syncplay MP. */
  async joinLiveRoomCode(code: string): Promise<boolean> {
    const clean = code.trim().toUpperCase()
    if (!/^[A-Z0-9]{6}$/.test(clean)) return false
    const mp = await getMultiplayerApi()
    if (!mp) return false
    try {
      const prevRoom = this.bridgeRoom
      const room = await mp.joinRoomByCode<Protocol>(clean)
      if (prevRoom && prevRoom.roomId !== room.roomId) {
        this.teardownBridgeClient()
        safeLeaveRoom(prevRoom)
      }
      this.attachBridgeRoom(room)
      this.statusText = `Joined Squad Bridge ${room.roomCode}`
      this.emit()
      return true
    } catch {
      return false
    }
  }

  private teardownBridgeClient(): void {
    if (this.bridgePumpTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.bridgePumpTimer)
      this.bridgePumpTimer = null
    }
    if (this.bridgeClient) {
      void this.bridgeClient.dispose()
      this.bridgeClient = null
    }
    this.bridgeTransport = null
    this.bridgeOutboundQueue = []
  }

  private attachBridgeRoom(room: ServerRoom<Protocol>): void {
    this.teardownBridgeClient()
    this.peerKits.clear()
    this.bridgeRoom = room
    this.localProfileId = room.playerId
    this.phase = 'bridge'

    const transport = createServerRoomTransport(room, (raw) => this.ingestAdmissionSnapshots(raw))
    this.bridgeTransport = transport

    const selfId = room.playerId
    let simState: BridgeSimState = {
      frame: 0,
      seq: 0,
      kitsBySlot: {},
      dropPlan: null,
      latestLaunch: null,
    }

    const client = createNetworkedSyncplayClient<BridgeSimState, BridgeWireMessage | null>({
      transport,
      playerId: selfId,
      defaultInput: null,
      inputOwnership: HOTF_SYNCPLAY_INPUT_OWNERSHIP,
      encodeInput: (inp) => (inp ? (inp as unknown as CanonicalValue) : null),
      decodeInput: (enc) => (enc && typeof enc === 'object' && !Array.isArray(enc) ? (enc as unknown as BridgeWireMessage) : null),
      remoteInputPrediction: 'neutral',
      snapshotBufferSize: 16,
      checksumCadenceTicks: 50,
      maxPredictionTicks: 4,
      runtimeFactory: (_identity, sessionConfigBytes) =>
        createInstalledRuntimeAdapter<BridgeSimState, BridgeWireMessage | null, HotfPlatformCommand, BridgeSimState>({
          identity: BRIDGE_RUNTIME_IDENTITY,
          // The authority injects `profile-snapshot` commands. The Bridge sim ignores them (see platformCommands.ts).
          decodeCommand: decodeHotfPlatformCommand,
          sessionConfigBytes:
            sessionConfigBytes && sessionConfigBytes.byteLength > 0
              ? sessionConfigBytes
              : encodeUtf8(canonicalStringify({ kind: 'hotf-orbital-bridge', v: 1 })),
          stateStorage: { kind: 'detached' },
          step: (inputs) => {
            let kits = simState.kitsBySlot
            let dropPlan = simState.dropPlan
            let latestLaunch = simState.latestLaunch
            let seq = simState.seq
            for (let i = 0; i < inputs.length; i++) {
              const msg = inputs[i]
              if (!msg) continue
              seq++
              if (msg.type === 'hotf:member_kit') {
                kits = { ...kits, [msg.profileId]: msg }
              } else if (msg.type === 'hotf:drop_plan') {
                dropPlan = msg
              } else if (msg.type === 'hotf:launch_lobby' || msg.type === 'hotf:launch_room_code') {
                latestLaunch = msg
              }
            }
            simState = {
              frame: simState.frame + 1,
              seq,
              kitsBySlot: kits,
              dropPlan,
              latestLaunch,
            }
          },
          captureState: () => simState,
          restoreState: (st) => {
            simState = st
          },
          frameOf: (st) => st.frame,
          inspectState: (st) => st,
          projectState: (st) => st,
          checksumBytes: (st) => {
            const buf = new Uint8Array(4)
            buf[0] = st.frame & 0xff
            buf[1] = (st.frame >> 8) & 0xff
            buf[2] = st.seq & 0xff
            buf[3] = (st.seq >> 8) & 0xff
            return buf
          },
          serializeState: (st) => encodeUtf8(JSON.stringify(st)),
          hydrateState: (_f, bytes) => JSON.parse(decodeUtf8(bytes)) as BridgeSimState,
        }),
      localInputForTick: () => this.bridgeOutboundQueue.shift() ?? null,
    })
    this.bridgeClient = client

    let lastSeqApplied = -1
    let lastSeatSig = ''
    const processConfirmedBridgeFrames = () => {
      if (!client.ready) return
      const seatSig = client.confirmedSeats
        .map((s) => `${s.slot}:${s.kind}:${s.owner ?? ''}`)
        .join('|')
      if (seatSig !== lastSeatSig) {
        lastSeatSig = seatSig
        this.emit()
      }
      const cur = client.getPresentationFrame()
      if (cur.seq !== lastSeqApplied) {
        lastSeqApplied = cur.seq
        // Only apply kits for peers currently present in room.players or active confirmedSeats (never resurrect departed peers!)
        const activeIds = new Set<string>()
        for (const p of room.players) if (p.id) activeIds.add(p.id)
        for (const cs of client.confirmedSeats) if (cs.kind === 'human' && cs.owner) activeIds.add(cs.owner)
        for (const kitMsg of Object.values(cur.kitsBySlot)) {
          if (activeIds.has(kitMsg.profileId)) {
            this.handleBridgeWire(kitMsg)
          }
        }
        if (cur.dropPlan) {
          this.handleBridgeWire(cur.dropPlan)
        }
        if (cur.latestLaunch) {
          this.handleBridgeWire(cur.latestLaunch)
        }
      }
      // Always reconcile confirmed host dropPlan on non-host peers even if seq did not change (e.g. right after confirmedSeats settles).
      if (cur.dropPlan && !this.isLocalHost()) {
        this.handleBridgeWire(cur.dropPlan)
      }
    }

    // Also accept ephemeral broadcasts as a fast low-latency hint for kits/plans
    client.onEphemeral((_slot, payload) => {
      this.handleBridgeWire(payload)
    })

    if (typeof window !== 'undefined') {
      this.bridgePumpTimer = window.setInterval(() => {
        if (!this.bridgeClient || !this.bridgeClient.ready) return
        try {
          this.bridgeClient.pumpPaced(performance.now())
          processConfirmedBridgeFrames()
        } catch {
          // Non-fatal while reconnecting
        }
      }, 100)
    }

    void client
      .whenReady()
      .then(() => {
        if (this.bridgeClient !== client) return
        this.broadcastLocalKit()
        if (this.isLocalHost()) {
          this.enqueueBridgeWire({
            type: 'hotf:drop_plan',
            plan: this.currentPlan,
            friendlyFire: this.currentFriendlyFire,
          })
        }
        this.emit()
      })
      .catch((err) => {
        if (this.bridgeClient !== client) return
        console.warn('[hotf] Bridge SyncPlay handshake failed; falling back to Solo Bridge:', err)
        this.teardownBridgeClient()
        if (this.bridgeRoom?.roomId === room.roomId) {
          this.bridgeRoom = null
        }
        safeLeaveRoom(room)
        this.peerKits.clear()
        this.statusText = 'Solo Bridge (live room unavailable)'
        this.emit()
      })

    room.on({
      onPlayerJoined: () => {
        this.broadcastLocalKit()
        if (this.isLocalHost()) {
          this.enqueueBridgeWire({
            type: 'hotf:drop_plan',
            plan: this.currentPlan,
            friendlyFire: this.currentFriendlyFire,
          })
        }
        this.emit()
      },
      onPlayerLeft: (playerId: string) => {
        this.peerKits.delete(playerId)
        this.emit()
      },
      onEnded: () => {
        if (this.bridgeRoom?.roomId === room.roomId) {
          this.teardownBridgeClient()
          this.bridgeRoom = null
          this.peerKits.clear()
          this.emit()
        }
      },
    })
  }

  private broadcastLocalKit(): void {
    if (!this.bridgeRoom) return
    this.enqueueBridgeWire({
      type: 'hotf:member_kit',
      profileId: this.bridgeRoom.playerId,
      chassis: this.localKit.chassis,
      passive: this.localKit.passive,
      deck: this.localKit.deck,
      ready: this.localReady,
      cruiserModules: this.localKit.cruiserModules,
      stagedNeedsSignIn: this.localStagedNeedsSignIn,
    })
  }

  private enqueueBridgeWire(msg: BridgeWireMessage): void {
    if (!this.bridgeRoom) return
    const isLaunch = msg.type === 'hotf:launch_lobby' || msg.type === 'hotf:launch_room_code'
    if (isLaunch) {
      // Launch commands always take priority at the head of the queue so kit/plan updates never delay or coalesce them
      this.bridgeOutboundQueue.unshift(msg)
    } else if (msg.type === 'hotf:member_kit' || msg.type === 'hotf:drop_plan') {
      const idx = this.bridgeOutboundQueue.findIndex((m) => m.type === msg.type)
      if (idx >= 0) this.bridgeOutboundQueue[idx] = msg
      else this.bridgeOutboundQueue.push(msg)
    } else {
      this.bridgeOutboundQueue.push(msg)
    }
    try {
      // Only send ephemeral hint if no launch command is currently pending (so latest-wins ephemeral never clobbers launch!)
      const hasPendingLaunch = this.bridgeOutboundQueue.some(
        (m) => m.type === 'hotf:launch_lobby' || m.type === 'hotf:launch_room_code',
      )
      if (isLaunch || !hasPendingLaunch) {
        this.bridgeClient?.sendEphemeral(msg as unknown as CanonicalValue)
      }
      if (isLaunch && this.bridgeClient?.ready) {
        this.bridgeClient.pumpPaced(typeof performance !== 'undefined' ? performance.now() : Date.now())
      }
    } catch {
      // Ephemeral hint is best-effort; confirmed tick input carries guaranteed delivery
    }
  }

  private handleBridgeWire(raw: unknown): void {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
    const msg = raw as Partial<BridgeWireMessage>
    if (msg.type === 'hotf:member_kit' && msg.profileId && msg.chassis && msg.passive && Array.isArray(msg.deck)) {
      if (msg.profileId === this.localProfileId) return
      const existing = this.peerKits.get(msg.profileId)
      const stagedNeedsSignIn =
        typeof msg.stagedNeedsSignIn === 'boolean' ? msg.stagedNeedsSignIn : existing?.stagedNeedsSignIn
      const changed =
        !existing ||
        existing.chassis !== msg.chassis ||
        existing.passive !== msg.passive ||
        existing.ready !== Boolean(msg.ready) ||
        existing.deck.join(',') !== msg.deck.join(',') ||
        existing.stagedNeedsSignIn !== stagedNeedsSignIn
      this.peerKits.set(msg.profileId, {
        chassis: msg.chassis,
        passive: msg.passive,
        deck: msg.deck,
        ready: Boolean(msg.ready),
        cruiserModules: msg.cruiserModules ?? existing?.cruiserModules ?? { ...DEFAULT_CRUISER_MODULES },
        stagedNeedsSignIn,
      })
      if (changed) this.emit()
    } else if (msg.type === 'hotf:drop_plan' && msg.plan) {
      if (this.isLocalHost()) return
      const same =
        this.currentPlan.seed === msg.plan.seed &&
        this.currentPlan.theme === msg.plan.theme &&
        this.currentFriendlyFire === Boolean(msg.friendlyFire)
      if (same) return
      this.currentPlan = msg.plan
      this.currentFriendlyFire = Boolean(msg.friendlyFire)
      this.remotePlanHandler?.(msg.plan, this.currentFriendlyFire)
      this.emit()
    } else if (msg.type === 'hotf:launch_lobby' && msg.launchId && msg.lobbyId && msg.plan) {
      if (this.seenLaunchIds.has(msg.launchId)) return
      this.seenLaunchIds.add(msg.launchId)
      if (this.isLocalHost()) return
      const cfg = this.buildSessionConfig(msg.plan, Boolean(msg.friendlyFire))
      void this.commitAndJoinMissionLobby(msg.lobbyId, msg.plan, Boolean(msg.friendlyFire), cfg)
    } else if (msg.type === 'hotf:launch_room_code' && msg.launchId && msg.roomCode && msg.plan) {
      if (this.seenLaunchIds.has(msg.launchId)) return
      this.seenLaunchIds.add(msg.launchId)
      if (this.isLocalHost()) return
      const { roomCode, plan, fallbackForLobbyId } = msg
      const friendlyFire = Boolean(msg.friendlyFire)
      const cfg = this.buildSessionConfig(plan, friendlyFire)
      const join = () => void this.joinMissionRoomByCode(roomCode, plan, friendlyFire, cfg)
      if (!fallbackForLobbyId) {
        join()
        return
      }
      this.lobbyFallback = { lobbyId: fallbackForLobbyId, join }
      this.joinByFallbackCode()
    }
  }

  private missLobby(lobbyId: string): void {
    this.missedLobbyId = lobbyId
    this.joinByFallbackCode()
  }

  private joinByFallbackCode(): void {
    const fallback = this.lobbyFallback
    if (!fallback || fallback.lobbyId !== this.missedLobbyId) return
    this.lobbyFallback = null
    this.missedLobbyId = null
    fallback.join()
  }

  /** Ingest frozen server-stamped `profileSnapshot` payloads from `deterministic.admissionSnapshot`. */
  private ingestAdmissionSnapshots(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return
    const rec = raw as {
      profileSnapshot?: { entities?: Record<string, string | number>; slots?: Record<string, Record<string, string>> }
      profileId?: string
      playerId?: string
      commands?: ReadonlyArray<{
        kind?: string
        playerId?: string
        profileId?: string
        profileSnapshot?: { entities?: Record<string, string | number>; slots?: Record<string, Record<string, string>> }
      }>
      members?: ReadonlyArray<{
        profileId?: string
        playerId?: string
        profileSnapshot?: { entities?: Record<string, string | number>; slots?: Record<string, Record<string, string>> }
      }>
    }
    const applyOne = (
      pid: string,
      snap: { entities?: Record<string, string | number>; slots?: Record<string, Record<string, string>> },
    ) => {
      const parsed = parseAdmissionProfileSnapshot(snap)
      if (pid === this.localProfileId) {
        this.localKit = {
          ...this.localKit,
          deck: parsed.deck ?? this.localKit.deck,
          cruiserModules: parsed.cruiserModules,
        }
      } else {
        const cur = this.peerKits.get(pid)
        this.peerKits.set(pid, {
          chassis: cur?.chassis ?? 'marshal',
          passive: cur?.passive ?? 'command-aura',
          deck: parsed.deck ?? cur?.deck ?? [...STARTER_SKYCALL_IDS],
          ready: cur?.ready ?? true,
          cruiserModules: parsed.cruiserModules,
          // Preserve teammate staged-lobby capability flag so admission snapshots never erase it!
          stagedNeedsSignIn: cur?.stagedNeedsSignIn,
        })
      }
    }
    const directPid = rec.profileId ?? rec.playerId
    let changed = false
    if (directPid && rec.profileSnapshot) {
      applyOne(directPid, rec.profileSnapshot)
      changed = true
    }
    if (Array.isArray(rec.members)) {
      for (const m of rec.members) {
        const mPid = m.profileId ?? m.playerId
        if (mPid && m.profileSnapshot) {
          applyOne(mPid, m.profileSnapshot)
          changed = true
        }
      }
    }
    if (Array.isArray(rec.commands)) {
      for (const c of rec.commands) {
        const cPid = c.profileId ?? c.playerId
        if (c.kind === 'profile-snapshot' && cPid && c.profileSnapshot) {
          applyOne(cPid, c.profileSnapshot)
          changed = true
        }
      }
    }
    if (changed) this.emit()
  }

  /**
   * Bridge -> Mission Launch:
   *  1. On hosted RUN Cloud Run: staged airlock (`createStagedLobby` -> `commitStagedLobby` -> `joinRoomWithAirlockTicket`).
   *  2. On local Vite dev server (`rundotMultiplayerPlugin`, port 9027) or if staged admission is unsupported:
   *     direct `createRoom('sector_mission', ...)` + Bridge broadcast of `roomCode` -> teammates call `joinRoomByCode`.
   *  3. Standalone/offline: falls back cleanly to local SyncPlay with `usedLiveRoom: false`.
   */
  async launchMissionWithSquad(plan: DropPlan, friendlyFire: boolean): Promise<MissionLaunchOutcome> {
    this.currentPlan = plan
    this.currentFriendlyFire = friendlyFire
    const sessionConfig = this.buildSessionConfig(plan, friendlyFire)
    const { bytes: configBytes } = encodeHotfSessionConfig(sessionConfig)
    const mp = await getMultiplayerApi()
    const bridge = this.bridgeRoom

    if (!mp || !bridge) {
      this.phase = 'in-mission'
      this.emit()
      return {
        usedLiveRoom: false,
        missionRoomId: null,
        missionCode: null,
        missionTransport: null,
        sessionConfig,
        lobbyId: null,
        ticket: null,
        stampedPlan: plan,
      }
    }

    this.phase = 'airlock-launching'
    this.statusText = 'Opening drop-pod airlock...'
    this.emit()

    // Path A: Hosted RUN Cloud Run Staged Airlock (atomic squad admission + admissionSnapshot)
    // A gated call opens the RUN sign-in prompt and waits there, so the squad never launches.
    // Since SDK 5.44 the staged-lobby calls follow the per-game guest opt-in. Ask the gate
    // on the host AND check every connected teammate's synced gate status; use Path B whenever
    // any squad member needs a sign-in (prevents mixed signed-in host + guest teammate stalls).
    const sdk = await getSdk()
    const hostStagedNeedsSignIn = STAGED_LOBBY_CALLS.some((call) => sdk.accessGate.requiresSignIn(call))
    this.localStagedNeedsSignIn = hostStagedNeedsSignIn
    // Require every connected teammate to have explicitly confirmed `stagedNeedsSignIn === false`
    // before choosing Path A so an unsynced or guest teammate is never stalled on a sign-in modal.
    const anyTeammateBlockedOrUnknown = bridge.players.some(
      (p) => p.id && p.id !== bridge.playerId && this.peerKits.get(p.id)?.stagedNeedsSignIn !== false,
    )
    const stagedNeedsSignIn = hostStagedNeedsSignIn || anyTeammateBlockedOrUnknown
    if (!stagedNeedsSignIn && mp.createStagedLobby && mp.commitStagedLobby && mp.joinRoomWithAirlockTicket) {
      let lobbyId: string | null = null
      const withHostTimeout = <T,>(p: Promise<T>, ms: number, label: string): Promise<T> =>
        new Promise<T>((resolve, reject) => {
          const t = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
          p.then(
            (v) => {
              clearTimeout(t)
              resolve(v)
            },
            (e) => {
              clearTimeout(t)
              reject(e)
            },
          )
        })
      try {
        const expectedSeats = Math.max(1, Math.min(4, bridge.players.length))
        const created = await withHostTimeout(
          mp.createStagedLobby({
            roomType: MISSION_ROOM_TYPE,
            expectedSeats,
            joinExisting: false,
            criteria: { seed: plan.seed, theme: plan.theme },
            teamKey: bridge.roomId,
          }),
          12000,
          'createStagedLobby',
        )
        lobbyId = created.lobbyId

        const airlockLaunchId = makeIdempotencyKey('launch_airlock')
        this.seenLaunchIds.add(airlockLaunchId)
        this.enqueueBridgeWire({
          type: 'hotf:launch_lobby',
          launchId: airlockLaunchId,
          lobbyId,
          plan,
          friendlyFire,
        })

        const committed = await withHostTimeout(
          mp.commitStagedLobby({
            lobbyId,
            idempotencyKey: makeIdempotencyKey('hotf_drop'),
          }),
          12000,
          'commitStagedLobby',
        )
        const missionRoom = await withHostTimeout(
          mp.joinRoomWithAirlockTicket<Protocol>(committed.ticket),
          12000,
          'joinRoomWithAirlockTicket',
        )
        const transport = this.attachMissionRoom(missionRoom)
        // A teammate can lose the sign-in after its last kit message. Give that teammate a way into this room.
        const fallbackLaunchId = makeIdempotencyKey('launch_fallback')
        this.seenLaunchIds.add(fallbackLaunchId)
        this.enqueueBridgeWire({
          type: 'hotf:launch_room_code',
          launchId: fallbackLaunchId,
          roomCode: missionRoom.roomCode,
          plan,
          friendlyFire,
          fallbackForLobbyId: lobbyId,
        })
        return {
          usedLiveRoom: true,
          missionRoomId: missionRoom.roomId,
          missionCode: missionRoom.roomCode,
          missionTransport: transport,
          sessionConfig,
          lobbyId,
          ticket: committed.ticket,
          stampedPlan: plan,
        }
      } catch (err) {
        console.error('[HOTF] Staged airlock launch failed. Trying a direct sector_mission room.', err)
        if (lobbyId && mp.cancelStagedLobby) {
          void mp.cancelStagedLobby({ lobbyId }).catch((cancelErr: unknown) => {
            console.error('[HOTF] cancelStagedLobby failed', cancelErr)
          })
        }
        // Fall through to Path B (direct `sector_mission` room — works on local Vite dev server!)
      }
    }

    // Path B: Direct `sector_mission` deterministic room creation + Bridge roomCode handoff
    // Marked `isPrivate: true` so direct squad rooms never appear in public directory listings.
    try {
      const missionRoom = await mp.createRoom<Protocol>(MISSION_ROOM_TYPE, {
        criteria: { seed: plan.seed, theme: plan.theme },
        createOptions: {
          isPrivate: true,
          maxPlayers: 4,
          metadata: buildSyncplayRuntimeMetadata(HOTF_RUNTIME_IDENTITY, configBytes),
        },
      })
      const transport = this.attachMissionRoom(missionRoom)
      const directLaunchId = makeIdempotencyKey('launch_room')
      this.seenLaunchIds.add(directLaunchId)
      this.enqueueBridgeWire({
        type: 'hotf:launch_room_code',
        launchId: directLaunchId,
        roomCode: missionRoom.roomCode,
        plan,
        friendlyFire,
      })
      return {
        usedLiveRoom: true,
        missionRoomId: missionRoom.roomId,
        missionCode: missionRoom.roomCode,
        missionTransport: transport,
        sessionConfig,
        lobbyId: null,
        ticket: null,
        stampedPlan: plan,
      }
    } catch (err) {
      // The squad cannot follow the host. Say so loudly, then run the drop solo.
      console.error('[HOTF] Direct sector_mission room launch failed. The drop runs solo.', err)
      this.phase = 'in-mission'
      this.statusText = `Squad launch failed: ${err instanceof Error ? err.message : String(err)}`
      this.emit()
      return {
        usedLiveRoom: false,
        missionRoomId: null,
        missionCode: null,
        missionTransport: null,
        sessionConfig,
        lobbyId: null,
        ticket: null,
        stampedPlan: plan,
      }
    }
  }

  /**
   * Open a private mission room for one player, so that the server settles the campaign payout.
   * The squad does not get the code. Returns null when no room server exists, or when the caller no longer needs the room.
   */
  async openCampaignRoom(
    sessionConfig: HotfSessionConfig,
    isStillWanted: () => boolean,
  ): Promise<HotfRoomTransport | null> {
    const mp = await getMultiplayerApi()
    if (!mp || !isStillWanted()) return null
    const missionRoom = await mp.createRoom<Protocol>(MISSION_ROOM_TYPE, {
      criteria: { seed: sessionConfig.seed, theme: sessionConfig.theme },
      createOptions: {
        isPrivate: true,
        maxPlayers: 4,
        metadata: buildSyncplayRuntimeMetadata(HOTF_RUNTIME_IDENTITY, encodeHotfSessionConfig(sessionConfig).bytes),
      },
    })
    if (!isStillWanted()) {
      safeLeaveRoom(missionRoom)
      return null
    }
    return this.attachMissionRoom(missionRoom)
  }

  private attachMissionRoom(missionRoom: ServerRoom<Protocol>): HotfRoomTransport {
    if (this.missionTransport) {
      this.missionTransport.close()
    } else {
      safeLeaveRoom(this.missionRoom)
    }
    this.missionRoom = missionRoom
    const transport = createServerRoomTransport(missionRoom, (raw) => this.ingestAdmissionSnapshots(raw))
    this.missionTransport = transport
    this.phase = 'in-mission'
    this.statusText = `Mission Room ${missionRoom.roomCode} live`
    this.emit()
    return transport
  }

  private launchGeneration = 0

  private async commitAndJoinMissionLobby(
    lobbyId: string,
    plan: DropPlan,
    friendlyFire: boolean,
    sessionConfig: HotfSessionConfig,
  ): Promise<void> {
    const mp = await getMultiplayerApi()
    if (!mp?.commitStagedLobby || !mp.joinRoomWithAirlockTicket) return
    // Guard against a mixed-squad race where a guest receives `hotf:launch_lobby` before their
    // `stagedNeedsSignIn` flag reached the host; avoid stalling on an unexpected sign-in modal.
    const sdk = await getSdk()
    if (STAGED_LOBBY_CALLS.some((call) => sdk.accessGate.requiresSignIn(call))) {
      console.warn('[HOTF] Skipping staged airlock commit because local access gate requires sign-in; awaiting direct room code.')
      // Tell the host, so that the next launch uses the direct room.
      this.localStagedNeedsSignIn = true
      this.broadcastLocalKit()
      this.missLobby(lobbyId)
      return
    }
    const gen = ++this.launchGeneration
    this.phase = 'airlock-launching'
    this.statusText = 'Squad launching — entering drop pod...'
    this.emit()
    const withTimeout = <T,>(p: Promise<T>, ms: number, label: string): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
        p.then(
          (v) => {
            clearTimeout(t)
            resolve(v)
          },
          (e) => {
            clearTimeout(t)
            reject(e)
          },
        )
      })
    try {
      const committed = await withTimeout(
        mp.commitStagedLobby({
          lobbyId,
          idempotencyKey: makeIdempotencyKey('hotf_join'),
        }),
        12000,
        'commitStagedLobby',
      )
      if (this.launchGeneration !== gen) return
      const missionRoom = await withTimeout(
        mp.joinRoomWithAirlockTicket<Protocol>(committed.ticket),
        12000,
        'joinRoomWithAirlockTicket',
      )
      if (this.launchGeneration !== gen) {
        safeLeaveRoom(missionRoom)
        return
      }
      const transport = this.attachMissionRoom(missionRoom)
      this.remoteLaunchHandler?.(
        {
          usedLiveRoom: true,
          missionRoomId: missionRoom.roomId,
          missionCode: missionRoom.roomCode,
          missionTransport: transport,
          sessionConfig,
          lobbyId,
          ticket: committed.ticket,
          stampedPlan: plan,
        },
        friendlyFire,
      )
    } catch (err) {
      console.error('[HOTF] Staged airlock join failed. Waiting for the host to send a direct room code.', err)
      // The host may already have sent a direct room code, and this client may be in that room.
      if (this.launchGeneration !== gen || this.phase !== 'airlock-launching') return
      this.phase = 'bridge'
      this.statusText = `Squad join failed: ${err instanceof Error ? err.message : String(err)}`
      this.emit()
      this.missLobby(lobbyId)
    }
  }

  private async joinMissionRoomByCode(
    roomCode: string,
    plan: DropPlan,
    friendlyFire: boolean,
    sessionConfig: HotfSessionConfig,
  ): Promise<void> {
    const mp = await getMultiplayerApi()
    if (!mp) return
    const gen = ++this.launchGeneration
    this.phase = 'airlock-launching'
    this.statusText = `Squad launching — joining Mission ${roomCode}...`
    this.emit()
    try {
      const missionRoom = await mp.joinRoomByCode<Protocol>(roomCode)
      if (this.launchGeneration !== gen) {
        safeLeaveRoom(missionRoom)
        return
      }
      const transport = this.attachMissionRoom(missionRoom)
      this.remoteLaunchHandler?.(
        {
          usedLiveRoom: true,
          missionRoomId: missionRoom.roomId,
          missionCode: missionRoom.roomCode,
          missionTransport: transport,
          sessionConfig,
          lobbyId: null,
          ticket: null,
          stampedPlan: plan,
        },
        friendlyFire,
      )
    } catch (err) {
      console.error('[HOTF] Direct sector_mission join failed', err)
      this.phase = 'bridge'
      this.statusText = `Squad join failed: ${err instanceof Error ? err.message : String(err)}`
      this.emit()
    }
  }

  /**
   * Submit server-authoritative mission settlement report on the official `rdm-settle` channel
   * (`settle_mission_contract`). Works for both multi-human `unanimous` quorum and `soloPolicy`.
   */
  reportMissionSettlement(params: {
    readonly runId: string
    readonly confirmedTick: number
    readonly stateChecksum: string
    readonly sessionDigest?: string
    readonly payout: MissionPayoutBreakdown
    readonly victory: boolean
    readonly kills: number
  }): boolean {
    const transport = this.missionTransport
    const mission = this.missionRoom
    if (!transport || !mission) return false
    const pid = mission.playerId
    try {
      const playerInputs: Record<string, Record<string, number>> = {}
      const roster = mission.players.length > 0 ? mission.players : [{ id: pid }]
      for (const p of roster) {
        playerInputs[p.id] = {
          marks: params.payout.marksEarned,
          shards: params.payout.shardsEarned,
          victory: params.victory ? 1 : 0,
          kills: params.kills,
        }
      }
      transport.reportSettlement({
        runId: params.runId.replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 64),
        confirmedTick: Math.max(0, Math.trunc(params.confirmedTick)),
        stateChecksum: params.stateChecksum,
        ...(params.sessionDigest ? { sessionDigest: params.sessionDigest } : {}),
        playerInputs,
      })
      return true
    } catch {
      return false
    }
  }

  /**
   * Mission -> Bridge Squad Return (`fillPolicy.transitions.preserveSquad: true`):
   * Closes the finished `sector_mission` room while keeping the persistent `orbital_bridge` room alive
   * so all squadmates regroup together without losing the party!
   */
  async returnToBridgeWithSquad(): Promise<void> {
    this.phase = 'returning-to-bridge'
    this.emit()
    const transport = this.missionTransport
    this.missionTransport = null
    this.missionRoom = null
    if (transport) {
      transport.close()
    }
    this.phase = 'bridge'
    this.statusText = this.bridgeRoom ? `Squad regrouped on Bridge ${this.bridgeRoom.roomCode}` : null
    this.emit()
  }

  dispose(): void {
    if (this.missionTransport) {
      this.missionTransport.close()
      this.missionTransport = null
    }
    safeLeaveRoom(this.missionRoom)
    this.missionRoom = null
    this.teardownBridgeClient()
    safeLeaveRoom(this.bridgeRoom)
    this.bridgeRoom = null
    this.listeners.clear()
  }
}
