"""スキャンした草を束ねて撮影し、板に貼る草むらの画像を作る。
使い方: blender -b -P build_grass.py -- 素材フォルダ 出力png"""
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
from math import pi
import common as c

folder, output = sys.argv[sys.argv.index('--') + 1:]
SIZE = 1024
WIDTH, HEIGHT = 0.9, 0.45
# 4種類の草むら: (緑の草の割合, 本数, 背丈の倍率)
PATCHES = [(1.0, 150, 1.0), (0.75, 130, 1.25), (0.35, 120, 1.1), (0.6, 80, 0.8)]

bpy.ops.wm.read_factory_settings(use_empty=True)
sources = {}
for asset in ('grass_medium_01', 'grass_medium_02'):
    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=f'{folder}/{asset}/{asset}.gltf')
    sources[asset] = [o for o in bpy.context.scene.objects if o not in before and o.type == 'MESH']
    c.attach_alpha(folder, asset, sources[asset])
for material in bpy.data.materials:
    tree = material.node_tree
    shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not shader:
        continue
    emit = tree.nodes.new('ShaderNodeEmission')
    clear = tree.nodes.new('ShaderNodeBsdfTransparent')
    blend = tree.nodes.new('ShaderNodeMixShader')
    tree.links.new(shader.inputs['Base Color'].links[0].from_socket, emit.inputs[0])
    if shader.inputs['Alpha'].links:
        tree.links.new(shader.inputs['Alpha'].links[0].from_socket, blend.inputs[0])
    else:
        blend.inputs[0].default_value = 1
    tree.links.new(clear.outputs[0], blend.inputs[1])
    tree.links.new(emit.outputs[0], blend.inputs[2])
    tree.links.new(blend.outputs[0], next(n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL').inputs[0])
    material.surface_render_method = 'DITHERED'

green = [o for o in sources['grass_medium_01'] if any(k in o.name for k in ('tall', 'mid'))]
dry = sources['grass_medium_02']
for o in bpy.context.scene.objects:
    o.hide_render = True
scene = bpy.context.scene
scene.render.engine = 'BLENDER_EEVEE'
scene.eevee.taa_render_samples = 48
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x, scene.render.resolution_y = SIZE, SIZE // 2
scene.render.image_settings.color_mode = 'RGBA'
camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
camera.data.type = 'ORTHO'
camera.data.ortho_scale = WIDTH
camera.rotation_euler = (pi / 2, 0, 0)
camera.location = (0, -5, HEIGHT / 2)
scene.collection.objects.link(camera)
scene.camera = camera
random = np.random.default_rng(11)
rows = []
for index, (share, count, tall) in enumerate(PATCHES):
    placed = []
    for i in range(count):
        source = random.choice(green if random.random() < share else dry)
        copy = bpy.data.objects.new('blade', source.data)
        spread = random.normal() * 0.2
        copy.location = (float(np.clip(spread, -0.36, 0.36)), float(random.uniform(-0.12, 0.12)), -0.012)
        copy.rotation_euler = (float(random.normal() * 0.12), float(-spread * 0.5 + random.normal() * 0.12), float(random.uniform(0, 6.28)))
        size = float(tall * random.uniform(0.75, 1.15)) * (1 - abs(spread) * 0.9)
        copy.scale = (size, size, size)
        scene.collection.objects.link(copy)
        placed.append(copy)
    path = f'{output}.{index}.png'
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(path)
    image.colorspace_settings.name = 'Non-Color'
    rows.append(c.read_image(image))
    os.remove(path)
    for o in placed:
        bpy.data.objects.remove(o)
c.save(np.vstack([c.bleed(r) for r in rows]), output, 'grass')
