"""BattleBit 80.lv Bone-Per-Fragment Destructible SkinnedMesh builder helper.

Each destructible structure compiles to:
  1. ONE SkinnedMesh GLB (`props/<id>.glb`, 1 draw call, 1 cull, Poly_Atlas_Mat)
     with `root` (joint 0) parenting 12..20 fragment bones (`frag_00`..`frag_NN`,
     joints 1..N) placed at each fragment's authored pivot (e.g., door hinge or
     structural bearing point) or vertex-weighted geometric centroid so collapsing
     a bone (scale -> 0), rotating a hinged shutter/door, or detaching debris
     operates around a physically meaningful point.
     Every vertex is rigid-weighted (1.0) to its single fragment bone.
  2. ONE sibling deterministic metadata JSON (`props/<id>.fragments.json`)
     matching game-factory's `FragmentedStructureDef` contract (`contracts/destructible.ts`).
"""

from __future__ import annotations

from contextlib import contextmanager
import json
import math
from pathlib import Path
from typing import Iterable

import numpy as np

import polykit as pk

VALID_MATERIALS = frozenset(('stone', 'wood', 'timber', 'foliage', 'metal', 'glass'))
MIN_FRAGMENTS = 12
MAX_FRAGMENTS = 20
MAX_SUPPORT_GAP_M = 0.08


def _aabb_gap_m(a_min, a_max, b_min, b_max) -> float:
    """Euclidean distance between two axis-aligned bounding boxes (0.0 if touching/overlapping)."""
    sq = 0.0
    for k in range(3):
        if a_max[k] < b_min[k]:
            d = float(b_min[k] - a_max[k])
            sq += d * d
        elif b_max[k] < a_min[k]:
            d = float(a_min[k] - b_max[k])
            sq += d * d
    return math.sqrt(sq)


def _point_to_tris_min_sq(points: np.ndarray, tri_v0: np.ndarray, tri_v1: np.ndarray, tri_v2: np.ndarray) -> float:
    """Exact minimum squared Euclidean distance from 3D points to 3D triangles (Ericson §5.1.5 Voronoi test)."""
    ab = tri_v1 - tri_v0
    ac = tri_v2 - tri_v0
    min_sq = float('inf')
    for p in points:
        ap = p[None, :] - tri_v0
        d1 = np.einsum('ij,ij->i', ab, ap)
        d2 = np.einsum('ij,ij->i', ac, ap)

        bp = p[None, :] - tri_v1
        d3 = np.einsum('ij,ij->i', ab, bp)
        d4 = np.einsum('ij,ij->i', ac, bp)

        cp = p[None, :] - tri_v2
        d5 = np.einsum('ij,ij->i', ab, cp)
        d6 = np.einsum('ij,ij->i', ac, cp)

        vc = d1 * d4 - d3 * d2
        vb = d5 * d2 - d1 * d6
        va = d3 * d6 - d5 * d4

        # Start with interior face projection (Voronoi region ABC); denom has units m^4 so use scale-aware threshold
        denom = va + vb + vc
        edge_scale = np.maximum(np.einsum('ij,ij->i', ab, ab) * np.einsum('ij,ij->i', ac, ac), 1e-30)
        safe_denom = np.where(np.abs(denom) > 1e-12 * edge_scale, denom, 1.0)
        v_face = vb / safe_denom
        w_face = vc / safe_denom
        closest = tri_v0 + ab * v_face[:, None] + ac * w_face[:, None]

        # Region BC edge
        m_bc = (va <= 0.0) & ((d4 - d3) >= 0.0) & ((d5 - d6) >= 0.0)
        if np.any(m_bc):
            bc_den = (d4 - d3) + (d5 - d6)
            w_bc = np.where(bc_den > 1e-12, (d4 - d3) / np.where(bc_den > 1e-12, bc_den, 1.0), 0.0)
            closest = np.where(m_bc[:, None], tri_v1 + (tri_v2 - tri_v1) * w_bc[:, None], closest)

        # Region AC edge
        m_ac = (vb <= 0.0) & (d2 >= 0.0) & (d6 <= 0.0)
        if np.any(m_ac):
            ac_den = d2 - d6
            w_ac = np.where(ac_den > 1e-12, d2 / np.where(ac_den > 1e-12, ac_den, 1.0), 0.0)
            closest = np.where(m_ac[:, None], tri_v0 + ac * w_ac[:, None], closest)

        # Region AB edge
        m_ab = (vc <= 0.0) & (d1 >= 0.0) & (d3 <= 0.0)
        if np.any(m_ab):
            ab_den = d1 - d3
            v_ab = np.where(ab_den > 1e-12, d1 / np.where(ab_den > 1e-12, ab_den, 1.0), 0.0)
            closest = np.where(m_ab[:, None], tri_v0 + ab * v_ab[:, None], closest)

        # Vertex regions A, B, C (applied last so vertex regions win cleanly)
        m_c = (d6 >= 0.0) & (d5 <= d6)
        if np.any(m_c):
            closest = np.where(m_c[:, None], tri_v2, closest)
        m_b = (d3 >= 0.0) & (d4 <= d3)
        if np.any(m_b):
            closest = np.where(m_b[:, None], tri_v1, closest)
        m_a = (d1 <= 0.0) & (d2 <= 0.0)
        if np.any(m_a):
            closest = np.where(m_a[:, None], tri_v0, closest)

        diff = p[None, :] - closest
        sq = float(np.einsum('ij,ij->i', diff, diff).min())
        if sq < min_sq:
            min_sq = sq
            if min_sq <= 1e-8:
                return 0.0
    return min_sq


