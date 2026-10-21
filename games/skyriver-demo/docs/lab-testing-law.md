# Lab testing law

This rule applies to every SkyRiver lab round.

Every relational invariant must have a named non-degeneracy companion.
This includes a sum, equality, monotonicity rule, and ceiling.
Use a population floor, a physical regime, or agreement with another instrument.
Do not use agreement between two empty instruments as a companion.
Keep the existing limit when you add the companion.

## The two failure classes

**Degenerate-consistent invariants:** a visibly wrong state satisfies the relation.
For example, hull share plus impostor share equals one when hull share is always zero.
An empty scene satisfies a draw ceiling and can run at 60 fps.
A black screen satisfies the black-floor p5 upper bound.
A wrong-shaped car can remain present in every frame.
Two empty collision box sets have equal digests.

**Unreachable states:** an instrument never drives a runtime path that contains the defect.
For example, independent cars can have lights at close range without hull row allocation.
A formula test cannot prove that an admitted car receives a mesh row.
Drive admission phase, allocation, tier transition, and world interaction together.
Read the actual submitted buffers after each update.

The operator tested two formula faults on a clean `cb3c1daf` worktree.
Both runs used `trafficContinuitySweep`, `trafficImpostorTwins`,
`trafficHullVisibility`, and `trafficCloseVisibility`.

| Formula fault | Baseline result | Meaning |
| --- | --- | --- |
| Force `rawH=0` in `trafficSameCarShares`; preserve sums | RED: 41 failed, 8 passed | The existing suites caught formula corruption. |
| Make `hullLodAlpha` return zero; preserve sums | RED: 41 failed, 8 passed | The existing suites caught formula corruption. |

These results do not prove runtime allocation coverage.
The independent population has no hull allocation path at this base.
The blocked test names the flier LOD round `thr_k7bfuw9cd5`.
It uses `it.fails` until that round supplies the allocation fix.
Vitest fails if the blocked test starts to pass.
Promote it to `it` with the fix.

## Invariant family inventory

SAFE means a fixed nonempty oracle or an explicit regime rejects the stated empty state.
DEGENERATE-RISK means the relation needs its named companion.
This classification describes the relation, even when its companion now guards it.
The source scanner also emits an assertion-level inventory.

