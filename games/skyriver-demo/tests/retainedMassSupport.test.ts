// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildingSeedOf, deriveCityMasses, deriveCityTrims, deriveRetainedMassSupportRecords, massSeedIndexCache, SKYRIVER_CITY_VOID_BASE_Y, type SkyriverMass } from '../src/render/city';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import before from './fixtures/r36-retained-child-support-before.json';
import migration from './fixtures/r36-retained-c6-d3-migration.json';
import { massRoofBox } from './support/rooftopDetailsGeometry';
import { matchRetainedMassOccurrences, readRetainedMassHosts, readRetainedMassRecords, retainedMassContact, retainedMassContactQuery, retainedMassIdentity } from './support/retainedMassContact';

/**
 * The D3 numeric-boundary migration ledger.
 *
 * Production pinned its transcendental boundary, which moved some CPU recipe Float64 bytes by
 * small computed amounts. The old C6 blobs stay unchanged, so an occurrence whose bytes moved
 * no longer matches by identity. The ledger names the one canonical current occurrence for
 * each such old part. It carries an exact before and after word for every changed scalar, and
 * the exact frozen new identity.
 */
const LEDGER = new Map(migration.seeds.map(row => [row.seed, row]));
function ledgerFor(seed: number): typeof migration.seeds[number] {
  const row = LEDGER.get(seed);
  if (!row) throw new Error(`D3_MIGRATION_LEDGER_SEED_MISSING:${seed}`);
  return row;
}

/** The exact 64-bit word of a Float64. The ledger freezes every migrated scalar this way. */
function float64Bits(value: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return '0x' + view.getBigUint64(0).toString(16).padStart(16, '0');
}

/**
 * Exact whole-mass reconstruction.
 *
 * Take the mapped current mass in its own JSON property order. Put the eight old scalar
 * values the frozen C6 union holds back in place: the six geometry values, the anchorV and
 * the owner, the last into both materialOwner and building where those keys exist. Keep
 * every key present and every other value untouched.
 *
 * Hashing the result and requiring the old frozen identity sha256 proves that every other
 * property still equals its old value. No property is left unknown, and no historical source
 * is read.
 */
function reconstructOldMass(mass: SkyriverMass, old: {
  readonly owner: number; readonly anchorV: number; readonly x: number; readonly y0: number;
  readonly z: number; readonly width: number; readonly height: number; readonly depth: number;
}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(mass)) {
    if (key === 'x') out.x = old.x;
    else if (key === 'y0') out.y0 = old.y0;
    else if (key === 'z') out.z = old.z;
    else if (key === 'width') out.width = old.width;
    else if (key === 'height') out.height = old.height;
    else if (key === 'depth') out.depth = old.depth;
    else if (key === 'anchorV') out.anchorV = old.anchorV;
    else if (key === 'materialOwner') out.materialOwner = old.owner;
    else if (key === 'building') out.building = old.owner;
    else out[key] = value;
  }
  return out;
}

