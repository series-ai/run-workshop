import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:5197",
    contextOptions: { reducedMotion: "reduce" },
    launchOptions: { args: process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : ["--enable-unsafe-swiftshader"] },
  },
  webServer: { command: "npm run dev -- --host 127.0.0.1 --port 5197 --strictPort", url: "http://127.0.0.1:5197" },
});
