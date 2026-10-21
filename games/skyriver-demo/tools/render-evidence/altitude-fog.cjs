#!/usr/bin/env node
'use strict';

/**
 * @file tools/render-evidence/altitude-fog.cjs
 *
 * Runs the altitude fog pop detector against SkyriverVolumeFogPass.
 * Records baseline pop evidence and emits report artifacts.
 */

const fs = require('node:fs');
const path = require('node:path');
const { captureAltitudeFog, POP_SIGNAL_BOUND, HOLD_DRIFT_BOUND } = require('../../tests/support/altitude-fog-capture.cjs');

function parseArgs(argv) {
  const options = {
    outDir: 'scratch/altitude-fog/before-final',
    tiers: ['high', 'medium'],
    stepM: 1,
    altitudeStart: 100,
    altitudeEnd: 2000,
    holdFrames: 120,
    warmupFrames: 120,
    holdAltitude: 500,
    mutation: 'none',
    recordRed: false,
  };

  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      options.outDir = argv[i + 1];
      i += 1;
    } else if (arg === '--tiers' && argv[i + 1]) {
      options.tiers = argv[i + 1].split(',').map(s => s.trim().toLowerCase());
      i += 1;
    } else if (arg === '--step' && argv[i + 1]) {
      options.stepM = Number(argv[i + 1]);
      i += 1;
    } else if (arg === '--mutation' && argv[i + 1]) {
      options.mutation = argv[i + 1].trim().toLowerCase();
      i += 1;
    } else if (arg === '--record-red') {
      options.recordRed = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: node tools/render-evidence/altitude-fog.cjs [options]');
      console.log('Options:');
      console.log('  --out <dir>          Output directory (default: scratch/altitude-fog/before-final)');
      console.log('  --tiers <list>       Comma-separated tiers (default: high,medium)');
      console.log('  --step <m>           Step distance in metres (default: 1)');
      console.log('  --mutation <mode>    Mutation: none|temporal-phase|screen-noise|cone-noise|zero-fog (default: none)');
      console.log('  --record-red         Exit code 0 on RED baseline for recording data');
      process.exit(0);
    } else {
      throw new Error(`UNKNOWN_ARGUMENT:${arg}`);
    }
  }

  const allowedTiers = ['high', 'medium'];
  for (const t of options.tiers) {
    if (!allowedTiers.includes(t)) {
      throw new Error(`INVALID_TIER:${t}. Allowed: high, medium`);
    }
  }

  return options;
}

function printSectionHeader(title) {
  console.log('\n' + '='.repeat(78));
  console.log(` ${title}`);
  console.log('='.repeat(78));
}

function formatNum(value, dec = 6) {
  return Number(value).toFixed(dec);
}

