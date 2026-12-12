import { expect, test, type Page } from '@playwright/test';

interface ScenarioMetrics {
  readonly count: number;
  readonly label: string;
  readonly samples: number;
  readonly callsMedian: number;
  readonly callsMax: number;
  readonly trianglesMedian: number;
  readonly trianglesMax: number;
  readonly ownedBufferMB: number;
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
  readonly frameIntervalP50Ms: number;
  readonly frameIntervalP95Ms: number;
  readonly fps: number;
  readonly batchGroupCount: number;
  readonly batchedMemberCount: number;
  readonly privateMaterialCount: number;
  readonly jsHeapMB: number | null;
}

function watchErrors(page: Page, errors: string[]): void {
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /shader|webgl|runtime.*failed/i.test(message.text())) {
      errors.push(message.text());
    }
  });
}

async function waitForYardLive(page: Page): Promise<void> {
  await page.goto('/?quality=low');
  await expect(page.locator('[data-match-status="live"]')).toBeVisible({ timeout: 45_000 });
  await expect(page.locator('.yard-loading')).toHaveCount(0, { timeout: 45_000 });
}

test.describe('Wreck Yard crate piece WebGL performance & retention (A3, A5)', () => {
  test('meets A3 draw-call, triangle, buffer, and FPS budgets across 0 / 140 / 256 / 1,000 pieces in Chrome WebGL', async ({ page }) => {
    test.setTimeout(180_000);
    const errors: string[] = [];
    watchErrors(page, errors);
    await waitForYardLive(page);

    const result = await page.evaluate(async () => {
      const r3fUrl = performance.getEntriesByType('resource')
        .find((entry) => entry.name.includes('/@react-three_fiber.js'))?.name;
      if (!r3fUrl) throw new Error('R3F module not loaded');
      const { _roots } = await import(/* @vite-ignore */ r3fUrl);
      const canvas = document.querySelector('canvas');
      const rootState = _roots.get(canvas)?.store.getState();
      if (!rootState) throw new Error('Scene store missing');
      const { scene, gl, camera } = rootState;

      const ctx = gl.getContext();
      const debugExt = ctx.getExtension('WEBGL_debug_renderer_info');
      const gpuInfo = {
        renderer: debugExt ? ctx.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER),
        vendor: debugExt ? ctx.getParameter(debugExt.UNMASKED_VENDOR_WEBGL) : ctx.getParameter(ctx.VENDOR),
        userAgent: navigator.userAgent,
        pixelRatio: window.devicePixelRatio,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        cameraPos: camera.position.toArray(),
      };

      const threeUrl = performance.getEntriesByType('resource')
        .find((entry) => /\/three\.js(\?|$)/.test(entry.name))?.name;
      if (!threeUrl) throw new Error('Three module not loaded');
      const THREE = await import(/* @vite-ignore */ threeUrl);
      const { CratePieceStore, createPortalPieceConfigs } = await import('/src/render/ShippingCrates.tsx');
      const { breakCrate } = await import('/src/sim/crateBreak.ts');
      const { createCrateSpawns } = await import('/src/sim/storage.ts');
      const { FLOOR_Y, SCORCH_MATERIAL, BURNT_MATERIAL } = await import('/src/sim/constants.ts');
      const { IDENTITY_QUAT } = await import('/src/sim/math.ts');
      const { RETURNS_PAIR } = await import('/src/sim/returns.ts');

      // Borrow the real crate piece warmup material's map/gradientMap so we use the live atlas & toon shader.
      const warmupMesh = scene.getObjectByName('crate-piece-shader-warmup') as THREE.Mesh | undefined;
      const warmupMat = warmupMesh?.material as THREE.MeshToonMaterial | undefined;
      const baseMaterial = new THREE.MeshToonMaterial({
        color: '#ffffff',
        map: warmupMat?.map ?? null,
        vertexColors: true,
        gradientMap: warmupMat?.gradientMap ?? null,
      });

      const hostGroup = new THREE.Group();
      hostGroup.name = 'CratePerfFixture';
      scene.add(hostGroup);
      const store = new CratePieceStore(hostGroup, baseMaterial, createPortalPieceConfigs());

      // Generate deterministic templates from real breakCrate fragments (shells + boards).
      const spawns = createCrateSpawns('storage');
      const originPose = {
        position: [0, 0, 0] as const,
        rotation: IDENTITY_QUAT,
        linearVelocity: [0, 0, 0] as const,
        angularVelocity: [0, 0, 0] as const,
      };
      const templates = [];
      let serial = 0;
      for (let i = 0; i < 6; i += 1) {
        const res = breakCrate(spawns[i % spawns.length]!.body, originPose, [11.4, 6, 6], serial, 0);
        serial = res.nextSerial;
        for (const frag of res.fragments) templates.push(frag.body);
      }

      const buildFixture = (count: number, withActiveEffects = false) => {
        const bodies = [];
        const poses = new Map();
        const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
        for (let i = 0; i < count; i += 1) {
          const tmpl = templates[i % templates.length]!;
          const id = `perf-piece-${i}`;
          const col = i % cols;
          const row = Math.floor(i / cols);
          const x = (col - cols / 2) * 0.45;
          const z = -2 - row * 0.45;
          const y = FLOOR_Y + (tmpl.crateShell ? 0.5 : 0.1);
          let body = { ...tmpl, id, heat: null as null | { frame: number; at: readonly [number, number, number] } };
          if (withActiveEffects && i === 0) {
            const voxels = tmpl.voxels.slice();
            for (let v = 0; v < voxels.length; v += 1) {
              if (voxels[v] !== 0) {
                voxels[v] = v % 3 === 0 ? SCORCH_MATERIAL : v % 3 === 1 ? BURNT_MATERIAL : voxels[v]!;
              }
            }
            body = { ...body, voxels, heat: { frame: 100, at: [2, 1, 1] as const } };
          }
          bodies.push(body);
          poses.set(id, { dims: body.dims, position: [x, y, z] as const, rotation: IDENTITY_QUAT });
        }
        const render = {
          frame: 100,
          bodies,
          poses,
          players: [{
            slot: 0,
            position: [0, 1, 8] as const,
            yaw: 0,
            pitch: 0,
            fuel: 100,
            activeTool: 'gravity',
            jetpackActive: false,
            grabbing: withActiveEffects && count > 1 ? 'perf-piece-1' : null,
            ridingVehicle: false,
            feedback: null,
          }],
          portalStraddlers: withActiveEffects && count > 2
            ? [{ bodyId: 'perf-piece-2', pairId: RETURNS_PAIR.id, end: 'A' as const }]
            : [],
          localSlot: 0,
          stats: { torchCuts: 0, throws: 0, fractures: 0, dunks: 0, explosions: 0, lampsSmashed: 0 },
          contraptions: {} as never,
          attractions: {} as never,
          impacts: [],
        };
        return { bodies, poses, render };
      };

      const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
      const percentile = (values: number[], q: number) => {
        if (values.length === 0) return 0;
        const s = [...values].sort((a, b) => a - b);
        return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
      };

      const measureScenario = async (count: number, label: string, moveCount = 0) => {
        const fixture = buildFixture(count, false);
        store.syncBodies(fixture.bodies, fixture.render);
        // Warm up enough animation frames for all stationary spatial groups to merge.
        for (let f = 0; f < 30; f += 1) {
          const ts = await nextFrame();
          store.tick({ ...fixture.render, frame: 100 + f }, ts * 0.001, false);
        }

        const perf = window.__WRECK_YARD_PERF__;
        if (!perf) throw new Error('Perf API unavailable');
        perf.start({ capacity: 65_536, maxDurationMs: 60_000 });
        const startTime = performance.now();
        let frameIdx = 0;
        // Collect at least 125 frames (~2.1s at 60Hz) so PerfFrame emits >=2 buffer/heap snapshots.
        while (frameIdx < 125 || performance.now() - startTime < 2_000) {
          const ts = await nextFrame();
          if (moveCount > 0 && count > 0) {
            const poses = new Map(fixture.poses);
            const limit = Math.min(moveCount, count);
            for (let m = 0; m < limit; m += 1) {
              const id = `perf-piece-${m}`;
              const base = fixture.poses.get(id)!;
              poses.set(id, {
                dims: base.dims,
                position: [base.position[0] + Math.sin(frameIdx * 0.1 + m) * 0.15, base.position[1], base.position[2]],
                rotation: base.rotation,
              });
            }
            store.tick({ ...fixture.render, frame: 200 + frameIdx, poses }, ts * 0.001, false);
          } else {
            store.tick({ ...fixture.render, frame: 200 + frameIdx }, ts * 0.001, false);
          }
          frameIdx += 1;
        }
        const report = perf.stop();
        const counter = (name: string) =>
          report.records.filter((r) => r.kind === 'counter' && r.label === name).map((r) => r.value);

        const calls = counter('webgl.calls');
        const tris = counter('webgl.triangles');
        const bytes = counter('webgl.ownedBufferBytes');
        const intervals = counter('frame.intervalMs');
        const heaps = counter('memory.jsHeapUsedBytes');
        const geos = counter('webgl.geometries');
        const texs = counter('webgl.textures');
        const progs = counter('webgl.programs');
        const p50 = percentile(intervals, 0.5);
        const p95 = percentile(intervals, 0.95);
        const avgInterval = intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 16.67;

        return {
          count,
          label,
          samples: calls.length,
          callsMedian: Math.round(percentile(calls, 0.5)),
          callsMax: Math.round(Math.max(0, ...calls)),
          trianglesMedian: Math.round(percentile(tris, 0.5)),
          trianglesMax: Math.round(Math.max(0, ...tris)),
          ownedBufferMB: +(Math.max(0, ...bytes) / (1024 * 1024)).toFixed(2),
          geometries: Math.round(geos.at(-1) ?? 0),
          textures: Math.round(texs.at(-1) ?? 0),
          programs: Math.round(progs.at(-1) ?? 0),
          frameIntervalP50Ms: +p50.toFixed(2),
          frameIntervalP95Ms: +p95.toFixed(2),
          fps: +(1000 / Math.max(0.1, avgInterval)).toFixed(1),
          batchGroupCount: store.batcher.groupCount,
          batchedMemberCount: store.batcher.batchedMemberCount,
          privateMaterialCount: store.privateMaterialCount,
          jsHeapMB: heaps.length ? +(heaps.at(-1)! / (1024 * 1024)).toFixed(2) : null,
        } satisfies ScenarioMetrics;
      };

      const scenarios: ScenarioMetrics[] = [];
      scenarios.push(await measureScenario(0, '0 pieces (baseline yard)'));
      scenarios.push(await measureScenario(140, '140 cold settled pieces'));
      scenarios.push(await measureScenario(256, '256 cold settled pieces (live cap)'));
      scenarios.push(await measureScenario(256, '256 pieces (16 moving + 240 batched)', 16));
      scenarios.push(await measureScenario(1000, '1,000 cold settled pieces (render-only stress)'));

      // Verify active states (scorched/burnt, held, portal-crossing) allocate private materials and clean up on return to cold.
      const activeFixture = buildFixture(12, true);
      store.syncBodies(activeFixture.bodies, activeFixture.render);
      await nextFrame();
      store.tick(activeFixture.render, 1.0, false);
      const activePrivateMaterials = store.privateMaterialCount;
      const coldFixture = buildFixture(12, false);
      store.syncBodies(coldFixture.bodies, coldFixture.render);
      await nextFrame();
      store.tick(coldFixture.render, 2.0, false);
      const cooledPrivateMaterials = store.privateMaterialCount;

      store.dispose();
      hostGroup.removeFromParent();
      baseMaterial.dispose();

      return { gpuInfo, scenarios, activePrivateMaterials, cooledPrivateMaterials };
    });

    console.log('=== Chrome WebGL Crate Performance (A3) ===');
    console.log('GPU:', JSON.stringify(result.gpuInfo));
    for (const s of result.scenarios) {
      console.log(
        `${s.label.padEnd(46)} | calls ${String(s.callsMedian).padStart(3)} (max ${s.callsMax}) | tris ${String(s.trianglesMedian).padStart(7)} | buf ${s.ownedBufferMB.toFixed(2).padStart(5)} MB | p50 ${s.frameIntervalP50Ms.toFixed(1)} ms / p95 ${s.frameIntervalP95Ms.toFixed(1)} ms (${s.fps} FPS) | batches ${s.batchGroupCount} (${s.batchedMemberCount}) | privMat ${s.privateMaterialCount} | heap ${s.jsHeapMB ?? 'unavailable'} MB`,
      );
    }

    expect(errors).toEqual([]);
    expect(result.activePrivateMaterials).toBe(4); // 1 scorched + 1 held + 1 portal main + 1 portal copy
    expect(result.cooledPrivateMaterials).toBe(0);

    const liveCap = result.scenarios.find((s) => s.label.includes('live cap'))!;
    const moving = result.scenarios.find((s) => s.label.includes('moving'))!;
    const stress1000 = result.scenarios.find((s) => s.count === 1000)!;

    // A3 budgets at 1,000 cold settled pieces: <= 500 calls, <= 350k triangles, <= 30 MB owned buffers.
    expect(stress1000.callsMedian).toBeLessThanOrEqual(500);
    expect(stress1000.trianglesMedian).toBeLessThanOrEqual(350_000);
    expect(stress1000.ownedBufferMB).toBeLessThanOrEqual(30);
    expect(stress1000.privateMaterialCount).toBe(0);
    expect(stress1000.batchedMemberCount).toBe(1000);

    // A3 budgets at 256 live cap: >= 30 FPS and within all draw/buffer bounds.
    expect(liveCap.fps).toBeGreaterThanOrEqual(30);
    expect(moving.fps).toBeGreaterThanOrEqual(30);
    expect(liveCap.callsMedian).toBeLessThanOrEqual(500);
    expect(liveCap.trianglesMedian).toBeLessThanOrEqual(350_000);
    expect(liveCap.ownedBufferMB).toBeLessThanOrEqual(30);
  });

  test('retains zero GPU resources and stable heap across 10 smash/cool/retire/RESTACK cycles (A5)', async ({ page, context }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    watchErrors(page, errors);
    await waitForYardLive(page);

    const cdp = await context.newCDPSession(page);
    const collectGc = async () => {
      try {
        await cdp.send('HeapProfiler.enable');
        await cdp.send('HeapProfiler.collectGarbage');
      } catch {
        // Ignore if CDP GC is unavailable.
      }
    };

    try {
      await page.evaluate(async () => {
        const r3fUrl = performance.getEntriesByType('resource')
          .find((entry) => entry.name.includes('/@react-three_fiber.js'))?.name;
        if (!r3fUrl) throw new Error('R3F module not loaded');
        const { _roots } = await import(/* @vite-ignore */ r3fUrl);
        const rootState = _roots.get(document.querySelector('canvas'))?.store.getState();
        if (!rootState) throw new Error('Scene store missing');
        const threeUrl = performance.getEntriesByType('resource')
        .find((entry) => /\/three\.js(\?|$)/.test(entry.name))?.name;
      if (!threeUrl) throw new Error('Three module not loaded');
      const THREE = await import(/* @vite-ignore */ threeUrl);
        const { CratePieceStore, createPortalPieceConfigs } = await import('/src/render/ShippingCrates.tsx');
        const { breakCrate } = await import('/src/sim/crateBreak.ts');
        const { createCrateSpawns } = await import('/src/sim/storage.ts');
        const { FLOOR_Y, SCORCH_MATERIAL } = await import('/src/sim/constants.ts');
        const { IDENTITY_QUAT } = await import('/src/sim/math.ts');
        const { RETURNS_PAIR } = await import('/src/sim/returns.ts');

        const warmupMesh = rootState.scene.getObjectByName('crate-piece-shader-warmup') as THREE.Mesh | undefined;
        const warmupMat = warmupMesh?.material as THREE.MeshToonMaterial | undefined;
        const baseMaterial = new THREE.MeshToonMaterial({
          color: '#ffffff',
          map: warmupMat?.map ?? null,
          vertexColors: true,
          gradientMap: warmupMat?.gradientMap ?? null,
        });
        const hostGroup = new THREE.Group();
        hostGroup.name = 'CrateRetentionFixture';
        rootState.scene.add(hostGroup);
        const store = new CratePieceStore(hostGroup, baseMaterial, createPortalPieceConfigs());
        const spawns = createCrateSpawns('storage');
        const originPose = { position: [0, 0, 0] as const, rotation: IDENTITY_QUAT, linearVelocity: [0, 0, 0] as const, angularVelocity: [0, 0, 0] as const };
        const templates = breakCrate(spawns[0]!.body, originPose, [11.4, 6, 6], 0, 0).fragments.map((f) => f.body);

        const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
        const runCycle = async (cycleIndex: number) => {
          const bodies = [];
          const poses = new Map();
          for (let i = 0; i < 180; i += 1) {
            const tmpl = templates[i % templates.length]!;
            const id = `cycle-${cycleIndex}-piece-${i}`;
            const heated = i < 12;
            const voxels = heated ? tmpl.voxels.map((v) => (v !== 0 ? SCORCH_MATERIAL : 0)) : tmpl.voxels;
            const body = { ...tmpl, id, voxels, heat: heated ? { frame: cycleIndex * 50, at: [2, 1, 1] as const } : null };
            bodies.push(body);
            poses.set(id, { dims: body.dims, position: [(i % 15) * 0.4 - 3, FLOOR_Y + 0.2, -3 - Math.floor(i / 15) * 0.4] as const, rotation: IDENTITY_QUAT });
          }
          const renderActive = {
            frame: cycleIndex * 50,
            bodies,
            poses,
            players: [{
              slot: 0, position: [0, 1, 8] as const, yaw: 0, pitch: 0, fuel: 100,
              activeTool: 'gravity', jetpackActive: false, grabbing: `cycle-${cycleIndex}-piece-15`,
              ridingVehicle: false, feedback: null,
            }],
            portalStraddlers: [{ bodyId: `cycle-${cycleIndex}-piece-16`, pairId: RETURNS_PAIR.id, end: 'A' as const }],
            localSlot: 0,
            stats: { torchCuts: 0, throws: 0, fractures: 0, dunks: 0, explosions: 0, lampsSmashed: 0 },
            contraptions: {} as never,
            attractions: {} as never,
            impacts: [],
          };
          store.syncBodies(bodies, renderActive);
          for (let f = 0; f < 10; f += 1) {
            const ts = await nextFrame();
            store.tick({ ...renderActive, frame: renderActive.frame + f }, ts * 0.001, false);
          }
          // Cool / release / exit portal
          const cooledBodies = bodies.map((b) => (b.heat ? { ...b, heat: null } : b));
          const renderCooled = { ...renderActive, bodies: cooledBodies, players: [{ ...renderActive.players[0]!, grabbing: null }], portalStraddlers: [] };
          store.syncBodies(cooledBodies, renderCooled);
          for (let f = 0; f < 10; f += 1) {
            const ts = await nextFrame();
            store.tick({ ...renderCooled, frame: renderCooled.frame + 20 + f }, ts * 0.001, false);
          }
          // Retire + RESTACK back to 0 pieces
          const emptyRender = { ...renderCooled, bodies: [], poses: new Map() };
          store.syncBodies([], emptyRender);
          for (let f = 0; f < 3; f += 1) {
            const ts = await nextFrame();
            store.tick(emptyRender, ts * 0.001, false);
          }
        };

        const sample = () => {
          const arrays = new Set<ArrayBufferLike>();
          rootState.scene.traverse((obj: THREE.Object3D) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.geometry) return;
            for (const attr of Object.values(mesh.geometry.attributes)) {
              if (attr instanceof THREE.InterleavedBufferAttribute) arrays.add(attr.data.array.buffer);
              else arrays.add(attr.array.buffer);
            }
            if (mesh.geometry.index) arrays.add(mesh.geometry.index.array.buffer);
          });
          let ownedBytes = 0;
          for (const buf of arrays) ownedBytes += buf.byteLength;
          const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
          return {
            records: store.records.size,
            batchGroups: store.batcher.groupCount,
            privateMaterials: store.privateMaterialCount,
            geometries: rootState.gl.info.memory.geometries,
            textures: rootState.gl.info.memory.textures,
            ownedBytes,
            heapBytes: mem ? mem.usedJSHeapSize : null,
          };
        };

        (window as unknown as Record<string, unknown>).__CRATE_RETENTION_HARNESS__ = {
          runCycle,
          sample,
          cleanup: () => {
            store.dispose();
            hostGroup.removeFromParent();
            baseMaterial.dispose();
          },
        };
      });

      // Warm-up cycle before recording baseline.
      await page.evaluate(() => (window as unknown as { __CRATE_RETENTION_HARNESS__: { runCycle(i: number): Promise<void> } }).__CRATE_RETENTION_HARNESS__.runCycle(0));
      await collectGc();
      const baseline = await page.evaluate(() => (window as unknown as { __CRATE_RETENTION_HARNESS__: { sample(): Record<string, number | null> } }).__CRATE_RETENTION_HARNESS__.sample());

      const samples: Record<string, number | null>[] = [];
      for (let cycle = 1; cycle <= 10; cycle += 1) {
        await page.evaluate((i) => (window as unknown as { __CRATE_RETENTION_HARNESS__: { runCycle(idx: number): Promise<void> } }).__CRATE_RETENTION_HARNESS__.runCycle(i), cycle);
        await collectGc();
        samples.push(await page.evaluate(() => (window as unknown as { __CRATE_RETENTION_HARNESS__: { sample(): Record<string, number | null> } }).__CRATE_RETENTION_HARNESS__.sample()));
      }

      await page.evaluate(() => (window as unknown as { __CRATE_RETENTION_HARNESS__: { cleanup(): void } }).__CRATE_RETENTION_HARNESS__.cleanup());

      console.log('=== Retention Baseline & 10-Cycle Samples (A5) ===');
      console.log('baseline:', JSON.stringify(baseline));
      console.log('cycle 5 :', JSON.stringify(samples[4]));
      console.log('cycle 10:', JSON.stringify(samples[9]));

      expect(errors).toEqual([]);
      for (const s of samples) {
        expect(s.records).toBe(0);
        expect(s.batchGroups).toBe(0);
        expect(s.privateMaterials).toBe(0);
        expect(s.geometries).toBe(baseline.geometries);
        expect(s.textures).toBe(baseline.textures);
        expect(s.ownedBytes).toBe(baseline.ownedBytes);
      }
      const last = samples[9]!;
      if (baseline.heapBytes !== null && last.heapBytes !== null) {
        expect(last.heapBytes).toBeLessThanOrEqual(baseline.heapBytes * 1.1);
      }
    } finally {
      await cdp.detach();
    }
  });
});
