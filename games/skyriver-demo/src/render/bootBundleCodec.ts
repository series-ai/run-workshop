/**
 * @file bootBundleCodec.ts — versioned binary codec for Skyriver's precomputed startup bundle.
 *
 * Packs the six deterministic startup artifacts for seed 424242 into a single 8-byte-aligned
 * binary blob (gzipped on disk) so browser cold start avoids ~35 s of main-thread derivation
 * while keeping every cryptographic and physical digest verification intact.
 */
import * as THREE from 'three';
import type { CityHologramSite } from './cityHologramSites';
import type { SkyriverFixtureAnchor } from './lightFixtures';
import type { SkyriverSandboxCityPlan } from './sandboxCity';
import type { TrafficRouteSeal, TrafficRouteSealSummary } from './traffic';
import type { PackedTrafficWebModel, TrafficWebThinning } from './trafficWebs';
import type { ArteryDistrictCore, PackedArteryLayout, PackedArteryMeta } from '../world/arteryLayout';
import type { TrafficForecastFreeHomesSeal } from '../world/trafficForecast';
import type { UrbanMassReport } from '../world/urbanMasses';

export const BOOT_BUNDLE_MAGIC = 0x42425253; // 'SRBB' little-endian
export const BOOT_BUNDLE_SCHEMA_VERSION = 4;
export const BOOT_BUNDLE_MAX_RAW_BYTES = 96 * 1024 * 1024;
export const BOOT_BUNDLE_MAX_GZIP_BYTES = 24 * 1024 * 1024;

export interface BootBundleBinding {
  readonly version: number;
  readonly canonicalSeed: number;
  readonly solidsDigest: string;
  readonly layoutSignature: string;
  readonly trafficRouteIdentityDigest: string;
  readonly forecastInputDigest: string;
  readonly rawBytes: number;
  readonly rawSha256: string;
  readonly gzipBytes: number;
  readonly gzipSha256: string;
}

export interface BootBundlePayload {
  readonly seed: number;
  readonly solidsDigest: string;
  readonly solidsBytes: Uint8Array;
  readonly trafficWeb: PackedTrafficWebModel;
  readonly trafficRoute: TrafficRouteSeal;
  readonly forecastFreeHomes: TrafficForecastFreeHomesSeal;
  readonly arteryLayout: PackedArteryLayout;
  readonly hologramSites: readonly CityHologramSite[];
  readonly fixtureAnchors: readonly SkyriverFixtureAnchor[];
  readonly sandboxCityPlan: SkyriverSandboxCityPlan;
  readonly urbanMassReport: UrbanMassReport;
}

interface BlobRange {
  readonly offset: number;
  readonly length: number;
}

interface SerializedSphere {
  readonly center: readonly [number, number, number];
  readonly radius: number;
}

type SerializedHologramSite = Omit<CityHologramSite, 'bounds'> & {
  readonly bounds: SerializedSphere;
};

interface SerializedFixtureAnchor {
  readonly slot: number;
  readonly type: 'mast' | 'wall' | 'gantry';
  readonly lens: readonly [number, number, number];
  readonly root: readonly [number, number, number];
  readonly heading: number;
  readonly side: number;
  readonly supportId: number;
  readonly outward: readonly [number, number, number];
  readonly stem: readonly [number, number, number];
}

