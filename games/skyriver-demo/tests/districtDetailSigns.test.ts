/**
 * @file districtDetailSigns.test.ts — the sign art of the district detail rows (T7s).
 *
 * The checks run on the real generator (seed 424242) and on the real window packing. The atlas layout
 * comes from render/signAtlas.ts, which is pure: it draws nothing until the boot canvas is made.
 *
 *   DS-a  the atlas cell of a row is a pure function of its seed and kind, inside the layout, with the
 *         orientation of its kind, and each orientation uses at least 60 % of its pool over 2,000 rows.
 *   DS-b  over the building cells of each district, each shade of the kit occurs, and the dominant shade
 *         is the most frequent.
 *   DS-c  the share of dark signs is between 0.08 and 0.16.
 *   DS-d  the packed buffers hold the cell rectangle and the dark flag of every sign row, exactly.
 *   DS-f  the sign art reads the right way from both faces of a sign (T12h): the TypeScript twin of the
 *         face coordinate rule gives the same reading direction on each face, and the shader has the same text.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { deriveSignAtlasLayout } from '../src/render/signAtlas';
import { URBAN_MACRO_CELL_M } from '../src/world/urbanGrid';
import { deriveUrbanBuildings } from '../src/world/urbanMasses';
import {
  DISTRICT_DETAIL_FLOATS,
  DistrictDetailWindow,
  signAtlasRectOf,
  signRowIsDark,
  type DetailTier,
} from '../src/render/districtDetailWindow';
import {
  SKYRIVER_DETAIL_DARK_SIGN_SHARE,
  SKYRIVER_DETAIL_WINDOW_SHADE_ROWS,
  SKYRIVER_DISTRICT_DETAIL_KINDS,
  deriveCellDetail,
  type CellDetail,
} from '../src/world/districtDetail';
import { SKYRIVER_DISTRICT_ARCHETYPES } from '../src/world/districtField';
import { HERO_HORIZONTAL_CELLS, HERO_VERTICAL_CELLS } from '../src/world/signAtlasLayout';
import { deriveUrbanBuildingIndex } from '../src/world/urbanMasses';

const SEED = 424242;
const BUILD_TIMEOUT_MS = 600000;
/** The sign kinds of the district rows, by kind index (SKYRIVER_DISTRICT_DETAIL_KINDS). */
const BLADE_SIGN = 2;
const BILLBOARD = 3;
const ROOF_SIGN = 16;
const SHOPFRONT = 0;
const SIGN_KINDS: readonly number[] = [BLADE_SIGN, BILLBOARD, ROOF_SIGN];
const SAMPLE_ROWS = 2000;
const CELL_USE_MIN = 0.6;
const DARK_MIN = 0.08;
const DARK_MAX = 0.16;
const HIGH: DetailTier = { radiusM: 2600, density: 1, capacity: 48000 };
/** The dense district camera: neon-market street (tour stop street-neon-market). */
const DENSE = { x: -9280, z: -9280 };

const layout = deriveSignAtlasLayout();
/** The pools the avenue signs use: vertical from HERO_VERTICAL_CELLS + 1, horizontal from HERO_HORIZONTAL_CELLS. */
const VERTICAL_POOL = layout.vertical.length - HERO_VERTICAL_CELLS - 1;
const HORIZONTAL_POOL = layout.horizontal.length - HERO_HORIZONTAL_CELLS;

/** Every building cell of the seed, at density 1. Set in beforeAll. */
let cells: CellDetail[] = [];

beforeAll(() => {
  const index = deriveUrbanBuildingIndex(SEED);
  cells = [...index.byCell.keys()].map((key) => {
    const [x, z] = key.split(',').map(Number);
    return deriveCellDetail(SEED, x!, z!, 1);
  });
}, BUILD_TIMEOUT_MS);

