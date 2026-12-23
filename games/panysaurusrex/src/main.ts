import './styles.css';
import {
  fetchContent,
  formatDisplayDate,
  parseRoute,
  type Content,
  type Post,
  type PublicGame,
  type Route,
  type RunGameId,
} from './content';
import { openCreatorProfileInRun, openGameInRun } from './runNavigation';

type LoadState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'ready'; readonly content: Content };

type FocusRestore =
  | { readonly kind: 'focus-id'; readonly focusId: string }
  | { readonly kind: 'alert' }
  | { readonly kind: 'main' }
  | null;

let loadState: LoadState = { kind: 'loading' };
let route: Route = typeof window !== 'undefined' ? parseRoute(window.location.hash) : { kind: 'games' };
let navError: string | null = null;
let busyAction: string | null = null;
let requestCounter = 0;

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderCardArt(game: PublicGame, index: number): string {
  const lower = `${game.slug} ${game.name}`.toLowerCase();
  if (lower.includes('pool') || lower.includes('water') || lower.includes('aqua')) {
    return `<svg class="game-art" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="600" height="180" fill="#63d5db"/>
      <circle cx="430" cy="50" r="38" fill="#ffde8f"/>
      <path fill="#1485ac" d="M0 95Q70 65 140 95T280 95T420 95T560 95L600 88V180H0Z"/>
      <path fill="none" stroke="#61e5d5" stroke-width="10" d="M0 132Q70 102 140 132T280 132T420 132T560 132L600 125"/>
      <g transform="translate(300 92) rotate(-14)">
        <ellipse rx="88" ry="44" fill="none" stroke="#fff3d8" stroke-width="28"/>
        <ellipse rx="88" ry="44" fill="none" stroke="#ff704d" stroke-width="28" stroke-dasharray="54 88"/>
      </g>
    </svg>`;
  }
  if (lower.includes('sacrifice') || lower.includes('ember') || lower.includes('island')) {
    return `<svg class="game-art" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="600" height="180" fill="#ce5f56"/>
      <circle cx="420" cy="52" r="40" fill="#ffde8f"/>
      <path fill="#542955" d="M0 69 85 19 175 81 252 41 361 91 488 32 600 91V180H0Z"/>
      <path fill="#281d43" d="M0 110 102 75 252 131 426 89 600 105V180H0Z"/>
      <g fill="#30203b" stroke="#ffc275" stroke-width="6">
        <path d="M230 143v-37q0-44 44-44h52q44 0 44 44v37Z"/>
        <path d="M230 99h140M264 67v75M336 67v75"/>
      </g>
      <rect x="285" y="92" width="30" height="22" rx="4" fill="#ffd479"/>
    </svg>`;
  }
  const palettes = [
    ['#1e3a5f', '#2f6f9f', '#ffd479'],
    ['#2a224d', '#6e3f7f', '#ffae70'],
    ['#173d3a', '#2b8a78', '#8ff0d1'],
  ] as const;
  const [sky, hill, orb] = palettes[index % palettes.length] ?? palettes[0];
  return `<svg class="game-art" viewBox="0 0 600 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="600" height="180" fill="${sky}"/>
    <circle cx="445" cy="54" r="34" fill="${orb}"/>
    <path fill="${hill}" d="M0 124Q130 68 270 114T600 98V180H0Z"/>
    <rect x="242" y="72" width="116" height="68" rx="18" fill="#0d1622" stroke="${orb}" stroke-width="5"/>
    <polygon points="290,90 290,122 320,106" fill="${orb}"/>
  </svg>`;
}

function renderHeader(content: Content | null): string {
  const brandName = content ? escapeHtml(content.creator) : 'Creator Hub';
  const gamesCurrent = route.kind === 'games' ? ' aria-current="page"' : '';
  const blogCurrent = route.kind === 'blog' || route.kind === 'post' ? ' aria-current="page"' : '';
  const profileDisabled = !content || busyAction === 'profile' ? ' disabled' : '';
  return `<header class="site-header">
    <div class="header-inner">
      <a class="brand" href="#/games">
        <span class="brand-mark" aria-hidden="true"></span>
        <span>${brandName}</span>
      </a>
      <nav class="nav-group" aria-label="Primary">
        <a class="btn btn-nav" href="#/games"${gamesCurrent}>Games</a>
        <a class="btn btn-nav" href="#/blog"${blogCurrent}>Blog</a>
        <button type="button" class="btn btn-ghost" data-action="profile" data-focus-id="profile-header"${profileDisabled}>
          ${busyAction === 'profile' ? 'Opening…' : 'Creator Profile'}
        </button>
      </nav>
    </div>
  </header>`;
}