interface BootBundleMeta {
  readonly version: number;
  readonly seed: number;
  readonly solidsDigest: string;
  readonly trafficWeb: {
    readonly curveCount: number;
    readonly componentCount: number;
    readonly ownerDigest: string;
    readonly thinning: TrafficWebThinning;
    readonly testedEnvelopes: number;
    readonly clearEnvelopes: number;
    readonly slotProbes: number;
  };
  readonly trafficRoute: {
    readonly maxCarCount: number;
    readonly independentCapacity: number;
    readonly ownerDigest: string;
    readonly componentCount: number;
    readonly identityDigest: string;
    readonly routes: TrafficRouteSealSummary;
  };
  readonly forecastFreeHomes: {
    readonly cpuCount: number;
    readonly ownerDigest: string;
    readonly inputDigest: string;
  };
  readonly arteryLayout: {
    readonly solidsDigest: string;
    readonly candidateCount: number;
    readonly cores: readonly ArteryDistrictCore[];
    readonly arteries: readonly PackedArteryMeta[];
    readonly totalLengthM: number;
    readonly totalUsableM: number;
    readonly totalStreetUsableM: number;
  };
  readonly hologramSites: readonly SerializedHologramSite[];
  readonly fixtureAnchors: readonly SerializedFixtureAnchor[];
  readonly sandboxCityPlan: SkyriverSandboxCityPlan;
  readonly urbanMassReport: UrbanMassReport;
  readonly blobs: {
    readonly solidsBytes: BlobRange;
    readonly webCell: BlobRange;
    readonly webPass: BlobRange;
    readonly webClassIndex: BlobRange;
    readonly webCarWeight: BlobRange;
    readonly webDirection: BlobRange;
    readonly webAttempt: BlobRange;
    readonly webUrbanRow: BlobRange;
    readonly webFloats: BlobRange;
    readonly webSlotCurves: BlobRange;
    readonly webSlotPhases: BlobRange;
    readonly trafficHomeX: BlobRange;
    readonly trafficHomeY: BlobRange;
    readonly trafficChaseFreeHomeX: BlobRange;
    readonly trafficChaseFreeHomeY: BlobRange;
    readonly trafficChaseLateralShiftM: BlobRange;
    readonly forecastHomeX: BlobRange;
    readonly forecastHomeY: BlobRange;
    readonly arteryProfileData: BlobRange;
  };
}

function align8(value: number): number {
  return (value + 7) & ~7;
}

function asBytes(view: ArrayBufferView): Uint8Array {
  return new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
}

function serializeHologramSite(site: CityHologramSite): SerializedHologramSite {
  const { bounds, ...rest } = site;
  return {
    ...rest,
    bounds: {
      center: [bounds.center.x, bounds.center.y, bounds.center.z],
      radius: bounds.radius,
    },
  };
}

function deserializeHologramSite(site: SerializedHologramSite): CityHologramSite {
  const { bounds, ...rest } = site;
  const sphere = new THREE.Sphere(
    new THREE.Vector3(bounds.center[0], bounds.center[1], bounds.center[2]),
    bounds.radius,
  );
  return Object.freeze({
    ...rest,
    bounds: sphere,
  });
}

function serializeFixtureAnchor(a: SkyriverFixtureAnchor): SerializedFixtureAnchor {
  return {
    slot: a.slot,
    type: a.type,
    lens: [a.lens.x, a.lens.y, a.lens.z],
    root: [a.root.x, a.root.y, a.root.z],
    heading: a.heading,
    side: a.side,
    supportId: a.supportId,
    outward: [a.outward.x, a.outward.y, a.outward.z],
    stem: [a.stem.x, a.stem.y, a.stem.z],
  };
}

function deserializeFixtureAnchor(a: SerializedFixtureAnchor): SkyriverFixtureAnchor {
  return Object.freeze({
    slot: a.slot,
    type: a.type,
    lens: new THREE.Vector3(a.lens[0], a.lens[1], a.lens[2]),
    root: new THREE.Vector3(a.root[0], a.root[1], a.root[2]),
    heading: a.heading,
    side: a.side,
    supportId: a.supportId,
    outward: new THREE.Vector3(a.outward[0], a.outward[1], a.outward[2]),
    stem: new THREE.Vector3(a.stem[0], a.stem[1], a.stem[2]),
  });
}

