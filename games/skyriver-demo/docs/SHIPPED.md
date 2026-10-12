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
