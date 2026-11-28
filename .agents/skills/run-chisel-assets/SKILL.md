---
name: run-chisel-assets
description: Author, color, validate, visually review, thumbnail, and stage RUN Chisel low-poly avatars, props, creatures, and environments for the showcase and jam-ready-assets.
---

# RUN Chisel Assets Workshop Skill

Use this skill whenever creating, modifying, validating, visually reviewing, or publishing `run-chisel-*` assets across `tools/run-chisel-packs`, `games/run-chisel-showcase`, and `~/dev/jam-ready-assets`.

## 1. Canonical Architecture & Asset Map

- **Pipeline root**: `tools/run-chisel-packs/`
- **Showcase app**: `games/run-chisel-showcase/` (Tabs: `Spec`, `Asset Gallery`, `Avatar Lab`, `Context Stage`, `S23 Ultra Perf Bench`)
- **Staged packs (`contracts/data/packs.json`)**:
  - `run-chisel-core/3D/characters` (`CC0-1.0`) — 53-joint Quaternius UAL1 rig, 89 CC0 clips, `body_athletic`, `body_heavy`, `body_slim`, heads, hair
  - `run-chisel-medieval/3D/characters` & `3D/medieval`
  - `run-chisel-ww2/3D/characters` & `3D/ww2`
  - `run-chisel-sim/3D/characters` & `3D/sim`
  - `run-chisel-cyberpunk/3D/characters` & `3D/cyberpunk`
  - `run-chisel-monsters/3D/characters` & `3D/monsters` (Orc, Troll + 8 creatures across 7 Mesh2Motion CC0 rigs: `quadruped`, `arachnid`, `avian`, `dragon`, `kaiju`, `serpent`, `aquatic`)

## 2. Hard Visual & Performance Rules (S23 Ultra 120 Hz Law)

Check exact numbers in `contracts/data/budgets.json`:
- **Composed avatar**: `<= 2,200` tris total (worst cross-pack mix + 2 held items), `<= 3` draw calls (`1` merged skinned mesh + up to `2` held props), zero shadow maps (shared blob shadow).
- **Slot triangle caps**: `body <= 1,100`, `head <= 280`, `hair <= 220`, `torso <= 700`, `legs <= 520`, `headwear <= 360`, `back <= 320`, `held <= 400`.
- **World prop tiered caps** (by max bounding-box extent `max(dx, dy, dz)`): `small` (`< 2.0 m`) `<= 1,000` tris (`<= 128 KB`), `module` (`2.0..6.0 m`, walls/roofs/vehicles/trees) `<= 2,500` tris (`<= 320 KB`), `hero` (`>= 6.0 m`, keeps/buildings/landmarks) `<= 4,500` tris (`<= 576 KB`).
- **Single material (`Poly_Atlas_Mat`)**: `FrontSide` only (`doubleSided: False`). Open cloth flaps/cloaks/skirts/trenchcoats MUST use `two_sided=True` (`thickness=0.004..0.006`, `inner_ao=-0.2`) so no backfaces disappear.
- **7 Semantic UV Regions**: `u` selects `skin`, `hair`, `primary`, `secondary`, `accent`, `metal`, `eye`; `v ∈ [0.15, 0.85]` encodes subtle AO shading. Never set `ao < -0.12` on dark boots.
- **Grounded props & bipeds**: Bind feet / lowest prop vertex cleanly at `y = 0.0` (glTF Y-up; Blender `Z = 0.0`).
- **Held items (`hand_r` / `hand_l`)**: Local grip center `(0, 0, 0)`, handle along `+Y`, aim/blade forward along `+Z`.
- **Construction-kit layout overview**: `<= 60` draw calls (measured after static batching) and `<= 450,000` triangles at 384 x 854 px, DPR 3, with roofs off and with roofs on (`contracts/data/budgets.json`). The Context Stage merges static props into 24 m spatial chunks (base + roof layers) sharing one palette-baked material, so draw calls stay low regardless of distinct prop count while keeping animated props, halos, roof toggles, route frustum culling, and picking intact. After `npm run build:local` in the showcase, run `npm run meter:layouts` in `tools/run-chisel-packs`. The command fails when a layout is over budget. It also reports the eye-level route view for information.

## 3. Authoring a New Asset Step-by-Step

