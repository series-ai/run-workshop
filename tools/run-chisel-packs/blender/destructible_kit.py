"""BattleBit 80.lv Bone-Per-Fragment Destructible SkinnedMesh builder helper.

Each destructible structure compiles to:
  1. ONE SkinnedMesh GLB (`props/<id>.glb`, 1 draw call, 1 cull, Poly_Atlas_Mat)
     with `root` (joint 0) parenting 12..20 fragment bones (`frag_00`..`frag_NN`,
     joints 1..N) placed at each fragment's geometric centroid so collapsing a bone
     (scale -> 0) or detaching debris operates around its exact center of mass.
     Every vertex is rigid-weighted (1.0) to its single fragment bone.
  2. ONE sibling deterministic metadata JSON (`props/<id>.fragments.json`)
     matching game-factory's `FragmentedStructureDef` contract (`contracts/destructible.ts`).
"""

from __future__ import annotations

from contextlib import contextmanager
import json
from pathlib import Path
from typing import Iterable

import numpy as np

import polykit as pk

VALID_MATERIALS = frozenset(('stone', 'wood', 'timber', 'foliage'))
MIN_FRAGMENTS = 12
MAX_FRAGMENTS = 20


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

    @contextmanager
    def fragment(
        self,
        material: str,
        hp: float,
        *,
        supported_by: Iterable[int] = (),
        navmesh_region: str | None = None,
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
        primary_bones = mesh.joints[:, 0]

        for f in self._fragments:
            b_idx = f['boneIndex']
            b_name = f['boneName']
            mask = primary_bones == b_idx
            if not np.any(mask):
                raise ValueError(f'{self.asset_id}/{b_name}: no vertices weighted to boneIndex {b_idx}')
            pts = mesh.positions[mask]
            f_min = pts.min(axis=0)
            f_max = pts.max(axis=0)
            center = (f_min + f_max) * 0.5
            world_positions[b_name] = [round(float(c), 4) for c in center]
            entry = {
                'boneIndex': b_idx,
                'boneName': b_name,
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
