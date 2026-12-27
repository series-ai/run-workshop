/**
 * @file bootBundle.test.ts — integrity, tamper-rejection, and bit-exact parity tests for the
 * precomputed startup bundle (`src/data/browser/boot-bundle-424242.bin.gz`).
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  BOOT_BUNDLE_SCHEMA_VERSION,
  decodeBootBundle,
  encodeBootBundle,
  type BootBundleBinding,
  type BootBundlePayload,
} from '../src/render/bootBundleCodec';
import { parseBootBundleBinding, prepareBootBundle } from '../src/render/bootBundleLoader';
import { packPhysicalAuthorityBytes, unpackPhysicalAuthorityBytes } from '../src/world/authorityBytes';
import { deriveCitySolids, installCitySolids } from '../src/world/solids';
import { deriveCityLayout, presentCityLayout } from '../src/sim/derive';
import { cityLayoutAuthoritySignature } from '../src/render/citySnapshotCodec';
import { deriveUrbanMassReport } from '../src/world/urbanMasses';
import { deriveArteryLayout } from '../src/world/arteryLayout';
import { deriveCityHologramSites } from '../src/render/cityHologramSites';
import { deriveLightFixtureAnchors } from '../src/render/lightFixtures';
import { deriveSandboxCityPlan } from '../src/render/sandboxCity';
import { trafficWebModel } from '../src/render/trafficWebs';
import { deriveTrafficForecastFreeHomesSeal } from '../src/world/trafficForecast';

const SEED = 424242;

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

describe('precomputed boot bundle integrity and parity', () => {
  let binding: BootBundleBinding;
  let gzipBytes: Uint8Array;
  let rawBytes: Uint8Array;
  let decoded: BootBundlePayload;

  beforeAll(() => {
    const bindingText = readFileSync(
      new URL('../src/data/browser/boot-bundle-424242.binding.json', import.meta.url),
      'utf8',
    );
    binding = parseBootBundleBinding(JSON.parse(bindingText));
    gzipBytes = new Uint8Array(
      readFileSync(new URL('../src/data/browser/boot-bundle-424242.bin.gz', import.meta.url)),
    );
    rawBytes = new Uint8Array(gunzipSync(gzipBytes));
    decoded = decodeBootBundle(rawBytes);
  });

  it('matches committed binding hashes, lengths, and schema version', () => {
    expect(binding.version).toBe(BOOT_BUNDLE_SCHEMA_VERSION);
    expect(binding.canonicalSeed).toBe(SEED);
    expect(gzipBytes.byteLength).toBe(binding.gzipBytes);
    expect(sha256Hex(gzipBytes)).toBe(binding.gzipSha256);
    expect(rawBytes.byteLength).toBe(binding.rawBytes);
    expect(sha256Hex(rawBytes)).toBe(binding.rawSha256);
  });

  it('round-trips byte-for-byte through encodeBootBundle -> decodeBootBundle', () => {
    const reencoded = encodeBootBundle(decoded);
    expect(reencoded.byteLength).toBe(rawBytes.byteLength);
    expect(sha256Hex(reencoded)).toBe(binding.rawSha256);
  });

  it('matches live physical solids, layout signature, and urban masses bit-for-bit', () => {
    const liveSolids = deriveCitySolids(SEED);
    expect(decoded.solidsDigest).toBe(liveSolids.digest);
    expect(binding.solidsDigest).toBe(liveSolids.digest);

    const unpacked = unpackPhysicalAuthorityBytes(decoded.solidsBytes);
    expect(unpacked.length).toBe(liveSolids.components.length);
    expect(unpacked).toStrictEqual(liveSolids.components);
    expect(packPhysicalAuthorityBytes(unpacked)).toStrictEqual(decoded.solidsBytes);

    const layout = presentCityLayout(deriveCityLayout(SEED));
    expect(cityLayoutAuthoritySignature(layout)).toBe(binding.layoutSignature);

    const liveUrban = deriveUrbanMassReport(SEED);
    expect(decoded.urbanMassReport.masses.length).toBe(liveUrban.masses.length);
    expect(decoded.urbanMassReport.buildings.length).toBe(liveUrban.buildings.length);
    expect(decoded.urbanMassReport.kept).toStrictEqual(liveUrban.kept);
    expect(decoded.urbanMassReport.rejected).toStrictEqual(liveUrban.rejected);
  });

  it('matches live traffic web model, artery layout, hologram sites, and forecast free homes', () => {
    const liveWeb = trafficWebModel(SEED);
    expect(decoded.trafficWeb.curveCount).toBe(liveWeb.curveCount);
    expect(decoded.trafficWeb.ownerDigest).toBe(liveWeb.ownerDigest);
    expect(decoded.trafficWeb.slotCurves).toStrictEqual(liveWeb.slotCurves);
    expect(decoded.trafficWeb.slotPhases).toStrictEqual(liveWeb.slotPhases);

    const liveArtery = deriveArteryLayout(SEED);
    expect(decoded.arteryLayout.arteries.length).toBe(liveArtery.arteries.length);
    expect(decoded.arteryLayout.totalLengthM).toBe(liveArtery.totalLengthM);
    expect(decoded.arteryLayout.totalUsableM).toBe(liveArtery.totalUsableM);

    const layout = presentCityLayout(deriveCityLayout(SEED));
    const liveHolograms = deriveCityHologramSites(layout);
    expect(decoded.hologramSites.length).toBe(liveHolograms.length);
    for (let i = 0; i < liveHolograms.length; i += 1) {
      expect(decoded.hologramSites[i]!.id).toBe(liveHolograms[i]!.id);
      expect(decoded.hologramSites[i]!.supportId).toBe(liveHolograms[i]!.supportId);
      expect(decoded.hologramSites[i]!.matrix).toStrictEqual(liveHolograms[i]!.matrix);
      expect(decoded.hologramSites[i]!.bounds.radius).toBe(liveHolograms[i]!.bounds.radius);
    }

    const liveFixtures = deriveLightFixtureAnchors(layout);
    expect(decoded.fixtureAnchors.length).toBe(liveFixtures.length);
    for (let i = 0; i < liveFixtures.length; i += 1) {
      expect(decoded.fixtureAnchors[i]!.slot).toBe(liveFixtures[i]!.slot);
      expect(decoded.fixtureAnchors[i]!.type).toBe(liveFixtures[i]!.type);
      expect(decoded.fixtureAnchors[i]!.supportId).toBe(liveFixtures[i]!.supportId);
      expect(decoded.fixtureAnchors[i]!.lens.toArray()).toStrictEqual(liveFixtures[i]!.lens.toArray());
      expect(decoded.fixtureAnchors[i]!.root.toArray()).toStrictEqual(liveFixtures[i]!.root.toArray());
    }

    const liveSandbox = deriveSandboxCityPlan(layout);
    expect(decoded.sandboxCityPlan.counts).toStrictEqual(liveSandbox.counts);
    expect(decoded.sandboxCityPlan.landingPads).toStrictEqual(liveSandbox.landingPads);
    expect(decoded.sandboxCityPlan.skyGates).toStrictEqual(liveSandbox.skyGates);

    const liveForecast = deriveTrafficForecastFreeHomesSeal(SEED);
    expect(decoded.forecastFreeHomes.inputDigest).toBe(liveForecast.inputDigest);
    expect(decoded.forecastFreeHomes.homeX).toStrictEqual(liveForecast.homeX);
    expect(decoded.forecastFreeHomes.homeY).toStrictEqual(liveForecast.homeY);
  });

  it('rejects tampered gzip bytes, binding digests, or truncated solids cleanly', async () => {
    const mutated = new Uint8Array(gzipBytes);
    mutated[mutated.length - 1] = mutated[mutated.length - 1]! ^ 0xff;
    const result = await prepareBootBundle(binding, mutated);
    expect(result.mode).toBe('fallback');
    expect(result.reason).toMatch(/SHA-256/i);

    const badBinding = { ...binding, gzipSha256: '0'.repeat(64) };
    const badResult = await prepareBootBundle(badBinding, gzipBytes);
    expect(badResult.mode).toBe('fallback');

    expect(() => installCitySolids(SEED, decoded.solidsBytes, '0'.repeat(16))).toThrow(
      /SKYRIVER_SOLIDS_DIGEST_MISMATCH/,
    );
    expect(() => unpackPhysicalAuthorityBytes(decoded.solidsBytes.subarray(0, 64))).toThrow(
      /SKYRIVER_AUTHORITY_UNPACK_LENGTH/,
    );
  });
});