const DATA = before.seeds.map(oracle => {
  const layout = presentCityLayout(deriveCityLayout(oracle.seed));
  // Derivation order matters. The trim and support passes append masses, so the mass array
  // must be read only after both have run, or the oracle compares against a short array.
  deriveCityTrims(layout);
  deriveRetainedMassSupportRecords(layout);
  const masses = deriveCityMasses(layout), records = readRetainedMassRecords(oracle.records, oracle.originalMassCount);
  const ordinals = massSeedIndexCache.get(oracle.seed);
  if (!ordinals) throw new Error(`D3_MASS_SEED_ORDINALS_MISSING:${oracle.seed}`);
  const witnesses = readRetainedMassHosts(oracle.hosts, oracle.originalMassCount), matching = matchRetainedMassOccurrences(records, masses), boxes = masses.map(massRoofBox);
  const ledger = ledgerFor(oracle.seed);
  // One canonical current index per old original index, from the ledger only.
  const canonical = new Map<number, number>([
    ...ledger.unchangedOldIndices.map(oldIndex => [oldIndex, -1] as const),
    ...ledger.migrated.map(row => [row.oldOriginalIndex, row.newIndex] as const),
  ]);
  // An unchanged occurrence still matches by identity, so the identity match names its index.
  for (const row of matching.matched) if (canonical.get(row.record.originalIndex) === -1) canonical.set(row.record.originalIndex, row.finalIndex);
  const resolved = records.map(record => {
    const finalIndex = canonical.get(record.originalIndex);
    if (finalIndex === undefined || finalIndex < 0) throw new Error(`D3_MIGRATION_UNRESOLVED:${oracle.seed}:${record.originalIndex}`);
    const mass = masses[finalIndex];
    if (!mass) throw new Error(`D3_MIGRATION_INDEX_RANGE:${oracle.seed}:${record.originalIndex}`);
    return { record, finalIndex, mass };
  });
  return { oracle, ledger, masses, records, witnesses, matching, resolved, boxes, ordinals, contact: retainedMassContactQuery(boxes) };
});
const owner = (mass: typeof DATA[number]['masses'][number]) => mass.materialOwner ?? mass.building ?? buildingSeedOf(mass.x, mass.z);
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

