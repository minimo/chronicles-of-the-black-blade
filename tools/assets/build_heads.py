"""住人の頭を作る。同じ体に別の顔を載せるため、素材の人物から頭だけを切り出し、体の首に合わせる。

使い方: blender -b -P build_heads.py -- 住人の名前 元の人物.glb 体.glb 出力.glb
寸法は people_heads.py に書く。目の位置と肌の色は、出力の隣の json に書き出し、split_people.py がまとめる"""
import json
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
import common as c
import people_heads as heads
from people_glb import write_head

np.seterr(all='ignore')
person, source, body_path, output = sys.argv[sys.argv.index('--') + 1:]
spec = heads.HEADS[person]
fit = heads.BODIES[spec['body']]
body = heads.Body(body_path)
faces_of_body = body.triangles()
removed = heads.head_faces(body, spec['body'], faces_of_body)
TRIANGLES, FACE_TRIANGLES, SIZE, NORMAL_SIZE = spec.get('triangles', 7000), 1800, 1024, 512
# 画像の下の帯に、首と肩掛けの色を置く
STRIP = 0.22 if 'shawl' in spec else 0.1
AROUND = 40
rng = np.random.default_rng(sum(map(ord, person)))
linear = lambda v: np.where(v <= 0.04045, v / 12.92, ((np.maximum(v, 0) + 0.055) / 1.055) ** 2.4)
to_srgb = lambda v: np.where(v <= 0.0031308, v * 12.92, 1.055 * np.maximum(v, 1e-9) ** (1 / 2.4) - 0.055)
to_hex = lambda v: int(''.join(f'{int(round(float(x) * 255)):02x}' for x in np.clip(v, 0, 1)), 16)


def tree_of(points, faces):
    return BVHTree.FromPolygons([tuple(map(float, p)) for p in points], [tuple(map(int, f)) for f in faces])


def around_smooth(values, rounds):
    for _ in range(rounds):
        values = (np.roll(values, 1, -1) + values * 2 + np.roll(values, -1, -1)) / 4
    return values


def bridge(values, limit):
    """測れなかった所と、飛び出した所を、隣からつなぐ"""
    good = np.isfinite(values) & (values < limit)
    if good.sum() < 6:
        return np.full(len(values), np.nan)
    index = np.arange(len(values))
    return np.interp(index, np.concatenate([index[good] - len(values), index[good], index[good] + len(values)]), np.tile(values[good], 3))


angles = np.arange(AROUND) / AROUND * 2 * np.pi
# 0 が正面 (-Y)
outward = np.stack([np.sin(angles), -np.cos(angles), np.zeros(AROUND)], 1)


def girth(tree, center, height):
    """首の軸から外へ向けて測った、首の太さ"""
    out = np.full(AROUND, np.nan)
    for i, way in enumerate(outward):
        hit = tree.ray_cast(Vector((*center, height)), Vector(way), 0.3)
        if hit[0]:
            out[i] = hit[3]
    return out


# ---- 頭を切り出す ----
c.reset(source)
obj = c.npc_mesh(source)
rig = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()
to_world = np.array(obj.matrix_world)
points = c.coordinates(obj.data) @ to_world[:3, :3].T + to_world[:3, 3]
obj.modifiers.clear()
obj.parent = None
obj.matrix_world.identity()
if person == 'charcoalBurner':
    # 広いつばを詰めて、低い作業帽に仕立てる。頬をふっくらさせ、眉尻を少し下げる
    x, y, z = points.T
    radius = np.hypot(x, y)
    brim = c.smoothstep(1.47, 1.49, z) * np.maximum(0, radius - .127)
    points[:, :2] *= (1 - .71 * brim / np.maximum(radius, .001))[:, None]
    z += .17 * brim - .36 * np.maximum(z - 1.607, 0) + .022 * c.smoothstep(.115, .14, y)
    crown = c.smoothstep(1.604, 1.655, z)
    z += crown * (.017 - .019 * (radius / .105)**2)
    front = c.smoothstep(-.035, -.085, y)
    cheek = front * np.exp(-((z - 1.484) / .036)**2)
    x *= 1 + .09 * cheek
    y -= .006 * cheek * c.smoothstep(.012, .046, np.abs(x))
    z -= .007 * front * c.smoothstep(.015, .052, np.abs(x)) * np.exp(-((z - 1.55) / .009)**2)
    z += .004 * front * np.exp(-((z - 1.465) / .011)**2 - ((np.abs(x) - .028) / .013)**2)
c.set_coordinates(obj.data, points)
obj.vertex_groups.clear()
level, slope = spec['cut']
below = lambda p: level + slope * p[:, 1] - p[:, 2]
base_image = next(i for i in bpy.data.images if 'basecolor' in i.name)


def brim_of(p):
    """頭の後ろの、帽子の縁にある点"""
    if 'brim' not in spec:
        return np.zeros(len(p), bool)
    middle, bottom, inner, outer, _ = spec['brim']
    away = np.hypot(p[:, 0] - sum(spec['eyes'][:2]) / 2, p[:, 1] - middle)
    return (p[:, 1] > middle) & (p[:, 2] > bottom) & (away > inner) & (away < outer)


