/**
 * Commands that the RUN room authority injects into confirmed SyncPlay frames.
 *
 * HOTF itself sends no commands. The hosted authority queues a `profile-snapshot`
 * command for each admitted player when the room declares `admissionSnapshot`
 * (see `rundot/rooms.config.json`). A runtime without `decodeCommand` rejects
 * any frame that carries a command with `KINETIX_RUNTIME_COMMAND_INVALID`, so both
 * the Bridge and the mission runtimes must decode these commands.
 *
 * The sims do not read the snapshot. Kits and decks come in through
 * `HotfSquadCoordinator.ingestAdmissionSnapshots` and the session `seatConfigs`.
 * Unknown commands throw: they are an integration bug at the sender.
 */

export interface ProfileSnapshotCommand {
  readonly kind: 'profile-snapshot'
  readonly playerId: string
  readonly slot: number
  readonly snapshotHash: string
  readonly profileSnapshot: Readonly<Record<string, unknown>>
}

export type HotfPlatformCommand = ProfileSnapshotCommand

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function decodeHotfPlatformCommand(command: unknown): HotfPlatformCommand {
  if (!isPlainRecord(command) || typeof command.kind !== 'string') {
    throw new Error('HOTF_COMMAND_INVALID: command is not an object with a string kind')
  }
  if (command.kind !== 'profile-snapshot') {
    throw new Error(`HOTF_COMMAND_UNKNOWN: ${command.kind}`)
  }
  const { playerId, slot, snapshotHash, profileSnapshot } = command
  if (
    typeof playerId !== 'string' ||
    playerId.length === 0 ||
    typeof slot !== 'number' ||
    !Number.isInteger(slot) ||
    slot < 0 ||
    typeof snapshotHash !== 'string' ||
    snapshotHash.length === 0 ||
    !isPlainRecord(profileSnapshot)
  ) {
    throw new Error('HOTF_COMMAND_INVALID: malformed profile-snapshot')
  }
  return { kind: 'profile-snapshot', playerId, slot, snapshotHash, profileSnapshot }
}
