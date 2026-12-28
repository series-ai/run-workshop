# Wreck Yard

Wreck Yard is a multiplayer physics game on RUN. Grab and throw objects, cut
voxel shapes, hit objects with the sledgehammer, and spray paint on yard surfaces.
Drive the buggy and move through the portals.
Each station shows a physics interaction.

The gravity gun beam goes through an open portal. You can carry a held object
through the portal, or walk through while you hold it. The beam goes through
one portal at a time. You cannot start a grab through a portal. The torch,
punt, and paint stop at a portal opening.

## Local play

Use Node.js 22 or later.

```sh
npm install
npm run dev
```

Open the printed URL. Each tab creates a multiplayer room. Open **Pause** to
copy its room code. Enter that code in another tab to join the same room.
You can also open the game with `?room=CODE`. Rooms support four players.
Each player gets a robot avatar when they join. The avatar leaves with them.

The local room authority uses port 4399. Set `WRECK_YARD_ROOM_PORT` to change
that port. Local play needs no RUN account or API key.

To use the RUN playground, copy `.env.example` to `.env`. Set
`RUNDOT_PLAYGROUND_KEY` to your playground key. Set `RUNDOT_SANDBOX_GAME_ID`
if you have an existing playground game. Run `npm run dev -- --mode playground`.
Playground mode can upload its server configuration.

The optional separate local server starts with
`node scripts/serve-local-multiplayer.mjs`. It uses game port 4398 and room
port 4399. Stop the server with Ctrl+C.

## Controls

On desktop, use WASD to move and the mouse to look. Keys 1–4 select the
gravity gun, plasma torch, sledgehammer, and spray can. Press or hold the
left mouse button to use the tool. A white outline marks the object that E
will use. Press O for orbit view. Escape opens
Pause and releases mouse capture. Resume captures the mouse again. Use
**Play in a window** if mouse capture is unavailable.
At the freight lift panel, keys 1–3 select floors.

On touch screens, use the left stick to move and drag the right side to
look. Tap the tool selector to go to the next tool. Hold **Cut** to use the
torch. Tap **Bash** to swing the sledgehammer. Hold **Spray** to paint surfaces.
Tap **Grab** to hold an object. Use
**Throw** or **Drop** to release it. **Jet** provides thrust. **Use** appears
near a machine or the buggy. The game targets landscape orientation.

Controllers use the RUN Gamepad API. LS moves and RS looks. RT uses the tool.
LT punts. A uses the jetpack. X uses the outlined object. B drops an object.
LB selects the previous tool. RB selects the next tool. Select toggles orbit view. Start opens
Pause. Use the Dpad or LS in menus, A to select, and B to return.

Short E/F taps remain queued until the simulation reads them.

Pause contains the room controls, graphics settings, sound settings, and
fullscreen controls. Multiplayer rooms continue while a player pauses.
Use **Performance capture** to record up to 60 seconds and save a local report.
Recording is off until you start it. The game does not upload the report.

## Regression checks

```sh
npm test
npm run test:e2e
```

The regression tests use the native physics engine and the game functions.
The browser tests need Chrome. They start the local game and check
multiplayer and controls.
Generated test results stay out of Git.

## Mobile Syncplay test

Rooms use the Syncplay runner defaults (6.0.0-rc.173). In a browser, confirmed
frames run in the frame update under a 20 ms budget, and solo steps get a
budget of one tick per frame. Do not set `maxConfirmedFramesPerTurn`: it turns
off the confirmed frame budget.

Test on an S23 Ultra during a stack collapse and after a reconnect. Save a
performance capture. Compare frame intervals, replayed ticks, queued confirmed
frames, and own-input substitutions. Own-input substitutions must stay at 0
with the default room input tolerance (6 ticks). Check that the queue drains
and the confirmed checksums agree at the same tick.

Native sleep uses the default 0.05 m/s threshold. For a separate physics test,
turn off game-side rubble freezing in both runs. Compare the default threshold
with 0.10 m/s on debris only. Keep continuous collision enabled with the default
safety factor of 0.5. Keep CCD enabled for thin fragments that can hit moving
bodies. Use the same physics settings and checksum cadence across peers.

## Build and deploy

```sh
npm run build
npm run deploy
```

The build checks the runtime identity, checks TypeScript, and creates `dist`.
The deploy command builds first and selects landscape orientation. It does
not request public visibility. Initialize a RUN game with `rundot init` if
its local production game binding is absent. Keep account bindings and
credentials out of Git.

`rundot/rooms.config.json` defines the room. The build copies it to
`dist/rooms.config.json` with the generated Syncplay identity and four-player
session config. Keep that file and `dist/thumbnail.jpg` in deployments.

After a change to simulation sources or `tools/voxel-kit/src`, run
`npm run identity:generate`. Commit the updated identity with the source
change. Clients and the room authority must use matching identities.

## Physics stations

- **06 Sort Line.** Put a crate or barrel on the belt. Use **Switch Gate** to
  direct the next item to the north bin, the south bin, or straight ahead.
- **07 Drop Test.** Use **Drop Balls** to drop two steel balls onto steel and
  rubber pads. The paint identifies each lane. The board measures the rebound
  and assigns the lower bounce to floor duty. Press the button to repeat.