function renderNavError(): string {
  if (!navError) return '';
  return `<div class="alert-banner" role="alert">
    <p>${escapeHtml(navError)}</p>
    <button type="button" class="btn btn-ghost" data-action="dismiss-error">Dismiss</button>
  </div>`;
}

function renderGamesView(content: Content): string {
  const latestPost = content.posts[0];
  const gameSection =
    content.games.length === 0
      ? `<section class="state-card" role="status" aria-label="No games listed">
          <p class="eyebrow">Coming soon</p>
          <h2>No games listed yet</h2>
          <p>Participating games appear here once their titles, artwork, and perks are cleared for public listing. Follow @${escapeHtml(content.username)} in RUN or read the blog for updates.</p>
          <div class="state-actions">
            <button type="button" class="btn btn-primary" data-action="profile" data-focus-id="profile-empty"${busyAction === 'profile' ? ' disabled' : ''}>View RUN profile</button>
            <a class="btn btn-ghost" href="#/blog">Read the blog</a>
          </div>
        </section>`
      : `<section class="cards-grid" aria-label="Participating games">
          ${content.games
            .map((game, index) => {
              const isBusy = busyAction === `play:${game.gameId}`;
              return `<article class="game-card" data-game-slug="${escapeHtml(game.slug)}">
                ${renderCardArt(game, index)}
                <div class="game-body">
                  <div class="game-meta">
                    <h2>${escapeHtml(game.name)}</h2>
                    <p>${escapeHtml(game.benefit)}</p>
                  </div>
                  <button
                    type="button"
                    class="btn btn-primary"
                    data-action="play"
                    data-focus-id="play:${escapeHtml(game.gameId)}"
                    data-game-id="${escapeHtml(game.gameId)}"
                    data-game-name="${escapeHtml(game.name)}"
                    aria-label="Play ${escapeHtml(game.name)}"
                    ${isBusy ? 'disabled' : ''}
                  >${isBusy ? 'Opening…' : 'Play'}</button>
                </div>
              </article>`;
            })
            .join('')}
        </section>`;

  const teaser = latestPost
    ? `<aside class="blog-teaser" aria-label="Latest blog post">
        <div>
          <p class="eyebrow">From the blog · ${escapeHtml(formatDisplayDate(latestPost.date))}</p>
          <h2>${escapeHtml(latestPost.title)}</h2>
          <p>${escapeHtml(latestPost.summary)}</p>
        </div>
        <a class="btn btn-ghost" href="#/blog/${encodeURIComponent(latestPost.slug)}">Read post</a>
      </aside>`
    : '';

  return `<section class="hero">
    <p class="eyebrow">RUN Player Subscription · Creator Hub</p>
    <h1>${escapeHtml(content.creator)}</h1>
    <p class="hero-lead">${escapeHtml(content.intro)}</p>
  </section>
  ${gameSection}
  ${teaser}`;
}

function renderBlogListView(content: Content): string {
  const postsHtml =
    content.posts.length === 0
      ? `<section class="state-card" role="status">
          <h2>No posts yet</h2>
          <p>Check back later for studio notes and game benefit updates.</p>
          <div class="state-actions">
            <a class="btn btn-primary" href="#/games">Back to Games</a>
          </div>
        </section>`
      : `<div class="post-list">
          ${content.posts
            .map(
              (post) => `<article class="post-card">
                <div>
                  <p class="eyebrow">${escapeHtml(formatDisplayDate(post.date))}</p>
                  <h2>${escapeHtml(post.title)}</h2>
                  <p>${escapeHtml(post.summary)}</p>
                </div>
                <a class="btn btn-primary" href="#/blog/${encodeURIComponent(post.slug)}">Read</a>
              </article>`,
            )
            .join('')}
        </div>`;

  return `<section class="hero">
    <p class="eyebrow">Studio Blog</p>
    <h1>Updates from ${escapeHtml(content.creator)}</h1>
    <p class="hero-lead">Release notes, perk guides, and behind-the-scenes posts for participating RUN games.</p>
  </section>
  ${postsHtml}`;
}

function renderPostView(content: Content, slug: string): string {
  const post: Post | undefined = content.posts.find((p) => p.slug === slug);
  if (!post) {
    return `<section class="state-card" role="status">
      <p class="eyebrow">Blog</p>
      <h2>Post not found</h2>
      <p>We could not find an article matching "${escapeHtml(slug)}".</p>
      <div class="state-actions">
        <a class="btn btn-primary" href="#/blog">All blog posts</a>
        <a class="btn btn-ghost" href="#/games">Back to Games</a>
      </div>
    </section>`;
  }

  return `<article class="article-view">
    <p class="eyebrow">Blog · ${escapeHtml(formatDisplayDate(post.date))}</p>
    <h1>${escapeHtml(post.title)}</h1>
    ${post.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
    <div class="article-actions">
      <a class="btn btn-primary" href="#/games">Browse Games</a>
      <a class="btn btn-ghost" href="#/blog">All blog posts</a>
    </div>
  </article>`;
}