| Family and suites | Relation | Status and degenerate state | Required companion | Fault proof |
| --- | --- | --- | --- | --- |
| Flier share coverage; coverage matrix, continuity, twins | Hull + twin = stored sum; sum remains positive | DEGENERATE-RISK: impostor-only near cars | Hull >=0.5 below 250 m; >=0.9 below 50 m; allocated row and uploaded fade | Set every CPU hull share to zero and preserve sums. |
| Flier runtime allocation; admission and tier continuity | Diagnostic share agrees with the hull row | DEGENERATE-RISK: admitted diagnostics retain a row that is no longer submitted | Row index below actual mesh count; visible mesh; nonzero uploaded fade; ownership position agrees | Remove an active archetype prefix; strand a subset of admitted rows. |
| Flier shape and size; hull visibility, footprint, close visibility | Physical scale stays constant | DEGENERATE-RISK: constant zero volume or a wrong shape | Physical geometry has positive volume; existing profile and lamp bounds remain | Zero the submitted hull matrix axes. |
| Flier motion and facing; continuity, chase, network, projection | Step and curvature ceilings; one-way transitions | DEGENERATE-RISK: no moving or resolved sources | Current pose, resolved extent, observed changes, angle and speed coverage; near hull regime | Keep presence sums while removing submitted hulls. Existing movement controls retain their limits. |
| Band population; coverage matrix | Frame and case counts meet the matrix size | DEGENERATE-RISK: repeated observations of no submitted population | Each declared band observes eight distinct resolved CPU identities through uploaded rows; each matrix band also has a source identity | Remove source identity from the actual uploaded rows; retain the draw prefix. |
| Tier population; impostors and tier continuity | Population changes stay below the step ceiling | DEGENERATE-RISK: all populations stay zero | Positive admitted rows and complete tier fades; high population recovery | Drop to Low during pending High admission, then strand an admitted hull row. |
| Admission rejection; admission and state smoke | Hidden-entry and allocation relations agree | DEGENERATE-RISK: rejected cars receive forged coverage | Rejected cars have no submitted hull coverage; admitted population remains positive | Write positive hull coverage for a rejected car and put its uploaded pose inside a real box. |
| Draw budget; tiers, perf, roadgate, capture | Actual draws <=32 | DEGENERATE-RISK: zero draws | Actual draw floors High20, Medium18, Low12; resolved-car floors 3,2,1; lit-window floor | Clear the real scene. |
| Frame rate; perf and tiers | fps meets the selected floor | DEGENERATE-RISK: an empty fast scene | The same measured scene passes draw, resolved population, structural, and light floors | Clear the scene and measure its frame rate. |
| Black floor and lighting; metrics, capture, shader and light suites | p5 <=12; emission and hue relations agree | DEGENERATE-RISK: black image or zero emission | Neon pixels >=0.9%, as required by R23; isolated live window pixels >=0.01% of the sampled region, minimum one; matched PNG hash and camera provenance | Zero live city emission. Clear the scene. |
| Facade LOD across the volume; cityLodSpatialLaw.test.ts | Matched surfaces use the same executed facade path, detail weights, and emission permission on and off the corridor | DEGENERATE-RISK: no visible surface, fixed detail, or one authored class | Five real packed classes, 80 S2 stations, three tiers, four distances, 4800 GPU observations, positive near detail, and positive distance fade | Restore the static layer branch or the outer-layer emission block. |
| World haze; worldHazeContinuity.test.ts | Bound and held tint stay continuous across nearest-route changes; only colour changes reset history | DEGENERATE-RISK: constant tint or no branch crossing | 64 sites, 101 medial frames, one remote route jump, 2500 grid points, and 5000 positive spatial comparisons | Restore nearest-route tint selection or reset history on a route label change. |
| World rain; rainWorldContinuity.test.ts and rainVertexContinuity.cjs | World-down velocity and endpoints stay continuous across pitch; frozen tick/alpha ignores frame duration | DEGENERATE-RISK: no drops or zero motion | 16384 drops, 28 state samples, 121 executed shader pitch samples, three horizon rasters with 1000 rain pixels, positive motion, and positive world streak length | Restore the polar field or integrate the animation clock from frame duration. |
| Fixed building lighting; weatherLightingContinuity.test.ts | Canonical surface rows stay fixed across approach; district tint changes by less than 0.02 per frame at 260 m/s and 60 Hz | DEGENERATE-RISK: no far surfaces or no district change | At least 60 far buildings, 100 far surface rows, 40 approach frames, 964 district frames, and four changing boundaries | Restore card replacement or the one-second tint hold. Both named continuity laws must fail. |
| Fixed surface raster; buildingSurfaceContinuity.test.ts | The same lit facade has no mean RGB channel step above 1/255 across consecutive moving frames | DEGENERATE-RISK: dark patch, no motion, no route branch crossing, or a covered surface | Fresh browser with source, helper and build bindings; foreground rain hidden in every frame; 31 native warmup frames; 31 real RAF frames; source 4116 ray validation on every frame; 6975 actual pixel samples; travel >=3.99 m; one route jump >=1000 m; each patch has >=180 positive pixels, >=1 lit pixel, mean display luminance >=4, and >=1 bound emitting light | Restore nearest-route district tint. The fresh baseline capture must fail the unchanged one-unit raster step limit. |
| Altitude fog continuity; altitudeFogContinuity.test.ts | Fixed-world S and T step <=0.005 over 1901 frames each climb and descent; warmed static hold drift <=0.0001 | DEGENERATE-RISK: zero fog, zero absorption, inactive beam, no camera movement, or a moving depth endpoint | Each tier: 1901 frames, 1900 m travel, screen tile crossing floor 8, scatter floor 1e-6, absorption floor 0.05, spatial sample floor 50, and executed beam scatter floor 0.01. Named LAB-ALTITUDE companions check source energy, native raster samples, and actual GPU endpoint error and step <0.01 m. The unchanged fog shader reads R32F depth for a fixed world point with near 400 m and far 14000 m. Separate game-lens raster captures retain the depth precision stress case. | Restore temporal phase, restore volume screen noise, restore cone screen noise, or zero fog. |
| Facades and landmarks; tower, roof, facade, base mass suites | No overlap; profile ratios and boundaries agree | DEGENERATE-RISK: no city geometry | Updated city overview has >=100 facade rows and >=3 landmark rows; footprint >=10000 m | Clear city geometry or shrink its transform. |
| Bridges; R49, clearance, retained support | No bridge intersects a forbidden volume | DEGENERATE-RISK: no bridges | Existing kit rows and span floors remain; updated overview has >=3 bridge boxes | Remove city geometry. Existing clearance mutations still apply. |
| Signs and mounts; R37, anchors, facades | No penetration; roots and hosts agree | DEGENERATE-RISK: no boards, unsupported metadata, detached draw | Physical boards and supports >300; updated overview signs >=20; existing host, spacing, and support checks remain | Detach a sign draw; move a physical board; break a physical mount; clear board inventory. |
| Road and trail rejection; roadgate, trails, network | No road read; trail/car ratio and taper ceilings | DEGENERATE-RISK: empty scene or no measured trails | Existing measured-trail floor; live draw, city, car, and window guards on each view | Clear the scene. |
| Collision world and clearance; box, derive, contact, path suites | Box sets and digests agree; zero violations | DEGENERATE-RISK: common empty world | Every box consumer has positive count; tested seed widths >100 m; uploaded city footprint and population remain | Shrink the uploaded world. Common-empty consumer floors reject empty sets. |
| Replay and state identity; determinism, contact determinism, serialization | Replay state, checksums, events, and bytes agree | DEGENERATE-RISK: no steps, events, contacts, or bytes | Named same-domain state case observes ticks, input effects, contacts, or nonempty bytes | Existing differing-input and contact controls remain. The scanner rejects removal of named companions. |
| Snapshot and migration identity; codec, physical authority, legacy reconciliation | Packed arrays, owners, digests, and bindings agree | DEGENERATE-RISK: empty source and empty upload | Nonempty frozen fixture and actual uploaded city case; existing source inventories remain | Existing altered-input and binding controls remain; clear uploaded city state. |
| Shader and resource contracts; matrix, post chain, light and fog suites | Uniform/vector and allocation ceilings; source agreement | DEGENERATE-RISK: absent shader or no active sources | Nonempty declarations; live material/source binding; actual source and window pixels | Existing oversized uniform mutation; zero emissive and cleared scene. |
| Geometry and material formulas; tower profiles, facade grammar, palettes, districts | Exact endpoints, ratios, continuity, and equality | SAFE for fixed nonzero fixtures; DEGENERATE-RISK for two live empty results | Fixed nonempty oracle plus named updated city state case | Existing shape and material fault controls; shrunk or cleared city state. |
| UI and startup; HUD, loading veil, first-frame measurement | Text and elapsed values agree; elapsed difference ceiling | DEGENERATE-RISK: no state transition or measured work | Runtime session step, emitted mode event, visible text values, measured startup work | Scanner rejects an unpaired pure file. Browser tools observe actual boot before render assays. |
| Automated pilot; tools/render-evidence/pilot.cjs and pilotBrowser.test.ts | HUD mode, input response, bounded contact motion, tier light retention, declared ceiling, and live hull shares | DEGENERATE-RISK: a static HUD, an empty fast scene, a shield event away from drawn mass, or absent submitted hulls | One continuous built browser session; actual WASD and M handlers; drawn tower contact; positive hull pixel mask and probe energy; distant light floor on each fade frame; near 250 m and 50 m population floors | Remove the shield trigger from a copy of the built script. The browser landing test requires the drawn contact scenario to return RED and exit 1. Set SKYRIVER_LAB_URL to run it. |
| Lab source enforcement | All relational assertions have a companion; pure files have state coverage | DEGENERATE-RISK: comments or an unused helper claim coverage | AST discovery, executed helper path, exact named target, positive observation | Add unpaired sum, ceiling, monotonicity, empty equality; remove a companion; bind a fake runtime factory. |

