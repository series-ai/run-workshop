declare const slugBrand: unique symbol;
declare const isoDateBrand: unique symbol;
declare const runGameIdBrand: unique symbol;
declare const runUsernameBrand: unique symbol;

export type Slug = string & { readonly [slugBrand]: true };
export type ISODate = string & { readonly [isoDateBrand]: true };
export type RunGameId = string & { readonly [runGameIdBrand]: true };
export type RunUsername = string & { readonly [runUsernameBrand]: true };

export type PublicGame = {
  readonly slug: Slug;
  readonly name: string;
  readonly benefit: string;
  readonly gameId: RunGameId;
};

export type Post = {
  readonly slug: Slug;
  readonly date: ISODate;
  readonly title: string;
  readonly summary: string;
  readonly paragraphs: readonly string[];
};

export type Content = {
  readonly creator: string;
  readonly username: RunUsername;
  readonly intro: string;
  readonly games: readonly PublicGame[];
  readonly posts: readonly Post[];
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const RUN_GAME_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
const RUN_USERNAME_RE = /^[A-Za-z0-9_-]{1,38}$/;
const RESERVED_RUN_USERNAMES = new Set([
  'r', 's', 'u', 'g', 'v1', 'api', 'version', 'admin', 'health', 'media',
  'billing', 'finances', 'finance', 'blog', 'catalog', 'mini', 'play', 'chat',
  'create-game', 'game', 'games', 'inbox', 'interstitialadmodal', 'jams', 'link',
  'modal', 'notifications', 'oauth', 'offerwall', 'pricing', 'profile', 'quest',
  'quests', 'rcs-modal-sandbox', 'remix', 'run-tv', 'run-vip', 'search', 'series',
  'settings', 'shares', 'store', 'studio', 'support', 'subscriptions', 'tags',
  'auth', 'login', '_next', '_expo', '_sitemap', 'assets', 'icons', 'manifests', 'preview',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNoUnknownKeys(record: Record<string, unknown>, allowed: readonly string[], label: string): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(record)) {
    if (!allowedSet.has(key)) {
      throw new Error(`${label}: unexpected key "${key}"`);
    }
  }
}

function parseNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${label}: expected a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${label}: must not be empty`);
  }
  return trimmed;
}

export function parseSlug(value: unknown, label: string): Slug {
  const str = parseNonEmptyString(value, label);
  if (!SLUG_RE.test(str)) {
    throw new Error(`${label}: invalid slug "${str}"`);
  }
  return str as Slug;
}

export function parseISODate(value: unknown, label: string): ISODate {
  const str = parseNonEmptyString(value, label);
  const match = ISO_DATE_RE.exec(str);
  if (!match) {
    throw new Error(`${label}: expected YYYY-MM-DD date, got "${str}"`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new Error(`${label}: invalid calendar date "${str}"`);
  }
  return str as ISODate;
}

export function parseRunGameId(value: unknown, label: string): RunGameId {
  const str = parseNonEmptyString(value, label);
  if (!RUN_GAME_ID_RE.test(str)) {
    throw new Error(`${label}: invalid RUN gameId "${str}"`);
  }
  return str as RunGameId;
}

export function parseRunUsername(value: unknown, label: string): RunUsername {
  const str = parseNonEmptyString(value, label);
  if (str.startsWith('@') || !RUN_USERNAME_RE.test(str) || RESERVED_RUN_USERNAMES.has(str.toLowerCase())) {
    throw new Error(`${label}: invalid or reserved RUN username "${str}" (use 1-38 letters, digits, _ or -; omit @)`);
  }
  return str as RunUsername;
}

function parseGame(raw: unknown, index: number): PublicGame {
  const label = `games[${index}]`;
  if (!isRecord(raw)) {
    throw new Error(`${label}: expected an object`);
  }
  assertNoUnknownKeys(raw, ['slug', 'name', 'benefit', 'gameId'], label);
  return Object.freeze({
    slug: parseSlug(raw.slug, `${label}.slug`),
    name: parseNonEmptyString(raw.name, `${label}.name`),
    benefit: parseNonEmptyString(raw.benefit, `${label}.benefit`),
    gameId: parseRunGameId(raw.gameId, `${label}.gameId`),
  });
}

function parsePost(raw: unknown, index: number): Post {
  const label = `posts[${index}]`;
  if (!isRecord(raw)) {
    throw new Error(`${label}: expected an object`);
  }
  assertNoUnknownKeys(raw, ['slug', 'date', 'title', 'summary', 'paragraphs'], label);
  if (!Array.isArray(raw.paragraphs) || raw.paragraphs.length === 0) {
    throw new Error(`${label}.paragraphs: expected a non-empty array of strings`);
  }
  const paragraphs = raw.paragraphs.map((p, i) => parseNonEmptyString(p, `${label}.paragraphs[${i}]`));
  return Object.freeze({
    slug: parseSlug(raw.slug, `${label}.slug`),
    date: parseISODate(raw.date, `${label}.date`),
    title: parseNonEmptyString(raw.title, `${label}.title`),
    summary: parseNonEmptyString(raw.summary, `${label}.summary`),
    paragraphs: Object.freeze(paragraphs),
  });
}

export function parseContent(raw: unknown): Content {
  if (!isRecord(raw)) {
    throw new Error('content: expected a JSON object');
  }
  assertNoUnknownKeys(raw, ['creator', 'username', 'intro', 'games', 'posts'], 'content');
  if (!Array.isArray(raw.games)) {
    throw new Error('content.games: expected an array');
  }
  if (!Array.isArray(raw.posts)) {
    throw new Error('content.posts: expected an array');
  }

  const games = raw.games.map((item, idx) => parseGame(item, idx));
  const gameSlugs = new Set<string>();
  for (const game of games) {
    if (gameSlugs.has(game.slug)) {
      throw new Error(`content.games: duplicate slug "${game.slug}"`);
    }
    gameSlugs.add(game.slug);
  }

  const posts = raw.posts.map((item, idx) => parsePost(item, idx));
  const postSlugs = new Set<string>();
  for (const post of posts) {
    if (postSlugs.has(post.slug)) {
      throw new Error(`content.posts: duplicate slug "${post.slug}"`);
    }
    postSlugs.add(post.slug);
  }

  const sortedPosts = [...posts].sort((a, b) => b.date.localeCompare(a.date));

  return Object.freeze({
    creator: parseNonEmptyString(raw.creator, 'content.creator'),
    username: parseRunUsername(raw.username, 'content.username'),
    intro: parseNonEmptyString(raw.intro, 'content.intro'),
    games: Object.freeze(games),
    posts: Object.freeze(sortedPosts),
  });
}

export async function fetchContent(url = './content.json', fetchImpl: typeof fetch = fetch): Promise<Content> {
  const response = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`Failed to load content (${response.status})`);
  }
  const raw: unknown = await response.json();
  return parseContent(raw);
}

export type Route =
  | { readonly kind: 'games' }
  | { readonly kind: 'blog' }
  | { readonly kind: 'post'; readonly slug: string };

export function parseRoute(hash: string): Route {
  const cleaned = hash.replace(/^#/, '').replace(/^\/+/, '').replace(/\/+$/, '');
  if (cleaned === '' || cleaned === 'games') {
    return { kind: 'games' };
  }
  if (cleaned === 'blog') {
    return { kind: 'blog' };
  }
  if (cleaned.startsWith('blog/')) {
    const rawSlug = cleaned.slice('blog/'.length);
    try {
      const slug = decodeURIComponent(rawSlug);
      return { kind: 'post', slug };
    } catch {
      return { kind: 'post', slug: rawSlug };
    }
  }
  return { kind: 'games' };
}

export function formatDisplayDate(date: ISODate): string {
  const [y, m, d] = date.split('-').map(Number);
  const utc = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, d ?? 1));
  return utc.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}
