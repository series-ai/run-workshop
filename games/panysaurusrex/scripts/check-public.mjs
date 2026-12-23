import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';

const root = resolve(process.cwd());
const errors = [];

const REQUIRED_FILES = [
  'package.json',
  'public/content.json',
  'README.md',
  'NOTICES.md',
  'dist/index.html',
];

for (const file of REQUIRED_FILES) {
  if (!existsSync(join(root, file))) {
    errors.push(`Missing required file: ${file}`);
  }
}

const pkgPath = join(root, 'package.json');
if (existsSync(pkgPath)) {
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  if (pkg.license !== 'SEE LICENSE IN ../../LICENSE.md') {
    errors.push(`package.json license must be "SEE LICENSE IN ../../LICENSE.md", got "${pkg.license}"`);
  }
}

// Generic public-boundary patterns (kept free of internal repository names)
const FORBIDDEN_PATTERNS = [
  { name: 'local-home-path', re: /\/Users\/|\/home\/|C:\\Users\\|file:\/\/\//i },
  { name: 'secret-key-prefix', re: /\b(?:rk|sk_live|ghp|gho)_[A-Za-z0-9_-]{8,}/ },
  { name: 'internal-workspace-dir', re: /\.(?:plans|factory-tmp)\//i },
];

const ALLOWED_RUNTIME_ORIGINS = new Set([
  'http://www.w3.org',
  'https://www.w3.org',
  'https://run.game',
  'https://api.run.game',
  'https://studio.run.game',
  'https://run.world',
  'https://api.run.world',
  'https://cdn.run.world',
  'https://cdn.run.game',
  'https://assets.run.game',
  'https://w.run',
  'https://omw.run',
]);

const ALLOWED_DEV_LOCAL_ORIGINS = new Set([
  'http://127.0.0.1:5196',
  'http://localhost:5196',
  'http://localhost:5173',
]);

const ALLOWED_DOC_ORIGINS = new Set([
  ...ALLOWED_RUNTIME_ORIGINS,
  'https://github.com',
  'https://registry.npmjs.org',
  'https://series-1.gitbook.io',
]);

const SDK_DIST_ORIGINS = new Set([
  ...ALLOWED_RUNTIME_ORIGINS,
  'https://storage.googleapis.com',
  'https://venus-static-01293ak.web.app',
  'https://x.com',
  'https://www.reddit.com',
  'https://docs.rundot-game.com',
  'https://mock-share-url.com',
]);

// Directories excluded from public boundary scan (dev/test ephemeral output & installed deps)
const IGNORED_DIRS = new Set(['node_modules', 'test-results', 'playwright-report', '.vite', '.git']);

// Standalone image/SVG binaries are disallowed; all UI graphics are authored inline in src/
const ALLOWED_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.html', '.css', '.md', '.txt', '']);

const inventory = [];

function checkUrls(rel, text, allowSet) {
  const matches = text.match(/https?:\/\/[^\s"'`)><\\,;]+/g) ?? [];
  for (const rawUrl of matches) {
    const cleaned = rawUrl.replace(/[.)]+$/, '');
    let parsed;
    try {
      parsed = new URL(cleaned);
    } catch {
      continue;
    }
    if (!allowSet.has(parsed.origin)) {
      errors.push(`Unapproved URL origin in ${rel}: ${parsed.origin} (${cleaned})`);
    }
  }
}

function scanFile(full, rel) {
  const st = statSync(full);
  const ext = extname(full).toLowerCase();
  inventory.push({ path: rel, bytes: st.size });

  if (!ALLOWED_EXTS.has(ext)) {
    errors.push(`Unapproved asset file in public boundary: ${rel}`);
    return;
  }

  const text = readFileSync(full, 'utf8');
  if (rel !== 'scripts/check-public.mjs') {
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.re.test(text)) {
        errors.push(`Forbidden pattern (${rule.name}) found in ${rel}`);
      }
    }
  }

  if (rel === 'package-lock.json') {
    const lockJson = JSON.parse(text);
    const packages = lockJson.packages ?? {};
    for (const [pkgKey, meta] of Object.entries(packages)) {
      if (meta && typeof meta === 'object' && typeof meta.resolved === 'string') {
        if (!meta.resolved.startsWith('https://registry.npmjs.org/')) {
          errors.push(`Unsupported registry in package-lock.json for ${pkgKey}: ${meta.resolved}`);
        }
      }
    }
    return;
  }

  if (rel.startsWith('public/') || rel.startsWith('src/') || rel === 'dist/index.html') {
    checkUrls(rel, text, ALLOWED_RUNTIME_ORIGINS);
  } else if (rel.startsWith('dist/')) {
    checkUrls(rel, text, SDK_DIST_ORIGINS);
  } else if (rel === 'playwright.config.ts' || rel.startsWith('e2e/')) {
    checkUrls(rel, text, new Set([...ALLOWED_RUNTIME_ORIGINS, ...ALLOWED_DEV_LOCAL_ORIGINS]));
  } else if (rel !== 'scripts/check-public.mjs') {
    checkUrls(rel, text, ALLOWED_DOC_ORIGINS);
  }
}

function walk(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full);
      continue;
    }
    scanFile(full, relative(root, full).split(sep).join('/'));
  }
}

walk(root);

if (errors.length > 0) {
  console.error('Public boundary check FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(JSON.stringify({ ok: true, checkedFiles: inventory.length, files: inventory }, null, 2));
