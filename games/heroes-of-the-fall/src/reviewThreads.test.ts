import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createInitialGameState, EMPTY_INPUT, snapWalkableSpawn, stepHeroesFall } from './sim/step'
import { getCampaignMission } from './sim/campaign'
import { isPrimaryReadyForExtraction, resolveMissionQuests } from './sim/quests'
import { generateSectorMap, isSectorWalkable } from './sim/sectorGen'

const cdn = { resolveAssetUrl: vi.fn(), resolveAssetUrls: vi.fn() }
const requiresSignIn = vi.fn()
const realtime = {
  createStagedLobby: vi.fn(),
  commitStagedLobby: vi.fn(),
  joinRoomWithAirlockTicket: vi.fn(),
  joinRoomByCode: vi.fn(),
}
vi.mock('@series-inc/rundot-game-sdk/api', () => ({
  default: { cdn, realtime, accessGate: { requiresSignIn }, isAvailable: () => true, isMock: () => false },
}))

const PLAN = { theme: 'temperate' as const, chassis: 'marshal' as const, passive: 'command-aura' as const, deck: null, seed: 17 }

beforeEach(() => {
  vi.resetAllMocks()
  vi.resetModules()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('asset URLs', () => {
  const ref = { leafId: 'leaf', path: 'a.png' }

  it('keeps a batch URL when an older single request fails', async () => {
    const { preloadAssetUrls, resolveAssetUrl } = await import('./assetSource')
    let fail: (e: Error) => void = () => {}
    cdn.resolveAssetUrl.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
    cdn.resolveAssetUrls.mockResolvedValue([{ path: 'leaf/a.png', status: 'ok', url: 'https://cdn/a.png' }])
    const other = { leafId: 'leaf', path: 'b.png' }
    const preload = preloadAssetUrls([ref, other])
    const single = resolveAssetUrl(ref)
    await preload
    fail(new Error('late'))
    await expect(single).resolves.toBe('https://cdn/a.png')
    await expect(resolveAssetUrl(ref)).resolves.toBe('https://cdn/a.png')
  })

  it('tries a failed CDN manifest again', async () => {
    vi.stubGlobal('window', { location: { href: 'https://game.h5-apps.getreel.com/1.0.0/index.html' } })
    cdn.resolveAssetUrl.mockResolvedValue('cdn-assets/leaf/a.png')
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ files: { 'leaf/a.png': 'abc' } }) })
    vi.stubGlobal('fetch', fetchMock)
    const { resolveAssetUrl } = await import('./assetSource')
    await expect(resolveAssetUrl(ref)).rejects.toThrow('did not load')
    await expect(resolveAssetUrl(ref)).resolves.toBe('https://game.h5-apps.getreel.com/cdn-assets/abc.png')
  })
})

describe('campaign harvest quota (OP-02)', () => {
  const rules = getCampaignMission(2)!.sim
  const sector = generateSectorMap(rules.theme, rules.seed, [])
  const start = createInitialGameState(sector, 'marshal', 0, 'command-aura', false, false, undefined, undefined, undefined, 2)
  const purged = { ...start, monolithsRemaining: 0, refineryOverclocked: true }

  it('does not let a monolith kill replace the harvester escort', () => {
    expect(start.campaignMission).toBe(2)
    expect(isPrimaryReadyForExtraction(purged, sector)).toBe(false)
    expect(resolveMissionQuests(purged, sector).primarySteps.find((s) => s.id === 'refine-quota')!.done).toBe(false)
    expect(isPrimaryReadyForExtraction({ ...purged, totalHarvested: rules.resourceQuota }, sector)).toBe(true)
  })

  it('keeps the monolith route when no harvester lives, so the mission has no dead end', () => {
    const lost = { ...purged, units: purged.units.filter((u) => u.kind !== 'harvester') }
    expect(isPrimaryReadyForExtraction(lost, sector)).toBe(true)
    expect(isPrimaryReadyForExtraction({ ...lost, monolithsRemaining: 1 }, sector)).toBe(false)
  })

  it('steps the mission with the new check', () => {
    expect(stepHeroesFall(start, [EMPTY_INPUT], sector).phase).toBe('active')
  })
})

describe('ground spawns', () => {
  it('finds a walkable tile within 64 px of each map tile, so no spawn moves to the dropzone', () => {
    for (const theme of ['temperate', 'tundra', 'volcanic', 'desert'] as const) {
      for (const seed of [1, 17, 42, 101, 105]) {
        const sector = generateSectorMap(theme, seed, [])
        for (let y = 20; y <= 492; y += 8) {
          for (let x = 20; x <= 748; x += 8) {
            const p = snapWalkableSpawn(sector, x, y)
            if (!isSectorWalkable(sector, p.x, p.y) || Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) > 64) {
              throw new Error(`${theme} ${seed}: ${x},${y} moved to ${p.x},${p.y}`)
            }
          }
        }
      }
    }
  })
})

describe('squad launch with a guest that needs a sign-in', () => {
  async function guest() {
    vi.stubGlobal('window', { location: { href: 'http://localhost/' } })
    const { HotfSquadCoordinator } = await import('./squadRoom')
    const coord = new HotfSquadCoordinator()
    const joinByCode = vi.fn(async () => {})
    const inner = coord as unknown as {
      bridgeRoom: unknown
      joinMissionRoomByCode: typeof joinByCode
      handleBridgeWire(raw: unknown): void
      bridgeOutboundQueue: { type: string; stagedNeedsSignIn?: boolean }[]
    }
    inner.bridgeRoom = { playerId: 'guest', isCreator: false, players: [], roomCode: 'BRIDGE', leave: () => {} }
    inner.joinMissionRoomByCode = joinByCode
    return { inner, joinByCode }
  }
  const lobby = { type: 'hotf:launch_lobby', launchId: 'l1', lobbyId: 'lob', plan: PLAN, friendlyFire: false }
  const code = { type: 'hotf:launch_room_code', launchId: 'l2', roomCode: 'ROOM22', plan: PLAN, friendlyFire: false, fallbackForLobbyId: 'lob' }

  for (const order of [[lobby, code], [code, lobby]]) {
    it(`joins by the fallback code (${order.map((m) => m.launchId).join(', ')})`, async () => {
      requiresSignIn.mockReturnValue(true)
      const { inner, joinByCode } = await guest()
      for (const msg of order) inner.handleBridgeWire(msg)
      await vi.waitFor(() => expect(joinByCode).toHaveBeenCalledTimes(1))
      expect(inner.bridgeOutboundQueue.find((m) => m.type === 'hotf:member_kit')?.stagedNeedsSignIn).toBe(true)
    })
  }

  it('ignores the fallback code when the lobby works', async () => {
    requiresSignIn.mockReturnValue(false)
    realtime.commitStagedLobby.mockReturnValue(new Promise(() => {}))
    const { inner, joinByCode } = await guest()
    inner.handleBridgeWire(lobby)
    inner.handleBridgeWire(code)
    await vi.waitFor(() => expect(realtime.commitStagedLobby).toHaveBeenCalled())
    expect(joinByCode).not.toHaveBeenCalled()
  })
})