async function main() {
  const options = parseArgs(process.argv);

  printSectionHeader('ALTITUDE FOG POP DETECTOR');
  console.log('Target pass: SkyriverVolumeFogPass (shipped shaders bundled from checkout)');
  console.log(`Physical resolution: 63x63 (odd volume sizes: high 31x31, medium 15x15)`);
  console.log(`Tiers to test: ${options.tiers.join(', ')}`);
  console.log(`Altitude range: ${options.altitudeStart}m to ${options.altitudeEnd}m at ${options.stepM}m/frame`);
  console.log(`Pop signal bound: ${POP_SIGNAL_BOUND} linear units per frame`);
  console.log(`Hold drift bound: ${HOLD_DRIFT_BOUND} linear units after warmup`);
  console.log(`Mutation mode: ${options.mutation}`);
  console.log(`Record red mode: ${options.recordRed}`);
  console.log(`Output directory: ${options.outDir}`);

  const startTime = Date.now();
  const report = await captureAltitudeFog(options);
  const elapsedS = ((Date.now() - startTime) / 1000).toFixed(2);

  printSectionHeader('PROVENANCE AND SYSTEM BINDINGS');
  console.log(`Source Manifest Digest:           ${report.sourceManifestDigest}`);
  console.log(`Shader Fingerprint:               ${report.sourceShaderSha256.fingerprint}`);
  console.log(`Original Raymarch Fragment Hash:  ${report.sourceShaderSha256.originalRaymarchFragment}`);
  console.log(`Executed Raymarch Fragment Hash:  ${report.sourceShaderSha256.executedRaymarchFragment}`);
  console.log(`Mutation Mode:                   ${report.mutationMode}`);
  console.log(`Blue Noise Tile Hash:             ${report.noiseSha256}`);
  console.log(`Distinct Signal Samples:          ${report.spatialSignalDistinctSamples}`);
  console.log(`Helper Scripts Hashes:            ${JSON.stringify(report.helperSha256)}`);
  console.log(`Execution Elapsed Time:           ${elapsedS}s`);

  printSectionHeader('POSITIVE LITERAL FLOORS AND COMPANIONS');
  const comp = report.companions;
  console.log(`[${comp.populationFloorPassed ? 'PASS' : 'FAIL'}] Population Floor: ${report.results[options.tiers[0]].ascent.totalFrames} frames (floor: >=1900)`);
  console.log(`[${comp.travelFloorPassed ? 'PASS' : 'FAIL'}] Travel Floor: ${options.altitudeEnd - options.altitudeStart}m elevation change (floor: >=1900m)`);
  console.log(`[${comp.signalFloorPassed ? 'PASS' : 'FAIL'}] Signal Floor: Mean S luma = ${formatNum(report.results[options.tiers[0]].ascent.meanScatterLuma)}, absorption = ${formatNum(report.results[options.tiers[0]].ascent.meanAbsorption)}`);
  console.log(`[${comp.tileCrossingsFloorPassed ? 'PASS' : 'FAIL'}] Tile Crossings Floor: ${report.results[options.tiers[0]].screenAscent.tileCrossings} crossings (floor: >=10)`);
  console.log(`[${comp.spatialSignalFloorPassed ? 'PASS' : 'FAIL'}] Spatial Signal Floor: ${report.spatialSignalDistinctSamples} samples (floor: >=50)`);
  console.log(`[${comp.depthFloorPassed ? 'PASS' : 'FAIL'}] Depth Raster Floor: Actual depth between 0 and 1`);
  console.log(`[${comp.finiteValuesFloorPassed ? 'PASS' : 'FAIL'}] Finite Values Floor: All S, T values finite`);

  printSectionHeader('ASSAY RESULTS BY TIER');

  for (const tierId of report.tiers) {
    const data = report.results[tierId];
    console.log(`\n--- TIER: ${tierId.toUpperCase()} (${data.steps} Steps, Volume: ${data.volumeSize.join('x')}) ---`);

    console.log('\nLocked Ascent Sweep (100m -> 2000m, 1m/frame):');
    console.log(`  Frames:                 ${data.ascent.totalFrames}`);
    console.log(`  Max Signal Delta:       ${formatNum(data.ascent.maxSignalDelta)} (bound: ${POP_SIGNAL_BOUND})`);
    console.log(`  P95 Signal Delta:       ${formatNum(data.ascent.p95SignalDelta)}`);
    console.log(`  Max S RGB Delta:        ${formatNum(data.ascent.maxSRgbDelta)}`);
    console.log(`  Max Absorption Delta:   ${formatNum(data.ascent.maxAbsorptionDelta)}`);
    console.log(`  Pop Count (>0.005):     ${data.ascent.popCount} / ${data.ascent.totalFrames - 1}`);
    console.log(`  Status:                 ${data.ascent.popCount > 0 ? 'RED (FAIL)' : 'GREEN (PASS)'}`);

    console.log('\nLocked Descent Sweep (2000m -> 100m, 1m/frame):');
    console.log(`  Frames:                 ${data.descent.totalFrames}`);
    console.log(`  Max Signal Delta:       ${formatNum(data.descent.maxSignalDelta)} (bound: ${POP_SIGNAL_BOUND})`);
    console.log(`  P95 Signal Delta:       ${formatNum(data.descent.p95SignalDelta)}`);
    console.log(`  Max S RGB Delta:        ${formatNum(data.descent.maxSRgbDelta)}`);
    console.log(`  Max Absorption Delta:   ${formatNum(data.descent.maxAbsorptionDelta)}`);
    console.log(`  Pop Count (>0.005):     ${data.descent.popCount} / ${data.descent.totalFrames - 1}`);
    console.log(`  Status:                 ${data.descent.popCount > 0 ? 'RED (FAIL)' : 'GREEN (PASS)'}`);

    console.log('\nScreen Ascent Sweep (Fixed Orientation, Target [0, 1100, -3000]):');
    console.log(`  Frames:                 ${data.screenAscent.totalFrames}`);
    console.log(`  Tile Crossings:         ${data.screenAscent.tileCrossings}`);
    console.log(`  Max Signal Delta:       ${formatNum(data.screenAscent.maxSignalDelta)} (bound: ${POP_SIGNAL_BOUND})`);
    console.log(`  P95 Signal Delta:       ${formatNum(data.screenAscent.p95SignalDelta)}`);
    console.log(`  Max S RGB Delta:        ${formatNum(data.screenAscent.maxSRgbDelta)}`);
    console.log(`  Max Absorption Delta:   ${formatNum(data.screenAscent.maxAbsorptionDelta)}`);
    console.log(`  Pop Count (>0.005):     ${data.screenAscent.popCount} / ${data.screenAscent.totalFrames - 1}`);
    console.log(`  Status:                 ${data.screenAscent.popCount > 0 ? 'RED (FAIL)' : 'GREEN (PASS)'}`);

    console.log('\nScreen Descent Sweep:');
    console.log(`  Frames:                 ${data.screenDescent.totalFrames}`);
    console.log(`  Tile Crossings:         ${data.screenDescent.tileCrossings}`);
    console.log(`  Max Signal Delta:       ${formatNum(data.screenDescent.maxSignalDelta)} (bound: ${POP_SIGNAL_BOUND})`);
    console.log(`  P95 Signal Delta:       ${formatNum(data.screenDescent.p95SignalDelta)}`);
    console.log(`  Pop Count (>0.005):     ${data.screenDescent.popCount} / ${data.screenDescent.totalFrames - 1}`);
    console.log(`  Status:                 ${data.screenDescent.popCount > 0 ? 'RED (FAIL)' : 'GREEN (PASS)'}`);

    console.log('\nFrozen-Phase Diagnostic Sweep (Phase Pinned to 0):');
    console.log(`  Frames:                 ${data.frozen.totalFrames}`);
    console.log(`  Max Signal Delta:       ${formatNum(data.frozen.maxSignalDelta)}`);
    console.log(`  P95 Signal Delta:       ${formatNum(data.frozen.p95SignalDelta)}`);
    console.log(`  Pop Count (>0.005):     ${data.frozen.popCount}`);
    console.log(`  Status:                 ${data.frozen.popCount > 0 ? 'RED (FAIL)' : 'CLEAN (PASS)'}`);

    console.log('\nMeasured Static Altitude Hold Control (500m Altitude, Post-Warmup):');
    console.log(`  Measured Frames:        ${data.hold.totalHoldFrames}`);
    console.log(`  Max S Drift:            ${formatNum(data.hold.maxDriftS)}`);
    console.log(`  Max Absorption Drift:   ${formatNum(data.hold.maxDriftA)}`);
    console.log(`  Max Signal Drift:       ${formatNum(data.hold.maxDriftSignal)} (bound: ${HOLD_DRIFT_BOUND})`);
    console.log(`  Hold Drift Status:      ${data.hold.passedBound ? 'GREEN (PASS)' : 'DRIFTING (FAIL)'}`);
  }

  printSectionHeader('VERDICT AND SUMMARY');
  console.log(`Overall Verdict: ${report.verdict}`);

  printSectionHeader('GENERATED ARTIFACTS');
  const resolvedOut = path.resolve(options.outDir);
  console.log(`HTML Report:   ${path.join(resolvedOut, 'report.html')}`);
  console.log(`JSON Data:     ${path.join(resolvedOut, 'report.json')}`);
  for (const tierId of report.tiers) {
    console.log(`Diff Strip:    ${path.join(resolvedOut, `diff-strip-${tierId}.png`)}`);
  }
  printSectionHeader('EXECUTION COMPLETED');

  if (!report.overallPass && !options.recordRed) {
    process.exit(1);
  }

  process.exit(0);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Execution failed:', err);
    process.exit(1);
  });
}

module.exports = { main };
