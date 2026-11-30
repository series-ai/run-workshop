import { describe, expect, it } from 'vitest'
import type { EnvObjectEntry } from '../../catalog'
import { decodeHotfPlatformCommand } from '../platformCommands'
import { createHotfSyncplaySession } from '../runtime'
import { generateSectorMap } from '../sectorGen'
import { EMPTY_INPUT } from '../step'

const MOCK_OBJECTS: EnvObjectEntry[] = [
  { id: 'tree-pine', name: 'Pine', category: 'flora', biome: 'temperate', stateMode: 'static', blocksMovement: true, blocksVision: false, cellW: 13, cellH: 16, frames: 1, sheet: 'environment/objects/obj-tree-pine.png' },
]

/** Captured verbatim from a prod `orbital_bridge` confirmed-input frame (2026-11-30). */
const PROD_PROFILE_SNAPSHOT_COMMAND = {
  kind: 'profile-snapshot',
  playerId: 'm6BOShMYeieONQ7LCGyXIse2IYB3',
  profileSnapshot: {
    entities: {
      skycall_autocannon_pod: '1',
      skycall_cluster_airburst: '1',
      skycall_marine_pod: '1',
      skycall_nano_repair: '1',
    },
    slots: {
      active_deck: {
        slot_e: 'skycall_marine_pod',
        slot_f: 'skycall_nano_repair',
        slot_q: 'skycall_cluster_airburst',
        slot_r: 'skycall_autocannon_pod',
      },
    },
  },
  slot: 0,
  snapshotHash: 'af2f8fc28e470bcd24b694e1604a7eac39a2d996af23ccf3ac3ce615638a4d86',
}

describe('server platform commands', () => {
  it('decodes the profile-snapshot command that the prod authority injects', () => {
    const decoded = decodeHotfPlatformCommand(PROD_PROFILE_SNAPSHOT_COMMAND)
    expect(decoded.kind).toBe('profile-snapshot')
    expect(decoded.playerId).toBe(PROD_PROFILE_SNAPSHOT_COMMAND.playerId)
    expect(decoded.slot).toBe(0)
  })

  it('rejects unknown and malformed commands loudly', () => {
    expect(() => decodeHotfPlatformCommand({ kind: 'game.spawn', slot: 0, payload: {} })).toThrow(/HOTF_COMMAND_UNKNOWN/)
    expect(() => decodeHotfPlatformCommand(null)).toThrow(/HOTF_COMMAND_INVALID/)
    expect(() => decodeHotfPlatformCommand({ ...PROD_PROFILE_SNAPSHOT_COMMAND, slot: -1 })).toThrow(/HOTF_COMMAND_INVALID/)
    expect(() => decodeHotfPlatformCommand({ ...PROD_PROFILE_SNAPSHOT_COMMAND, playerId: '' })).toThrow(/HOTF_COMMAND_INVALID/)
    expect(() => decodeHotfPlatformCommand({ ...PROD_PROFILE_SNAPSHOT_COMMAND, profileSnapshot: null })).toThrow(/HOTF_COMMAND_INVALID/)
  })

  it('steps a mission session through a frame that carries a profile-snapshot command', () => {
    const sector = generateSectorMap('temperate', 17, MOCK_OBJECTS)
    const withCommand = createHotfSyncplaySession(sector, 'marshal', 3, 'command-aura')
    const without = createHotfSyncplaySession(sector, 'marshal', 3, 'command-aura')

    if (!withCommand.session) throw new Error('local session must expose its SyncplaySession')
    withCommand.session.recordCommands([PROD_PROFILE_SNAPSHOT_COMMAND])
    const a = withCommand.stepWithLocalInput(EMPTY_INPUT)
    const b = without.stepWithLocalInput(EMPTY_INPUT)

    expect(a.frame).toBe(b.frame)
    // The snapshot is consumed outside the sim, so it must not change the deterministic state.
    expect(a.runningChecksum).toBe(b.runningChecksum)
  })
})
