"""Append original CC0 club garments with Blender 5.1 and auto-execution disabled.

Pass --source, --output, and --evidence after Blender's -- separator.
The source GLB stays unchanged. Only four new mesh nodes enter the output.
"""

import argparse
import copy
import hashlib
import json
import math
from pathlib import Path
import struct
import sys
import tempfile

import bpy
import bmesh
from mathutils import Vector
from mathutils.kdtree import KDTree


NAMES = (
    'Club_Circuit_Outfit', 'Club_Circuit_Trim',
    'Club_LowOrbit_Outfit', 'Club_LowOrbit_Trim',
)
BASE = {
    'sha256': 'ec96ec501309142b97ddb66605414c9a6ca7c5aa24d4d44e4a4ceedfe8680c1b',
    'binaryBytes': 5065576,
    'counts': {'nodes': 60, 'meshes': 6, 'accessors': 4948, 'bufferViews': 4949, 'materials': 5},
    'rigNode': 59,
    'rigChildren': [53, 54, 55, 56, 57, 58, 52],
}


def read_glb(path):
    raw = path.read_bytes()
    if struct.unpack_from('<III', raw) != (0x46546C67, 2, len(raw)):
        raise ValueError('Invalid GLB header.')
    size, kind = struct.unpack_from('<II', raw, 12)
    if kind != 0x4E4F534A:
        raise ValueError('The GLB JSON chunk is missing.')
    length, kind = struct.unpack_from('<II', raw, 20 + size)
    if kind != 0x004E4942 or 28 + size + length != len(raw):
        raise ValueError('Expected one GLB binary chunk.')
    return json.loads(raw[20:20 + size]), raw[28 + size:]


def encode_glb(document, binary):
    document['buffers'][0]['byteLength'] = len(binary)
    payload = binary + bytes((-len(binary)) % 4)
    header = json.dumps(document, separators=(',', ':')).encode()
    header += b' ' * ((-len(header)) % 4)
    length = 12 + 8 + len(header) + 8 + len(payload)
    return (struct.pack('<III', 0x46546C67, 2, length)
            + struct.pack('<II', len(header), 0x4E4F534A) + header
            + struct.pack('<II', len(payload), 0x004E4942) + payload)


def recover_base(document, binary):
    base = copy.deepcopy(document)
    if len(base['nodes']) != BASE['counts']['nodes']:
        owned = base['nodes'][BASE['counts']['nodes']:]
        if len(owned) != 4 or {node.get('name') for node in owned} != set(NAMES):
            raise ValueError('Expected the approved base or its four club garment nodes.')
    for key, count in BASE['counts'].items():
        if len(base[key]) < count:
            raise ValueError(f'The approved {key} prefix is missing.')
        base[key] = base[key][:count]
    base['nodes'][BASE['rigNode']]['children'] = list(BASE['rigChildren'])
    prefix = binary[:BASE['binaryBytes']]
    encoded = encode_glb(base, prefix)
    if hashlib.sha256(encoded).hexdigest() != BASE['sha256']:
        raise ValueError('The recovered base does not match the approved asset hash.')
    return base, prefix, encoded


def accessor_values(document, binary, index):
    item = document['accessors'][index]
    view = document['bufferViews'][item['bufferView']]
    fmt, width = {5121: ('B', 1), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}[item['componentType']]
    count = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[item['type']]
    offset = view.get('byteOffset', 0) + item.get('byteOffset', 0)
    stride = view.get('byteStride', width * count)
    return [struct.unpack_from('<' + fmt * count, binary, offset + row * stride)
            for row in range(item['count'])]


def triangles(document, name):
    node = next(node for node in document['nodes'] if node.get('name') == name)
    return sum(document['accessors'][part['indices']]['count'] // 3
               for part in document['meshes'][node['mesh']]['primitives'])


