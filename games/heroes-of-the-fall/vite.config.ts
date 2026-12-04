import { cpSync, createReadStream, existsSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { dirname, extname, join, normalize, sep } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { rundotGameLibrariesPlugin, rundotMultiplayerPlugin } from '@series-inc/rundot-game-sdk/vite'
import { DevSyncplayAuthorityRoom } from '@series-inc/rundot-syncplay/node'
import { PINS, REQUIRED_LEAVES } from './src/pins'

const RUNTIME_JAM_PATHS = [
  'run-micro-rts/2D/space-scifi/micro-rts-manifest.json',
  'run-micro-rts/2D/space-scifi/units',
  'run-micro-rts/2D/space-scifi/buildings',
  'run-micro-rts/2D/space-scifi/environment',
  'run-micro-rts/2D/space-scifi/vfx',
  'run-micro-rts/ui/ui-manifest.json',
  'run-micro-rts/ui/selection-rings',
  'run-micro-rts/ui/markers',
  'run-micro-rts/ui/icons',
  'run-micro-rts/ui/cursors',
] as const

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
}

function localJamAssets(): Plugin {
  const roots = [process.env.VITE_JAM_ASSETS_DIR ?? join(homedir(), 'dev/jam-ready-assets')]
  const serve = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = decodeURIComponent((req.url ?? '').split('?')[0] ?? '')
    const match = /^\/jam\/(.+)$/.exec(url)
    if (!match?.[1]) return next()
    const rel = normalize(match[1])
    if (
      rel.startsWith('..') ||
      !/^run-micro-rts\//.test(rel) ||
      !MIME[extname(rel)] ||
      rel.split(sep).some((s) => s.startsWith('.'))
    ) {
      res.statusCode = 404
      return res.end('not a run-micro-rts asset path')
    }
    for (const root of roots) {
      if (!existsSync(root)) continue
      const file = join(root, rel)
      if (!existsSync(file)) continue
      const real = realpathSync(file)
      if (!real.startsWith(realpathSync(root) + sep)) continue
      if (statSync(real).isFile()) {
        res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream')
        createReadStream(real).pipe(res)
        return
      }
    }
    res.statusCode = 404
    res.end(`not found in local jam roots: ${rel}`)
  }
  return {
    name: 'hotf-local-jam-assets',
    configureServer: (server) => void server.middlewares.use(serve),
    configurePreviewServer: (server) => void server.middlewares.use(serve),
  }
}

function requirePins(): Plugin {
  return {
    name: 'hotf-require-pins',
    buildStart() {
      const missing = REQUIRED_LEAVES.filter((id) => !PINS[id])
      if (missing.length > 0) {
        throw new Error(
          `Production build needs published jam-ready-assets pins for: ${missing.join(', ')}. Use \`npm run build:local\` until they are in src/pins.ts.`,
        )
      }
    },
  }
}

function bundleLocalJamAssets(): Plugin {
  let outDir = 'dist'
  return {
    name: 'hotf-bundle-local-jam-assets',
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const jamRoot = process.env.VITE_JAM_ASSETS_DIR ?? join(homedir(), 'dev/jam-ready-assets')
      if (!existsSync(jamRoot)) {
        throw new Error(`VITE_BUNDLE_LOCAL_JAM=1 requires local jam-ready-assets checkout at ${jamRoot}`)
      }
      for (const rel of RUNTIME_JAM_PATHS) {
        const src = join(jamRoot, rel)
        if (!existsSync(src)) {
          throw new Error(`Missing runtime asset path in jam-ready-assets: ${src}`)
        }
        const dst = join(outDir, 'jam', rel)
        mkdirSync(dirname(dst), { recursive: true })
        cpSync(src, dst, {
          recursive: true,
          filter: (p) => {
            const base = p.split(sep).pop() ?? ''
            return !base.startsWith('.')
          },
        })
      }
    },
  }
}

function ensureRoomsConfigInOutDir(): Plugin {
  let outDir = 'dist'
  return {
    name: 'hotf-ensure-rooms-config-outdir',
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      const src = join(process.cwd(), 'rundot/rooms.config.json')
      const dst = join(outDir, 'rooms.config.json')
      if (existsSync(src) && !existsSync(dst)) {
        mkdirSync(dirname(dst), { recursive: true })
        cpSync(src, dst)
      }
    },
  }
}

export default defineConfig(({ mode }) => {
  const bundleFallback = mode === 'production' && process.env.VITE_BUNDLE_LOCAL_JAM === '1'
  return {
    plugins: [
      react(),
      rundotGameLibrariesPlugin(),
      rundotMultiplayerPlugin({
        configPath: 'rundot/rooms.config.json',
        devPort: 9027,
        deterministicRoomClass: DevSyncplayAuthorityRoom,
      }),
      ensureRoomsConfigInOutDir(),
      ...(mode === 'production' ? [requirePins(), ...(bundleFallback ? [bundleLocalJamAssets()] : [])] : [localJamAssets()]),
    ],
    base: './',
    define: {
      __HOTF_ASSET_MODE__: JSON.stringify(mode === 'production' ? 'pinned' : 'local'),
      __HOTF_BUNDLED_FALLBACK__: JSON.stringify(bundleFallback),
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
    },
    esbuild: { target: 'es2022' },
    optimizeDeps: { esbuildOptions: { target: 'es2022' }, exclude: ['@series-inc/rundot-game-sdk'] },
    server: { host: true, port: 5199, strictPort: true },
    preview: { port: 4199, strictPort: true },
    build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
    test: { include: ['src/**/*.test.{ts,tsx}'], environment: 'node' },
  }
})
