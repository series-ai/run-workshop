# Skyriver — shipped and verified

Durable record of what is landed in `games/skyriver-demo` and how each thing was
verified. Written after the round of work that started at `f7903989` and ends at
`d240b924`. Every entry below is in main and passed the full suite at the time it
landed (last full gate: 62 test files, 1,352 passed, 1 skipped).

## The visibility-continuity chain

The operator reported flier visibility defects six times. Each one was a
different mechanism, and each fix moved the defect to a new place until the
whole chain was closed.

| Report | Mechanism found | Fix |
| --- | --- | --- |
| "ships fade in and out close by" | a stream handoff drove a visible car 1 → 0 → 1 in 0.7 s, and the screen-door dissolve had no near gate | `ce6105ac` — resolved hulls stay opaque at constant size; the dissolve is gated by projected CSS extent |
| "blinking in and out" | after a tier change, a newly requested car was withheld until it left the screen | `4399cad0` — new cars enter through hidden route entries with a one-way monotone transition |
| "small fliers don't turn into real fliers" | the CPU hull population and the GPU impostor population were unrelated sets, so a hull at 1,300 m had no sprite waiting for it | `313e757a` — every CPU car gets its own impostor twin, with hull + twin visibility summing to 1 across the handover band |

Supporting fixes in the same chain: `2f6c50ab` (far hull coverage to the
sub-pixel limit), `c6623f84` (lamp anchors clipped, trail gain separated),
`d7143cef` (chase streams bound once at the first anchor), `2f3124e8`/`142994ce`
(media work must not stall a tier switch), `a5f0bb9b` (lamp footprints continuous
across rank limits), `f7903989` (the DPR check that could not fail was replaced),
`3a19f2b4` (the coverage floor documented as the code actually is).

**Verification.** A live 60-second session at the operator's exact conditions
(auto tier, unpinned, autopilot) recorded 903 frames with every visible flier
tracked by permanent ID. Result: zero continuity candidates below 1,500 m;
hull + twin sum measured 1.000000 within 3×10⁻⁸ over 5,331 band samples;
max 30 draw calls; no errors. The one vanish cluster (56 events) is at frame 99,
nine frames after the tier dropped to Low, all at 1.2–1.5 km: the documented
Low-tier policy that sets the impostor population to zero. A raw report of
164,337 disappearance entries turned out to be a reporting duplication; the
corrected list holds 1,328, of which 1,106 are occlusion support changes.

## The city's media layer

- `f4884564`, `5236d9e9`, `9ee09f2b` — sign species (pictogram, tube outline,
  emblem, figure, ticker), six animation classes, real screens with ad cuts,
  8/4/2 giant holograms by tier, a dystopian product-ad library. Visible glyph
  share fell from 174 of 186 surveyed signs to 59 (31.7%). Zero added draw calls
  (30/29/16); both atlases 2048×2048; minimum neon retention 100.56%.
- `2f3124e8`, `142994ce` — Low boots a 1024 media atlas and releases the unused
  canvas (retained media backing 20 MiB → 4 MiB), and atlas painting moved out of
  the render hook so a tier switch no longer stalls a frame. Balanced cold-start
  pairs (18 per tier): High −19.2 ms, Medium +2.7 ms, Low −11.0 ms, Low's
  interval crossing zero.

## Tower separation

- `f2af3483` — per-building window cell width, height and spacing.
- `04788423` — facade hues separated at **fixed luminance** (exact Y retained
  across 400 GPU cases, reconstruction error ≤ 1 ULP); four readable distinct
  tints at 1.5–3 km through haze; worst neon retention 98.619%; p5 zero.
- `8b115ecf` — the rim amplitude control (`?rim=10`), which made the rim question
  measurable. **The rim is a documented negative result**: a 30-case sweep (broad
  lifts 8/15/25%, narrow lines to 200%, equal-energy narrow) found no amplitude
  that adds tower-to-sky separation at 1 km or 3 km; narrow shapes at high
  amplitude light an internal corner instead, which is worse; the no-rim control
  already reads with a clear dark sky silhouette. Recommendation accepted:
  normal rim amplitude 0, keep the diagnostic.
