import * as THREE from 'three';
import { signPresentationCentreY } from './signPresentation';

interface SignAttributeRows {
  readonly name: string;
  readonly target: THREE.InstancedBufferAttribute;
  readonly source: THREE.TypedArray;
}

export function readSignDesignRows(texture: THREE.DataTexture, count: number): Float32Array {
  const image: unknown = texture.image;
  if (typeof image !== 'object' || image === null || !('data' in image)
    || !('width' in image) || !('height' in image) || !(image.data instanceof Float32Array)
    || image.width !== Math.max(count, 1) * 2 || image.height !== 1
    || image.data.length !== Math.max(count, 1) * 8) {
    throw new TypeError('SKYRIVER_SIGN_ORDER_TEXTURE');
  }
  return image.data;
}

/** Draw slots map to immutable canonical source IDs. */
export class SkyriverSignOrder {
  readonly sourceIds: Uint32Array;
  private readonly previous: Uint32Array;
  private readonly depth: Float64Array;
  private readonly attributes: readonly SignAttributeRows[];
  private readonly designSource: Float32Array;
  private readonly designTarget: Float32Array;
  private readonly centres: THREE.TypedArray;
  private readonly sizes: THREE.TypedArray;
  private readonly texture: THREE.DataTexture;
  private readonly compare = (a: number, b: number): number => this.depth[b]! - this.depth[a]! || a - b;
  private frames = 0;
  private changes = 0;
  private uploadBytes = 0;

