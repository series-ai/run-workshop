import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface MetaAssertion { readonly line: number; readonly matcher: string; readonly name: string; readonly status: 'SAFE' | 'DEGENERATE-RISK'; readonly companions: readonly { readonly name: string }[]; }
interface MetaReport { readonly assertions: readonly MetaAssertion[]; readonly failures: readonly MetaAssertion[]; readonly runtimeTests: readonly { readonly name: string }[]; readonly expectedFailures: readonly { readonly blocker: string | null }[]; }
const scanner: { scanSource(text: string, filename?: string): MetaReport; scanFiles(directory: string): MetaReport & { readonly files: number } } = createRequire(import.meta.url)('../tools/render-evidence/lab-meta.cjs');

describe('lab relational assertion discovery', () => {
  it.each([
    'expect(draws).toBeLessThanOrEqual(32);',
    'expect(hull + impostor).toBe(1 - fade);',
    'expect(current).toBeGreaterThanOrEqual(previous);',
    'expect(errors).toEqual([]);',
    'expect(overlaps).toBe(0);',
    'expect(roadRead).toBe(false);',
    'expect(scene).toMatchObject({ draws: 0 });',
    'expect(scene).toBeNull();',
    'expect(scene).not.toBeNull();',
    'expect(scene).toBeUndefined();',
    'expect(scene).not.toBeUndefined();',
    'expect(scene).toBeFalsy();',
    'expect(scene).not.toBeFalsy();',
    'expect(scene).toBeTruthy();',
    'expect(scene).not.toBeTruthy();',
  ])('rejects a new assertion without a regime: %s', assertion => {
    const result = scanner.scanSource(`it('new guard', () => { ${assertion} });`);
    expect(result.assertions.length, 'The scanner must find the new guard').toBe(1);
    expect(result.failures.length, 'The scanner must reject the new guard').toBe(1);
    expect(result.failures[0]!.status).toBe('DEGENERATE-RISK');
  });

  it('names the actual population companion and rejects its removal', () => {
    const companion = "expect(resolvedCars, 'visible population').toBeGreaterThanOrEqual(12);";
    const text = `it('draw budget', () => { expect(draws).toBeLessThanOrEqual(32); ${companion} });`;
    const paired = scanner.scanSource(text);
    expect(paired.assertions.length).toBe(2);
    expect(paired.failures).toEqual([]);
    expect(paired.assertions[0]!.companions.map(row => row.name)).toEqual(['visible population']);
    expect(scanner.scanSource(text.replace(companion, '')).failures.length).toBe(1);
  });

  it('traces a called local helper but rejects an unused helper', () => {
    const text = `function population() { expect(cars, 'resolved cars').toBeGreaterThan(0); } it('budget', () => { expect(draws).toBeLessThanOrEqual(32); population(); });`;
    expect(scanner.scanSource(text).assertions.length).toBe(2);
    expect(scanner.scanSource(text).failures).toEqual([]);
    expect(scanner.scanSource(text.replace('population();', '')).failures.length).toBe(1);
  });

  it('does not borrow a companion from another test', () => {
    const text = `it('present', () => { expect(cars).toBeGreaterThan(0); }); it('budget', () => { expect(draws).toBeLessThanOrEqual(32); });`;
    const result = scanner.scanSource(text);
    expect(result.assertions.length).toBe(2);
    expect(result.failures.length).toBe(1);
    expect(result.failures[0]!.matcher).toBe('toBeLessThanOrEqual');
  });

  it('accepts a fixed nonempty oracle but rejects common empty agreement', () => {
    expect(scanner.scanSource("it('oracle', () => { expect(ids).toEqual(['tower-1']); });").assertions.length).toBe(1);
    expect(scanner.scanSource("it('oracle', () => { expect(ids).toEqual(['tower-1']); });").failures).toEqual([]);
    expect(scanner.scanSource("it('agreement', () => { expect(actual).toEqual(expected); });").failures.length).toBe(1);
  });

  it('rejects a sum even when its nonzero expected value is fixed', () => {
    const result = scanner.scanSource("it('shares', () => { expect(hull + impostor).toBe(1); });");
    expect(result.assertions.length).toBe(1);
    expect(result.failures.length).toBe(1);
    expect(scanner.scanSource("it('shares', () => { const total = hull + impostor; expect(total).toBe(1); });").failures.length).toBe(1);
  });

  it('requires an executed imported runtime factory for a state case', () => {
    const imported = "import { createSkyriverTraffic } from '../src/render/traffic';";
    const called = "it('state case', () => { const traffic = createSkyriverTraffic({ seed: 42 }); expect(traffic.objects.length).toBeGreaterThan(0); });";
    expect(scanner.scanSource(imported + called).runtimeTests.length).toBe(1);
    expect(scanner.scanSource(called).runtimeTests.length).toBe(0);
    expect(scanner.scanSource(imported + "function unused() { createSkyriverTraffic({ seed: 42 }); } it('pure', () => { expect(a).toBe(1); });").runtimeTests.length).toBe(0);
  });

  it('validates a named runtime pairing and rejects its missing target or floor', () => {
    const directory = mkdtempSync(join(tmpdir(), 'skyriver-lab-meta-'));
    const runtime = '// @lab-runtime state.test.ts#observes traffic\n';
    const companion = '// @lab-companion state.test.ts#observes traffic\n';
    const pure = runtime + "import { curve } from '../src/render/traffic';\n" + companion + "it('curve', () => { expect(curve(a)).toBeLessThanOrEqual(1); });";
    const state = "import { createSkyriverTraffic } from '../src/render/traffic'; it('observes traffic', () => { const traffic = createSkyriverTraffic({ seed: 42 }); expect(traffic.objects.length, 'uploaded population').toBeGreaterThan(0); });";
    try {
      writeFileSync(join(directory, 'pure.test.ts'), pure);
      writeFileSync(join(directory, 'state.test.ts'), state);
      const report = scanner.scanFiles(directory) as ReturnType<typeof scanner.scanFiles> & { readonly pairingFailures: readonly unknown[] };
      expect(report.assertions.length).toBe(2);
      expect(report.failures).toEqual([]);
      expect(report.pairingFailures).toEqual([]);
      writeFileSync(join(directory, 'pure.test.ts'), pure.replace(companion, ''));
      expect(scanner.scanFiles(directory).failures.length, 'A file runtime tag must not clear relational assertions').toBe(1);
      writeFileSync(join(directory, 'pure.test.ts'), pure.replace('../src/render/traffic', '../src/ui/hud'));
      expect((scanner.scanFiles(directory) as typeof report).pairingFailures.length, 'An unrelated runtime case must not satisfy the product path').toBeGreaterThan(0);
      writeFileSync(join(directory, 'pure.test.ts'), pure);
      writeFileSync(join(directory, 'state.test.ts'), state.replace("expect(traffic.objects.length, 'uploaded population').toBeGreaterThan(0);", ''));
      expect((scanner.scanFiles(directory) as typeof report).pairingFailures.length).toBeGreaterThan(0);
      rmSync(join(directory, 'state.test.ts'));
      expect((scanner.scanFiles(directory) as typeof report).pairingFailures.length).toBeGreaterThan(0);
    } finally { rmSync(directory, { recursive: true, force: true }); }
  });

  it('records an expected failure with its owner and rejects an untracked case', () => {
    const body = "it.fails('known fault', () => { expect(hull).toBeGreaterThan(0); });";
    const tracked = scanner.scanSource('// LAB-BLOCKED: missing hull; thr_test123 owns the fix.\n' + body);
    expect(tracked.expectedFailures.length).toBe(1);
    expect(tracked.expectedFailures[0]!.blocker).toBe('thr_test123');
    expect(scanner.scanSource(body).expectedFailures[0]!.blocker).toBe(null);
  });
});

describe('lab standing law', () => {
  it('pairs every discovered relation with an observed regime', () => {
    const report = scanner.scanFiles(fileURLToPath(new URL('.', import.meta.url))) as ReturnType<typeof scanner.scanFiles> & { readonly pairingFailures: readonly { readonly filename: string; readonly reason: string }[] };
    expect(report.assertions.length, 'The scanner must inspect the complete lab').toBeGreaterThan(3000);
    expect(report.failures, report.failures.map(row => `${row.line}: ${row.name}`).join('\n')).toEqual([]);
    expect(report.pairingFailures, JSON.stringify(report.pairingFailures)).toEqual([]);
  });
});
