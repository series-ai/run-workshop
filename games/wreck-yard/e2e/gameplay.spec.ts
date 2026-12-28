import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const touchOptions = {
  viewport: { width: 844, height: 390 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 1,
  userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Mobile Safari/537.36',
};

function watch(page: Page, errors: string[]) {
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && /shader|webgl|runtime.*failed/i.test(message.text())) errors.push(message.text());
  });
}

async function touchLive(page: Page) {
  await expect(page.getByLabel('Move pad', { exact: true })).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.yard-loading')).toHaveCount(0, { timeout: 45_000 });
}

async function playerAvatarSlots(page: Page, visibleOnly = false): Promise<number[]> {
  return page.evaluate(async (visibleOnly) => {
    const moduleUrl = performance.getEntriesByType('resource')
      .find((entry) => entry.name.includes('/@react-three_fiber.js'))?.name;
    if (!moduleUrl) throw new Error('The scene module is not loaded.');
    const { _roots } = await import(/* @vite-ignore */ moduleUrl);
    const scene = _roots.get(document.querySelector('canvas'))?.store.getState().scene;
    if (!scene) throw new Error('The game scene is not mounted.');
    const slots: number[] = [];
    scene.traverse((object: { name: string; visible: boolean; userData: { slot?: number } }) => {
      if (/^player-robot-\d+$/.test(object.name) && typeof object.userData.slot === 'number'
        && (!visibleOnly || object.visible)) slots.push(object.userData.slot);
    });
    return slots.sort((a, b) => a - b);
  }, visibleOnly);
}

async function liquidAssetsScene(page: Page) {
  return page.evaluate(async () => {
    const moduleUrl = performance.getEntriesByType('resource')
      .find((entry) => entry.name.includes('/@react-three_fiber.js'))?.name;
    if (!moduleUrl) throw new Error('The scene module is not loaded.');
    const { _roots } = await import(/* @vite-ignore */ moduleUrl);
    const scene = _roots.get(document.querySelector('canvas'))?.store.getState().scene;
    if (!scene) throw new Error('The game scene is not mounted.');
    const basin = scene.getObjectByName('liquid-assets-lava');
    const hand = scene.getObjectByName('voxel-body-lava-hand');
    const volumeVersions: string[] = [];
    hand?.traverse((object: {
      isMesh?: boolean;
      material?: { uniforms?: { uVoxels?: { value?: { uuid?: string; version?: number } } } };
    }) => {
      const tex = object.isMesh ? object.material?.uniforms?.uVoxels?.value : undefined;
      if (tex?.uuid) volumeVersions.push(`${tex.uuid}:${tex.version ?? 0}`);
    });
    return {
      basin: Boolean(basin),
      surface: Boolean(basin?.getObjectByName('lava-surface')),
      hand: Boolean(hand),
      volumeVersions: volumeVersions.sort(),
    };
  });
}

async function roadScene(page: Page) {
  return page.evaluate(async () => {
    const moduleUrl = performance.getEntriesByType('resource').find((entry) => entry.name.includes('/@react-three_fiber.js'))?.name;
    if (!moduleUrl) throw new Error('The scene module is not loaded.');
    const { _roots } = await import(/* @vite-ignore */ moduleUrl);
    const scene = _roots.get(document.querySelector('canvas'))?.store.getState().scene;
    const position = (name: string): number[] | null => scene?.getObjectByName(name)?.position.toArray() ?? null;
    const button = scene?.getObjectByName('Button-reset-car')?.children[0]?.position.toArray() ?? null;
    return { player: position('player-robot-0'), car: position('voxel-body-vehicle-chassis'), magnet: position('road-magnetic-claw'),
      worker: Boolean(scene?.getObjectByName('voxel-body-road-worker')), belt: Boolean(scene?.getObjectByName('road-supply-belt-surface')), button,
      useOutline: scene?.getObjectByName('use-outline-button-reset-car')?.visible ?? false };
  });
}

async function pause(page: Page) {
  await page.getByRole('button', { name: 'Pause', exact: true }).tap();
  await expect(page.getByRole('region', { name: 'Paused', exact: true })).toBeVisible();
}