def identity_frame_error(node):
    if 'matrix' in node:
        if any(key in node for key in ('translation', 'rotation', 'scale')):
            raise ValueError('A mesh frame must use a matrix or TRS, not both.')
        values = node['matrix']
        expected = [1 if index % 5 == 0 else 0 for index in range(16)]
    else:
        translation = node.get('translation', [0, 0, 0])
        rotation = node.get('rotation', [0, 0, 0, 1])
        scale = node.get('scale', [1, 1, 1])
        if (len(translation), len(rotation), len(scale)) != (3, 4, 3):
            raise ValueError('A mesh frame has an invalid TRS shape.')
        if rotation[3] < 0:
            rotation = [-value for value in rotation]
        values = [*translation, *rotation, *scale]
        expected = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1]
    if len(values) != len(expected) or any(not math.isfinite(value) for value in values):
        raise ValueError('A mesh frame must contain finite values.')
    return max(abs(value - target) for value, target in zip(values, expected))


def build_garments(source, temporary):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(source))
    body = bpy.data.objects.get('Jill_Body')
    if body is None or body.type != 'MESH':
        raise ValueError('The accepted bind body is missing.')
    rig = next(obj for obj in bpy.data.objects if obj.type == 'ARMATURE')
    rig.animation_data.action = None
    for track in rig.animation_data.nla_tracks:
        track.mute = True
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    points = [body.matrix_world @ vertex.co for vertex in body.data.vertices]
    source_weights = [{body.vertex_groups[group.group].name: group.weight for group in vertex.groups
                       if group.weight > 1e-8} for vertex in body.data.vertices]
    tree = KDTree(len(points))
    for index, point in enumerate(points):
        tree.insert(point, index)
    tree.balance()

    def weights_at(point):
        combined = {}
        for _, index, distance in tree.find_n(point, 6):
            factor = 1 / max(distance, .004) ** 2
            for name, weight in source_weights[index].items():
                combined[name] = combined.get(name, 0) + factor * weight
        best = sorted(combined.items(), key=lambda row: (-row[1], row[0]))[:4]
        total = sum(weight for _, weight in best)
        if total <= 0:
            raise ValueError('A garment vertex has no bind weight.')
        return {name: weight / total for name, weight in best}

    def material(name, color, metalness=0):
        surface = bpy.data.materials.new(name)
        surface.use_nodes = True
        bsdf = surface.node_tree.nodes.get('Principled BSDF')
        bsdf.inputs['Base Color'].default_value = (*color, 1)
        bsdf.inputs['Metallic'].default_value = metalness
        bsdf.inputs['Roughness'].default_value = .65
        return surface

    cloth = material('Club_Cloth_CC0', (.035, .055, .09))
    metal = material('Club_Trim_CC0', (.32, .36, .39), .55)

    def skin_object(obj):
        obj.parent = rig
        obj.vertex_groups.clear()
        groups = {bone.name: obj.vertex_groups.new(name=bone.name) for bone in rig.data.bones}
        for vertex in obj.data.vertices:
            for name, weight in weights_at(vertex.co).items():
                groups[name].add([vertex.index], weight, 'REPLACE')
        modifier = obj.modifiers.new('Club_Skinning', 'ARMATURE')
        modifier.object = rig

    def mesh(name, coords, faces, surface, thickness=False):
        data = bpy.data.meshes.new(name)
        data.from_pydata(coords, [], faces)
        data.update()
        bm = bmesh.new()
        bm.from_mesh(data)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(data)
        bm.free()
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        data.materials.append(surface)
        for polygon in data.polygons:
            polygon.use_smooth = True
        if thickness:
            bpy.context.view_layer.objects.active = obj
            solid = obj.modifiers.new('Cloth_Thickness', 'SOLIDIFY')
            solid.thickness = .004
            solid.offset = 0
            bpy.ops.object.modifier_apply(modifier=solid.name)
        skin_object(obj)
        return obj

    def pants(name):
        # Copy the real crotch topology before reducing the trouser surface.
        selected = [face for face in body.data.polygons if .20 < face.center.z < 1.15
                    and abs(face.center.x) < .25]
        used = sorted({index for face in selected for index in face.vertices})
        remap = {old: new for new, old in enumerate(used)}
        coords = []
        for index in used:
            vertex = body.data.vertices[index]
            point = vertex.co + vertex.normal * .013
            coords.append((point.x * 1.04, .015 + (point.y - .015) * 1.08, point.z))
        data = bpy.data.meshes.new(name)
        data.from_pydata(coords, [], [[remap[index] for index in face.vertices] for face in selected])
        data.update()
        obj = bpy.data.objects.new(name, data)
        bpy.context.collection.objects.link(obj)
        bpy.context.view_layer.objects.active = obj
        data.calc_loop_triangles()
        reduction = obj.modifiers.new('Trouser_Surface', 'DECIMATE')
        reduction.ratio = min(1, 350 / len(data.loop_triangles))
        bpy.ops.object.modifier_apply(modifier=reduction.name)
        obj.data.materials.append(cloth)
        for polygon in obj.data.polygons:
            polygon.use_smooth = True
        skin_object(obj)
        return obj

    def upper(name, coat):
        segments = 20
        sections = [(1.145, .151, .125, -.014), (1.35, .147, .126, -.025),
                    (1.43, .172, .133, -.026), (1.60, .190, .119, -.027),
                    (1.64, .097, .076, -.025), (1.70, .097, .076, -.025)]
        coords, faces = [], []
        for z, rx, ry, cy in sections:
            for column in range(segments):
                angle = column * math.tau / segments
                coords.append((rx * math.cos(angle), cy + ry * math.sin(angle), z))
        for row in range(len(sections) - 1):
            for column in range(segments):
                if row == 2 and column in (18, 19, 0, 1, 8, 9, 10, 11):
                    continue
                a = row * segments + column
                b = row * segments + (column + 1) % segments
                faces.append((a, b, b + segments, a + segments))
        for sign, center in ((1, 0), (-1, 10)):
            columns = [(center + offset) % segments for offset in (-2, -1, 0, 1, 2)]
            root = [2 * segments + column for column in columns] + [3 * segments + column for column in reversed(columns)]
            directions = []
            for index in root:
                point = Vector(coords[index])
                radial = Vector((point.y + .045, point.z - 1.52357)).normalized()
                directions.append(radial)
            previous = root
            for x, ry, rz in ((.25, .074, .081), (.42, .070, .074), (.55, .059, .062)):
                ring = []
                for direction in directions:
                    ring.append(len(coords))
                    coords.append((sign * x, -.045 + direction.x * ry, 1.52357 + direction.y * rz))
                for index in range(len(ring)):
                    following = (index + 1) % len(ring)
                    faces.append((previous[index], previous[following], ring[following], ring[index]))
                previous = ring
        if coat:
            start = len(coords)
            for z, rx, ry in ((1.145, .154, .127), (.95, .18, .143), (.76, .213, .158), (.60, .237, .175)):
                for column in range(segments):
                    angle = column * math.tau / segments
                    coords.append((rx * math.cos(angle), -.006 + ry * math.sin(angle), z))
            # Open front panels and a rear slit form two long coat tails.
            for row in range(3):
                for column in range(segments):
                    if column in (4, 5, 13, 14, 15, 16):
                        continue
                    a = start + row * segments + column
                    b = start + row * segments + (column + 1) % segments
                    faces.append((a, b, b + segments, a + segments))
        return mesh(name, coords, faces, cloth, thickness=True)

    def trim(name, coat):
        coords, faces = [], []

        def ring(z0, z1, rx, ry, cy, count=16):
            start = len(coords)
            for z in (z0, z1):
                for index in range(count):
                    angle = index * math.tau / count
                    coords.append((rx * math.cos(angle), cy + ry * math.sin(angle), z))
            for index in range(count):
                following = (index + 1) % count
                faces.append((start + index, start + following, start + count + following, start + count + index))

        def patch(points):
            start = len(coords)
            coords.extend(points)
            faces.append(tuple(range(start, len(coords))))

        ring(1.125, 1.155, .158, .133, -.014)
        ring(1.675, 1.69, .100, .079, -.025)
        if coat:
            for side in (-1, 1):
                patch([(side * .035, -.146, 1.39), (side * .14, -.105, 1.58),
                       (side * .075, -.118, 1.625), (side * .010, -.158, 1.49)])
        else:
            # A broad shoulder tab separates the short jacket from the coat.
            for side in (-1, 1):
                patch([(side * .13, -.08, 1.615), (side * .23, -.07, 1.605),
                       (side * .23, .005, 1.605), (side * .13, .015, 1.615)])
            patch([(-.009, -.155, 1.17), (.009, -.155, 1.17), (.009, -.159, 1.54), (-.009, -.159, 1.54)])
        return mesh(name, coords, faces, metal)

    output = []
    for label, coat in (('Circuit', False), ('LowOrbit', True)):
        outfit = upper(f'Club_{label}_Outfit', coat)
        trousers = pants(f'Club_{label}_Trousers')
        bpy.ops.object.select_all(action='DESELECT')
        outfit.select_set(True)
        trousers.select_set(True)
        bpy.context.view_layer.objects.active = outfit
        bpy.ops.object.join()
        output.extend((outfit, trim(f'Club_{label}_Trim', coat)))
    rig.data.pose_position = 'POSE'
    for bone in rig.pose.bones:
        bone.matrix_basis.identity()
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT')
    for obj in (rig, *output):
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(filepath=str(temporary), export_format='GLB', use_selection=True,
                             export_animations=False, export_skins=True, export_morph=False,
                             export_rest_position_armature=True, export_yup=True)


