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
 *   route           the eye-level view at the first stop of the main route, with roofs on (large layouts only)
 * The budget applies to the overview and roofs views. The route view is for information.
 * The run fails when a view is over budget, when a page error occurs, or when too few frames render.
 *
 *   --out <file>        JSON report (default: out/layout-meter.json)
 *   --port <n>          preview port (default: 4196)
 *   --only <regex>      measure only the layouts whose "<pack>/<layout id>" matches
 *   --max-calls <n>     draw-call budget (default from contracts/data/budgets.json: 60)
 *   --max-tris <n>      triangle budget (default from contracts/data/budgets.json: 450000)
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { catalogLayouts, launchChrome, openContextStage, PACKS_DIR, selectLayout, startPreview } from './showcase-browser.mjs'

const BUDGETS_JSON = JSON.parse(readFileSync(resolve(PACKS_DIR, 'contracts/data/budgets.json'), 'utf8'))
const DEFAULT_BUDGET = {
  drawCalls: BUDGETS_JSON.layoutOverview.maxDrawCalls,
  triangles: BUDGETS_JSON.layoutOverview.maxTriangles,
}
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
  const layouts = catalogLayouts().map(({ context, layout }) => ({
    context,
    id: layout.id,
    roofs: layout.props.some(({ hideWithRoof }) => hideWithRoof),
    large: Math.max(layout.width, layout.depth) >= 24,
  })).filter(({ context, id }) => !only || only.test(`${context}/${id}`))
  if (layouts.length === 0) throw new Error(`No layouts match ${only}.`)

  const preview = await startPreview(port)
  const pageErrors = []
  const results = []
  let browser
  try {
    browser = await launchChrome()
    const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: DEVICE_SCALE })
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    await page.addInitScript(probe)
    await page.goto(preview.url, { waitUntil: 'networkidle' })
    await openContextStage(page)

    const sample = async (context, id, view) => {
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(SETTLE_MS)
      await page.evaluate(() => { window.__meter.frames = [] })
      await page.waitForTimeout(SAMPLE_MS)
      const frames = await page.evaluate(() => window.__meter.frames)
      const shadowState = await page.evaluate(() => window.__chiselShadowState ?? null)
      if (shadowState && shadowState.enabled && shadowState.autoUpdate !== false) {
        throw new Error(`${context}/${id} ${view}: static shadow map must keep gl.shadowMap.autoUpdate === false in steady state.`)
      }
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
        shadowMapSize: shadowState?.enabled ? shadowState.mapSize : 0,
        shadowAutoUpdate: shadowState?.autoUpdate ?? false,
      }
      row.overBudget = view !== 'route' && (row.drawCalls > budget.drawCalls || row.triangles > budget.triangles)
      results.push(row)
      console.log(`${row.overBudget ? 'OVER ' : 'ok   '} ${context}/${id} ${view} · ${row.drawCalls} calls · ${row.triangles} tris · p50 ${row.frameMsP50} ms · p95 ${row.frameMsP95} ms`)
    }

    for (const { context, id, roofs, large } of layouts) {
      await selectLayout(page, context, id)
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
    preview.stop()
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
