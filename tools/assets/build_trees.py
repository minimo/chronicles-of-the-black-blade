"""枝を撮影した板で樅の木を組み立て、遠景用の1枚絵も作る。
使い方: blender -b -P build_trees.py -- 素材フォルダ split_tree の出力 出力フォルダ"""
import json
import math
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Matrix
import common as c

folder, split, output = sys.argv[sys.argv.index('--') + 1:]
CELL = (1024, 512)
FAR = (512, 1024)
TEXTURES = f'{folder}/textures/fir_tree_01_'
MARGIN = 1.06


def emission(name, image_path=None, normal=False, tint=(1, 1, 1)):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    tree.nodes.clear()
    out = tree.nodes.new('ShaderNodeOutputMaterial')
    emit = tree.nodes.new('ShaderNodeEmission')
    tree.links.new(emit.outputs[0], out.inputs[0])
    if normal:
        geometry = tree.nodes.new('ShaderNodeNewGeometry')
        transform = tree.nodes.new('ShaderNodeVectorTransform')
        transform.vector_type, transform.convert_from, transform.convert_to = 'NORMAL', 'WORLD', 'CAMERA'
        # カメラ座標は奥が +Z になるため、手前を向く成分を反転する
        scale = tree.nodes.new('ShaderNodeVectorMath')
        scale.operation = 'MULTIPLY_ADD'
        scale.inputs[1].default_value = (0.5, 0.5, -0.5)
        scale.inputs[2].default_value = (0.5, 0.5, 0.5)
        tree.links.new(geometry.outputs['Normal'], transform.inputs[0])
        tree.links.new(transform.outputs[0], scale.inputs[0])
        tree.links.new(scale.outputs[0], emit.inputs[0])
    else:
        texture = tree.nodes.new('ShaderNodeTexImage')
        texture.image = bpy.data.images.load(image_path, check_existing=True)
        tree.links.new(texture.outputs[0], emit.inputs[0])
    return material


def setup(width, height, scale):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.eevee.taa_render_samples = 24
    scene.render.film_transparent = True
    scene.render.resolution_x, scene.render.resolution_y = width, height
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = scale
    camera.data.clip_end = 200
    scene.collection.objects.link(camera)
    scene.camera = camera
    return camera


def shoot(objects, materials, path, normal):
    scene = bpy.context.scene
    scene.view_settings.view_transform = 'Raw' if normal else 'Standard'
    override = emission('normal', normal=True) if normal else None
    for o in objects:
        for i in range(len(o.data.materials)):
            o.data.materials[i] = override or materials[o.name][i]
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(path)
    image.colorspace_settings.name = 'Non-Color'
    return c.read_image(image)


# ---- 枝の撮影 ----
cells = []
for i in range(4):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    data = np.load(f'{split}/branch{i}.npz')
    reach, width = float(data['reach']) * MARGIN, float(data['width']) * 1.25
    materials, objects = {}, []
    for part, texture in (('bark', 'bark_diff_1k.jpg'), ('twig', 'twig_diff_1k.jpg')):
        mesh = bpy.data.meshes.new(part)
        triangles = data[part + '_t']
        mesh.from_pydata(data[part + '_p'].tolist(), [], triangles.tolist())
        uv = data[part + '_u'][triangles.ravel()].copy()
        uv[:, 1] = 1 - uv[:, 1]
        mesh.uv_layers.new().data.foreach_set('uv', uv.astype(np.float32).ravel())
        o = bpy.data.objects.new(part, mesh)
        materials[part] = [emission(part, TEXTURES + texture)]
        mesh.materials.append(materials[part][0])
        bpy.context.scene.collection.objects.link(o)
        objects.append(o)
    camera = setup(*CELL, reach)
    # 縦横比が枝と異なるぶんは画素の比率で合わせる
    bpy.context.scene.render.pixel_aspect_x = max(1, (reach / CELL[0]) / (width / CELL[1]))
    bpy.context.scene.render.pixel_aspect_y = max(1, (width / CELL[1]) / (reach / CELL[0]))
    camera.data.sensor_fit = 'HORIZONTAL'
    camera.location = (reach / 2, 0, 20)
    cells.append((shoot(objects, materials, f'{split}/c{i}.png', False), shoot(objects, materials, f'{split}/n{i}.png', True)))