def mend_brim():
    """帽子の縁の下側に写った元の服の色を、同じ向きのすぐ上の編み目を折り返した色で塗り直す"""
    mesh = obj.data
    mesh.calc_loop_triangles()
    corners, loops = (np.empty(len(mesh.loop_triangles) * 3, np.int32) for _ in range(2))
    mesh.loop_triangles.foreach_get('vertices', corners)
    mesh.loop_triangles.foreach_get('loops', loops)
    corners, loops = corners.reshape(-1, 3), loops.reshape(-1, 3)
    uv = np.empty(len(mesh.loops) * 2, np.float32)
    mesh.uv_layers.active.data.foreach_get('uv', uv)
    pixels = c.read_image(base_image)
    size = np.array(pixels.shape[1::-1])
    spots = uv.reshape(-1, 2)[loops] % 1 * size - 0.5
    middle, _, inner, _, top = spec['brim']
    center = np.array([sum(spec['eyes'][:2]) / 2, middle])
    hat = brim_of(points)[corners].all(1)
    wall = np.where(hat & (points[corners][..., 2].max(1) > top - 0.004))[0]
    tree = tree_of(points, corners[wall])
    fresh = pixels.copy()
    for n in np.where(hat & (points[corners][..., 2].min(1) < top))[0]:
        a, b, d = spots[n]
        flat = np.array([b - a, d - a]).T
        if abs(np.linalg.det(flat)) < 1e-6:
            continue
        low, high = np.floor(spots[n].min(0)).astype(int) - 1, np.ceil(spots[n].max(0)).astype(int) + 1
        for x in range(max(low[0], 0), min(high[0], size[0] - 1) + 1):
            for y in range(max(low[1], 0), min(high[1], size[1] - 1) + 1):
                # 面の外側1画素まで塗り、縁に元の色を残さない
                s, t = np.linalg.solve(flat, [x, y] - a)
                share = np.clip([1 - s - t, s, t], 0, 1)
                share /= share.sum()
                if np.linalg.norm(share @ spots[n] - [x, y]) > 1.2:
                    continue
                tint = pixels[y, x]
                strange = c.smoothstep(0.14, 0.26, tint[0] - tint[2])
                if strange == 0:
                    continue
                at = share @ points[corners[n]]
                way = (at[:2] - center) / np.linalg.norm(at[:2] - center)
                hit = tree.ray_cast(Vector((*(center + way * inner), 2 * top - at[2])), Vector((*way, 0)), 0.1)
                if not hit[0]:
                    continue
                o, p, q = points[corners[wall[hit[2]]]]
                s, t = np.linalg.lstsq(np.array([p - o, q - o]).T, np.array(hit[0]) - o, rcond=None)[0]
                u, v = np.array([1 - s - t, s, t]) @ spots[wall[hit[2]]]
                fresh[y, x, :3] = tint[:3] + (pixels[int(round(v)), int(round(u)), :3] - tint[:3]) * strange
    print(person, '縁を塗り直した画素', int((fresh != pixels).any(-1).sum()))
    base_image.pixels.foreach_set(fresh.astype(np.float32).ravel())
    base_image.update()


if 'brim' in spec:
    mend_brim()
edit = bmesh.new()
edit.from_mesh(obj.data)
# 層を足すと、集めてあった面が使えなくなるので、先に足す
lock = edit.faces.layers.int.new('lock')
rest = [*edit.verts, *edit.edges, *edit.faces]
if 'brim' in spec:
    edit.faces.ensure_lookup_table()
    for f, kept in zip(edit.faces, brim_of(np.array([f.calc_center_median() for f in edit.faces]))):
        f[lock] = int(kept)
if 'hair_below' in spec:
    # 肩へ垂れた髪は、首より下まで残す。先は肩掛けの中へ入る
    pixels = c.read_image(base_image)
    layer = edit.loops.layers.uv.active
    for f in edit.faces:
        middle = f.calc_center_median()
        if middle.x < 0.03 or not spec['hair_below'] < middle.z < level + 0.02:
            continue
        u, v = f.loops[0][layer].uv
        hue, _, value = c.hsv(pixels[int(v % 1 * (pixels.shape[0] - 1)), int(u % 1 * (pixels.shape[1] - 1)), :3])
        f[lock] = int(6 < hue < 45 and value < 0.62)
if 'hair_below' in spec or 'brim' in spec:
    bmesh.ops.split(edit, geom=[f for f in edit.faces if f[lock]])
    others = [f for f in edit.faces if not f[lock]]
    rest = [*{v for f in others for v in f.verts}, *{e for f in others for e in f.edges}, *others]
normal = Vector((0, -slope, 1)).normalized()
bmesh.ops.bisect_plane(edit, geom=rest, plane_co=(0, 0, level), plane_no=normal, clear_inner=True)
bmesh.ops.triangulate(edit, faces=edit.faces)
if 'drop' in spec:
    low_end, high_end = (Vector(v) for v in spec['drop'])
    bmesh.ops.delete(edit, geom=[v for v in edit.verts if all(a < x < b for a, x, b in zip(low_end, v.co, high_end))], context='VERTS')
bmesh.ops.remove_doubles(edit, verts=edit.verts, dist=2e-5)
# 小さな切れ端を捨てる
edit.verts.index_update()
waiting, parts = set(edit.verts), []
while waiting:
    stack = [waiting.pop()]
    part = list(stack)
    while stack:
        for e in stack.pop().link_edges:
            for v in e.verts:
                if v in waiting:
                    waiting.remove(v)
                    stack.append(v)
                    part.append(v)
    parts.append(part)
largest = max(map(len, parts))
bmesh.ops.delete(edit, geom=[v for part in parts if len(part) < largest * 0.03 for v in part], context='VERTS')
edit.to_mesh(obj.data)
edit.free()
if obj.data.has_custom_normals:
    bpy.context.view_layer.objects.active = obj
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
obj.data.shade_smooth()

# ---- 体に合わせる ----
left, right, eye_height = spec['eyes']
size = spec['size']
points = c.coordinates(obj.data)
brim = brim_of(points)
source_tree = tree_of(points, [p.vertices for p in obj.data.polygons])
near = points[~brim & (np.abs(below(points)) < 0.012) & (np.abs(points[:, 0]) < 0.08)]
center = np.array([(left + right) / 2, near[:, 1].mean()])
for _ in range(6):
    # 切り口のすぐ上で、首の中心を探す
    ring = girth(source_tree, center, level + slope * center[1] + 0.012)
    ring = bridge(ring, np.nanmedian(ring) * 1.6)
    offset = (outward[:, :2] * ring[:, None]).mean(0)
    center = center + offset * [0.3, 1]
eyes_of_body = {'merchant': 0.828, 'smith': 0.8416, 'keeper': 0.823, 'herbalist': 0.69}[spec['body']]
target = body.to_blender(np.array([[0, eyes_of_body, 0]]))[0] + [0, 0, spec.get('lift', 0)]
axis = np.array(fit['axis'])


def place(p):
    p = np.asarray(p, float)
    return np.stack([(p[:, 0] - (left + right) / 2) * size + target[0], (p[:, 1] - center[1]) * size + axis[1], (p[:, 2] - eye_height) * size + target[2]], 1)


points = place(points)
c.set_coordinates(obj.data, points)
level = target[2] + (level + slope * center[1] - eye_height) * size
cut_at = lambda y: level + slope * (y - axis[1])
print(person, '首の中心', center.round(3), '切る高さ', round(float(level), 3), '目', target.round(3))

