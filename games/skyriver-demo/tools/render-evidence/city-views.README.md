# City views harness

`city-views.cjs` opens the Skyriver game once. It renders a frozen frame for each named camera view.
It saves the pictures and a record of each run. Use it to prove a visual fix, for example for
interiors, roofs or districts.

## Usage

```sh
node tools/render-evidence/city-views.cjs \
  --url http://localhost:4321 \
  --views tools/render-evidence/city-views.default.json \
  --out <dir> \
  [--tier high|medium|low|auto] \
  [--interiors on|off|both] \
  [--size 1600x900] \
  [--only name1,name2] \
  [--tick N]
```

| Flag | Required | Default | Meaning |
| --- | --- | --- | --- |
| `--url` | yes | | Base URL of a running build. The script does not start a server. |
| `--views` | yes | | Views file (see below). |
| `--out` | yes | | Output folder. Created if missing. |
| `--tier` | no | `high` | Pins the game tier with `?tier=`. `auto` leaves the tier to the game. |
| `--interiors` | no | `on` | `on` saves `<name>.png`. `off` saves `<name>.interiors-off.png`. `both` saves both and computes the difference. |
| `--size` | no | `1600x900` | Viewport size in CSS pixels. |
| `--only` | no | all views | Comma-separated view names. Unknown names stop the run. |
| `--tick` | no | live tick | Whole number N. The run pauses the sim (`togglePause`), steps it to tick N (`stepTick`), and renders every view at tick N. Each view checks `placed.tick === N`. A run whose sim is already past N stops with `CITY_VIEWS_TICK_BEHIND`. Use it whenever two runs must give the same picture. |

Unknown flags, a repeated flag, a missing value or a missing required flag exit with code 2.
The message starts with `CITY_VIEWS_USAGE:`.

The browser needs Playwright. The script loads it from `PLAYWRIGHT_MODULE` when that variable is set.
Otherwise it loads `playwright`.

## Views file

A JSON array. Each entry has exactly these four fields:

```json
{
  "name": "avenue-facade-40m",
  "position": [-537.12, -57.05, -122.98],
  "target": [-577.12, -57.05, -122.36],
  "note": "Tower 30, +u face, centre height, 40 m out"
}
```

- `name`: letters, digits, `_` and `-`, at most 81 characters. It must be unique. It becomes the file name.
- `position`: camera position in world metres, `[x, y, z]`.
- `target`: the point the camera looks at. It projects to the centre of the picture.
- `note`: free text. It is copied into the record.

Every number must be finite. JSON cannot write `NaN`. A value such as `1e400` parses to `Infinity`, and the
script rejects it. A bad file stops the run before the browser starts:

- `CITY_VIEWS_BAD_VIEW: <name>: <field> ...` for a bad or missing field, or an unknown field.
- `CITY_VIEWS_BAD_FILE: <path>: ...` for a file that cannot be read or parsed.

These checks exit with code 3.

## Adding a view

1. Get the world point. For seed 424242 the tower boxes come from `deriveBlockBoxes(424242)` in
   `src/world/solids.ts`, and the canyon centreline comes from `warpCanyon` in `src/render/canyonWarp.ts`.
   `city-views.default.json` was made this way. The script is `.plans/skyriver-full-city/evidence/t2a/derive-default-views.ts`.
   It runs from the baseline checkout with `npx vite-node`.
2. Add an object to the views file. Keep the target inside the frame you want. Use a distinct name.
3. Run with `--only <name>` first to check the picture.

## Serving a build

Serve the build folder you want to test. The script does not start the server. With `--strictPort`, the server stops with an error when the port is taken, instead of using another port.

```sh
cd <build folder>/games/skyriver-demo
node node_modules/vite/bin/vite.js preview --port 4321 --strictPort
```

Then pass `--url http://localhost:4321`. Stop the server by its process ID when you finish.
The game takes 60 to 90 s to show its first frame on the reference Mac. The script waits up to 240 s.

## Output

```
<out>/
  views.json              one entry per run, appended on each run
  <tier>/
    <name>.png            interiors on
    <name>.interiors-off.png
```

`views.json` has a `runs` array. Each run records:

- `status` (`pass` or `fail`), `error`, times, `url`, `tier`, `interiors`, `size`.
- `tools`: Node, Playwright, Chromium and the script name.
- `git`: `HEAD` and the count of dirty entries of the folder that holds this script.
- `pageErrors` and `consoleErrors`.
- `views`: for each view, the requested camera, the camera that was set, the projected target, the
  stats of each picture (`tier`, `drawCalls`, `drawCallBudget`), the file name and SHA-256 of each picture,
  mean luminance, dark share, and (with `--interiors both`) the mean absolute difference.
