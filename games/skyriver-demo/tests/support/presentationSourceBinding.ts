import { createRequire } from 'node:module';

const binding: {
  assertPresentationSourceBinding(rows: unknown, digest: unknown): unknown;
} = createRequire(import.meta.url)('../../tools/presentation-source-binding.cjs');

/** Validate the current source lineage and return its historical digest. */
export function assertPresentationSourceBinding(rows: unknown, digest: unknown): string {
  const predecessor = binding.assertPresentationSourceBinding(rows, digest);
  if (typeof predecessor !== 'string' || !/^[a-f0-9]{64}$/.test(predecessor)) {
    throw new Error('PRESENTATION_SOURCE_PREDECESSOR');
  }
  return predecessor;
}
