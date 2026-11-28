# RUN Chisel Packs — Authoring & Hardening Guide

Reference guide for authoring modular low-poly characters, outfits, handheld items, world props, and multi-rig creatures in `tools/run-chisel-packs` for `games/run-chisel-showcase` and `jam-ready-assets`.

---

## 1. Visual & Material Contract (`FrontSide`, Faceted 7-Region Atlas)

- **Hard `FrontSide` rendering**: Both Blender exports (`polykit.py`: `'doubleSided': False`) and runtime materials (`polyMaterial.ts`: `THREE.FrontSide`) render front faces only.
- **No zero-thickness sheets**: Every open cloth flap, cloak, skirt, kilt, trenchcoat lower hem, loincloth, or banner flag MUST be built with `two_sided=True` (e.g., `part.loft(..., two_sided=True, thickness=0.004..0.006, inner_ao=-0.2)`), generating an inward-offset solid lining with reversed winding and darker cavity AO so neither orbit camera angles nor animations reveal invisible backfaces.
- **One shared palette shader**: Every mesh uses 1 primitive with `Poly_Atlas_Mat` (`maxMaterials: 1`). Start with the pack's muted ground and background colors. Check the main shape and useful gaps at 128 px before you add trim. Read the [pack color brief](../contracts/data/color-direction.json) and the [color rules](visual-direction.md#3-color-and-context-cohesion-c). Palette assignment uses quantized `TEXCOORD_0` bands into the 7 color regions:
  - `skin`
  - `hair`
  - `primary`
  - `secondary`
  - `accent`
  - `metal`
  - `eye`
- **Faceted normal shading & AO**: Split vertices per polygon group so face normals stay flat-faceted; encode subtle darkened cavity AO in `TEXCOORD_0.y` (`0..1`) rather than extra textures.
- **Dark surfaces & per-region material separation** (`polyMaterial.ts`, `LOOK`): the shader lifts very dark palette colors, adds a view-space rim on facets turning away from the camera (plus dual-neon Fresnel avatar rim lighting in night neon scenes), and separates finishes across regions (`metal` forged steel roughness `0.32` / metalness `0.42` + sky reflection & key glint, avatar `accent` brass/gold `0.48` / `0.16`, satin `secondary` leather `0.68`, matte `primary` cloth `0.88`, warm-wrapped `skin` `0.84`, glossy `eye`/glass `0.22`/`0.12`, with low-luma human `eye` hues deepened `0.32×` toward dark-ink). Night urban scenes also enable anisotropic wet-street puddle reflections (`uPolyWetness`), procedural composite panel seams/louvers, and upper-story floor-band skyscraper window grids. All constants are GLSL literals, so all materials share one program (`run-chisel-atlas-v16`).
- **Multi-material character color-blocking (no "full-body single-color" rigs)**: Never assign `primary` across chest, arms, thighs, shins, boots, and helmet on the same character or shared garment builder (`legs_*_greaves`, `torso_*_chassis`, `headwear_*_helm`). Split every armored, uniformed, or android character across 3–4 regions: `primary` outerwear/armor plates/pauldrons/crown/knees, dark `secondary` ballistic trousers/undersuit/jaw shroud/boots, contrasting brushed `metal` forearms/shin cuffs/brow/soles, and tight `accent` visors/cores/trim. For fully robotic presets with an exposed neck under a helmet, set `skin` to a matching gunmetal servo shade (`#343e50`).
- **Studio lights** (`scenes/studio.tsx`): the lab, the stage and the bench use restrained cool/slate hemisphere fill (`0.68`) against a strong warm key (`2.05`) and cool rim (`1.35`) with neutral tone mapping so low-poly facet breaks pop crisply without ambient washout. No light casts a shadow.
- **Boots and soles**: `build_foot` gives the boot a value step from heel to toe. Keep the boot `ao` at `-0.12` or above. A lower value makes a dark boot a flat block.
- **A part never hides its own geometry**: `Part.to_mesh` does not export a region tag that the part covers itself. Before this rule, a legs outfit removed its own boots and the knight torso removed its own gauntlets. `npm run validate` rejects a part that covers its own region.
- **Loft winding**: `Part.loft` sets the outward side one time for the full loft, from the stored vertices. This is correct inside `Part.placed()` and on a flat step of a lathe profile.
- **Cheap spikes**: `spike()` in `build_monsters.py` makes a cone from one ring and one apex (`n` triangles). Use it for fur tufts, claws, teeth and iron spikes. Put the open base inside the parent volume.

