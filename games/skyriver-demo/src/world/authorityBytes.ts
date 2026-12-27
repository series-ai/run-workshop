/**
 * @file authorityBytes.ts — the physical authority, packed as bytes.
 *
 * Plan anchors (.plans/open-city.html): D2 "one full authoritative physical set"; W1 of the
 * cold-start audit (scratch/t2-physical-coldstart-audit.json).
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * The snapshot loader proves that the sealed city matches the running source. It does that by
 * hashing the layout the running code derives. The layout carries `boxes`: the full component set.
 * The generic city-graph codec is a deep object walker, so it expanded 21150 frozen rows and their
 * 16-value matrix arrays into about 360000 graph nodes and a 7.27 MB payload. Measured on seed
 * 424242 that cost 600 to 1200 ms on every cold start.
 *
 * The rows are not a general object graph. They are a fixed record: three integers, sixteen Float32
 * matrix values and six Float64 bounds. So they pack into a flat byte block with no nodes at all,
 * and the same SHA-256 covers the same bits. Measured on the same seed the pack and hash takes
 * about 6 ms.
 *
 * WHAT THE BYTES COVER
 * --------------------
 * Every field of every row, in array order, plus the row count. A changed row, a changed order, a
 * changed count, a single changed matrix bit and a single changed bound all change the bytes. The
 * sign of zero is kept, because the bytes hold the stored sign bit rather than a decimal reading.
 *
 * This module is a leaf on purpose. It must not reach the recipe or Three, so the authority
 * boundary cannot drag geometry generation into a verification path.
 */

/** Names this byte layout. A later layout cannot read as this one. */
export const SKYRIVER_PHYSICAL_AUTHORITY_TAG = 'skyriver.physical.authority/v1';

/** The integer fields, in packed order. */
export const SKYRIVER_AUTHORITY_INT_FIELDS = Object.freeze(['id', 'sourceKind', 'sourceIndex'] as const);

/** The bound fields, in packed order. */
export const SKYRIVER_AUTHORITY_BOUND_FIELDS = Object.freeze(
  ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ'] as const,
);

/** The uploaded affine matrix length. */
export const SKYRIVER_AUTHORITY_MATRIX_LENGTH = 16;

/** Bytes per row: 3 Int32, 16 Float32, 6 Float64. */
export const SKYRIVER_AUTHORITY_ROW_BYTES =
  SKYRIVER_AUTHORITY_INT_FIELDS.length * 4
  + SKYRIVER_AUTHORITY_MATRIX_LENGTH * 4
  + SKYRIVER_AUTHORITY_BOUND_FIELDS.length * 8;

/** Header bytes: tag length, tag, row count, row stride. */
export const SKYRIVER_AUTHORITY_HEADER_BYTES =
  4 + SKYRIVER_PHYSICAL_AUTHORITY_TAG.length + 4 + 4;

/** The exact field names a row may carry. An unknown name is refused, never dropped. */
const ROW_FIELDS: readonly string[] = Object.freeze([
  ...SKYRIVER_AUTHORITY_INT_FIELDS,
  'matrix',
  ...SKYRIVER_AUTHORITY_BOUND_FIELDS,
]);

function fail(code: string): never {
  throw new Error(code);
}

/**
 * Reads one own data property.
 *
 * An accessor is refused and never called: a getter could return a different value to the one the
 * renderer uploaded, so a signature taken through it would prove nothing.
 */
function ownDataValue(host: object, key: string, code: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(host, key);
  if (descriptor === undefined) fail(`${code}_MISSING_FIELD:${key}`);
  if (descriptor.get !== undefined || descriptor.set !== undefined || !('value' in descriptor)) {
    fail(`${code}_ACCESSOR_FIELD:${key}`);
  }
  return descriptor.value;
}

/**
 * Checks that a value is a plain array of own index properties only.
 *
 * A named property on an array is refused. The pack walks indices, so a named property would be
 * left out of the bytes without a word, and the signature would miss it.
 */
function assertIndexOnlyArray(value: unknown, code: string): readonly unknown[] {
  if (!Array.isArray(value)) fail(`${code}_NOT_ARRAY`);
  if (Object.getPrototypeOf(value) !== Array.prototype) fail(`${code}_PROTOTYPE`);
  const length = value.length;
  if (!Number.isSafeInteger(length) || length < 0) fail(`${code}_LENGTH`);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') fail(`${code}_SYMBOL_PROPERTY`);
    if (key === 'length') continue;
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= length || String(index) !== key) {
      fail(`${code}_NAMED_PROPERTY:${key}`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor === undefined
      || descriptor.get !== undefined || descriptor.set !== undefined || !('value' in descriptor)) {
      fail(`${code}_ACCESSOR_PROPERTY:${key}`);
    }
  }
  return value;
}