albedo = np.vstack([c.bleed(a) for a, _ in cells])
normal = np.vstack([np.dstack([np.where((n[..., 3:] > 0.35), n[..., :3], [0.5, 0.5, 1]), np.ones(n.shape[:2])]) for _, n in cells])
c.save(albedo, f'{output}/fir_branch.png', 'branch')
c.save(normal, f'{output}/fir_branch_normal.png', 'branch_normal')

# ---- 木全体の撮影 ----
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f'{folder}/fir_tree_01.gltf')
trees = sorted((o for o in bpy.context.scene.objects if o.type == 'MESH'), key=lambda o: o.name)
textures = {'bark': 'bark_diff_1k.jpg', 'twig': 'twig_diff_1k.jpg', 'dead_branches': 'bark_diff_1k.jpg',
            'trunk_a': 'trunk_a_diff_1k.jpg', 'trunk_b': 'trunk_b_diff_1k.jpg', 'trunk_c': 'trunk_b_diff_1k.jpg'}
materials = {}
wood = {}
for tree in trees:
    kinds = [m.name.split('.')[0].replace('fir_tree_01_', '') for m in tree.data.materials]
    materials[tree.name] = [emission(k, TEXTURES + textures[k]) for k in kinds]
    wood[tree.name] = [i for i, k in enumerate(kinds) if k.startswith('trunk') or k == 'dead_branches']
far = {}
frames = {}
camera = setup(*FAR, 1)
for index, tree in enumerate(trees):
    for other in trees:
        other.hide_render = other != tree
    co = c.coordinates(tree.data)
    height = float(co[:, 2].max()) * 1.01
    half = max(float(np.abs(co[:, :2]).max()) * 1.02, height / 4)
    frames['abc'[index]] = dict(height=height, half=half)
    scene = bpy.context.scene
    scene.render.pixel_aspect_x = max(1, (2 * half / FAR[0]) / (height / FAR[1]))
    scene.render.pixel_aspect_y = max(1, (height / FAR[1]) / (2 * half / FAR[0]))
    camera.data.sensor_fit = 'VERTICAL'
    camera.data.ortho_scale = height
    origin = tree.matrix_world.translation
    camera.rotation_euler = (math.pi / 2, 0, 0)
    camera.location = (origin.x, -40, height / 2)
    far[index] = (shoot([tree], materials, f'{split}/far{index}.png', False), shoot([tree], materials, f'{split}/farn{index}.png', True))
order = sorted(far)
c.save(np.hstack([c.bleed(far[i][0]) for i in order]), f'{output}/fir_far.png', 'far')
c.save(np.hstack([np.dstack([np.where(far[i][1][..., 3:] > 0.35, far[i][1][..., :3], [0.5, 0.5, 1]), np.ones(far[i][1].shape[:2])]) for i in order]),
     f'{output}/fir_far_normal.png', 'far_normal')

