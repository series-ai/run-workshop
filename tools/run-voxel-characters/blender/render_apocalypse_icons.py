"""Render 256x256 transparent PNG isometric inventory icons for all Cubix Apocalypse held items and world props."""

import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Euler, Vector

PALETTE_ORDER = (
    'skin', 'hair', 'primary', 'secondary', 'accent',
    'metal', 'trim', 'leather', 'visor', 'detail',
)

# High-readability survival inventory icon palette matching Cubix Apocalypse roles:
# primary=olive military/steel, secondary=charcoal, accent=hazard amber/brass,
# metal=brushed steel, trim=cream/white enamel, leather=wood/leather,
# visor=clean water/optic cyan, detail=medical/hazard crimson.
ICON_PALETTE = {
    'skin': '#9c9684',
    'hair': '#292e30',
    'primary': '#586e50',
    'secondary': '#3b4348',
    'accent': '#e4ae3c',
    'metal': '#96a4aa',
    'trim': '#e2dac6',
    'leather': '#725138',
    'visor': '#4ca6c8',
    'detail': '#c23f34',
}

# Held weapons/tools framed at crisp RPG inventory broadside-3/4 angles (rx, ry, rz in degrees).
# In Blender after glTF import (Y-up -> Z-up): length along Y (front/back) or Z (up/down), thickness along X.
# Turning ~68-78 deg around Z exposes the unmistakable side profile with slight 3/4 voxel depth!
HELD_ICON_ANGLES = {
    'held_apoc_scrap_shield': (10, -14, -62),     # Show red stop-sign front face + saw teeth
    'held_apoc_medkit': (12, -18, 22),            # Face bold red cross directly toward camera
    'held_apoc_jerrycan': (10, -24, 34),          # Show side embossed panel + pour spout
    'held_apoc_compound_bow': (14, -22, 74),      # Broadside-3/4 reveals curved limbs + bowstring
    'held_apoc_chainsaw': (16, -24, 68),          # Side profile shows red engine, open handle & toothed bar
    'held_apoc_flamethrower': (16, -24, 68),      # Side profile shows red tank, gauge & nozzle
    'held_apoc_sawn_off_shotgun': (18, -28, 62),  # Slightly steeper angle highlights twin barrels + stub grip
    'held_apoc_scrap_spear': (14, -44, 72),       # Steep 44-deg diagonal fills >160px width cleanly at HUD sizes
    'held_apoc_combat_shiv': (14, -42, 72),       # Diagonal trench-knife profile highlights knuckle guard + short blade
    'held_apoc_pipe_bomb': (16, -24, 38),
    'held_apoc_molotov': (14, -24, 32),
    'held_apoc_road_flare': (14, -36, 48),
    'held_apoc_flashlight': (16, -24, 64),
}
DEFAULT_HELD_ANGLE = (16, -26, 72)                # Classic broadside-3/4 silhouette for guns & melee


def hex_to_linear(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.lstrip('#')
    rgb = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb)