/** An integer field must be an exact Int32. */
function assertInt32(value: unknown, code: string, where: string): number {
  if (typeof value !== 'number') fail(`${code}_INT_TYPE:${where}`);
  if (!Number.isInteger(value)) fail(`${code}_INT_NOT_INTEGER:${where}`);
  if (Object.is(value, -0)) fail(`${code}_INT_NEGATIVE_ZERO:${where}`);
  if (value < -0x80000000 || value > 0x7fffffff) fail(`${code}_INT_RANGE:${where}`);
  return value;
}

/** A matrix value must be a finite number the Float32 grid holds exactly. */
function assertFloat32(value: unknown, code: string, where: string): number {
  if (typeof value !== 'number') fail(`${code}_F32_TYPE:${where}`);
  if (!Number.isFinite(value)) fail(`${code}_F32_NOT_FINITE:${where}`);
  if (Math.fround(value) !== value) fail(`${code}_F32_NOT_EXACT:${where}`);
  return value;
}

/** A bound must be a finite number. */
function assertFloat64(value: unknown, code: string, where: string): number {
  if (typeof value !== 'number') fail(`${code}_F64_TYPE:${where}`);
  if (!Number.isFinite(value)) fail(`${code}_F64_NOT_FINITE:${where}`);
  return value;
}

function assertPlainRow(row: unknown, index: number, code: string): object {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) fail(`${code}_ROW_TYPE:${index}`);
  const proto = Object.getPrototypeOf(row);
  if (proto !== Object.prototype && proto !== null) fail(`${code}_ROW_PROTOTYPE:${index}`);
  const keys = Reflect.ownKeys(row);
  for (const key of keys) {
    if (typeof key !== 'string') fail(`${code}_ROW_SYMBOL_FIELD:${index}`);
    if (!ROW_FIELDS.includes(key)) fail(`${code}_ROW_UNKNOWN_FIELD:${index}:${key}`);
  }
  if (keys.length !== ROW_FIELDS.length) fail(`${code}_ROW_FIELD_COUNT:${index}:${keys.length}`);
  return row;
}

const TAG_CODE = 'SKYRIVER_AUTHORITY';

const packedBytesCache = new WeakMap<readonly UnpackedPhysicalAuthorityRow[], Uint8Array>();

/**
 * Packs the physical authority into bytes.
 *
 * Little-endian throughout, through one DataView, so the bytes do not depend on the host. The rows
 * are written in array order after the count, so order and count are both covered.
 */
export function packPhysicalAuthorityBytes(boxes: unknown): Uint8Array {
  if (Array.isArray(boxes)) {
    const cached = packedBytesCache.get(boxes as readonly UnpackedPhysicalAuthorityRow[]);
    if (cached !== undefined) return cached.slice();
  }
  const rows = assertIndexOnlyArray(boxes, TAG_CODE);
  const total = SKYRIVER_AUTHORITY_HEADER_BYTES + rows.length * SKYRIVER_AUTHORITY_ROW_BYTES;
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let offset = 0;
  view.setUint32(offset, SKYRIVER_PHYSICAL_AUTHORITY_TAG.length, true);
  offset += 4;
  for (let i = 0; i < SKYRIVER_PHYSICAL_AUTHORITY_TAG.length; i += 1) {
    const code = SKYRIVER_PHYSICAL_AUTHORITY_TAG.charCodeAt(i);
    if (code > 0x7f) fail(`${TAG_CODE}_TAG_NOT_ASCII`);
    view.setUint8(offset, code);
    offset += 1;
  }
  view.setUint32(offset, rows.length, true);
  offset += 4;
  view.setUint32(offset, SKYRIVER_AUTHORITY_ROW_BYTES, true);
  offset += 4;

  for (let index = 0; index < rows.length; index += 1) {
    const row = assertPlainRow(rows[index], index, TAG_CODE);

    for (const field of SKYRIVER_AUTHORITY_INT_FIELDS) {
      const value = assertInt32(ownDataValue(row, field, TAG_CODE), TAG_CODE, `${index}.${field}`);
      view.setInt32(offset, value, true);
      offset += 4;
    }

    const matrix = assertIndexOnlyArray(
      ownDataValue(row, 'matrix', TAG_CODE), `${TAG_CODE}_MATRIX`,
    );
    if (matrix.length !== SKYRIVER_AUTHORITY_MATRIX_LENGTH) {
      fail(`${TAG_CODE}_MATRIX_LENGTH:${index}:${matrix.length}`);
    }
    for (let k = 0; k < SKYRIVER_AUTHORITY_MATRIX_LENGTH; k += 1) {
      // setFloat32 stores the sign bit, so a negative zero stays a negative zero.
      view.setFloat32(offset, assertFloat32(matrix[k], TAG_CODE, `${index}.matrix[${k}]`), true);
      offset += 4;
    }

    for (const field of SKYRIVER_AUTHORITY_BOUND_FIELDS) {
      const value = assertFloat64(ownDataValue(row, field, TAG_CODE), TAG_CODE, `${index}.${field}`);
      view.setFloat64(offset, value, true);
      offset += 8;
    }
  }

  if (offset !== total) fail(`${TAG_CODE}_PACK_LENGTH:${offset}:${total}`);
  return bytes;
}

