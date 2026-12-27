#!/usr/bin/env node
'use strict';

/**
 * Generates (or checks) the versioned precomputed startup bundle for Skyriver seed 424242.
 *
 * Usage:
 *   node tools/generate-boot-bundle.cjs --out src/data/browser
 *   node tools/generate-boot-bundle.cjs --out src/data/browser --check
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const CANONICAL_SEED = 424242;

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function fail(msg) {
  throw new Error(`GENERATE_BOOT_BUNDLE:${msg}`);
}

function parseArgs(argv) {
  const options = {
    out: path.resolve(__dirname, '../src/data/browser'),
    project: path.resolve(__dirname, '..'),
    check: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') {
      options.out = path.resolve(argv[++i]);
    } else if (arg === '--project') {
      options.project = path.resolve(argv[++i]);
    } else if (arg === '--check') {
      options.check = true;
    } else {
      fail(`unknown-arg:${arg}`);
    }
  }
  return options;
}

async function buildBundlePayload(projectDir) {
  const esbuild = require(path.join(projectDir, 'node_modules/esbuild'));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skyriver-boot-bundle-'));
  const bundlePath = path.join(tempDir, 'derive.cjs');

  const entryCode = [
    `import { deriveCityLayout, presentCityLayout } from './src/sim/derive';`,
    `import { deriveCitySolids } from './src/world/solids';`,
    `import { packPhysicalAuthorityBytes } from './src/world/authorityBytes';`,
    `import { cityLayoutAuthoritySignature } from './src/render/citySnapshotCodec';`,
    `import { trafficWebModel, packTrafficWebModel, TRAFFIC_WEB_SOURCE_COUNT } from './src/render/trafficWebs';`,
    `import { deriveTrafficRouteSealForBuild, TRAFFIC_QUALITY_TIERS } from './src/render/traffic';`,
    `import { deriveTrafficForecastFreeHomesSeal, TRAFFIC_FORECAST_CPU_COUNT } from './src/world/trafficForecast';`,
    `import { deriveArteryLayout, packArteryLayout } from './src/world/arteryLayout';`,
    `import { deriveUrbanMassReport } from './src/world/urbanMasses';`,
    `import { deriveCityHologramSites } from './src/render/cityHologramSites';`,
    `import { deriveLightFixtureAnchors } from './src/render/lightFixtures';`,
    `import { deriveSandboxCityPlan } from './src/render/sandboxCity';`,
    `import { encodeBootBundle, BOOT_BUNDLE_SCHEMA_VERSION } from './src/render/bootBundleCodec';`,
    `import { SkyriverQualityTier } from './src/render/scene';`,
    `export function deriveAll(seed: number) {`,
    `  const t0 = performance.now();`,
    `  const solids = deriveCitySolids(seed);`,
    `  const layout = presentCityLayout(deriveCityLayout(seed));`,
    `  const layoutSignature = cityLayoutAuthoritySignature(layout);`,
    `  const solidsBytes = packPhysicalAuthorityBytes(solids.components);`,
    `  const webModel = trafficWebModel(seed);`,
    `  const trafficWeb = packTrafficWebModel(webModel);`,
    `  const topQuality = TRAFFIC_QUALITY_TIERS[SkyriverQualityTier.High];`,
    `  const trafficRoute = deriveTrafficRouteSealForBuild({`,
    `    seed,`,
    `    quality: topQuality,`,
    `    maxCarCount: topQuality.carCount,`,
    `    maxThrusterBudget: topQuality.thrusterBudget,`,
    `    maxImpostors: topQuality.impostors,`,
    `    cityWebCount: TRAFFIC_WEB_SOURCE_COUNT,`,
    `  });`,
    `  const forecastFreeHomes = deriveTrafficForecastFreeHomesSeal(seed, TRAFFIC_FORECAST_CPU_COUNT);`,
    `  const arteryLayoutRaw = deriveArteryLayout(seed);`,
    `  const arteryLayout = packArteryLayout(arteryLayoutRaw);`,
    `  const urbanMassReport = deriveUrbanMassReport(seed);`,
    `  const hologramSites = deriveCityHologramSites(layout);`,
    `  const fixtureAnchors = deriveLightFixtureAnchors(layout);`,
    `  const sandboxCityPlan = deriveSandboxCityPlan(layout);`,
    `  const rawBytes = encodeBootBundle({`,
    `    seed,`,
    `    solidsDigest: solids.digest,`,
    `    solidsBytes,`,
    `    trafficWeb,`,
    `    trafficRoute,`,
    `    forecastFreeHomes,`,
    `    arteryLayout,`,
    `    hologramSites,`,
    `    fixtureAnchors,`,
    `    sandboxCityPlan,`,
    `    urbanMassReport,`,
    `  });`,
    `  return {`,
    `    version: BOOT_BUNDLE_SCHEMA_VERSION,`,
    `    seed,`,
    `    solidsDigest: solids.digest,`,
    `    layoutSignature,`,
    `    trafficRouteIdentityDigest: trafficRoute.identityDigest,`,
    `    forecastInputDigest: forecastFreeHomes.inputDigest,`,
    `    rawBytes,`,
    `    deriveMs: performance.now() - t0,`,
    `  };`,
    `}`,
  ].join('\n');

  try {
    await esbuild.build({
      stdin: {
        contents: entryCode,
        resolveDir: projectDir,
        sourcefile: 'derive-boot-bundle.ts',
        loader: 'ts',
      },
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      outfile: bundlePath,
      logLevel: 'silent',
      nodePaths: [path.join(projectDir, 'node_modules')],
    });
    const api = require(bundlePath);
    return api.deriveAll(CANONICAL_SEED);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function run() {
  const options = parseArgs(process.argv.slice(2));
  const derived = await buildBundlePayload(options.project);
  const rawBuf = Buffer.from(derived.rawBytes.buffer, derived.rawBytes.byteOffset, derived.rawBytes.byteLength);
  const gzipBuf = zlib.gzipSync(rawBuf, { level: 9, mtime: 0 });

  const binding = {
    version: derived.version,
    canonicalSeed: derived.seed,
    solidsDigest: derived.solidsDigest,
    layoutSignature: derived.layoutSignature,
    trafficRouteIdentityDigest: derived.trafficRouteIdentityDigest,
    forecastInputDigest: derived.forecastInputDigest,
    rawBytes: rawBuf.byteLength,
    rawSha256: sha256(rawBuf),
    gzipBytes: gzipBuf.byteLength,
    gzipSha256: sha256(gzipBuf),
  };

  const bindingPath = path.join(options.out, `boot-bundle-${CANONICAL_SEED}.binding.json`);
  const gzipPath = path.join(options.out, `boot-bundle-${CANONICAL_SEED}.bin.gz`);

  if (options.check) {
    if (!fs.existsSync(bindingPath)) fail(`missing-binding:${bindingPath}`);
    if (!fs.existsSync(gzipPath)) fail(`missing-gzip:${gzipPath}`);
    const committedBinding = JSON.parse(fs.readFileSync(bindingPath, 'utf8'));
    const committedGzip = fs.readFileSync(gzipPath);
    if (JSON.stringify(committedBinding) !== JSON.stringify(binding)) {
      fail('binding-mismatch');
    }
    if (!committedGzip.equals(gzipBuf)) {
      fail('gzip-bytes-mismatch');
    }
    console.log(JSON.stringify({ status: 'ok', checked: true, ...binding, deriveMs: Math.round(derived.deriveMs) }, null, 2));
    return;
  }

  fs.mkdirSync(options.out, { recursive: true });
  fs.writeFileSync(gzipPath, gzipBuf);
  fs.writeFileSync(bindingPath, `${JSON.stringify(binding, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify({ status: 'written', gzipPath, bindingPath, ...binding, deriveMs: Math.round(derived.deriveMs) }, null, 2));
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