def build_palette_material() -> bpy.types.Material:
    """Create a Cycles material reading Cubix 10-region TEXCOORD_0 palette + tone ramp + emissive mask."""
    img = bpy.data.images.new('ApocIconPalette', width=10, height=1, alpha=True, float_buffer=True)
    pixels = []
    for key in PALETTE_ORDER:
        r, g, b = hex_to_linear(ICON_PALETTE[key])
        pixels.extend((r, g, b, 1.0))
    img.pixels.foreach_set(pixels)
    img.pack()

    mat = bpy.data.materials.new('ApocIconMat')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    links = nt.links.new

    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Roughness'].default_value = 0.62
    bsdf.inputs['Metallic'].default_value = 0.08
    bsdf.inputs['Specular IOR Level'].default_value = 0.35

    uv = nt.nodes.new('ShaderNodeUVMap')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    links(uv.outputs['UV'], sep.inputs['Vector'])

    # Sample 10x1 palette strip with Nearest interpolation at (u, 0.5)
    comb = nt.nodes.new('ShaderNodeCombineXYZ')
    comb.inputs['Y'].default_value = 0.5
    links(sep.outputs['X'], comb.inputs['X'])

    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    tex.interpolation = 'Closest'
    tex.extension = 'EXTEND'
    links(comb.outputs['Vector'], tex.inputs['Vector'])

    # Tone ramp from v in [0.15, 0.85] -> [0.55, 1.22] (and clamp emissive v >= 0.92 to 1.05)
    map_tone = nt.nodes.new('ShaderNodeMapRange')
    map_tone.clamp = True
    map_tone.inputs['From Min'].default_value = 0.15
    map_tone.inputs['From Max'].default_value = 0.85
    map_tone.inputs['To Min'].default_value = 0.55
    map_tone.inputs['To Max'].default_value = 1.20
    links(sep.outputs['Y'], map_tone.inputs['Value'])

    mul = nt.nodes.new('ShaderNodeVectorMath')
    mul.operation = 'SCALE'
    links(tex.outputs['Color'], mul.inputs[0])
    links(map_tone.outputs['Result'], mul.inputs['Scale'])

    # Subtle ambient occlusion to pop voxel crevices cleanly at 256px
    ao = nt.nodes.new('ShaderNodeAmbientOcclusion')
    ao.samples = 8
    ao.inputs['Distance'].default_value = 0.18
    links(mul.outputs['Vector'], ao.inputs['Color'])

    mix_ao = nt.nodes.new('ShaderNodeMix')
    mix_ao.data_type = 'RGBA'
    mix_ao.blend_type = 'MULTIPLY'
    mix_factor = next(s for s in mix_ao.inputs if s.identifier == 'Factor_Float')
    mix_a = next(s for s in mix_ao.inputs if s.identifier == 'A_Color')
    mix_b = next(s for s in mix_ao.inputs if s.identifier == 'B_Color')
    mix_result = next(s for s in mix_ao.outputs if s.identifier == 'Result_Color')
    mix_factor.default_value = 0.28
    links(mul.outputs['Vector'], mix_a)
    links(ao.outputs['AO'], mix_b)
    links(mix_result, bsdf.inputs['Base Color'])

    # Emissive glow when v >= 0.90 (flares, generator gauges, pipe bomb LEDs, turret sensors, burn embers)
    is_emissive = nt.nodes.new('ShaderNodeMath')
    is_emissive.operation = 'GREATER_THAN'
    is_emissive.inputs[1].default_value = 0.90
    links(sep.outputs['Y'], is_emissive.inputs[0])

    emit_strength = nt.nodes.new('ShaderNodeMath')
    emit_strength.operation = 'MULTIPLY'
    emit_strength.inputs[1].default_value = 2.4
    links(is_emissive.outputs['Value'], emit_strength.inputs[0])
    links(tex.outputs['Color'], bsdf.inputs['Emission Color'])
    links(emit_strength.outputs['Value'], bsdf.inputs['Emission Strength'])

    links(bsdf.outputs['BSDF'], out.inputs['Surface'])
    return mat


