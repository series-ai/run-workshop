# City tour harness

`city-tour.cjs` flies a list of stops on the real Skyriver game loop. For each stop it opens a
fresh page. It waits for the first frame, warms up, and measures. It records frame timing,
the game's frame timeline, GPU time, draw calls, quality steps, one end screenshot and a
validity block (shield contacts, district share, path length, start and end pose).

The script reports numbers. It judges validity only as defined below. It does not judge 60 fps.

## Run it

Start the game first. Use the preview build from `npm run build`:

```sh
node node_modules/vite/bin/vite.js preview --port 4401 --strictPort
node tools/render-evidence/city-tour.cjs --url http://localhost:4401/ \
  --stops tools/render-evidence/city-tour.default.json --out <dir> --tier auto --seconds 20 --warmup 8
```

Flags:

| Flag | Meaning | Default |
| --- | --- | --- |
| `--url` | Base URL of the game. Required. | none |
| `--stops` | Stops file. Required. | none |
| `--out` | Output folder. Required. Files go to `<out>/<tier>/`. | none |
| `--tier` | `auto`, `high`, `medium` or `low`. `auto` leaves the quality ladder on. | `auto` |
| `--seconds` | Measured time per stop, 1 to 600. | `20` |
| `--warmup` | Time before the measurement, 0 to 120. | `6` |
| `--size` | Drawing buffer, like `1600x900`. | `1600x900` |
| `--only` | Comma-separated stop names. Other stops are skipped. | all stops |

Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | Every selected stop has status `ok` and is valid. |
| 1 | A selected stop has a status other than `ok`, or another named error. The files are still written. |
| 2 | Unknown flag, missing flag or bad value. |
| 3 | Bad stops file. |
| 4 | Every selected stop ran, but at least one stop is invalid. All files are written first. |

Set `PLAYWRIGHT_MODULE` to the path of a Playwright package. When the variable is unset, the script
loads the module `playwright` by normal Node resolution. If the module does not load, the script stops
with `CITY_TOUR_PLAYWRIGHT_MISSING` (exit 1) before it writes any file. It does not try the other source.

Before each stop the script reads the 1-minute load average. When it is above 60, the script
waits 60 s and reads it again. It waits at most 5 times, then runs the stop. The number of waits is
recorded as `loadWaits`.

## Stops file

The file is a JSON array. Each stop has these fields and no others:

```json
{ "name": "street-neon-market", "spawn": [-9560, 120, -9625, 0], "input": "orbit", "district": "neon-market", "note": "..." }
```

- `name` matches `^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$` and is unique.
- `spawn` is `null` for the default autopilot start of the normal game. Otherwise it is
  `[x, y, z, yawDeg]`. The script then opens `?mode=freefly&spawn=x,y,z,yawDeg`.
  Pitch is not part of the spawn. A spawn starts level.
- `input` is one of:
  - `hover`: no keys.
  - `forward`: W is held. W is throttle up in the default preset, so the craft accelerates to 260 m/s.
  - `orbit`: W and Left Arrow are held. Left Arrow is turn left. The craft turns at a constant
    rate, 0.12 turns per second, so at 260 m/s it flies a circle of radius about 345 m. It holds
    level pitch. `orbit` needs a spawn.
- `district` is `null`, or the id of a district (for example `neon-market`). A district id is the
  archetype id from `src/world/districtField.ts`. For a district stop the validity block counts the
  share of measurement samples in that district.
- `note` is a plain string.

Yaw is in degrees. 0 points along +Z. Positive yaw turns toward +X, so 90 points along +X.

## Validity block

Each stop record has a `validity` block. It uses these measures:

- `collisions`: the number of shield contacts in warm-up and measurement together. A contact is a
  `shield` event that the game emits when the craft touches a solid (`session.runner.subscribeEvents`).
  The counter starts after the first frame and before the warm-up.
- `minGapM`: `null`. The game does not expose a solid clearance value, and the tool adds no hook for it.
  The block gives the reason in `minGapReason`.
- `districtShare`: for a district stop, the share of measurement samples whose craft position lies in
  the named district. A sample is taken on every animation frame. The district comes from
  `__skyriverDiag.district.fieldArchetypeAt(x, z)`, a read-only accessor for the district field that
  the urban grid uses. For a stop with `district: null` the value is `null`.
- `pathLengthM`: the sum of the 3-D distances between consecutive measurement samples.
- `startPose` and `endPose`: the first and last measurement samples (x, y, z, yaw, pitch, speed).
- `valid`: `true` only when `collisions` is 0 and, for a district stop, `districtShare` is at least 0.8.

The `Valid` column of `tour.md` shows `yes`, or `no` with the reasons. An invalid stop keeps all its
numbers. Its reasons are also listed below the table.

## Default stops

`city-tour.default.json` holds 11 stops. Its names and roles:

