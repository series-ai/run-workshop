/**
 * Shared browser steps for the scripts that drive the built showcase (`meter-layouts.mjs`,
 * `verify-routes.mjs`). Each script starts its own preview server on its own port.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { chromium } from 'playwright'

export const REPO_ROOT = resolve(dirname(new URL(import.meta.url).pathname), '../../..')
export const PACKS_DIR = resolve(REPO_ROOT, 'tools/run-chisel-packs')
export const SHOWCASE_DIR = resolve(REPO_ROOT, 'games/run-chisel-showcase')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

/** The construction-kit layouts of the built showcase catalogs, in pack order. */
export function catalogLayouts() {
  const contexts = Object.keys(JSON.parse(readFileSync(resolve(PACKS_DIR, 'contracts/data/color-direction.json'), 'utf8')).packs)
  return contexts.flatMap((context) => {
    const catalog = JSON.parse(readFileSync(resolve(SHOWCASE_DIR, 'public/catalog', context, 'catalog.json'), 'utf8'))
    return (catalog.constructionKit?.layouts ?? []).map((layout) => ({ context, layout }))
  })
}

/** Starts `vite preview --mode local-preview` on `port` and returns its URL and a stop function. */
export async function startPreview(port, timeoutMs = 15000) {
  if (!existsSync(resolve(SHOWCASE_DIR, 'dist/index.html'))) {
    throw new Error('Missing games/run-chisel-showcase/dist. Run `npm run build:local` in games/run-chisel-showcase first.')
  }
  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--mode', 'local-preview', '--port', String(port), '--strictPort'], {
    cwd: SHOWCASE_DIR,
    stdio: 'ignore',
  })
  let exit = null
  server.on('exit', (code) => { exit = code })
  const url = `http://127.0.0.1:${port}/`
  const deadline = Date.now() + timeoutMs
  while (!(await fetch(url).then((r) => r.ok).catch(() => false))) {
    if (exit !== null) throw new Error(`The preview server exited with code ${exit}. Is port ${port} free?`)
    if (Date.now() > deadline) {
      server.kill()
      throw new Error(`Timed out waiting for the preview server at ${url}.`)
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  return { url, stop: () => server.kill() }
}

/** Headless Chrome with Metal ANGLE, so WebGL renders on the GPU. */
export function launchChrome() {
  return chromium.launch({
    headless: true,
    executablePath: existsSync(CHROME) ? CHROME : undefined,
    args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'],
  })
}

export async function openContextStage(page) {
  await page.getByRole('navigation', { name: 'Workshop sections' }).getByRole('button', { name: /Context Stage/ }).click()
}

export async function waitForScene(page) {
  await page.getByRole('status').filter({ hasText: 'Loading scene' }).waitFor({ state: 'hidden' })
  await page.waitForLoadState('networkidle')
}

/** Selects a pack in the scene picker, then one of its construction-kit layouts. */
export async function selectLayout(page, context, id) {
  await page.getByRole('group', { name: 'Scene' }).getByRole('button', { name: new RegExp(`^${context}$`, 'i') }).click()
  await waitForScene(page)
  await page.getByLabel('Layout', { exact: true }).selectOption(id)
  await waitForScene(page)
}