- `3fc96be4` — panes grouped by bay and floor band into seeded pane families, so
  towers stop sharing one window texture (verified by eye: neighbouring towers
  read as different window languages).

## Light, sky and depth

- `28030ea7`, `d05f5b38` — the searchlights are in-scatter inside the ray-marched
  height fog: brightness follows the view path and local density, a
  Henyey-Greenstein phase term makes a shaft brightest when you look into it,
  and geometry cuts a shaft at any distance. The radiance calibration lifts the
  side and away views above the display threshold while the bright view stays
  below bloom-ignite. Verified by eye: the side view was black before and shows a
  tapering shaft after.
- `1fa6cb77`, `4f56c659` — haze-graded silhouette layers between the drawn city
  and the horizon skyline, filling the middle distance the operator asked for.
  Two caveats the worker reported: Low's black-floor p5 holds its baseline 4.941
  (unchanged, not zero) and High cold start rose 77 ms across paired runs.

## Standards that were enforced

- **Full suite gates every merge.** A commit that passes vitest but fails `tsc`
  is not landed; the traffic gate permanently includes `r30Lamps`,
  `r32PopDetector` and `approachClosureAcceptance` after a 16-test regression
  slipped past a targeted subset.
- **Sealed snapshots bind every source file.** The graph oracle refuses a change
  whose snapshots are not regenerated — it caught coordinator edits too.
- **Evidence is human-judgeable.** Frame strips, before/after pairs, live
  sessions. The twins verdict rests on the live record I adjudicated event by
  event; the lights verdict rests on frames I read myself.
- **Two model families for review.** The Sol audit and the GLM-5.3 audit
  disagreed usefully: GLM found a 3.15 s repeating fade the first audit missed
  and refuted a wrong number I had already reported to the operator.

## Full city (2026-11-16)

The full-city work turns the avenue-only city into a city of six districts on a grid of 640 m macro cells. The design, the checks, and the open items are in [city-districts.html](city-districts.html).

- Six district kits in `src/world/districtField.ts`. Each kit sets the parcels, the building forms, the ground deck, the lamp colour, the street rules, and the air. The urban buildings are an append-only family that the avenue does not read.
- Street light: a neutral street surface, lamp pools with a Gaussian tail, lamp posts at the lamp positions, a wall wash, and puddles that hold the mirror highlight.
- District detail: 49 kinds of street, facade, and roof rows. A pure generator makes the rows for each 640 m cell. One instanced mesh draws them in a cell window. The window spends at most 3 ms of generator work per update.
- District air: fog tint, deck gain, and smog scale blend across the districts. The volume fog takes the same air.
- Street glow: one additive box per urban ground deck, in one draw call.
- Far traffic streams: 120,000 cars on the arteries, with lane bundles, head and tail lights, three vehicle forms, and near, end, and far fades. The streams have no collision. The record counts 17 kept arteries.
- Quality ladder: six steps. Each step sets the detail radius, density, and capacity, and the sprite counts. Automatic quality steps down when a frame goes over the 60 fps budget on every display. `?tier=` pins a tier.
- Free flight at a chosen pose with `?mode=freefly&spawn=x,y,z,yawDeg`. The frame bar shows the pose, and Copy link copies a URL that starts there. `framebar=0` hides the frame bar.

**Verification.** Each commit passed an independent code review by two reviewers. Three independent art reviews rate the districts below the avenue; the third review rates two of six districts far below. The final frame-time tour ran on a machine under load: the Low tier holds 60 fps at every stop; the High tier does not at the default avenue start; the quality ladder moved down and up again, and a later commit adds a hold for a step that failed (proven by a model, not in the browser). The full suite against the base commit 80141c7a: no test fails at the head that passes at the base; 441 tests fail at both. Section j of the document lists all open points.

**Commits** (`git log --oneline 80141c7a..HEAD -- games/skyriver-demo`):