Overview counts use a fixed camera at `[400,30000,-700]`.
They count uploaded geometry whose centre or a box corner projects inside the view.
They do not measure occlusion or prove visible pixels for each structure.
The window pass isolates the live tower shader window sum.
Its unit is drawing-buffer pixels with code luminance >=24 in the central image region.
It is not pane capacity or a count of connected individual windows.

## Structural enforcement

`tests/labMeta.test.ts` scans all top-level `tests/*.ts` with the TypeScript AST.
It discovers equality and numeric bound assertions from source.
An assertion needs a named positive observation in its execution scope or called helper.
A zero-only mode can name a companion with `@lab-companion file.test.ts#exact test name`.
Pure product tests must name a state case with `@lab-runtime file.test.ts#exact test name`.
The scanner verifies the target and its executed runtime construction path.
It does not accept a comment as an observation.
It does not use a fixed assertion allowlist.
New source files and assertions enter the scan automatically.

The scanner proves structural pairing.
It cannot prove that a companion is semantically sufficient for every relation.
Review the pairing when the guarded domain changes.
Do not treat a numerical observation in an empty loop as population proof.
Keep an unconditional count or coverage floor outside the loop.

## Mutation protocol

First run the healthy control through the same gate.
Inject the fault in the real runtime object or submitted buffer.
Retain the relation that the fault is intended to fool.
Require the intended named gate to fail.
Fail the mutation test if the gate accepts the fault.
Restore the state and run the healthy gate again when restoration is supported.

