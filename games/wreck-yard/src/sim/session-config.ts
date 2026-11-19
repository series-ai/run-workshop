import type { KinetixSessionConfigSchema } from '@series-inc/rundot-syncplay/core/authoring';
import type { SyncplayRoomOptions } from '@series-inc/rundot-syncplay/browser';
import {
  encodeKinetixSessionConfig,
  kinetixSessionConfigDigest,
  type KinetixStrongReportRuntimeIdentity,
} from '@series-inc/rundot-syncplay/core/runtime';
import { MAX_PLAYERS } from './constants';
import generated from './identity.generated.json';

export const YARD_RUNTIME_IDENTITY = generated.runtimeIdentity as KinetixStrongReportRuntimeIdentity;
export const YARD_INPUT_OWNERSHIP = 'copy' as const;

export const SESSION_CONFIG_SCHEMA: KinetixSessionConfigSchema = {
  id: 'wreck-yard.session.v1',
  version: 1,
  maxBytes: 64,
  fields: {
    playerCount: { type: 'integer', min: 1, max: MAX_PLAYERS },
  },
};

export function yardSessionMetadata(playerCount: number) {
  const sessionConfigBytes = encodeKinetixSessionConfig(SESSION_CONFIG_SCHEMA, { playerCount });
  return {
    inputOwnership: YARD_INPUT_OWNERSHIP,
    runtimeIdentity: { ...YARD_RUNTIME_IDENTITY },
    sessionConfigBytes,
    sessionConfigDigest: kinetixSessionConfigDigest(sessionConfigBytes),
  };
}

export function yardRoomOptions(playerCount: number) {
  return { ...yardSessionMetadata(playerCount), maxPlayers: playerCount } satisfies Required<SyncplayRoomOptions>;
}