- `40377674` fix(skyriver): the draw-call estimate counts the detail, glow and stream draws
- `cb87ec5f` perf(skyriver): the start is 6 s faster: the result of the stream junction search is sealed
- `fde26431` fix(skyriver): the quality ladder holds a step that failed; the stream junction search builds each profile one time
- `9f019c9b` docs(skyriver): the full city: districts, street light, detail, streams, quality ladder, checks, known gaps
- `51374f95` test(skyriver): record the traffic update fixture again after the district air change
- `236d272c` feat(skyriver): traffic streams as lane bundles with head and tail lights and vehicle bodies
- `9c653f53` feat(skyriver): district signature shapes: stacks and cranes, garden canopies, balcony slabs, spire crowns
- `4802bffc` feat(skyriver): street light as a soft wash; lamp light on building bases; near walls have a surface
- `744bb36c` test(skyriver): camera-in-solid check for view files; review views; avenue and far cameras outside solids
- `2f3d90eb` fix(skyriver): puddle pattern is continuous across deck edges
- `988c402c` fix(skyriver): neutral deck tops; stream glare rule only along the travel direction; base surfaces; far roof edge lights keep their energy
- `f776570b` fix(skyriver): sign backs read the right way; stream glare rule; billboard level; detail capacity at High
- `1b3823d1` feat(skyriver): life at the building bases; a detail cell loads in steps inside a time budget
- `86665621` feat(skyriver): districts glow from their streets; fog hue follows the district tint; neutral ground base
- `c2909f26` feat(skyriver): each district has a signature shape from detail rows; roof edge lights; larger detail capacity
- `e61d9d61` feat(skyriver): far-field streams read as traffic (vehicle lights, short trails, one direction per sky layer)
- `843f9eb0` fix(skyriver): district streets are dark wet asphalt with small lamp pools below the sign level
- `b3021e91` wip(skyriver): far-field flier streams along the district streets (render only, one draw call)
- `72c73492` feat(skyriver): district air reaches the volume fog; the kit fog deck value is a strength
- `217676ba` wip(skyriver): district air on the analytic fog path (tint, deck gain, smog scale at the camera)
- `9574eb6a` test(skyriver): record the pins that the full city moved; keep avenue numbers as assertions
- `6ad1559c` perf(skyriver): fewer stream sprites at the lower quality steps; the equivalence recorder uses the real step values
- `8cab8f58` fix(skyriver): every quality step draws the long flier streams; the building loops thin out first
- `376d3c97` fix(skyriver): every lamp pool has a post; each quality step holds its largest detail fill
- `169c0124` wip(skyriver): district signs are light on dark; storefront glass; dark steel; one exact lamp hash
- `87aeea77` wip(skyriver): district signs show the sign atlas art; lamp posts stand in the light pools
- `2844c311` perf(skyriver): traffic update costs 13 % less CPU per frame, with identical output
- `9fb3b00f` feat(skyriver): HUD shows the tick, the camera pose and a spawn line by default
- `76e05c3e` wip(skyriver): draw the district detail in a window of cells around the camera
- `b5e788cb` fix(skyriver): remove scenery with no collision from the reachable city; lamp pools cross lot edges
- `3c47529b` feat(skyriver): district detail generator as pure data (signs, facade trims, roof equipment)
- `43aa3c82` feat(skyriver): quality ladder holds a 60 fps budget; ?spawn= for free flight; frame-time tour
- `96d29439` wip(skyriver): district lamp light keeps its hue; soft pools; wall light from the lamp field
- `0b60dc58` wip(skyriver): district streets with lamp pools and a glow at the building feet
- `1ebd9f6f` feat(skyriver): each urban building takes the palette of its own district

## Open items

1. **Massing gradation** (setback tiers, shaft taper, crown vocabulary, fins and
   pilasters, podium, vertical density gradient) — brief at
   `.plans/skyriver-facade-and-massing-ideas.html`.
2. **Skybridges** — more spans with varied sizes and structures. Learning to
   carry into the round: adding trim instances breaks the R36 batch-packing
   baselines (55 tests across 12 suites freeze exact counts and allocations), so
   the round must re-record those baselines deliberately.
3. **Low-tier distant traffic policy** — the operator's call: keep the impostor
   population at zero on Low (current) or hold a small budget (e.g. 2,000) so the
   distance layer never empties on a phone.
4. **Pixel-ownership tail** — the ~850 occlusion-change events in the twins live
   record are consistent with occlusion but were not classified frame by frame.
5. **Two-family blind review** over the whole stack before any handover.