# ---- 肩掛けの形 ----
if 'shawl' in spec:
    # 編み髪を外した跡を覆う。胸の中の1点から外へ測った体の形に、布の厚みを足す
    bare_tree = tree_of(body.points, faces_of_body[~removed])
    shape = heads.SHAWLS[spec['body']]
    heart = np.array(shape['heart'])
    DOWN, ROUND = 26, 96
    # 画像の継ぎ目が正面に来ないよう、背中から回る
    turn = np.arange(ROUND) / ROUND * 2 * np.pi + np.pi
    facing = np.cos(turn)
    # 襟元から裾まで
    start, end = (np.radians(np.interp(facing, [-1, -0.5, 0, 0.5, 1], shape[key])) for key in ('start', 'end'))
    radius = np.full((DOWN, ROUND), np.nan)
    ways = np.empty((DOWN, ROUND, 3))
    for j in range(DOWN):
        tilt = start + (end - start) * j / (DOWN - 1)
        ways[j] = np.stack([np.sin(turn) * np.cos(tilt), -np.cos(turn) * np.cos(tilt), np.sin(tilt)], -1)
        for i in range(ROUND):
            hit = bare_tree.ray_cast(Vector(heart + ways[j, i] * 0.42), Vector(-ways[j, i]), 0.4)
            if hit[0]:
                radius[j, i] = 0.42 - hit[3]
    # 右胸の穴は、左胸の形を写して埋める
    mirrored = radius[:, (-np.arange(ROUND)) % ROUND]
    bad = ~np.isfinite(radius) | (radius < np.minimum(mirrored, 1) - 0.02)
    radius = np.where(bad, mirrored, radius)
    radius = np.where(np.isfinite(radius), radius, np.nanmedian(radius))
    # くぼみを張り渡し、細かな凹凸をならす
    side = lambda v, k: np.roll(v, k, 1)
    along = lambda v, k: v[np.clip(np.arange(DOWN) + k, 0, DOWN - 1)]
    drape = np.max([along(side(radius, i), j) for i in range(-5, 6) for j in range(-2, 3)], 0)
    for _ in range(40):
        drape = (side(drape, 1) + side(drape, -1) + along(drape, 1) + along(drape, -1)) / 8 + drape / 2
    t = np.linspace(0, 1, DOWN)[:, None]
    phase = rng.uniform(0, 6, 4)
    folds = np.sin(turn * 9 + phase[0] + 2.2 * t) * 0.5 + np.sin(turn * 17 + phase[1] - 3 * t) * 0.3 + np.sin(turn * 5 + phase[2]) * 0.4
    drape += 0.011 + 0.007 * (folds + 1) * c.smoothstep(0.05, 0.8, t) + 0.004 * np.sin(t * 16 + 1.3 * np.sin(turn * 2 + phase[3])) * (1 - t)
    # 襟元は丸めて折り返す
    drape += shape['roll'] * np.exp(-((t - 0.1) / (0.05 + 4 * shape['roll'])) ** 2)
    outer = heart + ways * drape[..., None]
    hem = heart + ways[-1:] * (drape[-1:, :, None] - 0.007) + [0, 0, 0.004]
    collar = heart + ways[:1] * (drape[:1, :, None] - 0.014) + [0, 0, -0.012]
    shawl = np.concatenate([collar, outer, hem])
    shawl = np.concatenate([shawl, shawl[:, :1]], 1)
    down, across = shawl.shape[:2]
    shawl_uv = np.stack(np.broadcast_arrays(0.31 + 0.68 * np.arange(across) / (across - 1), (0.03 + 0.94 * np.arange(down)[:, None] / (down - 1)) * STRIP), -1)
# ---- 首 ----
source_tree = tree_of(points, [p.vertices for p in obj.data.polygons])
upper = np.full(AROUND, np.nan)
for i, way in enumerate(outward):
    # 切った面に沿って、頭の端まで測る。うなじ側は首より広い
    tilted = Vector((way[0], way[1], slope * way[1]))
    for rise in (0.003, 0.009, 0.015):
        hit = source_tree.ray_cast(Vector((*axis, level + rise)), tilted.normalized(), 0.3)
        if hit[0]:
            upper[i] = np.hypot(hit[0].x - axis[0], hit[0].y - axis[1])
            break
# 襟足は首よりずっと外にあるので、うなじ側では遠くまで認める
nape = c.smoothstep(0.1, 0.45, -np.cos(angles))
upper = around_smooth(bridge(upper, np.nanmedian(upper) * (2.4 + 1.4 * nape)), 1)
if person == 'charcoalBurner':
    # 編み髪を切った位置は首より外にある。襟足を丸く巻き込み、端を首の中に入れる
    upper = np.minimum(upper, .055)
    offset = points[:, :2] - axis
    distance = np.linalg.norm(offset, axis=1)
    fold = c.smoothstep(.036, 0, points[:, 2] - cut_at(points[:, 1]))
    fold *= c.smoothstep(.012, .044, offset[:, 1]) * c.smoothstep(.052, .07, distance)
    points[:, :2] += offset * ((.035 / np.maximum(distance, .001) - 1) * fold)[:, None]
    points[:, 2] -= .016 * fold
if 'neck' in spec:
    # 前後と横の太さから、だ円の首にする
    wide, ahead, behind = spec['neck']
    own = 1 / np.hypot(np.sin(angles) / wide, np.cos(angles) / np.where(np.cos(angles) > 0, ahead, behind))
    # 横は、垂れた髪に当たった所を除く
    upper = around_smooth(np.where((upper > own * 1.5) & (np.cos(angles) > -0.6), own * 1.1, np.maximum(upper, own * 0.85)), 2)
    # 肩掛けの襟元の輪。首の裾を、布のすぐ内側へ入れる
    rim = shawl[3, :-1] - (shawl[3, :-1] - heart) * 0.05
    rim_turn = np.arctan2(rim[:, 0] - axis[0], -(rim[:, 1] - axis[1])) % (2 * np.pi)
    order = np.argsort(rim_turn)
    rim_radius, rim_height = (np.interp(angles, rim_turn[order], v[order], period=2 * np.pi) for v in (np.hypot(rim[:, 0] - axis[0], rim[:, 1] - axis[1]), rim[:, 2]))
front, back = fit['bottom']
bottom_at = front + (back - front) * (1 - np.cos(angles)) / 2
heights = np.arange(front - 0.01, level + 0.05, 0.008)
if fit['tube']:
    # 髭や編み髪の下の首は、両脇からつなぐ
    covered = heads.beyond(body.points, fit['strip'])
    body_tree = tree_of(body.points, faces_of_body[~covered[faces_of_body].any(1)])
    table = np.stack([bridge(r, np.nanmedian(r) * 1.55) for r in (girth(body_tree, axis, h) for h in heights)])
    for i in range(1, len(table)):
        table[i] = np.where(np.isfinite(table[i]), table[i], table[i - 1])
    table = around_smooth(table, 3)
    for _ in range(3):
        table[1:-1] = (table[:-2] + table[1:-1] * 2 + table[2:]) / 4
