import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Quat, Vec3 } from '../sim/math';

const BATCH_CELL_SIZE = 4.0;
const MAX_BATCH_MEMBERS = 32;
const MAX_ADD_REBUILDS_PER_FRAME = 4;
const noRaycast = () => null;

const TMP_POS = new THREE.Vector3();
const TMP_QUAT = new THREE.Quaternion();
const TMP_SCALE = new THREE.Vector3(1, 1, 1);
const TMP_MAT = new THREE.Matrix4();

export interface BatchMemberInput {
  readonly id: string;
  readonly geometry: THREE.BufferGeometry;
  readonly position: Vec3;
  readonly rotation: Quat;
  readonly castShadow: boolean;
}

interface BatchGroup {
  readonly key: string;
  readonly cellPrefix: string;
  readonly castShadow: boolean;
  readonly members: Map<string, BatchMemberInput>;
  readonly builtMembers: Set<string>;
  readonly mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry | null;
  dirtyRemoval: boolean;
  dirtyAddition: boolean;
}

function cellPrefixFor(position: Vec3, castShadow: boolean): string {
  const ix = Math.floor(position[0] / BATCH_CELL_SIZE);
  const iz = Math.floor(position[2] / BATCH_CELL_SIZE);
  return `${castShadow ? 'S' : 'N'}:${ix}:${iz}`;
}

function bakeGeometry(member: BatchMemberInput): THREE.BufferGeometry {
  const clone = member.geometry.clone();
  TMP_POS.set(member.position[0], member.position[1], member.position[2]);
  TMP_QUAT.set(member.rotation[0], member.rotation[1], member.rotation[2], member.rotation[3]);
  TMP_MAT.compose(TMP_POS, TMP_QUAT, TMP_SCALE);
  clone.applyMatrix4(TMP_MAT);
  return clone;
}

/**
 * Spatial geometry batcher for settled cold crate pieces.
 * Groups up to 32 stationary pieces per spatial cell and shadow policy into one merged
 * BufferGeometry using the shared crate-piece material. Removals/invalidations rebuild
 * immediately before draw so stale geometry never renders; new additions are budgeted per frame.
 */
export class CratePieceBatcher {
  private readonly root: THREE.Group;
  private readonly sharedMaterial: THREE.MeshToonMaterial;
  private readonly groups = new Map<string, BatchGroup>();
  private readonly memberToGroup = new Map<string, BatchGroup>();
  private nextGroupId = 0;
  private disposed = false;

  constructor(root: THREE.Group, sharedMaterial: THREE.MeshToonMaterial) {
    this.root = root;
    this.sharedMaterial = sharedMaterial;
  }

  has(id: string): boolean {
    return this.memberToGroup.has(id);
  }

  /** True if and only if `id` is currently baked into a live, visible merged batch geometry. */
  isDrawnByBatch(id: string): boolean {
    const group = this.memberToGroup.get(id);
    return group !== undefined && group.builtMembers.has(id);
  }

  /**
   * Queues a stationary cold piece for spatial merging.
   * Returns true iff the piece is already baked into a live merged batch mesh (so its
   * individual mesh should be hidden); returns false while deferred or unbuilt.
   */
  add(member: BatchMemberInput): boolean {
    if (this.disposed) return false;
    const existing = this.memberToGroup.get(member.id);
    if (existing) {
      return existing.builtMembers.has(member.id);
    }

    const prefix = cellPrefixFor(member.position, member.castShadow);
    let target: BatchGroup | undefined;
    for (const group of this.groups.values()) {
      if (group.cellPrefix === prefix && group.members.size < MAX_BATCH_MEMBERS) {
        target = group;
        break;
      }
    }
    if (!target) {
      const key = `${prefix}#${this.nextGroupId++}`;
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.sharedMaterial);
      mesh.name = `crate-piece-batch-${key}`;
      mesh.castShadow = member.castShadow;
      mesh.receiveShadow = true;
      mesh.raycast = noRaycast;
      mesh.visible = false;
      this.root.add(mesh);
      target = {
        key,
        cellPrefix: prefix,
        castShadow: member.castShadow,
        members: new Map(),
        builtMembers: new Set(),
        mesh,
        geometry: null,
        dirtyRemoval: false,
        dirtyAddition: true,
      };
      this.groups.set(key, target);
    }

    target.members.set(member.id, member);
    target.dirtyAddition = true;
    this.memberToGroup.set(member.id, target);
    return false;
  }

  /** Immediately unregisters a piece and marks its group for synchronous removal rebuild. */
  remove(id: string): boolean {
    const group = this.memberToGroup.get(id);
    if (!group) return false;
    this.memberToGroup.delete(id);
    group.members.delete(id);
    group.builtMembers.delete(id);
    group.dirtyRemoval = true;
    return true;
  }

  /**
   * Rebuilds all groups with pending removals immediately (never leaving stale members drawn),
   * and up to `MAX_ADD_REBUILDS_PER_FRAME` groups with pending additions (deferring churn).
   * Returns IDs of all members whose merged batch is now live and visible.
   */
  flush(onMembersHidden?: (ids: Iterable<string>) => void): void {
    if (this.disposed) return;

    // Pass 1: flush all removals synchronously before draw.
    for (const [key, group] of this.groups) {
      if (!group.dirtyRemoval) continue;
      if (group.members.size === 0) {
        this.disposeGroup(group);
        this.groups.delete(key);
      } else {
        this.rebuildGroup(group);
        onMembersHidden?.(group.members.keys());
      }
    }

    // Pass 2: flush budgeted additions.
    let addRebuilds = 0;
    for (const group of this.groups.values()) {
      if (!group.dirtyAddition) continue;
      if (addRebuilds >= MAX_ADD_REBUILDS_PER_FRAME) break;
      this.rebuildGroup(group);
      onMembersHidden?.(group.members.keys());
      addRebuilds += 1;
    }
  }

  private rebuildGroup(group: BatchGroup): void {
    const baked: THREE.BufferGeometry[] = [];
    for (const member of group.members.values()) {
      baked.push(bakeGeometry(member));
    }
    const merged = mergeGeometries(baked, false);
    for (const geometry of baked) geometry.dispose();
    if (!merged) throw new Error(`WRECK_YARD_CRATE_BATCH_MERGE_FAILED:${group.key}`);
    merged.computeBoundingSphere();

    const prev = group.geometry ?? group.mesh.geometry;
    group.geometry = merged;
    group.mesh.geometry = merged;
    group.mesh.visible = true;
    group.dirtyRemoval = false;
    group.dirtyAddition = false;
    group.builtMembers.clear();
    for (const id of group.members.keys()) group.builtMembers.add(id);
    prev.dispose();
  }

  private disposeGroup(group: BatchGroup): void {
    group.mesh.removeFromParent();
    const geometry = group.geometry ?? group.mesh.geometry;
    geometry.dispose();
    group.geometry = null;
    group.members.clear();
    group.builtMembers.clear();
  }

  get groupCount(): number {
    return this.groups.size;
  }

  get batchedMemberCount(): number {
    return this.memberToGroup.size;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const group of this.groups.values()) this.disposeGroup(group);
    this.groups.clear();
    this.memberToGroup.clear();
  }
}
