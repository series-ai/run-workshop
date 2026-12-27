/**
 * @file bootBundleLoader.ts — verifies, decompresses, and installs the precomputed startup bundle.
 *
 * Runs at browser startup before `prepareBrowserCitySnapshot()` so the physical solids, traffic
 * webs, traffic route placements, forecast free-car homes, artery layout, and hologram sites are
 * all warm before scene/traffic/sim construction. Any missing or mismatched artifact falls back
 * cleanly to live derivation.
 */
import { installCitySolids } from '../world/solids';
import { installUrbanMassReport } from '../world/urbanMasses';
import { installTrafficForecastFreeHomes } from '../world/trafficForecast';
import { installArteryLayout } from '../world/arteryLayout';
import { installTrafficWebModel } from './trafficWebs';
import { installTrafficRouteSeal } from './traffic';
import { installCityHologramSites } from './cityHologramSites';
import { installLightFixtureAnchors } from './lightFixtures';
import { installSandboxCityPlan } from './sandboxCity';
import {
  BOOT_BUNDLE_MAX_GZIP_BYTES,
  BOOT_BUNDLE_MAX_RAW_BYTES,
  BOOT_BUNDLE_SCHEMA_VERSION,
  decodeBootBundle,
  type BootBundleBinding,
  type BootBundlePayload,
} from './bootBundleCodec';

export interface BootBundleLoadResult {
  readonly mode: 'bundle' | 'fallback';
  readonly reason?: string;
  readonly totalMs: number;
  readonly fetchMs?: number;
  readonly decompressMs?: number;
  readonly decodeMs?: number;
  readonly installMs?: number;
  readonly gzipBytes?: number;
  readonly rawBytes?: number;
}

function isHex(value: unknown, length: number): value is string {
  return typeof value === 'string' && value.length === length && /^[0-9a-f]+$/.test(value);
}

export function parseBootBundleBinding(input: unknown): BootBundleBinding {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Invalid boot bundle binding: not an object');
  }
  const rec = input as Record<string, unknown>;
  if (rec.version !== BOOT_BUNDLE_SCHEMA_VERSION) {
    throw new Error(`Invalid boot bundle binding: version=${String(rec.version)}`);
  }
  if (rec.canonicalSeed !== 424242) {
    throw new Error(`Invalid boot bundle binding: canonicalSeed=${String(rec.canonicalSeed)}`);
  }
  if (!isHex(rec.solidsDigest, 16)) throw new Error('Invalid boot bundle binding: solidsDigest');
  if (!isHex(rec.layoutSignature, 64)) throw new Error('Invalid boot bundle binding: layoutSignature');
  if (!isHex(rec.trafficRouteIdentityDigest, 16)) throw new Error('Invalid boot bundle binding: trafficRouteIdentityDigest');
  if (!isHex(rec.forecastInputDigest, 16)) throw new Error('Invalid boot bundle binding: forecastInputDigest');
  if (!isHex(rec.rawSha256, 64)) throw new Error('Invalid boot bundle binding: rawSha256');
  if (!isHex(rec.gzipSha256, 64)) throw new Error('Invalid boot bundle binding: gzipSha256');
  if (typeof rec.rawBytes !== 'number' || !Number.isSafeInteger(rec.rawBytes)
    || rec.rawBytes <= 0 || rec.rawBytes > BOOT_BUNDLE_MAX_RAW_BYTES) {
    throw new Error('Invalid boot bundle binding: rawBytes');
  }
  if (typeof rec.gzipBytes !== 'number' || !Number.isSafeInteger(rec.gzipBytes)
    || rec.gzipBytes <= 0 || rec.gzipBytes > BOOT_BUNDLE_MAX_GZIP_BYTES) {
    throw new Error('Invalid boot bundle binding: gzipBytes');
  }
  return Object.freeze({
    version: rec.version,
    canonicalSeed: rec.canonicalSeed,
    solidsDigest: rec.solidsDigest,
    layoutSignature: rec.layoutSignature,
    trafficRouteIdentityDigest: rec.trafficRouteIdentityDigest,
    forecastInputDigest: rec.forecastInputDigest,
    rawBytes: rec.rawBytes,
    rawSha256: rec.rawSha256,
    gzipBytes: rec.gzipBytes,
    gzipSha256: rec.gzipSha256,
  });
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const owned =
    bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
      ? bytes.buffer
      : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const hashBuf = await globalThis.crypto.subtle.digest('SHA-256', owned);
  const arr = new Uint8Array(hashBuf);
  let hex = '';
  for (let i = 0; i < arr.length; i += 1) hex += arr[i]!.toString(16).padStart(2, '0');
  return hex;
}