---

## 2. Triangle & Mobile S23 Ultra Budgets (`contracts/data/budgets.json`)

Target: **Samsung Galaxy S23 Ultra @ 120 Hz (8.33 ms frame budget)**:

| Rule | Cap | Enforced By |
| :--- | :--- | :--- |
| Max composed avatar (incl. held) | `<= 2,200` tris | `build_packs.py`, `build_monsters.py`, `validate.ts` |
| `worst slot mix` (UAL1 cross-pack max) | `<= 2,200` tris | `build_packs.py` (`check_compositions`) |
| `body` slot | `<= 1,100` tris | `validate.ts` |
| `head` slot | `<= 280` tris | `validate.ts` |
| `hair` slot | `<= 220` tris | `validate.ts` |
| `torso` slot | `<= 700` tris | `validate.ts` |
| `legs` slot | `<= 520` tris | `validate.ts` |
| `headwear` slot | `<= 360` tris | `validate.ts` |
| `back` slot | `<= 320` tris | `validate.ts` |
| `held` item | `<= 400` tris, `<= 64 KB` | `validate.ts` |
| `prop` — `small` (`maxExtent < 2.0 m`) | `<= 1,000` tris, `<= 128 KB` | `polykit.py`, `validate.ts` |
| `prop` — `module` (`2.0..6.0 m`, walls/roofs/vehicles) | `<= 2,500` tris, `<= 320 KB` | `polykit.py`, `validate.ts` |
| `prop` — `hero` (`>= 6.0 m`, buildings/keeps/landmarks) | `<= 4,500` tris, `<= 576 KB` | `polykit.py`, `validate.ts` |
| Layout overview (roofs off & on) | `<= 60` draw calls, `<= 450,000` tris | `meter:layouts` |
| Draw calls per avatar | `<= 3` (`1` merged body + up to `2` held) | Runtime `PolyAvatar.tsx` |
| Shadow strategy | Shadow maps OFF, shared blob shadow (`1` instanced draw) | `PerfBenchStage.tsx` |