- `views[].pictures[].detailWindow`: the district detail window of that picture, after the settle loop
  (see below). It holds `activeCells`, `pendingCells`, `rowsInUse`, `overflowRows`, `overflowCells`, `radiusM`,
  `density`, `capacity` and `settleUpdates` (the number of window updates the settle loop made).

Settle loop. Before each frame, the harness sets the camera and then calls the district detail window update
with the camera position (`scene.districtDetail.update`). It repeats the update until `pendingCells` is 0, with
at most 5000 updates. The first update always runs, because the window learns the new camera only in an update.
The loop does not render, so the volume history is not touched. Then the frame is rendered. A window that does
not settle stops the run with `CITY_VIEWS_DETAIL_NOT_SETTLED`. The loop uses the same window update as a frame,
so it gives the same window that the game holds at that camera.

The mean absolute difference uses the R, G and B channels, on the 0 to 255 scale. It is computed over the
whole frame and over a centred 400 x 400 crop. Luminance uses the Rec. 709 weights on sRGB values.

To start a clean record, delete `<out>/views.json`.

## Checks and exit codes

| Result | Exit code | Message |
| --- | --- | --- |
| Usage error | 2 | `CITY_VIEWS_USAGE` |
| Bad views file | 3 | `CITY_VIEWS_BAD_FILE` or `CITY_VIEWS_BAD_VIEW` |
| No first frame in 240 s | 1 | `CITY_VIEWS_NO_FIRST_FRAME` |
| Page error during the run | 1 | `CITY_VIEWS_PAGE_ERROR` |
| Target behind the camera | 1 | `CITY_VIEWS_BAD_POSE` |
| Picture with more than 99.5 % dark pixels | 1 | `CITY_VIEWS_BLACK_FRAME` |
| Two views with byte-identical pictures | 1 | `CITY_VIEWS_IDENTICAL_FRAMES` |
| The district detail window does not settle in 5000 updates | 1 | `CITY_VIEWS_DETAIL_NOT_SETTLED` |

The browser closes on every path, including failure. A failed run still appends its record to `views.json`
with `status: "fail"`.

## Artery stream views (T8c, revised T12d)

Seven views show the far-field vehicle streams from `src/world/arteryLayout.ts`. Their camera poses come
from the artery layout for seed 424242. A sky base is the lower sky layer. The upper layer is 30 m above
it. "Lit" means both sky layers have alpha above 0.5 at the sample.

- `streams-along-neon-market`, `streams-along-velvet-terraces`, `streams-along-spire-core`: the camera is on
  the centre line of the kept artery of that district that passes nearest to the district core, at a lit
  sample nearest to the core. It stands 150 m above the sky base of that sample. It looks along the artery
  in its flight direction, 12 degrees down.
- `streams-city-high`: the camera is 1400 m above the highest sky base of the layout. It stands over the
  point with the most kept arteries within 5 km (ties: nearest to the origin), where the tallest roof within
  900 m is at least 200 m below the camera. It looks across the arteries (perpendicular to their mean
  direction, toward their mean midpoint), 18 degrees down.
- `streams-side-foundry-docks`: the camera is 2000 m to one side of a kept foundry-docks artery, at the sky
  base height of a lit sample nearest to the district core. The side is the one with a clear gap of at
  least 60 m at the camera, and the sight line to the artery sample must keep 30 m from every solid. It
  looks at the artery sample.
- `streams-cross-spire-core`: the camera is 900 m to one side of a kept spire-core artery, 100 m above the
  upper sky layer at a lit sample nearest to the district core. It looks across the artery at a right angle,
  at the height of the upper layer. The sight line keeps 30 m from every solid.
- `streams-street-velvet`: the camera is at street level in velvet-terraces, 70 m above the deck at its
  point. The point is 500 m to one side of a kept artery, at a lit sample nearest to the district core. It
  looks up at the upper sky layer of that sample. The sight line keeps 30 m from every solid.

The derivation script is `.plans/skyriver-full-city/evidence/t12d/scripts/derive-views-t12d.ts` (it writes
the stream entries of `city-views.default.json`; the other views are kept). The poses are fixed for seed
424242. If the seed or the layout changes, derive new poses.

