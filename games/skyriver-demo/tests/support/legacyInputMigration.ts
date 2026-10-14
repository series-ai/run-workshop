import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import fixture from '../fixtures/r36-d3-legacy-input-migration.json';
import physicalBefore from '../fixtures/r36-retained-support-c6-physical.json';
import currentPrefix from '../fixtures/r36-legacy-prefix-before.json';
import { SKYRIVER_PINNED_MATH_PROFILE, SKYRIVER_PINNED_MATH_VERSION } from '../../src/world/pinnedMath';
import type { SkyriverCityTrims, SkyriverMass, SkyriverTrimOwner } from '../../src/render/city';
import { SKYRIVER_TRIM_ANTENNA, SKYRIVER_TRIM_ROOF_PLANT } from '../../src/render/city';
import type { LegacyTrimSource } from './legacyTrimInventory';
import type { LegacyTrimSupportGroup } from './legacyTrimSupport';
import { legacyTrimSupportKey } from './legacyTrimSupport';
import { spanFacts, spanOwner, spanMassOwner, spanContactAt, independentSpanPlacement, type SpanBaseline } from './legacySpanGeometry';
import { independentMassRoofBox } from './towerProfileGeometry';

const OLD_PREFIX_SHA = '86bce92f4750478445348bc73ca31a7d5a0af2eb1ee4a5c9eb8b9ddc28ed2086';
const OLD_ROOF_SHA = 'c91207c1e241aa49a759fe7897a3ec8ea9cbca9a9a1467867bb15eb43e59a27d';
const OLD_AUTHORITY = {
  'r36-legacy-trim-support-before.json': 'e8a5893f07df44469f3e200988ceddd55070778a53d6c387b1e758f8948c3115',
  'r36-span-contact-before.json': '6f2663f8b4c6653070f1c7861d9a2b3d507508b408b475df3d81cd39bd5d7263',
  'r36-legacy-span-world-before.json': 'b1998e384cddb7ddbc2abe846fef681d0bf2fbd870963f676acc6a0f10f13e2b',
  'r36-retained-support-c6-physical.json': '021236ae7724cd09c16e865795bf0618399edb033e3d13bbbc116b8725d3588b',
} as const;
const SCALARS = ['x', 'y0', 'z', 'width', 'height', 'depth', 'materialOwner', 'anchorV', 'building'] as const;
const ARRAYS = ['cx', 'cy', 'cz', 'sx', 'sy', 'sz', 'seedValue', 'kind'] as const;
const OWNER_FIELDS = ['x', 'z', 'width', 'depth', 'anchorV', 'materialOwner'] as const;
const SOURCE_INPUTS = new Set(['index.html', 'package.json', 'package-lock.json', 'tools/generate-city-snapshot.cjs', 'tsconfig.json', 'vite.config.ts']);
function sourceView(seed: number, sources: readonly LegacyTrimSource[]): SkyriverCityTrims {
  const floats = (key: Exclude<typeof ARRAYS[number], 'kind'>) => new Float32Array(sources.map(source => source[key]));
  return { seed, count: sources.length, cx: floats('cx'), cy: floats('cy'), cz: floats('cz'), sx: floats('sx'), sy: floats('sy'), sz: floats('sz'),
    seedValue: floats('seedValue'), kind: new Uint8Array(sources.map(source => source.kind)), owner: sources.map(source => source.owner), spanTo: sources.map(source => source.spanTo) };
}
const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
function fail(code: string): never { throw new Error(`D3_LEGACY_INPUT:${code}`); }
function check(value: unknown, code: string): asserts value { if (!value) fail(code); }
function object(value: unknown): Record<string, unknown> { check(value !== null && typeof value === 'object' && !Array.isArray(value), 'object'); return value as Record<string, unknown>; }
function array(value: unknown): unknown[] { check(Array.isArray(value), 'array'); return value; }
function number(value: unknown): number { check(typeof value === 'number' && Number.isFinite(value), 'number'); return value; }
function decode(value: unknown): { text: string; value: unknown } {
  const row = object(value); check(row.encoding === 'gzip-base64' && typeof row.data === 'string', 'encoding');
  const bytes = gunzipSync(Buffer.from(row.data, 'base64')); check(hash(bytes) === row.sha256, 'payload-hash');
  const text = bytes.toString('utf8'); return { text, value: JSON.parse(text) as unknown };
}
function readMass(value: unknown): SkyriverMass {
  const row = object(value);
  for (const key of ['x', 'y0', 'z', 'width', 'height', 'depth']) number(row[key]);
  check(number(row.width) > 0 && number(row.height) > 0 && number(row.depth) > 0, 'mass-dimensions');
  for (const key of ['materialOwner', 'anchorV', 'building']) if (key in row) number(row[key]);
  return row as unknown as SkyriverMass;
}
function readOwner(value: unknown): SkyriverTrimOwner {
  const row = object(value); check(JSON.stringify(Object.keys(row).sort()) === JSON.stringify([...OWNER_FIELDS].sort()), 'owner-fields');
  for (const key of OWNER_FIELDS) number(row[key]);
  return row as unknown as SkyriverTrimOwner;
}
function readSource(value: unknown, index: number): LegacyTrimSource {
  const row = object(value); check(row.sourceIndex === index, 'source-order');
  for (const key of ARRAYS) { const n = number(row[key]); check(key === 'kind' ? Number.isInteger(n) && n >= 0 && n <= 255 : Math.fround(n) === n, 'source-array-value'); }
  const owner = readOwner(row.owner); if (row.spanTo !== null) readOwner(row.spanTo);
  check(row.canonicalOwner === owner.materialOwner, 'source-owner');
  check(row.seedBits === new Uint32Array(new Float32Array([number(row.seedValue)]).buffer)[0], 'source-seed');
  return row as unknown as LegacyTrimSource;
}
function fingerprints(sources: readonly LegacyTrimSource[]) {
  const owners = sources.map(source => OWNER_FIELDS.map(key => source.owner[key])), spans = sources.map(source => source.spanTo === null ? null : OWNER_FIELDS.map(key => source.spanTo![key]));
  const indexed = sources.map((source, index) => [index, ...['cx', 'cy', 'cz', 'sx', 'sy', 'sz', 'kind'].map(key => source[key as keyof LegacyTrimSource]), source.seedBits, owners[index], spans[index]]);
  return { arrays: Object.fromEntries(ARRAYS.map(key => {
    const values = sources.map(source => source[key]), typed = key === 'kind' ? new Uint8Array(values) : new Float32Array(values);
    return [key, hash(new Uint8Array(typed.buffer))];
  })), owners: hash(JSON.stringify(owners)), spans: hash(JSON.stringify(spans)), indexed: hash(JSON.stringify(indexed)) };
}
function checkFingerprint(sources: readonly LegacyTrimSource[], expected: typeof currentPrefix.rows[number], label: string): void {
  const actual = fingerprints(sources); check(sources.length === expected.sourceCount, `${label}-count`);
  for (const key of ARRAYS) check(actual.arrays[key] === expected.sourceArrayHashes[key].sha256, `${label}-array:${key}`);
  check(actual.owners === expected.ownersTupleSha256 && actual.spans === expected.spanToTupleSha256 && actual.indexed === expected.indexedSourceIdentitySha256, `${label}-identity`);
}

