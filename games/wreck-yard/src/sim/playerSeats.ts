import { reconcileSeatEntities, type KinetixSeatState } from '@series-inc/rundot-syncplay/core/runtime';
import { createInitialPlayer, type PlayerState } from './state';

/** Apply the seat state supplied for this simulation frame via Syncplay's `reconcileSeatEntities`. */
export function applyPlayerSeats(players: readonly PlayerState[], seats: readonly KinetixSeatState[]): readonly PlayerState[] {
  if (seats.length === 0) return players;
  if (seats.length !== players.length) throw new Error('WRECK_YARD_SEATS_INVALID: missing or extra slot');
  for (const seat of seats) {
    if (!Number.isInteger(seat.slot) || seat.slot < 0 || seat.slot >= players.length) {
      throw new Error('WRECK_YARD_SEATS_INVALID: invalid or out-of-range slot');
    }
    if (!Number.isSafeInteger(seat.controlEpoch) || seat.controlEpoch < 0) {
      throw new Error('WRECK_YARD_SEATS_INVALID: invalid control epoch');
    }
  }
  const existing = new Map(players.map((player) => [player.slot, player]));
  const reconciled = reconcileSeatEntities<PlayerState>(existing, seats, {
    shouldOccupy: () => true,
    create: (seat) => ({ ...createInitialPlayer(seat.slot), active: seat.kind === 'human', controlEpoch: seat.controlEpoch }),
    update: (player, seat) => {
      const active = seat.kind === 'human';
      if (player.active === active && player.controlEpoch === seat.controlEpoch) return player;
      return { ...createInitialPlayer(player.slot), active, controlEpoch: seat.controlEpoch };
    },
  });
  return players.map((player) => {
    const next = reconciled.entities.get(player.slot);
    if (!next) throw new Error('WRECK_YARD_SEATS_INVALID: missing slot');
    return next;
  });
}