  constructor(private readonly geometry: THREE.InstancedBufferGeometry,
    private readonly material: THREE.ShaderMaterial) {
    const count = geometry.instanceCount;
    const texture: unknown = material.uniforms.uSignDesign?.value;
    if (!(texture instanceof THREE.DataTexture)) throw new TypeError('SKYRIVER_SIGN_ORDER_TEXTURE');
    this.texture = texture;
    this.checkTextures();
    const rows: SignAttributeRows[] = [];
    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      if (attribute instanceof THREE.InterleavedBufferAttribute
        && attribute.data instanceof THREE.InstancedInterleavedBuffer) {
        throw new TypeError(`SKYRIVER_SIGN_ORDER_INTERLEAVED:${name}`);
      }
      if (!(attribute instanceof THREE.InstancedBufferAttribute)) continue;
      if (attribute.count !== count || attribute.meshPerAttribute !== 1) {
        throw new TypeError(`SKYRIVER_SIGN_ORDER_ATTRIBUTE:${name}`);
      }
      rows.push({ name, target: attribute, source: attribute.array.slice() });
      attribute.setUsage(THREE.DynamicDrawUsage);
    }
    const centres = rows.find(row => row.name === 'aCentre');
    const sizes = rows.find(row => row.name === 'aSize');
    const design = readSignDesignRows(texture, count);
    if (!centres || centres.target.itemSize !== 3 || !sizes || sizes.target.itemSize !== 2
    ) {
      throw new TypeError('SKYRIVER_SIGN_ORDER_LAYOUT');
    }
    this.centres = centres.source;
    this.sizes = sizes.source;
    this.attributes = rows;
    this.designSource = design.slice();
    this.designTarget = design;
    this.sourceIds = Uint32Array.from({ length: count }, (_, index) => index);
    this.previous = this.sourceIds.slice();
    this.depth = new Float64Array(count);
  }

  update(camera: THREE.Camera, timeS: number): void {
    this.checkTextures();
    let registered = 0;
    for (const name in this.geometry.attributes) {
      const attribute = this.geometry.getAttribute(name);
      if (attribute instanceof THREE.InterleavedBufferAttribute
        && attribute.data instanceof THREE.InstancedInterleavedBuffer) {
        throw new TypeError(`SKYRIVER_SIGN_ORDER_LAYOUT_CHANGED:${name}`);
      }
      if (!(attribute instanceof THREE.InstancedBufferAttribute)) continue;
      const row = this.attributes[registered++];
      if (!row || row.name !== name || row.target !== attribute
        || attribute.count !== this.sourceIds.length || attribute.meshPerAttribute !== 1) {
        throw new TypeError(`SKYRIVER_SIGN_ORDER_LAYOUT_CHANGED:${name}`);
      }
    }
    if (registered !== this.attributes.length || readSignDesignRows(this.texture, this.sourceIds.length) !== this.designTarget) {
      throw new TypeError('SKYRIVER_SIGN_ORDER_LAYOUT_CHANGED');
    }
    const view = camera.matrixWorldInverse.elements;
    for (let source = 0; source < this.sourceIds.length; source += 1) {
      const y = signPresentationCentreY(this.centres[source * 3 + 1]!, this.sizes[source * 2]!,
        this.sizes[source * 2 + 1]!, this.designSource[source * 8]!,
        this.designSource[source * 8 + 2]!, this.designSource[source * 8 + 3]!, timeS);
      const z = -(view[2]! * this.centres[source * 3]! + view[6]! * y
        + view[10]! * this.centres[source * 3 + 2]! + view[14]!);
      this.depth[source] = Math.floor(z / 0.02);
    }
    this.frames += 1;
    this.uploadBytes = 0;
    this.sourceIds.sort(this.compare);
    let changed = false;
    for (let slot = 0; slot < this.sourceIds.length; slot += 1) {
      if (this.sourceIds[slot] !== this.previous[slot]) { changed = true; break; }
    }
    if (!changed) return;
    this.previous.set(this.sourceIds);
    this.changes += 1;
    for (const row of this.attributes) {
      const target = row.target.array, size = row.target.itemSize;
      for (let slot = 0; slot < this.sourceIds.length; slot += 1) {
        const sourceOffset = this.sourceIds[slot]! * size, targetOffset = slot * size;
        for (let element = 0; element < size; element += 1) target[targetOffset + element] = row.source[sourceOffset + element]!;
      }
      row.target.clearUpdateRanges();
      row.target.addUpdateRange(0, target.length);
      row.target.needsUpdate = true;
      this.uploadBytes += target.byteLength;
    }
    for (let slot = 0; slot < this.sourceIds.length; slot += 1) {
      const sourceOffset = this.sourceIds[slot]! * 8;
      for (let element = 0; element < 8; element += 1) this.designTarget[slot * 8 + element] = this.designSource[sourceOffset + element]!;
    }
    this.texture.needsUpdate = true;
    this.uploadBytes += this.designTarget.byteLength;
  }

  evidence(): { readonly sourceIds: readonly number[]; readonly frames: number;
    readonly changes: number; readonly uploadBytes: number } {
    return { sourceIds: Array.from(this.sourceIds), frames: this.frames,
      changes: this.changes, uploadBytes: this.uploadBytes };
  }

  canonicalAttribute(name: string): THREE.TypedArray {
    const row = this.attributes.find(item => item.name === name);
    if (!row) throw new TypeError(`SKYRIVER_SIGN_ORDER_ATTRIBUTE:${name}`);
    const result = row.target.array.slice(), size = row.target.itemSize;
    for (let slot = 0; slot < this.sourceIds.length; slot += 1) {
      const targetOffset = this.sourceIds[slot]! * size;
      for (let element = 0; element < size; element += 1) result[targetOffset + element] = row.target.array[slot * size + element]!;
    }
    return result;
  }

  private checkTextures(): void {
    if (this.material.uniforms.uSignDesign?.value !== this.texture) {
      throw new TypeError('SKYRIVER_SIGN_ORDER_LAYOUT_CHANGED:uSignDesign');
    }
    const count = this.geometry.instanceCount;
    for (const name in this.material.uniforms) {
      const value: unknown = this.material.uniforms[name]!.value;
      if (!(value instanceof THREE.DataTexture)) continue;
      const image = value.image;
      const rows = count > 0 && ((image.height === 1 && image.width >= count && image.width % count === 0)
        || (image.width === 1 && image.height >= count && image.height % count === 0));
      if (rows && name !== 'uSignDesign') throw new TypeError(`SKYRIVER_SIGN_ORDER_UNREGISTERED_TEXTURE:${name}`);
    }
  }
}