else:
    # 襟の中が見えない体は、頭の首をそのまま下ろす。細すぎる首は少し太らせる
    table = np.tile(np.clip(upper, 0.046, 0.056), (len(heights), 1))
front_reach, side_reach = fit.get('reach', (1, 1))
reach = side_reach + (front_reach - side_reach) * np.clip(np.cos(angles), 0, 1) ** 2
LEVELS = 16
# うなじは、素材の襟と重なっていて面が欠けている。筒の上端を頭の内側へ伸ばし、欠けた所を裏から塞ぐ
INSIDE = (0.06, 0.048, 0.037, 0.027, 0.018, 0.009)
backing = []
for rise in INSIDE:
    found = np.full(AROUND, np.nan)
    for i, way in enumerate(outward):
        hit = source_tree.ray_cast(Vector((*axis, level + rise)), Vector((way[0], way[1], slope * way[1])).normalized(), 0.3)
        if hit[0]:
            found[i] = np.hypot(hit[0].x - axis[0], hit[0].y - axis[1])
    found = bridge(found, np.nanmedian(found) * (1.6 + 2 * nape))
    # 髪の凹凸から突き出ないよう、いちばん浅い所に合わせる
    found = np.min([np.roll(found, k) for k in (-1, 0, 1)], 0)
    backing.append(around_smooth(found, 1) - np.interp(rise, [0.009, 0.027], [0.004, 0.009]) - spec.get('tuck', 0))
neck_points, neck_uv = [], []
for rise, inner in zip(INSIDE, backing):
    for i in range(AROUND + 1):
        k = i % AROUND
        radius = upper[k] * 0.93 + (min(inner[k], upper[k] * 1.7) - upper[k] * 0.93) * nape[k]
        z = cut_at(axis[1] + outward[k, 1] * upper[k]) + 0.014 + (rise - 0.014) * nape[k]
        neck_points.append([axis[0] + outward[k, 0] * radius, axis[1] + outward[k, 1] * radius, z])
        neck_uv.append([0.01 + 0.26 * i / AROUND, 0.95 * STRIP])