def append_garments(original, source_binary, garments, garment_binary):
    result = copy.deepcopy(original)
    payload = bytearray(source_binary)
    source_nodes = {node.get('name'): index for index, node in enumerate(original['nodes'])}
    joints = {original['nodes'][node]['name']: index for index, node in enumerate(original['skins'][0]['joints'])}
    parents = {child: index for index, node in enumerate(garments['nodes']) for child in node.get('children', [])}
    views, accessors, materials = {}, {}, {}
    garment_bytes = bytearray(garment_binary)
    bind_tolerance = 1e-5
    original_bind = accessor_values(original, source_binary, original['skins'][0]['inverseBindMatrices'])
    body_index = source_nodes['Jill_Body']
    original_parents = {child: index for index, node in enumerate(original['nodes']) for child in node.get('children', [])}
    body_parent = original['nodes'][original_parents[body_index]]['name']
    if identity_frame_error(original['nodes'][body_index]) > bind_tolerance:
        raise ValueError('The approved body must use the identity bind frame.')
    maximum_bind_error = 0
    maximum_frame_error = 0

    def copy_view(index):
        if index not in views:
            view = copy.deepcopy(garments['bufferViews'][index])
            if view.get('buffer', 0) != 0:
                raise ValueError('A garment uses an external buffer.')
            offset, length = view.get('byteOffset', 0), view['byteLength']
            payload.extend(bytes((-len(payload)) % 4))
            view['buffer'] = 0
            view['byteOffset'] = len(payload)
            payload.extend(garment_bytes[offset:offset + length])
            views[index] = len(result['bufferViews'])
            result['bufferViews'].append(view)
        return views[index]

    def copy_accessor(index):
        if index not in accessors:
            item = copy.deepcopy(garments['accessors'][index])
            if 'sparse' in item:
                raise ValueError('Sparse garment data is not supported.')
            item['bufferView'] = copy_view(item['bufferView'])
            accessors[index] = len(result['accessors'])
            result['accessors'].append(item)
        return accessors[index]

    def copy_material(index):
        if index not in materials:
            surface = copy.deepcopy(garments['materials'][index])
            if 'Texture' in json.dumps(surface):
                raise ValueError('New garment materials must not add textures.')
            materials[index] = len(result.setdefault('materials', []))
            result['materials'].append(surface)
        return materials[index]

    new_nodes = [node for node in garments['nodes'] if node.get('name') in NAMES]
    if len(new_nodes) != 4 or len({node['name'] for node in new_nodes}) != 4:
        raise ValueError('Expected exactly four garment nodes.')
    for node in new_nodes:
        frame_error = identity_frame_error(node)
        if frame_error > bind_tolerance:
            raise ValueError(f'Garment mesh bind frame differs from Jill_Body: {node["name"]}')
        maximum_frame_error = max(maximum_frame_error, frame_error)
        skin = garments['skins'][node['skin']]
        remap = {index: joints[garments['nodes'][joint]['name']] for index, joint in enumerate(skin['joints'])}
        exported_bind = accessor_values(garments, garment_binary, skin['inverseBindMatrices'])
        if len(exported_bind) != len(skin['joints']):
            raise ValueError('A garment skin has an invalid inverse-bind matrix count.')
        for index, mapped in remap.items():
            values = exported_bind[index]
            if len(values) != 16 or any(not math.isfinite(value) for value in values):
                raise ValueError('A garment inverse-bind matrix is not finite.')
            error = max(abs(value - expected) for value, expected in zip(values, original_bind[mapped]))
            if error > bind_tolerance:
                raise ValueError(f'Garment inverse-bind matrix differs from skin 0: {node["name"]}')
            maximum_bind_error = max(maximum_bind_error, error)
        for primitive in garments['meshes'][node['mesh']]['primitives']:
            index = primitive['attributes']['JOINTS_0']
            item = garments['accessors'][index]
            view = garments['bufferViews'][item['bufferView']]
            fmt, width = {5121: ('B', 1), 5123: ('H', 2)}[item['componentType']]
            offset = view.get('byteOffset', 0) + item.get('byteOffset', 0)
            stride = view.get('byteStride', width * 4)
            for row in range(item['count']):
                values = struct.unpack_from('<' + fmt * 4, garment_bytes, offset + row * stride)
                struct.pack_into('<' + fmt * 4, garment_bytes, offset + row * stride, *(remap[value] for value in values))
    for node in new_nodes:
        parent = garments['nodes'][parents[garments['nodes'].index(node)]]['name']
        if parent != body_parent or node.get('children'):
            raise ValueError('A garment has an unsupported parent.')
        mesh = copy.deepcopy(garments['meshes'][node['mesh']])
        if len(mesh['primitives']) != 1:
            raise ValueError('Each wardrobe part must use one draw.')
        for primitive in mesh['primitives']:
            primitive['attributes'] = {name: copy_accessor(index) for name, index in primitive['attributes'].items()}
            primitive['indices'] = copy_accessor(primitive['indices'])
            primitive['material'] = copy_material(primitive['material'])
        new_node = copy.deepcopy(node)
        new_node['skin'] = 0
        new_node['mesh'] = len(result['meshes'])
        result['meshes'].append(mesh)
        index = len(result['nodes'])
        result['nodes'].append(new_node)
        result['nodes'][source_nodes[parent]].setdefault('children', []).append(index)
    return result, bytes(payload), {'maximumInverseBindMatrixError': maximum_bind_error,
                                    'maximumMeshBindFrameError': maximum_frame_error,
                                    'bindFrameTolerance': bind_tolerance}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--evidence', type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    source, output, evidence = (path.resolve() for path in (args.source, args.output, args.evidence))
    if not source.is_file() or source == output:
        raise ValueError('Use an existing source and a separate output path.')
    incoming, incoming_binary = read_glb(source)
    original, source_binary, base_bytes = recover_base(incoming, incoming_binary)
    if len(original['skins']) != 1 or len(original['skins'][0]['joints']) != 53 or len(original['animations']) != 43:
        raise ValueError('The accepted source rig or motion census changed.')
    output.parent.mkdir(parents=True, exist_ok=True)
    evidence.parent.mkdir(parents=True, exist_ok=True)
    temporary = evidence.parent / 'garments-only.glb'
    # Blender reads the recovered base from a short-lived file, not another shipped asset.
    with tempfile.TemporaryDirectory(prefix='club-base-', dir=evidence.parent) as folder:
        base_path = Path(folder) / 'jill-stage-base.glb'
        base_path.write_bytes(base_bytes)
        build_garments(base_path, temporary)
    garments, garment_binary = read_glb(temporary)
    result, binary, binding = append_garments(original, source_binary, garments, garment_binary)
    checks = {}
    for name in NAMES:
        node = next(node for node in result['nodes'] if node.get('name') == name)
        primitive = result['meshes'][node['mesh']]['primitives'][0]
        weights = accessor_values(result, binary, primitive['attributes']['WEIGHTS_0'])
        joints = accessor_values(result, binary, primitive['attributes']['JOINTS_0'])
        error = max(abs(sum(row) - 1) for row in weights)
        if error > 1e-5 or any(not math.isfinite(weight) or weight < 0 for row in weights for weight in row):
            raise ValueError('Garment weights must be finite, positive, and normalized.')
        if any(joint < 0 or joint >= 53 for row in joints for joint in row):
            raise ValueError('A garment joint is outside the accepted skin.')
        positions = accessor_values(result, binary, primitive['attributes']['POSITION'])
        if any(not math.isfinite(value) for row in positions for value in row):
            raise ValueError('A garment position is not finite.')
        checks[name] = {'triangles': triangles(result, name), 'vertices': len(positions), 'skin': node['skin'],
                        'primitives': 1, 'maximumWeightSumError': error, 'maximumWeightsPerVertex': 4,
                        'min': [min(row[axis] for row in positions) for axis in range(3)],
                        'max': [max(row[axis] for row in positions) for axis in range(3)]}
    shared = triangles(original, 'Stage_Skin') + triangles(original, 'Stage_Hair')
    looks = {label: shared + sum(triangles(result, f'Club_{label}_{part}') for part in ('Outfit', 'Trim'))
             for label in ('Circuit', 'LowOrbit')}
    if max(looks.values()) > 6800:
        raise ValueError(f'A wardrobe exceeds the visible triangle budget: {looks}')
    if binary[:len(source_binary)] != source_binary or result['accessors'][:len(original['accessors'])] != original['accessors']:
        raise ValueError('The accepted binary or accessor prefix changed.')
    if any(result[key] != original[key] for key in ('skins', 'animations')):
        raise ValueError('The accepted skin or motion data changed.')
    output.write_bytes(encode_glb(result, binary))
    report = {'sourceSha256': hashlib.sha256(source.read_bytes()).hexdigest(),
              'approvedBaseSha256': BASE['sha256'],
              'recoveredBaseExact': True,
              'outputSha256': hashlib.sha256(output.read_bytes()).hexdigest(),
              'outputBytes': output.stat().st_size, 'addedBinaryBytes': len(binary) - len(source_binary),
              'originalBinaryPrefixExact': True, 'originalAccessorsExact': True, 'originalSkinExact': True,
              'originalAnimationsExact': True, 'skins': 1, 'joints': 53, 'clips': 43,
              'visibleTriangles': looks, 'visibleDrawsPerLook': 4, 'nodes': checks,
              'binding': binding,
              'license': 'CC0', 'visualAcceptance': 'Pending independent native pose checks.'}
    evidence.write_text(json.dumps(report, indent=2) + '\n')
    print('CLUB_OUTFITS', json.dumps(report), flush=True)


if __name__ == '__main__':
    main()