/** Plain unpacked row shape matching SkyriverSolidComponent without importing solidQuery. */
export interface UnpackedPhysicalAuthorityRow {
  readonly id: number;
  readonly sourceKind: 0 | 1;
  readonly sourceIndex: number;
  readonly matrix: readonly number[];
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Inverse of `packPhysicalAuthorityBytes`: validates the header, stride, length, and every row's
 * finite values, returning the exact frozen component rows in array order.
 */
export function unpackPhysicalAuthorityBytes(bytes: Uint8Array): readonly UnpackedPhysicalAuthorityRow[] {
  if (!(bytes instanceof Uint8Array)) fail(`${TAG_CODE}_UNPACK_TYPE`);
  if (bytes.byteLength < SKYRIVER_AUTHORITY_HEADER_BYTES) fail(`${TAG_CODE}_UNPACK_HEADER_SHORT`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let offset = 0;
  const tagLen = view.getUint32(offset, true);
  offset += 4;
  if (tagLen !== SKYRIVER_PHYSICAL_AUTHORITY_TAG.length) fail(`${TAG_CODE}_UNPACK_TAG_LEN:${tagLen}`);
  for (let i = 0; i < tagLen; i += 1) {
    if (view.getUint8(offset) !== SKYRIVER_PHYSICAL_AUTHORITY_TAG.charCodeAt(i)) {
      fail(`${TAG_CODE}_UNPACK_TAG_MISMATCH:${i}`);
    }
    offset += 1;
  }
  const count = view.getUint32(offset, true);
  offset += 4;
  const stride = view.getUint32(offset, true);
  offset += 4;
  if (stride !== SKYRIVER_AUTHORITY_ROW_BYTES) fail(`${TAG_CODE}_UNPACK_STRIDE:${stride}`);
  const expectedLength = SKYRIVER_AUTHORITY_HEADER_BYTES + count * SKYRIVER_AUTHORITY_ROW_BYTES;
  if (bytes.byteLength !== expectedLength) fail(`${TAG_CODE}_UNPACK_LENGTH:${bytes.byteLength}:${expectedLength}`);

  const rows = new Array<UnpackedPhysicalAuthorityRow>(count);
  for (let index = 0; index < count; index += 1) {
    const id = view.getInt32(offset, true);
    const sourceKindRaw = view.getInt32(offset + 4, true);
    const sourceIndex = view.getInt32(offset + 8, true);
    offset += 12;
    if (sourceKindRaw !== 0 && sourceKindRaw !== 1) fail(`${TAG_CODE}_UNPACK_KIND:${index}:${sourceKindRaw}`);

    const matrix = new Array<number>(SKYRIVER_AUTHORITY_MATRIX_LENGTH);
    for (let k = 0; k < SKYRIVER_AUTHORITY_MATRIX_LENGTH; k += 1) {
      const value = view.getFloat32(offset, true);
      if (!Number.isFinite(value)) fail(`${TAG_CODE}_UNPACK_MATRIX:${index}:${k}`);
      matrix[k] = value;
      offset += 4;
    }

    const minX = view.getFloat64(offset, true);
    const maxX = view.getFloat64(offset + 8, true);
    const minY = view.getFloat64(offset + 16, true);
    const maxY = view.getFloat64(offset + 24, true);
    const minZ = view.getFloat64(offset + 32, true);
    const maxZ = view.getFloat64(offset + 40, true);
    offset += 48;
    if (
      !Number.isFinite(minX) || !Number.isFinite(maxX)
      || !Number.isFinite(minY) || !Number.isFinite(maxY)
      || !Number.isFinite(minZ) || !Number.isFinite(maxZ)
    ) {
      fail(`${TAG_CODE}_UNPACK_BOUNDS:${index}`);
    }

    rows[index] = Object.freeze({
      id,
      sourceKind: sourceKindRaw,
      sourceIndex,
      matrix: Object.freeze(matrix),
      minX,
      maxX,
      minY,
      maxY,
      minZ,
      maxZ,
    });
  }

  const frozenRows = Object.freeze(rows);
  packedBytesCache.set(frozenRows, bytes.slice());
  return frozenRows;
}