for j in range(1, LEVELS + 1):
    t = ((j - 1) / (LEVELS - 1)) ** 1.5
    for i in range(AROUND + 1):
        k = i % AROUND
        top = cut_at(axis[1] + outward[k, 1] * upper[k])
        low = min(bottom_at[k], top - 0.02)
        start = upper[k] * 0.99
        if 'neck' in spec:
            # 顎の下から首の太さを通り、肩掛けの内側へ広がる曲線
            t = (j - 1) / (LEVELS - 1)
            tall = top - rim_height[k]
            share = np.array([(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t ** 2 * (1 - t), t ** 3])
            radius = share @ [start, own[k], own[k] * 0.96, rim_radius[k]]
            z = share @ [top + 0.002, top - tall * 0.3, rim_height[k] + tall * 0.12, rim_height[k]]
        else:
            z = top + 0.002 - spec.get('tuck', 0) * nape[k] * (1 - t) + (low - top) * t
            neck = min(np.interp(z, heights, table[:, k]) + 0.003, reach[k])
            # 太さの差が大きいほど長く取って、顎の下に棚を作らない
            blend = c.smoothstep(0, np.clip(abs(upper[k] - neck) * 1.6, 0.024, max(0.024, (top - low) * 0.8)), top - z)
            radius = start + (neck - start) * blend
        neck_points.append([axis[0] + outward[k, 0] * radius, axis[1] + outward[k, 1] * radius, z])
        neck_uv.append([0.01 + 0.26 * i / AROUND, (0.95 - 0.9 * t) * STRIP])
neck_points, neck_uv = np.array(neck_points), np.array(neck_uv)
grid = lambda rows, columns: np.array([
    face for j in range(rows - 1) for i in range(columns - 1)
    for face in ((j * columns + i, (j + 1) * columns + i, j * columns + i + 1), (j * columns + i + 1, (j + 1) * columns + i, (j + 1) * columns + i + 1))
])
neck_faces = grid(LEVELS + len(INSIDE), AROUND + 1)

# 切り口を首の筒へ寄せて、段をなくす
edge = np.clip(1 - (points[:, 2] - cut_at(points[:, 1])) / 0.02, 0, 1)
way = points[:, :2] - axis
length = np.linalg.norm(way, axis=1)
turn = np.arctan2(way[:, 0], -way[:, 1]) % (2 * np.pi) / (2 * np.pi) * AROUND
wanted = np.interp(turn, np.arange(AROUND + 1), np.append(upper, upper[0])) * 0.99
snug = ~brim & (np.abs(length - wanted) < 0.03) & (edge > 0) & (points[:, 2] > cut_at(points[:, 1]) - 0.003)
points[snug, :2] += (way / np.maximum(length, 1e-6)[:, None] * ((wanted - length) * edge)[:, None])[snug]
c.set_coordinates(obj.data, points)

# ---- 軽くして、画像を焼き直す ----
low = obj.copy()
low.data = obj.data.copy()
bpy.context.scene.collection.objects.link(low)
# 髪の面が多い頭でも顔の形が崩れないよう、髪と顔の面数を別々に決め、先に髪、次に顔を減らす
face_of = lambda p: (np.abs(p[:, 0] - target[0]) < 0.078) & (p[:, 2] > target[2] - 0.125) & (p[:, 2] < target[2] + 0.05) & (p[:, 1] < axis[1] - 0.015)
count_face = lambda: int(face_of(np.array([p.center for p in low.data.polygons])).sum())
for turn_of_face in (False, True):
    chosen = face_of(c.coordinates(low.data)) == turn_of_face
    group = low.vertex_groups.new(name='less')
    group.add(np.where(chosen)[0].tolist(), 1, 'REPLACE')
    group.add(np.where(~chosen)[0].tolist(), 0.05, 'REPLACE')
    c.decimate(low, TRIANGLES if turn_of_face else TRIANGLES - FACE_TRIANGLES + count_face(), 'less')
    low.vertex_groups.clear()
edit = bmesh.new()
edit.from_mesh(low.data)
bmesh.ops.triangulate(edit, faces=edit.faces)
edit.to_mesh(low.data)
edit.free()
low.data.shade_smooth()
print(person, '面', len(low.data.polygons), '顔', count_face())
for layer in list(low.data.uv_layers):
    low.data.uv_layers.remove(layer)
low.data.uv_layers.new(name='bake')
bpy.ops.object.select_all(action='DESELECT')
low.select_set(True)
bpy.context.view_layer.objects.active = low
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=np.radians(66), island_margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')


def scale_face_islands():
    """顔の画像を細かくするため、顔の面だけを広げて並べ直す"""
    edit = bmesh.new()
    edit.from_mesh(low.data)
    layer = edit.loops.layers.uv.active
    around = lambda f: f.calc_center_median()
    face = {f for f in edit.faces if f.normal.y < 0.25 and abs(around(f).x - target[0]) < 0.085 and target[2] - 0.13 < around(f).z < target[2] + 0.05 and around(f).y < axis[1] - 0.02}
    waiting = set(edit.faces)
    while waiting:
        stack = [waiting.pop()]
        island = list(stack)
        while stack:
            f = stack.pop()
            for loop in f.loops:
                other = loop.link_loop_radial_next
                if other.face in waiting and (loop[layer].uv - other.link_loop_next[layer].uv).length < 1e-5 and (loop.link_loop_next[layer].uv - other[layer].uv).length < 1e-5:
                    waiting.remove(other.face)
                    stack.append(other.face)
                    island.append(other.face)
        share = sum(f in face for f in island) / len(island)
        for f in island:
            for loop in f.loops:
                loop[layer].uv *= 1 + 0.9 * share
    edit.to_mesh(low.data)
    edit.free()


scale_face_islands()
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(margin=0.004, rotate=True)
bpy.ops.object.mode_set(mode='OBJECT')
uv = np.empty(len(low.data.loops) * 2, np.float32)
low.data.uv_layers.active.data.foreach_get('uv', uv)
uv = uv.reshape(-1, 2)
uv[:, 1] = STRIP + 0.004 + uv[:, 1] * (1 - STRIP - 0.004)
low.data.uv_layers.active.data.foreach_set('uv', uv.ravel())

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.render.bake.use_selected_to_active = True
scene.render.bake.cage_extrusion = 0.006
scene.render.bake.max_ray_distance = 0.02
scene.render.bake.margin = 0
material = bpy.data.materials.new('bake')
material.use_nodes = True
low.data.materials.clear()
low.data.materials.append(material)
slot = material.node_tree.nodes.new('ShaderNodeTexImage')
material.node_tree.nodes.active = slot
obj.select_set(True)


def bake(kind, size, samples):
    image = bpy.data.images.new(kind, size, size, alpha=True, float_buffer=False)
    image.colorspace_settings.name = 'sRGB' if kind == 'EMIT' else 'Non-Color'
    slot.image = image
    scene.cycles.samples = samples
    bpy.ops.object.bake(type=kind)
    # 切り口では元の面に当たらない所がある。黒く残さず、隣の色を広げる
    pixels = c.read_image(image)
    pixels[..., 3] = pixels[..., :3].max(-1) > 0.003
    return c.bleed(pixels, 12)


for item in obj.data.materials:
    nodes, links = item.node_tree.nodes, item.node_tree.links
    shader = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    shader.inputs['Metallic'].default_value = 0
    for link in list(shader.inputs['Metallic'].links):
        links.remove(link)
normals = bake('NORMAL', NORMAL_SIZE, 4)
for item in obj.data.materials:
    nodes, links = item.node_tree.nodes, item.node_tree.links
    picture = next(n for n in nodes if n.type == 'TEX_IMAGE' and n.image == base_image)
    glow = nodes.new('ShaderNodeEmission')
    links.new(picture.outputs['Color'], glow.inputs['Color'])
    links.new(glow.outputs['Emission'], next(n for n in nodes if n.type == 'OUTPUT_MATERIAL').inputs['Surface'])
color = bake('EMIT', SIZE, 2)[..., :3]
normals = normals[..., :3]

# ---- 色をほかの住人にそろえる ----
gray = color.mean(-1, keepdims=True)
muted = np.clip(gray + (color - gray) * 0.76, 0, 1) ** 1.16 * np.array([0.93, 0.9, 0.87])
low_points = c.coordinates(low.data)
if 'hair' in spec:
    # 目と口は顔の画像に描かれているので、染めない
    tint = np.array([spec['hair'] >> 16 & 255, spec['hair'] >> 8 & 255, spec['hair'] & 255]) / 255
    spared = np.zeros(len(low_points), bool)
    for x in (left, right):
        spared |= (np.abs(low_points[:, 0] - (x - (left + right) / 2) * size - target[0]) < 0.022) & (np.abs(low_points[:, 2] - target[2]) < 0.011) & (low_points[:, 1] < axis[1] - 0.04)
    spared |= (np.abs(low_points[:, 0] - target[0]) < 0.045) & (low_points[:, 2] < target[2] - 0.045) & (low_points[:, 1] < axis[1] - 0.04)
    dark = (1 - c.smoothstep(0.3, 0.46, color.max(-1))) * (1 - np.clip(c.paint_mask(low.data, spared.astype(np.float32), SIZE) * 1.5, 0, 1))
    muted = c.mix(muted, np.clip(gray * 2.6 + 0.06, 0, 1.4) * tint, dark)
# 頬と鼻の強すぎる赤みを抑える
hue, saturation, value = c.hsv(muted)
flush = c.smoothstep(0.42, 0.62, saturation) * c.smoothstep(0.35, 0.5, value) * (1 - c.smoothstep(9, 20, (hue + 20) % 360 - 20)) * (hue < 340)
flush = np.maximum(flush, c.smoothstep(0.42, 0.62, saturation) * c.smoothstep(0.35, 0.5, value) * (hue >= 340))
usual = (hue > 10) & (hue < 30) & (saturation > 0.2) & (saturation < 0.6) & (value > 0.4)
tone = np.median(muted[usual], 0)
muted = c.mix(muted, muted.mean(-1, keepdims=True) * tone / tone.mean(), flush * 0.62)
# 外で働く人の肌なので、明るすぎる顔は日に焼けさせる
color = np.clip(muted * min(1, 0.56 / tone.mean()) ** 0.7, 0, 1)
if person == 'charcoalBurner':
    # 帽子をくすんだ焦げ茶にし、襟足に写り込んだ元のシャツの色を髪色に戻す
    x, y, z = (low_points - target).T
    cap = c.smoothstep(.017, .039, z + .24 * y)
    nape_hair = c.smoothstep(.02, .055, y) * c.smoothstep(.02, -.021, z)
    gray = color.mean(-1, keepdims=True)
    color = c.mix(color, gray * [.74, .63, .51], np.clip(c.paint_mask(low.data, cap, SIZE) * 2.2, 0, 1))
    color = c.mix(color, (.20 + .50 * gray) * [.91, .49, .32], c.paint_mask(low.data, nape_hair, SIZE))
    # 窯の煤が左頬とこめかみに残る。まぶたと口を避けて地肌の色を透かす
    smear = np.exp(-((x - .055) / .023)**2 - ((z + .047 - .46*x) / .012)**2)
    dust = c.paint_mask(low.data, (smear * c.smoothstep(-.03, -.07, y)).astype(np.float32), SIZE)
    color = c.mix(color, color.mean(-1, keepdims=True) * [.27, .26, .25], c.blur(dust, 3) * .72)

triangles = np.array([list(p.vertices) for p in low.data.polygons])
loops = np.array([list(p.loop_indices) for p in low.data.polygons])
low_tree = tree_of(low_points, triangles)


def pick(x, z):
    """正面から見た位置の、肌の色 (sRGB)"""
    hit = low_tree.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))
    if not hit[0]:
        return None, None
    a, b, d = (Vector(low_points[v]) for v in triangles[hit[2]])
    area = (b - a).cross(d - a)
    weights = [((d - b).cross(hit[0] - b)).dot(area), ((a - d).cross(hit[0] - d)).dot(area), ((b - a).cross(hit[0] - a)).dot(area)]
    u, v = np.average(uv[loops[hit[2]]], axis=0, weights=np.maximum(weights, 1e-12))
    px, py = int(np.clip(u, 0, 1) * (SIZE - 1)), int(np.clip(v, 0, 1) * (SIZE - 1))
    return np.median(color[max(0, py - 3):py + 4, max(0, px - 3):px + 4].reshape(-1, 3), 0), hit[0].y