> **Tip**: Leaving bare limbs exposed via selective `part.covers` tags (e.g., `covers=['chest', 'forearm']` on `torso_orc_harness` so `body_orc`'s sculpted biceps stay visible) saves ~100 tris while strengthening silhouette variety.

---

## 3. Multi-Rig Architecture & Skeletal Proportions

Rig contracts live under `tools/run-chisel-packs/contracts/data/` (see [CREATURE_RIGGING_AND_RETARGETING.md](CREATURE_RIGGING_AND_RETARGETING.md) for full retargeting & skinning rules):

- **`ual1`** (`ual1-rig.json`, 53 joints, 89 clips): Canonical Quaternius UAL1 humanoid skeleton with `heldSockets` (`hand_r`, `hand_l`), extended with 42 unique UAL2 clips and 4 KayKit CombatRanged 2H rifle clips.
  - Supports **5 base/monster body archetypes** via baked morph targets (`body_athletic`, `body_heavy`, `body_slim`, `body_orc`, `body_troll`).
  - Non-uniform `make_monster_body` specs support hunched spine forward offsets (`slouch`) without mutating inverse-bind joint positions.
  - Supports parametric proportions at runtime (`height`, `shoulderWidth`, `torsoBulk`, `waistScale`, `headScale`, `limbThickness`, **`armLength`**) via `proportionRig.ts`.
- **7 Creature Rigs** (`quadruped`, `arachnid`, `avian`, `dragon`, `kaiju`, `serpent`, `aquatic` in `contracts/data/*-rig.json`): Drive Dire Wolf, Warhorse, Giant Spider, Frost Eagle, Ember Drake, Tyrant Rex, Horned Basilisk, and Abyssal Shark with Mesh2Motion CC0 retargeted clips and `SegmentWeightSolver` + 70/30 socket weights.
- **Creature legs use a loop over both sides, not `Part.mirrored()`**: the creature joint names have the side inside the name (`leg_fl_upper`, `leg_1_l_coxa`). `mirror_name()` renames only a `_l` / `_r` suffix, so a mirrored creature leg gets the weights of the left bones.
- **A creature is one `body` part**, so the `body` budget (`<= 1,100` tris) is its full budget.
- **Creature clips**: an attack clip must return to the start pose with an ease (`keyed()`), with no held end pose. A gait uses `stride()`: a stance part with constant ground speed and a swing part with lift.

### Proportion & Grounding Rules (`proportionRig.ts`)
- Every bone scales around its bind joint in inverse-bind space (no child shear).
- Root-attached body/pelvis bones keep clip translation untouched (`height` on `root` scales clip offsets).
- `ual1` `armLength` scales `upperarm` / `lowerarm` along `X` (bind arm axis) while keeping shoulder joints fixed and handheld sockets aligned on `hand_r` / `hand_l`.
- `ual1` `neckY` shortens on non-default heroic presets (`clamp(1 - 0.42 * |upperTorsoY - 1|, 0.84, 1.0)`) and `neck_01` X/Z width scales with `torsoBulk` + `shoulderWidth` (`contracts/proportions.ts`) so short-leg heroic presets (`legRatio 0.90–0.94`) never stretch a giraffe neck while `PROPORTION_DEFAULTS` remains exact identity.
- `arachnid` leg segments (`coxa`, `femur`, `tibia`) keep `Y` scale `= 1.0` so all 8 leg tips stay pinned on `y = 0` regardless of `limbThickness`.

### UAL1 Joint Hardening & Modular Seam Contracts (`polykit.py`, `build_core.py`, `build_packs.py`)
- **Wrists (`arms[6]` + `build_hand`)**: Forearms taper to `x = 0.678` (`SKIN_FOREARM_END_L`, `100% lowerarm_l`). `build_hand` tucks `specs[0]` at `x = 0.660` (`SKIN_HAND_ROOT_L`, narrower than `body_slim`'s forearm end) and places `specs[1]` at `x = 0.683` matching the forearm cross-section with `SKIN_WRIST_HAND_L` (`42% lowerarm_l / 58% hand_l`) and lifted wrist AO (`+0.04`). This prevents dark puppet-joint cracks during `Jog_Fwd_Loop` and `Sword_Idle` without breaking `validate.ts`'s `forearmEnd` or `wrist_L` checks.
- **Ankles & boots (`legs[5..7]` + `build_foot`)**: `legs[5..6]` align at `cz = -0.048`, and `legs[7]` drops to `y = 0.108` (`cz = -0.044`, staying `minZ >= -0.092` even on `body_orc`). `build_foot` uses per-station top-taper (`0.76` at the ankle throat `z = -0.047`, heel-back top `< 0.106 m` so `validate.ts`'s `ankleIn` band only measures `legs[7]`) and deterministic `ring_skins` (`100% foot_l` heel/collar, `45/55` ball, `100% ball_l` toe) to eliminate Achilles V-notches, ankle shear, and walk-clip floating.
- **Knees & elbows**: `_default_leg_skin` and `_default_arm_skin` assign deterministic balanced weights (`SKIN_KNEE_HI_L`/`LO_L` `84/16` across `86 mm`; `SKIN_ELBOW_HI_L`/`LO_L` `89/11` across `46 mm`) so joints stay volumetric while passing `minorRatio >= 0.75` under extreme `Melee_Hook` / `Sword_Attack` bends.
- **Shorts & rolled sleeves**: Shorts (`legs_core_shorts`, `legs_sim_shorts`) that declare `covers: ['thigh']` MUST close their hem lip and weld a `'skin'` band down to `legs[2]` (`y = 0.676`, `SKIN_KNEE_HI_L`) so no hollow gap opens above the knee. Rolled sleeves (`work_shirt`, `torso_medieval_smith_apron`) end proximal to the elbow hinge (`<= 3.06`) to prevent backward cuff spikes when bending 90°.
- **Tassets, aprons & headwear budgets**: Base `make_body` lateral torso/limb envelopes sit at the exact UAL1 `Dance_Loop` / `Ranged_2H_Shooting` clearance boundary — sculpt heroic silhouette volume on outer armor/clothing parts instead. Rigid cuirasses/workshirts with hanging front flaps must end at the belt (`y = 1.136–1.142`) with `pk.skirt_skin(1.0 -> 0.18 -> 0.0)` split flaps to clear `Sitting_Idle_Loop`. Any custom headwear `> 29` tris should set `hides_hair: True` with an integrated hair cap so worst-case cross-pack composed triangles stay `<= 2,200`.

### Pack Character Roster Expansion Checklist (`<pack>_characters.py`)
Follow the pattern established in `blender/medieval_characters.py` when expanding any pack's UAL1 character roster:
- **Module split & registration**: Author new parts, held items, and presets in `tools/run-chisel-packs/blender/<pack>_characters.py` exporting `<PACK>_EXTRA_PARTS`, `<PACK>_EXTRA_HELD`, and `<pack>_extra_presets(preset_fn)`. Splice them into `PACK_TABLE['<pack>']` in `build_packs.py`, and add hero presets to `games/run-chisel-showcase/src/scenes/routeCast.ts`.
- **Effective per-slot ceilings** (keeping cross-pack worst slot mix `<= 2,200` tris): `torso <= 516`, `legs <= 420`, `headwear <= 166` (`hides_hair: True`), `back <= 134`, `held (hand_r) <= 192`, `held (hand_l) <= 152` (`<= 64 KB`).
- **Held-item palm clearance box (`assertHeldPalmClearance`)**: Keep all geometry inside `|y| <= 0.078 && z in [-0.080..0.025]` within `minX >= -0.032` (`hand_r`) or `maxX <= 0.032` (`hand_l`).
- **Skirt/gown/coat legs (`validate.ts`)**: Cover both shin Y bands (`[0.32..0.52]` and `[0.12..0.32]`) when declaring `'shin'`, and keep flared skirt hems at `y >= 0.252` so non-`calf_l` weights stay above the `ankleHi` audit band (`[0.180..0.245]`).
- **Chest appliqués**: Keep `_front_strip` half-width `<= 0.048` and offset strips/plates `+6..10 mm` proud of the torso shell front (`grow + front`) across `ribs`/`chest` so `body_slim` passes `assertChestFrontAppliqueClearance`.
- **Held-item grip & clip routing**: Include a grip ring at `y = 0` (`|y| <= 0.045, |z| <= 0.035`, `r = 0.014..0.020`, `minX >= -0.032` for `hand_r`, `maxX <= 0.032` for `hand_l`) for zero palm float. Offset bulky carry props outward (`-X` on `hand_r`, `+X` on `hand_l`) beyond `|z| > 0.035`. Register new weapon ID families in `clipsForHeld` (`scripts/validate.ts`), and prefer upright `Idle_Shield_Loop`, `Idle_Torch_Loop`, `Ranged_2H_Aiming`, or `Pistol_Idle_Loop` over crouched `Sword_Idle` for tall/stately character presets.
- **Synty heroic silhouettes**: Default human `headScale` is `1.06` (`0.98–1.14` across hero archetypes). Extend collars/gorgets/cowls/ruffs up to `neck + 0.078..0.086` (`SKIN_NECK`). Author armor shoulders via posed-space `_asym_pauldron` (`start_idx = 0.78..0.84`, squared `r0 -> r1 -> r2` with slim `under = 0.008..0.012` so `Dance_Loop` armpits stay clear and arms-down silhouettes stay boxy instead of wing-finned). Use lean 4-sided `_gloved_hand` (`'hand'` in `part.covers`, ~48 tris lighter than `build_hand`) for armored/bunker/flight/winter gloves. Keep `Ranged_2H_Aiming` (`held_rifle`) presets near `shoulderWidth/torsoBulk/limbThickness = 1.00` (or offset rifle `+Y`) to avoid left-hand collisions during `Ranged_2H_Shoot`/`Shooting`.
- **Fast debug loop**: Run `VALIDATE_ALL=1 npm run validate` to inspect every structural/clip/seam error in one pass, then verify clean exit `0` with strict `npm run validate`, eye-level `npm run snapshot -- --hero`, 4-view `npm run snapshot -- --turnaround --no-held --no-glow`, `--focus head`, and `npm run lineup`.

---

## 4. Verification Pipeline

Run from `tools/run-chisel-packs`:
```bash
npm run build       # Blender builds core, medieval/ww2/sim/cyberpunk, monsters + writes out/meta/manifest.json
npm run validate    # Verifies skeleton contracts, 1-material rule, unit normals, normalized weights, budgets (incl. held)
npm run catalog     # Exports Zod-validated per-pack JSON catalogs to games/run-chisel-showcase/public/catalog
npm run typecheck
npm test
```

Run from `games/run-chisel-showcase`:
```bash
npm run thumbnails -- --all --force
npm run typecheck
npm test
npm run build:local
```

Visual WebGL capture check:
```bash
npm --prefix tools/run-chisel-packs run verify:visual -- --out /tmp/chisel-renders
npm --prefix tools/run-chisel-packs run verify:visual -- --out /tmp/chisel-renders --only '^(06|07)'
```
Run these commands from the repository root. The lab shots use fixed poses. The scene shots cover desktop, 390 px, and 320 px. The command checks browser errors and compact controls. Use the PNG files to review the art.

---

## 5. Expanding Packs & Publishing to `jam-ready-assets`

Whenever you add new parts, held items, props, or creatures to a `run-chisel-*` pack, **we recommend staging and publishing the new/expanded pack assets to the `jam-ready-assets` repository** rather than keeping them local to `run-workshop`:

```bash
# 1. Rebuild GLBs, validate contracts, export catalog, and re-render Gallery thumbnails
cd tools/run-chisel-packs
npm run build && npm run validate && npm run catalog
cd ../../games/run-chisel-showcase
npm run thumbnails -- --all --force

# 2. Stage packs, License.txt, scripts/preview-inputs montages, preview.webp, and preview-sources.json
cd ../../tools/run-chisel-packs
npm run stage -- --target ~/dev/jam-ready-assets

# 3. Rebuild the jam-ready-assets v2 manifest and run its test suite
cd ~/dev/jam-ready-assets
npm run previews:generate
node scripts/build-manifest.mjs
npm test

# 4. Sync updated leaf hashes into games/run-chisel-showcase/src/pins.ts and verify pinned build
cd /path/to/run-workshop/tools/run-chisel-packs
npm run sync-pins -- --target ~/dev/jam-ready-assets
cd ../../games/run-chisel-showcase
npm run build
```

## Loose pickups and held items

Use the pack's `props_collectibles_<pack>.py` module. Register loose world models in `COLLECTIBLE_PROPS`. Use the `prop_pickup_<pack>_` prefix for these models. Set the lowest point to ground level.

Register hand models in `COLLECTIBLE_HELD` for the intended hand. Set the grip point at the origin. Match the outline and the main details when an item has both forms. The world model uses the prop palette. The held model uses the avatar palette.

Check world pickups at native scale and at thumbnail size. Run `npm run validate` to check hand clearance and the cross-pack triangle budget. Search the Asset Gallery for `prop_pickup` to find the world models. Select the held items in the Avatar Lab to check their placement on the rig.

---

## 6. Pure Code-Gen Craft Primitives (`polycraft.py`) & Scene Execution Checklist

Every prop written via `polykit.write_prop_glb()` automatically receives **16-ray BVH crevice AO + dihedral edge-wear curvature baking** into vertex colors (`0 KB` textures, `0` runtime cost). To maximize visual craft on new packs, compose hero assets from `tools/run-chisel-packs/blender/polycraft.py` (also re-exported on `polykit`) instead of stacking bare rectangular blocks:

- `pk.faceted_arch_shell(p, cx, cz, stations, mirror_x=1, ...)` — multi-ring chamfered lofted shells for arched armor, domes, hoods, and curved masonry.
- `pk.fretwork_band(p, center, normal, up, width, height, depth, cells, ...)` — 3D recessed/raised geometric friezes and armor borders.
- `pk.scale_mail_patch(p, origin, right, down, normal, cols, rows, sw, sh, ...)` — staggered overlapping beveled scales, shingles, or armor lames.
- `pk.shingled_roof_slope(p, origin, across, down, normal, cols, rows, ...)` — staggered beveled slate/clay roof shingle courses with natural jitter.
- `pk.faceted_foliage_cluster(p, lobes, region='hair', crown_region=..., under_region=...)` — true flat-shaded displaced geodesic icosahedra crowns with whole-tree vertical AO (zero horizontal lathe rings).
- `pk.stratified_rock_cluster(p, boulders, ...)` — angular geodesic boulders and mossy crags with grounded downward-face culling.
- `pk.gothic_lancet_window(p, center, normal, up, width, height, ...)` — pointed Gothic arch window with surround, sill, and mullions.
- `pk.streaming_pennant(p, pole_top, length, height, direction, ...)` — wind-swept forked twin-tail heraldic spire flags.
- `pk.catenary_strand(p, start, end, sag, radius, segments, region, pennants=...)` — mathematical sag curves for ropes, cables, chains, and festive pennant garlands.
- `pk.jagged_flame_spire(p, base_y, blades, region='eye')` — multi-blade spiraling angular low-poly fire spires.
- `pk.geometric_emblem(p, x, y, z, size, ...)` — chiseled concentric geometric heraldry for banners, chimney hoods, and shields.

### Hero Scene Execution Checklist (New Packs & Layouts)

1. **Composition**: Frame the hero route end with looming 3/4 foreground silhouettes, leading parapets/curbs, dense storytelling clutter, at least one deliberate asymmetric hero break (broken statue/rubble/sign), and overhead framing (vaults, trusses, chandeliers, pennant bunting, or signage).
2. **Contract-Driven Color, Light & Atmosphere**: Keep architecture desaturated (`#55–#75` slate/stone/plaster tones; olive-khaki pastures and cool overcast/amber skies for wartime scenes); pair neutral or warm-vs-cool foreground lighting against luminous depth fog (`stageLighting.ts`), use dual-region emissives in `lights/<pack>.json` where signs or buildings carry two glowing colors, keep solid-mesh smoke plumes far on the horizon (`>= 30 m`, sky-blended) while using GTAO-safe `Points` `volumetrics` + `particles` for foreground fire/smoke, and author per-route practical `lights`, `particles` (including `StageCyberRain` for rain-slicked urban routes), and illustrated Canvas2D `decals`/signage in `contracts/data/stage-atmosphere.json` (never transparent `Mesh` planes before `GTAOPass`). Always ground foreground cast in `routeCast.ts` on verified flat aprons (`y = 0`) and audit the full cast via `npm run lineup`.
3. **Halo Discipline**: Keep `lights/<pack>.json` glow radii tight (`<= 1.6 m` fires, `<= 0.95 m` chandeliers; enforced ceilings in `lightMap.test.ts`) so sculpted silhouettes stay razor-sharp.
4. **Iterate Visually (Desktop + 390 px Mobile)**: Run fast `npm run catalog -- --pack <pack>` -> `build:local` -> `verify:routes -- --only '<layout>/main'` passes (~12 s), generate a side-by-side Desktop + Mobile + Reference proof via `npm run compare:route`, and verify both viewports before running full `npm run build && npm run validate && npm run meter:layouts`.
