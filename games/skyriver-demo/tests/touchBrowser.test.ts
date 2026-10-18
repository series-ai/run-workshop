import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface Sample {
  readonly input: { readonly yawRate: number; readonly pitchRate: number; readonly boost: boolean };
  readonly touch: { readonly lookYaw: number; readonly lookPitch: number } | null;
}
interface Help { readonly preset: string; readonly touch: string; readonly coarse: boolean; readonly mode: number; readonly fit: { readonly width: number; readonly clientWidth: number; readonly scrollWidth: number } }
interface TouchProof {
  readonly pass: boolean;
  readonly failure?: string;
  readonly errors: readonly string[];
  readonly modes: { readonly free: Help; readonly coarseAuto: Help; readonly desktopFree: Help; readonly autopilotHold: { readonly held: { readonly mode: number; readonly input: Sample['input'] }; readonly released: { readonly mode: number; readonly input: Sample['input'] } } };
  readonly images: readonly unknown[];
  readonly result: {
    readonly frames: number;
    readonly failures: readonly { readonly name: string }[];
    readonly neutral: { readonly beforeTap: Sample; readonly tapDown: Sample; readonly tapReleased: Sample; readonly lowHeld: Sample; readonly lowReleased: Sample; readonly hudHeld: Sample; readonly hudReleased: Sample; readonly heldTicks: number; readonly button: { readonly width: number; readonly height: number } };
    readonly curve: { readonly dead: Sample; readonly fine: Sample; readonly full: Sample; readonly released: Sample; readonly rested: Sample; readonly expectedFine: number };
    readonly camera: { readonly held: Sample; readonly magnitude: number; readonly cameraQuaternionDelta: number; readonly flightYawDelta: number; readonly flightPitchDelta: number };
    readonly renderReturn: { readonly samples: readonly (Sample & { readonly renderedMagnitude: number })[] };
    readonly settle: { readonly heldMagnitude: number; readonly samples: readonly (Sample & { readonly frame: number; readonly magnitude: number })[] };
    readonly transition: { readonly lowHeldNeutral: Sample; readonly two: Sample; readonly third: Sample; readonly rebased: Sample; readonly backToOne: Sample; readonly lookMagnitude: number };
    readonly lifecycle: { readonly beforeCancel: Sample; readonly cancelled: Sample; readonly beforeCaptureLoss: Sample; readonly captureLost: Sample; readonly lostCaptures: number };
  };
}
const touch: { runTouch(url: string, output: string): Promise<TouchProof> } = createRequire(import.meta.url)('../tools/render-evidence/touch.cjs');
let pending: Promise<TouchProof> | undefined;
const proof = (): Promise<TouchProof> => pending ??= touch.runTouch(process.env.SKYRIVER_LAB_URL!,
  process.env.SKYRIVER_TOUCH_OUTPUT || fileURLToPath(new URL(`../../../.plans/touch-controls/vitest-${randomUUID()}`, import.meta.url)));