async function decompressGzip(
  compressed: Uint8Array<ArrayBuffer>,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream unavailable');
  }
  const owned =
    compressed.byteOffset === 0 && compressed.byteLength === compressed.buffer.byteLength
      ? compressed.buffer
      : compressed.buffer.slice(compressed.byteOffset, compressed.byteOffset + compressed.byteLength);
  const stream = new Blob([owned]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel(new Error(`Decompressed boot bundle exceeds ${maxBytes}`));
          throw new Error(`Decompressed boot bundle exceeds ${maxBytes}`);
        }
        chunks.push(value);
      }
    }
  } catch (err) {
    await reader.cancel(err).catch(() => {});
    throw err;
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/** Installs all six decoded startup bundle sections in strict dependency order. */
export function installBootBundlePayload(payload: BootBundlePayload, binding?: BootBundleBinding): void {
  if (binding !== undefined) {
    if (payload.seed !== binding.canonicalSeed) throw new Error('BOOT_BUNDLE_SEED_MISMATCH');
    if (payload.solidsDigest !== binding.solidsDigest) throw new Error('BOOT_BUNDLE_SOLIDS_DIGEST_MISMATCH');
    if (payload.trafficRoute.identityDigest !== binding.trafficRouteIdentityDigest) {
      throw new Error('BOOT_BUNDLE_TRAFFIC_DIGEST_MISMATCH');
    }
    if (payload.forecastFreeHomes.inputDigest !== binding.forecastInputDigest) {
      throw new Error('BOOT_BUNDLE_FORECAST_DIGEST_MISMATCH');
    }
  }
  // 1. Physical solids MUST be installed first; downstream caches verify against solids.digest.
  installCitySolids(payload.seed, payload.solidsBytes, payload.solidsDigest);
  // 1b. Urban mass report (read during city snapshot physical admission and district detail).
  installUrbanMassReport(payload.seed, payload.solidsDigest, payload.urbanMassReport);
  // 2. Traffic webs verify against deriveTrafficCorridorObstacles(seed).ownerDigest.
  installTrafficWebModel(payload.seed, payload.trafficWeb);
  // 3. Traffic route seal & forecast free-car homes verify against ownerDigest + input digests.
  installTrafficRouteSeal(payload.trafficRoute);
  installTrafficForecastFreeHomes(payload.forecastFreeHomes);
  // 4. Artery layout, hologram sites, fixture anchors, and sandbox plan verify against solids.digest.
  installArteryLayout(payload.arteryLayout);
  installCityHologramSites(payload.seed, payload.solidsDigest, payload.hologramSites);
  installLightFixtureAnchors(payload.seed, payload.solidsDigest, payload.fixtureAnchors);
  installSandboxCityPlan(payload.seed, payload.solidsDigest, payload.sandboxCityPlan);
}

/** Validates binding + SHA-256 digests, decompresses, decodes, and installs a boot bundle. */
export async function prepareBootBundle(
  bindingInput: unknown,
  compressed: Uint8Array,
): Promise<BootBundleLoadResult> {
  const t0 = performance.now();
  try {
    const binding = parseBootBundleBinding(bindingInput);
    const ownedCompressed = new Uint8Array(new ArrayBuffer(compressed.byteLength));
    ownedCompressed.set(compressed);
    if (ownedCompressed.byteLength !== binding.gzipBytes) {
      throw new Error(`Gzip byte length mismatch: expected ${binding.gzipBytes}, got ${ownedCompressed.byteLength}`);
    }
    const gzipSha = await sha256Hex(ownedCompressed);
    if (gzipSha !== binding.gzipSha256) {
      throw new Error('Gzip SHA-256 mismatch');
    }

    const tDecomp0 = performance.now();
    const raw = await decompressGzip(ownedCompressed, binding.rawBytes);
    const decompressMs = performance.now() - tDecomp0;
    if (raw.byteLength !== binding.rawBytes) {
      throw new Error(`Raw byte length mismatch: expected ${binding.rawBytes}, got ${raw.byteLength}`);
    }
    const rawSha = await sha256Hex(raw);
    if (rawSha !== binding.rawSha256) {
      throw new Error('Raw SHA-256 mismatch');
    }

    const tDecode0 = performance.now();
    const payload = decodeBootBundle(raw);
    const decodeMs = performance.now() - tDecode0;

    const tInstall0 = performance.now();
    installBootBundlePayload(payload, binding);
    const installMs = performance.now() - tInstall0;

    return {
      mode: 'bundle',
      totalMs: performance.now() - t0,
      decompressMs,
      decodeMs,
      installMs,
      gzipBytes: binding.gzipBytes,
      rawBytes: binding.rawBytes,
    };
  } catch (err: unknown) {
    return {
      mode: 'fallback',
      reason: err instanceof Error ? err.message : String(err),
      totalMs: performance.now() - t0,
    };
  }
}

/** Browser adapter: fetches and installs the versioned startup bundle for seed 424242. */
export async function prepareBrowserBootBundle(): Promise<BootBundleLoadResult> {
  const t0 = performance.now();
  try {
    const bindingUrl = new URL('../data/browser/boot-bundle-424242.binding.json', import.meta.url);
    const gzipUrl = new URL('../data/browser/boot-bundle-424242.bin.gz', import.meta.url);

    const tFetch0 = performance.now();
    const [bindingRes, gzipRes] = await Promise.all([fetch(bindingUrl), fetch(gzipUrl)]);
    if (!bindingRes.ok) {
      return { mode: 'fallback', reason: `binding-fetch-failed:${bindingRes.status}`, totalMs: performance.now() - t0 };
    }
    if (!gzipRes.ok) {
      return { mode: 'fallback', reason: `gzip-fetch-failed:${gzipRes.status}`, totalMs: performance.now() - t0 };
    }
    const [bindingJson, gzipBuf] = await Promise.all([bindingRes.json(), gzipRes.arrayBuffer()]);
    const fetchMs = performance.now() - tFetch0;

    const result = await prepareBootBundle(bindingJson, new Uint8Array(gzipBuf));
    return {
      ...result,
      totalMs: performance.now() - t0,
      fetchMs,
    };
  } catch (err: unknown) {
    return {
      mode: 'fallback',
      reason: err instanceof Error ? err.message : String(err),
      totalMs: performance.now() - t0,
    };
  }
}