function renderBody(): string {
  if (loadState.kind === 'loading') {
    return `<section class="state-card" role="status" aria-live="polite">
      <p class="eyebrow">Loading</p>
      <h2>Loading creator hub…</h2>
      <p>Fetching games and blog updates.</p>
    </section>`;
  }

  if (loadState.kind === 'error') {
    return `<section class="state-card" role="alert">
      <p class="eyebrow">Unable to load</p>
      <h2>Could not load creator content</h2>
      <p>${escapeHtml(loadState.message)}</p>
      <div class="state-actions">
        <button type="button" class="btn btn-primary" data-action="retry">Retry</button>
      </div>
    </section>`;
  }

  switch (route.kind) {
    case 'games':
      return renderGamesView(loadState.content);
    case 'blog':
      return renderBlogListView(loadState.content);
    case 'post':
      return renderPostView(loadState.content, route.slug);
  }
}

function applyFocus(restore: FocusRestore): void {
  if (!restore) return;
  if (restore.kind === 'alert') {
    document.querySelector<HTMLElement>('.alert-banner [data-action="dismiss-error"]')?.focus({ preventScroll: true });
    return;
  }
  if (restore.kind === 'main') {
    document.getElementById('main-content')?.focus({ preventScroll: true });
    return;
  }
  const target = document.querySelector<HTMLElement>(`[data-focus-id="${CSS.escape(restore.focusId)}"]`);
  if (target && !target.hasAttribute('disabled')) {
    target.focus({ preventScroll: true });
    return;
  }
  document.getElementById('main-content')?.focus({ preventScroll: true });
}

function render(restoreFocus: FocusRestore = null): void {
  const root = document.getElementById('app');
  if (!root) return;
  const content = loadState.kind === 'ready' ? loadState.content : null;
  root.innerHTML = `<div class="shell">
    ${renderHeader(content)}
    <main class="main-wrap" id="main-content" tabindex="-1">
      ${renderNavError()}
      ${renderBody()}
    </main>
    <footer class="site-footer">
      <div class="footer-inner">
        <span>Built for RUN.game · Checkout and subscription management stay in RUN.</span>
        <span>${content ? `@${escapeHtml(content.username)}` : ''}</span>
      </div>
    </footer>
  </div>`;
  applyFocus(restoreFocus);
}

async function load(restoreFocus: FocusRestore = null): Promise<void> {
  const token = ++requestCounter;
  loadState = { kind: 'loading' };
  navError = null;
  render();

  try {
    const content = await fetchContent('./content.json');
    if (token !== requestCounter) return;
    loadState = { kind: 'ready', content };
  } catch (err) {
    if (token !== requestCounter) return;
    const message = err instanceof Error ? err.message : 'Unexpected error while loading content.';
    loadState = { kind: 'error', message };
  }
  render(restoreFocus);
}

async function handleAction(target: HTMLElement): Promise<void> {
  const action = target.dataset.action;
  if (!action) return;

  if (action === 'retry') {
    await load({ kind: 'main' });
    return;
  }

  if (action === 'dismiss-error') {
    navError = null;
    render({ kind: 'main' });
    return;
  }

  if (loadState.kind !== 'ready' || busyAction !== null) return;

  if (action === 'profile') {
    const focusId = target.dataset.focusId ?? 'profile-header';
    busyAction = 'profile';
    navError = null;
    render();
    const res = await openCreatorProfileInRun(loadState.content.username);
    busyAction = null;
    if (!res.ok) {
      navError = res.message;
      render({ kind: 'alert' });
    } else {
      render({ kind: 'focus-id', focusId });
    }
    return;
  }

  if (action === 'play') {
    const gameId = target.dataset.gameId as RunGameId | undefined;
    const gameName = target.dataset.gameName ?? 'this game';
    if (!gameId) return;
    busyAction = `play:${gameId}`;
    navError = null;
    render();
    const res = await openGameInRun(gameId, gameName);
    busyAction = null;
    if (!res.ok) {
      navError = res.message;
      render({ kind: 'alert' });
    } else {
      render({ kind: 'focus-id', focusId: `play:${gameId}` });
    }
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('hashchange', () => {
    route = parseRoute(window.location.hash);
    navError = null;
    render({ kind: 'main' });
  });

  document.addEventListener('click', (event) => {
    const el = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
    if (!el) return;
    void handleAction(el);
  });

  void load();
}
