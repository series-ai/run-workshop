# Skyriver Demo

Chase a red shuttle through a rain-slick neon megacity chasm among thousands
of free-flying cars — no roads anywhere. Built as a deterministic simulation
on the RUN engine ([RUN Syncplay](https://github.com/series-ai/venus)), rendered with
three.js, tuned for Android WebView (Galaxy S23 class).

The simulation runs as a custom deterministic runtime
(`createInstalledRuntimeAdapter` immutable-state pattern) inside the syncplay
runner at a fixed 30 Hz with per-tick checksums: the same seed and input trace
produce byte-identical checksum sequences, replays verify, and a future
networked peer would render the same flight. Ambient city and traffic are pure
seeded derivations from the same session seed. Building names use font outlines
from three.js. See the font notices below.

## Run it

```bash
npm install
npm run dev        # vite dev server on http://localhost:5197
npm test           # deterministic sim suite (node, no WebGL)
npm run typecheck
npm run build
```

Preflight (same checks RUN runs before deploy):

```bash
rundot preflight --phase all
```

## Controls

The default preset is **Mouse flight**. Move the pointer from the screen center to aim. The center has an 8 percent dead zone. Aim reaches full turn rate at 80 percent of the half-screen span. Left turns left. Up pitches up. No mouse button is required in free flight.

Read the [control preset table](docs/flight-controls.html) for all keys and response rates.

Use the HUD preset button to change controls. Open `?controls=legacy` for **Keyboard flight**. The help text changes with the preset and flight mode. Autopilot starts by default. It controls the route and speed. Touch keeps drag steering, the lower boost zone, and the mode and boost buttons. Boost multiplies forward speed by 1.8. The boost meter fills in 3 seconds.

Edge aim fits the existing turn-rate simulation. It also permits use of the HUD without pointer lock. Lateral thrust gives A/D a direct motion response. The ship keeps its heading during lateral and vertical thrust. All thrust uses the collision sweep and contact slide.

## Orientation & target device

Landscape. Performance targets: desktop 60 fps; Galaxy S23 WebView ≥ 45 fps
sustained across a 10-minute thermal window, with adaptive DPR and quality
tiers (traffic count, god rays) so render quality degrades before frame rate
does.

## Verification

Run `node scripts/check-traffic.cjs` for the traffic gate. This gate includes
R30 lamps, R32 pop detection, approach capture acceptance, the five repaired
suites, and the near-field suites. It fails if a required suite is absent.

Run the full `npm test` suite before you merge a traffic change. Run
`npm run typecheck` and `npm run build`. Regenerate both sealed snapshots
after source changes. Keep browser evidence outside Git.

## Vehicle design kit

Read the [vehicle design guide](docs/vehicle-design-language.html) for the shared
style, role recipes, effect anchors, and geometry budgets.
Run `npm run vehicles:check` to check the actual production meshes.
Run `npm run vehicles:workshop` to build the standalone vehicle workshop.

## City activity

Room runs turn on and off on all vertical building faces. Each run uses a
separate 32–80 second cycle. Permanent rooms keep the facade stable. The
window masks, building colors, and distant average remain in use.

Selected gantries and bridges have moving service light sequences. Some
balcony lights turn on and off. Roof antennas use paired warning flashes.
Small roof-plant indicators stay on cabinet sides. These effects use the
existing building materials and time input. They add no draw calls or traffic
agents. Check actual GPU and CPU frame times after shader changes.

## Frame pacing and building edges

Automatic quality waits 30 seconds before it retries a higher tier after a
slow tier causes a downgrade. Further downgrades remain available during that
wait. Traffic motion samples use a position-only path when direction is not
needed. The position math and flight response remain the same.

A weak, neutral edge catch keeps distant building masses separate. It uses the
existing tower shader and fog. Near buildings retain their physical bevels.
The catch adds no volume pass or light source.

## Searchlight fixtures

Five local searchlights have visible lamp heads. Two lamps use masts. Two lamps
use wall brackets at finite ledge edges. One lamp hangs below a gantry. Seeded
placement uses the sealed city surfaces and keeps the hardware clear of other
structures.

One instanced trim batch draws 45 boxes. Each lamp has a lens, a stepped
housing, a mounting foot, and two support members. The head follows the actual
beam axis. One source power controls the lens, fog scatter, and soft surface
light. Bloom gives each lens a small halo.

Run `npm test -- tests/lightFixtures.test.ts tests/fixtureLightShader.test.ts`
for fixture alignment, exact allocations, mount contact, power response, and
shader checks. The alignment limits are 0.002 m and 0.05 degrees. The browser
capture must also show a fixture in the pilot view. Use the validated R43 crop
and detector for the Low black floor and neon retention.

After renderer source changes, regenerate both sealed snapshots. Rebind their
source metadata with
`node tools/record-volume-migrations.cjs open-city-t5-light-fixtures`.
This stage permits only the declared lighting sources. It preserves the
historical geometry values and checks two fresh processes. Simulation changes
still need the D3 identity procedure.

### Frame cost and movement diagnostics

Run the frame cost budget and movement tools from `games/skyriver-demo`:

```sh
node tools/render-evidence/frametime.cjs ../../scratch/performance/frametime
node tools/render-evidence/movement.cjs ../../scratch/performance/movement-before 1.25 high
node tools/render-evidence/movement.cjs ../../scratch/performance/movement-after 1.25 high ../../scratch/performance/movement-before/trace.json
```

The budget tool checks all three tiers at DPR 1.0 and 1.25. GPU timer queries
measure the render pass. CPU render submission is a separate measurement.
Do not add CPU and GPU quantiles. The movement tool uses the same recorded
path for static, time, camera, player, and full-motion comparisons.

For renderer source changes, regenerate both snapshots. Then run
`tools/record-render-source-rebind.cjs` with one `--allow` argument for each
exact changed source path. This appends a source receipt and keeps the D3
fixtures unchanged. The recorder rejects simulation, world, dependency, and
configuration changes. Those changes need their own migration procedure.

## Visual reference (README-only credit)

The visual bar is inspired by the Megacity demo (Unity GDC 2019 / Three.js
port). Skyriver is an original composition: all architecture, vehicles, and
lighting here are procedural and first-party — no assets from that demo.

## License

The game generates its architecture, vehicles, and lighting in code. This
sub-project ships under the repository's
[RUN Repository Supplemental License v1.0](../LICENSE.md) alongside its
platform dependencies; see [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)
for three.js, platform package, and building name font notices.

## City study integration

The existing city remains the base. Building names use one word and solid lit
letters on reserved wall sections. Up to twelve existing supported ledges carry small
static figures and plants. Up to eight existing gantries receive supported covers.
The canonical city uses twelve ledges and eight covers.
The new structural parts use a separate sealed attachment family. Placement
keeps the original searchlight mounts and entry sightline clear. The original
mass and trim records keep their source IDs and exact transforms. Names and
ledge details share the existing opaque fixture draw. Covered links use the
existing trim draw.

The `syncplay-6.0.0-rc.51` part of the deterministic version is a historical
application contract identifier. It does not report the installed SDK version.
The source seal includes the actual package versions and dependency bytes.
The covered-link physical successor changes the application revision to
`skyriver-4`.

## Covered transit links

Compact trains travel inside the admitted covered links. Each train has two or
three cars and a cab at each end. Trains accelerate, brake, wait at each landing,
and return. Movement uses simulation time. Pause and forward or backward steps
restore the same train position.

Guide rails, landing markings, and ceiling lights finish each link. Train
geometry and link details share the opaque fixture draw. Movement changes only
route uniforms. It does not upload train vertices or add a render pass. Existing
fog, depth, bloom, and distance emission fade apply to this draw.

The trains stay inside the existing protected passages. The continuous floors
and roofs keep the player, camera, and traffic outside this detail. The train
model does not add exposed dynamic collision or passenger interaction. Route
admission records any excluded site and its reason. The canonical eight sites
pass the route and protected-passage checks without exclusions.

The transit source change keeps the full city graph and all physical rows
unchanged. Both runtime source seals must be regenerated after source edits.

## Lamp and sign presentation

Flier headlight and taillight colours stay steady. The filtered lamp kernels and
bloom provide their glow. Brake response, directional response, and acceleration
trails keep their existing motion signals.

The media atlas contains 26 campaigns. Ten campaigns retain their four animated
frames. Sixteen additional designs use single frames in the previously unused
atlas rows. The eight holograms retain their cells. Atlas dimensions remain
2048 square at High, with the existing 1024 option. Campaign choice varies by
panel and keeps a small district category preference.

Signs sort from far to near inside the existing colour draw. The sort moves
every instance attribute and both design texels together. The late depth draw
shares that data. signOrderEvidence() maps draw slots to canonical source IDs.
Physical authority and light proxies keep canonical order.

Building names reserve clear wall sections and a front viewing region. The
check includes all final signs and complete hologram drift. It protects views
within 35 degrees horizontally and 25 degrees vertically against boards up to
100 metres in front of the wall. Labels move within valid faces when needed.
The physical sign and city rows remain unchanged.
