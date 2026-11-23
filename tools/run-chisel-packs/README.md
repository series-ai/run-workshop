# run-chisel-packs

Codified stylized faceted low-poly modular avatar, creature, handheld, and world-prop authoring pipeline built on the **Quaternius UAL1 53-joint CC0 rig** (`89` CC0 clips: UAL1 + UAL2 + KayKit 2H Rifle) plus **7 Mesh2Motion CC0 creature archetypes** (`Quadruped`, `Arachnid`, `Avian`, `Dragon`, `Kaiju`, `Serpent`, `Aquatic`) tuned for **120 Hz on Samsung Galaxy S23 Ultra**.

## Commands

```bash
npm install
npm run scaffold -- --list                                     # Print pack/budget/rig specs or scaffold a new asset
npm run build                                                  # Headless Blender 5.1 -> out/jam-stage/ + out/meta/manifest.json
npm run validate                                               # Verifies rig parity, 89+ creature clips, S23 Ultra budgets, weights, UVs, bounds
npm run catalog                                                # Exports catalog JSONs to ../../games/run-chisel-showcase/public/catalog/
npm run snapshot -- --out out/review/knight.png --views medieval_knight # Multi-angle Three.js contact sheet
npm run lineup -- --out out/review/scale.png monster_warhorse  # Side-by-side scale check next to 1.80m human gauge
npm run verify:visual -- --only '^(09|10)'                     # Capture the scenes and crowd bench after build:local
npm run meter:layouts                                          # Draw calls and triangles of each kit layout; fails over 200 calls or 150,000 tris
npm run stage -- --target ~/dev/jam-ready-assets               # Stage packs, License.txt, scripts/preview-inputs grids, preview-sources.json
npm run sync-pins -- --target ~/dev/jam-ready-assets           # Sync published leaf pins into games/run-chisel-showcase/src/pins.ts
npm test
npm run typecheck
```

## Compare shader lighting

Use `?lighting=fast` in the showcase URL to try the lightweight shader. To capture the same scene views in both modes, run `npm run verify:visual -- --only '^09' --lighting standard --out out/review/standard` and repeat with `--lighting fast --out out/review/fast`. Compare at the same resolution and measure frame times on the target device before changing the default.

## Expanding Packs (`jam-ready-assets`)

Add new and updated assets to `jam-ready-assets`.