- **08 Air Test.** Use **Fan Speed** to select low, high, or off. Put the foam
  ball over the grille. Compare its motion with the steel block.
- **09 Scrap Crane.** Put steel below the magnet. Use **Crane** to pick up the
  load and move it to the bin. Press it again to release the load.
- **10 Load Test.** Cut a colored support below the weight. Use **Reset Tower**
  to replace the test parts.

## Liquid Assets

The water tank and the lava basin share station 11. Water supports floating
props. Lava heats and removes exposed voxels from props in contact with it.
Lift a prop clear to stop erosion. Its remaining scorch then cools.

The steel hand in the lava is a movable voxel prop. It melts under the same
rules as other props. Fuel drums retain their existing heat, fuse, and blast
behavior.

Erosion uses saved simulation frames. Every 15 ticks, it edits at most one
source body and removes at most six selected surface cells. The existing
fragment rules can also discard small detached debris. Contact uses cell
centers, so an overlap below half a voxel may not erode yet. The performance
panel records `sim.lava`, `lava.edits`, and `lava.removedVoxels`.

## Road Test

Small stick movements register in both directions. Steering
uses more front tire grip for tighter turns at low speed. This aid decreases
as speed increases.

Four fuel barrels mark the road course. A car impact above 4 m/s lights a
short fuse. A close explosion breaks the buggy into movable voxel debris
and releases its driver.

One worker receives barrels from the short east conveyor. It carries each
replacement to an empty road position. You can take its load or move the
worker. It abandons a lost or lit load and returns for another delivery.
Its small loader body uses the same panel and material kit as the player
robots. Cut parts show their remaining steel voxels.
The worker uses the Syncplay deterministic state machine. Its motor,
carried barrels, and upright control act through native physics forces.
The road has at most eight barrels and one active delivery.

Use **RESET CAR** beside the start bay to call a fresh buggy. The magnetic
claw carries it to the bay, lowers it, releases it, and returns to its parked
position. Reset removes the previous buggy and its fragments. The parked
magnet attracts up to four nearby steel props. Gravity-gun grabs take priority.
The performance panel records `sim.roadCourse`.

Syncplay contact and hit events drive impact sound, drum damage, floodlight hits,
and crate breaks (`stepContacts` deduplicates per-shape events to one per body
pair). The physics adapter uses 64-bit collision categories (`WORLD_CATEGORY`
and `CAGE_CATEGORY`), per-second damping rates, and a 2.5 cm horizontal collider
inset on intact storage bay crates (`STORAGE_COLLIDER_SIDE_INSET`) so columns
can sleep independently after a torch cut. Performance captures include native
broadphase pairs, contact points, awake islands, and continuous sweeps.

## Syncplay integration

Start with `src/sim/session.ts`. It gives the native world to
`createPhysicsInstalledRuntimeAdapter3D`. Syncplay owns the world lease,
rollback checkpoints, state commitments, and snapshot transfer. It stages
the snapshot on the main thread and sends the page diff and compression
work to a Worker.

`src/sim/step.ts` applies the inputs, steps the world once, and returns the
updated game fields. `src/sim/codec.ts` encodes those fields as game sections.
Unchanged bodies keep their sections and can reuse the library's digests.
Body names and IDs let the game map native motion to voxels after rollback.
The step reads the positions of bodies near the hoop for scoring. The
adapter reads the full render view from the retained checkpoint, including
portal straddlers, teleport counters, and fluid output.

`src/game/match.ts` supplies the runtime, room connection, and off-thread
`src/game/checkpointArchive.worker.ts` archive worker to the Syncplay runner.
The runner owns startup, cancellation, and transport cleanup. The UI reads match
status from the runner lifecycle. The runner uses copy-owned inputs, and the
room applies the same session config and `src/sim/input-schema.json` contract on
all peers. `src/sim/input.ts` uses Syncplay's input codec. Players send their
controls and look angles. Each peer computes tool rays from the simulated avatar.

The checkpoint budget covers 256 history frames, up to 240 advances, and two
import slots. The room config uses Syncplay's snapshot defaults.
To set snapshot policy, use `deterministic.snapshots` in the room definition.

`src/sim/session.test.ts` checks snapshot staging, hydration, and replay
through the installed runtime. Standalone solver fixtures let individual
physics tests place objects before a step.

## Project files

- `src/sim`: deterministic game state, physics, carving, and the game codec.
- `src/game`: multiplayer sessions, input, and capture rules.
- `src/render`: scene, shaders, portals, interpolation, and player robots.
- `src/ui`: HUD, menus, and touch controls.
- `src/audio`: sound playback and settings.
- `public`: shipped sounds and thumbnail.
- `art`: source assets and generation records.

Syncplay runs at 30 Hz with four Box3D substeps per tick. Rendering
follows the display animation loop and interpolates poses between simulation
ticks. See `package.json` for the pinned `@series-inc/rundot-syncplay` version.

To rebuild the sound bank, run `node scripts/prepare-audio.mjs`. This command
needs FFmpeg with libmp3lame. Set `FFMPEG_BIN` to select its path. Source
recordings and receipts stay in `art/audio/raw`; processed MP3 files go in
`public/audio`. The asset manifest records the source and output files.
