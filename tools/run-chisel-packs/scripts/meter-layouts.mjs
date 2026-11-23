#!/usr/bin/env node
/**
 * Measures the draw calls, triangles and frame interval of every construction-kit layout in the
 * built showcase, then checks the overview against the mobile layout budget.
 *
 * The script starts `vite preview --mode local-preview` and uses an S23 Ultra class viewport
 * (384 x 854 CSS px at DPR 3). It wraps the WebGL draw functions and counts each draw and its
 * triangles per animation frame. It measures three views of each layout:
 *   overview        the whole layout with roofs off (the default view)
 *   roofs           the whole layout with roofs on (only layouts with removable roofs)
 *   route           the eye-level view at the first stop of the main route (large layouts only)
 * The budget applies to the overview and roofs views. The route view is for information.
 * The run fails when a view is over budget, when a page error occurs, or when too few frames render.
 *
 *   --out <file>        JSON report (default: out/layout-meter.json)
 *   --port <n>          preview port (default: 4196)
 *   --only <regex>      measure only the layouts whose "<pack>/<layout id>" matches
 *   --max-calls <n>     draw-call budget (default: 200)
 *   --max-tris <n>      triangle budget (default: 150000)
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { chromium } from 'playwright'

const DEFAULT_BUDGET = { drawCalls: 200, triangles: 150_000 }
const VIEWPORT = { width: 384, height: 854 }
const DEVICE_SCALE = 3
const SETTLE_MS = 1500
const SAMPLE_MS = 3000
const MIN_FRAMES = 10

function parseArgs(argv) {
  const value = (flag) => {
    const i = argv.indexOf(flag)
    if (i < 0) return undefined
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) throw new Error(`${flag} requires a value.`)
    return next
  }
  const positive = (flag, fallback) => {
    const raw = value(flag)
    if (raw === undefined) return fallback
    const n = Number(raw)
    if (!Number.isInteger(n) || n <= 0) throw new Error(`${flag} requires a positive integer, not "${raw}".`)
    return n
  }
  const only = value('--only')
  return {
    outFile: resolve(value('--out') ?? 'out/layout-meter.json'),
    port: positive('--port', 4196),
    only: only ? new RegExp(only) : null,
    budget: {
      drawCalls: positive('--max-calls', DEFAULT_BUDGET.drawCalls),
      triangles: positive('--max-tris', DEFAULT_BUDGET.triangles),
    },
  }
}

async function waitForServer(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs
  while (!(await fetch(url).then((r) => r.ok).catch(() => false))) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for the preview server at ${url}.`)
    await new Promise((r) => setTimeout(r, 200))
  }
}

/** Runs in the page before the app. Counts every WebGL draw and its triangles per animation frame. */
function probe() {
  const stats = { frames: [], current: { calls: 0, tris: 0 } }
  window.__meter = stats
  const TRIANGLES = 4
  const tri = (mode, count, instances = 1) => (mode === TRIANGLES ? (count / 3) * instances : 0)
  for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    const wrap = (name, count) => {
      const original = proto[name]
      if (!original) return
      proto[name] = function (...args) { count(args); return original.apply(this, args) }
    }
    wrap('drawElements', ([mode, count]) => { stats.current.calls++; stats.current.tris += tri(mode, count) })
    wrap('drawArrays', ([mode, , count]) => { stats.current.calls++; stats.current.tris += tri(mode, count) })
    wrap('drawElementsInstanced', ([mode, count, , , n]) => { stats.current.calls++; stats.current.tris += tri(mode, count, n) })
    wrap('drawArraysInstanced', ([mode, , count, n]) => { stats.current.calls++; stats.current.tris += tri(mode, count, n) })
  }
  const tick = (t) => {
    if (stats.current.calls > 0) stats.frames.push({ t, ...stats.current })
    stats.current = { calls: 0, tris: 0 }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

async function main() {
  const { outFile, port, only, budget } = parseArgs(process.argv.slice(2))
  const repoRoot = resolve(dirname(new URL(import.meta.url).pathname), '../../..')
  const packsDir = resolve(repoRoot, 'tools/run-chisel-packs')
  const showcaseDir = resolve(repoRoot, 'games/run-chisel-showcase')
  if (!existsSync(resolve(showcaseDir, 'dist/index.html'))) {
    throw new Error('Missing games/run-chisel-showcase/dist. Run `npm run build:local` in games/run-chisel-showcase first.')
  }

  const contexts = Object.keys(JSON.parse(readFileSync(resolve(packsDir, 'contracts/data/color-direction.json'), 'utf8')).packs)
  const layouts = contexts.flatMap((context) => {
    const catalog = JSON.parse(readFileSync(resolve(showcaseDir, 'public/catalog', context, 'catalog.json'), 'utf8'))
    return (catalog.constructionKit?.layouts ?? []).map((layout) => ({
      context,
      id: layout.id,
      roofs: layout.props.some(({ hideWithRoof }) => hideWithRoof),
      large: Math.max(layout.width, layout.depth) >= 24,
    }))
  }).filter(({ context, id }) => !only || only.test(`${context}/${id}`))
  if (layouts.length === 0) throw new Error(`No layouts match ${only}.`)

  const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--mode', 'local-preview', '--port', String(port), '--strictPort'], {
    cwd: showcaseDir,
    stdio: 'ignore',
  })
  const url = `http://127.0.0.1:${port}/`
  const pageErrors = []
  const results = []
  let browser
  try {
    await waitForServer(url)
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    browser = await chromium.launch({
      headless: true,
      executablePath: existsSync(chrome) ? chrome : undefined,
      args: ['--use-gl=angle', '--use-angle=metal', '--enable-webgl', '--ignore-gpu-blocklist'],
    })
    const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: DEVICE_SCALE })
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    await page.addInitScript(probe)
    await page.goto(url, { waitUntil: 'networkidle' })
    await page.getByRole('navigation', { name: 'Workshop sections' }).getByRole('button', { name: /Context Stage/ }).click()

    const sample = async (context, id, view) => {
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(SETTLE_MS)
      await page.evaluate(() => { window.__meter.frames = [] })
      await page.waitForTimeout(SAMPLE_MS)
      const frames = await page.evaluate(() => window.__meter.frames)
      if (frames.length < MIN_FRAMES) throw new Error(`${context}/${id} ${view}: only ${frames.length} frames rendered.`)
      const intervals = frames.slice(1).map((frame, i) => frame.t - frames[i].t).sort((a, b) => a - b)
      const pct = (p) => intervals[Math.min(intervals.length - 1, Math.floor(p * intervals.length))]
      const row = {
        context,
        id,
        view,
        drawCalls: Math.max(...frames.map((frame) => frame.calls)),
        triangles: Math.round(Math.max(...frames.map((frame) => frame.tris))),
        frameMsP50: +pct(0.5).toFixed(2),
        frameMsP95: +pct(0.95).toFixed(2),
      }
      row.overBudget = view !== 'route' && (row.drawCalls > budget.drawCalls || row.triangles > budget.triangles)
      results.push(row)
      console.log(`${row.overBudget ? 'OVER ' : 'ok   '} ${context}/${id} ${view} · ${row.drawCalls} calls · ${row.triangles} tris · p50 ${row.frameMsP50} ms · p95 ${row.frameMsP95} ms`)
    }

    for (const { context, id, roofs, large } of layouts) {
      await page.getByRole('group', { name: 'Scene' }).getByRole('button', { name: new RegExp(`^${context}$`, 'i') }).click()
      await page.getByRole('status').filter({ hasText: 'Loading scene' }).waitFor({ state: 'hidden' })
      await page.getByLabel('Layout', { exact: true }).selectOption(id)
      await page.getByRole('status').filter({ hasText: 'Loading scene' }).waitFor({ state: 'hidden' })
      await sample(context, id, 'overview')
      if (roofs) {
        await page.getByRole('button', { name: 'Roofs', pressed: false, exact: true }).click()
        await sample(context, id, 'roofs')
        await page.getByRole('button', { name: 'Roofs', pressed: true, exact: true }).click()
      }
      if (large) {
        await page.getByRole('button', { name: 'Preview route', exact: true }).click()
        await sample(context, id, 'route')
        await page.getByRole('button', { name: 'Overview', exact: true }).click()
      }
    }
  } finally {
    await browser?.close()
    server.kill()
  }

  mkdirSync(dirname(outFile), { recursive: true })
  writeFileSync(outFile, JSON.stringify({ measuredAt: new Date().toISOString(), viewport: VIEWPORT, deviceScale: DEVICE_SCALE, budget, results }, null, 2) + '\n')
  console.log(`Wrote ${outFile}`)
  if (pageErrors.length) throw new Error(`Page errors: ${pageErrors.join('; ')}`)
  const over = results.filter(({ overBudget }) => overBudget)
  if (over.length) {
    throw new Error(`${over.length} layout view(s) exceed the budget of ${budget.drawCalls} draw calls and ${budget.triangles} triangles: `
      + over.map(({ context, id, view, drawCalls, triangles }) => `${context}/${id} ${view} (${drawCalls} calls, ${triangles} tris)`).join(', '))
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