/** Encodes a BootBundlePayload into a single 8-byte-aligned binary buffer. */
export function encodeBootBundle(payload: BootBundlePayload): Uint8Array<ArrayBuffer> {
  const blobViews: Array<[keyof BootBundleMeta['blobs'], Uint8Array]> = [
    ['solidsBytes', asBytes(payload.solidsBytes)],
    ['webCell', asBytes(payload.trafficWeb.cell)],
    ['webPass', asBytes(payload.trafficWeb.pass)],
    ['webClassIndex', asBytes(payload.trafficWeb.classIndex)],
    ['webCarWeight', asBytes(payload.trafficWeb.carWeight)],
    ['webDirection', asBytes(payload.trafficWeb.direction)],
    ['webAttempt', asBytes(payload.trafficWeb.attempt)],
    ['webUrbanRow', asBytes(payload.trafficWeb.urbanRow)],
    ['webFloats', asBytes(payload.trafficWeb.floats)],
    ['webSlotCurves', asBytes(payload.trafficWeb.slotCurves)],
    ['webSlotPhases', asBytes(payload.trafficWeb.slotPhases)],
    ['trafficHomeX', asBytes(payload.trafficRoute.homeX)],
    ['trafficHomeY', asBytes(payload.trafficRoute.homeY)],
    ['trafficChaseFreeHomeX', asBytes(payload.trafficRoute.chaseFreeHomeX)],
    ['trafficChaseFreeHomeY', asBytes(payload.trafficRoute.chaseFreeHomeY)],
    ['trafficChaseLateralShiftM', asBytes(payload.trafficRoute.chaseLateralShiftM)],
    ['forecastHomeX', asBytes(payload.forecastFreeHomes.homeX)],
    ['forecastHomeY', asBytes(payload.forecastFreeHomes.homeY)],
    ['arteryProfileData', asBytes(payload.arteryLayout.profileData)],
  ];

  const blobs = {} as Record<keyof BootBundleMeta['blobs'], BlobRange>;
  let relOffset = 0;
  for (const [key, bytes] of blobViews) {
    relOffset = align8(relOffset);
    blobs[key] = { offset: relOffset, length: bytes.byteLength };
    relOffset += bytes.byteLength;
  }
  const totalBlobBytes = align8(relOffset);

  const meta: BootBundleMeta = {
    version: BOOT_BUNDLE_SCHEMA_VERSION,
    seed: payload.seed,
    solidsDigest: payload.solidsDigest,
    trafficWeb: {
      curveCount: payload.trafficWeb.curveCount,
      componentCount: payload.trafficWeb.componentCount,
      ownerDigest: payload.trafficWeb.ownerDigest,
      thinning: payload.trafficWeb.thinning,
      testedEnvelopes: payload.trafficWeb.testedEnvelopes,
      clearEnvelopes: payload.trafficWeb.clearEnvelopes,
      slotProbes: payload.trafficWeb.slotProbes,
    },
    trafficRoute: {
      maxCarCount: payload.trafficRoute.maxCarCount,
      independentCapacity: payload.trafficRoute.independentCapacity,
      ownerDigest: payload.trafficRoute.ownerDigest,
      componentCount: payload.trafficRoute.componentCount,
      identityDigest: payload.trafficRoute.identityDigest,
      routes: payload.trafficRoute.routes,
    },
    forecastFreeHomes: {
      cpuCount: payload.forecastFreeHomes.cpuCount,
      ownerDigest: payload.forecastFreeHomes.ownerDigest,
      inputDigest: payload.forecastFreeHomes.inputDigest,
    },
    arteryLayout: {
      solidsDigest: payload.arteryLayout.solidsDigest,
      candidateCount: payload.arteryLayout.candidateCount,
      cores: payload.arteryLayout.cores,
      arteries: payload.arteryLayout.arteries,
      totalLengthM: payload.arteryLayout.totalLengthM,
      totalUsableM: payload.arteryLayout.totalUsableM,
      totalStreetUsableM: payload.arteryLayout.totalStreetUsableM,
    },
    hologramSites: payload.hologramSites.map(serializeHologramSite),
    fixtureAnchors: payload.fixtureAnchors.map(serializeFixtureAnchor),
    sandboxCityPlan: payload.sandboxCityPlan,
    urbanMassReport: payload.urbanMassReport,
    blobs,
  };

  const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
  const dataStart = align8(16 + metaBytes.byteLength);
  const totalBytes = dataStart + totalBlobBytes;

  const buffer = new ArrayBuffer(totalBytes);
  const out = new Uint8Array(buffer);
  const view = new DataView(buffer);
  view.setUint32(0, BOOT_BUNDLE_MAGIC, true);
  view.setUint32(4, BOOT_BUNDLE_SCHEMA_VERSION, true);
  view.setUint32(8, payload.seed, true);
  view.setUint32(12, metaBytes.byteLength, true);
  out.set(metaBytes, 16);

  for (const [key, bytes] of blobViews) {
    const range = blobs[key];
    out.set(bytes, dataStart + range.offset);
  }
  return out;
}