Read [Color and context cohesion](../../../tools/run-chisel-packs/docs/visual-direction.md#3-color-and-context-cohesion-c) and the pack's `brief` in [color-direction.json](../../../tools/run-chisel-packs/contracts/data/color-direction.json). Define the field, support colors, and focal color before you model the asset. Check these roles in a real scene with an avatar and neighboring props.

Set the ground and distant structures first. Use low-chroma ground, shallow contrast between seams and slabs, and subdued distant repeats. Join straight, corner, and junction tiles in the same review. Match the colors where their edges meet. Keep the action against a field that separates its light and dark values. Use color accents on the action and on cues that show the route.

Use the pack defaults first. Add a prop override only for the material regions that need a different color. Update the pack brief, avatar defaults, prop palette, and stage colors when you add a pack. Assign colors through the seven UV regions. Keep light and dark values distinct in a 128 px prop image and a 390 px scene.

Read the outline before you add surface detail. At 128 px, check the main mass, one or two useful secondary shapes, and the gaps at openings, wheels, or joints. Remove small features that merge into one patch. At 390 px, check that posts, signs, and props leave space around faces, hands, and working parts.

For a main prop, model one feature that shows how it works. Use a few large seams, folds, or worn edges to identify each material. Check the material close up and at 128 px. See rule S6 in the visual direction guide.

Use metres and the 1.80 m adult reference. Check the working height of seats and counters, the clear size of doors, and seated fit inside vehicles. Check an animal with its rider or cart at native scale. See [world prop and scene review](../../../tools/run-chisel-packs/docs/visual-direction.md#6-world-prop-and-scene-review).

1. **Inspect budgets, packs & generate boilerplate**:
   ```bash
   cd tools/run-chisel-packs
   npm run scaffold -- --list
   npm run scaffold -- --kind prop --pack medieval --id prop_anvil --label "Blacksmith Anvil"
   # Supported kinds: part (--slot ...), held (--hand hand_r|hand_l), prop, creature (--rig ...)
   ```
   Adapt the builder in `out/scaffolds/<id>.py`. Follow the registration path printed by the command. For a new theme, see [Add a theme](../../../tools/run-chisel-packs/README.md#add-a-theme).

2. **Build GLBs, validate contracts, and export showcase catalogs**:
   ```bash
   cd tools/run-chisel-packs
   npm run build       # Headless Blender -> out/jam-stage/ + out/meta/manifest.json
   npm run validate    # Rig, geometry, budgets, prop scale, and baked colors
   npm run catalog     # Updates games/run-chisel-showcase/public/catalog/
   npm run typecheck && npm test
   ```

3. **Visually inspect in the real Three.js shader** (never trust headless geometry alone):
   ```bash
   cd tools/run-chisel-packs
   # 4-angle contact sheet (front 3/4, side, rear, high):
   npm run snapshot -- --out out/review/prop_anvil_views.png --views prop_anvil
   # Animation phase contact sheet:
   npm run snapshot -- --out out/review/wyvern_walk.png --clip Walk --phases 0,0.25,0.5,0.75 monster_ember_drake
   # Native 1.0x scale check next to the 1.80m human gauge:
   npm run lineup -- --out out/review/scale_check.png monster_warhorse monster_tyrant_rex prop_anvil
   ```

4. **Render 512x512 Gallery thumbnails & run full showcase check**:
   ```bash
   cd games/run-chisel-showcase
   npm run thumbnails -- --all --force    # Writes <leaf>/<relDir>/Previews/<id>.jpg
   npm run typecheck && npm test && npm run build:local
   cd ../../tools/run-chisel-packs
   npm run verify:visual -- --out /tmp/chisel-visual-check
   # Scenes and the 64-avatar bench at desktop and phone widths:
   npm run verify:visual -- --only '^(09|10)' --out /tmp/chisel-scene-review
   # Draw-call and triangle budget of every construction-kit layout:
   npm run meter:layouts
   # Start and end of every kit route at desktop and 390 px, roofs on:
   npm run verify:routes -- --port 4198 --out /tmp/chisel-routes
   # Fail route ends that look at a near wall or past the map edge (no browser):
   npm run verify:framing
   ```

   Review the route end captures before you hand off a layout. A route end must show its destination, not a wall 1 m away and not the empty ground past the map edge. `verify:framing` fails a route end when the median ray distance is under 1.5 m, when one piece within 2 m fills more than half of the view, or when more than 35% of the rays are edge void: at or below the horizon, out of the layout bounds, with no hit before the fog is opaque. Tag only roofs and ceilings with `hideWithRoof`, never a wall that stands on a walking floor.

   Check the intended action at desktop, 390 px, and 320 px. Keep faces, hands, and working parts visible. In grayscale, check the actor and working prop against the surface behind them. In color, keep the strongest contrast at the action. Use the full scene view to check the layout. Rebuild and render thumbnails again after a prop palette change. Staging rejects GLBs with stale baked colors.

### Light sources

A prop that gives light (a lamp, sign, screen, flame, lava, crystal, or glowing fungus) needs an entry in the pack light map, `tools/run-chisel-packs/contracts/data/lights/<pack>.json`. The entry names the emissive palette region and up to 4 soft halos (`glow`, `floor`, or `wall`) in prop space. Run `npm run lights:probe -- <pack> <prop id>` to find where the glowing region is. Every placement of the prop then gets its halos on the Context Stage, in one additive draw call per layout. Keep day-pack lights subtle with the pack `gain`. See [Light maps](../../../tools/run-chisel-packs/README.md#light-maps).

## 3.5 Synty-Grade Pure Code-Gen Craft & Scene Execution System

Proven across **interior** (`monsters/ash-king-colonnade` vs. Synty `POLYGON Dungeon Realms`), **exterior daylight** (`medieval/harrowgate` vs. Synty `POLYGON Fantasy Kingdom`), **night urban neon** (`cyberpunk/mercy_line` & `floodline_interchange` vs. Synty `POLYGON Sci-Fi Cyber City`), **wartime European theatre** (`ww2/kestrel-head-front`, `alderwick-exchange`, `terncombe-strand`, `bramley-parcel-yard`, `ashfold-mail-field` vs. Synty `POLYGON War Pack`), and **modern urban daylight** (`sim/bellwater_cut`, `lantern_steps`, `alder_exchange`, `kestrel_cross`, `halden_viaduct`, `marrow_interchange` vs. Synty `POLYGON Town & City Pack`) at `0 KB` textures and locked `16.7–16.8 ms` mobile P95. Apply these seven rules whenever authoring new packs, hero props, or showcase levels:

1. **Build-time BVH AO + dihedral edge-wear curvature (`polykit.py`)**: `write_prop_glb()` automatically runs 16-ray BVH crevice occlusion (`0.36`) plus quantized-edge dihedral curvature baking (`+0.078` convex bevel edge-wear highlight, `-0.105` concave crease shadow) into `uv.y` and baked `COLOR_0`. Model intentional bevels, recesses, and overlapping plates so the baker carves crisp light/shadow relief at zero texture and zero runtime GPU cost.
2. **Lofted faceted silhouettes & outdoor organic craft (`polycraft.py`)**: Import canonical sculpting helpers from `polycraft` (also re-exported on `polykit`):
   - `faceted_arch_shell(...)` — multi-ring chamfered lofted shells for arched armor pauldrons, domes, hoods, and curved stonework (handles mirrored X winding automatically).
   - `fretwork_band(...)` — 3D recessed/raised geometric Greek-key and stepped-frame architectural/armor reliefs.
   - `scale_mail_patch(...)` — staggered, slightly tilted overlapping shingle/scale/tile courses.
   - `shingled_roof_slope(...)` — staggered beveled slate/clay roof shingle courses with natural weathering jitter.
   - `faceted_foliage_cluster(...)` — true flat-shaded displaced geodesic icosahedra crowns with whole-tree vertical AO (zero horizontal lathe rings or pancake stripes).
   - `stratified_rock_cluster(...)` — angular geodesic rocky crags & mossy boulders with automatic downward-face culling on grounded bases (zero dark underside artifacts).
   - `gothic_lancet_window(...)` — pointed arch surround, sill, recessed dark glass, and mullion/transom relief for hero facades.
   - `streaming_pennant(...)` — wind-swept twin-tailed forked spire pennants for towers and citadels.
   - `catenary_strand(...)` — mathematical parabolic sag curves for ropes, power cables, chains, and festival pennant bunting.
   - `jagged_flame_spire(...)` — multi-blade spiraling angular low-poly flame spires (never use smooth single-cone flames on hero braziers or hearths).
   - `geometric_emblem(...)` — chiseled concentric heraldic diamond-chevron relief for banners, hoods, and shields.
3. **3-plane hero composition (Interior, Exterior Daylight & Night Neon Baselines)**:
   - **Interior baseline (`monsters/ash-king-colonnade`):** Looming 3/4 foreground silhouettes, leading parapets, dense storytelling clutter, deliberate asymmetric hero break, overhead vaults/chandeliers, and neutral foreground lighting against luminous colored depth fog.
   - **Exterior daylight baseline (`medieval/harrowgate`):** Front-3/4 golden-hour sunlight facing the hero façade (never backlit in shadow) paired with cool sky-lavender shadow fill, stylized flat-bottomed clouds tuned to the skyline's actual elevation band (`13°–25°`), layered multi-tier skyline silhouettes (foreground cottage/waterwheel -> mid curtain/gatehouse with climbing ivy & banners -> soaring citadel keep & jagged mountain crags), and continuous dressed causeways with world-space macro meadow breakup.
   - **Night urban neon baseline (`cyberpunk/mercy_line`, `floodline_interchange`, `kettle_row`, `kettle_court`):** Anisotropic rain-slicked wet street reflections (`uPolyWetness` stretched Fresnel puddles over darkened asphalt), procedural sci-fi composite panel seams & architectural floor-band skyscraper window suites (`polyMaterial.ts` `run-chisel-atlas-v16`), dual-region emissive props in `lights/<pack>.json`, translucent holographic landmarks, illustrated Canvas2D signage/kanji/wireframe-map decals (`stage-atmosphere.json`), subtle diagonal neon rain curtain (`StageCyberRain`), warm-amber left vs. electric-cyan/magenta right foreground triad separation, dual-neon Fresnel avatar rim lighting, and living foreground cast grounded cleanly on flat aprons (`y = 0`, verifying ramp/deck elevations before placing walkers in `routeCast.ts`).
   - **Wartime European theatre baseline (`ww2/kestrel-head-front`, `alderwick-exchange`, `terncombe-strand`, `bramley-parcel-yard`, `ashfold-mail-field`):** Desaturated wartime palettes (olive-khaki pastures, cool coastal slate, warm ochre plaster, crisp crimson/gold focal accents), tightened `polyIsWall` vertical threshold (`smoothstep(0.08, 0.20, polyWN.y)` in `polyMaterial.ts`) so masonry bump/grain never bleeds onto angled geodesic foliage or sky elements, plump chamfered pillow sandbags, multi-blade `jagged_flame_spire` wreck fires without solid mesh soot blobs, sky-blended distant horizon smoke plumes (`>= 30 m`) paired with GTAO-safe translucent foreground `volumetrics` + embers, banking aircraft / distant warships / beach landing craft for epic depth, and European stencil/HQ signage decals (`stage-atmosphere.json`).
   - **Modern urban daylight baseline (`sim/bellwater_cut`, `lantern_steps`, `alder_exchange`, `kestrel_cross`, `halden_viaduct`, `marrow_interchange`):** Dial down `uPolyGrain` via `setPolyMaterialGrain(mat, 0.14)` in `MultiContextStage.tsx` so medieval stone-mortar grain never bleeds onto smooth modern vehicles, metal lockers, water coolers, concrete viaducts, or drywall offices; pair bright cerulean-to-golden-hour skies (`stageLighting.ts`) with airy lavender-blue shadow lift (`StagePostProcessing.tsx`), warm architectural interior lights inside enclosed transit halls/offices (`stage-atmosphere.json`), geodesic faceted foliage trellises & columnar street trees (`faceted_foliage_cluster`), crisp storefront/station signage decals (sized with generous horizontal margins so text never clips), and bustling multi-material pedestrian casts at both route starts and ends (`routeCast.ts`, checking 390 px mobile for zero chair/furniture overlap).
4. **Value hierarchy & foreground/background color temperature separation**: Keep architectural stonework low-chroma (`#55–#75` range; banish saturated primary/toy colors on props and clutter). Light foreground framing silhouettes with a neutral/warm architectural key so they pop in dark, crisp contrast against luminous colored depth fog and practical back-lighting in the midground and background.
5. **Contract-driven atmosphere, crisp halos & GTAO-safe volumetrics**:
   - Keep `lights/<pack>.json` emissive halos tight (`glow` radius `<= 3.5 m`, hero fires `<= 1.6 m`, intensity `<= 1.2`, enforced by `lightMap.test.ts`) so sculpted geometry stays sharp rather than washing out.
   - Author per-route practical lights, particles, GTAO-safe `Points` volumetrics (`count <= 64`, `opacity <= 0.2`), and Canvas2D signage decals in `tools/run-chisel-packs/contracts/data/stage-atmosphere.json` (validated by `stageAtmosphere.test.ts`)—**never** place large transparent `Mesh` planes in front of `GTAOPass`, because `GTAOPass`'s override depth pass treats meshes as solid walls.
6. **Desktop + Mobile parity & world-space surface breakup**: Desktop route views (`width > 640`) run `RenderPass -> GTAOPass -> UnrealBloomPass -> OutputPass -> GRADE_SHADER` (`StagePostProcessing.tsx`), while shared `polyMaterial.ts` applies world-space triplanar detail (`proceduralDetail.ts`) plus low-frequency macro ground variation that dissolves 2 m outdoor terrain grids on both desktop and mobile (`<= 60` draw calls, `16.7–16.8 ms` P95).
7. **Multi-pass visual critique loop (Desktop + 390 px Mobile)**: Never stop after Pass 1. Run tight layout/lighting/palette iterations (`npm run catalog -- --pack <p> && npm --prefix ../../games/run-chisel-showcase run build:local && npm run verify:routes -- --only '<layout>/main'`, ~12 s/pass), compose a Desktop + 390 px Mobile + Reference comparison sheet with `npm run compare:route`, and inspect both desktop and mobile renders before running full `build + validate + meter:layouts`.

## 3.6 Synty-Grade Character, Joint & Material Craft (UAL1 Humanoids)

Proven across the Core + Medieval character overhaul benchmarked against Synty `POLYGON Knights` and `POLYGON Fantasy Kingdom` at `<= 2,200` composed triangles and `0` animation/joint errors across all 89 UAL1 clips:

1. **Compact Synty `0.84` heads, tucked neck sockets & sculpted hair (`polykit.py`, `build_core.py`)**:
   - Build faces with compact heroic proportions (`y_chin = 1.728`, `y_crown = 1.982`, sharpened front squareness `0.40–0.48` inside `HEAD_ENVELOPE`), a **front-only recessed orbital shelf** (`y_eye = 1.852`, `-9` to `-13 mm` on front/temple columns only so the back of the skull never bands), tapered almond eye quads, outer-tapered brow bars, a soft flat-bridge nose prism, swept 4-facet wedge ears, and a flush minimal lip plane.
   - **Head-to-neck seam invariant**: Extend `body`'s `neck_top` up into the skull cavity (`y = 1.734`, `inset = 0.92`, `100% SKIN_HEAD`) and keep `head`'s bottom throat `plug` (`y = 1.710`, `0.036–0.041`) strictly narrower than the chin so slim necks never show an inverted collar flange.
   - Build facial hair as full cheek-to-jaw-wrapping faceted geometry (`head_stern` sideburn-to-spade beard + integrated handlebar mustache sitting strictly outside `cheek`/`jaw` skin with a closed underside), and add face-framing temple locks or broad cheek curtains (`_add_cheek_curtains`) across hairstyles.
2. **Anatomical base limbs, joint continuity & UAL1 skinning invariants (`polykit.py`, `build_core.py`, `build_packs.py`)**:
   - **Non-inverted limb tapers & proportion headroom**: Keep base `make_body` anatomical tapers strictly non-inverted (`thigh > calf > knee > ankle` and `deltoid > bicep >= forearm > wrist`) inside the UAL1 `Dance_Loop` / `Sitting_Idle_Loop` lateral clearance envelope, and drive broad heroic shoulder-to-head ratios (`2.1–2.4×`) via skeletal `shoulderWidth` / `torsoBulk` / `headScale` (`1.06` default on human presets, `0.98–1.14` range) so armpits expand outward with shoulders instead of clipping into ribs. In `contracts/proportions.ts`, shorten `neckY` on non-default heroic presets (`clamp(1 - 0.42 * |upperTorsoY - 1|, 0.84, 1.0)`) and couple `neck_01` width to `torsoBulk` + `shoulderWidth` so short-leg heroic presets (`legRatio 0.90–0.94`) never stretch a giraffe neck while keeping `PROPORTION_DEFAULTS` exact identity. Whenever changing `body_slim`/`body_heavy` `arm` multipliers, keep `armThicknessFactorFor` in `contracts/proportions.ts` synced.
   - **Wrists (eliminating puppet-joint black cracks)**: Taper bare forearms to `arms[6]` at `x = 0.678` (`100% lowerarm_l`). Tuck `build_hand` root `specs[0]` at `x = 0.660` (`100% hand_l`, strictly narrower than `body_slim`'s forearm end to satisfy `validate.ts`), and seat `specs[1]` at `x = 0.683` matching the forearm cross-section with blended `SKIN_WRIST_HAND_L` (`lowerarm_l: 0.42, hand_l: 0.58`) + lifted wrist-band AO (`+0.04`).
   - **Ankles & boots (eliminating hourglass pinch & Achilles V-notches)**: Drop `legs[7]` into the heel at `y = 0.108 m` (`cz = -0.044`, keeping `minZ >= -0.092` on `body_orc`), align `legs[5..6]` concentrically (`cz = -0.048`), use per-station top-tapered `build_foot` (`0.76` ankle throat taper seated inside the octagonal boot/greave shaft, heel-back top `< 0.106 m`), and deterministic `ring_skins` (`100% foot_l` heel/collar, `45/55` ball, `100% ball_l` toe) so the ankle never shears against the boot or floats above `y = 0`.
   - **Knees & elbows (LBS volume preservation)**: Use balanced deterministic ring weights across all packs via `_default_leg_skin` / `_default_arm_skin` (`SKIN_KNEE_HI_L`/`LO_L` `84/16` over `86 mm`; `SKIN_ELBOW_HI_L`/`LO_L` `89/11` over `46 mm` to pass `minorRatio >= 0.75` even under 135° `Melee_Hook`/`Sword_Attack`).
   - **Shorts & rolled sleeves**: Never declare `covers: ['thigh']` on shorts that end above `legs[2]` (`y = 0.676`) without welding a closing `'skin'` band from the shorts hem lip down to `legs[2]` (`SKIN_KNEE_HI_L`) — otherwise culling `body`'s lower thigh creates a missing-leg hole above the knee while leaving it unculled double-counts collision tris. Keep rolled shirt cuffs (`work_shirt`) proximal to the elbow hinge (`<= 3.06`) so cuffs never poke backward when jogging.
   - **Tassets, aprons & cross-pack budget discipline**: Do not widen base UAL1 `make_body` lateral torso/limb widths past the UAL1 `Dance_Loop` / `Ranged_2H_Shooting` clearance envelope; build heroic volume on outer armor/clothing parts instead. End rigid cuirasses/workshirts at the belt (`y = 1.136–1.142`) and skin split front tassets/apron flaps with `pk.skirt_skin(1.0 -> 0.18 -> 0.0)` so `assertGarmentLegClearance` passes cleanly across `Sitting_Idle_Loop` and `Jog_Fwd_Loop`. Give custom headwear `hides_hair: True` with an integrated hair cap whenever `> 29` tris so worst-case cross-pack composed triangles stay `<= 2,200`.
3. **Per-region texture-less PBR separation (`polyMaterial.ts` `run-chisel-atlas-v16`)**:
   - Keep world-grain roughness clamping (`[0.52, 0.98]`) strictly scoped to matte non-metal regions so `metal` (`roughness = 0.32`, `metalness = 0.42`, directional sun glint + sky reflection) and `eye` (`roughness = 0.22`) stay crisp. On avatars (`uPolyGrain < 0.01`), separate satin `secondary` leather (`0.68`), semi-gloss `accent` brass/gold trim (`0.48`, `metalness = 0.16`), matte `primary` cloth (`0.88`), sculpted `hair` (`0.78`), warm-wrapped `skin` (`0.84`), apply dual-neon Fresnel rim lighting in night neon scenes so characters pop cleanly off dark wet tarmac, and deepen low-luma non-emissive human `eye` hues (`polyLuma < 0.16`) by `0.32×` toward Synty dark-ink (preserving bright Cyberpunk neon eyes) at zero extra draw calls.
4. **Multi-material color-blocking (ban "full-body single-color" rigs)**:
   - Never paint chest, arms, thighs, shins, boots, and helmet with `primary` on the same character or shared garment builder (`legs_*_greaves`, `torso_*_chassis`, `headwear_*_helm`). Always break every armored, uniformed, or android character into **3–4 distinct material regions**: bold `primary` outerwear/chest plates/pauldrons/helmet crown/knee shields, dark `secondary` ballistic trousers/undersuit/jaw shroud/boots, contrasting brushed `metal` forearms/shin cuffs/helmet brow/soles, and tight glowing or metallic `accent` visors/cores/trim.
   - For fully robotic/android presets whose torso collar exposes the neck under a helmet, set `skin` to a matching gunmetal servo tone (`#343e50`) so human skin never peeks out of a robot neck joint.
5. **Eye-level hero, studio lineup, turnaround & close-up visual audit loop**: The default 18° elevated snapshot hides giraffe necks, sloped shoulders, flat helmet profiles, and monochrome rigs. Always run eye-level hero checks (`npm run snapshot -- --hero --out out/review/hero.png ...`), full-cast studio lineups (`npm run lineup -- --clip Idle_Loop --out out/review/lineup.png <presets...>`), and 4-view turnarounds (`npm run snapshot -- --turnaround --out out/review/turn.png ...`, optionally `--no-held --no-glow` to judge pure unlit silhouette) alongside close-up framing (`--focus head|upper|lower --views --size 768` on `Jog_Fwd_Loop --phases 0.12,0.38` and `Sword_Idle`) and `VALIDATE_ALL=1 npm run validate`. Keep `StudioLights` (`games/run-chisel-showcase/src/scenes/studio.tsx`) high-contrast (`hemisphere 0.68`, warm key `2.05`, cool rim `1.35`) so low-poly facet breaks pop crisply.
6. **Synty heroic garment & silhouette craft (`<pack>_characters.py`, `build_packs.py`)**:
   - **Jaw-high collars, gorgets, cowls & ruffs**: Extend coat, armor, hoodie, tunic, and robe collars up to `neck + 0.078..0.086` (`SKIN_NECK`) so bare-neck gaps vanish across Cyberpunk, Medieval, Sim, and WW2 outfits.
   - **Posed-space squared pauldrons (`_asym_pauldron`)**: Because T-pose `+Y` becomes outer lateral width (`+X`) once arms hang down, keep `r0 -> r1 -> r2` full and squared (`outer 0.034..0.050`, `front/back 0.034..0.048`, `under 0.008..0.012`) bridging cleanly from the shoulder yoke (`start_idx = 0.78..0.84`) instead of peaking at `r0` (which creates sideways wing fins) or expanding the armpit uniformly (which clips ribs in `Dance_Loop`).
   - **Lean 4-sided chiseled gloves (`_gloved_hand`)**: Declare `'hand'` in `part.covers` and build 4-sided faceted gauntlets/gloves (~48 tris lighter than 6-sided `build_hand`) so gloved tactical, knight, firefighter, pilot, and winter torsos stay comfortably under `516` tris.
   - **Silhouette separation & 2H-rifle safety**: Sculpt deep chest bevels directly into torso rings (`{'front': ...}`) paired with bold outer lapels/plates; split helmet profiles in side/rear silhouette (hooded boxy riot visors vs forward-swept angled snout helms + asymmetric comms whips). For `Ranged_2H_Aiming` presets (`held_rifle`), keep `shoulderWidth/torsoBulk/limbThickness` near `1.00` (or lift weapon `y` slightly) so left hands clear receivers cleanly across `Ranged_2H_Shoot`/`Shooting`.
7. **Expanding a pack's character roster (`<pack>_characters.py` — proven across Medieval, WW2, Sim & Cyberpunk)**:
   - Author pack expansions in a dedicated module `tools/run-chisel-packs/blender/<pack>_characters.py` exporting `<PACK>_EXTRA_PARTS`, `<PACK>_EXTRA_HELD`, and `<pack>_extra_presets(preset_fn)` spliced into `PACK_TABLE['<pack>']` in `build_packs.py`, and wire hero presets into `games/run-chisel-showcase/src/scenes/routeCast.ts`.
   - **Effective cross-pack ceilings** (since worst-case UAL1 mix is at `2,199 / 2,200` tris): keep new modular parts at `torso <= 516`, `legs <= 420`, `headwear <= 166` (with `hides_hair: True` + integrated hair cap), `back <= 134`, `held (hand_r) <= 192`, `held (hand_l) <= 152` (`<= 64 KB`).
   - **Skirts, robes & coats (`validate.ts` shin/ankle bands)**: Any `legs` part declaring `covers=['pelvis','thigh','shin','foot']` must place vertices in BOTH shin Y bands (`[0.32..0.52]` and `[0.12..0.32]`). Any flared skirt built with `pk.skirt_tail_rings` + `pk.skirt_cell_skins` over inner legs must end its hem at `y >= 0.252` so non-`calf_l` skirt weights do not enter `ankleHi` (`[0.180..0.245]`, requiring mean `calf_l >= 0.68`).
   - **Chest appliqués**: Keep `_front_strip` half-width `<= 0.048` and offset `_front_strip`/`_torso_plate` `+6..10 mm` proud of the torso shell front (`grow + front`) so `body_slim`'s tighter chest curve passes `assertChestFrontAppliqueClearance`.
   - **Held items & upright poses**: Always include a grip ring at `y = 0` inside `|y| <= 0.045 && |z| <= 0.035` (`r = 0.014..0.020`, `minX >= -0.032` for `hand_r`, `maxX <= 0.032` for `hand_l`) so `SEAM CONTAIN` reports `0 mm` float. Offset bulky civilian carry props outward (`-X` on `hand_r`, `+X` on `hand_l`) past `|z| > 0.035`. For firearms follow `held_rifle`/`held_smg`/`held_pistol` (`Translation(-0.017, 0.018, 0.022) @ Rotation(-13°, 'Y')`) and register new weapon keywords in `clipsForHeld` in `scripts/validate.ts`. Prefer upright `Idle_Shield_Loop` (`headY = 1.65`) over crouched `Sword_Idle` (`headY = 1.51`) for tall regal/guard/caster/artisan right-hand presets, `Idle_Torch_Loop` for raised left-hand props, `Ranged_2H_Aiming` for rifles/LMGs/launchers, and `Pistol_Idle_Loop` for sidearms/SMGs.

## 4. Publishing to `jam-ready-assets` & Pinning Production Builds

**Recommendation when expanding packs:** Whenever you add new assets or expand an existing `run-chisel-*` pack, always stage and publish those new assets into the `jam-ready-assets` repository (with updated `Previews/*.jpg`, `License.txt`, `scripts/preview-inputs`, `preview.webp`, and rebuilt v2 manifest) and sync the new leaf pins back into `games/run-chisel-showcase/src/pins.ts` so pinned production builds and RUN games can resolve them.

```bash
# 1. Ensure GLBs + Previews/*.jpg are built:
cd tools/run-chisel-packs && npm run build && npm run validate && npm run catalog
cd ../../games/run-chisel-showcase && npm run thumbnails -- --all --force

# 2. Stage packs, write verified License.txt, compose scripts/preview-inputs grids, upsert preview-sources.json:
cd ../../tools/run-chisel-packs
npm run stage -- --target ~/dev/jam-ready-assets

# 3. In jam-ready-assets: generate preview.webp, rebuild manifest, verify checks & tests:
cd ~/dev/jam-ready-assets
npm run previews:generate
node scripts/build-manifest.mjs
npm run previews:check
npm test

# 4. Sync published leaf versions back into games/run-chisel-showcase/src/pins.ts and verify pinned prod build:
cd /path/to/run-workshop/tools/run-chisel-packs
npm run sync-pins -- --target ~/dev/jam-ready-assets
cd ../../games/run-chisel-showcase
npm run build   # Pinned production build — fails if any catalog leaf lacks a pin
```

## 5. Additional Reference Docs

- `tools/run-chisel-packs/docs/architecture.md` — Pipeline, rig contracts, runtime merging & shader
- `tools/run-chisel-packs/docs/visual-direction.md` — F/S/C/P/M aesthetic and mobile budget rules
- `tools/run-chisel-packs/docs/PACK_AUTHOR_GUIDE.md` — Blender primitives, `covers` tags, and hardening lessons
- `tools/run-chisel-packs/docs/CREATURE_RIGGING_AND_RETARGETING.md` — 7 creature rigs, `SegmentWeightSolver`, and Mesh2Motion CC0 retargeting