Run the combined harness from the game directory:

    PLAYWRIGHT_MODULE=/path/to/playwright node tools/render-evidence/lab-mutation.cjs http://localhost:5198/ /tmp/lab-proof --with-state

The command writes JSON and HTML evidence.
It runs browser scene faults, real traffic buffer faults, physical sign faults, and scanner faults.
The state smoke also runs under `npm test`.
Set `SKYRIVER_LAB_URL` and `PLAYWRIGHT_MODULE` to include browser faults in that suite.
The browser closes in the tool's `finally` block.

The browser matrix evaluates the old stated performance relation on the same mutated frame.
That relation is actual draws <=32 and fps >=55.
The old `tiers.cjs` and `perf.cjs` printed metrics without assertions.
The report labels this reconstructed relation.
Do not call its GREEN result a recorded run of an old assertion suite.
The operator's formula A/B results above are recorded old suite results.

## Proof claim and boundary

Formula-level faults A and B are proven caught by the baseline suites.
The hardened lab proves RED for the enumerated runtime injections:

1. Zero all CPU hull shares while preserving total shares.
2. Remove a submitted hull row prefix for admitted cars.
3. Remove one active archetype draw while other cars remain visible.
4. Zero a submitted hull's three scale axes.
5. Remove source identity from each observed traffic row before each band population read.
6. Drop Low -> High -> Low during pending admission and strand an admitted row.
7. Forge hull coverage for a rejected car with an uploaded pose inside a real box.
8. Clear the real scene.
9. Zero city emission in live attributes and uniforms.
10. Detach the live sign batch.
11. Move a physical board off its support.
12. Break a physical mount root.
13. Clear the physical board/support inventory.
14. Shrink the uploaded city transform.

Upload-state mutations prove that the observer rejects those submitted states.
They do not prove every internal scheduler or allocator branch.
The rejected-car mutation combines admission rejection with a real box pose.
It does not claim that the current allocator has a separate box-rejection phase.
The matrix samples the stated seeds, bands, angles, speeds, and tier traces.
It cannot prove every possible camera, seed, timing, or world interaction.
The blocked independent-hull test records a known runtime defect at this base.
The lab cannot claim that defect is fixed before its allocation round lands.

Node city tests use texture substitutes to inspect real uploaded geometry.
They do not provide raster evidence.
Runtime UI input tests do not prove browser DOM layout or the browser boot anchor.
The browser harness supplies separate pixel and frame observations.
Its renderer, viewport, camera, tick, and alpha appear in the evidence.
Use both instruments for a rendering claim.

No source behavior changes are required by this lab round.
No snapshot regeneration is required without a `src/` change.
