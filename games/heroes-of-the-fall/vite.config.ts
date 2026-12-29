import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { rundotGameLibrariesPlugin, rundotMultiplayerPlugin } from '@series-inc/rundot-game-sdk/vite'
import { DevSyncplayAuthorityRoom } from '@series-inc/rundot-syncplay/node'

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

export default defineConfig({
  plugins: [
    react(),
    rundotGameLibrariesPlugin(),
    rundotMultiplayerPlugin({
      configPath: 'rundot/rooms.config.json',
      devPort: 9027,
      deterministicRoomClass: DevSyncplayAuthorityRoom,
    }),
    ensureRoomsConfigInOutDir(),
  ],
  base: './',
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  esbuild: { target: 'es2022' },
  optimizeDeps: { esbuildOptions: { target: 'es2022' }, exclude: ['@series-inc/rundot-game-sdk'] },
  server: { host: true, port: 5199, strictPort: true },
  preview: { port: 4199, strictPort: true },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
  test: { include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'], environment: 'node' },
})
