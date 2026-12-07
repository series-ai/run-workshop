# RUN Chisel Packs Showcase

A RUN workshop showcase demonstrating the **stylized faceted low-poly modular avatar, creature, and world-prop system** built on one shared **53-joint Quaternius UAL1 CC0 skeleton** (`89` CC0 clips: UAL1 + UAL2 + KayKit 2H Rifle) plus **7 CC0 Mesh2Motion creature rigs** across **Core**, **Medieval**, **WW2**, **Sim**, **Cyberpunk**, and **Monsters**, engineered for **120 Hz on S23 Ultra** and `jam-ready-assets` + `@series-inc/rundot-game-sdk` distribution.

## Run it

```bash
# 1. Build & export catalogs from the Blender pipeline (requires Blender 5.1)
cd ../../tools/run-chisel-packs
npm install && npm run build && npm run validate && npm run catalog

# 2. Launch the showcase (or render 512x512 Gallery thumbnails first)
cd ../../games/run-chisel-showcase
npm install
npm run thumbnails -- --all
npm run dev        # http://localhost:5194
```

Other scripts: `npm run build` (pinned production build via `src/pins.ts`), `npm run build:local`, `npm run preview` (port `4194`), `npm run typecheck`, `npm test`, `npm run deploy`.

## Tabs

- **Architecture & Spec** — System summary, S23 Ultra mobile law, and `jam-ready-assets` leaf mapping.
- **Asset Gallery** — Searchable, filterable thumbnail browser across all 6 Chisel packs (`run-chisel-*`), slots, held items, props, and presets with live 3D OrbitControls inspector, clip playback, bounds, and license badges.
- **Parametric Avatar Lab** — Mix & match body archetypes, creatures, heads, hair, torsos, legs, headwear, backpacks, and held props; tune skeletal/facial proportions and 7 semantic UV shader palette regions live; play all 89 UAL1 + creature CC0 clips.
- **Context Stage** — Side-by-side Medieval, WW2, Sim, Cyberpunk, and Monsters dioramas sharing the exact same shader and performance budget.
- **S23 Ultra Perf Bench** — Spawn 1–64 simultaneous animated avatars with toggleable mobile policy (DPR <= 1.5, blob shadows, distance mixer throttling) and real-time FPS / p95 frame-ms / draw-call / triangle telemetry.

## Context Stage look

The light, exposure, specular finish, route sky, and clouds of each pack are data in [`src/scenes/stageLighting.ts`](src/scenes/stageLighting.ts) (`PACK_LOOKS`). Each pack has a `base` look. `large` patches it for every layout with a span of 24 m or more, and `layouts` patches it for one layout by id. A patch replaces only the fields it names. The data is parsed with zod at load, so a bad color, a negative intensity, or an unknown field fails at start. A test checks that every layout patch names a real layout.

- `specular` scales the direct sun and rim specular of the prop palette shader (1 is the plain finish). The day packs use 0, which removes the white sheen on large flat roofs at a grazing view. It is a uniform, so it compiles no new shader program.
- `exposure` is the tone-mapping exposure of the stage canvas. Emissive regions and light-map halos skip tone mapping, so it changes lit surfaces only.
- `route.clouds` adds a ring of faceted low-poly clouds to the route sky: one draw call and about 20 triangles for each puff.
- The stage has no bloom pass and no shadow maps (mobile budget). Light-map halos (`tools/run-chisel-packs/contracts/data/lights/`) give the glow of neon, fire, and lamps. Blob shadows go under solid props that stand on the ground. Flat ground pieces (paths, pavements, light pools) and walk-in structures (at least 2.2 m tall and 1.4 m deep on both axes: pergolas, shelters, doorway recesses, open shop fronts) get none, because the blob center falls on the floor where people walk.
