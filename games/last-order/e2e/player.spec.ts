import { test, expect } from "@playwright/test";

test("watch the handoff, orbit, and return to the film", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const play = page.getByRole("button", { name: "Play", exact: true });
  await expect(page.locator("body")).toHaveClass(/ready/);
  await expect(play).toBeEnabled();
  const canvas = page.locator("canvas");
  const picture = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL());
  const first = await picture();
  await page.getByRole("button", { name: "Zoom in" }).click();
  expect(await picture()).not.toBe(first);
  await canvas.press("Home");
  expect(await picture()).toBe(first);
  const clock = page.getByRole("slider");
  await clock.press("End");
  await expect(clock).toHaveValue("15");
  await play.click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expect.poll(() => clock.inputValue()).not.toBe("15");
  expect(errors).toEqual([]);
});

test("RUN pauses the film and sound, then respects a manual pause", async ({ page }) => {
  // The SDK supplies these triggers on its local host.
  type LocalLifecycle = {
    triggerPauseCallbacks(): void;
    triggerResumeCallbacks(): void;
    triggerSafeAreaChanged(area: { top: number; right: number; bottom: number; left: number }): void;
  };
  await page.addInitScript(() => {
    const NativeAudio = window.Audio;
    window.Audio = class extends NativeAudio {
      constructor(url?: string) {
        super(url);
        this.id = "test-soundtrack";
        document.body.append(this);
      }
    };
  });
  await page.goto("/");
  await expect(page.locator("body")).toHaveClass(/ready/);
  const timeline = page.getByRole("slider");
  const audio = page.locator("#test-soundtrack");
  const host = await page.evaluateHandle(() =>
    (window as unknown as { RundotGameAPI: { lifecycles: LocalLifecycle } }).RundotGameAPI.lifecycles);
  await host.evaluate(h => h.triggerSafeAreaChanged({ top: 16, right: 0, bottom: 23, left: 0 }));
  await expect(page.locator("body")).toHaveCSS("padding-bottom", "23px");
  await page.getByRole("button", { name: "Sound", exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(.12);
  await host.evaluate(h => h.triggerPauseCallbacks());
  const stopped = await timeline.inputValue();
  await expect(audio).toHaveJSProperty("paused", true);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expect(timeline).toHaveValue(stopped);
  await host.evaluate(h => h.triggerResumeCallbacks());
  await expect.poll(() => timeline.inputValue()).not.toBe(stopped);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await host.evaluate(h => { h.triggerPauseCallbacks(); h.triggerResumeCallbacks(); });
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(audio).toHaveJSProperty("paused", true);
});

test("the film keeps playing while the soundtrack loads or fails", async ({ page }) => {
  let releaseAudio!: () => void;
  const audioGate = new Promise<void>(resolve => { releaseAudio = resolve; });
  await page.route("**/*.m4a", async route => {
    await audioGate;
    await route.abort();
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("body")).toHaveClass(/ready/);
  const timeline = page.getByRole("slider");
  const sound = page.getByRole("button", { name: "Sound", exact: true });
  await timeline.fill("5");
  await sound.click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const filmTime = async () => Number(await timeline.inputValue());
  try {
    await expect.poll(filmTime).toBeGreaterThan(5.25);
  } finally {
    releaseAudio();
  }
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  const afterFailure = await filmTime();
  await expect.poll(filmTime).toBeGreaterThan(afterFailure);
});