describe('Real browser touch controls', () => {
  it.skipIf(!process.env.SKYRIVER_LAB_URL)('keeps canvas taps and holds neutral and boosts with the HUD button', async () => {
    const report = await proof(), neutral = report.result.neutral;
    expect(neutral.heldTicks, 'Real canvas hold simulation tick floor').toBeGreaterThanOrEqual(25);
    expect(neutral.button.width, 'Explicit HUD boost target width floor').toBeGreaterThanOrEqual(44);
    expect(neutral.button.height, 'Explicit HUD boost target height floor').toBeGreaterThanOrEqual(40);
    expect(neutral.tapDown.input, 'Canvas tap leaves flight input unchanged').toEqual(neutral.beforeTap.input);
    expect(neutral.tapReleased.input, 'Canvas tap release leaves flight input unchanged').toEqual(neutral.beforeTap.input);
    expect(neutral.lowHeld.input, 'Canvas hold leaves flight input unchanged').toEqual(neutral.beforeTap.input);
    expect(neutral.lowReleased.input, 'Canvas hold release leaves flight input unchanged').toEqual(neutral.beforeTap.input);
    expect(neutral.hudHeld.input.boost, 'Explicit HUD button enables boost').toBe(true);
    expect(neutral.hudReleased.input.boost, 'Explicit HUD button release clears boost').toBe(false);
  }, 180000);

  it.skipIf(!process.env.SKYRIVER_LAB_URL)('steers from a lower contact with the shared curve and release tail', async () => {
    const report = await proof(), curve = report.result.curve;
    expect(curve.full.input.yawRate, 'Real full touch steering demand floor').toBeGreaterThanOrEqual(.99);
    expect(curve.fine.input.yawRate, 'Real fine touch steering demand floor').toBeGreaterThanOrEqual(.1);
    expect(report.images.length, 'Real browser capture population floor').toBeGreaterThanOrEqual(3);
    expect(Math.abs(curve.dead.input.yawRate), 'Touch dead zone').toBeLessThanOrEqual(1e-8);
    expect(curve.fine.input.yawRate, 'Fine touch stays below full rate').toBeLessThanOrEqual(.25);
    expect(curve.fine.input.yawRate, 'Touch and mouse share the 1.6 curve').toBeCloseTo(curve.expectedFine, 2);
    expect(curve.released.input.yawRate, 'Real touch release tail floor').toBeGreaterThan(.1);
    expect(curve.released.input.yawRate, 'Touch release falls below full demand').toBeLessThan(curve.full.input.yawRate);
    expect(Math.abs(curve.rested.input.yawRate), 'Touch release reaches rest').toBeLessThanOrEqual(.003);
  }, 180000);

  it.skipIf(!process.env.SKYRIVER_LAB_URL)('moves the real camera with two contacts and zero steering', async () => {
    const report = await proof(), camera = report.result.camera;
    expect(camera.magnitude, 'Real two contact camera motion floor').toBeGreaterThanOrEqual(.02);
    expect(camera.cameraQuaternionDelta, 'Drawn camera rotation floor').toBeGreaterThanOrEqual(.01);
    expect(Math.abs(camera.flightYawDelta), 'Camera drag keeps flight yaw fixed').toBeLessThanOrEqual(1e-8);
    expect(Math.abs(camera.flightPitchDelta), 'Camera drag keeps flight pitch fixed').toBeLessThanOrEqual(1e-8);
    expect(report.result.frames, 'Real application frame population floor').toBeGreaterThanOrEqual(200);
    expect(camera.held.input.yawRate, 'Two contact yaw demand').toBe(0);
    expect(camera.held.input.pitchRate, 'Two contact pitch demand').toBe(0);
    expect(camera.held.input.boost, 'Two contact boost demand').toBe(false);
    expect(camera.held.touch?.lookYaw, 'Right drag turns the camera right').toBeLessThanOrEqual(-.02);
    expect(camera.held.touch?.lookPitch, 'Down drag follows right stick pitch direction').toBeLessThanOrEqual(-.005);
  }, 180000);

  it.skipIf(!process.env.SKYRIVER_LAB_URL)('returns the camera over 60 real frames while one contact steers', async () => {
    const report = await proof(), settle = report.result.settle;
    expect(settle.heldMagnitude, 'Held camera offset before return floor').toBeGreaterThanOrEqual(.02);
    expect(settle.samples.length, 'Camera return frame population floor').toBeGreaterThanOrEqual(60);
    expect(report.result.renderReturn.samples[0]!.renderedMagnitude, 'Rendered camera release offset floor').toBeGreaterThanOrEqual(.01);
    expect(report.result.renderReturn.samples.at(-1)!.renderedMagnitude, 'Rendered camera returns at fixed flight heading').toBeLessThanOrEqual(.003);
    expect(settle.samples[0]!.magnitude, 'Camera offset after release floor').toBeGreaterThanOrEqual(.01);
    expect(Math.min(...settle.samples.map(row => row.input.yawRate)), 'Steering during all return frames floor').toBeGreaterThanOrEqual(.99);
    expect(settle.samples[11]!.magnitude, 'Visible damped camera tail floor').toBeGreaterThanOrEqual(.004);
    expect(settle.samples[11]!.magnitude, 'Camera tail falls after release').toBeLessThan(settle.heldMagnitude * .6);
    expect(settle.samples.at(-1)!.magnitude, 'Camera return reaches rest').toBeLessThanOrEqual(.003);
    const increases = settle.samples.slice(1).filter((row, index) => row.magnitude > settle.samples[index]!.magnitude + 1e-7);
    expect(increases, 'Camera return has no reversal').toEqual([]);
  }, 180000);

  it.skipIf(!process.env.SKYRIVER_LAB_URL)('changes a neutral lower hold to two contact camera and rebases the remaining contact', async () => {
    const report = await proof(), transition = report.result.transition;
    expect(transition.lookMagnitude, 'Camera motion after neutral lower hold floor').toBeGreaterThanOrEqual(.01);
    expect(transition.backToOne.input.yawRate, 'Steering after contact rebase floor').toBeGreaterThanOrEqual(.9);
    expect(transition.lowHeldNeutral.input.boost, 'Lower canvas hold stays neutral').toBe(false);
    expect(transition.lowHeldNeutral.input.yawRate, 'Lower canvas hold has zero yaw').toBe(0);
    expect(transition.lowHeldNeutral.input.pitchRate, 'Lower canvas hold has zero pitch').toBe(0);
    expect(transition.two.input.boost, 'Two canvas contacts do not boost').toBe(false);
    expect(transition.two.input.yawRate, 'Two contacts clear steering').toBe(0);
    expect(transition.third.input.boost, 'Third canvas contact cannot boost').toBe(false);
    expect(transition.third.input.yawRate, 'Third contact cannot steer').toBe(0);
    expect(transition.rebased.input.yawRate, 'Remaining contact starts at its new center').toBe(0);
  }, 180000);

  it.skipIf(!process.env.SKYRIVER_LAB_URL)('selects touch for coarse pointers and an explicit desktop query with mode help', async () => {
    const report = await proof();
    expect(report.result.frames, 'Real touch mode frame population floor').toBeGreaterThanOrEqual(200);
    expect(report.modes.coarseAuto.fit.width, 'Mobile help box width floor').toBeGreaterThanOrEqual(100);
    expect(report.modes.desktopFree.fit.width, 'Desktop touch help box width floor').toBeGreaterThanOrEqual(100);
    expect(report.modes.free.fit.scrollWidth, 'Mobile free flight help fits').toBeLessThanOrEqual(report.modes.free.fit.clientWidth + 1);
    expect(report.modes.coarseAuto.fit.scrollWidth, 'Mobile autopilot help fits').toBeLessThanOrEqual(report.modes.coarseAuto.fit.clientWidth + 1);
    expect(report.modes.desktopFree.fit.scrollWidth, 'Desktop touch help fits').toBeLessThanOrEqual(report.modes.desktopFree.fit.clientWidth + 1);
    expect(report.modes.coarseAuto.preset).toMatch(/touch/i);
    expect(report.modes.coarseAuto.coarse).toBe(true);
    expect(report.modes.coarseAuto.mode).toBe(0);
    expect(report.modes.autopilotHold.held.mode).toBe(0);
    expect(report.modes.autopilotHold.held.input.boost, 'Autopilot lower hold keeps boost').toBe(true);
    expect(report.modes.autopilotHold.released.input.boost, 'Autopilot lower hold release clears boost').toBe(false);
    expect(report.modes.desktopFree.preset).toMatch(/touch/i);
    expect(report.modes.desktopFree.coarse).toBe(false);
    expect(report.modes.free.touch).toContain('one finger drag: steer');
    expect(report.modes.free.touch).toContain('two finger drag: camera');
    expect(report.modes.free.touch).toContain('camera returns slowly');
    expect(report.modes.free.touch).toContain('boost: button');
    expect(report.modes.free.touch).toContain('tap: no flight action');
    expect(report.modes.free.touch).toContain('mode: back to autopilot');
    expect(report.modes.coarseAuto.touch).toContain('two finger drag: camera');
    expect(report.modes.coarseAuto.touch).toContain('camera returns slowly');
    expect(report.modes.coarseAuto.touch).toContain('free flight to steer');
    expect(report.modes.coarseAuto.touch).toContain('hold low: boost');
  }, 180000);

  it.skipIf(!process.env.SKYRIVER_LAB_URL)('clears active demands on native touch cancel and lost pointer capture', async () => {
    const report = await proof(), lifecycle = report.result.lifecycle;
    expect(lifecycle.beforeCancel.input.yawRate, 'Active demand before native cancel floor').toBeGreaterThanOrEqual(.99);
    expect(lifecycle.lostCaptures, 'Native captured pointer population floor').toBeGreaterThanOrEqual(1);
    expect(lifecycle.beforeCaptureLoss.input.yawRate, 'Active steering before lost capture floor').toBeGreaterThanOrEqual(.99);
    expect(lifecycle.cancelled.input.yawRate, 'Native cancel clears yaw').toBe(0);
    expect(lifecycle.cancelled.input.boost, 'Native cancel clears boost').toBe(false);
    expect(lifecycle.captureLost.input.yawRate, 'Lost capture clears yaw').toBe(0);
    expect(lifecycle.captureLost.input.boost, 'Lost capture clears boost').toBe(false);
    expect(report.errors, 'Browser errors').toEqual([]);
    expect(report.result.failures, 'Touch behavior gates').toEqual([]);
    expect(report.pass).toBe(true);
  }, 180000);
});