def _mesh_gap_m(pts_a: np.ndarray, tris_a: tuple, pts_b: np.ndarray, tris_b: tuple) -> float:
    """Symmetric minimum Euclidean surface distance between two fragment triangle meshes."""
    sq_ab = _point_to_tris_min_sq(pts_a, *tris_b)
    if sq_ab <= 1e-8:
        return 0.0
    sq_ba = _point_to_tris_min_sq(pts_b, *tris_a)
    return math.sqrt(min(sq_ab, sq_ba))


class DestructibleBuilder:
    """Author a single-draw-call BattleBit-style fragmented SkinnedMesh + metadata JSON."""

    def __init__(self, asset_id: str, pack: str = 'medieval'):
        if not asset_id.startswith('dest_'):
            raise ValueError(f'Destructible asset id must start with "dest_", got "{asset_id}".')
        self.asset_id = asset_id
        self.pack = pack
        self.part = pk.Part(asset_id)
        self._fragments: list[dict] = []

    def next_bone_index(self) -> int:
        return len(self._fragments) + 1

    def set_supports(self, bone_index: int, supported_by: Iterable[int]) -> None:
        """Assign or replace a fragment's `supportedBy` list after emission (order-independent)."""
        if bone_index < 1 or bone_index > len(self._fragments):
            raise ValueError(f'{self.asset_id}: unknown boneIndex {bone_index}')
        sup_list = sorted({int(s) for s in supported_by})
        for s in sup_list:
            if s < 1 or s == bone_index:
                raise ValueError(f'{self.asset_id}/frag_{bone_index - 1:02d}: invalid supported_by {s}')
        self._fragments[bone_index - 1]['supportedBy'] = sup_list

    @contextmanager
    def fragment(
        self,
        material: str,
        hp: float,
        *,
        supported_by: Iterable[int] = (),
        navmesh_region: str | None = None,
        pivot: tuple[float, float, float] | None = None,
    ):
        """Author geometry for one rigid fragment bone; yields its 1-based boneIndex."""
        if material not in VALID_MATERIALS:
            raise ValueError(f'{self.asset_id}: invalid fragment material "{material}"')
        if hp <= 0:
            raise ValueError(f'{self.asset_id}: fragment hp must be positive, got {hp}')
        frag_ordinal = len(self._fragments)
        bone_index = frag_ordinal + 1
        bone_name = f'frag_{frag_ordinal:02d}'
        sup_list = sorted({int(s) for s in supported_by})
        for s in sup_list:
            if s < 1 or s == bone_index:
                raise ValueError(f'{self.asset_id}/{bone_name}: invalid supported_by boneIndex {s}')

        meta = {
            'boneIndex': bone_index,
            'boneName': bone_name,
            'hp': float(hp),
            'material': material,
            'supportedBy': sup_list,
            'authoredPivot': tuple(float(v) for v in pivot) if pivot is not None else None,
        }
        if navmesh_region:
            meta['navmeshRegionId'] = str(navmesh_region)
        self._fragments.append(meta)

        before_faces = len(self.part.faces)
        with self.part.skinned(pk.rigid(**{bone_name: 1.0})):
            yield bone_index
        if len(self.part.faces) <= before_faces:
            raise ValueError(f'{self.asset_id}/{bone_name}: fragment emitted zero faces')

    def _validate_graph(self) -> None:
        count = len(self._fragments)
        if not (MIN_FRAGMENTS <= count <= MAX_FRAGMENTS):
            raise ValueError(
                f'{self.asset_id}: destructible must have {MIN_FRAGMENTS}..{MAX_FRAGMENTS} fragments, got {count}.'
            )
        by_idx = {f['boneIndex']: f for f in self._fragments}
        anchors = 0
        for f in self._fragments:
            if not f['supportedBy']:
                anchors += 1
            for s in f['supportedBy']:
                if s not in by_idx:
                    raise ValueError(f'{self.asset_id}/{f["boneName"]}: unknown support boneIndex {s}')
        if anchors == 0:
            raise ValueError(f'{self.asset_id}: at least one fragment must be ground-anchored (supportedBy=[])')

        state: dict[int, int] = {}

        def visit(idx: int) -> None:
            st = state.get(idx, 0)
            if st == 1:
                raise ValueError(f'{self.asset_id}: cycle detected in supportedBy graph at boneIndex {idx}')
            if st == 2:
                return
            state[idx] = 1
            for s in by_idx[idx]['supportedBy']:
                visit(s)
            state[idx] = 2

        for idx in by_idx:
            visit(idx)

    def build(self, world_dir: Path, label: str) -> dict:
        """Compile GLB + sibling .fragments.json and return its catalog worldPropEntry."""
        self._validate_graph()

        joints = ['root'] + [f['boneName'] for f in self._fragments]
        parents = {'root': None, **{f['boneName']: 'root' for f in self._fragments}}
        solver = pk.PropWeightSolver(joints, default_bone='frag_00')
        mesh = self.part.to_mesh(solver=solver)

        # Ground min.y to 0.0 and center X/Z cleanly (rule M4)
        low, high = mesh.positions.min(axis=0), mesh.positions.max(axis=0)
        shift = np.array([-(low[0] + high[0]) / 2.0, -low[1], -(low[2] + high[2]) / 2.0], dtype=np.float64)
        mesh.positions += shift

        world_positions: dict[str, list[float]] = {'root': [0.0, 0.0, 0.0]}
        frag_defs: list[dict] = []
        bounds_by_idx: dict[int, tuple[np.ndarray, np.ndarray]] = {}
        pts_by_idx: dict[int, np.ndarray] = {}
        tris_by_idx: dict[int, tuple[np.ndarray, np.ndarray, np.ndarray]] = {}
        primary_bones = mesh.joints[:, 0]
        tri_indices = mesh.indices.reshape(-1, 3)
        tri_bones = primary_bones[tri_indices[:, 0]]

        for f in self._fragments:
            b_idx = f['boneIndex']
            b_name = f['boneName']
            mask = primary_bones == b_idx
            if not np.any(mask):
                raise ValueError(f'{self.asset_id}/{b_name}: no vertices weighted to boneIndex {b_idx}')
            pts = mesh.positions[mask]
            f_min = pts.min(axis=0)
            f_max = pts.max(axis=0)
            bounds_by_idx[b_idx] = (f_min, f_max)
            pts_by_idx[b_idx] = pts
            t_idx = tri_indices[tri_bones == b_idx]
            tris_by_idx[b_idx] = (
                mesh.positions[t_idx[:, 0]],
                mesh.positions[t_idx[:, 1]],
                mesh.positions[t_idx[:, 2]],
            )

            if f['authoredPivot'] is not None:
                piv = np.array(f['authoredPivot'], dtype=np.float64) + shift
            else:
                # Vertex-weighted geometric centroid (stays inside solid mass better than AABB midpoint)
                piv = pts.mean(axis=0)
            piv_list = [round(float(c), 4) for c in piv]
            world_positions[b_name] = piv_list
            entry = {
                'boneIndex': b_idx,
                'boneName': b_name,
                'pivot': piv_list,
                'aabb': {
                    'min': [round(float(v), 4) for v in f_min],
                    'max': [round(float(v), 4) for v in f_max],
                },
                'hp': f['hp'],
                'material': f['material'],
                'supportedBy': list(f['supportedBy']),
            }
            if 'navmeshRegionId' in f:
                entry['navmeshRegionId'] = f['navmeshRegionId']
            frag_defs.append(entry)

        # Verify every declared structural support physically contacts its fragment
        # (AABB pre-filter + exact mesh point-cloud proximity check <= MAX_SUPPORT_GAP_M).
        for f in frag_defs:
            a_min, a_max = bounds_by_idx[f['boneIndex']]
            a_pts = pts_by_idx[f['boneIndex']]
            for sup in f['supportedBy']:
                b_min, b_max = bounds_by_idx[sup]
                box_gap = _aabb_gap_m(a_min, a_max, b_min, b_max)
                if box_gap > MAX_SUPPORT_GAP_M:
                    raise ValueError(
                        f'{self.asset_id}/{f["boneName"]}: support boneIndex {sup} AABB is {box_gap:.3f} m away '
                        f'(max allowed {MAX_SUPPORT_GAP_M:.3f} m).'
                    )
                mesh_gap = _mesh_gap_m(a_pts, tris_by_idx[f['boneIndex']], pts_by_idx[sup], tris_by_idx[sup])
                if mesh_gap > MAX_SUPPORT_GAP_M:
                    raise ValueError(
                        f'{self.asset_id}/{f["boneName"]}: support boneIndex {sup} mesh geometry is {mesh_gap:.3f} m away '
                        f'(max allowed {MAX_SUPPORT_GAP_M:.3f} m) — supports must physically touch.'
                    )

        contract = {
            'joints': joints,
            'parents': parents,
            'worldPositions': world_positions,
        }

        rel_glb = f'props/{self.asset_id}.glb'
        rel_meta = f'props/{self.asset_id}.fragments.json'
        size = pk.write_prop_glb(world_dir / rel_glb, mesh, self.pack, contract=contract, animations=None)

        bounds = mesh.bounds()
        meta_doc = {
            'version': 1,
            'id': self.asset_id,
            'pack': self.pack,
            'glbPath': rel_glb,
            'rootBone': 'root',
            'bounds': bounds,
            'fragmentCount': len(frag_defs),
            'fragments': frag_defs,
        }
        meta_path = world_dir / rel_meta
        meta_path.parent.mkdir(parents=True, exist_ok=True)
        meta_path.write_text(json.dumps(meta_doc, indent=2) + '\n', encoding='utf-8')

        return pk.prop_entry(
            mesh,
            self.pack,
            label,
            rel_glb,
            size,
            is_destructible=True,
            fragment_count=len(frag_defs),
            fragments_metadata_path=rel_meta,
        )


def build_destructible_prop(pack: str, world_dir: Path, builder_fn, label: str) -> dict:
    """Invoke a `dest_*(db: DestructibleBuilder)` builder and export its GLB + metadata JSON."""
    db = DestructibleBuilder(builder_fn.__name__, pack=pack)
    builder_fn(db)
    return db.build(world_dir, label)