# ---- 近景の木 ----
layout = json.load(open(f'{split}/branches.json'))
shapes = [(float(np.load(f'{split}/branch{i}.npz')['reach']), float(np.load(f'{split}/branch{i}.npz')['width'])) for i in range(4)]
to_blender = lambda v: np.array([v[0], -v[2], v[1]])
random = np.random.default_rng(5)
exported = []
for index, tree in enumerate(trees):
    letter = 'abc'[index]
    branches = layout[letter]
    positions, normals, uvs, shades, faces = [], [], [], [], []
    for b in branches:
        aspect = b['reach'] / b['width']
        choice = int(np.argmin([abs(math.log(aspect / (r / w))) + random.random() * 0.25 for r, w in shapes]))
        base, forward, side, up = (np.array(b[k]) for k in ('base', 'forward', 'side', 'up'))
        reach, width = b['reach'] * MARGIN, b['width'] * 1.25
        for roll in (0.42, -0.42):
            across = side * math.cos(roll) + up * math.sin(roll)
            face = up * math.cos(roll) - side * math.sin(roll)
            start = len(positions)
            for i in range(6):
                sag = b['sag'][i] - b['sag'][0] * (1 - i / 5)
                for j in range(3):
                    v = j / 2
                    droop = -abs(v - 0.5) * width * 0.22
                    p = base + forward * reach * i / 5 + across * (v - 0.5) * width + up * sag + face * droop
                    positions.append(to_blender(p))
                    outward = np.array([p[0], 0, p[2]])
                    outward /= np.linalg.norm(outward) + 1e-6
                    n = face * 0.75 + outward * 0.55 + np.array([0, 0.35, 0])
                    normals.append(to_blender(n / np.linalg.norm(n)))
                    uvs.append((i / 5, (choice + 0.01 + v * 0.98) / 4))
                    shades.append(0.42 + 0.58 * min(1, (i / 5) * 1.15))
            for i in range(5):
                for j in range(2):
                    a = start + i * 3 + j
                    faces.append((a, a + 3, a + 4, a + 1))
    mesh = bpy.data.meshes.new(f'fir_{letter}_leaves')
    mesh.from_pydata([p.tolist() for p in positions], [], faces)
    corner = np.empty(len(mesh.loops), np.int32)
    mesh.loops.foreach_get('vertex_index', corner)
    mesh.uv_layers.new(name='UVMap').data.foreach_set('uv', np.array(uvs, np.float32)[corner].ravel())
    shade = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
    shade.data.foreach_set('color', np.repeat(np.array(shades, np.float32)[:, None], 4, 1).ravel())
    mesh.shade_smooth()
    mesh.normals_split_custom_set_from_vertices([n.tolist() for n in normals])
    leaves = bpy.data.objects.new(mesh.name, mesh)
    leaf_material = bpy.data.materials.new('leaves')
    mesh.materials.append(leaf_material)

    # 幹と枯れ枝だけを残して軽くする
    edit = bmesh.new()
    edit.from_mesh(tree.data)
    bmesh.ops.delete(edit, geom=[f for f in edit.faces if f.material_index not in wood[tree.name]], context='FACES')
    edit.to_mesh(tree.data)
    edit.free()
    tree.data.materials.clear()
    tree.data.materials.append(bpy.data.materials.get('wood') or bpy.data.materials.new('wood'))
    if letter == 'c':
        # 3本目の幹は元データに模様の座標がないため、円筒状に割り当てる
        corner = np.empty(len(tree.data.loops), np.int32)
        tree.data.loops.foreach_get('vertex_index', corner)
        co = c.coordinates(tree.data)[corner]
        around = np.arctan2(co[:, 1], co[:, 0]) / (2 * np.pi)
        layer = tree.data.uv_layers.active or tree.data.uv_layers.new()
        layer.data.foreach_set('uv', np.stack([around, co[:, 2] / 6], 1).astype(np.float32).ravel())
    tree.parent = None
    tree.matrix_world = Matrix()
    tree.name = tree.data.name = f'fir_{letter}_wood'
    tree.hide_render = False
    c.decimate(tree, 3600)
    bpy.context.scene.collection.objects.link(leaves)
    exported += [tree, leaves]
    print('fir', letter, 'wood', len(tree.data.polygons), 'leaves', len(faces) * 2, frames[letter])
for o in list(bpy.context.scene.objects):
    if o not in exported:
        bpy.data.objects.remove(o)
c.export(f'{output}/trees.glb', image='NONE', export_vertex_color='ACTIVE')
json.dump(frames, open(f'{output}/fir_frames.json', 'w'))
print('trees', os.path.getsize(f'{output}/trees.glb') // 1024, 'KB')