async function roomCode(page: Page) {
  const code = await page.getByRole('textbox', { name: 'Your room code' }).inputValue();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  return code;
}

async function holdTouch<T>(page: Page, context: BrowserContext, label: string, whileHeld: () => Promise<T>): Promise<T> {
  const box = await page.getByLabel(label, { exact: true }).boundingBox();
  if (!box) throw new Error(`Control is not visible: ${label}`);
  const cdp = await context.newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    return await whileHeld();
  } finally {
    try { await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
    finally { await cdp.detach(); }
  }
}

test('Liquid Assets renders lava and updates the surviving hand during erosion', async ({ page }) => {
  const errors: string[] = [];
  watch(page, errors);
  await page.goto('/?quality=low');
  await expect(page.locator('[data-match-status="live"]')).toBeVisible({ timeout: 45_000 });
  await expect.poll(async () => {
    const scene = await liquidAssetsScene(page);
    return { basin: scene.basin, surface: scene.surface, hand: scene.hand, mesh: scene.volumeVersions.length > 0 };
  }).toEqual({ basin: true, surface: true, hand: true, mesh: true });
  const initial = await liquidAssetsScene(page);
  await expect.poll(async () => {
    const scene = await liquidAssetsScene(page);
    return scene.hand && scene.volumeVersions.length > 0
      && scene.volumeVersions.join(',') !== initial.volumeVersions.join(',');
  }, { timeout: 15_000, intervals: [100, 250, 500] }).toBe(true);
  const surviving = await liquidAssetsScene(page);
  expect(surviving.hand).toBe(true);
  expect(surviving.volumeVersions.length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('Use outlines the reset button and a short key tap delivers a car', async ({ page }) => {
  const errors: string[] = [];
  watch(page, errors);
  await page.route((url) => url.pathname === '/src/main.tsx', async (route) => {
    const response = await route.fetch();
    // Start near the road controls so this check needs only a short walk.
    const spawn = "import { PLAYER_SPAWN_POINTS } from '/src/sim/state.ts'; PLAYER_SPAWN_POINTS[0] = [18.5, 0.2, -11.3];\n";
    await route.fulfill({ response, body: spawn + await response.text() });
  });
  await page.goto('/?controls=touch&quality=low');
  await touchLive(page);
  const initial = await roadScene(page);
  expect(initial.worker && initial.belt && initial.button && initial.magnet && initial.car).toBeTruthy();
  expect(initial.useOutline).toBe(false);
  await page.keyboard.down('KeyW');
  try {
    await expect.poll(async () => (await roadScene(page)).useOutline).toBe(true);
  } finally {
    await page.keyboard.up('KeyW');
  }
  await page.evaluate(() => {
    document.querySelector('canvas')!.dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
    document.dispatchEvent(new MouseEvent('mousemove', { movementY: 135 }));
    window.dispatchEvent(new MouseEvent('mouseup', { button: 0 }));
  });
  await page.screenshot({ path: test.info().outputPath('reset-car-use-outline.png') });
  // Both events occur before the browser can sample another frame.
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE', bubbles: true }));
  });
  await expect.poll(async () => (await roadScene(page)).useOutline).toBe(false);
  await expect.poll(async () => (await roadScene(page)).car![0]!, { timeout: 5000 }).toBeGreaterThan(initial.car![0]! + 3);
  await expect.poll(async () => (await roadScene(page)).magnet![0]!, { timeout: 5000 }).toBeLessThan(initial.magnet![0]! - 2);
  await expect.poll(async () => {
    const scene = await roadScene(page);
    return Math.hypot(scene.car![0]! - initial.car![0]!, scene.car![2]! - initial.car![2]!) < 0.8
      && scene.car![1]! < initial.car![1]! + 0.5
      && Math.hypot(...scene.magnet!.map((value, axis) => value - initial.magnet![axis]!)) < 0.1;
  }, { timeout: 8000 }).toBe(true);
  expect(errors).toEqual([]);
});

test('the first-person view keeps drawing the portal until the player crosses', async ({ page }) => {
  const errors: string[] = [];
  watch(page, errors);
  await page.route((url) => url.pathname === '/src/main.tsx', async (route) => {
    const response = await route.fetch();
    const spawn = "import { PLAYER_SPAWN_POINTS } from '/src/sim/state.ts'; PLAYER_SPAWN_POINTS[0] = [7, -0.56, -20.97];\n";
    await route.fulfill({ response, body: spawn + await response.text() });
  });
  await page.goto('/?controls=touch&quality=low');
  await touchLive(page);
  const atEntry = await page.evaluate(async () => {
    const moduleUrl = performance.getEntriesByType('resource')
      .find((entry) => entry.name.includes('/@react-three_fiber.js'))?.name;
    if (!moduleUrl) throw new Error('The scene module is not loaded.');
    const { _roots } = await import(/* @vite-ignore */ moduleUrl);
    const { scene, camera } = _roots.get(document.querySelector('canvas')).store.getState();
    const before = scene.onBeforeRender;
    let drewExit = false;
    scene.onBeforeRender = (...args: [unknown, unknown, { matrixWorld: { elements: number[] } }]) => {
      before.apply(scene, args);
      const worldZ = args[2].matrixWorld.elements[14]!;
      if (worldZ > 20 && worldZ < 20.1) drewExit = true;
    };
    try {
      // Observe a complete frame from just in front of the entrance plane.
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return { z: camera.position.z as number, drewExit };
    } finally {
      scene.onBeforeRender = before;
    }
  });
  expect(atEntry.z).toBeCloseTo(-20.97, 2);
  expect(atEntry.drewExit).toBe(true);
  await page.keyboard.down('KeyW');
  try {
    await expect.poll(async () => {
      const z = (await roadScene(page)).player?.[2] ?? -21;
      return z > 10;
    }).toBe(true);
  } finally {
    await page.keyboard.up('KeyW');
  }
  expect(errors).toEqual([]);
});

test('a desktop room accepts a touch peer, releases Jet, and supports leave and rejoin', async ({ page: host, browser, baseURL }) => {
  const errors: string[] = [];
  watch(host, errors);
  await host.goto('/?quality=low');
  await expect(host.locator('[data-match-status="live"]')).toBeVisible({ timeout: 45_000 });
  await expect(host.getByRole('button', { name: 'Click to play', exact: true })).toBeVisible();
  await expect.poll(() => playerAvatarSlots(host)).toHaveLength(1);
  await expect.poll(() => playerAvatarSlots(host, true)).toEqual([]);
  const hostSlot = (await playerAvatarSlots(host))[0]!;
  const code = (await host.locator('.yard-tape').innerText()).trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  const context = await browser.newContext({ ...touchOptions, baseURL, permissions: ['clipboard-read', 'clipboard-write'] });
  try {
    const guest = await context.newPage();
    watch(guest, errors);
    const url = `/?room=${code.toLowerCase()}&controls=touch&quality=low`;
    await guest.goto(url);
    await touchLive(guest);
    await expect(host.locator('.yard-crew')).toHaveText('Crew 2/4', { timeout: 30_000 });
    await expect.poll(() => playerAvatarSlots(host)).toHaveLength(2);
    await expect.poll(() => playerAvatarSlots(guest)).toEqual(await playerAvatarSlots(host));
    const guestSlot = (await playerAvatarSlots(host)).find((slot) => slot !== hostSlot)!;
    await expect.poll(() => playerAvatarSlots(host, true)).toEqual([guestSlot]);
    await expect.poll(() => playerAvatarSlots(guest, true)).toEqual([hostSlot]);
    await guest.bringToFront();
    const fuel = guest.locator('[aria-label^="Jet fuel "]');
    const readFuel = async () => Number((await fuel.getAttribute('aria-label'))?.match(/\d+/)?.[0] ?? 100);
    const usedFuel = await holdTouch(guest, context, 'Jet', async () => {
      let currentFuel = 100;
      await expect.poll(async () => { currentFuel = await readFuel(); return currentFuel; }).toBeLessThan(100);
      return currentFuel;
    });
    await expect.poll(readFuel, { timeout: 15_000 }).toBeGreaterThan(usedFuel);
    await guest.getByLabel('Equip torch', { exact: true }).tap();
    await expect(guest.getByLabel('Cut', { exact: true })).toBeVisible();
    await guest.getByLabel('Cut', { exact: true }).tap();
    await guest.getByLabel('Equip sledgehammer', { exact: true }).tap();
    await expect(guest.getByLabel('Bash', { exact: true })).toBeVisible();
    await guest.getByLabel('Equip spray can', { exact: true }).tap();
    await expect(guest.getByRole('button', { name: 'Spray', exact: true })).toBeVisible();
    await guest.getByLabel('Equip gravity gun', { exact: true }).tap();
    await expect(guest.getByLabel('Grab', { exact: true })).toBeVisible();
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await pause(guest);
    expect(await roomCode(guest)).toBe(code);
    await guest.getByRole('button', { name: 'Copy code', exact: true }).tap();
    await expect(guest.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
    expect(await guest.evaluate(() => navigator.clipboard.readText())).toBe(code);
    await guest.getByRole('button', { name: 'Leave match', exact: true }).tap();
    await expect(guest.getByRole('button', { name: 'New room', exact: true })).toBeVisible();
    await expect(host.locator('.yard-crew')).toHaveText('Crew 1/4', { timeout: 45_000 });
    await expect.poll(() => playerAvatarSlots(host)).toEqual([hostSlot]);
    await expect.poll(() => playerAvatarSlots(host, true)).toEqual([]);
    const joinInput = guest.getByRole('textbox', { name: 'Join a room', exact: true });
    await joinInput.press('ControlOrMeta+V');
    await expect(joinInput).toHaveValue(code);

    const roomLink = new URL(url, guest.url()).href;
    await guest.evaluate(link => navigator.clipboard.writeText(link), roomLink);
    await joinInput.clear();
    await joinInput.press('ControlOrMeta+V');
    await expect(joinInput).toHaveValue(code);
    await guest.getByRole('button', { name: 'Join', exact: true }).tap();
    await touchLive(guest);
    await expect(host.locator('.yard-crew')).toHaveText('Crew 2/4', { timeout: 30_000 });
    await expect.poll(() => playerAvatarSlots(host)).toHaveLength(2);
    await pause(guest);
    expect(await roomCode(guest)).toBe(code);
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('the start plate shares its room and joins a pasted room', async ({ page: host, browser, baseURL }) => {
  const errors: string[] = [];
  watch(host, errors);
  await host.goto('/?quality=low');
  await expect(host.locator('[data-match-status="live"]')).toBeVisible({ timeout: 45_000 });
  const code = (await host.locator('.yard-tape').innerText()).trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  const start = host.getByRole('region', { name: 'Start', exact: true });
  await expect(start.getByRole('button', { name: 'Click to play', exact: true })).toBeVisible();
  await expect(start.getByRole('textbox', { name: 'Your room code', exact: true })).toHaveValue(code);

  const context = await browser.newContext({ baseURL, viewport: { width: 1100, height: 720 }, permissions: ['clipboard-read', 'clipboard-write'] });
  try {
    const guest = await context.newPage();
    watch(guest, errors);
    await guest.goto('/?quality=low');
    await expect(guest.locator('[data-match-status="live"]')).toBeVisible({ timeout: 45_000 });
    const guestStart = guest.getByRole('region', { name: 'Start', exact: true });
    const joinInput = guestStart.getByRole('textbox', { name: 'Join another room', exact: true });
    const paste = guestStart.getByRole('button', { name: 'Paste', exact: true });

    await guest.evaluate(() => navigator.clipboard.writeText('no code here'));
    await paste.click();
    await expect(guestStart.getByRole('status').filter({ hasText: 'The clipboard has no room code or room link.' })).toBeVisible();
    await expect(joinInput).toHaveValue('');

    await guest.evaluate(link => navigator.clipboard.writeText(link), new URL(`/?room=${code.toLowerCase()}`, guest.url()).href);
    await paste.click();
    await expect(joinInput).toHaveValue(code);
    await expect(joinInput).toBeFocused();
    await guestStart.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(guest.locator('.yard-tape')).toHaveText(code, { timeout: 45_000 });
    await expect(host.locator('.yard-crew')).toHaveText('Crew 2/4', { timeout: 30_000 });
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('a touch peer can join a room after its first minute', async ({ page: host, browser, baseURL }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  watch(host, errors);
  await host.goto('/?quality=low');
  await expect(host.locator('[data-match-status="live"]')).toBeVisible({ timeout: 45_000 });
  const code = (await host.locator('.yard-tape').innerText()).trim();
  expect(code).toMatch(/^[A-Z0-9]{6}$/);
  await host.waitForTimeout(65_000);

  const context = await browser.newContext({ ...touchOptions, baseURL });
  try {
    const guest = await context.newPage();
    watch(guest, errors);
    await guest.goto(`/?room=${code}&controls=touch&quality=low`);
    await touchLive(guest);
    await expect(host.locator('.yard-crew')).toHaveText('Crew 2/4', { timeout: 30_000 });
    await pause(guest);
    expect(await roomCode(guest)).toBe(code);
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('an invalid URL join offers the code for correction and recovers to a new room', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ ...touchOptions, baseURL });
  const errors: string[] = [];
  try {
    const page = await context.newPage();
    watch(page, errors);
    await page.goto('/?room=INVALID&controls=touch&quality=low');
    const error = page.getByRole('alertdialog', { name: 'Room Not Found' });
    await expect(error).toBeVisible({ timeout: 45_000 });
    await expect(error.getByRole('button', { name: 'Retry', exact: true })).toHaveCount(0);
    const field = error.getByRole('textbox', { name: 'Room code', exact: true });
    await expect(field).toHaveValue('INVALID');
    await expect(field).toBeFocused();
    await expect(error.getByRole('button', { name: 'Join', exact: true })).toBeDisabled();
    await expect(error).toContainText('A room code has 6 letters or digits.');

    await field.fill('zzzzz9');
    await expect(field).toHaveValue('ZZZZZ9');
    await error.getByRole('button', { name: 'Join', exact: true }).tap();
    await expect(error).toBeVisible({ timeout: 45_000 });
    await expect(field).toHaveValue('ZZZZZ9');
    await expect(error).toContainText('No open room has the code ZZZZZ9.');
    await error.getByRole('button', { name: 'New room', exact: true }).tap();
    await touchLive(page);
    await expect(error).toHaveCount(0);
    await pause(page);
    const first = await roomCode(page);
    await page.getByRole('button', { name: 'Leave match', exact: true }).tap();
    await page.getByRole('button', { name: 'New room', exact: true }).tap();
    await touchLive(page);
    await pause(page);
    expect(await roomCode(page)).not.toBe(first);
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('a controller fixes a mistyped room code with the keypad', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL });
  const errors: string[] = [];
  try {
    const page = await context.newPage();
    watch(page, errors);
    await page.addInitScript(() => {
      const pad = { id: 'Wreck Yard test controller', index: 0, connected: true, mapping: 'standard', timestamp: 1,
        axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
        vibrationActuator: null };
      (window as PadWindow).yardTestPad = pad;
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    });
    await page.goto('/?room=ZZZZZ9&quality=low');
    const error = page.getByRole('alertdialog', { name: 'Room Not Found' });
    await expect(error).toBeVisible({ timeout: 45_000 });
    // The first A press puts the UI in controller mode. The second A clicks the
    // focused code field, which opens the keypad a controller can type with.
    await pressPad(page, 0);
    await expect(error.getByRole('button', { name: 'Enter code', exact: true })).toBeVisible();
    await pressPad(page, 0);
    const keypad = page.getByRole('dialog', { name: 'Room code keypad' });
    await expect(keypad).toBeVisible();
    await expect(keypad.getByLabel('Entered room code')).toHaveText('ZZZZZ9');
    await keypad.getByRole('button', { name: 'Clear', exact: true }).click();
    for (const key of ['A', 'B', 'C', '1', '2', '3']) {
      await keypad.getByRole('button', { name: key, exact: true }).click();
    }
    await expect(keypad.getByLabel('Entered room code')).toHaveText('ABC123');
    await keypad.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(error).toBeVisible({ timeout: 45_000 });
    await expect(error.getByRole('textbox', { name: 'Room code', exact: true })).toHaveValue('ABC123');
    await expect(error).toContainText('No open room has the code ABC123.');
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('Pause records, stops, and saves a local performance report', async ({ browser, baseURL }, testInfo) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 844, height: 390 }, hasTouch: true, acceptDownloads: true });
  const errors: string[] = [];
  try {
    const page = await context.newPage();
    watch(page, errors);
    await page.goto('/?controls=touch&quality=low');
    await touchLive(page);
    await pause(page);
    await page.getByText('Performance capture', { exact: true }).tap();
    await page.getByRole('button', { name: 'Record performance', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Stop recording', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Resume(?: fullscreen)?$/ }).tap();
    await touchLive(page);
    await holdTouch(page, context, 'Jet', () => page.waitForTimeout(700));
    await pause(page);
    await page.getByText('Performance capture', { exact: true }).tap();
    await page.getByRole('button', { name: 'Stop recording', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Stop recording', exact: true })).toHaveCount(0);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Save report', exact: true }).tap();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^wreck-yard-performance-\d+\.json$/);
    const path = await download.path();
    if (!path) throw new Error('The performance report download has no file.');
    const report = JSON.parse(await readFile(path, 'utf8'));
    expect(report.schemaVersion).toBe(1);
    expect(report.totalRecords).toBeGreaterThan(0);
    expect(report.elapsedMs).toBeGreaterThan(0);
    expect(report.elapsedMs).toBeLessThanOrEqual(60_000);
    expect(report.phaseSummary['frame.pump'].count).toBeGreaterThan(0);
    expect(report.counterSummary['webgl.calls'].max).toBeGreaterThan(0);
    await testInfo.attach('performance-report', { path, contentType: 'application/json' });
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

type TestPad = { buttons: { pressed: boolean; touched: boolean; value: number }[]; timestamp: number };
type PadWindow = Window & { yardTestPad: TestPad };

async function pressPad(page: Page, button: number) {
  await page.evaluate(button => {
    const pad = (window as PadWindow).yardTestPad;
    pad.buttons[button] = { pressed: true, touched: true, value: 1 };
    pad.timestamp++;
  }, button);
  await page.waitForTimeout(300);
  await page.evaluate(button => {
    const pad = (window as PadWindow).yardTestPad;
    pad.buttons[button] = { pressed: false, touched: false, value: 0 };
    pad.timestamp++;
  }, button);
  await page.waitForTimeout(300);
}

test('a controller enters play, changes tools, and pauses without mouse capture', async ({ page }) => {
  const errors: string[] = [];
  watch(page, errors);
  await page.addInitScript(() => {
    const pad = { id: 'Wreck Yard test controller', index: 0, connected: true, mapping: 'standard', timestamp: 1,
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      vibrationActuator: null };
    (window as PadWindow).yardTestPad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
  });
  await page.goto('/?quality=low');
  await expect(page.locator('[data-match-status="live"]')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText('A Play · Dpad Navigate', { exact: true })).toBeVisible();
  await pressPad(page, 0);
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await pressPad(page, 5);
  await expect(page.getByRole('button', { name: 'Plasma Torch', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await pressPad(page, 9);
  await expect(page.getByRole('region', { name: 'Paused', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fullscreen', exact: true })).toHaveCount(0);
  await pressPad(page, 9);
  await expect(page.getByRole('region', { name: 'Paused', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => ({ fullscreen: Boolean(document.fullscreenElement), pointer: Boolean(document.pointerLockElement) })))
    .toEqual({ fullscreen: false, pointer: false });
  expect(errors).toEqual([]);
});

test('the gravity beam carries a held crate through the portal while the player walks through', async ({ browser, baseURL }) => {
  const errors: string[] = [];
  const context = await browser.newContext({ ...touchOptions, baseURL });
  const page = await context.newPage();
  watch(page, errors);
  try {
    await page.route((url) => url.pathname === '/src/main.tsx', async (route) => {
      const response = await route.fetch();
      // scrap-15 starts at (-2, 13), in line with DELIVERY (end A, x = -2, z = 20).
      const spawn = "import { PLAYER_SPAWN_POINTS } from '/src/sim/state.ts'; PLAYER_SPAWN_POINTS[0] = [-2, -0.46, 9.5];\n";
      await route.fulfill({ response, body: spawn + await response.text() });
    });
    await page.route((url) => url.pathname === '/src/render/PointerInput.tsx', async (route) => {
      const response = await route.fetch();
      // Face +Z toward the portal and look down at the crate.
      const body = (await response.text())
        .replace('const yaw = useRef(0);', 'const yaw = useRef(Math.PI);')
        .replace('const pitch = useRef(0);', 'const pitch = useRef(-0.43);');
      expect(body).toContain('useRef(Math.PI)');
      await route.fulfill({ response, body });
    });
    await page.goto('/?controls=touch&quality=low');
    await touchLive(page);
    const beamScene = () => page.evaluate(async () => {
      const moduleUrl = performance.getEntriesByType('resource')
        .find((entry) => entry.name.includes('/@react-three_fiber.js'))?.name;
      if (!moduleUrl) throw new Error('The scene module is not loaded.');
      const { _roots } = await import(/* @vite-ignore */ moduleUrl);
      const scene = _roots.get(document.querySelector('canvas'))?.store.getState().scene;
      const position = (name: string): number[] | null => scene?.getObjectByName(name)?.position.toArray() ?? null;
      const glow = scene?.getObjectByName('tractor-beam-end-0');
      return {
        player: position('player-robot-0'),
        // The beam end glow sits on the held body.
        crate: glow?.visible ? glow.position.toArray() as number[] : null,
        beamSegments: (scene?.getObjectByName('tractor-beam-core') as { count?: number } | undefined)?.count ?? 0,
      // The nearest beam segment to the RETURNS opening (end B at x = 7, z = -21), in the XZ plane.
      beamToReturns: (() => {
        const core = scene?.getObjectByName('tractor-beam-core') as
          { count: number; instanceMatrix: { array: ArrayLike<number> } } | undefined;
        let nearest = Infinity;
        for (let index = 0; index < (core?.count ?? 0); index += 1) {
          const x = core!.instanceMatrix.array[index * 16 + 12]!;
          const z = core!.instanceMatrix.array[index * 16 + 14]!;
          nearest = Math.min(nearest, Math.hypot(x - 7, z + 21));
        }
        return nearest;
      })(),
      };
    });
    await page.getByRole('button', { name: 'Grab', exact: true }).tap();
    await expect(page.getByRole('button', { name: 'Throw', exact: true })).toBeVisible();
    await expect.poll(async () => (await beamScene()).beamSegments).toBeGreaterThan(0);
    expect((await beamScene()).crate![2]).toBeCloseTo(13, 0);

    // Walk at about half speed so the held crate stays ahead and crosses first.
    // The player walks faster than the hold point moves.
    const walkPulse = async () => {
      await page.keyboard.down('KeyW');
      await page.waitForTimeout(90);
      await page.keyboard.up('KeyW');
      await page.waitForTimeout(110);
    };
    for (let pulse = 0; pulse < 100 && ((await beamScene()).crate?.[2] ?? 13) > 0; pulse++) await walkPulse();
    await page.waitForTimeout(500);
    // The beam goes into DELIVERY and comes out of RETURNS at the crate.
    const split = await beamScene();
    expect(split.player![2]).toBeGreaterThan(0);
    expect(split.crate![2]).toBeLessThan(0);
    expect(split.beamSegments).toBeGreaterThan(0);
    expect(split.beamToReturns).toBeLessThan(0.5);
    await expect(page.getByRole('button', { name: 'Throw', exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('beam-through-portal.png') });

    // The player follows the crate and keeps the hold.
    for (let pulse = 0; pulse < 100 && ((await beamScene()).player?.[2] ?? 21) > 0; pulse++) await walkPulse();
    await expect(page.getByRole('button', { name: 'Throw', exact: true })).toBeVisible();
    const after = await beamScene();
    expect(after.beamSegments).toBeGreaterThan(0);
    expect(Math.hypot(after.crate![0]! - after.player![0]!, after.crate![2]! - after.player![2]!)).toBeLessThan(7);
    await page.screenshot({ path: test.info().outputPath('beam-after-crossing.png') });
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