half_x, half_z = (v * size for v in spec['half'])
eyes, uppers, lowers, depths = [], [], [], []
for x in (left, right):
    x = (x - (left + right) / 2) * size + target[0]
    eyes.append([x, target[2]])
    uppers += [pick(x + d * half_x, target[2] + 1.75 * half_z)[0] for d in (-0.3, 0, 0.3)]
    lowers += [pick(x + d * half_x, target[2] - 2.1 * half_z)[0] for d in (-0.4, 0, 0.4)]
    depths += [pick(x + d * half_x, target[2])[1] for d in (-1.1, 0, 1.1)]
upper_lid, lower_lid = (np.median([v for v in values if v is not None], 0) for values in (uppers, lowers))
# 眉や目の窪みの陰を拾っても、まぶたを黒くしない
upper_lid = np.maximum(upper_lid, lower_lid * 0.87)
cheeks = [pick(target[0] + side * 0.042, target[2] - 0.035)[0] for side in (-1, 1)] + [pick(target[0], target[2] + 0.035)[0]]
skin = np.median([v for v in cheeks if v is not None], 0)

# ---- 首の色 ----
ring = []
for i, way in enumerate(outward):
    z = cut_at(axis[1] + way[1] * upper[i])
    found = None
    for up in (0.008, 0.012, 0.018, 0.026, 0.036, 0.05):
        start = Vector((axis[0], axis[1], z + up)) + Vector(way) * 0.2
        hit = low_tree.ray_cast(start, -Vector(way), 0.2)
        if hit[0]:
            u, v = uv[loops[hit[2]]].mean(0)
            found = color[int(v * (SIZE - 1)), int(u * (SIZE - 1))]
            break
    ring.append(skin if found is None else found)
ring = np.array(ring)
seen = around_smooth(ring.T, 2).T
if person == 'charcoalBurner':
    # うなじの下地に元の編み髪の影を焼き込まない
    seen = c.mix(seen, skin * .78, nape)
    ring = c.mix(ring, skin * .86, nape)
# 髭、髪、襟の色を拾った所は、肌の色へ寄せる
off = np.linalg.norm(ring / np.maximum(ring.sum(1, keepdims=True), 0.05) - skin / skin.sum(), axis=1) * 6 + np.abs(ring.mean(1) - skin.mean() * 0.86) * 2.2
ring = c.mix(ring, np.broadcast_to(skin * 0.86, ring.shape), np.clip(off, 0, 1))
ring = around_smooth(ring.T, 4).T
rows, columns = int(SIZE * STRIP), int(SIZE * 0.28)
u = np.clip((np.arange(columns) / SIZE - 0.01) / 0.26, 0, 1) * AROUND
strip = np.stack([np.interp(u, np.arange(AROUND + 1), np.append(ring[:, k], ring[0, k])) for k in range(3)], -1)
t = np.clip(0.95 - (np.arange(rows) / SIZE / STRIP), 0, 0.9)[:, None, None] / 0.9
grain = c.blur(rng.normal(0, 1, (rows, columns)), 1)[..., None] * 0.018
# 生え際の髪と髭は、切り口で途切れさせず、首へぼかして消す
hair = np.stack([np.interp(u, np.arange(AROUND + 1), np.append(seen[:, k], seen[0, k])) for k in range(3)], -1)
fringe = 1 - c.smoothstep(0.02, 0.2, t[..., 0] + c.blur(rng.normal(0, 1, (rows, columns)), 2) * 0.25)
color[:rows, :columns] = np.clip(((strip[None] * (1 - 0.6 * t) + skin * 0.9 * 0.6 * t) * (1 - fringe[..., None]) + hair[None] * fringe[..., None]) * (1 - 0.28 * c.smoothstep(0.55, 1, t)) * (1 + grain), 0, 1)
flat = int(NORMAL_SIZE * STRIP)
normals[:flat] = (0.5, 0.5, 1)

parts = [(low_points, triangles, None), (neck_points, neck_faces, neck_uv)]
if 'lining' in fit:
    # 首と頭巾の間から体の中が見えないよう、暗い布を張る
    bare_tree = tree_of(body.points, faces_of_body[~removed])
    front, back = fit['lining']
    rise = front + (back - front) * (1 - np.cos(angles)) / 2
    widest = np.full(AROUND, 0.03)
    for i, way in enumerate(outward):
        # 正面は襟が開いているので張らない
        hit = bare_tree.ray_cast(Vector((*axis, rise[i])), Vector(way), 0.14)
        if hit[0] and way[1] > -0.75:
            widest[i] = hit[3]
    # 頭巾の隙間を抜けて遠くに当たった所は、隣にそろえる
    widest = np.min([np.roll(widest, k) for k in (-2, -1, 0, 1, 2)], 0)
    lining = np.array([
        [[*(axis + outward[i % AROUND, :2] * (0.03 if j == 0 else widest[i % AROUND])), rise[i % AROUND]] for i in range(AROUND + 1)] for j in range(2)
    ])
    parts.append((lining.reshape(-1, 3), grid(2, AROUND + 1), np.full((2 * (AROUND + 1), 2), (0.285, STRIP / 2))))
    color[:rows, int(SIZE * 0.275):int(SIZE * 0.295)] = (0.1, 0.09, 0.07)