| Stop | Input | District | Way |
| --- | --- | --- | --- |
| `avenue-default` | hover (autopilot start) | none | The normal game start. |
| `avenue-freefly` | forward | none | The default free-flight start, written as a spawn. It starts inside the avenue and is expected to be invalid. |
| `street-<district>` (6 stops) | orbit | the district | Orbit above the roofs of a low district. Altitude is 45 m above the highest roof in the disc. |
| `overview-districts` | orbit | none | Orbit over urban districts, 100 m above the highest roof in the disc. |
| `overview-avenue` | orbit | none | Orbit 1.35 km from the avenue centreline, above the roofs of its disc. |
| `spire-core-top` | orbit | `spire-core` | Orbit centred on a spire-core building, 300 m above the highest roof in the disc. |

A street stop is an orbit, not a straight street. At 260 m/s a straight street path of 28 s covers about
7 km, and no street-level sweep of that length exists in the city. Each street stop records its height
above the ground deck in its note.

`city-tour.derive-stops.ts` writes this file. It reads the city data for seed 424242 and
dry-runs each candidate with the production simulation, the same inputs and the same 8 s warm-up
and 20 s measurement. A candidate is kept only when it passes at four start offsets (0, 15, 30 and
45 m along the heading), because the browser starts the craft a few metres past its spawn.

Run it from `games/skyriver-demo`:

```sh
npx vite-node tools/render-evidence/city-tour.derive-stops.ts -- --out tools/render-evidence/city-tour.default.json
```

`--out` is required. Its value must end with `.json` and must be inside the repository. The script
prints the absolute output path before it writes. It takes about 2 to 3 minutes.

## Method

- Each stop uses a new browser context and a new page. The boot is cold.
- `?frametime=1` turns on the game's frame timeline.
- The script waits for the first frame, or for the startup alert. A startup alert ends the stop
  with `boot-failed` and the alert text.
- The shield counter starts after the first frame. The keys for `forward` and `orbit` are held from
  the start of the warm-up and released after the measurement.
- The game runs with its native animation loop. The harness does not pause it and does not
  replace its clock.
- An injected `requestAnimationFrame` recorder stores one timestamp and one craft pose per frame. Gaps are
  the differences between consecutive timestamps. It also records quality step changes.
- `stats()`, `tiers.stepId` and the drawing state are sampled once per second from Node.
- GPU time comes from `EXT_disjoint_timer_query_webgl2`. It uses `installGpuTimer` from
  `frametime.cjs`. A GPU number is `invalid` when fewer than 60 valid samples exist.
- A screenshot is taken at the end. Its mean luminance and the share of pixels below 8/255 are
  computed in the page. A share above 0.995 gives status `invalid-dark`.

## Status values

- `ok`: the stop ran and the picture is not dark.
- `boot-failed`: the game did not reach a first frame, or it showed a startup error. The error text is in `error`.
- `page-error`: the page raised an uncaught error during the stop. The numbers are still recorded.
- `invalid-dark`: the end picture is too dark to count as a scene.

## Output

`<out>/<tier>/tour.json` holds all numbers for every stop. It also records the URL, the commit
of the folder that holds the script, the dirty-file count, the date, the tool versions, the machine load
at the start and end of each stop, the number of load waits, and the validity block.

`<out>/<tier>/tour.md` holds one table. Its columns are the stop, the status, the validity, the mean FPS,
the gap p50, p95, p99 and max, the share above 16.67 ms, the CPU p95, the GPU p95 or `invalid`, the quality
step at the start and at the end, and the draw-call median and max.

Screenshots are in `<out>/<tier>/screenshots/`.

A second run with `--only` adds to the existing `tour.json` of the same tier. It replaces the
stops it runs. It records the run in `runs`. The URL, tier, seconds, warm-up, size and stops
file hash must match the existing file. Otherwise the run stops with `CITY_TOUR_MERGE_MISMATCH`.
Use a new `--out` folder for different settings. A change to the stops file changes its hash, so
start a new folder after you regenerate the stops.

## Limits

- The headless browser runs at a 120 Hz frame cadence. The gap p50 is 8.3 ms in most stops. The
  60 fps rule is applied when the results are read: the share above 16.67 ms must be at most 5 %,
  and the p95 gap at most 17.5 ms.
- The quality ladder judges frames against 60 fps on every display (`SKYRIVER_FRAME_BUDGET_MS`).
  Earlier runs used the display estimate, which made the ladder drop quality on a 120 Hz display.
- The start pose of a stop depends on the boot. The craft is a few metres past its spawn at the
  first frame, and the start time varies. The stops are chosen with this in mind (see the derive step).
  A stop with little clearance can still fail. Its result is recorded as it is.
- A spawn starts level. Its pitch is always zero, so an overview is a level view.
- No clearance value is reported. `minGapM` is `null` for every stop.
- The machine is shared with other heavy work. Load is recorded per stop, and the tool waits when the
  1-minute load is above 60.
- GPU timer queries show the composer pass time. They do not show display presentation.
- Each stop is one run. The script does not repeat a stop. Repeat the stop with `--only`.