function sliceBlob(
  bytes: Uint8Array,
  dataStart: number,
  range: BlobRange,
  elementBytes: number,
  label: string,
): ArrayBuffer {
  if (!Number.isSafeInteger(range.offset) || !Number.isSafeInteger(range.length)
    || range.offset < 0 || range.length < 0
    || range.length % elementBytes !== 0) {
    throw new Error(`BOOT_BUNDLE_BLOB_RANGE:${label}`);
  }
  const start = dataStart + range.offset;
  const end = start + range.length;
  if (end > bytes.byteLength) {
    throw new Error(`BOOT_BUNDLE_BLOB_OOB:${label}:${end}:${bytes.byteLength}`);
  }
  const out = new Uint8Array(new ArrayBuffer(range.length));
  out.set(bytes.subarray(start, end));
  return out.buffer;
}

/** Decodes a binary boot bundle buffer into typed arrays and metadata. */
export function decodeBootBundle(bytes: Uint8Array): BootBundlePayload {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 16) {
    throw new Error('BOOT_BUNDLE_HEADER_SHORT');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = view.getUint32(0, true);
  if (magic !== BOOT_BUNDLE_MAGIC) {
    throw new Error(`BOOT_BUNDLE_MAGIC:${magic.toString(16)}`);
  }
  const version = view.getUint32(4, true);
  if (version !== BOOT_BUNDLE_SCHEMA_VERSION) {
    throw new Error(`BOOT_BUNDLE_VERSION:${version}`);
  }
  const seed = view.getUint32(8, true);
  const metaByteLen = view.getUint32(12, true);
  const dataStart = align8(16 + metaByteLen);
  if (dataStart > bytes.byteLength) {
    throw new Error(`BOOT_BUNDLE_META_OOB:${metaByteLen}:${bytes.byteLength}`);
  }
  const metaJson = new TextDecoder('utf-8', { fatal: true }).decode(
    bytes.subarray(16, 16 + metaByteLen),
  );
  const meta = JSON.parse(metaJson) as BootBundleMeta;
  if (meta.version !== BOOT_BUNDLE_SCHEMA_VERSION || meta.seed !== seed) {
    throw new Error('BOOT_BUNDLE_META_MISMATCH');
  }

  const b = meta.blobs;
  const solidsBytes = new Uint8Array(sliceBlob(bytes, dataStart, b.solidsBytes, 1, 'solidsBytes'));
  const webCell = new Uint16Array(sliceBlob(bytes, dataStart, b.webCell, 2, 'webCell'));
  const webPass = new Uint8Array(sliceBlob(bytes, dataStart, b.webPass, 1, 'webPass'));
  const webClassIndex = new Uint8Array(sliceBlob(bytes, dataStart, b.webClassIndex, 1, 'webClassIndex'));
  const webCarWeight = new Uint16Array(sliceBlob(bytes, dataStart, b.webCarWeight, 2, 'webCarWeight'));
  const webDirection = new Int8Array(sliceBlob(bytes, dataStart, b.webDirection, 1, 'webDirection'));
  const webAttempt = new Uint16Array(sliceBlob(bytes, dataStart, b.webAttempt, 2, 'webAttempt'));
  const webUrbanRow = new Uint8Array(sliceBlob(bytes, dataStart, b.webUrbanRow, 1, 'webUrbanRow'));
  const webFloats = new Float64Array(sliceBlob(bytes, dataStart, b.webFloats, 8, 'webFloats'));
  const webSlotCurves = new Uint32Array(sliceBlob(bytes, dataStart, b.webSlotCurves, 4, 'webSlotCurves'));
  const webSlotPhases = new Float32Array(sliceBlob(bytes, dataStart, b.webSlotPhases, 4, 'webSlotPhases'));

  const trafficHomeX = new Float32Array(sliceBlob(bytes, dataStart, b.trafficHomeX, 4, 'trafficHomeX'));
  const trafficHomeY = new Float32Array(sliceBlob(bytes, dataStart, b.trafficHomeY, 4, 'trafficHomeY'));
  const trafficChaseFreeHomeX = new Float32Array(sliceBlob(bytes, dataStart, b.trafficChaseFreeHomeX, 4, 'trafficChaseFreeHomeX'));
  const trafficChaseFreeHomeY = new Float32Array(sliceBlob(bytes, dataStart, b.trafficChaseFreeHomeY, 4, 'trafficChaseFreeHomeY'));
  const trafficChaseLateralShiftM = new Float32Array(sliceBlob(bytes, dataStart, b.trafficChaseLateralShiftM, 4, 'trafficChaseLateralShiftM'));

  const forecastHomeX = new Float32Array(sliceBlob(bytes, dataStart, b.forecastHomeX, 4, 'forecastHomeX'));
  const forecastHomeY = new Float32Array(sliceBlob(bytes, dataStart, b.forecastHomeY, 4, 'forecastHomeY'));
  const arteryProfileData = new Float64Array(sliceBlob(bytes, dataStart, b.arteryProfileData, 8, 'arteryProfileData'));

  return Object.freeze({
    seed,
    solidsDigest: meta.solidsDigest,
    solidsBytes,
    trafficWeb: Object.freeze({
      seed,
      curveCount: meta.trafficWeb.curveCount,
      componentCount: meta.trafficWeb.componentCount,
      ownerDigest: meta.trafficWeb.ownerDigest,
      thinning: Object.freeze({ ...meta.trafficWeb.thinning }),
      testedEnvelopes: meta.trafficWeb.testedEnvelopes,
      clearEnvelopes: meta.trafficWeb.clearEnvelopes,
      slotProbes: meta.trafficWeb.slotProbes,
      cell: webCell,
      pass: webPass,
      classIndex: webClassIndex,
      carWeight: webCarWeight,
      direction: webDirection,
      attempt: webAttempt,
      urbanRow: webUrbanRow,
      floats: webFloats,
      slotCurves: webSlotCurves,
      slotPhases: webSlotPhases,
    }),
    trafficRoute: Object.freeze({
      seed,
      maxCarCount: meta.trafficRoute.maxCarCount,
      independentCapacity: meta.trafficRoute.independentCapacity,
      ownerDigest: meta.trafficRoute.ownerDigest,
      componentCount: meta.trafficRoute.componentCount,
      identityDigest: meta.trafficRoute.identityDigest,
      homeX: trafficHomeX,
      homeY: trafficHomeY,
      chaseFreeHomeX: trafficChaseFreeHomeX,
      chaseFreeHomeY: trafficChaseFreeHomeY,
      chaseLateralShiftM: trafficChaseLateralShiftM,
      routes: Object.freeze(meta.trafficRoute.routes),
    }),
    forecastFreeHomes: Object.freeze({
      seed,
      cpuCount: meta.forecastFreeHomes.cpuCount,
      ownerDigest: meta.forecastFreeHomes.ownerDigest,
      inputDigest: meta.forecastFreeHomes.inputDigest,
      homeX: forecastHomeX,
      homeY: forecastHomeY,
    }),
    arteryLayout: Object.freeze({
      seed,
      solidsDigest: meta.arteryLayout.solidsDigest,
      candidateCount: meta.arteryLayout.candidateCount,
      cores: Object.freeze(meta.arteryLayout.cores),
      arteries: Object.freeze(meta.arteryLayout.arteries),
      totalLengthM: meta.arteryLayout.totalLengthM,
      totalUsableM: meta.arteryLayout.totalUsableM,
      totalStreetUsableM: meta.arteryLayout.totalStreetUsableM,
      profileData: arteryProfileData,
    }),
    hologramSites: Object.freeze(meta.hologramSites.map(deserializeHologramSite)),
    fixtureAnchors: Object.freeze(meta.fixtureAnchors.map(deserializeFixtureAnchor)),
    sandboxCityPlan: meta.sandboxCityPlan,
    urbanMassReport: meta.urbanMassReport,
  });
}