export interface LegacyD3SeedInput {
  readonly seed: number;
  readonly oldSources: readonly LegacyTrimSource[];
  readonly currentSources: readonly LegacyTrimSource[];
  readonly legacyWorld: readonly SkyriverMass[];
  readonly ownerToCurrent: ReadonlyMap<number, number>;
  readonly inheritedRoofIndices: ReadonlySet<number>;
  assertCurrentSources(sources: readonly LegacyTrimSource[]): void;
  source(index: number): LegacyTrimSource;
  currentOwner(oldOwner: number): number;
  spanBaseline(old: SpanBaseline): SpanBaseline;
  supportGroups(groups: ReadonlyMap<string, LegacyTrimSupportGroup>): ReadonlyMap<string, LegacyTrimSupportGroup>;
}

/** Read only the captured input before D3. Final placements never define old paths. */
export function parseLegacyD3InputMigration(value: unknown): ReadonlyMap<number, LegacyD3SeedInput> {
  const root = object(value), profile = object(root.pinnedNumericProfile), observer = object(root.observer);
  check(root.schema === 'r36/d3-legacy-input-migration/v1' && root.oldCommit === 'c6e81f5f698f7fb98b89c259f8a43eae2c3f5d27', 'schema');
  const proof = object(root.freshCaptureProof);
  const { freshCaptureProof: ignored, ...captured } = root;
  check(hash(JSON.stringify(captured, null, 2) + '\n') === proof.canonicalFixtureSha256, 'capture-bytes');
  check(root.status === 'sealed-source', 'capture-status');
  check(proof.processes === 2 && proof.equalBytes === true, 'fresh-capture');
  check(profile.profile === SKYRIVER_PINNED_MATH_PROFILE && profile.version === SKYRIVER_PINNED_MATH_VERSION, 'numeric-profile');
  check(observer.sourcePath === 'src/world/cityGeometry.ts' && observer.anchor === '  const sourceInventory = reconciliationD2.sourceInventory;' && observer.anchorOccurrences === 1, 'observer');
  const manifest = array(root.boundSourceFiles).map(value => object(value));
  check(hash(JSON.stringify(manifest)) === root.boundSourceManifestDigest, 'source-manifest');
  for (const file of manifest) {
    check(typeof file.path === 'string' && (SOURCE_INPUTS.has(file.path) || /^(src\/|node_modules\/@series-inc\/rundot-syncplay\/)/.test(file.path)) && !file.path.includes('..'), 'source-path');
    const bytes = readFileSync(new URL(`../../${file.path}`, import.meta.url));
    check(bytes.byteLength === file.byteLength && hash(bytes) === file.sha256, `source-bytes:${file.path}`);
  }
  check(manifest.some(file => file.path === observer.sourcePath && file.sha256 === observer.sourceSha256), 'observer-source');
  for (const [name, sha256] of Object.entries(OLD_AUTHORITY)) check(hash(readFileSync(new URL(`../fixtures/${name}`, import.meta.url))) === sha256, `old-authority:${name}`);
  const prefix = decode(root.oldPrefixFixture); check(hash(prefix.text) === OLD_PREFIX_SHA, 'old-prefix-authority');
  const oldPrefix = prefix.value as typeof currentPrefix;
  const roof = decode(root.oldRoofFixture);
  check(hash(roof.text) === OLD_ROOF_SHA && root.oldRoofFixtureSha256 === OLD_ROOF_SHA, 'old-roof-fixture-hash');
  const oldRoof = roof.value as { rows: { seed: number; inheritedUnsupportedIndices: number[] }[] };
  const seeds = new Map<number, LegacyD3SeedInput>();
  for (const value of array(root.seeds)) {
    const row = object(value), seed = number(row.seed); check(!seeds.has(seed), 'duplicate-seed');
    const old = object(decode(row.historicalInput).value), current = object(decode(row.beforeR36Input).value);
    const oldMasses = array(old.masses).map(readMass), masses = array(current.legacyWorld).map(readMass);
    const priorPhysical = physicalBefore.rows.find(row => row.seed === seed), priorPrefix = oldPrefix.rows.find(row => row.seed === seed), nextPrefix = currentPrefix.rows.find(row => row.seed === seed);
    check(priorPhysical && priorPrefix && nextPrefix, 'seed');
    check(oldMasses.length === priorPhysical.originalMassCount && hash(JSON.stringify(oldMasses)) === priorPhysical.fullMassArraySha256, 'old-whole-mass-authority');
    check(masses.length === oldMasses.length, 'raw-mass-count');
    const ownerToCurrent = new Map<number, number>(), currentToOwner = new Map<number, number>();
    for (const [index, mass] of masses.entries()) {
      const before = oldMasses[index]!, reconstructed: Record<string, unknown> = { ...mass };
      for (const key of SCALARS) if (key in before) reconstructed[key] = before[key];
      check(JSON.stringify(reconstructed) === JSON.stringify(before), `whole-mass-reconstruction:${index}`);
      const oldOwner = before.materialOwner ?? before.building, newOwner = mass.materialOwner ?? mass.building;
      check(oldOwner !== undefined && newOwner !== undefined, 'mass-owner');
      check(!ownerToCurrent.has(oldOwner) || ownerToCurrent.get(oldOwner) === newOwner, 'owner-map-ambiguous');
      check(!currentToOwner.has(newOwner) || currentToOwner.get(newOwner) === oldOwner, 'owner-map-not-bijective');
      ownerToCurrent.set(oldOwner, newOwner); currentToOwner.set(newOwner, oldOwner);
    }
    const oldArrays = object(old.arrays), oldOwners = array(old.owners), oldSpans = array(old.spans);
    const oldSources = oldOwners.map((owner, index): LegacyTrimSource => {
      const tuple = array(owner), ownerObject = Object.fromEntries(OWNER_FIELDS.map((key, at) => [key, number(tuple[at])])), target = oldSpans[index];
      const geometry = Object.fromEntries(ARRAYS.map(key => [key, number(array(oldArrays[key])[index])]));
      return readSource({ sourceIndex: index, ...geometry, seedBits: new Uint32Array(new Float32Array([number(geometry.seedValue)]).buffer)[0], canonicalOwner: ownerObject.materialOwner,
        owner: ownerObject, spanTo: target === null ? null : Object.fromEntries(OWNER_FIELDS.map((key, at) => [key, number(array(target)[at])])) }, index);
    });
    const sources = array(current.sourceInventory).map(readSource);
    checkFingerprint(oldSources, priorPrefix, 'old'); checkFingerprint(sources, nextPrefix, 'current');
    check(sources.length === oldSources.length, 'source-count');
    for (const [index, source] of sources.entries()) {
      const before = oldSources[index]!;
      check(source.kind === before.kind && source.seedBits === before.seedBits && (source.spanTo === null) === (before.spanTo === null), `source-class:${index}`);
      check(ownerToCurrent.get(before.canonicalOwner) === source.canonicalOwner, `source-provenance:${index}`);
      if (before.spanTo !== null) check(ownerToCurrent.get(spanOwner(before.spanTo)) === spanOwner(source.spanTo!), `span-target-provenance:${index}`);
    }
    const original = sourceView(seed, sources), historicalTrims = sourceView(seed, oldSources);
    const inheritedRoofIndices = new Set(oldRoof.rows.find(row => row.seed === seed)?.inheritedUnsupportedIndices);
    check(inheritedRoofIndices.size > 0, 'old-roof-class-census');
    const pathCache = new Map<number, ReturnType<typeof spanFacts>>();
    const sourceAt = (index: number) => { const source = oldSources[index]; check(source !== undefined && Number.isInteger(index), 'unknown-source-index'); return source; };
    const currentOwner = (owner: number) => { const mapped = ownerToCurrent.get(owner); check(mapped !== undefined, 'unknown-owner'); return mapped; };
    seeds.set(seed, { seed, oldSources, currentSources: sources, legacyWorld: masses, ownerToCurrent, inheritedRoofIndices,
      assertCurrentSources: actual => check(JSON.stringify(actual) === JSON.stringify(sources), 'actual-source-input'), source: sourceAt, currentOwner,
      spanBaseline: baseline => {
        sourceAt(baseline.index); let facts = pathCache.get(baseline.index);
        if (!facts) {
          facts = spanFacts(original, baseline.index, masses);
          const oldPlacement = independentSpanPlacement(historicalTrims, baseline.index);
          for (const end of [0, 1] as const) check(currentOwner(spanOwner(oldPlacement.endpointOwners[end])) === spanOwner(facts.endpointOwners[end]), 'ordered-source-hosts');
          const contacts = ([0, 1] as const).map(end => masses.some(mass => spanMassOwner(mass) === spanOwner(facts!.endpointOwners[end])
            && (mass.anchorV ?? mass.z) === facts!.endpointOwners[end].anchorV && spanContactAt(facts!, end, independentMassRoofBox(mass)).touches));
          check((contacts[0] && contacts[1]) === baseline.bothContacts, 'historical-span-class');
          pathCache.set(baseline.index, facts);
        }
        return { ...baseline, endpoints: facts.endpoints, sourceLengthM: facts.sourceLengthM, worldLengthM: facts.worldLengthM,
          exposedLengthM: facts.exposedLengthM, foreignOwners: baseline.foreignOwners.map(currentOwner) };
      },
      supportGroups: groups => {
        const projected = new Map<string, LegacyTrimSupportGroup>(), seen = new Set<number>();
        for (const group of groups.values()) for (const [valid, indices] of [[true, group.valid], [false, group.invalid]] as const) for (const index of indices) {
          const source = sourceAt(index), key = legacyTrimSupportKey(source.canonicalOwner, source.kind, source.seedBits), prior = projected.get(key);
          const actualSource = sources[index]!;
          check(group.owner === actualSource.canonicalOwner && group.kind === actualSource.kind && group.seedBits === actualSource.seedBits, `support-source-provenance:${index}`);
          check(!seen.has(index), `duplicate-support-occurrence:${index}`); seen.add(index);
          if (!valid && (source.kind === SKYRIVER_TRIM_ANTENNA || source.kind === SKYRIVER_TRIM_ROOF_PLANT)) check(inheritedRoofIndices.has(index), `new-roof-support-loss:${index}`);
          const identity = JSON.stringify([...OWNER_FIELDS.slice(0, 5).map(key => source.owner[key]), ...['cx', 'cy', 'cz', 'sx', 'sy', 'sz'].map(key => source[key as keyof LegacyTrimSource])]);
          projected.set(key, { owner: source.canonicalOwner, kind: source.kind, seedBits: source.seedBits, valid: [...(prior?.valid ?? []), ...(valid ? [index] : [])],
            invalid: [...(prior?.invalid ?? []), ...(valid ? [] : [index])], invalidIdentities: [...(prior?.invalidIdentities ?? []), ...(valid ? [] : [identity])] });
        }
        return projected;
      },
    });
  }
  check(seeds.size === physicalBefore.rows.length && physicalBefore.rows.every(row => seeds.has(row.seed)), 'seed-census');
  return seeds;
}

let cached: ReadonlyMap<number, LegacyD3SeedInput> | undefined;
export function legacyD3Input(seed: number): LegacyD3SeedInput {
  cached ??= parseLegacyD3InputMigration(fixture);
  const input = cached.get(seed); check(input, 'unknown-seed'); return input;
}