1. `npm run build && npm run validate && npm run catalog`
2. In `../../games/run-chisel-showcase`, run `npm run thumbnails -- --all --force` (or `--pack <pack> --force`). Run `npm run build:local`.
3. In `tools/run-chisel-packs`, run `npm run verify:visual -- --only '^(09|10)'`. Inspect the captures in `out/visual-check`. The command checks browser errors and compact controls. Use the [visual guide](docs/visual-direction.md#6-world-prop-and-scene-review) to review shapes and fit.
4. Run `npm run stage -- --target ~/dev/jam-ready-assets`.
5. In `~/dev/jam-ready-assets`, run `npm run previews:generate && node scripts/build-manifest.mjs && npm run previews:check && npm test`.
6. In `tools/run-chisel-packs`, run `npm run sync-pins -- --target ~/dev/jam-ready-assets`. Verify `npm run build` in `games/run-chisel-showcase`.

## Add a theme

Use this sequence when the theme needs a new pack ID and its own catalog.

1. Add the ID, license, and asset paths to [the pack registry](contracts/data/packs.json) and [its schema](contracts/packs.ts). Add a brief and palettes to [the color contract](contracts/data/color-direction.json).
2. Wire the pack builders into [`build_packs.py`](blender/build_packs.py) and [`build_props.py`](blender/build_props.py). Reuse the Core rig for ordinary adults. Register each asset under a stable ID.
3. Add a review scene to the [showcase layouts](../../games/run-chisel-showcase/src/scenes/sceneLayouts.ts). Define its [terrain](../../games/run-chisel-showcase/src/scenes/sceneTerrain.tsx) and [cameras](../../games/run-chisel-showcase/src/scenes/stageLook.ts). Check the scene and follow the staging sequence above to generate the leaf pins.

## Documentation & Skills

- [Workshop Agent Skill](../../.agents/skills/run-chisel-assets/SKILL.md)
- [Architecture & Pipeline Specification](docs/architecture.md)
- [Visual Direction & S23 Ultra Performance Law](docs/visual-direction.md)
- [Authoring & Hardening Guide](docs/PACK_AUTHOR_GUIDE.md)
- [Creature Rigging, Skinning & Retargeting Guide](docs/CREATURE_RIGGING_AND_RETARGETING.md)

## Construction kits

A construction kit gives a creator at least two layouts that reuse parts from the same pack. Author the GLBs in the pack's Blender module. Put the example layout recipes in `contracts/data/kits/<pack>.json`. Put the larger environment layouts in `contracts/data/environment-levels/<pack>.json` as an array. Both sets appear in Context Stage.

- List each prop by catalog ID. Give its position in metres and its optional yaw in radians.
- Use the layout's `route` to mark the floor height at each turn, step, or landing. Use `alternateRoutes` for named side routes. Set `routeEndTargets.main` or a named entry in `routeEndTargets.alternates` to aim the last preview stop at a destination. The verifier checks each route against the same exported geometry. Use `view` for the direction from the scene to the orthographic camera.
- Set `hideWithRoof` to `true` for a removable roof and any props that rest on it. Leave walkable decks in both views.
- Check the same structural pieces in two different assemblies. Join the room, doorway, and floor to the outside route.

Use the native join planes for each family. The builder headers give the offsets for adjoining parts.

| Theme | Grid and walking surfaces | Builder |
|---|---|---|
| Medieval | 2 m ground cells. Streets meet at 0.14 m. Room bays span 4 m. Roofs and castle walks fit at 2.40 m above their bases. | [River town](blender/props_environment_medieval.py) |
| WW2 | 6 m landscape cells. Roads and covered passages meet at 0.24 m. A road grade adds 0.90 m. Buildings use 6 × 4 m plots. | [Town, rail, and coast](blender/props_environment_ww2.py) |
| Sim | 2 m wall, floor, and roof modules. Park paths use 4 m cells at 0.158 m. The bridge approach connects 0.07 m to 1.07 m. | [Lockside](blender/props_environment_sim.py) |
| Cyberpunk | 4 m cells. Streets and corridors meet at 0.12 m. Upper decks meet the next storey at 2.80 m. | [Floodline District](blender/props_environment_cyberpunk.py) |
| Monsters | 4 m bays. Loose floors meet at 0.16 m. Bridges meet at 1.60 m. Corridor and hall roofs fit at 2.40 m and 4.20 m above the wall base. | [Ember Court](blender/props_environment_monsters.py) |

Run `npm run build`, `npm run validate`, `npm run verify:kits`, and `npm run catalog` in this directory. Pass a pack after `--` to check its routes only. The route check samples the exported meshes for floor support, steps, obstructions, headroom, and width for the adult reference.

In the showcase, open **Context Stage**, select the pack, and choose a **Layout**. The **Roofs** control shows removable roof pieces where the recipe has them. On a large layout, select **Preview route** for an eye-level view. Select the main or a named side route. Use **Back** and **Next** to move between authored stops. Select **Overview** to leave the route. Build the showcase with `npm run build:local`, then run `npm run verify:visual -- --only '^09-kit-'` in this directory to capture the desktop and 390 px views.

The route view adds a fog in the pack glow color, a gradient sky, and a ground plane past the layout edge. The fog scales with the layout size, so the far layout edge fades into the horizon. The overview has no fog. The stage draws each static prop of a layout in one instanced batch.

To check the mobile budget, build the showcase with `npm run build:local` and run `npm run meter:layouts` in this directory. The script uses a 384 x 854 px viewport at DPR 3 and counts the WebGL draw calls and triangles of each frame. It measures the overview of each layout, the overview with roofs on, and the first stop of the main route. It writes `out/layout-meter.json`. It fails when an overview has more than 200 draw calls or more than 150,000 triangles. The route view is for information only. Use `--only '<pack>/<layout id regex>'` for one layout, and `--max-calls` or `--max-tris` to test a different budget.

The build also writes each large environment to `level-kit/<layout-id>.glb` in its world leaf. The GLB shares mesh data between repeated props. It stores the main and alternate routes in the scene extras and the roof tags in the placement extras. Animated props use their authored default pose in the assembled GLB. The individual prop files retain their clips.

To export the large layouts to a separate directory after a build, run:

```sh
node --import tsx scripts/export-environment-levels.ts --out /tmp/chisel-levels
```
