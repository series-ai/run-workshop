/**
 * @file sandboxOpenCity.test.ts - Verification suite for all five open-city sandbox upgrades.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createSkyriverFlightAudio } from '../src/audio/flightAudio';
import {
  SKYRIVER_OUTER_HAZE_MIN_SEPARATION_M,
  SKYRIVER_OUTER_SECTORS,
  deriveSkyriverDistrictModel,
  skyriverAltitudeStratumAt,
  skyriverBuildWorldHazeSites,
  skyriverSpatialDistrictAt,
} from '../src/render/districts';
import {
  SHUTTLE_DRAW_PITCH_SHARE,
  SHUTTLE_FREE_DRAW_PITCH_SHARE,
  skyriverShuttleDrawPitchShare,
} from '../src/render/flightPresentation';
import {
  SKYRIVER_SANDBOX_GATE_COUNT,
  SKYRIVER_SANDBOX_PAD_COUNT,
  deriveSandboxCityPlan,
} from '../src/render/sandboxCity';
import {
  SKYRIVER_SMOG_WRAP_SPAN_M,
  skyriverBuildSmogClouds,
  skyriverWrappedSmogCentreAt,
} from '../src/render/smog';
import { TRAFFIC_QUALITY_TIERS, createSkyriverTraffic } from '../src/render/traffic';
import { deriveImpostorAttributes, impostorPosition } from '../src/render/trafficStreams';
import { TRAFFIC_WEB_SOURCE_COUNT } from '../src/render/trafficWebs';
import { deriveCityLayout } from '../src/sim/derive';
import { createSkyriverRunnerSession } from '../src/sim/session';
import {
  SKYRIVER_BOOST_FULL_SECONDS,
  SKYRIVER_BOOST_TAPER_SECONDS,
  SKYRIVER_LOW_SPEED_TURN_AGILITY_MAX,
  skyriverBoostFuelRemaining,
  skyriverBoostMultiplier,
  skyriverTurnAgilityAtSpeed,
} from '../src/sim/systemsCore';
import { createSkyriverHud, formatCompassTape } from '../src/ui/hud';
import { skyriverSolidQueryFor } from '../src/world/solidQuery';
import { deriveBlockBoxes } from '../src/world/solids';

describe('Open-city sandbox upgrades', () => {
  it('assigns distinct 2D outer sectors, altitude strata, city-wide haze sites, and wrapped smog', () => {
    const model = deriveSkyriverDistrictModel(424242);
    expect(SKYRIVER_OUTER_SECTORS.length).toBe(8);

    const seenOuterLabels = new Set<string>();
    for (let i = 0; i < 32; i += 1) {
      const angle = ((i + 0.5) / 32) * Math.PI * 2 - Math.PI;
      const x = Math.cos(angle) * 11500;
      const z = Math.sin(angle) * 11500;
      const sample = skyriverSpatialDistrictAt(model, x, z);
      expect(sample.zone).toBe('outer-rim');
      seenOuterLabels.add(sample.label);
    }
    expect(seenOuterLabels.size).toBe(8);

    expect(skyriverAltitudeStratumAt(-2100).id).toBe('abyss');
    expect(skyriverAltitudeStratumAt(20).id).toBe('trench');
    expect(skyriverAltitudeStratumAt(1100).id).toBe('canyon');
    expect(skyriverAltitudeStratumAt(2100).id).toBe('spires');
    expect(skyriverAltitudeStratumAt(3200).id).toBe('crown');

    const hazeSites = skyriverBuildWorldHazeSites(model);
    const totalSiteCount = hazeSites.length / 5;
    expect(totalSiteCount).toBeGreaterThan(80);
    const outerStart = 64 * 5;
    for (let i = outerStart; i < hazeSites.length; i += 5) {
      for (let j = i + 5; j < hazeSites.length; j += 5) {
        const dist = Math.hypot(hazeSites[i]! - hazeSites[j]!, hazeSites[i + 1]! - hazeSites[j + 1]!);
        expect(dist).toBeGreaterThanOrEqual(SKYRIVER_OUTER_HAZE_MIN_SEPARATION_M - 1e-3);
      }
    }

    const smogClouds = skyriverBuildSmogClouds(424242, 40);
    const camX = 9600;
    const camZ = -10400;
    const wrapped: [number, number, number] = [0, 0, 0];
    for (const cloud of smogClouds) {
      skyriverWrappedSmogCentreAt(cloud, 18.5, camX, camZ, wrapped);
      expect(Math.abs(wrapped[0] - camX)).toBeLessThanOrEqual(SKYRIVER_SMOG_WRAP_SPAN_M * 0.5 + 1e-3);
      expect(Math.abs(wrapped[2] - camZ)).toBeLessThanOrEqual(SKYRIVER_SMOG_WRAP_SPAN_M * 0.5 + 1e-3);
    }
  });

  it('builds abyss floor, outer infill, outer greebles, 16 clear rooftop pads, and 12 open-air sky-gates', () => {
    const layout = deriveCityLayout(424242);
    const plan = deriveSandboxCityPlan(layout);
    const solidQuery = skyriverSolidQueryFor(deriveBlockBoxes(424242));

    expect(plan.counts.abyssDecks).toBeGreaterThanOrEqual(256);
    expect(plan.counts.infillTowers).toBeGreaterThanOrEqual(120);
    expect(plan.counts.outerGreebles).toBeGreaterThan(100);
    expect(plan.counts.outerSigns).toBeGreaterThan(50);
    // T5d: scenery kinds 1 to 5 have no collision and now lie in the reachable region, so the
    // filter removes them with their sign lights. The pad lights remain. Was `> 50`.
    expect(plan.lightSources.length).toBe(SKYRIVER_SANDBOX_PAD_COUNT);

    expect(plan.landingPads.length).toBe(SKYRIVER_SANDBOX_PAD_COUNT);
    const outerPads = plan.landingPads.filter((p) => Math.hypot(p.x, p.z) > 1200);
    expect(outerPads.length).toBeGreaterThanOrEqual(8);
    for (const pad of plan.landingPads) {
      expect(solidQuery.gap(pad.x, pad.roofY + 28, pad.z)).toBeGreaterThanOrEqual(25);
    }

    expect(plan.skyGates.length).toBe(SKYRIVER_SANDBOX_GATE_COUNT);
    for (const gate of plan.skyGates) {
      expect(solidQuery.gap(gate.x, gate.y, gate.z)).toBeGreaterThanOrEqual(72);
    }
  });

  it('renders thruster trails and pass-by state for promoted off-route traffic', () => {
    const quality = TRAFFIC_QUALITY_TIERS.high!;
    const traffic = createSkyriverTraffic({
      seed: 424242,
      quality,
      maxCarCount: quality.carCount,
      maxThrusterBudget: quality.thrusterBudget,
      maxImpostors: quality.impostors,
      cityWebCount: TRAFFIC_WEB_SOURCE_COUNT,
    });

    const webAttrs = deriveImpostorAttributes(424242, TRAFFIC_WEB_SOURCE_COUNT, undefined, 'city');
    const carPos = { x: 0, y: 0, z: 0, yaw: 0, dx: 0, dz: 1 };
    let chosenX = 5200;
    let chosenY = 920;
    let chosenZ = -4800;
    for (let i = 0; i < TRAFFIC_WEB_SOURCE_COUNT; i += 1) {
      impostorPosition(webAttrs, i, 4.0, carPos);
      if (Math.hypot(carPos.x, carPos.z) > 3500) {
        chosenX = carPos.x + 18;
        chosenY = carPos.y;
        chosenZ = carPos.z - 22;
        break;
      }
    }

    const cam = new THREE.PerspectiveCamera(62, 16 / 9, 1.5, 22000);
    cam.position.set(chosenX, chosenY + 6, chosenZ - 24);
    cam.lookAt(chosenX - 18, chosenY, chosenZ + 22);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    traffic.setAnchor(chosenX, chosenY, chosenZ, 0, 85, 0, chosenX);
    traffic.setPixelAngle(0.0012, 0.0012);
    traffic.setCameraFrame(cam.matrixWorldInverse.elements, cam.near, cam.projectionMatrix.elements);
    traffic.update({ tick: 120, alpha: 0 }, cam.position);

    const passBy = traffic.nearestPassBy();
    expect(passBy).not.toBeNull();
    expect(Number.isFinite(passBy!.distanceM)).toBe(true);
    expect(passBy!.distanceM).toBeGreaterThan(0);
    expect(passBy!.distanceM).toBeLessThan(220);

    const streaksMesh = traffic.objects.find((o) => o.name === 'skyriver.traffic.streaks') as THREE.Mesh;
    const streaksGeom = streaksMesh.geometry as THREE.InstancedBufferGeometry;
    expect(streaksGeom.instanceCount).toBeGreaterThan(0);

    traffic.dispose();
  });

  it('supports low-speed turn agility, depleting boost tank, 0 m/s VTOL hover, and free-flight pitch share', async () => {
    expect(skyriverTurnAgilityAtSpeed(0)).toBeCloseTo(SKYRIVER_LOW_SPEED_TURN_AGILITY_MAX, 6);
    expect(skyriverTurnAgilityAtSpeed(120)).toBeCloseTo(1, 6);

    expect(skyriverBoostFuelRemaining(0)).toBeCloseTo(1, 6);
    expect(skyriverBoostMultiplier(0.5)).toBeCloseTo(1.8, 6);
    expect(skyriverBoostMultiplier(SKYRIVER_BOOST_FULL_SECONDS - 0.05)).toBeCloseTo(1.8, 6);
    const totalBoostSec = SKYRIVER_BOOST_FULL_SECONDS + SKYRIVER_BOOST_TAPER_SECONDS;
    expect(skyriverBoostFuelRemaining(totalBoostSec + 0.5)).toBe(0);
    expect(skyriverBoostMultiplier(totalBoostSec + 0.5)).toBeCloseTo(1, 6);

    expect(skyriverShuttleDrawPitchShare(0)).toBeCloseTo(SHUTTLE_DRAW_PITCH_SHARE, 6);
    expect(skyriverShuttleDrawPitchShare(1)).toBeCloseTo(SHUTTLE_FREE_DRAW_PITCH_SHARE, 6);

    const session = createSkyriverRunnerSession(424242, 'freefly');
    await session.start();
    session.setBrake(true);
    session.setThrottle(-1);
    for (let i = 0; i < 125; i += 1) {
      session.update(1000 / 30);
    }
    const stopped = session.runner.getRenderState();
    expect(stopped.current.flight.mode).toBe(1);
    expect(stopped.current.flight.speed).toBe(0);
    await session.dispose();
  });

  it('formats 360 compass waypoints, hides frame bar in live flight, and toggles procedural audio mute', () => {
    const tape = formatCompassTape(0, 18, 342);
    expect(tape).toContain('[000\u00b0 N ]');
    expect(tape).toContain('\u25c6');
    expect(tape).toContain('\u25ce');

    const audio = createSkyriverFlightAudio(false);
    expect(audio.muted).toBe(false);
    expect(audio.toggleMuted()).toBe(true);
    expect(audio.muted).toBe(true);
    audio.dispose();

    const makeEl = (): any => {
      const classes = new Set<string>();
      const el: any = {
        children: [],
        textContent: '',
        id: '',
        tagName: 'DIV',
        style: {},
        classList: {
          add: (...t: string[]) => t.forEach((x) => classes.add(x)),
          remove: (...t: string[]) => t.forEach((x) => classes.delete(x)),
          toggle: (t: string, f?: boolean) => {
            const on = f !== undefined ? f : !classes.has(t);
            if (on) classes.add(t);
            else classes.delete(t);
            return on;
          },
          contains: (t: string) => classes.has(t),
        },
        set className(v: string) {
          classes.clear();
          v.split(/\s+/).filter(Boolean).forEach((x) => classes.add(x));
        },
        get className() {
          return [...classes].join(' ');
        },
        appendChild(c: any) { this.children.push(c); return c; },
        append(...items: any[]) { items.forEach((i) => this.children.push(typeof i === 'string' ? { textContent: i, children: [], classList: this.classList } : i)); },
        replaceChildren(...items: any[]) { this.children.length = 0; this.append(...items); },
        remove() {},
        addEventListener(k: string, fn: Function) {
          this._l = this._l ?? new Map();
          const arr = this._l.get(k) ?? [];
          arr.push(fn);
          this._l.set(k, arr);
        },
        removeEventListener() {},
        querySelector(sel: string): any {
          const cls = sel.slice(1);
          if (classes.has(cls)) return this;
          for (const c of this.children) {
            if (c.querySelector) {
              const hit = c.querySelector(sel);
              if (hit) return hit;
            }
          }
          return null;
        },
      };
      return el;
    };
    const doc: any = {
      head: makeEl(),
      defaultView: { setTimeout: () => 1, clearTimeout: () => {}, addEventListener: () => {}, removeEventListener: () => {} },
      createElement: () => makeEl(),
      createTextNode: (t: string) => ({ textContent: t, children: [] }),
      getElementById: () => null,
    };
    const root = makeEl();
    root.ownerDocument = doc;
    let modeTaps = 0;
    const hud = createSkyriverHud({
      root,
      onModeTap: () => { modeTaps += 1; },
      onBoostDown: () => {},
      onBoostUp: () => {},
    });
    const frameBar = root.querySelector('.skyriver-hud__frame-bar');
    // Owner request, 2026-11-14: the frame bar shows in normal flight by default. It was hidden before.
    expect(frameBar.classList.contains('skyriver-hud__frame-bar--visible')).toBe(true);
    hud.update({
      mode: 1,
      speed: 65,
      boosting: true,
      boostT: 3.4,
      boostCapacity: 4,
      boostFuel: 0.15,
      boostMultiplier: 1.8,
      paused: false,
      navigation: {
        headingDeg: 90,
        altitudeM: 1240,
        stratumName: 'MID-CANYON',
        districtName: 'JADE MARKET',
        padsVisited: 2,
        padsTotal: 16,
        gatesCleared: 1,
        gatesTotal: 12,
        nearestPadBearingDeg: 110,
        nearestPadDistanceM: 480,
        nearestGateBearingDeg: 85,
        nearestGateDistanceM: 920,
      },
    });
    const badge = root.querySelector('.skyriver-hud__badge');
    const badgeClick = badge._l.get('click')?.[0];
    expect(badgeClick).toBeDefined();
    badgeClick({ preventDefault: () => {}, stopPropagation: () => {} });
    expect(modeTaps).toBe(1);
    expect(root.querySelector('.skyriver-hud__telemetry').textContent).toContain('JADE MARKET');
    expect(root.querySelector('.skyriver-hud__boost-fill').classList.contains('skyriver-hud__boost-fill--low')).toBe(true);
    hud.showCallout('PAD LANDED \u00b7 JADE MARKET (3/16)', 'pad');
    expect(root.querySelector('.skyriver-hud__callout').textContent).toContain('PAD LANDED');
    hud.dispose();
  });
});