def setup_scene(size: int, samples: int):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Punchy'
    scene.view_settings.exposure = 0.25

    world = bpy.data.worlds.new('IconWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.76, 0.80, 0.86, 1.0)
    bg.inputs['Strength'].default_value = 0.85
    scene.world = world

    # Crisp 3-point studio lighting for unmistakable inventory silhouettes
    def add_sun(name, energy, color, rot_deg):
        ldata = bpy.data.lights.new(name, type='SUN')
        ldata.energy = energy
        ldata.color = color
        ldata.angle = math.radians(8)
        lobj = bpy.data.objects.new(name, ldata)
        lobj.rotation_euler = Euler([math.radians(a) for a in rot_deg], 'XYZ')
        scene.collection.objects.link(lobj)

    add_sun('KeySun', 3.4, (1.0, 0.96, 0.90), (42, 16, -34))
    add_sun('FillSun', 1.2, (0.78, 0.88, 1.0), (34, -22, 128))
    add_sun('RimSun', 1.6, (1.0, 0.92, 0.82), (24, 10, 175))

    cam_data = bpy.data.cameras.new('IconCam')
    cam_data.type = 'ORTHO'
    cam_data.clip_start = 0.01
    cam_data.clip_end = 100.0
    cam_obj = bpy.data.objects.new('IconCam', cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    return scene, cam_obj


def render_glb_icon(scene, cam_obj, mat, glb_path: Path, out_png: Path, is_held: bool, item_id: str):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    imported = [obj for obj in (set(bpy.data.objects) - before)]
    meshes = [obj for obj in imported if obj.type == 'MESH']
    if not meshes:
        raise RuntimeError(f'No meshes imported from {glb_path}')

    # Parent all roots under a pivot empty so we can apply clean presentation rotation
    pivot = bpy.data.objects.new('IconPivot', None)
    scene.collection.objects.link(pivot)
    roots = [obj for obj in imported if obj.parent is None]
    for root in roots:
        root.parent = pivot

    for obj in meshes:
        obj.data.materials.clear()
        obj.data.materials.append(mat)

    if is_held:
        rx, ry, rz = HELD_ICON_ANGLES.get(item_id, DEFAULT_HELD_ANGLE)
        # Apply Z yaw first (expose broadside profile), then Y diagonal roll & X slight tilt
        pivot.rotation_euler = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), 'ZYX')
    else:
        # World props sit upright at classic isometric 3/4 angle
        pivot.rotation_euler = Euler((0.0, 0.0, math.radians(-38)), 'XYZ')

    bpy.context.view_layer.update()

    # Compute exact world-space bounding corners of all meshes
    corners = []
    for obj in meshes:
        for corner in obj.bound_box:
            corners.append(obj.matrix_world @ Vector(corner))

    center = sum(corners, Vector((0, 0, 0))) / len(corners)
    # Place ortho camera along +Y/-Y 3/4 elevation looking cleanly at bounding box center
    elev = math.radians(24 if not is_held else 14)
    dist = 10.0
    cam_pos = center + Vector((0.0, -dist * math.cos(elev), dist * math.sin(elev)))
    cam_obj.location = cam_pos
    direction = (center - cam_pos).normalized()
    cam_obj.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    bpy.context.view_layer.update()

    # Project all 8 corners into camera space to fit tightly with 12% margin
    inv_cam = cam_obj.matrix_world.inverted()
    proj = [inv_cam @ c for c in corners]
    xs = [p.x for p in proj]
    ys = [p.y for p in proj]
    span_x = max(xs) - min(xs)
    span_y = max(ys) - min(ys)
    # Re-center camera precisely on projected 2D midpoint so every icon sits dead-center
    mid_cam = Vector(((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, 0.0))
    world_shift = cam_obj.matrix_world.to_3x3() @ mid_cam
    cam_obj.location += world_shift
    cam_obj.data.ortho_scale = max(span_x, span_y, 0.05) * 1.18

    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)

    # Clean up imported objects & orphan meshes
    for obj in [*imported, pivot]:
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stage', type=Path, required=True)
    parser.add_argument('--meta', type=Path, required=True)
    parser.add_argument('--size', type=int, default=256)
    parser.add_argument('--samples', type=int, default=24)
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    args = parser.parse_args(argv)

    meta = json.loads((args.meta / 'apocalypse.json').read_text(encoding='utf-8'))
    pack_root = args.stage / 'run-cubix-apocalypse'
    char_dir = pack_root / '3D' / 'characters'
    world_dir = pack_root / '3D' / 'post-apocalypse'
    icons_dir = pack_root / 'icons'
    icons_dir.mkdir(parents=True, exist_ok=True)

    # Copy License.txt from characters leaf so the icons leaf is self-contained for jam-ready-assets
    license_src = char_dir / 'License.txt'
    if license_src.is_file():
        (icons_dir / 'License.txt').write_text(license_src.read_text(encoding='utf-8'), encoding='utf-8')

    scene, cam_obj = setup_scene(args.size, args.samples)
    mat = build_palette_material()

    manifest = []
    for entry in meta['heldItems']:
        item_id = entry['id']
        slug = item_id.removeprefix('held_apoc_').replace('_', '-')
        out_name = f'icon-apoc-{slug}.png'
        glb_path = char_dir / entry['relativePath']
        render_glb_icon(scene, cam_obj, mat, glb_path, icons_dir / out_name, True, item_id)
        manifest.append({'file': out_name, 'label': entry['label'], 'kind': 'held', 'id': item_id})
        print(f'  icon held  {out_name:36s} ({entry["label"]})')

    for entry in meta['props']:
        item_id = entry['id']
        slug = item_id.removeprefix('prop_apoc_').replace('_', '-')
        out_name = f'icon-apoc-{slug}.png'
        glb_path = world_dir / entry['relativePath']
        render_glb_icon(scene, cam_obj, mat, glb_path, icons_dir / out_name, False, item_id)
        manifest.append({'file': out_name, 'label': entry['label'], 'kind': 'prop', 'id': item_id})
        print(f'  icon prop  {out_name:36s} ({entry["label"]})')

    (args.meta / 'apocalypse-icons.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(f'[render_apocalypse_icons] Rendered {len(manifest)} transparent {args.size}px icons -> {icons_dir}')


if __name__ == '__main__':
    main()