## Known limits

- Each picture is a frozen frame. The script calls `renderFrozen(tick, 0)`, so time does not advance.
  Rain and other effects do not move between views.
- Without `--tick`, the tick is the live tick at suspend time. That tick depends on wall-clock time,
  so two runs can differ. With `--tick N`, every view uses tick N (see the flag table).
- The sim stops advancing once the run suspends, so the volume history and rain state carry over
  from view to view in one run. The noise floor of a build is measured by two runs with the same `--tick`.
- The interior toggle sets the flag and renders at once. The script does not wait for the game's
  interior transition, which lasts 1.2 s of game time.
- Headless Chromium uses Metal through ANGLE. Numbers depend on the GPU and the driver.
- `drawCalls` is recorded but not checked against the budget. Some views exceed it. For example, the
  baseline `avenue-roof-oblique-b` uses 36 of 32 and `city-overview-high` uses 48 of 32.
- The default views are for seed 424242 at baseline commit 9bab0b75. If the seed or the layout changes,
  make new views.
- The `git` record describes the folder of this script, not the build that was served. Record the
  served build's commit yourself.
- One tier per run. Run the script again for another tier. Each run boots the game once.
- Default facade views sit at the tower centre height (y = -57 m for tower 30). Without interiors, that
  facade is almost dark in these frames (mean luminance about 5 of 255). So the interior difference is large
  even at 800 m. At y = 300 m the same facade matches the research numbers. See
  `.plans/skyriver-full-city/evidence/t2a/`.

## District camera rules (T5c)

The default views file holds 29 views: the 11 avenue views and the 18 district views (street, roofs and
skyline for each of the six districts). The district cameras follow these rules. Derivation script:
`.plans/skyriver-full-city/evidence/t5c/derive-t5c-views.ts`.

- A tile is the ground deck of the named district that lies nearest to the old look-at point. Ties go
  to the lower deck index. Deck 1200 is the civic-arcology tile. Deck 996 is the sky-gardens tile.
- `street-<district>` (civic-arcology): the camera stands on the street band centreline (the midpoint
  between the outer lot edge and the deck edge), 48 m above the deck, and looks along the street. The
  view is horizontal, so the deck lies in the lower half of the frame.
- `skyline-civic-arcology` and `skyline-sky-gardens`: the camera stands 1,200 m from the deck centre, 400 m
  above the deck, and looks at the deck centre. The horizontal direction is the first of W, E, N, S that keeps
  every drawn solid at least 100 m away, by a conservative circle test. Civic keeps W. Sky-gardens uses E,
  because W and N fail the 100 m test.
- The other 15 district cameras keep their T5b positions. Street views of the other districts keep 40 m above the deck.

## Sign and lamp views (T7t)

The default views file holds 33 views: the 11 avenue views, the 18 district views, the 3 sign views and the
probe `lamps-street-neon-market`. The rules below are the T7u rules. They replace the T7t rules for
`signs-civic-arcology` and `lamps-top-neon-market`.

- `signs-civic-arcology` (T7u): the target is the cluster centre, the horizontal point at the mean height (6.8 m)
  of the lowest sign-row cluster of the facade of building 3594. The cluster holds the shopfront bands at 5.4 m
  and 8.2 m, 160 m apart along the facade. The camera stands on the outward normal, at the smallest whole
  distance D of at least 60 m that puts both bands inside 90 % of the half width. The game camera has fov 62
  degrees and aspect 16:9, so D is 88 m. The T7t pose stood 60 m out. There the bands sat at NDC x = +-1.24, so
  they were outside the frame and only the window grid was drawn. Derivation script:
  `.plans/skyriver-full-city/evidence/t7u/derive/derive-civic-sign-view-t7u.ts`. The test DS-e checks the frame.