# ---- 立ち襟の縁 ----
if 'edge' in spec:
    # 髪を外して乱れた襟の端に、革の縁を巻く
    bare_tree = tree_of(body.points, faces_of_body[~removed])
    limits, inner, top = fit['keep']
    sweep = np.radians(np.linspace(limits[0] - 8, 360 - limits[0] + 8, 41))
    turned = np.degrees(np.abs((sweep + np.pi) % (2 * np.pi) - np.pi))
    rise = np.interp(turned, limits, top) - 0.012
    middle = np.full(len(sweep), np.nan)
    for i, a in enumerate(sweep):
        way = Vector((np.sin(a), -np.cos(a), 0))
        near = np.interp(turned[i], limits, inner) - 0.012
        first = bare_tree.ray_cast(Vector((*axis, rise[i] - 0.012)) + way * near, way, 0.1)
        last = bare_tree.ray_cast(Vector((*axis, rise[i] - 0.012)) + way * 0.24, -way, 0.24 - near)
        if first[0] and last[0]:
            middle[i] = (near + first[3] + 0.24 - last[3]) / 2
    good = np.isfinite(middle)
    middle = np.interp(np.arange(len(sweep)), np.where(good)[0], middle[good])
    for _ in range(4):
        middle[1:-1] = (middle[:-2] + middle[1:-1] * 2 + middle[2:]) / 4
    line = np.stack([axis[0] + np.sin(sweep) * middle, axis[1] - np.cos(sweep) * middle, rise], 1)
    ROLL = 8
    thick = 0.0135 * np.clip(np.minimum(np.arange(len(sweep)), np.arange(len(sweep))[::-1]) / 3, 0.25, 1)
    edge = np.array([[line[i] + thick[i] * (np.array([np.sin(a), -np.cos(a), 0]) * np.cos(b) * 0.85 + np.array([0, 0, 1.25]) * np.sin(b)) for i, a in enumerate(sweep)] for b in np.arange(ROLL + 1) / ROLL * 2 * np.pi])
    edge_uv = np.stack(np.broadcast_arrays(0.31 + 0.6 * np.arange(len(sweep)) / (len(sweep) - 1), (0.1 + 0.8 * np.arange(ROLL + 1)[:, None] / ROLL) * STRIP), -1)
    parts.append((edge.reshape(-1, 3), grid(ROLL + 1, len(sweep)), edge_uv.reshape(-1, 2)))
    x0 = int(SIZE * 0.3)
    tint = np.array([spec['edge'] >> 16 & 255, spec['edge'] >> 8 & 255, spec['edge'] & 255]) / 255
    worn = sum(c.blur(rng.normal(0, 1, (rows, SIZE - x0)), r) * r for r in (1, 3, 8)) * 0.09
    color[:rows, x0:] = np.clip(tint * (1 + worn)[..., None], 0, 1)

# ---- 肩掛けの色 ----
if 'shawl' in spec:
    parts.append((shawl.reshape(-1, 3), grid(down, across)[:, ::-1], shawl_uv.reshape(-1, 2)))
    x0 = int(SIZE * 0.295)
    tint = np.array([spec['shawl'] >> 16 & 255, spec['shawl'] >> 8 & 255, spec['shawl'] & 255]) / 255
    yy, xx = np.mgrid[0:rows, 0:SIZE - x0]
    weave = 0.5 + 0.25 * np.sin(xx * 2.1) * np.sin(yy * 2.1) + 0.12 * np.sin(xx * 0.7 + np.sin(yy * 0.2))
    worn = sum(c.blur(rng.normal(0, 1, (rows, SIZE - x0)), r) * r for r in (2, 6, 14)) * 0.1
    shade = np.repeat(np.repeat(np.concatenate([folds[:1], folds, folds[-1:]]), 1, 0), 1, 1)
    row = np.clip((np.arange(rows) / rows - 0.03) / 0.94 * (down - 1), 0, down - 1).astype(int)
    column = np.clip(np.arange(SIZE - x0) / (SIZE - x0) * ROUND, 0, ROUND - 1).astype(int)
    hollow = 1 + 0.12 * shade[row][:, column] * (row[:, None] / down)
    border = 1 - 0.3 * (np.abs(row / (down - 1) - 0.9) < 0.035)[:, None]
    color[:rows, x0:] = np.clip(tint * ((0.74 + 0.34 * weave + worn) * hollow * border)[..., None], 0, 1)
    # 1周した所で布目がつながるよう、終わりの側へ始まりの側を写す
    first, last = int(0.31 * (SIZE - 1)), int(0.99 * (SIZE - 1))
    for i in range(48):
        color[:rows, last - i] += (color[:rows, first + i] - color[:rows, last - i]) * (1 - i / 48)
    color[:rows, last:] = color[:rows, last:last + 1]

if spec.get('plain_collar'):
    parts = parts[:2]  # 頭と首。襟は仕事着に含める

# 編み髪の付け根からうなじまで、短い髪を重ねる。首と肩掛けの UV の間に毛筋を描く
hair_part = None
if person == 'charcoalBurner':
    profile = np.array([
        (.016, .077, .083), (-.012, .094, .105), (-.034, .095, .109),
        (-.059, .089, .102), (-.079, .082, .089), (-.094, .076, .071),
        (-.104, .068, .049), (-.098, .035, .024)
    ])
    z, rx, ry = profile.T[:, :, None]
    a = np.linspace(-1.5, 1.5, 65)[None]
    curl = a + z * (1.7 + np.cos(a * 4)) + .042 * np.sin(6 * a + z * 30)
    wave = .003 * np.cos(17 * curl) + .0018 * np.sin(31 * a - z * 27)
    taper = 1 - .34 * c.smoothstep(1, 1.5, np.abs(a))
    locks = np.stack([(rx + wave) * np.sin(a) * taper, (ry + wave) * np.cos(a),
                      z + wave * 1.7 + .012 * a**2 * c.smoothstep(-.025, -.1, z)], -1)
    h, w = locks.shape[:2]
    coords = np.stack(np.broadcast_arrays(np.linspace(.285, .302, h)[:, None], np.linspace(.008, STRIP - .008, w)), -1)
    hair_part = len(parts)
    parts.append((locks.reshape(-1, 3) + target, grid(h, w)[:, ::-1], coords.reshape(-1, 2)))
    start, end = round(.28 * SIZE), round(.308 * SIZE)
    v, u = np.mgrid[:rows, :end-start]
    strands = .92 + .082 * np.sin(v * .72 + u * .21) + .063 * np.sin(v * 2.4 - u * .28)
    color[:rows, start:end] = strands[..., None] * [.29, .14, .085]

