import type {
  InstanceAirlockTicket,
  MultiplayerApi,
  Protocol,
  ServerPlayer,
  ServerRoom,
} from '@series-inc/rundot-game-sdk'
import type { DropPlan } from './meta'
import {
  DEFAULT_CRUISER_MODULES,
  isServerSimulationActive,
  parseAdmissionProfileSnapshot,
  type CareerStats,
  type MissionPayoutBreakdown,
} from './persist'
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
  readonly isHost: boolean
  readonly members: readonly SquadMemberSeat[]
  readonly humanCount: number
  readonly allHumansReady: boolean
  readonly serverPersistenceActive: boolean
  readonly statusText: string | null
}

export interface MissionLaunchOutcome {
  readonly usedLiveRoom: boolean
  readonly missionRoomId: string | null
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
    }
  | {
      readonly type: 'hotf:drop_plan'
      readonly plan: DropPlan
      readonly friendlyFire: boolean
    }
  | {
      readonly type: 'hotf:launch_lobby'
      readonly lobbyId: string
      readonly plan: DropPlan
      readonly friendlyFire: boolean
    }
  | {
      readonly type: 'hotf:return_bridge'
      readonly bridgeRoomId: string
    }

interface PeerKitState {
  chassis: HeroChassisId
  passive: PassiveModId
  deck: readonly StratagemId[]
  ready: boolean
  cruiserModules: Readonly<Record<CruiserModuleId, number>>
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
    if (!sdk.isAvailable() || sdk.isMock()) return null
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

/**
 * Unified Syncplay Squad Coordinator for Heroes of the Fall.
 *
 * Manages:
 *  - Persistent `orbital_bridge` room (6-char code, live 4-seat roster, ready-up, host DropPlan)
 *  - Staged Bridge -> Mission launch (`createStagedLobby` -> `commitStagedLobby` -> `joinRoomWithAirlockTicket`)
 *  - Server-stamped `admissionSnapshot` ingestion (unlocked Skycalls, active_deck, Cruiser tiers)
 *  - Quorum + `soloPolicy` mission settlement (`settle_mission_contract`)
 *  - Mission -> Bridge return (`preserveSquad: true`) without losing your squad
 *  - Seamless local-squad fallback when running standalone/offline.
 */
export class HotfSquadCoordinator {
  private bridgeRoom: ServerRoom<Protocol> | null = null
  private missionRoom: ServerRoom<Protocol> | null = null
  private phase: SquadRoomPhase = 'bridge'
  private serverPersistenceActive = false
  private statusText: string | null = null
  private localProfileId: string | null = null
  private localName = 'Commander'
  private localReady = true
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