- `signs-neon-market` and `signs-velvet-terraces` keep their T7s poses (25 m above the deck).
- `lamps-street-neon-market` (T7u): a view straight down on an alley of neon-market deck 211 (deck top -12 m).
  The alley is the gap between lots 2 and 3 along z (it runs along x at z = -3367). The deck must have a street
  box in the masses: a deck without one draws no street, no pool and no lamp. The camera stands 120 m above the
  deck on the alley centreline. The target is 0.5 m off the foot, so the look direction is not exactly vertical.
  The rule, in order:
  1. The lowest height at which some camera on an alley centreline (stations every 10 m along the alley) has at
     least 30 lamp posts in frame. A post is in frame when its head centre projects inside 95 % of the NDC box.
  2. The camera stands in open air: no building mass or avenue box above it covers its XZ position.
  3. Every lamp in frame stands at least 2 m clear of every building footprint and avenue box.
  4. No lamp in frame is hidden: its head centre and its pole foot are tested as 3D segments from the camera,
     against the masses, the avenue boxes and the detail rows (awnings, ledges, roof units, signs; lamp rows excluded).
  5. The frame holds at least 10 lit and 3 unlit lamps, so the lamp table tests both states.
  Then the candidate with the most lamps in frame is taken. The frame holds 30 lamp posts (27 lit, 3 unlit). Derivation
  script: `.plans/skyriver-full-city/evidence/t7u/derive/derive-lamp-street-t7u.ts`. The 3D test is in
  `.plans/skyriver-full-city/evidence/t7u/derive/occlusion.ts`. The probe `lamps-top-neon-market` is removed. Its
  camera stood 220 m above the deck, and roofs covered most of its lamps.

## Silhouette views (T12c)

The default views file holds 44 views. The six `silhouette-<district>` views show each district's skyline
from outside its core. They were derived for seed 424242 by one rule:

- The core is the centre of the macro cell that holds the most buildings of the district. Ties go to the lower
  cell key. This is the top cell that the district detail tests rank first.
- The camera stands 700 m from the core, on the first of the directions W, E, S, N whose sight line is clear. A
  direction is refused when the camera is inside a box, when a box rises to the camera height within 150 m of the
  camera (the clearance is measured from the box edge), or when a box blocks the sight line beyond 300 m from the core.
- The camera height is the highest roof within 300 m of the core, plus 120 m.
- The target is the core at the height of that highest roof, so the skyline is level with the centre of the frame.

The derivation script is kept with the T12c evidence: `.plans/skyriver-full-city/evidence/t12c/silhouette-views.json`
holds its output. The views were captured as `after/high/silhouette-*.png` and `before/high/silhouette-*.png`.

## Far views (T12g)

The default views file holds 52 views. The six `far-<district>` views show the street glow of each district from
2,500 m away. They were derived for seed 424242 by one rule (script: `.plans/skyriver-full-city/evidence/t12g/derive-far-views.cjs`):

- The core is the target of the district's silhouette view (T12c), the centre of its top macro cell.
- The camera stands 2,500 m from the core, on the horizontal line toward the city origin (0, 0).
- The camera height is the district deck height (the kit `groundDeckY`) plus 500 m.
- The target is the core, at the height of its silhouette target, so the view looks at the core.

The far views are not checked for occlusion. The spire-core view looks up at the spire tower from 522 m, so the tower fills
the frame and the spire deck's glow falls below the frame.
## Walk views (T12f)

The six `walk-<district>` views stand at street level, in the core of each district. They are derived by a
script, from the building geometry of seed 424242 (not written by hand). The rule, as the note of each view states:

- The district core is the macro cell of the district with the most buildings.
- In that cell, the building with the widest street face is taken. A street face is one whose outward gap is at
  least 20 m (the gap rule of the district detail tests: five rays on the face, the nearest other building box or
  the deck border). Among the candidates, the one nearest to the centre of the cell is taken.
- The camera stands 12 m out from the centre of that face, 14 m above the deck.
- The view runs along the wall, 20 degrees to it, toward the centre of the cell. The target is 100 m away, at the
  camera height.

The derivation script is `.plans/skyriver-full-city/evidence/t12f/` (its output is `walk-views-derived.json`).

## Camera check (T14)

`check-view-cameras.ts` tests each camera with the game's own solid query (`deriveCitySolidQuery(424242)`, the query that
the T13 check used). The gap is the signed distance to the nearest solid, in metres. Run it from `games/skyriver-demo`:

```sh
node_modules/.bin/vite-node tools/render-evidence/check-view-cameras.ts [extra-views-file]
```

- The default views file is always checked. An optional extra views file may be given as the only argument.
- It prints one line per view: name, gap in metres, and the file. It exits 0 when every camera has a gap above 0.5 m.
- It exits 1 when a camera has a gap at or below 0.5 m. It exits 2 on a usage error or a bad views file.
- It writes nothing to disk.

`city-views.review.json` holds the play views (`play-<district>`) and the border views. The review set is
`city-views.default.json` plus `city-views.review.json`. `scripts/run-review-set-t14.sh` (in the T14 evidence folder)
captures both at once.
