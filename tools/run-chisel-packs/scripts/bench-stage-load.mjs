#!/usr/bin/env node
/**
 * Measures real CPU submit time, WebGL2 GPU hardware time (EXT_disjoint_timer_query_webgl2),
 * draw calls, and triangles on:
 *   1. The synthetic StageLoadBench curve (triangles vs frame time, draw calls vs frame time,
 *      and single directional sun shadow map cost).
 *   2. The heaviest real construction-kit views in Context Stage.
 *   3. The 64-avatar S23 Ultra Perf Bench (mobile policy ON vs OFF) as a device calibration point.
 *
 * Usage:
 *   node scripts/bench-stage-load.mjs --port 5182 --out /tmp/chisel-budget/bench-before.json
 *   node scripts/bench-stage-load.mjs --port 5182 --layouts-only --out /tmp/chisel-budget/bench-after-layouts.json
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { launchChrome, openContextStage, selectLayout, startPreview } from './showcase-browser.mjs'

const VIEWPORT = { width: 384, height: 854 }
const DEVICE_SCALE = 3
const SETTLE_MS = 900
const SAMPLE_MS = 1800

const HEAVY_LAYOUTS = [
  ['medieval', 'harrowgate'],
  ['medieval', 'bellwater'],
  ['sim', 'kestrel_cross'],
  ['sim', 'halden_viaduct'],
  ['cyberpunk', 'mercy_line'],
  ['ww2', 'kestrel-head-front'],
  ['monsters', 'bellfounders-vigil'],
]

function parseArgs(argv) {
  const value = (flag) => {
    const i = argv.indexOf(flag)
    return i >= 0 ? argv[i + 1] : undefined
  }
  return {
    port: Number(value('--port') ?? 5182),
    outFile: resolve(value('--out') ?? 'out/stage-load-bench.json'),
    layoutsOnly: argv.includes('--layouts-only'),
    syntheticOnly: argv.includes('--synthetic-only'),
  }
}

/**
 * Injected before page scripts. Measures per-frame:
 *  - drawCalls & triangles via WebGL draw call hooks
 *  - cpuMs: JS wall-clock duration of the rAF callback that emitted WebGL draws
 *  - gpuMs: hardware GPU time via EXT_disjoint_timer_query_webgl2 (TIME_ELAPSED_EXT)
 *  - rafMs: frame-to-frame rAF interval
 */
function installPerfProbe() {
  const state = {
    gl: null,
    ext: null,
    renderer: '',
    pendingQueries: [],
    current: { calls: 0, tris: 0 },
    frames: [],
    gpuSamples: [],
  }
  window.__bench = state

  const origGetContext = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (type, attrs) {
    const ctx = origGetContext.call(this, type, attrs)
    if (ctx && (type === 'webgl2' || type === 'webgl')) {
      state.gl = ctx
      state.ext = type === 'webgl2' ? ctx.getExtension('EXT_disjoint_timer_query_webgl2') : null
      const dbg = ctx.getExtension('WEBGL_debug_renderer_info')
      state.renderer = dbg ? ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER)
    }
    return ctx
  }

  const TRIANGLES = 4
  const tri = (mode, count, instances = 1) => (mode === TRIANGLES ? (count / 3) * instances : 0)
  for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
    const wrap = (name, fn) => {
      const orig = proto[name]
      if (!orig) return
      proto[name] = function (...args) {
        fn(args)
        return orig.apply(this, args)
      }
    }
    wrap('drawElements', ([mode, count]) => { state.current.calls++; state.current.tris += tri(mode, count) })
    wrap('drawArrays', ([mode, , count]) => { state.current.calls++; state.current.tris += tri(mode, count) })
    wrap('drawElementsInstanced', ([mode, count, , , n]) => { state.current.calls++; state.current.tris += tri(mode, count, n) })
    wrap('drawArraysInstanced', ([mode, , count, n]) => { state.current.calls++; state.current.tris += tri(mode, count, n) })
  }

  const pollQueries = () => {
    const { gl, ext, pendingQueries } = state
    if (!gl || !ext || pendingQueries.length === 0) return
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT)
    while (pendingQueries.length > 0) {
      const q = pendingQueries[0]
      const available = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)
      if (!available) break
      pendingQueries.shift()
      if (!disjoint) {
        const ns = gl.getQueryParameter(q, gl.QUERY_RESULT)
        state.gpuSamples.push(ns / 1e6)
      }
      gl.deleteQuery(q)
    }
  }

  const origRaf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = function (cb) {
    return origRaf((ts) => {
      pollQueries()
      state.current = { calls: 0, tris: 0 }
      const { gl, ext } = state
      let q = null
      if (gl && ext && state.pendingQueries.length < 16) {
        try {
          q = gl.createQuery()
          gl.beginQuery(ext.TIME_ELAPSED_EXT, q)
        } catch {
          q = null
        }
      }
      const t0 = performance.now()
      try {
        cb(ts)
      } finally {
        const cpuMs = performance.now() - t0
        if (q && gl && ext) {
          try {
            gl.endQuery(ext.TIME_ELAPSED_EXT)
            if (state.current.calls > 0) state.pendingQueries.push(q)
            else gl.deleteQuery(q)
          } catch {
            // ignore context loss on navigation
          }
        }
        if (state.current.calls > 0) {
          state.frames.push({ t: ts, cpuMs, calls: state.current.calls, tris: state.current.tris })
        }
      }
    })
  }
}

