// @lab-runtime labGuards.test.ts#detects real uploaded city state mutations after updates
/**
 * W1 of the cold-start audit: the layout authority signature.
 *
 * The signature replaces a generic walk of 21150 nested component rows with a tagged byte block.
 * The authority must be unchanged, so these tests measure coverage rather than speed: every packed
 * field group, the row order, the row count, the sign of zero, an unknown property and an accessor.
 *
 * The rows are the real derived rows of the canonical seed. A mutation test copies them and changes
 * one field, so nothing here depends on a sealed artifact.
 */
import { describe, expect, it } from 'vitest';

import {
  CITY_LAYOUT_AUTHORITY_TAG,
  cityLayoutAuthoritySignature,
  computeSha256Hex,
  computeSha256HexBytes,
  encodeCityGraph,
} from '../src/render/citySnapshotCodec';
import {
  SKYRIVER_AUTHORITY_BOUND_FIELDS,
  SKYRIVER_AUTHORITY_HEADER_BYTES,
  SKYRIVER_AUTHORITY_INT_FIELDS,
  SKYRIVER_AUTHORITY_MATRIX_LENGTH,
  SKYRIVER_AUTHORITY_ROW_BYTES,
  SKYRIVER_PHYSICAL_AUTHORITY_TAG,
  packPhysicalAuthorityBytes,
} from '../src/world/authorityBytes';
import { deriveCityLayout, presentCityLayout } from '../src/sim/derive';
import type { SkyriverAuthoritativeCityLayout } from '../src/world/layout';
import type { SkyriverSolidComponent } from '../src/world/solidQuery';

const CANONICAL_SEED = 424242;

/** The real canonical layout. Derived once: the recipe is the expensive part. */
const layout = presentCityLayout(deriveCityLayout(CANONICAL_SEED));
const baseSignature = cityLayoutAuthoritySignature(layout);

/**
 * Rebuilds a layout around a replacement row list.
 *
 * The base fields are carried over with their own descriptors. The real layout is frozen, and the
 * graph codec hashes descriptors, so an object spread would change the base half of the signature
 * and every mutation test below would pass for the wrong reason.
 */
function buildLayout(
  boxes: readonly unknown[],
  override?: { readonly key: string; readonly descriptor: PropertyDescriptor },
): SkyriverAuthoritativeCityLayout {
  const descriptors = Object.getOwnPropertyDescriptors(layout);
  const next = Object.create(Object.getPrototypeOf(layout)) as Record<string, unknown>;
  // The source descriptors are frozen, so an override is defined here and never redefined after.
  for (const key of Object.keys(descriptors)) {
    if (key === 'boxes') continue;
    Object.defineProperty(
      next, key, override?.key === key ? override.descriptor : descriptors[key]!,
    );
  }
  Object.defineProperty(next, 'boxes', { ...descriptors.boxes!, value: boxes });
  if (override !== undefined && !Object.prototype.hasOwnProperty.call(descriptors, override.key)) {
    Object.defineProperty(next, override.key, override.descriptor);
  }
  return next as unknown as SkyriverAuthoritativeCityLayout;
}

function withBoxes(boxes: readonly unknown[]): SkyriverAuthoritativeCityLayout {
  return buildLayout(boxes);
}

/** Replaces one base field, keeping that field's own descriptor flags. */
function withBaseField(key: string, value: unknown): SkyriverAuthoritativeCityLayout {
  const descriptor = Object.getOwnPropertyDescriptor(layout, key)
    ?? Object.getOwnPropertyDescriptor(layout, 'seed')!;
  return buildLayout(layout.boxes, { key, descriptor: { ...descriptor, value } });
}

/** A mutable copy of one row. */
function copyRow(row: SkyriverSolidComponent): Record<string, unknown> {
  return { ...row, matrix: [...row.matrix] };
}

/** The signature after one row is replaced. */
function signatureWithRow(index: number, row: unknown): string {
  const rows: unknown[] = [...layout.boxes];
  rows[index] = row;
  return cityLayoutAuthoritySignature(withBoxes(rows));
}

/** The helper's own signature with the rows untouched. Every mutation is measured against this. */
const referenceSignature = cityLayoutAuthoritySignature(withBoxes([...layout.boxes]));

