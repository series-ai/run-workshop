import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { parseContent } from '../src/content';

function currentSha(): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'standalone';
  }
}

const SHA = currentSha();
const V6_DIR = join(process.cwd(), 'test-results', SHA, 'V6');
mkdirSync(V6_DIR, { recursive: true });

const LIVE_CONTENT = parseContent(JSON.parse(readFileSync(join(process.cwd(), 'public', 'content.json'), 'utf8')));

const SAMPLE_CONTENT = {
  creator: 'panysaurusrex',
  username: 'panysaurusrex',
  intro: 'One weekly RUN Player Subscription unlocks perks across participating games.',
  games: [
    {
      slug: 'clean-my-pool',
      name: 'Clean My Pool',
      benefit: 'Sunset frame for restored pools',
      gameId: 'hmE59lqM3Sw8q5bdvJd3',
    },
    {
      slug: 'idle-sacrifice',
      name: 'Idle Sacrifice',
      benefit: 'Ember frame for chest rewards',
      gameId: 'tUKPlrmZN7CLCw1erz3B',
    },
  ],
  posts: [
    {
      slug: 'how-creator-subscriptions-work',
      date: '2026-12-21',
      title: 'Where to find your Player Subscription benefits',
      summary: 'How one weekly subscription unlocks perks in every participating title.',
      paragraphs: [
        'Subscribe once inside RUN to unlock game-specific perks across every participating title.',
        'Open the in-game Shop or reward reveal screen while signed in to the same RUN account to see your active perk.',
      ],
    },
  ],
};

function attachNetworkAndErrorGuards(page: Page): { errors: string[]; externalRequests: string[] } {
  const errors: string[] = [];
  const externalRequests: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });
  page.on('request', (req) => {
    const url = req.url();
    if (/^https?:\/\//.test(url) && !url.startsWith('http://127.0.0.1:5196')) {
      externalRequests.push(url);
    }
  });
  return { errors, externalRequests };
}

async function assertTargetsAndNoOverflow(page: Page): Promise<{ overflowX: number; minTargetHeight: number; targetCount: number }> {
  const metrics = await page.evaluate(() => {
    const overflowX = document.documentElement.scrollWidth - window.innerWidth;
    const targets = [...document.querySelectorAll<HTMLElement>('button, a.btn')];
    const minTargetHeight = Math.min(...targets.map((el) => Math.round(el.getBoundingClientRect().height)));
    return { overflowX, minTargetHeight, targetCount: targets.length };
  });
  expect(metrics.overflowX).toBeLessThanOrEqual(1);
  expect(metrics.minTargetHeight).toBeGreaterThanOrEqual(44);
  return metrics;
}

