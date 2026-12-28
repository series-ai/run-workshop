import { defineConfig } from "vite";
import { rundotGameLibrariesPlugin } from "@series-inc/rundot-game-sdk/vite";

export default defineConfig({
  base: "./",
  plugins: [rundotGameLibrariesPlugin()],
  resolve: { dedupe: ["three"] },
  build: { target: "es2022" },
  esbuild: { target: "es2022" },
  optimizeDeps: {
    exclude: ["@series-inc/rundot-game-sdk"],
    esbuildOptions: { target: "es2022" },
  },
});
