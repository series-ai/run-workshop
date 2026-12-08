import { fileURLToPath } from 'url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { rundotGameLibrariesPlugin, rundotGamePlaygroundPlugin, rundotMultiplayerPlugin } from '@series-inc/rundot-game-sdk/vite';
import { createSyncplayRuntimePin, DevSyncplayAuthorityRoom } from '@series-inc/rundot-syncplay/node';
import { resolveSandboxGameId } from './sandbox.config';
import { MAX_PLAYERS } from './src/sim/constants';
import { yardSessionMetadata } from './src/sim/session-config';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

// Env is scoped to this game's root only. Each workshop game owns its own
// `.env` / `.env.example`; we never walk up into a parent monorepo.
const envDir = rootDir;

export default defineConfig(({ mode, command }) => {
  const env = { ...loadEnv(mode, envDir, ''), ...process.env };
  const roomPort = Number(env.WRECK_YARD_ROOM_PORT ?? 4399);
  if (!Number.isInteger(roomPort) || roomPort < 1024 || roomPort > 65535) {
    throw new Error('WRECK_YARD_ROOM_PORT must be an integer from 1024 to 65535.');
  }
  const syncplayRuntime = createSyncplayRuntimePin(yardSessionMetadata(MAX_PLAYERS));

  return {
    plugins: [
      react(), // Must come first - handles JSX transform
      rundotGameLibrariesPlugin(),
      rundotMultiplayerPlugin({
        configPath: 'rundot/rooms.config.json',
        devPort: roomPort,
        deterministicRoomClass: DevSyncplayAuthorityRoom,
        syncplayRuntime,
      }),
      ...(command === 'serve' && mode === 'playground' ? [rundotGamePlaygroundPlugin({
        gameId: resolveSandboxGameId(rootDir, env),
        apiKey: env.RUNDOT_PLAYGROUND_KEY,
      })] : []),
    ],
    base: './',
    envDir,
    // Vite uses esbuild both for transforms and (in dev) dependency prebundling.
    // RUN.game SDK includes top-level await, so we must target an environment that supports it.
    esbuild: { target: 'es2022' },
    worker: { format: 'es' },
    optimizeDeps: {
      esbuildOptions: { target: 'es2022' },
      // Keep the external Syncplay WASM next to its module.
      exclude: ['@series-inc/rundot-game-sdk', '@series-inc/rundot-syncplay'],
    },
    build: {
      target: 'es2022', // Support top-level await for embedded libraries
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/three/')) return 'vendor-three';
            if (id.includes('/node_modules/@react-three/') || id.includes('/node_modules/react/') || id.includes('/node_modules/react-dom/')) return 'vendor-react';
            if (id.includes('/node_modules/@series-inc/rundot-syncplay/')) return 'vendor-syncplay';
            if (id.includes('/node_modules/@series-inc/rundot-game-sdk/')) return 'vendor-rundot-sdk';
            return undefined;
          },
        },
      },
    },
    // fs.allow: the voxel-kit file: dependency symlinks outside this
    // project's root; let the dev server serve its TypeScript source.
    // Setting `allow` replaces Vite's default list, so '.' (the project
    // root) must be included explicitly. Paths resolve relative to root.
    server: { port: 4318, strictPort: true, fs: { allow: ['.', '../../tools/voxel-kit'] } },
  };
});
