#!/usr/bin/env node
/**
 * Captures the eye-level route preview of every construction-kit layout in the built showcase.
 *
 * For each layout and each route (the main route and every alternate route), the script captures
 * the first stop and the last stop at desktop (1280 x 800) and at 390 px (390 x 844). It writes
 * `route-<pack>-<layout>-<route>-<start|end>-<desktop|390>.png` and `report.json` to the output folder.
 * The run fails on a console error or a page error, when the route preview does not open with roofs on,
 * when leaving the route preview does not restore the overview roof setting, or when the route controls
 * clip at 390 px.
 *
 *   --out <dir>     output directory (default: out/route-check)
 *   --port <n>      preview port (default: 4198)
 *   --only <regex>  capture only the routes whose "<pack>/<layout id>/<route>" matches (main is "main")
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { catalogLayouts, launchChrome, openContextStage, selectLayout, startPreview } from './showcase-browser.mjs'

const VIEWPORTS = [
  { name: 'desktop', size: { width: 1280, height: 800 } },
  { name: '390', size: { width: 390, height: 844 } },
]
const SETTLE_MS = 450

function parseArgs(argv) {
  const value = (flag) => {
    const i = argv.indexOf(flag)
    if (i < 0) return undefined
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) throw new Error(`${flag} requires a value.`)
    return next
  }
  const port = Number(value('--port') ?? 4198)
  if (!Number.isInteger(port) || port <= 0) throw new Error(`--port requires a positive integer, not "${value('--port')}".`)
  const only = value('--only')
  return { outDir: resolve(value('--out') ?? 'out/route-check'), port, only: only ? new RegExp(only) : null }
}

/** Fails when a control of the group is outside the viewport or clips its label. */
async function assertControlsFit(group, label) {
  const clipped = await group.locator('button, select').evaluateAll((elements) => elements.filter((element) => {
    const box = element.getBoundingClientRect()
    return !(box.width > 0 && box.left >= 0 && box.right <= innerWidth && element.scrollWidth <= element.clientWidth + 1)
  }).map((element) => element.textContent.trim() || element.getAttribute('aria-label')))
  if (clipped.length) throw new Error(`${label} clips: ${clipped.join(', ')}.`)
}

async function main() {
  const { outDir, port, only } = parseArgs(process.argv.slice(2))
  const layouts = catalogLayouts().map(({ context, layout }) => ({
    context,
    id: layout.id,
    hasRoofs: layout.props.some(({ hideWithRoof }) => hideWithRoof),
    routes: [
      { name: 'main', value: '', stops: layout.route.length },
      ...Object.entries(layout.alternateRoutes ?? {}).map(([name, route]) => ({ name, value: name, stops: route.length })),
    ].filter(({ name }) => !only || only.test(`${context}/${layout.id}/${name}`)),
  })).filter(({ routes }) => routes.length > 0)
  if (layouts.length === 0) throw new Error(`No routes match ${only}.`)
  mkdirSync(outDir, { recursive: true })

  const preview = await startPreview(port)
  const consoleErrors = []
  const pageErrors = []
  const captures = []
  let browser
  try {
    browser = await launchChrome()
    const page = await browser.newPage({ viewport: VIEWPORTS[0].size, deviceScaleFactor: 1.5 })
    page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()) })
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    await page.goto(preview.url, { waitUntil: 'networkidle' })
    await openContextStage(page)

    const roofs = page.getByRole('button', { name: 'Roofs', exact: true })
    const expectRoofs = async (pressed, where) => {
      const state = await roofs.getAttribute('aria-pressed')
      if (state !== String(pressed)) throw new Error(`${where}: expected roofs ${pressed ? 'on' : 'off'}, not ${state === 'true' ? 'on' : 'off'}.`)
    }
    const capture = async (name) => {
      await page.waitForLoadState('networkidle')
      await page.waitForTimeout(SETTLE_MS)
      const path = resolve(outDir, `${name}.png`)
      await page.screenshot({ path, scale: 'css' })
      captures.push(path)
      console.log(`CAPTURED ${path}`)
    }

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport.size)
      for (const { context, id, hasRoofs, routes } of layouts) {
        await selectLayout(page, context, id)
        if (hasRoofs) await expectRoofs(false, `${context}/${id} overview`)
        await page.getByRole('button', { name: 'Preview route', exact: true }).click()
        const controls = page.getByRole('group', { name: 'Route preview' })
        await controls.waitFor()
        if (hasRoofs) await expectRoofs(true, `${context}/${id} route preview`)
        if (viewport.name === '390') await assertControlsFit(controls, `${context}/${id} route controls`)
        for (const route of routes) {
          await controls.getByRole('combobox', { name: 'Preview route' }).selectOption(route.value)
          const stop = controls.getByLabel('Route stop')
          await stop.filter({ hasText: `1 / ${route.stops}` }).waitFor()
          const base = `route-${context}-${id}-${route.name}`
          await capture(`${base}-start-${viewport.name}`)
          const next = controls.getByRole('button', { name: 'Next', exact: true })
          for (let i = 1; i < route.stops; i++) await next.click()
          await stop.filter({ hasText: `${route.stops} / ${route.stops}` }).waitFor()
          await capture(`${base}-end-${viewport.name}`)
        }
        await page.getByRole('button', { name: 'Overview', exact: true }).click()
        if (hasRoofs) await expectRoofs(false, `${context}/${id} after the route preview`)
      }
    }
  } finally {
    await browser?.close()
    preview.stop()
  }

  writeFileSync(resolve(outDir, 'report.json'), JSON.stringify({ capturedAt: new Date().toISOString(), captures, consoleErrors, pageErrors }, null, 2) + '\n')
  console.log(`Captured ${captures.length} route views to ${outDir}.`)
  if (consoleErrors.length || pageErrors.length) {
    throw new Error(`Browser errors: ${JSON.stringify({ consoleErrors, pageErrors }, null, 2)}`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