# ---- 1つのメッシュにまとめる ----
joints = len(body.joints)
head_joint = body.joints.index('Head')
remaining = np.unique(faces_of_body[~removed])
kd = KDTree(len(remaining))
for v in remaining:
    kd.insert(tuple(map(float, body.points[v])), int(v))
kd.balance()


def weights_of(points, cloth):
    out = np.zeros((len(points), joints))
    for i, p in enumerate(points):
        found = kd.find_n(tuple(map(float, p)), 6)
        share = np.array([1 / (d + 0.004) for _, _, d in found])
        out[i] = (body.weights[[v for _, v, _ in found]] * (share / share.sum())[:, None]).sum(0)
    if not cloth:
        k = c.smoothstep(-0.05, 0.015, points[:, 2] - cut_at(np.minimum(points[:, 1], axis[1] + 0.06)))[:, None]
        out = out * (1 - k)
        out[:, head_joint] += k[:, 0]
    return out


def smooth_normals(points, faces):
    # 同じ位置に重なる点は、継ぎ目が見えないよう同じ向きにする
    _, same = np.unique(points.round(6), axis=0, return_inverse=True)
    same = same.ravel()
    a, b, d = (points[faces[:, k]] for k in range(3))
    around = np.cross(b - a, d - a)
    total = np.zeros((same.max() + 1, 3))
    for k in range(3):
        np.add.at(total, same[faces[:, k]], around)
    return (total / np.maximum(np.linalg.norm(total, axis=1, keepdims=True), 1e-12))[same]


near_cut = np.where(np.abs(low_points[:, 2] - cut_at(low_points[:, 1])) < 0.02)[0]
edge_way = smooth_normals(low_points, triangles)[near_cut]
edge_kd = KDTree(len(near_cut))
for n, v in enumerate(near_cut):
    edge_kd.insert(tuple(map(float, low_points[v])), n)
edge_kd.balance()
blocks, count = [], 0
for i, (p, f, t) in enumerate(parts):
    way = smooth_normals(p, f)
    if i == 1:
        # 頭の内側に隠れる段の、面の向きを混ぜると、顎の下に線が出る
        hidden = len(INSIDE)
        way[hidden * (AROUND + 1):] = smooth_normals(p, f[AROUND * 2 * hidden:])[hidden * (AROUND + 1):]
        # 切り口では頭の面の向きを引き継ぎ、下るにつれて首の向きへ移す
        for v, q in enumerate(p):
            share = 1 - c.smoothstep(0.002, 0.026, cut_at(q[1]) - q[2])
            if share > 0:
                found = [edge_way[n] / (d + 0.003) for _, n, d in edge_kd.find_n(tuple(map(float, q)), 5)]
                mixed = way[v] * (1 - share) + np.sum(found, 0) / np.linalg.norm(np.sum(found, 0)) * share
                way[v] = mixed / np.linalg.norm(mixed)
    weights = weights_of(p, i > 1)
    if i == hair_part:
        weights[:] = 0
        weights[:, head_joint] = 1
    if t is None:
        # 画像の継ぎ目で頂点を分ける
        corners = np.concatenate([f.reshape(-1, 1), (uv[loops.reshape(-1)] * 65535).round().astype(int)], 1)
        unique, index = np.unique(corners, axis=0, return_inverse=True)
        p, way, weights, t, f = p[unique[:, 0]], way[unique[:, 0]], weights[unique[:, 0]], unique[:, 1:] / 65535, index.reshape(-1, 3)
    blocks.append((p, way, weights, t, f + count))
    count += len(p)
p, way, weights, t, f = (np.concatenate(values) for values in zip(*blocks))
order = np.argsort(-weights, 1)[:, :4]
strongest = np.take_along_axis(weights, order, 1)
strongest = np.round(strongest / strongest.sum(1, keepdims=True) * 255)
strongest[:, 0] += 255 - strongest.sum(1)
turned = np.stack([way[:, 0], way[:, 2], -way[:, 1], np.zeros(len(way))], 1)


def picture(pixels, name, quality):
    path = f'{output}.{name}.webp'
    size = pixels.shape[0]
    image = bpy.data.images.new(name, size, size, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.dstack([np.clip(pixels, 0, 1), np.ones((size, size))]).astype(np.float32).ravel())
    image.file_format = 'WEBP'
    image.save(filepath=path, quality=quality)
    data = open(path, 'rb').read()
    os.remove(path)
    return data


attributes = {
    'POSITION': (body.to_local(p).astype('<f4'), 5126, False, 'VEC3'), 'NORMAL': (np.round(turned * 127).astype('<i1'), 5120, True, 'VEC3'),
    # 画像は上から下へ並ぶ
    'TEXCOORD_0': (np.round(np.stack([t[:, 0], 1 - t[:, 1]], 1).clip(0, 1) * 65535).astype('<u2'), 5123, True, 'VEC2'),
    'JOINTS_0': (np.where(strongest > 0, order, 0).astype('u1'), 5121, False, 'VEC4'), 'WEIGHTS_0': (strongest.astype('u1'), 5121, True, 'VEC4')
}
face_count, vertex_count = write_head(
    output, person, attributes, f, picture(color, 'color', 84), picture(normals, 'normal', 80)
)

# ---- 目と肌 ----
spots = body.to_local(np.array([[x, 0, z] for x, z in eyes]))
reach = body.to_local(np.array([[half_x, 0, half_z], [0, 0, 0]]))
surface = [d for d in depths if d is not None]
json.dump({
    'eyes': [{'at': [round(float(v), 4) for v in spot[:2]], 'half': [round(float(v), 4) for v in (reach[0] - reach[1])[:2]]} for spot in spots],
    'front': round(float(body.to_local(np.array([[0, max(surface) + 0.012, 0]]))[0, 2]), 3),
    'upper': to_hex(upper_lid), 'lower': to_hex(lower_lid), 'skin': [round(float(v), 4) for v in linear(skin)]
}, open(output.replace('.glb', '.json'), 'w'))
print(person, face_count, '面', vertex_count, '点', os.path.getsize(output) // 1024, 'KB')