test('V6: live content.json (customization-safe), blog routes, reload, Back, malformed #% slug, and missing-post error banner', async ({ page }) => {
  const guards = attachNetworkAndErrorGuards(page);

  await page.addInitScript(() => {
    (window as unknown as { __PANY_RUN_SDK__: unknown }).__PANY_RUN_SDK__ = {
      async navigateToGame() {
        throw new Error('host_unavailable');
      },
      async navigateToRunPage() {
        throw new Error('host_unavailable');
      },
    };
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LIVE_CONTENT.creator);
  if (LIVE_CONTENT.games.length === 0) {
    await expect(page.getByRole('heading', { name: 'No games listed yet' })).toBeVisible();
  } else {
    for (const game of LIVE_CONTENT.games) {
      await expect(page.getByRole('heading', { name: game.name })).toBeVisible();
    }
  }
  await assertTargetsAndNoOverflow(page);

  // Navigate to blog list and verify 44px targets & keyboard reach
  await page.getByRole('link', { name: 'Blog', exact: true }).click();
  await expect(page).toHaveURL(/#\/blog$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(`Updates from ${LIVE_CONTENT.creator}`);
  await assertTargetsAndNoOverflow(page);

  // Open latest post and verify direct reload + browser Back
  const firstPost = LIVE_CONTENT.posts[0];
  if (firstPost) {
    await page.getByRole('link', { name: 'Read', exact: true }).first().click();
    await expect(page).toHaveURL(new RegExp(`#/blog/${firstPost.slug}$`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(firstPost.title);
    await assertTargetsAndNoOverflow(page);

    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(firstPost.title);

    await page.goBack();
    await expect(page).toHaveURL(/#\/blog$/);
  }

  // Malformed percent-encoded blog route must NOT leave the page blank
  await page.goto('/#/blog/%');
  await expect(page.getByRole('heading', { name: 'Post not found' })).toBeVisible();

  // Trigger Creator Profile failure ON the missing-post screen -> alert banner MUST render and receive focus
  await page.getByRole('button', { name: 'Creator Profile' }).click();
  await expect(page.getByRole('alert')).toContainText(`Could not open @${LIVE_CONTENT.username}'s RUN profile`);
  await expect(page.getByRole('button', { name: 'Dismiss' })).toBeFocused();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // Return link works from missing-post view
  await page.getByRole('link', { name: 'All blog posts' }).click();
  await expect(page).toHaveURL(/#\/blog$/);

  expect(guards.errors).toEqual([]);
  expect(guards.externalRequests).toEqual([]);
});

test('V6: real SDK mapping (navigateToGame + navigateToRunPage), Empty/Loading/Error+Retry, focus retention, trace, and 5 viewports', async ({ context, page }) => {
  await context.tracing.start({ screenshots: true, snapshots: true });
  const guards = attachNetworkAndErrorGuards(page);

  await page.addInitScript(() => {
    const log: Array<{ method: string; arg: unknown }> = [];
    (window as unknown as Record<string, unknown>).__SDK_LOG__ = log;
    (window as unknown as Record<string, unknown>).__SDK_FAIL_NEXT__ = false;
    // Inject at the exact RundotGameAPI method boundary so runNavigation.ts maps { page: 'profile', username }
    (window as unknown as { __PANY_RUN_SDK__: unknown }).__PANY_RUN_SDK__ = {
      async navigateToGame(gameId: string) {
        if ((window as unknown as { __SDK_FAIL_NEXT__: boolean }).__SDK_FAIL_NEXT__) {
          (window as unknown as { __SDK_FAIL_NEXT__: boolean }).__SDK_FAIL_NEXT__ = false;
          throw new Error('host_unavailable');
        }
        log.push({ method: 'navigateToGame', arg: gameId });
      },
      async navigateToRunPage(destination: unknown) {
        log.push({ method: 'navigateToRunPage', arg: destination });
      },
    };
  });

  // 1. Loading state -> HTTP 500 Error state -> Retry -> Empty games state -> Populated games state
  let attempt = 0;
  await page.route('**/content.json', async (route) => {
    attempt += 1;
    if (attempt === 1) {
      await new Promise((r) => setTimeout(r, 200));
      await route.fulfill({ status: 500, body: 'server error' });
      return;
    }
    if (attempt === 2) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...SAMPLE_CONTENT, games: [] }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(SAMPLE_CONTENT),
    });
  });

  const navPromise = page.goto('/');
  await expect(page.getByRole('status')).toContainText('Loading creator hub');
  await navPromise;

  await expect(page.getByRole('alert')).toContainText('Could not load creator content');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('heading', { name: 'No games listed yet' })).toBeVisible();
  await assertTargetsAndNoOverflow(page);

  // Verify View RUN profile button on Empty Games restores focus to itself (not header) and logs SDK call
  const emptyProfileBtn = page.getByRole('button', { name: 'View RUN profile' });
  await emptyProfileBtn.click();
  await expect(emptyProfileBtn).toBeFocused();
  expect(
    await page.evaluate(() => (window as unknown as { __SDK_LOG__: Array<{ method: string; arg: unknown }> }).__SDK_LOG__),
  ).toEqual([{ method: 'navigateToRunPage', arg: { page: 'profile', username: 'panysaurusrex' } }]);

  // Reload to get populated sample content
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Clean My Pool' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Idle Sacrifice' })).toBeVisible();

  // 2. Both Play buttons + Creator Profile execute real runNavigation.ts SDK payloads and preserve focus
  const playPoolBtn = page.getByRole('button', { name: 'Play Clean My Pool' });
  await playPoolBtn.click();
  await expect(playPoolBtn).toBeFocused();

  await page.getByRole('button', { name: 'Play Idle Sacrifice' }).click();
  const profileBtn = page.getByRole('button', { name: 'Creator Profile' });
  await profileBtn.click();
  await expect(profileBtn).toBeFocused();

  const recorded = await page.evaluate(
    () => (window as unknown as { __SDK_LOG__: Array<{ method: string; arg: unknown }> }).__SDK_LOG__,
  );
  expect(recorded).toEqual([
    { method: 'navigateToGame', arg: 'hmE59lqM3Sw8q5bdvJd3' },
    { method: 'navigateToGame', arg: 'tUKPlrmZN7CLCw1erz3B' },
    { method: 'navigateToRunPage', arg: { page: 'profile', username: 'panysaurusrex' } },
  ]);

  // 3. Rejection recovery + focus on Dismiss + <= 1px layout shift on main heading
  const heroTopBefore = await page.getByRole('heading', { level: 1 }).evaluate((el) => el.getBoundingClientRect().top);
  await page.evaluate(() => {
    (window as unknown as { __SDK_FAIL_NEXT__: boolean }).__SDK_FAIL_NEXT__ = true;
  });
  await playPoolBtn.click();
  await expect(page.getByRole('alert')).toContainText('Could not open Clean My Pool');
  const heroTopAfter = await page.getByRole('heading', { level: 1 }).evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(heroTopAfter - heroTopBefore)).toBeLessThanOrEqual(1);
  await expect(page.getByRole('button', { name: 'Dismiss' })).toBeFocused();
  await page.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const heroTopAfterDismiss = await page.getByRole('heading', { level: 1 }).evaluate((el) => el.getBoundingClientRect().top);
  expect(Math.abs(heroTopAfterDismiss - heroTopBefore)).toBeLessThanOrEqual(1);

  // 4. Five responsive viewports, 44px targets, keyboard reach, screenshots
  const viewports = [
    { name: 'mobile-390x844', width: 390, height: 844 },
    { name: 'desktop-1440x900', width: 1440, height: 900 },
    { name: 'small-360x640', width: 360, height: 640 },
    { name: 'compact-390x700', width: 390, height: 700 },
    { name: 'landscape-667x375', width: 667, height: 375 },
  ] as const;

  const viewportMetrics: Array<Record<string, unknown>> = [];
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const metrics = await assertTargetsAndNoOverflow(page);
    const shotPath = join(V6_DIR, `${vp.name}-games.png`);
    await page.screenshot({ path: shotPath, fullPage: true });
    viewportMetrics.push({ ...vp, ...metrics, screenshot: shotPath });
  }

  // Capture Blog post screenshots + verify targets on mobile & desktop
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/blog/how-creator-subscriptions-work');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await assertTargetsAndNoOverflow(page);
  await page.screenshot({ path: join(V6_DIR, 'mobile-390x844-blog.png'), fullPage: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await assertTargetsAndNoOverflow(page);
  await page.screenshot({ path: join(V6_DIR, 'desktop-1440x900-blog.png'), fullPage: true });

  // Keyboard Tab reachability across Games, Blog list, and Blog post in DOM order
  await page.goto('/#/games');
  await page.locator('a.brand').focus();
  const gamesTabOrder: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press('Tab');
    gamesTabOrder.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''));
  }
  expect(gamesTabOrder).toEqual(['Games', 'Blog', 'Creator Profile', 'Play', 'Play', 'Read post']);

  await page.goto('/#/blog');
  await page.locator('a.brand').focus();
  const blogTabOrder: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('Tab');
    blogTabOrder.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''));
  }
  expect(blogTabOrder).toEqual(['Games', 'Blog', 'Creator Profile', 'Read']);

  await page.goto('/#/blog/how-creator-subscriptions-work');
  await page.locator('a.brand').focus();
  const postTabOrder: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab');
    postTabOrder.push(await page.evaluate(() => document.activeElement?.textContent?.trim() ?? ''));
  }
  expect(postTabOrder).toEqual(['Games', 'Blog', 'Creator Profile', 'Browse Games', 'All blog posts']);

  const tracePath = join(V6_DIR, 'trace.zip');
  await context.tracing.stop({ path: tracePath });

  const unexpectedErrors = guards.errors.filter(
    (msg) => !msg.includes('Failed to load resource: the server responded with a status of 500'),
  );
  expect(unexpectedErrors).toEqual([]);
  expect(guards.externalRequests).toEqual([]);

  writeFileSync(
    join(V6_DIR, 'routes.json'),
    JSON.stringify(
      {
        sha: SHA,
        sdkCalls: recorded,
        viewports: viewportMetrics,
        trace: tracePath,
        errors: unexpectedErrors,
        externalRequests: guards.externalRequests,
        hostNavigation: 'BLOCKED (pending approved RUN host deployment)',
      },
      null,
      2,
    ) + '\n',
  );
});