describe('R36 retained child mass support from actual c6 occurrences', () => {
  /**
   * D3 numeric-boundary migration: the total bijection law.
   *
   * This supersedes the pre-migration law "keeps each exact source occurrence once", which
   * compared every old C6 identity sha256 against the current masses. The pinned
   * transcendental boundary moved some CPU recipe Float64 bytes, so that comparison now
   * fails on parts that are the same authored part. The old blobs stay unchanged. The law
   * keeps its full strength: every old occurrence still appears exactly once, and a migrated
   * occurrence must equal its exact frozen migrated identity, with an exact before and after
   * word for every changed scalar.
   */
  it.each(DATA)('maps every old C6 occurrence to one canonical occurrence at seed $oracle.seed', ({ oracle, ledger, masses, records, resolved, matching }) => {
    expect(records.length, 'Retained source population').toBeGreaterThan(0);
    expect(resolved.length, 'Retained current population').toBeGreaterThan(0);
    expect(ledger.migrated.length, 'Retained migration population').toBeGreaterThan(0);
    // The old authority blobs are untouched.
    expect(ledger.oldChildRecordsSha256).toBe(oracle.records.sha256);
    expect(ledger.oldHostsSha256).toBe(oracle.hosts.sha256);
    expect(ledger.oldOriginalMassCount).toBe(oracle.originalMassCount);
    expect(ledger.oldRetainedCount).toBe(oracle.retainedCount);
    expect(ledger.oldIndexedRetainedInventorySha256).toBe(oracle.indexedRetainedInventorySha256);
    expect(ledger.ambiguities).toEqual([]);

    // A total bijection: every old part once, every target once, nothing new and nothing lost.
    const oldIndices = [...ledger.unchangedOldIndices, ...ledger.migrated.map(row => row.oldOriginalIndex)].sort((a, b) => a - b);
    expect(oldIndices).toEqual(records.map(record => record.originalIndex).sort((a, b) => a - b));
    expect(new Set(oldIndices).size).toBe(oracle.retainedCount);
    expect(resolved).toHaveLength(oracle.retainedCount);
    expect(new Set(resolved.map(row => row.finalIndex)).size).toBe(oracle.retainedCount);
    expect(ledger.unchangedCount + ledger.migratedCount).toBe(oracle.retainedCount);
    expect(ledger.unchangedOldIndices).toHaveLength(ledger.unchangedCount);
    expect(ledger.migrated).toHaveLength(ledger.migratedCount);

    // The unchanged part of the old authority is still exact, so preservation is not tautological.
    const migratedOld = new Set(ledger.migrated.map(row => row.oldOriginalIndex));
    expect(matching.matched.map(row => row.record.originalIndex).sort((a, b) => a - b))
      .toEqual([...ledger.unchangedOldIndices].sort((a, b) => a - b));
    for (const row of matching.matched) {
      expect(migratedOld.has(row.record.originalIndex)).toBe(false);
      expect(retainedMassIdentity(row.mass)).toBe(row.record.identitySha256);
    }

    // Every migrated part must equal its exact frozen migrated identity, once.
    const byOld = new Map(records.map(record => [record.originalIndex, record]));
    for (const row of ledger.migrated) {
      const record = byOld.get(row.oldOriginalIndex);
      if (!record) throw new Error(`D3_MIGRATION_UNKNOWN_OLD_PART:${row.oldOriginalIndex}`);
      const mass = masses[row.newIndex];
      if (!mass) throw new Error(`D3_MIGRATION_INDEX_RANGE:${row.oldOriginalIndex}`);
      const label = `seed${oracle.seed} old${row.oldOriginalIndex}`;
      // Source field provenance from the old blob, carried without change.
      expect(row.oldIdentitySha256, label).toBe(record.identitySha256);
      expect(row.oldBaselineClass, label).toBe(record.baselineClass);
      expect(row.oldWitnessHostIndex, label).toBe(record.witnessHostIndex);
      expect(row.oldSameOwnerContact, label).toBe(record.oldSameOwnerContact);
      // The actual final mass is the frozen migrated identity, to the last bit.
      expect(mass, label).toEqual(row.newMass);
      expect(retainedMassIdentity(mass), label).toBe(row.newIdentitySha256);
      expect(retainedMassIdentity(mass), `${label} must differ from the old identity`).not.toBe(record.identitySha256);
      // Every changed scalar carries its exact before and after word.
      for (const change of row.changed) {
        expect(float64Bits(change.before), `${label} ${change.property} before`).toBe(change.beforeBits);
        expect(float64Bits(change.after), `${label} ${change.property} after`).toBe(change.afterBits);
        expect(change.before, `${label} ${change.property} must really differ`).not.toBe(change.after);
      }
      // The exact whole-mass reconstruction. This is the law that closes the gap: it proves
      // every property outside the eight migrated scalars still equals its old value, so the
      // historical whole-mass identity stays total and no property is exempt.
      const rebuilt = reconstructOldMass(mass, { owner: row.oldOwner, anchorV: row.oldAnchorV, ...row.oldGeometry });
      expect(hash(rebuilt), `${label} exact reconstruction`).toBe(record.identitySha256);
      expect(hash(rebuilt), `${label} reconstruction must agree with the ledger`).toBe(row.reconstruction.sha256);
      expect(Object.keys(rebuilt), `${label} key presence`).toEqual(Object.keys(mass));
    }

    // The class census is unchanged.
    const census = { foundation: 0, supported: 0, inheritedUnsupported: 0, edgeOnly: 0 };
    for (const record of records) {
      if (record.baselineClass === 'foundation') census.foundation += 1;
      else if (record.baselineClass === 'supported') census.supported += 1;
      else if (record.baselineClass === 'inherited-unsupported') census.inheritedUnsupported += 1;
      else census.edgeOnly += 1;
    }
    expect(census).toEqual({ foundation: oracle.counts.foundation, supported: oracle.counts.supported,
      inheritedUnsupported: oracle.counts.inheritedUnsupported, edgeOnly: oracle.counts.edgeOnly });
    expect(hash(resolved.map(row => [row.record.originalIndex, row.mass]))).toBe(ledger.newIndexedRetainedInventorySha256);
  });

  /**
   * D3 numeric-boundary migration: independent authored-index provenance.
   *
   * The exported massSeedIndexCache carries an authored ordinal per derived mass. It cannot
   * name a target on its own, because many ordinals are shared and some masses carry none, so
   * it is a check on the mapping rather than the mapping itself. On every mapped occurrence it
   * must equal the old C6 original index.
   */
  it.each(DATA)('agrees with the authored ordinal on every mapped occurrence at seed $oracle.seed', ({ oracle, ledger, resolved, ordinals }) => {
    expect(resolved.length, 'Authored ordinal population').toBeGreaterThan(0);
    let checked = 0;
    for (const row of resolved) {
      const ordinal = ordinals.get(row.mass);
      expect(ordinal, `seed${oracle.seed} old${row.record.originalIndex} authored ordinal`).toBe(row.record.originalIndex);
      checked += 1;
    }
    expect(checked).toBe(oracle.retainedCount);
    expect(ledger.authoredOrdinals.present).toBe(oracle.retainedCount);
    expect(ledger.authoredOrdinals.equalsOldOriginalIndex).toBe(oracle.retainedCount);
    expect(ledger.authoredOrdinals.monotoneOverOldOrder).toBe(true);
    expect(ledger.reconstructionProof.failed).toBe(0);
    expect(ledger.reconstructionProof.matched).toBe(oracle.retainedCount);
  });

  /**
   * The reconstruction law over the unchanged half as well, so one single law covers every
   * retained occurrence and the unchanged half cannot silently stop being exact.
   */
  it.each(DATA)('reconstructs the old frozen identity for every retained occurrence at seed $oracle.seed', ({ oracle, ledger, resolved, records }) => {
    expect(resolved.length, 'Reconstructed occurrence population').toBeGreaterThan(0);
    const oldByIndex = new Map(ledger.migrated.map(row => [row.oldOriginalIndex,
      { owner: row.oldOwner, anchorV: row.oldAnchorV, ...row.oldGeometry }]));
    let migrated = 0, unchanged = 0;
    for (const row of resolved) {
      const old = oldByIndex.get(row.record.originalIndex);
      if (old) {
        migrated += 1;
        expect(hash(reconstructOldMass(row.mass, old)), `seed${oracle.seed} old${row.record.originalIndex}`).toBe(row.record.identitySha256);
      } else {
        unchanged += 1;
        // An unchanged occurrence needs no substitution at all.
        expect(retainedMassIdentity(row.mass), `seed${oracle.seed} old${row.record.originalIndex}`).toBe(row.record.identitySha256);
      }
    }
    expect(migrated).toBe(ledger.migratedCount);
    expect(unchanged).toBe(ledger.unchangedCount);
    expect(migrated + unchanged).toBe(records.length);
  });

  it.each(DATA)('passes every original support witness with the same oracle at seed $oracle.seed', ({ oracle, resolved, witnesses }) => {
    expect(resolved.length, 'Support witness population').toBeGreaterThan(0);
    expect(witnesses.size, 'Physical host population').toBeGreaterThan(0);
    let supported = 0, foundation = 0, inherited = 0, edgeOnly = 0;
    for (const row of resolved) {
      if (row.record.baselineClass === 'foundation') { foundation++; expect(row.mass.y0).toBeLessThanOrEqual(SKYRIVER_CITY_VOID_BASE_Y); continue; }
      if (row.record.baselineClass === 'inherited-unsupported') { inherited++; expect(row.record.witnessHostIndex).toBeNull(); continue; }
      if (row.record.baselineClass === 'edge-only') { edgeOnly++; expect(row.record.witnessHostIndex).toBeNull(); continue; }
      supported++;
      const index = row.record.witnessHostIndex;
      if (index === null) throw new Error('R36_CHILD_BASELINE_WITNESS');
      const witness = witnesses.get(index); if (!witness) throw new Error('R36_CHILD_BASELINE_HOST');
      expect(retainedMassContact(massRoofBox(row.mass), witness), `c6:${row.record.originalIndex}:${index}`).not.toBeNull();
    }
    expect({ supported, foundation, inherited, edgeOnly }).toEqual({ supported: oracle.counts.supported, foundation: oracle.counts.foundation, inherited: oracle.counts.inheritedUnsupported, edgeOnly: oracle.counts.edgeOnly });
  });

  it.each(DATA)('does not detach any previously supported retained child at seed $oracle.seed', ({ oracle, masses, resolved, boxes, contact }) => {
    const lost: unknown[] = []; let checked = 0, sameOwnerLostWithForeignContact = 0;
    for (const row of resolved) {
      if (row.record.baselineClass !== 'supported') continue;
      checked++;
      const hits = contact(boxes[row.finalIndex]!, row.finalIndex);
      if (hits.length === 0) lost.push({ originalIndex: row.record.originalIndex, finalIndex: row.finalIndex, identitySha256: row.record.identitySha256, mass: row.mass, originalHostIndex: row.record.witnessHostIndex });
      else if (row.record.oldSameOwnerContact && !hits.some(index => owner(masses[index]!) === owner(row.mass) && (masses[index]!.anchorV ?? masses[index]!.z) === (row.mass.anchorV ?? row.mass.z))) sameOwnerLostWithForeignContact++;
    }
    const result = { seed: oracle.seed, checked, newLostContact: lost.length, sameOwnerLostWithForeignContact, sourceFoundation: oracle.counts.foundation, inheritedUnsupported: oracle.counts.inheritedUnsupported, inheritedEdgeOnly: oracle.counts.edgeOnly, lost };
    const out = process.env.R36_CHILD_SUPPORT_OUT;
    if (out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, `${oracle.seed}-support.json`), JSON.stringify(result, null, 2) + '\n'); }
    expect(checked, 'Observed supported children').toBeGreaterThan(0);
    expect(checked).toBe(oracle.counts.supported);
    expect(lost, JSON.stringify({ ...result, lost: lost.slice(0, 3) })).toEqual([]);
  });

  it('rejects a migrated occurrence that does not match its frozen migrated identity', () => {
    const data = DATA[0]!;
    expect(data.ledger.migrated.length, 'Migration control population').toBeGreaterThan(0);
    const row = data.ledger.migrated[0];
    if (!row) throw new Error('D3_MIGRATION_CONTROL_ROW');
    const moved = { ...data.masses[row.newIndex]!, height: data.masses[row.newIndex]!.height + 1 };
    expect(moved).not.toEqual(row.newMass);
    expect(retainedMassIdentity(moved)).not.toBe(row.newIdentitySha256);
  });

  it('rejects a missing original occurrence without owner-only matching', () => {
    const data = DATA[0]!;
    const supported = data.resolved.find(row => row.record.baselineClass === 'supported');
    if (!supported) throw new Error('R36_CHILD_CONTROL_SOURCE');
    const removed = data.masses.filter((_, index) => index !== supported.finalIndex);
    expect(matchRetainedMassOccurrences(data.records, removed).missing.length).toBeGreaterThan(0);
  });

  it('rejects physical detachment and corner-only contact', () => {
    const data = DATA[0]!, supported = data.resolved.find(row => row.record.baselineClass === 'supported');
    if (!supported || supported.record.witnessHostIndex === null) throw new Error('R36_CHILD_CONTROL_SOURCE');
    const child = massRoofBox(supported.mass), witness = data.witnesses.get(supported.record.witnessHostIndex);
    if (!witness) throw new Error('R36_CHILD_CONTROL_HOST');
    expect(data.resolved.length, 'Detachment control population').toBeGreaterThan(0);
    expect(retainedMassContact(child, witness)).not.toBeNull();
    expect(retainedMassContact(child, { ...witness, x: witness.x + 100000, z: witness.z + 100000 })).toBeNull();
    const corner = { ...child, x: child.x + 2 * child.hx * child.c + 2 * child.hz * child.s, z: child.z - 2 * child.hx * child.s + 2 * child.hz * child.c };
    expect(retainedMassContact(child, corner)).toBeNull();
  });
});