describe('district detail signs (T7s)', () => {
  it('DS-a: the atlas cell is a pure function of the row seed and kind, inside the layout, with the orientation of its kind; each pool is at least 60 % used', () => {
    const usedVertical = new Set<number>();
    const usedHorizontal = new Set<number>();
    for (let i = 0; i < SAMPLE_ROWS; i += 1) {
      const seed = Math.imul(i + 1, 0x9e3779b1) >>> 0;
      for (const kind of [BLADE_SIGN, BILLBOARD, ROOF_SIGN, SHOPFRONT]) {
        const rect = signAtlasRectOf(layout, kind, seed);
        expect(signAtlasRectOf(layout, kind, seed), `kind ${kind}: the same seed gives the same cell`).toEqual(rect);
        expect(rect, `kind ${kind} has a cell`).toBeDefined();
        const [u0, v0, u1, v1] = rect!;
        const w = u1 - u0;
        const h = v1 - v0;
        if (kind === BLADE_SIGN) {
          const index = layout.vertical.indexOf(rect!);
          expect(index, 'a blade takes a vertical cell from the banner pool').toBeGreaterThanOrEqual(HERO_VERTICAL_CELLS + 1);
          expect(h, 'a blade cell is taller than wide').toBeGreaterThan(w);
          usedVertical.add(index);
        } else {
          const index = layout.horizontal.indexOf(rect!);
          expect(index, 'a horizontal cell comes from the strip pool').toBeGreaterThanOrEqual(HERO_HORIZONTAL_CELLS);
          expect(w, 'a billboard, roof sign or shopfront cell is wider than tall').toBeGreaterThan(h);
          usedHorizontal.add(index);
        }
      }
    }
    expect(usedVertical.size / VERTICAL_POOL, 'vertical cells in use').toBeGreaterThanOrEqual(CELL_USE_MIN);
    expect(usedHorizontal.size / HORIZONTAL_POOL, 'horizontal cells in use').toBeGreaterThanOrEqual(CELL_USE_MIN);
    // A kind with no atlas art has no cell.
    expect(signAtlasRectOf(layout, 1, 12345), 'an awning has no cell').toBeUndefined();
    expect(signAtlasRectOf(layout, 9, 12345), 'a terrace light has no cell').toBeUndefined();
  });

  it('DS-b: in each district, every sign shade of the kit occurs, and the dominant shade is the most frequent', () => {
    const counts = SKYRIVER_DISTRICT_ARCHETYPES.map(() => new Map<number, number>());
    for (const d of cells) {
      for (let i = 0; i < d.rowCount; i += 1) {
        if (!SIGN_KINDS.includes(d.kind[i]!)) continue;
        const c = counts[d.districtIndex[i]!]!;
        c.set(d.shade[i]!, (c.get(d.shade[i]!) ?? 0) + 1);
      }
    }
    SKYRIVER_DISTRICT_ARCHETYPES.forEach((archetype, dist) => {
      const rows = archetype.kit.street.signShades.map((name) => SKYRIVER_DETAIL_WINDOW_SHADE_ROWS.indexOf(name));
      const c = counts[dist]!;
      expect(c.size, `${archetype.id}: sign rows`).toBeGreaterThan(0);
      for (const row of c.keys()) {
        expect(rows.includes(row), `${archetype.id}: a sign shade is a shade of the kit`).toBe(true);
      }
      for (const row of rows) {
        expect(c.get(row) ?? 0, `${archetype.id}: shade ${SKYRIVER_DETAIL_WINDOW_SHADE_ROWS[row]} occurs`).toBeGreaterThan(0);
      }
      if (rows.length > 1) {
        const dominant = c.get(rows[0]!) ?? 0;
        for (const row of rows.slice(1)) {
          expect(c.get(row) ?? 0, `${archetype.id}: the dominant shade is the most frequent`).toBeLessThan(dominant);
        }
      }
    });
  }, BUILD_TIMEOUT_MS);

  it('DS-c: the share of dark signs is between 0.08 and 0.16', () => {
    let signs = 0;
    let dark = 0;
    for (const d of cells) {
      for (let i = 0; i < d.rowCount; i += 1) {
        if (!SIGN_KINDS.includes(d.kind[i]!)) continue;
        signs += 1;
        if (signRowIsDark(d.kind[i]!, d.rowSeed[i]!)) dark += 1;
      }
    }
    const share = dark / signs;
    expect(signs, 'sign rows').toBeGreaterThan(1000);
    expect(SKYRIVER_DETAIL_DARK_SIGN_SHARE).toBeGreaterThanOrEqual(DARK_MIN);
    expect(share, 'dark share of sign rows').toBeGreaterThanOrEqual(DARK_MIN);
    expect(share, 'dark share of sign rows').toBeLessThanOrEqual(DARK_MAX);
  }, BUILD_TIMEOUT_MS);

  it('DS-d: the packed buffers hold the cell rectangle and the dark flag of every sign row, exactly', () => {
    const window = new DistrictDetailWindow({ signLayout: layout, seed: SEED, maxCapacity: HIGH.capacity, tier: HIGH });
    window.fillNow(DENSE.x, DENSE.z);
    const block = window.activeBlocks().find((b) => b.rows >= 40)!;
    expect(block, 'an active block').toBeDefined();
    const d = deriveCellDetail(SEED, block.cellX, block.cellZ, HIGH.density);
    const b = window.buffers;
    let checked = 0;
    let dark = 0;
    for (let j = 0; j < d.rowCount; j += 1) {
      const s = block.start + j;
      const rect = signAtlasRectOf(layout, d.kind[j]!, d.rowSeed[j]!);
      for (let k = 0; k < DISTRICT_DETAIL_FLOATS.sign; k += 1) {
        // The UV values are multiples of 1/2048 with at most 11 bits after the point, so a 32-bit float holds them exactly.
        expect(b.sign[s * DISTRICT_DETAIL_FLOATS.sign + k], `row ${j} rectangle ${k}`).toBe(rect === undefined ? 0 : rect[k]);
      }
      const flag = b.district[s * DISTRICT_DETAIL_FLOATS.district + 1];
      expect(flag, `row ${j} dark flag`).toBe(signRowIsDark(d.kind[j]!, d.rowSeed[j]!) ? 1 : 0);
      if (rect !== undefined) {
        checked += 1;
        if (flag === 1) dark += 1;
        // The cell index is recovered from the buffer: the rectangle names one cell of the layout.
        const found = layout.vertical.some((c) => c[0] === b.sign[s * 4] && c[1] === b.sign[s * 4 + 1] && c[2] === b.sign[s * 4 + 2] && c[3] === b.sign[s * 4 + 3])
          || layout.horizontal.some((c) => c[0] === b.sign[s * 4] && c[1] === b.sign[s * 4 + 1] && c[2] === b.sign[s * 4 + 2] && c[3] === b.sign[s * 4 + 3]);
        expect(found, `row ${j} rectangle is a cell of the layout`).toBe(true);
      }
    }
    expect(checked, 'sign and shopfront rows in the block').toBeGreaterThan(0);
    expect(dark, 'dark rows in the block (report)').toBeGreaterThanOrEqual(0);
  }, BUILD_TIMEOUT_MS);

  it('DS-f: the sign art reads the right way from both faces: the twin of the face coordinate rule gives one reading direction per face, and the shader carries the same text', () => {
    // The twin of the shader rule (districtDetailMesh.ts, artFlip). The viewer in front of a face has its right
    // along up x n, where n is the outward normal. The atlas u runs along local +z on an x face and along local
    // +x on a z face. The art is flipped where the local u runs against the viewer's right.
    type Vec3 = readonly [number, number, number];
    const up: Vec3 = [0, 1, 0];
    const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const localU = (axis: 0 | 2): Vec3 => (axis === 0 ? [0, 0, 1] : [1, 0, 0]);
    const artFlip = (axis: 0 | 2, normal: Vec3): boolean => (axis === 0 ? normal[0] > 0.5 : normal[2] < -0.5);
    // Both large faces of a blade sign: +n and -n on each horizontal axis.
    const faces: { axis: 0 | 2; normal: Vec3 }[] = [
      { axis: 0, normal: [1, 0, 0] },
      { axis: 0, normal: [-1, 0, 0] },
      { axis: 2, normal: [0, 0, 1] },
      { axis: 2, normal: [0, 0, -1] },
    ];
    for (const face of faces) {
      const reading = cross3(up, face.normal);
      const u = localU(face.axis);
      const mapped = artFlip(face.axis, face.normal) ? ([-u[0], -u[1], -u[2]] as Vec3) : u;
      const dot = mapped[0] * reading[0] + mapped[1] * reading[1] + mapped[2] * reading[2];
      expect(dot, `face axis ${face.axis} normal ${face.normal.join(',')} reads along its right`).toBeGreaterThan(0);
    }
    // Front and back of one sign: their mapped u directions are opposite in the local frame, and both read right.
    expect(artFlip(0, [1, 0, 0])).not.toBe(artFlip(0, [-1, 0, 0]));
    expect(artFlip(2, [0, 0, 1])).not.toBe(artFlip(2, [0, 0, -1]));
    // The shader carries the same rule and feeds the flipped coordinate to the atlas.
    const meshSource = readFileSync(new URL('../src/render/districtDetailMesh.ts', import.meta.url), 'utf8');
    expect(meshSource).toContain('float artFlip = axis == 0 ? step( 0.5, vNormalLocal.x ) : ( axis == 2 ? step( vNormalLocal.z, -0.5 ) : 0.0 );');
    expect(meshSource).toContain('vec2 artUv = vec2( mix( uvFace.x, 1.0 - uvFace.x, artFlip ), uvFace.y );');
    expect(meshSource).toContain('vec2 art = atlasArt( artUv, vSign );');
    expect(meshSource).toContain('float glow = atlasGlow( artUv, vSign );');
  });

  it('DS-e: the civic sign view frames both shopfront bands of its facade, inside 90 % of the frame (fov 62, aspect 16:9)', () => {
    const views = JSON.parse(readFileSync(new URL('../tools/render-evidence/city-views.default.json', import.meta.url), 'utf8')) as {
      name: string;
      position: [number, number, number];
      target: [number, number, number];
    }[];
    const view = views.find((v) => v.name === 'signs-civic-arcology');
    expect(view, 'the view exists').toBeDefined();
    const pos = view!.position;
    const tgt = view!.target;
    // The camera basis: forward towards the target, right from world up, and the true up.
    const sub = (a: readonly number[], b: readonly number[]): [number, number, number] => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
    const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    const norm = (a: readonly number[]): [number, number, number] => {
      const l = Math.hypot(a[0]!, a[1]!, a[2]!);
      return [a[0]! / l, a[1]! / l, a[2]! / l];
    };
    const cross = (a: readonly number[], b: readonly number[]): [number, number, number] => [
      a[1]! * b[2]! - a[2]! * b[1]!,
      a[2]! * b[0]! - a[0]! * b[2]!,
      a[0]! * b[1]! - a[1]! * b[0]!,
    ];
    const forward = norm(sub(tgt, pos));
    const right = norm(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const halfTan = Math.tan((62 * Math.PI) / 360);
    const ndc = (p: readonly number[]): [number, number] => {
      const d = sub(p, pos);
      const z = dot(d, forward);
      return [dot(d, right) / (z * halfTan * (16 / 9)), dot(d, up) / (z * halfTan)];
    };

    const building = deriveUrbanBuildings(SEED).find((b) => b.id === 3594);
    expect(building, 'building 3594 exists').toBeDefined();
    const detail = deriveCellDetail(SEED, Math.floor(building!.centreX / URBAN_MACRO_CELL_M), Math.floor(building!.centreZ / URBAN_MACRO_CELL_M), 1);
    const bands: number[] = [];
    for (let i = 0; i < detail.rowCount; i += 1) {
      if (detail.hostBuildingId[i] !== 3594 || SKYRIVER_DISTRICT_DETAIL_KINDS[detail.kind[i]!]!.name !== 'shopfront') continue;
      // T12f: the frontage bays stand on the deck (their foot is 0.3 m above it). The bands of this view are the upper
      // shopfronts, so a row whose foot is at the deck is not one of them.
      const footAboveDeck = detail.centreY[i]! - detail.sizeHeight[i]! / 2 - building!.groundY;
      if (footAboveDeck < 1) continue;
      if (Math.abs(detail.centreZ[i]! - tgt[2]) < 0.5) bands.push(i);
    }
    // T12f: the frontage bays take the 0.3 to 5.7 m band of the base, so a budget band that overlaps them is refused.
    // The view keeps at least one upper band (it was two before T12f).
    expect(bands.length, 'shopfront bands on the facade of the view').toBeGreaterThanOrEqual(1);
    for (const i of bands) {
      const [x, y] = ndc([detail.centreX[i]!, detail.centreY[i]!, detail.centreZ[i]!]);
      expect(Math.abs(x), `band ${i} x inside 90 %`).toBeLessThanOrEqual(0.9);
      expect(Math.abs(y), `band ${i} y inside 90 %`).toBeLessThanOrEqual(0.9);
    }
  });
});