describe('W1 layout authority signature', () => {
  it('is stable, named by its tag, and binds the base layout to the packed rows', () => {
    expect(baseSignature).toMatch(/^[0-9a-f]{64}$/);
    expect(cityLayoutAuthoritySignature(layout)).toBe(baseSignature);
    expect(layout.boxes.length).toBeGreaterThan(0);

    // A faithful rebuild reproduces the signature, so the helper below isolates its own mutation.
    expect(referenceSignature).toBe(baseSignature);

    // The signature is exactly the tagged join of the two halves, so neither half can be swapped
    // for the other's and no third input sneaks in. The base half keeps its own descriptors.
    const descriptors = Object.getOwnPropertyDescriptors(layout);
    const base = Object.create(Object.getPrototypeOf(layout)) as object;
    for (const key of Object.keys(descriptors)) {
      if (key === 'boxes') continue;
      Object.defineProperty(base, key, descriptors[key]!);
    }
    const baseHash = encodeCityGraph(base).hash;
    const physicalHash = computeSha256HexBytes(packPhysicalAuthorityBytes(layout.boxes));
    expect(baseSignature).toBe(
      computeSha256Hex(`${CITY_LAYOUT_AUTHORITY_TAG}\n${baseHash}\n${physicalHash}`),
    );
    expect(baseHash).not.toBe(physicalHash);
  });

  it('carries base descriptors into the signature', () => {
    // The codec preserves descriptors, so a loosened base field is a different layout.
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    const seedDescriptor = Object.getOwnPropertyDescriptor(layout, 'seed')!;
    expect(seedDescriptor.writable).toBe(false);
    const loosened = buildLayout(layout.boxes, {
      key: 'seed',
      descriptor: { ...seedDescriptor, writable: true },
    });
    expect(cityLayoutAuthoritySignature(loosened)).not.toBe(referenceSignature);
  });

  it('packs a header, a tag and one fixed-width record per row', () => {
    const bytes = packPhysicalAuthorityBytes(layout.boxes);
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    expect(bytes.byteLength, 'packed authority byte floor').toBeGreaterThan(0);
    expect(bytes.byteLength).toBe(
      SKYRIVER_AUTHORITY_HEADER_BYTES + layout.boxes.length * SKYRIVER_AUTHORITY_ROW_BYTES,
    );
    expect(SKYRIVER_AUTHORITY_ROW_BYTES).toBe(
      SKYRIVER_AUTHORITY_INT_FIELDS.length * 4
      + SKYRIVER_AUTHORITY_MATRIX_LENGTH * 4
      + SKYRIVER_AUTHORITY_BOUND_FIELDS.length * 8,
    );

    // Little-endian, read back through an independent view.
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(0, true)).toBe(SKYRIVER_PHYSICAL_AUTHORITY_TAG.length);
    let tag = '';
    for (let i = 0; i < SKYRIVER_PHYSICAL_AUTHORITY_TAG.length; i += 1) {
      tag += String.fromCharCode(view.getUint8(4 + i));
    }
    expect(tag).toBe(SKYRIVER_PHYSICAL_AUTHORITY_TAG);
    const countOffset = 4 + SKYRIVER_PHYSICAL_AUTHORITY_TAG.length;
    expect(view.getUint32(countOffset, true)).toBe(layout.boxes.length);
    expect(view.getUint32(countOffset + 4, true)).toBe(SKYRIVER_AUTHORITY_ROW_BYTES);

    // The first row's own fields appear where the stride says they do.
    const first = layout.boxes[0]!;
    let offset = SKYRIVER_AUTHORITY_HEADER_BYTES;
    for (const field of SKYRIVER_AUTHORITY_INT_FIELDS) {
      expect(view.getInt32(offset, true)).toBe(first[field]);
      offset += 4;
    }
    for (let k = 0; k < SKYRIVER_AUTHORITY_MATRIX_LENGTH; k += 1) {
      expect(view.getFloat32(offset, true)).toBe(first.matrix[k]);
      offset += 4;
    }
    for (const field of SKYRIVER_AUTHORITY_BOUND_FIELDS) {
      expect(view.getFloat64(offset, true)).toBe(first[field]);
      offset += 8;
    }
  });

  it('covers every integer field of a real row', () => {
    expect(SKYRIVER_AUTHORITY_INT_FIELDS.length, 'authority integer field count').toBeGreaterThan(0);
    for (const field of SKYRIVER_AUTHORITY_INT_FIELDS) {
      const row = copyRow(layout.boxes[7]!);
      row[field] = (row[field] as number) + 1;
      expect(signatureWithRow(7, row), `int field ${field}`).not.toBe(referenceSignature);
    }
  });

  it('covers every one of the sixteen matrix values of a real row', () => {
    const seen = new Set<string>();
    for (let k = 0; k < SKYRIVER_AUTHORITY_MATRIX_LENGTH; k += 1) {
      const row = copyRow(layout.boxes[11]!);
      const matrix = row.matrix as number[];
      // One ULP of the Float32 grid, so the change survives the exactness check.
      matrix[k] = Math.fround(matrix[k]! + Math.max(Math.abs(matrix[k]!), 1) * 1e-6);
      expect(matrix[k], `matrix[${k}] must actually move`).not.toBe(layout.boxes[11]!.matrix[k]);
      const signature = signatureWithRow(11, row);
      expect(signature, `matrix[${k}]`).not.toBe(referenceSignature);
      seen.add(signature);
    }
    expect(seen.size, 'distinct matrix field signature count').toBeGreaterThan(0);
    // Each position is a distinct byte, so each change gives a distinct signature.
    expect(seen.size).toBe(SKYRIVER_AUTHORITY_MATRIX_LENGTH);
  });

  it('covers every bound field of a real row', () => {
    expect(SKYRIVER_AUTHORITY_BOUND_FIELDS.length, 'authority bound field count').toBeGreaterThan(0);
    for (const field of SKYRIVER_AUTHORITY_BOUND_FIELDS) {
      const row = copyRow(layout.boxes[13]!);
      // A double step below the Float32 grid: the bounds are Float64, so it must still be seen.
      row[field] = (row[field] as number) + 1e-9;
      expect(signatureWithRow(13, row), `bound field ${field}`).not.toBe(referenceSignature);
    }
  });

  it('covers row order and row count', () => {
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    const swapped: unknown[] = [...layout.boxes];
    swapped[3] = layout.boxes[4]!;
    swapped[4] = layout.boxes[3]!;
    expect(cityLayoutAuthoritySignature(withBoxes(swapped))).not.toBe(referenceSignature);

    const dropped = layout.boxes.slice(0, layout.boxes.length - 1);
    expect(cityLayoutAuthoritySignature(withBoxes(dropped))).not.toBe(referenceSignature);

    // A shorter list cannot collide with a longer one that shares its prefix.
    const prefix = layout.boxes.slice(0, 32);
    const prefixPlus = layout.boxes.slice(0, 33);
    expect(cityLayoutAuthoritySignature(withBoxes(prefix)))
      .not.toBe(cityLayoutAuthoritySignature(withBoxes(prefixPlus)));
  });

  it('keeps the sign of zero in a matrix value and in a bound', () => {
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    const positive = copyRow(layout.boxes[5]!);
    (positive.matrix as number[])[2] = 0;
    const negative = copyRow(layout.boxes[5]!);
    (negative.matrix as number[])[2] = -0;
    expect(Object.is((negative.matrix as number[])[2], -0)).toBe(true);
    expect(signatureWithRow(5, positive)).not.toBe(signatureWithRow(5, negative));

    const boundPositive = copyRow(layout.boxes[5]!);
    boundPositive.minY = 0;
    const boundNegative = copyRow(layout.boxes[5]!);
    boundNegative.minY = -0;
    expect(signatureWithRow(5, boundPositive)).not.toBe(signatureWithRow(5, boundNegative));
  });

  it('covers the base layout fields, including the seed', () => {
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    expect(cityLayoutAuthoritySignature(withBaseField('seed', layout.seed + 1)))
      .not.toBe(referenceSignature);
    expect(cityLayoutAuthoritySignature(withBaseField('maxHeight', layout.maxHeight + 1)))
      .not.toBe(referenceSignature);
    expect(cityLayoutAuthoritySignature(withBaseField('cell', layout.cell + 1)))
      .not.toBe(referenceSignature);

    // A field this module has never heard of is still hashed, not dropped.
    expect(cityLayoutAuthoritySignature(withBaseField('futureField', 7)))
      .not.toBe(referenceSignature);
  });

  it('refuses an unknown row field and an unknown array property', () => {
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    const extraField = copyRow(layout.boxes[0]!);
    extraField.extra = 1;
    expect(() => signatureWithRow(0, extraField)).toThrow(/ROW_UNKNOWN_FIELD/);

    const missingField = copyRow(layout.boxes[0]!);
    delete missingField.minZ;
    expect(() => signatureWithRow(0, missingField)).toThrow(/ROW_FIELD_COUNT/);

    const namedOnRows: unknown[] = [...layout.boxes];
    (namedOnRows as unknown as Record<string, unknown>).note = 'ignored';
    expect(() => cityLayoutAuthoritySignature(withBoxes(namedOnRows)))
      .toThrow(/NAMED_PROPERTY/);

    const namedOnMatrix = copyRow(layout.boxes[0]!);
    (namedOnMatrix.matrix as unknown as Record<string, unknown>).note = 'ignored';
    expect(() => signatureWithRow(0, namedOnMatrix)).toThrow(/NAMED_PROPERTY/);

    const shortMatrix = copyRow(layout.boxes[0]!);
    (shortMatrix.matrix as number[]).pop();
    expect(() => signatureWithRow(0, shortMatrix)).toThrow(/MATRIX_LENGTH/);
  });

  it('refuses a missing physical set rather than signing the base alone', () => {
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    const { boxes: _dropped, ...base } = layout;
    expect(() => cityLayoutAuthoritySignature(base as unknown as SkyriverAuthoritativeCityLayout))
      .toThrow(/BOXES_MISSING/);
  });

  it('refuses accessors and never calls one', () => {
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    let calls = 0;
    const countingRow = copyRow(layout.boxes[0]!);
    delete countingRow.minX;
    Object.defineProperty(countingRow, 'minX', {
      get() { calls += 1; return 0; },
      enumerable: true,
      configurable: true,
    });
    expect(() => signatureWithRow(0, countingRow)).toThrow(/ACCESSOR_FIELD/);

    const { boxes, ...base } = layout;
    const accessorLayout = { ...base, boxes };
    Object.defineProperty(accessorLayout, 'cell', {
      get() { calls += 1; return 1; },
      enumerable: true,
      configurable: true,
    });
    expect(() => cityLayoutAuthoritySignature(
      accessorLayout as unknown as SkyriverAuthoritativeCityLayout,
    )).toThrow(/ACCESSOR_FIELD/);

    const accessorBoxesLayout = { ...base };
    Object.defineProperty(accessorBoxesLayout, 'boxes', {
      get() { calls += 1; return layout.boxes; },
      enumerable: true,
      configurable: true,
    });
    expect(() => cityLayoutAuthoritySignature(
      accessorBoxesLayout as unknown as SkyriverAuthoritativeCityLayout,
    )).toThrow(/ACCESSOR_FIELD/);

    const accessorInMatrix = copyRow(layout.boxes[0]!);
    const matrix = accessorInMatrix.matrix as number[];
    const held = matrix[3]!;
    delete matrix[3];
    Object.defineProperty(matrix, '3', {
      get() { calls += 1; return held; },
      enumerable: true,
      configurable: true,
    });
    expect(() => signatureWithRow(0, accessorInMatrix)).toThrow(/ACCESSOR_PROPERTY/);

    expect(calls, 'no getter may be called').toBe(0);
  });

  it('refuses a matrix value the Float32 grid does not hold exactly', () => {
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    const row = copyRow(layout.boxes[0]!);
    (row.matrix as number[])[0] = 0.1234567890123;
    expect(() => signatureWithRow(0, row)).toThrow(/F32_NOT_EXACT/);

    const nonFinite = copyRow(layout.boxes[0]!);
    (nonFinite.matrix as number[])[0] = Number.POSITIVE_INFINITY;
    expect(() => signatureWithRow(0, nonFinite)).toThrow(/F32_NOT_FINITE/);

    const nonFiniteBound = copyRow(layout.boxes[0]!);
    nonFiniteBound.maxY = Number.NaN;
    expect(() => signatureWithRow(0, nonFiniteBound)).toThrow(/F64_NOT_FINITE/);

    const fractionalInt = copyRow(layout.boxes[0]!);
    fractionalInt.sourceIndex = 1.5;
    expect(() => signatureWithRow(0, fractionalInt)).toThrow(/INT_NOT_INTEGER/);
  });

  it('keeps the complete authority stable for the same seed', () => {
    // This check compares two reads in Node. The two snapshot generators check runtime equality.
    expect(layout.boxes.length, 'layout authority boxes count').toBeGreaterThan(0);
    const again = presentCityLayout(deriveCityLayout(CANONICAL_SEED));
    expect(cityLayoutAuthoritySignature(again)).toBe(baseSignature);
    expect(packPhysicalAuthorityBytes(again.boxes))
      .toStrictEqual(packPhysicalAuthorityBytes(layout.boxes));
  });
});