  getSnapshot(): SquadRoomSnapshot {
    const room = this.bridgeRoom
    const mode: 'live-room' | 'local-squad' = room ? 'live-room' : 'local-squad'
    const isHost = room ? room.isCreator : true
    const humans: SquadMemberSeat[] = []

    if (room && room.players.length > 0) {
      room.players.slice(0, 4).forEach((p: ServerPlayer, idx: number) => {
        const isSelf = p.id === room.playerId
        const kit = isSelf ? this.localKit : this.peerKits.get(p.id)
        humans.push({
          seatIndex: idx,
          profileId: p.id,
          displayName: p.username || (isSelf ? this.localName : `Trooper ${idx + 1}`),
          isHuman: true,
          isSelf,
          isHost: idx === 0,
          ready: isSelf ? (room.players.length <= 1 ? true : this.localReady) : (kit?.ready ?? true),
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
      isHost,
      members,
      humanCount,
      allHumansReady,
      serverPersistenceActive: this.serverPersistenceActive,
      statusText: this.statusText,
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
      this.sendBridgeWire({
        type: 'hotf:member_kit',
        profileId: this.bridgeRoom.playerId,
        chassis: this.localKit.chassis,
        passive: this.localKit.passive,
        deck: this.localKit.deck,
        ready: this.localReady,
      })
      if (this.bridgeRoom.isCreator) {
        this.sendBridgeWire({ type: 'hotf:drop_plan', plan, friendlyFire })
      }
    }
    this.emit()
  }

  toggleReady(): void {
    this.localReady = !this.localReady
    this.localKit = { ...this.localKit, ready: this.localReady }
    if (this.bridgeRoom) {
      this.sendBridgeWire({
        type: 'hotf:member_kit',
        profileId: this.bridgeRoom.playerId,
        chassis: this.localKit.chassis,
        passive: this.localKit.passive,
        deck: this.localKit.deck,
        ready: this.localReady,
      })
    }
    this.emit()
  }

  /** Connect to or create a persistent `orbital_bridge` Syncplay room if hosted MP is available. */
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
      const room = await mp.createRoom<Protocol>(BRIDGE_ROOM_TYPE, {
        criteria: { seed: initialPlan.seed, theme: initialPlan.theme },
      })
      this.attachBridgeRoom(room)
      this.statusText = `Squad Bridge ${room.roomCode} live`
    } catch {
      // Graceful fallback in local preview/dev without a running room server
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
      const prev = this.bridgeRoom
      const room = await mp.joinRoomByCode<Protocol>(clean)
      if (prev && prev.roomId !== room.roomId) {
        safeLeaveRoom(prev)
      }
      this.attachBridgeRoom(room)
      this.statusText = `Joined Squad Bridge ${room.roomCode}`
      this.emit()
      return true
    } catch {
      return false
    }
  }

  private attachBridgeRoom(room: ServerRoom<Protocol>): void {
    this.bridgeRoom = room
    this.localProfileId = room.playerId
    this.phase = 'bridge'

    room.on({
      onPlayerJoined: () => {
        this.sendBridgeWire({
          type: 'hotf:member_kit',
          profileId: room.playerId,
          chassis: this.localKit.chassis,
          passive: this.localKit.passive,
          deck: this.localKit.deck,
          ready: this.localReady,
        })
        if (room.isCreator) {
          this.sendBridgeWire({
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
          this.bridgeRoom = null
          this.peerKits.clear()
          this.emit()
        }
      },
    })

    room.onRaw('hotf-bridge', (raw: unknown) => {
      this.handleBridgeWire(raw)
    })

    // Also inspect server-stamped admissionSnapshot events when delivered by mp-room-server
    room.onRaw('rdm', (raw: unknown) => {
      this.ingestAdmissionSnapshots(raw)
    })
  }

  private sendBridgeWire(msg: BridgeWireMessage): void {
    try {
      this.bridgeRoom?.sendRaw('hotf-bridge', msg)
    } catch {
      // Non-fatal
    }
  }

  private handleBridgeWire(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return
    const msg = raw as Partial<BridgeWireMessage>
    if (msg.type === 'hotf:member_kit' && msg.profileId && msg.chassis && msg.passive && Array.isArray(msg.deck)) {
      const existing = this.peerKits.get(msg.profileId)
      this.peerKits.set(msg.profileId, {
        chassis: msg.chassis,
        passive: msg.passive,
        deck: msg.deck,
        ready: Boolean(msg.ready),
        cruiserModules: existing?.cruiserModules ?? { ...DEFAULT_CRUISER_MODULES },
      })
      this.emit()
    } else if (msg.type === 'hotf:drop_plan' && msg.plan) {
      this.currentPlan = msg.plan
      this.currentFriendlyFire = Boolean(msg.friendlyFire)
      this.remotePlanHandler?.(msg.plan, this.currentFriendlyFire)
      this.emit()
    } else if (msg.type === 'hotf:launch_lobby' && msg.lobbyId && msg.plan) {
      void this.commitAndJoinMissionLobby(msg.lobbyId, msg.plan, Boolean(msg.friendlyFire))
    }
  }

  /** Ingest frozen server-stamped `profileSnapshot` payloads from `deterministic.admissionSnapshot`. */
  private ingestAdmissionSnapshots(raw: unknown): void {
    if (!raw || typeof raw !== 'object') return
    const rec = raw as {
      profileSnapshot?: { entities?: Record<string, string | number>; slots?: Record<string, Record<string, string>> }
      profileId?: string
      members?: ReadonlyArray<{
        profileId?: string
        profileSnapshot?: { entities?: Record<string, string | number>; slots?: Record<string, Record<string, string>> }
      }>
    }
    const applyOne = (pid: string, snap: { entities?: Record<string, string | number>; slots?: Record<string, Record<string, string>> }) => {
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
        })
      }
    }
    if (rec.profileId && rec.profileSnapshot) {
      applyOne(rec.profileId, rec.profileSnapshot)
      this.emit()
    }
    if (Array.isArray(rec.members)) {
      let changed = false
      for (const m of rec.members) {
        if (m.profileId && m.profileSnapshot) {
          applyOne(m.profileId, m.profileSnapshot)
          changed = true
        }
      }
      if (changed) this.emit()
    }
  }

  /**
   * Bridge -> Mission Staged Airlock Launch (PR #7865 / #7868):
   *  1. Host calls `mp.createStagedLobby` for `sector_mission` with `teamKey: bridgeRoomId`.
   *  2. Broadcasts `lobbyId` to all Bridge teammates.
   *  3. Each member calls `mp.commitStagedLobby` -> receives signed `InstanceAirlockTicket`
   *     bound to their server-stamped `admissionSnapshot` -> joins via `joinRoomWithAirlockTicket`.
   * Falls back cleanly to local deterministic SyncPlay if host does not support staged admission yet.
   */
  async launchMissionWithSquad(plan: DropPlan, friendlyFire: boolean): Promise<MissionLaunchOutcome> {
    this.currentPlan = plan
    this.currentFriendlyFire = friendlyFire
    const mp = await getMultiplayerApi()
    const bridge = this.bridgeRoom

    if (!mp || !bridge || !mp.createStagedLobby || !mp.commitStagedLobby || !mp.joinRoomWithAirlockTicket) {
      this.phase = 'in-mission'
      this.emit()
      return { usedLiveRoom: false, missionRoomId: null, lobbyId: null, ticket: null, stampedPlan: plan }
    }

    this.phase = 'airlock-launching'
    this.statusText = 'Opening drop-pod airlock...'
    this.emit()

    let lobbyId: string | null = null
    try {
      const expectedSeats = Math.max(1, Math.min(4, bridge.players.length))
      const created = await mp.createStagedLobby({
        roomType: MISSION_ROOM_TYPE,
        expectedSeats,
        criteria: { seed: plan.seed, theme: plan.theme },
        teamKey: bridge.roomId,
      })
      lobbyId = created.lobbyId

      // Notify Bridge teammates so every member self-commits their own auth token & admissionSnapshot
      this.sendBridgeWire({ type: 'hotf:launch_lobby', lobbyId, plan, friendlyFire })

      const committed = await mp.commitStagedLobby({
        lobbyId,
        idempotencyKey: makeIdempotencyKey('hotf_drop'),
      })
      const missionRoom = await mp.joinRoomWithAirlockTicket<Protocol>(committed.ticket)
      this.missionRoom = missionRoom
      missionRoom.onRaw('rdm', (raw: unknown) => this.ingestAdmissionSnapshots(raw))
      this.phase = 'in-mission'
      this.statusText = `Mission Room ${missionRoom.roomCode} live`
      this.emit()
      return {
        usedLiveRoom: true,
        missionRoomId: missionRoom.roomId,
        lobbyId,
        ticket: committed.ticket,
        stampedPlan: plan,
      }
    } catch {
      if (lobbyId && mp.cancelStagedLobby) {
        void mp.cancelStagedLobby({ lobbyId }).catch(() => {})
      }
      this.phase = 'in-mission'
      this.statusText = null
      this.emit()
      return { usedLiveRoom: false, missionRoomId: null, lobbyId: null, ticket: null, stampedPlan: plan }
    }
  }

  private async commitAndJoinMissionLobby(lobbyId: string, plan: DropPlan, friendlyFire: boolean): Promise<void> {
    const mp = await getMultiplayerApi()
    if (!mp?.commitStagedLobby || !mp.joinRoomWithAirlockTicket) return
    this.phase = 'airlock-launching'
    this.statusText = 'Squad launching — entering drop pod...'
    this.emit()
    try {
      const committed = await mp.commitStagedLobby({
        lobbyId,
        idempotencyKey: makeIdempotencyKey('hotf_join'),
      })
      const missionRoom = await mp.joinRoomWithAirlockTicket<Protocol>(committed.ticket)
      this.missionRoom = missionRoom
      missionRoom.onRaw('rdm', (raw: unknown) => this.ingestAdmissionSnapshots(raw))
      this.phase = 'in-mission'
      this.statusText = `Joined Mission ${missionRoom.roomCode}`
      this.emit()
      this.remoteLaunchHandler?.(
        {
          usedLiveRoom: true,
          missionRoomId: missionRoom.roomId,
          lobbyId,
          ticket: committed.ticket,
          stampedPlan: plan,
        },
        friendlyFire,
      )
    } catch {
      this.phase = 'bridge'
      this.statusText = null
      this.emit()
    }
  }

  /**
   * Submit server-authoritative mission settlement report to `sector_mission` (`settle_mission_contract`).
   * Works for both multi-human quorum (`unanimous`) and 1-human + 3-bot solo runs (`soloPolicy`).
   */
  reportMissionSettlement(params: {
    readonly runId: string
    readonly confirmedTick: number
    readonly stateChecksum: string
    readonly payout: MissionPayoutBreakdown
    readonly victory: boolean
    readonly kills: number
  }): boolean {
    const mission = this.missionRoom
    if (!mission) return false
    const pid = mission.playerId
    try {
      mission.sendRaw('rdm', {
        type: 'settlement_report',
        runId: params.runId,
        confirmedTick: params.confirmedTick,
        stateChecksum: params.stateChecksum,
        playerInputs: {
          [pid]: {
            marks: params.payout.marksEarned,
            shards: params.payout.shardsEarned,
            victory: params.victory ? 1 : 0,
            kills: params.kills,
          },
        },
      })
      return true
    } catch {
      return false
    }
  }

  /**
   * Mission -> Bridge Squad Return (`fillPolicy.transitions.preserveSquad: true`):
   * Closes the finished mission room while keeping the persistent `orbital_bridge` room alive
   * (or transfers back into it via `transferStagedLobby` / `joinRoomById`) so the squad stays together!
   */
  async returnToBridgeWithSquad(): Promise<void> {
    this.phase = 'returning-to-bridge'
    this.emit()
    const mission = this.missionRoom
    this.missionRoom = null
    safeLeaveRoom(mission)
    this.phase = 'bridge'
    this.statusText = this.bridgeRoom ? `Squad regrouped on Bridge ${this.bridgeRoom.roomCode}` : null
    this.emit()
  }

  dispose(): void {
    safeLeaveRoom(this.missionRoom)
    this.missionRoom = null
    safeLeaveRoom(this.bridgeRoom)
    this.bridgeRoom = null
    this.listeners.clear()
  }
}
