import type { KinetixSessionConfigSchema } from '@series-inc/rundot-syncplay/core/authoring';
import type { SyncplayRoomOptions } from '@series-inc/rundot-syncplay/browser';
import {
  encodeKinetixSessionConfig,
  kinetixSessionConfigDigest,
  type KinetixStrongReportRuntimeIdentity,
} from '@series-inc/rundot-syncplay/core/runtime';
import generated from './identity.generated.json';
import sessionSchema from './session-schema.json';

export const YARD_RUNTIME_IDENTITY = generated.runtimeIdentity as KinetixStrongReportRuntimeIdentity;
export const YARD_INPUT_OWNERSHIP = 'copy' as const;

export const SESSION_CONFIG_SCHEMA = sessionSchema as KinetixSessionConfigSchema;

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
  return { ...yardSessionMetadata(playerCount), maxPlayers: playerCount } satisfies SyncplayRoomOptions;
}
