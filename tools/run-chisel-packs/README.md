# run-chisel-packs

Codified stylized faceted low-poly modular avatar, creature, handheld, and world-prop authoring pipeline built on the **Quaternius UAL1 53-joint CC0 rig** (`89` CC0 clips: UAL1 + UAL2 + KayKit 2H Rifle) plus **7 Mesh2Motion CC0 creature archetypes** (`Quadruped`, `Arachnid`, `Avian`, `Dragon`, `Kaiju`, `Serpent`, `Aquatic`) tuned for **120 Hz on Samsung Galaxy S23 Ultra**.

## Commands

```bash
npm install
npm run scaffold -- --list                                     # Print pack/budget/rig specs or scaffold a new asset
npm run build                                                  # Headless Blender 5.1 -> out/jam-stage/ + out/meta/manifest.json
npm run validate                                               # Verifies rig parity, 89+ creature clips, S23 Ultra budgets, weights, UVs, bounds
npm run catalog                                                # Exports catalog JSONs to ../../games/run-chisel-showcase/public/catalog/
npm run snapshot -- --out out/review/knight.png --views medieval_knight             # Multi-angle Three.js contact sheet
npm run snapshot -- --hero --out out/review/hero.png cyber_heavy_trooper medieval_king # Eye-level 3/4 hero framing (pitch 5°, catches neck/shoulder silhouette)
npm run snapshot -- --turnaround --no-held --no-glow --out out/review/turn.png cyber_heavy_trooper # 4-angle unlit silhouette turnaround (0°/35°/90°/180°)
npm run snapshot -- --out out/review/faces.png --views --focus head --size 768 core_athletic medieval_village_smith # Close-up face/joint review (--focus full|head|upper|lower)
npm run snapshot -- --out out/review/cab_fit.png --clip Open --rider core_athletic --seat seat_driver --rider-clip Driving_Loop prop_hover_car # Seat a preset on a vehicle socket (--seat seat_driver|seat_passenger, --rider-phase 0..1)
npm run lineup -- --out out/review/scale.png monster_warhorse  # Side-by-side scale check next to 1.80m human gauge
npm run verify:visual -- --only '^(09|10)'                     # Capture the scenes and crowd bench after build:local
npm run meter:layouts                                          # Draw calls and triangles of each kit layout; fails over 60 calls or 450,000 tris
npm run verify:routes -- --port 4198                           # Capture the start and end of every kit route at desktop and 390 px after build:local
npm run verify:framing                                         # Fail each kit route end that looks at a near wall or past the map edge
npm run lights:probe -- cyberpunk prop_arc_lamp                # Print where each palette region of a prop is, to place light-map halos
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
| Medieval | 2 m ground cells. Streets meet at 0.14 m. Room bays span 4 m. Roofs and castle walks fit at 2.40 m above their bases. Hillside terraces step 2.00 m on a 4 m grid. The keep hall floor is 2.72 m above the keep base. Horizon pieces join every 12 m with their near foot on the layout edge. | [River town](blender/props_environment_medieval.py), [room finish, keep interior, terraces and horizon](blender/props_environment_medieval_keep_interior.py), [grand hall, street dressing, roof variants and landmarks](blender/props_environment_medieval_grand.py), [house, wall and siege dressings, foliage, street lights and skyline pieces](blender/props_environment_medieval_village.py), [organic foliage, terrain, keep relief, camp and room clutter](blender/props_environment_medieval_craft.py). A dressing uses the frame of the prop it dresses, so add the build's bounding-box centring offset when you place it. |
| WW2 | 6 m landscape cells. Roads and covered passages meet at 0.24 m. A road grade adds 0.90 m. Buildings use 6 × 4 m plots. | [Town, rail, and coast](blender/props_environment_ww2.py) |
| Sim | 2 m wall, floor, and roof modules. Park paths use 4 m cells at 0.158 m. The bridge approach connects 0.07 m to 1.07 m. | [Lockside](blender/props_environment_sim.py) |
| Cyberpunk | 4 m cells. Streets and corridors meet at 0.12 m. Upper decks meet the next storey at 2.80 m. | [Floodline District](blender/props_environment_cyberpunk.py) |
| Monsters | 4 m bays. Loose floors meet at 0.16 m. Bridges meet at 1.60 m. Corridor and hall roofs fit at 2.40 m and 4.20 m above the wall base. | [Ember Court](blender/props_environment_monsters.py) |

Run `npm run build`, `npm run validate`, `npm run verify:kits`, and `npm run catalog` in this directory. Pass a pack after `--` to check its routes only. The route check samples the exported meshes for floor support, steps, obstructions, headroom, and width for the adult reference.

In the showcase, open **Context Stage**, select the pack, and choose a **Layout**. The **Roofs** control shows removable roof pieces where the recipe has them. Select **Preview route** for an eye-level view. Select the main or a named side route. Use **Back** and **Next** to move between authored stops. Select **Overview** to leave the route. Build the showcase with `npm run build:local`, then run `npm run verify:visual -- --only '^09-kit-'` in this directory to capture the desktop and 390 px views.

The overview and the route preview keep separate roof settings. The overview starts with roofs off. The route preview starts with roofs on each time it opens, so houses, chapels, and cavern ceilings close the view at eye level. **Roofs** changes the setting of the current view. **Overview** restores the overview setting. Tag only roofs, ceilings, and the pieces on top of them with `hideWithRoof`. Do not tag a wall that stands on a walking floor: with roofs off, the route view looks through that wall into the fog.

The route view adds a gradient sky, a fog in the sky horizon color, and a ground plane past the layout edge. Each pack has its own sky, clouds, lights, exposure, and specular finish in `PACK_LOOKS` (`games/run-chisel-showcase/src/scenes/stageLighting.ts`): a clear day with low-poly clouds for Medieval, WW2, and Sim, a purple city haze for Cyberpunk, and a dark cave for Monsters. A pack can patch its look for its large layouts or for one layout (the Skullgate canyon has a dusty day sky). The fog scales with the layout size, so the far layout edge fades into the horizon. The overview has no fog. The stage merges static props into 24 m spatial chunks (split into base and roof layers) sharing one palette-baked material, so draw calls follow spatial area rather than distinct prop count.

### Check the route views

Build the showcase with `npm run build:local`, then run `npm run verify:routes -- --port <free port> --out <dir>` in this directory. For every layout and every route (main and alternates), the script captures the first and the last stop at 1280 x 800 and at 390 x 844, with roofs on. It writes `route-<pack>-<layout>-<route>-<start|end>-<desktop|390>.png` and `report.json`. It fails on a console or page error, when the route preview does not open with roofs on, when **Overview** does not restore the overview roof setting, or when the route controls clip at 390 px. Use `--only '<pack>/<layout>/<route regex>'` for some routes; the main route is `main`.

Run `npm run verify:framing` after `npm run build` to check the route ends without a browser. For the last stop of every route, the check uses the same eye and look target as **Preview route** (`contracts/routeView.ts`). It casts 25 rays from the eye: one toward the look target and rings of 8 rays at 6°, 12°, and 18° around it. It uses the exported meshes with every roof piece in place. A route end fails when:

- the median hit distance is under 1.5 m (a ray that hits nothing within 200 m sees sky),
- one piece within 2 m takes more than half of the rays, or
- more than 35% of the rays are edge void. A ray is edge void when it points at or below the horizon, leaves the layout ground rectangle, and hits no geometry before the route fog is opaque. Such a ray shows the ground apron and the fog past the map edge. A ray into a pit or water inside the layout is not void. Geometry outside the ground rectangle, such as a backdrop ridge, stops a ray, so a backdrop fixes an edge-void view.

The report names each failing route as `<pack>/<layout>/<route>` and the piece that fills the view. For an edge-void end, aim the last stop into the layout with `routeEndTargets`, or put a backdrop past the edge. Move the last route point back from the wall, or set `routeEndTargets` to aim at the destination. The check also prints a `WARN` line for each roof-tagged piece that stands as a wall at eye level beside a route. Pass a pack name to check one pack. The script writes `out/route-framing.json`.

### Light maps

Each pack has a light map in `contracts/data/lights/<pack>.json` (schema: `contracts/lightMap.ts`). It names the props that are light sources. Every placement of a mapped prop gets its light on the Context Stage, in the overview and in the route view, so a layout needs no light entries.

- `emissive`: the palette region (or up to 2 regions via `emissive` + `secondaryEmissive`) that emits light (for example `eye` on a sign face and `accent` on a neon trim bar) and its `strength`. The shader adds the region color times the strength to the lit color. Emissive regions also skip tone mapping, so saturated neon signs keep their hue.
- `halos`: up to 4 soft halos. Each has a `kind`, an `offset` in prop space (meters, +Y up, the prop faces +Z), an sRGB `color`, a `radius` in meters, and a peak `intensity`. A `glow` halo turns to face the camera: use it for a lamp, flame, sign, or crystal. A `floor` halo is a pool of light that faces up: put it 0.02 m above the floor it lights. A `wall` halo is a pool in the prop XY plane that faces the prop +Z direction.
- `gain`: multiplies every halo intensity and emissive strength of the pack. The day packs (Medieval, WW2, Sim) keep it low, so the lights tint a sunlit scene and do not wash it out. The night packs (Cyberpunk, Monsters) keep it near 1 or higher.

To add a light:

1. Run `npm run build`, then `npm run lights:probe -- <pack> <prop id>`. It prints the vertex count, center, and bounds of each palette region of the prop, and its current light-map entry.
2. Add an entry under `props` with the region that glows and one or more halos. Put a `glow` halo at the center of the glowing part. Give a lamp on a post a `floor` pool below it. Keep the radius near the size of the light, and start with an intensity near 0.5.
3. Run `npm test`. The test fails when a mapped prop is not in the pack catalog, or when a halo offset is more than 1.5 m outside the prop bounds.
4. Build the showcase with `npm run build:local` and capture a layout that uses the prop with `npm run verify:routes -- --only '<pack>/<layout>/main'`. Check a day pack and a night pack at desktop and 390 px. A halo must not show a hard edge or turn a lit surface white.

The stage draws all halos of a layout in one instanced additive draw call. A halo is two triangles, so the light map adds one draw call per layout view and very few triangles. Large halos cost fill rate on the phone, so keep the radius small near the route.

To check the mobile budget, build the showcase with `npm run build:local` and run `npm run meter:layouts` in this directory. The script uses a 384 x 854 px viewport at DPR 3 and counts the WebGL draw calls and triangles of each frame. It measures the overview of each layout, the overview with roofs on, and the first stop of the main route with roofs on. It writes `out/layout-meter.json`. It fails when an overview has more than 60 draw calls (after static spatial-chunk batching) or more than 450,000 triangles (defaults read from `contracts/data/budgets.json`). The route view is for information only. Use `--only '<pack>/<layout id regex>'` for one layout, and `--max-calls` or `--max-tris` to test a different budget.

The build also writes each large environment to `level-kit/<layout-id>.glb` in its world leaf. The GLB shares mesh data between repeated props. It stores the main and alternate routes in the scene extras and the roof tags in the placement extras. Animated props use their authored default pose in the assembled GLB. The individual prop files retain their clips.

To export the large layouts to a separate directory after a build, run:

```sh
node --import tsx scripts/export-environment-levels.ts --out /tmp/chisel-levels
```
