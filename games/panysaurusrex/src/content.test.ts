import { describe, expect, it } from 'vitest';
import { formatDisplayDate, parseContent, parseISODate, parseRoute, parseRunGameId, parseRunUsername, parseSlug } from './content';

const VALID_SAMPLE = {
  creator: 'panysaurusrex',
  username: 'panysaurusrex',
  intro: 'One weekly RUN Player Subscription across participating games.',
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
      slug: 'first-post',
      date: '2026-12-16',
      title: 'Where to find your frames',
      summary: 'A quick guide to seeing active subscriber frames.',
      paragraphs: ['Finish a pool to see the sunset frame.', 'Open a chest to see the ember frame.'],
    },
    {
      slug: 'newer-post',
      date: '2026-12-21',
      title: 'One plan across games',
      summary: 'How creator subscriptions work.',
      paragraphs: ['Subscribe once in RUN to unlock perks across participating games.'],
    },
  ],
};

describe('content boundary validation', () => {
  it('parses valid content and sorts posts newest first', () => {
    const parsed = parseContent(VALID_SAMPLE);
    expect(parsed.creator).toBe('panysaurusrex');
    expect(parsed.games).toHaveLength(2);
    expect(parsed.posts.map((p) => p.slug)).toEqual(['newer-post', 'first-post']);
    expect(formatDisplayDate(parsed.posts[0]!.date)).toBe('Dec 21, 2026');
  });

  it('allows an empty games list for pre-launch public state', () => {
    const parsed = parseContent({ ...VALID_SAMPLE, games: [] });
    expect(parsed.games).toHaveLength(0);
  });

  it('rejects duplicate game slugs', () => {
    expect(() =>
      parseContent({
        ...VALID_SAMPLE,
        games: [VALID_SAMPLE.games[0], VALID_SAMPLE.games[0]],
      }),
    ).toThrow(/duplicate slug/);
  });

  it('rejects duplicate post slugs', () => {
    expect(() =>
      parseContent({
        ...VALID_SAMPLE,
        posts: [VALID_SAMPLE.posts[0], VALID_SAMPLE.posts[0]],
      }),
    ).toThrow(/duplicate slug/);
  });

  it('rejects invalid or reserved RUN game IDs and usernames (including periods, @, and reserved routes)', () => {
    expect(() => parseRunGameId('bad id!', 'gameId')).toThrow(/invalid RUN gameId/);
    expect(() => parseRunGameId('short', 'gameId')).toThrow(/invalid RUN gameId/);
    expect(() => parseRunUsername('@panysaurusrex', 'username')).toThrow(/invalid or reserved RUN username/);
    expect(() => parseRunUsername('pany.rex', 'username')).toThrow(/invalid or reserved RUN username/);
    expect(() => parseRunUsername('settings', 'username')).toThrow(/invalid or reserved RUN username/);
    expect(parseRunUsername('a', 'username')).toBe('a');
  });

  it('safely parses malformed blog hash routes without throwing URIError', () => {
    expect(parseRoute('#/blog/%')).toEqual({ kind: 'post', slug: '%' });
    expect(parseRoute('#/blog/hello-world')).toEqual({ kind: 'post', slug: 'hello-world' });
    expect(parseRoute('#/games')).toEqual({ kind: 'games' });
  });

  it('rejects invalid dates, slugs, unknown keys, and empty paragraphs', () => {
    expect(() => parseISODate('2026-02-30', 'date')).toThrow(/invalid calendar date/);
    expect(() => parseISODate('12/21/2026', 'date')).toThrow(/expected YYYY-MM-DD/);
    expect(() => parseSlug('Bad Slug', 'slug')).toThrow(/invalid slug/);
    expect(() => parseContent({ ...VALID_SAMPLE, extra: true })).toThrow(/unexpected key/);
    expect(() =>
      parseContent({
        ...VALID_SAMPLE,
        posts: [{ ...VALID_SAMPLE.posts[0], paragraphs: [] }],
      }),
    ).toThrow(/non-empty array/);
  });
});
