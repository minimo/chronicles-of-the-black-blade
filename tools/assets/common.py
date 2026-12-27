"""Blender 用の共通処理。素材をゲーム向けに軽くし、質感を塗り替える"""
import bpy
import numpy as np


def reset(path=None):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if path:
        bpy.ops.import_scene.gltf(filepath=path)


def main_mesh():
    return max((o for o in bpy.context.scene.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))


def npc_mesh(source):
    """主人公の頭と、髪型や顔立ちが酷似した旧ケーラの素材を NPC に使わない。"""
    from pathlib import Path
    obj = main_mesh()
    names = {Path(source).stem.lower(), obj.data.name.split('.')[0].lower()}
    if names & {'hero', 'female-knight', 'female-mechanic'}:
        raise ValueError(f'主人公と見分けがつかない顔のため NPC には使えません: {source}')
    return obj


def coordinates(mesh):
    out = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get('co', out)
    return out.reshape(-1, 3)


def set_coordinates(mesh, values):
    mesh.vertices.foreach_set('co', np.asarray(values, np.float32).ravel())
    mesh.update()


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def decimate(obj, triangles, group=None):
    """group は、減らしやすさを頂点ごとの重みで表した頂点グループの名前"""
    ratio = triangles / len(obj.data.polygons)
    if ratio >= 1:
        return
    bpy.context.view_layer.objects.active = obj
    modifier = obj.modifiers.new('decimate', 'DECIMATE')
    modifier.ratio = ratio
    if group:
        modifier.vertex_group = group
    # 骨の変形より先に適用する
    while obj.modifiers.find(modifier.name) > 0:
        bpy.ops.object.modifier_move_up(modifier=modifier.name)
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def paint_mask(mesh, vertex_values, size):
    """頂点ごとの値を UV 空間の画像へ焼き付ける"""
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles)
    verts = np.empty(count * 3, np.int32)
    loops = np.empty(count * 3, np.int32)
    mesh.loop_triangles.foreach_get('vertices', verts)
    mesh.loop_triangles.foreach_get('loops', loops)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2)[loops].reshape(-1, 3, 2)
    values = vertex_values[verts].reshape(-1, 3)
    mask = np.zeros((size, size), np.float32)
    # 大きな三角形ほど細かく刻み、塗り残しの穴を作らない
    corners = uv * size
    longest = np.max([np.linalg.norm(corners[:, a] - corners[:, b], axis=1) for a, b in ((0, 1), (1, 2), (2, 0))], axis=0)
    needed = np.clip(np.ceil(longest).astype(int), 1, 512)
    lower = 0
    for steps in (7, 16, 40, 110, 512):
        chosen = (needed > lower) & (needed <= steps)
        lower = steps
        if not chosen.any():
            continue
        part, amount = uv[chosen], values[chosen]
        for a in range(steps + 1):
            for b in range(steps + 1 - a):
                w = np.array([a, b, steps - a - b], np.float32) / steps
                point = (part * w[None, :, None]).sum(1)
                x = np.clip((point[:, 0] * size).astype(int), 0, size - 1)
                y = np.clip((point[:, 1] * size).astype(int), 0, size - 1)
                np.maximum.at(mask, (y, x), (amount * w[None, :]).sum(1))
    return blur(mask, 2)


def blur(a, r):
    for axis in (0, 1):
        a = sum(np.roll(a, k, axis) for k in range(-r, r + 1)) / (2 * r + 1)
    return a


def read_image(image):
    w, h = image.size
    out = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(out)
    return out.reshape(h, w, 4)


def write_image(image, pixels):
    image.pixels.foreach_set(np.clip(pixels, 0, 1).astype(np.float32).ravel())
    image.update()
    image.pack()


def hsv(rgb):
    high = rgb.max(-1)
    low = rgb.min(-1)
    delta = high - low + 1e-6
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    hue = np.where(high == r, ((g - b) / delta) % 6, np.where(high == g, (b - r) / delta + 2, (r - g) / delta + 4)) * 60
    return hue, delta / (high + 1e-6), high


def mix(a, b, t):
    return a + (b - a) * t[..., None]


def export(path, **options):
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_animations=False, export_yup=True,
        export_image_format=options.pop('image', 'JPEG'), export_image_quality=88, export_apply=False, **options
    )


def bleed(pixels, rounds=24):
    """透明部分へ縁の色を広げ、縮小時の黒い縁取りを防ぐ"""
    rgb, alpha = pixels[..., :3].copy(), pixels[..., 3]
    known = alpha > 0.35
    rgb[~known] = 0
    for _ in range(rounds):
        total, count = np.zeros_like(rgb), np.zeros(alpha.shape)
        for axis, shift in ((0, 1), (0, -1), (1, 1), (1, -1)):
            k = np.roll(known, shift, axis)
            total += np.roll(rgb, shift, axis) * k[..., None]
            count += k
        fill = ~known & (count > 0)
        rgb[fill] = total[fill] / count[fill][:, None]
        known |= fill
    rgb[~known] = rgb[known].mean(0)
    return np.dstack([rgb, alpha])


def save(pixels, path, name):
    height, width = pixels.shape[:2]
    image = bpy.data.images.new(name, width, height, alpha=True)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.clip(pixels, 0, 1).astype(np.float32).ravel())
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()


def attach_alpha(folder, asset, objects):
    """別ファイルの透明マスクを色の画像に合成し、材質の透明度へつなぐ"""
    for material in {m for o in objects for m in o.data.materials}:
        tree = material.node_tree
        shader = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
        texture = shader.inputs['Base Color'].links[0].from_node
        mask = bpy.data.images.load(f'{folder}/{asset}/alpha.png')
        mask.colorspace_settings.name = 'Non-Color'
        if tuple(mask.size) != tuple(texture.image.size):
            mask.scale(*texture.image.size)
        color = read_image(texture.image)
        color[..., 3] = read_image(mask)[..., 0]
        height, width = color.shape[:2]
        merged = bpy.data.images.new(asset + '_color', width, height, alpha=True)
        merged.alpha_mode = 'CHANNEL_PACKED'
        write_image(merged, bleed(color, 12))
        texture.image = merged
        tree.links.new(texture.outputs['Alpha'], shader.inputs['Alpha'])
