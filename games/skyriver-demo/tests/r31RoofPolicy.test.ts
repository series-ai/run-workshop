import { restoreHistoricalFarFacade } from './support/openCityFacadePolicy';
import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import * as THREE from 'three';
import baseline from './fixtures/r31-city-policy-baseline.json';
import { assertR36PreservedIdentity } from './support/r36PreservedIdentity';
import { assertR36UnchangedPackedTower } from './support/r36UnchangedPackedTower';
import { verifiedR36DarkMassIds } from './support/r36DarkMassIds';
import { readRetainedBridgeRecords } from './support/retainedStructuralSupport';
import { withoutR32RoofPolicy } from './support/r32RoofPolicy';
import { withoutR43EdgeLighting } from './support/r43EdgeLighting';
import { withoutR43bWindowCells, withoutR43bMaterialChroma, withoutR49BridgeLooks } from './support/r43bTowerSeparation';
// External texture stubs permit the real factory. They do not provide the oracle.
vi.mock('../src/render/signAtlas', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/signAtlas')>();
  return { ...original, createSignAtlas: () => ({ texture: new THREE.Texture(), vertical: Array.from({ length: 32 }, () => [0, 0, 1, 1] as const), horizontal: Array.from({ length: 16 }, () => [0, 0, 1, 1] as const), dispose() {} }) };
});
vi.mock('../src/render/interiorAtlas', async importOriginal => ({ ...await importOriginal<typeof import('../src/render/interiorAtlas')>(), createInteriorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/impostorAtlas', async importOriginal => ({ ...await importOriginal<typeof import('../src/render/impostorAtlas')>(), createImpostorAtlas: () => ({ texture: new THREE.Texture(), dispose() {} }) }));
vi.mock('../src/render/signMedia', async importOriginal => {
  const original = await importOriginal<typeof import('../src/render/signMedia')>();
  return { ...original, createSignMediaAtlas: () => ({ ...original.deriveSignMediaLayout(), texture: new THREE.Texture(), dispose() {} }) };
});
import { SkyriverCity, deriveCityMasses, deriveTowerProfiles, deriveRetainedMassSupportRecords, SKYRIVER_CITY_SHADER_SOURCE } from '../src/render/city';
import { deriveCityLayout } from '../src/sim/derive';
import { presentCityLayout } from '../src/render/presentationLayout';
import { skyriverQualityFor, SkyriverQualityTier } from '../src/render/scene';
import { SkyriverDistrictColourSwitch, SKYRIVER_DISTRICT_SOURCE_TERMS } from '../src/render/districts';

const sha = (a: ArrayBufferView) => createHash('sha256').update(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
interface BeforeMesh { count: number; index: string | null; instanceMatrix: string | null; attributes: Record<string, { itemSize: number; count: number; sha256: string }>; }

/** Independent R43b pitch contract. The uploaded material owner selects the cell area. */
function expectedCellArea(seed32: number): number {
  const q = Math.floor(Math.min(Math.max(Math.fround(seed32), 0), 1 - 1 / 65536) * 65536);
  const row = [[36, 2, 30, 2], [72, 5, 36, 2], [36, 2, 56, 4], [52, 3, 40, 2]][Math.floor(q / 16384)]!;
  const owner = ((q % 16384) * 251 + 97) % 16384;
  const widthM = (row[0]! + row[1]! * (owner % 5)) / 8;
  const heightM = (row[2]! + row[3]! * (Math.floor(owner / 5) % 5)) / 8;
  return widthM * heightM;
}

describe('R31 independent roof emission policy', () => {
  it.each([424242, 0, 2147483647, 4294967295])('maps only real equipment rows and preserves all old geometry for seed %i', seed => {
    const layout = presentCityLayout(deriveCityLayout(seed)), masses = deriveCityMasses(layout);
    const verifiedDark = verifiedR36DarkMassIds(layout, masses, deriveTowerProfiles(layout), readRetainedBridgeRecords(deriveRetainedMassSupportRecords(layout)));
    const darkMasses = new Set([...verifiedDark].map(index => masses[index]));
    const city = new SkyriverCity({ layout, quality: skyriverQualityFor(SkyriverQualityTier.High), colourSwitch: new SkyriverDistrictColourSwitch(true) });
    const evidence = [];
    try {
      for (const mode of ['impostor', 'geometry'] as const) {
        city.setFarMode(mode);
        const before = baseline.rows.find(row => row.seed === seed && row.mode === mode)!;
        const tower = city.group.getObjectByName('skyriver.city.towers');
        if (!(tower instanceof THREE.InstancedMesh)) throw new Error('R31_REAL_TOWER_MESH_MISSING');
        const mask = tower.geometry.getAttribute('aEmissionAllowed');
        expect(mask).toBeInstanceOf(THREE.InstancedBufferAttribute); expect(mask.itemSize).toBe(1); expect(mask.array).toBeInstanceOf(Float32Array);
        const rows = masses.filter(m => mode === 'geometry' || (m.layer ?? 0) < 2 || m.layer === 4);
        expect(tower.count).toBe(rows.length);
        const suffixStart = masses.findIndex(mass => mass.layer === 4);
        expect(suffixStart).toBeGreaterThan(0);
        expect(masses.slice(suffixStart).every(mass => mass.layer === 4)).toBe(true);
        const drawnSuffixStart = rows.findIndex(mass => mass.layer === 4);
        expect(drawnSuffixStart).toBe(rows.length - (masses.length - suffixStart));
        let equipment = 0, structuralSupports = 0, ordinaryCrowns = 0, auxiliary = 0, depthMasses = 0, emittingDepthMasses = 0, cells = 0; const kept = new Set<string>();
        for (let i = 0; i < rows.length; i += 1) {
          const mass = rows[i]!, allowed = mass.baseRecord?.kind === 'equipment' || darkMasses.has(mass) ? 0 : 1;
          if (allowed) cells += Math.floor(2 * (mass.width + mass.depth) * mass.height / expectedCellArea(tower.geometry.getAttribute('aMaterial').getX(i)));
          expect(tower.geometry.getAttribute('aLayer').getX(i), `actual layer${i}`).toBe(mass.layer ?? 0);
          if (mass.layer === 4) {
            expect(i).toBeGreaterThanOrEqual(drawnSuffixStart);
            expect(mask.getX(i), `actual depth row${i}`).toBe(allowed);
            if (mask.getX(i) === 1) emittingDepthMasses += 1;
            depthMasses += 1;
            continue;
          }
          expect(i).toBeLessThan(drawnSuffixStart);
          expect(mask.getX(i), `actual row${i}`).toBe(allowed);
          if (mass.baseRecord?.kind === 'equipment') equipment += 1; else if (mass.supportRole === 'retained-child-bridge') structuralSupports += 1; else if (Reflect.get(mass, 'crownRole') === 'ordinary-dark-crown') ordinaryCrowns += 1; else if (darkMasses.has(mass)) auxiliary += 1; else kept.add(mass.baseRecord?.kind ?? 'legacy');
        }
        expect(emittingDepthMasses, 'LAB-OPEN-CITY-EMITTING-DEPTH-MASS-POPULATION').toBeGreaterThanOrEqual(128);
        expect(equipment).toBeGreaterThan(50);
        expect(kept).toEqual(new Set(['legacy', 'skirt', 'infill', 'link']));
        expect(city.sourceCounts().paneCells).toBe(cells); expect(city.sourceCounts().roomCells).toBe(cells);
        const identity = city.geometryIdentity(), { emissionPolicy, ...oldIdentity } = identity;
        assertR36PreservedIdentity(layout);
        assertR36UnchangedPackedTower(layout, tower, mode, city.buildingIdentityEvidence());
        expect(identity.impostors).toBe(before.identity.impostors); expect(identity.impostorCards).toBe(before.identity.impostorCards);
        expect(identity.excludes).toEqual(before.identity.excludes);
        expect(identity.counts.towers).toBe(tower.count);
        const meshes: Readonly<Record<string, BeforeMesh>> = before.meshes;
        const foundNames: string[] = [];
        city.group.traverse(object => {
          if (!(object instanceof THREE.Mesh)) return;
          foundNames.push(object.name);
          const original = meshes[object.name]; if (!original) throw new Error('R36_ADDED_CITY_BATCH');
          const count = object instanceof THREE.InstancedMesh ? object.count : object.geometry instanceof THREE.InstancedBufferGeometry ? object.geometry.instanceCount : 0;
          expect(count).toBeGreaterThan(0);
          expect(object.geometry.index ? sha(object.geometry.index.array) : null).toBe(original.index);
          expect(Object.keys(object.geometry.attributes).filter(n => n !== 'aEmissionAllowed' && !(object === tower && n === 'aNameBay')).sort()).toEqual(Object.keys(original.attributes).sort());
          for (const [name, value] of Object.entries(original.attributes)) {
            const attribute = object.geometry.getAttribute(name); expect(attribute.itemSize).toBe(value.itemSize);
            if (attribute instanceof THREE.InstancedBufferAttribute && object.name !== 'skyriver.city.impostors') {
              expect(attribute.count).toBeGreaterThanOrEqual(count);
              for (let i = 0; i < count * value.itemSize; i++) expect(Number.isFinite(attribute.array[i])).toBe(true);
            } else { expect(attribute.count).toBe(value.count); expect(sha(attribute.array), object.name + ':' + name).toBe(value.sha256); }
          }
          if (object.name === 'skyriver.city.impostors') {
            expect(count).toBe(original.count);
            expect(object instanceof THREE.InstancedMesh ? sha(object.instanceMatrix.array) : null).toBe(original.instanceMatrix);
          }
        });
        expect(foundNames.sort()).toEqual(Object.keys(meshes).sort());
        const at = rows.findIndex(m => m.baseRecord?.kind === 'equipment');
        mask.setX(at, 1);
        const changed = city.geometryIdentity(); expect(changed.emissionPolicy).not.toBe(emissionPolicy);
        const { emissionPolicy: changedPolicy, ...changedOld } = changed; expect(changedOld).toEqual(oldIdentity);
        mask.setX(at, 0); expect(city.geometryIdentity()).toEqual(identity);
        expect(city.sourceEvidence().roles.map(role => role.id)).not.toContain('tower-parapet');
        expect(city.sourceEvidence().roles.map(role => role.id)).not.toContain('deck-skylight');
        evidence.push({ seed, mode, drawnMasses: rows.length, equipment, structuralSupports, ordinaryCrowns, depthMasses, emittingRows: rows.length - equipment - structuralSupports - ordinaryCrowns - auxiliary, paneCells: cells, emissionPolicy, mutationPolicy: changedPolicy, identity: oldIdentity });
      }
    } finally { city.dispose(); }
    if (process.env.SKYRIVER_ROOF_POLICY_OUT) writeFileSync(`${process.env.SKYRIVER_ROOF_POLICY_OUT}-${seed}.json`, JSON.stringify(evidence, null, 2));
  });

  it('retains the roof shader rules with the approved R38 lighting', () => {
    for (const [key, source] of Object.entries(SKYRIVER_CITY_SHADER_SOURCE)) expect(createHash('sha256').update(withoutR32RoofPolicy(withoutR43EdgeLighting(withoutR43bWindowCells(withoutR43bMaterialChroma(restoreHistoricalFarFacade(withoutR49BridgeLooks(source, key), key), key), key), key), key)).digest('hex'), key).toBe(baseline.shaderHashes[key as keyof typeof baseline.shaderHashes]);
    const source = SKYRIVER_CITY_SHADER_SOURCE;
    expect(source.towerVertex).toContain('vEmissionAllowed = aEmissionAllowed;');
    expect(source.towerFragment).toContain('flat varying float vEmissionAllowed;');
    expect(source.towerFragment).not.toContain('parapetLive');
    for (const removed of ['float deckRoof', 'vec2 skyCell', 'float skylight', 'skylight * deckRoof']) expect(source.towerFragment).not.toContain(removed);
    expect(source.towerFragment).toContain('float deckZone = 1.0 - smoothstep( 70.0, 160.0, vWorldPos.y );');
    expect(source.towerFragment).toContain('float F = clamp( S * furnitureDepthMix * furniturePixelMix, 0.0, 1.0 );');
    expect(SKYRIVER_DISTRICT_SOURCE_TERMS.map(term => term.id)).not.toContain('tower-parapet');
    expect(SKYRIVER_DISTRICT_SOURCE_TERMS.map(term => term.id)).not.toContain('deck-skylight');
    for (const kept of ['trim-flood', 'trim-band-warm', 'trim-band-cold', 'landmark-wash-face', 'landmark-wash-roof', 'trim-balcony-underlight']) expect(SKYRIVER_DISTRICT_SOURCE_TERMS.map(term => term.id)).toContain(kept);
    const instanceFields = [...source.towerVertex.matchAll(/^attribute\s+\w+\s+(\w+);/gm)].map(m => m[1]);
    expect(instanceFields).toHaveLength(9); expect(new Set(instanceFields).size + 2 + 4).toBe(15);
    expect(source.towerFragment).toContain('float F = clamp( S * furnitureDepthMix * furniturePixelMix, 0.0, 1.0 );');
  });

  it('caps only sampled card RGB at the upper eight percent with a two-percent ramp', () => {
    const source = SKYRIVER_CITY_SHADER_SOURCE.impostorFragment;
    const match = source.match(/card\.rgb\s*\*=\s*([^;]+);/); expect(match).not.toBeNull();
    const run = new Function('y', 'smoothstep', 'return ' + match![1]!.replace('vCardUv.y', 'y')) as (y: number, step: (a: number, b: number, x: number) => number) => number;
    const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (const y of [0, 0.5, 0.9]) expect(run(y, smooth)).toBe(1);
    for (const y of [0.92, 0.96, 1]) expect(run(y, smooth)).toBe(0);
    expect(run(0.91, smooth)).toBeCloseTo(0.5, 12);
    let previous = 1;
    for (let i = 0; i <= 200; i += 1) { const v = run(0.9 + i / 10000, smooth); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(previous + 1e-12); previous = v; }
    expect(source.indexOf('if ( card.a < 0.5 ) discard;')).toBeLessThan(source.indexOf('card.rgb *='));
    expect(createHash('sha256').update(withoutR32RoofPolicy(source, 'impostorFragment')).digest('hex')).toBe(baseline.shaderHashes.impostorFragment);
  });
});
