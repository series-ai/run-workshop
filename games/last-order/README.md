# Last Order · After Rain

A cook passes a bowl of ramen to a courier in a rainy alley. Watch the 15-second loop or move the camera around the counter. Three.js renders the scene from Gaussian splats in real time.

[Play Last Order on RUN](https://w.run/panysaurusrex/last-order)

![The cook and courier at the ramen counter](src/film/miniature/poster.webp)

## Run the demo

Use Node.js 22.12 or later, npm, and a browser with WebGL 2. If you cloned the workshop, run `git lfs pull` to download the scene and sound. The source ZIP includes those files.

From this directory, run:

```sh
npm ci
npm run dev
```

Open the local URL that Vite prints. The RUN SDK uses its local host in a browser. You can run the demo without an account. Select **Sound** to hear the rain, kitchen, and bowl. Reduced motion starts the film paused.

| Control | Action |
| --- | --- |
| Play or Pause | Start or stop the film. Space does the same when the scene has focus. |
| Timeline | Move to a time and pause. |
| Drag or arrow keys | Orbit the counter. |
| Scroll or + / − | Move the camera closer or farther away. |
| Next view | Cycle through three camera positions and return to the film. |
| Double-click or Home | Return to the moving film camera. |

## Change the scene

- Change the camera path in `src/film/miniature/camera.ts`. Change the handoff and curtain motion in `handoff.ts` in the same directory.
- Change the rain, steam, or puddle reflections in `src/film/miniature/take.ts`. These changes appear on reload.
- Edit the cook, courier, or kitchen in `src/film/miniature/`. Run `npm run bake` after a model or baked light change. The script samples the surfaces, lights them, and writes the compressed point data to `night.bin`.
- Edit the Gaussian projection and bloom in `src/renderer/splat-renderer.ts`.
- Edit `scripts/score-after-rain.py` to change the synthesized sound. Run it with Python, NumPy, SciPy, and FFmpeg. The app includes the rendered track.

## Build and test

```sh
npm test
npm run build
npm run preview
```

To test the player controls, sound, and RUN lifecycle events in Chromium:

```sh
npx playwright install chromium
npm run test:e2e
```

## Publish your copy on RUN

Use the [workshop setup guide](../../GETTING_STARTED.md) to install the RUN CLI. From this directory, run:

```sh
rundot login
rundot init --name "Last Order" --build-path ./dist
npm run deploy
```

The deploy command builds the app and uploads `dist/` to your bound project. Git ignores the account binding. The player responds to RUN pause, resume, sleep, and screen inset changes.

The [workshop license](../../LICENSE.md) applies to the demo. See the [dependency notices](THIRD_PARTY_NOTICES.md).