function summarize(raw) {
  const pct = (arr, p) => {
    if (arr.length === 0) return null
    const sorted = [...arr].sort((a, b) => a - b)
    return +sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(3)
  }
  const mean = (arr) => arr.length ? +(arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(3) : null
  const rafs = raw.frames.slice(1).map((f, i) => f.t - raw.frames[i].t)
  const cpus = raw.frames.map((f) => f.cpuMs)
  const gpus = raw.gpuSamples
  return {
    frames: raw.frames.length,
    gpuSamples: gpus.length,
    drawCalls: Math.max(...raw.frames.map((f) => f.calls)),
    triangles: Math.round(Math.max(...raw.frames.map((f) => f.tris))),
    cpuMsP50: pct(cpus, 0.5),
    cpuMsP95: pct(cpus, 0.95),
    cpuMsMean: mean(cpus),
    gpuMsP50: pct(gpus, 0.5),
    gpuMsP95: pct(gpus, 0.95),
    gpuMsMean: mean(gpus),
    rafMsP50: pct(rafs, 0.5),
    rafMsP95: pct(rafs, 0.95),
    renderer: raw.renderer,
  }
}

async function samplePage(page, label, settleMs = SETTLE_MS, sampleMs = SAMPLE_MS) {
  await page.waitForTimeout(settleMs)
  await page.evaluate(() => {
    window.__bench.frames = []
    window.__bench.gpuSamples = []
  })
  await page.waitForTimeout(sampleMs)
  const raw = await page.evaluate(() => ({
    frames: window.__bench.frames,
    gpuSamples: window.__bench.gpuSamples,
    renderer: window.__bench.renderer,
  }))
  if (raw.frames.length < 5) throw new Error(`${label}: only ${raw.frames.length} frames rendered.`)
  const stats = summarize(raw)
  console.log(
    `${label.padEnd(46)} | calls=${String(stats.drawCalls).padStart(4)} | tris=${String(stats.triangles).padStart(7)} | cpuP50=${String(stats.cpuMsP50).padStart(6)}ms (p95=${String(stats.cpuMsP95).padStart(6)}ms) | gpuP50=${String(stats.gpuMsP50 ?? 'n/a').padStart(6)}ms (p95=${String(stats.gpuMsP95 ?? 'n/a').padStart(6)}ms) | rafP50=${stats.rafMsP50}ms`,
  )
  return stats
}

async function main() {
  const { port, outFile, layoutsOnly, syntheticOnly } = parseArgs(process.argv.slice(2))
  const preview = await startPreview(port)
  const report = {
    measuredAt: new Date().toISOString(),
    viewport: VIEWPORT,
    deviceScale: DEVICE_SCALE,
    renderer: '',
    synthetic: [],
    heavyLayouts: [],
    perfBench: [],
  }
  let browser
  try {
    browser = await launchChrome()
    const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: DEVICE_SCALE })
    const errors = []
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.addInitScript(installPerfProbe)

    if (!layoutsOnly) {
      console.log('=== Synthetic Curve: Triangles vs Time (fixed calls=10, batched) ===')
      for (const tris of [50_000, 150_000, 300_000, 450_000, 600_000, 900_000]) {
        await page.goto(`${preview.url}?bench=load&tris=${tris}&calls=10&shadow=0`, { waitUntil: 'networkidle' })
        const s = await samplePage(page, `tris-sweep calls=10 tris=${tris}`)
        report.renderer ||= s.renderer
        report.synthetic.push({ group: 'tris-batched', requestedTris: tris, requestedCalls: 10, shadow: false, shadowSize: 0, lighting: 'standard', ...s })
      }

      console.log('=== Synthetic Curve: Triangles vs Time (fixed calls=150, unbatched) ===')
      for (const tris of [150_000, 300_000, 450_000, 600_000]) {
        await page.goto(`${preview.url}?bench=load&tris=${tris}&calls=150&shadow=0`, { waitUntil: 'networkidle' })
        const s = await samplePage(page, `tris-sweep calls=150 tris=${tris}`)
        report.synthetic.push({ group: 'tris-unbatched', requestedTris: tris, requestedCalls: 150, shadow: false, shadowSize: 0, lighting: 'standard', ...s })
      }

      console.log('=== Synthetic Curve: Draw Calls vs Time (fixed tris=150,000) ===')
      for (const calls of [1, 10, 50, 100, 200, 400, 800]) {
        await page.goto(`${preview.url}?bench=load&tris=150000&calls=${calls}&shadow=0`, { waitUntil: 'networkidle' })
        const s = await samplePage(page, `calls-sweep tris=150k calls=${calls}`)
        report.synthetic.push({ group: 'calls-150k', requestedTris: 150_000, requestedCalls: calls, shadow: false, shadowSize: 0, lighting: 'standard', ...s })
      }

      console.log('=== Synthetic Curve: Draw Calls vs Time (fixed tris=450,000) ===')
      for (const calls of [1, 10, 50, 100, 200, 400]) {
        await page.goto(`${preview.url}?bench=load&tris=450000&calls=${calls}&shadow=0`, { waitUntil: 'networkidle' })
        const s = await samplePage(page, `calls-sweep tris=450k calls=${calls}`)
        report.synthetic.push({ group: 'calls-450k', requestedTris: 450_000, requestedCalls: calls, shadow: false, shadowSize: 0, lighting: 'standard', ...s })
      }

      console.log('=== Synthetic Curve: Sun Shadow Map (2048x2048 PCFSoft, batched calls=10) ===')
      for (const tris of [150_000, 300_000, 450_000, 600_000]) {
        await page.goto(`${preview.url}?bench=load&tris=${tris}&calls=10&shadow=1&shadowSize=2048`, { waitUntil: 'networkidle' })
        const s = await samplePage(page, `shadow-2048 calls=10 tris=${tris}`)
        report.synthetic.push({ group: 'shadow-2048-batched', requestedTris: tris, requestedCalls: 10, shadow: true, shadowSize: 2048, lighting: 'standard', ...s })
      }

      console.log('=== Synthetic Curve: Sun Shadow Map (1024x1024 PCFSoft, batched calls=10) ===')
      for (const tris of [150_000, 300_000, 450_000, 600_000]) {
        await page.goto(`${preview.url}?bench=load&tris=${tris}&calls=10&shadow=1&shadowSize=1024`, { waitUntil: 'networkidle' })
        const s = await samplePage(page, `shadow-1024 calls=10 tris=${tris}`)
        report.synthetic.push({ group: 'shadow-1024-batched', requestedTris: tris, requestedCalls: 10, shadow: true, shadowSize: 1024, lighting: 'standard', ...s })
      }

      console.log('=== Synthetic Curve: Sun Shadow Map (2048x2048 PCFSoft, unbatched calls=150) ===')
      for (const tris of [150_000, 300_000, 450_000]) {
        await page.goto(`${preview.url}?bench=load&tris=${tris}&calls=150&shadow=1&shadowSize=2048`, { waitUntil: 'networkidle' })
        const s = await samplePage(page, `shadow-2048 calls=150 tris=${tris}`)
        report.synthetic.push({ group: 'shadow-2048-unbatched', requestedTris: tris, requestedCalls: 150, shadow: true, shadowSize: 2048, lighting: 'standard', ...s })
      }

      console.log('=== Synthetic Curve: Fast vs Standard Shader (450k tris, calls=10) ===')
      for (const shadow of [0, 1]) {
        await page.goto(`${preview.url}?bench=load&tris=450000&calls=10&shadow=${shadow}&lighting=fast`, { waitUntil: 'networkidle' })
        const s = await samplePage(page, `fast-shader calls=10 tris=450k shadow=${shadow}`)
        report.synthetic.push({ group: 'fast-shader', requestedTris: 450_000, requestedCalls: 10, shadow: Boolean(shadow), shadowSize: shadow ? 2048 : 0, lighting: 'fast', ...s })
      }
    }

    if (!syntheticOnly) {
      console.log('=== Heavy Context Stage Layouts ===')
      await page.goto(preview.url, { waitUntil: 'networkidle' })
      await openContextStage(page)
      for (const [context, id] of HEAVY_LAYOUTS) {
        await selectLayout(page, context, id)
        const ov = await samplePage(page, `${context}/${id} overview`, 1200, 1800)
        report.renderer ||= ov.renderer
        report.heavyLayouts.push({ context, id, view: 'overview', ...ov })

        const roofsBtn = page.getByRole('button', { name: 'Roofs', exact: true })
        if (await roofsBtn.count()) {
          await roofsBtn.click()
          const rf = await samplePage(page, `${context}/${id} roofs`, 1000, 1800)
          report.heavyLayouts.push({ context, id, view: 'roofs', ...rf })
          await roofsBtn.click()
        }

        const routeBtn = page.getByRole('button', { name: 'Preview route', exact: true })
        if (await routeBtn.count()) {
          await routeBtn.click()
          const rt = await samplePage(page, `${context}/${id} route`, 1000, 1800)
          report.heavyLayouts.push({ context, id, view: 'route', ...rt })
          await page.getByRole('button', { name: 'Overview', exact: true }).click()
        }
      }

      if (!layoutsOnly) {
        console.log('=== Calibration: S23 Ultra Perf Bench (64 Avatars) ===')
        await page.getByRole('navigation', { name: 'Workshop sections' }).getByRole('button', { name: /Perf Bench$/ }).click()
        await page.waitForTimeout(800)
        await page.getByRole('button', { name: '64', exact: true }).first().click()
        const s23On = await samplePage(page, 'perf-bench 64 avatars S23=ON (blob)', 1800, 2000)
        report.perfBench.push({ mode: '64-avatars-s23-on', ...s23On })
        await page.getByRole('button', { name: /S23/ }).first().click()
        const s23Off = await samplePage(page, 'perf-bench 64 avatars S23=OFF (shadowMap)', 1800, 2000)
        report.perfBench.push({ mode: '64-avatars-s23-off', ...s23Off })
      }
    }

    if (errors.length) throw new Error(`Page errors: ${errors.join('; ')}`)
  } finally {
    await browser?.close()
    preview.stop()
  }

  mkdirSync(dirname(outFile), { recursive: true })
  writeFileSync(outFile, JSON.stringify(report, null, 2) + '\n')
  console.log(`Wrote ${outFile}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
