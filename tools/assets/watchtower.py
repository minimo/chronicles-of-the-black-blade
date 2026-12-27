"""砦の見張り塔。外側は ruins.glb の石塔を使い、入口と矢狭間を切り開いて、中に壁沿いの螺旋階段を作る。

角度 a は正面 (-Y) を 0 とし、+X へ回る向きを正とする。階段は上から見て右回りに登るため、a の負の側へ進む。
高さはモデルの底から測る。底は地面に 1m 埋めて置く"""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Vector

import shapes as s
from carpentry import rotation
from kit import TILE, Kit

SOURCE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/models/ruins.glb')
# 外壁と切り石は元の石塔の画像。間近で見る中の壁には、目の細かい石積みを使う
WALL, TRIM, INSIDE = 'fort_wall', 'fort_trim', 'masonry'
# 画像1枚が覆う長さ。外壁の画像と同じ細かさにする
TILE.update({WALL: 9.85, TRIM: 4.47})
# TRIM の画像のうち、継ぎ目のない石の面が占める縦の範囲
PLAIN = (0.02, 0.23)

GROUND, FLOOR, TOP = 1.0, 1.25, 11.5
# 内壁の半径と、階段の内側の縁の半径
INNER, EDGE = 4.7, 3.3
# 段の数、1段の角度、入口から最初の段までの角度 (度)
STEPS, TURN, START = 56, 7.5, 30.0
RISE = (TOP - FLOOR) / STEPS
# 上の床を開ける段数。登る人の頭がつかえないだけ空ける
OPEN = 16
# この段までは床まで石を積み、そこから先は壁から持ち出す。下を人がくぐれる高さで切り替える
SOLID = 15
# 段の線から、階段の裏までの厚み
THICK = 0.3
CEILING = TOP - 0.38
DOOR = {'half': 0.85, 'spring': FLOOR + 1.85}
RAIL = 0.95
# 胸壁の低い所の中心と幅、繰り返す角度 (度)。元の石塔の形に合わせる
CRENEL = {'center': 25.0, 'half': 8.5, 'period': 45.0, 'low': 12.1, 'high': 12.95}


def ray(a):
    """a (度) の向きと、a が増える向き"""
    t = math.radians(a)
    return np.array([math.sin(t), -math.cos(t), 0.0]), np.array([math.cos(t), math.sin(t), 0.0])


def at(a, r, z):
    return ray(a)[0] * r + np.array([0, 0, z])


def angle_of(step):
    """step 段目の手前の縁の角度"""
    return -(START + TURN * step)


def line(step):
    """step 段目の手前の縁で、1つ下の段の踏み面の高さ"""
    return FLOOR + RISE * step


def in_hatch(point, margin=0.0):
    """上の床を開けた範囲か。margin だけ広げて調べる"""
    x, y = point[:2]
    r = math.hypot(x, y)
    a = math.degrees(math.atan2(x, -y))
    spare = math.degrees(margin / max(r, 0.1))
    past = (angle_of(STEPS - OPEN) - a) % 360
    return r > EDGE - margin and (past < TURN * OPEN + spare or past > 360 - spare)


# ---- 切り開く ----

def prism(a, outline):
    """a の向きへ伸びる、断面が凸多角形の柱。outline は (横, 高さ) を、横が正の側から上へ回る順に並べる"""
    out, side = ray(a)
    planes = [(np.zeros(3), -out)]
    for (u0, z0), (u1, z1) in zip(outline, [*outline[1:], outline[0]]):
        planes.append((side * u0 + [0, 0, z0], s.unit(side * (z1 - z0) + np.array([0, 0, -(u1 - u0)]))))
    return planes


def cut(mesh, planes):
    """planes の内側にある面を取り除き、開いた縁を [(点, 点), ...] で返す"""
    planes = [(Vector(co), Vector(no)) for co, no in planes]

    def touched():
        return [f for f in mesh.faces if all(any((v.co - co).dot(no) < -1e-5 for v in f.verts) for co, no in planes)]
    for co, no in planes:
        faces = touched()
        geometry = {*faces, *(e for f in faces for e in f.edges), *(v for f in faces for v in f.verts)}
        bmesh.ops.bisect_plane(mesh, geom=list(geometry), dist=1e-5, plane_co=co, plane_no=no)
    gone = {f for f in mesh.faces if all((f.calc_center_median() - co).dot(no) < 0 for co, no in planes)}
    rim = [tuple(np.array(v.co) for v in e.verts) for f in gone for e in f.edges if any(other not in gone for other in e.link_faces)]
    bmesh.ops.delete(mesh, geom=list(gone), context='FACES')
    return rim


def tunnel(k, rim, inward, center, depth=6):
    """外壁に開けた縁 rim から、inward が返す内壁の縁まで、石の面でつなぐ。center は穴の中心を通る点。
    頂点が角にしかないと、焼き込む陰が黒く潰れるので、縁に沿っても細かく分ける"""
    for a, b in rim:
        t = np.linspace(0, 1, depth)[:, None]
        pieces = max(3, math.ceil(np.linalg.norm(b - a) / 0.3))
        edge = [a + (b - a) * i / pieces for i in range(pieces + 1)]
        grid = np.stack([p + (inward(p) - p) * t for p in edge], 1)
        normal = np.cross(grid[0, 1] - grid[0, 0], grid[-1, 0] - grid[0, 0])
        run = np.linalg.norm(grid[-1, 0] - grid[0, 0])
        # 石の列が水平に並ぶよう、奥行きを画像の横に合わせる
        uv = np.stack([np.stack([t[:, 0] * run, (p[2] + p[0]) * np.ones(depth)], 1) for p in edge], 1) / TILE[INSIDE]
        k.surface(INSIDE, grid, uv, normal @ (np.asarray(center) - (a + b) / 2) < 0)


def take(k, mesh, materials, shift=0.0, keep=lambda center: True):
    """bmesh の面を、画像の位置ごと部品へ移す"""
    layer = mesh.loops.layers.uv.active
    for index, name in enumerate(materials):
        vertices, faces, uvs = [], [], []
        for face in mesh.faces:
            if face.material_index != index or not keep(face.calc_center_median()):
                continue
            faces.append(range(len(vertices), len(vertices) + len(face.verts)))
            for loop in face.loops:
                vertices.append(np.array(loop.vert.co) + [0, 0, shift])
                uvs.append(tuple(loop[layer].uv))
        if faces:
            k.add(name, vertices, faces, uvs)


def load_shell():
    """元の石塔。中央の柱は、開けた床の真ん中に残るので取り除く"""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=SOURCE)
    added = [o for o in bpy.data.objects if o not in before]
    source = next(o for o in added if o.type == 'MESH' and o.name.split('.')[0] == 'tower')
    mesh = bmesh.new()
    mesh.from_mesh(source.data)
    mesh.transform(source.matrix_world)
    names = [WALL if 'wall' in m.name else TRIM for m in source.data.materials]
    for o in added:
        bpy.data.objects.remove(o)
    bmesh.ops.remove_doubles(mesh, verts=mesh.verts, dist=1e-4)
    while len(mesh.loops.layers.uv) > 1:
        mesh.loops.layers.uv.remove(mesh.loops.layers.uv[-1])
    pillar = [f for f in mesh.faces if all(v.co.xy.length < 1.6 for v in f.verts) and max(v.co.z for v in f.verts) > TOP + 0.1]
    bmesh.ops.delete(mesh, geom=pillar, context='FACES')
    return mesh, names


def inner_wall():
    """内壁。中から見える向きに張る"""
    columns, rows = 96, 24
    around = round(2 * math.pi * INNER / TILE[INSIDE])
    mesh = bmesh.new()
    layer = mesh.loops.layers.uv.new('UVMap')
    angles, heights = np.linspace(-180, 180, columns + 1), np.linspace(FLOOR - 0.2, TOP + 0.04, rows + 1)
    vertices = [[mesh.verts.new(at(a, INNER, z)) for a in angles[:-1]] for z in heights]
    for j in range(rows):
        for i in range(columns):
            face = mesh.faces.new([vertices[j][(i + 1) % columns], vertices[j][i], vertices[j + 1][i], vertices[j + 1][(i + 1) % columns]])
            for loop, (u, v) in zip(face.loops, ((i + 1, j), (i, j), (i, j + 1), (i + 1, j + 1))):
                loop[layer].uv = (u / columns * around, heights[v] / TILE[INSIDE])
    return mesh


# ---- 石の部品 ----

def stone(k, center, size, turn=None, bevel=0.025, wobble=0.012):
    """切り石。画像の継ぎ目のない所だけを使う"""
    k.box(TRIM, center, size, turn, bevel=bevel, wobble=wobble, step=20)
    material, vertices, faces, uvs = k.parts[-1]
    uvs = uvs[:, ::-1].copy()
    for face in faces:
        index = list(face)
        low, high = uvs[index, 1].min(), uvs[index, 1].max()
        room = PLAIN[1] - PLAIN[0]
        shrink = min(1, room / max(high - low, 1e-6))
        uvs[index, 1] = PLAIN[0] + (uvs[index, 1] - low) * shrink + k.rng.uniform(0, 1) * (room - (high - low) * shrink)
    k.parts[-1] = (material, vertices, faces, uvs)


def facing(a):
    """a の向きを部品の -Y に合わせる回転"""
    return rotation('Z', a)


def doorway(k, shell, wall):
    half, spring = DOOR['half'], DOOR['spring']
    arch = [(half * math.cos(t), spring + half * math.sin(t)) for t in np.linspace(0, math.pi, 11)]
    outline = [(half, GROUND - 0.2), *arch, (-half, GROUND - 0.2)]
    rim = cut(shell, prism(0, outline))
    cut(wall, prism(0, outline))
    tunnel(k, rim, lambda p: np.array([p[0], -math.sqrt(INNER ** 2 - p[0] ** 2), p[2]]), (0, -6.3, FLOOR + 1.3), 9)
    # 外へ張り出す石の枠。土台の段差を隠す
    for sign in (-1, 1):
        for i in range(5):
            width = 0.46 if i % 2 else 0.34
            stone(k, (sign * (half + width / 2 - 0.02), -7.5, GROUND - 0.1 + 0.44 * (i + 0.5)), (width, 1.1 + 0.04 * (i % 2), 0.43))
        k.solid_box((sign * (half + 0.2), -7.5, 2.0), (0.4, 1.1, 2.2))
    for i in range(9):
        t = math.pi * (i + 0.5) / 9
        length = 0.54 if i == 4 else 0.44
        middle = half - 0.01 + length / 2
        stone(k, (0, 0, 0), (length, 1.02, math.pi / 9 * middle - 0.012))
        # 隙間が空かないよう、外側ほど幅の広いくさび形にする
        material, vertices, faces, uvs = k.parts.pop()
        vertices[:, 2] *= (middle + vertices[:, 0]) / middle
        vertices = vertices @ rotation('Y', -math.degrees(t)).T + [math.cos(t) * middle, -7.42 - 0.03 * (i % 2), spring + 0.02 + math.sin(t) * middle]
        k.add(material, vertices, faces, uvs)
    for low, high, near, far in ((GROUND - 0.3, FLOOR, 4.55, 8.0), (GROUND - 0.3, (GROUND + FLOOR) / 2, 7.9, 8.45)):
        for i in range(round((far - near) / 0.7)):
            depth = (far - near) / round((far - near) / 0.7)
            stone(k, (0, -near - (i + 0.5) * depth, (low + high) / 2), (half * 2 + 0.3, depth - 0.012, high - low), wobble=0.005)
        k.solid_box((0, -(near + far) / 2, (low + high) / 2), (half * 2 + 0.3, far - near, high - low))


def slit(k, shell, wall, a, z):
    """矢狭間。外は細く、中へ向かって広がる"""
    narrow, wide = (0.15, 0.62), (0.46, 0.84)
    box = lambda size: [(size[0], z - size[1]), (size[0], z + size[1]), (-size[0], z + size[1]), (-size[0], z - size[1])]
    rim = cut(shell, prism(a, box(narrow)))
    cut(wall, prism(a, box(wide)))
    out, side = ray(a)

    def inward(p):
        u, v = (p @ side) * wide[0] / narrow[0], z + (p[2] - z) * wide[1] / narrow[1]
        return side * u + out * math.sqrt(INNER ** 2 - u ** 2) + np.array([0, 0, v])
    tunnel(k, rim, inward, out * 6 + np.array([0, 0, z]))
    reach = np.mean([math.hypot(*p[:2]) for edge in rim for p in edge])
    lean = facing(a) @ rotation('X', -5.3)
    place = lambda u, v: out * reach + side * u + np.array([0, 0, z]) + lean @ np.array([0, 0.06, v])
    for sign in (-1, 1):
        stone(k, place(0, sign * (narrow[1] + 0.12)), (0.86, 0.3, 0.24), lean)
        for i in range(3):
            width = 0.3 if i % 2 else 0.22
            stone(k, place(sign * (narrow[0] + width / 2), (i - 1) * 0.413), (width, 0.28, 0.4), lean)


def staircase(k):
    rng = k.rng
    radii = np.linspace(EDGE, INNER + 0.05, 5)
    # 踏み面は、よく踏まれる中ほどがすり減っている
    worn = np.array([0.0, 0.012, 0.02, 0.01, 0.0])
    for i in range(STEPS):
        front, back, top = angle_of(i), angle_of(i + 1), line(i + 1)
        tilt, lip = rng.uniform(-0.006, 0.006), rng.uniform(0.2, 0.55)
        depth = rng.uniform(0.6, 1.3)
        tread = np.array([[at(a, r, top - w * depth + tilt * (r - 4) * (i < STEPS - 1)) for r, w in zip(radii, worn)] for a in (front + lip, (front + back) / 2, back)])
        shift = rng.uniform(0, 1), rng.uniform(PLAIN[0], PLAIN[1] - 0.14)
        run = np.array([0, 0.5, 1]) * math.radians(TURN) * 4 / TILE[TRIM]
        k.surface(TRIM, tread, [[(shift[0] + r / TILE[TRIM], shift[1] + d) for r in radii] for d in run], True)
        # 蹴込み。踏み面の縁を少し張り出させる
        edge = tread[0, :, 2]
        riser = np.array([
            [at(front + lip, r, z) for r, z in zip(radii, edge)], [at(front + lip, r, z - 0.055) for r, z in zip(radii, edge)],
            [at(front + 0.04, r, z - 0.06) for r, z in zip(radii, edge)], [at(front + 0.04, r, line(i) - 0.03) for r in radii]
        ])
        rows = (0, 0.055, 0.07, RISE + 0.03)
        k.surface(TRIM, riser, [[(shift[0] + r / TILE[TRIM], shift[1] + d / TILE[TRIM]) for r in radii] for d in rows])
        # 吹き抜けの側
        base = [FLOOR - 0.1] * 2 if i < SOLID else [line(i) - THICK, line(i + 1) - THICK]
        crown = tread[0, 0, 2], tread[2, 0, 2]
        face = np.array([[at(a, EDGE, low + (high - low) * t) for a, low, high in ((front + lip, base[0], crown[0]), (back, base[1], crown[1]))] for t in (0, 0.5, 1)])
        uv = [[(-math.radians(a) * EDGE / TILE[INSIDE], p[2] / TILE[INSIDE]) for a, p in zip((front, back), row)] for row in face]
        k.surface(INSIDE, face, uv, True)
        low = [FLOOR - 0.2] * 2 if i < SOLID else base
        k.solid_hull([at(a, r, z) for a, bottom in ((front, low[0]), (back, low[1])) for r in (EDGE, INNER + 0.1) for z in (bottom, top)])
    # 裏側と、石積みが終わる所の面
    steps = np.arange(SOLID, STEPS + 1)
    under = np.array([[at(angle_of(i), r, line(i) - THICK) for r in radii] for i in steps])
    k.surface(INSIDE, under, [[(math.radians(TURN) * 4 * i / TILE[INSIDE], 0.4 + r / TILE[INSIDE]) for r in radii] for i in steps])
    end = np.array([[at(angle_of(SOLID), r, z) for r in radii] for z in np.linspace(FLOOR - 0.1, line(SOLID) - THICK, 5)])
    k.surface(INSIDE, end, [[(r / TILE[INSIDE], p[2] / TILE[INSIDE]) for r, p in zip(radii, row)] for row in end])
    # 持ち送りの石
    for i in range(SOLID + 2, STEPS - 1, 4):
        a, z = angle_of(i + 0.5), line(i + 0.5) - THICK
        stone(k, at(a, 4.35, z - 0.1), (0.3, 0.9, 0.3), facing(a))
        stone(k, at(a, 4.52, z - 0.34), (0.28, 0.5, 0.26), facing(a))


def railing(k, points, heights=(RAIL, 0.5), post=1.02):
    """足元の点を結ぶ手すり。当たり判定は一番上の横木だけに付ける"""
    up = lambda p, z: np.asarray(p) + [0, 0, z]
    for p in points:
        k.log(up(p, -0.08), up(p, post), 0.05, segments=8, rows=3)
    for p, q in zip(points, points[1:]):
        for z in heights:
            along = s.unit(np.asarray(q) - p) * 0.07
            k.log(up(p, z) - along, up(q, z) + along, 0.038, segments=7, rows=3)
        k.solid_bar(up(p, heights[0]), up(q, heights[0]), 0.05)


def upper_floor(k, shell):
    """階段の出口を開けた、上の床"""
    first = STEPS - OPEN
    for i in range(first, STEPS):
        a, b = angle_of(i), angle_of(i + 1)
        corners = [at(a, EDGE, 0), at(b, EDGE, 0), at(b, INNER, 0), at(a, INNER, 0)]
        middle = sum(corners) / 4
        planes = [(np.array([0, 0, TOP - 0.2]), np.array([0, 0, -1.0])), (np.array([0, 0, TOP + 0.2]), np.array([0, 0, 1.0]))]
        for p, q in zip(corners, [*corners[1:], corners[0]]):
            normal = s.unit(np.cross(q - p, [0, 0, 1.0]))
            planes.append((p, normal if normal @ (middle - p) < 0 else -normal))
        cut(shell, planes)
    # 下から見える板と、それを受ける梁。階段の口は避ける
    closed = 360 - TURN * OPEN
    flat = lambda grid: np.asarray(grid)[..., :2] / TILE['planks']
    disc = np.array([[at(a, r, CEILING) for a in np.linspace(0, 360, 49)] for r in np.linspace(0, EDGE, 6)])
    ring = np.array([[at(angle_of(first) + a, r, CEILING) for a in np.linspace(0, closed, 33)] for r in np.linspace(EDGE, INNER + 0.05, 4)])
    for grid in (disc, ring):
        k.surface('planks', grid, flat(grid), True)
    out, side = ray(angle_of(first + OPEN / 2))
    for offset in (-3.1, -0.65, 1.9):
        reach = math.sqrt((INNER + 0.1) ** 2 - offset ** 2)
        k.beam(out * offset - side * reach + [0, 0, CEILING - 0.36], out * offset + side * reach + [0, 0, CEILING - 0.36], 0.3, 0.36, step=0.8)
    for offset in np.arange(-4.2, 4.3, 0.84):
        reach = math.sqrt((INNER + 0.1) ** 2 - offset ** 2)
        far = next((d for d in np.arange(-reach, reach, 0.05) if in_hatch(out * d + side * offset, 0.12)), reach)
        if far + reach > 0.6:
            k.beam(side * offset - out * reach + [0, 0, CEILING - 0.09], side * offset + out * far + [0, 0, CEILING - 0.09], 0.15, 0.18, step=0.9)
    # 口を縁取る材
    for i in range(0, OPEN, 2):
        a, b = angle_of(first + i), angle_of(first + i + 2)
        k.beam(at(a, EDGE - 0.07, TOP - 0.2), at(b, EDGE - 0.07, TOP - 0.2), 0.14, 0.37)
    a = angle_of(first) + 1.0
    k.beam(at(a, EDGE - 0.1, TOP - 0.2), at(a, INNER + 0.05, TOP - 0.2), 0.14, 0.37)

    k.solid_cylinder((0, 0, CEILING), EDGE, TOP - CEILING)
    count = round(closed / 12)
    for i in range(count):
        a, b = (angle_of(first) + closed * (i + n) / count for n in (0, 1))
        k.solid_hull([at(x, r, z) for x in (a, b) for r in (EDGE - 0.1, INNER + 0.2) for z in (CEILING, TOP)])
    guard = [at(a, EDGE - 0.14, TOP) for a in np.linspace(angle_of(STEPS), angle_of(first) + 2.6, 6)]
    railing(k, [*guard, at(angle_of(first) + 1.9, INNER - 0.06, TOP)])


def solid_walls(k):
    """壁の当たり判定。入口だけを空ける"""
    half = DOOR['half']
    outer = lambda z: 7.92 - 0.1 * z if z < 1.6 else float(np.interp(z, [1.6, 2.77, 11.3], [7.6, 7.15, 6.36]))
    count = 28
    edge = lambda r, sign: np.array([sign * half, -math.sqrt(r ** 2 - half ** 2), 0])
    gap = math.degrees(math.asin(half / 7.0))
    corners = np.linspace(gap, 360 - gap, count + 1)
    for i, (a, b) in enumerate(zip(corners, corners[1:])):
        for low, high in ((0.0, 2.77), (2.77, TOP)):
            points = []
            for a_, end in ((a, 1 if i == 0 else 0), (b, -1 if i == count - 1 else 0)):
                for r, z in ((INNER, low), (outer(low), low), (INNER, high), (outer(high), high)):
                    points.append(edge(r, end) + [0, 0, z] if end else at(a_, r, z))
            k.solid_hull(points)
    low = DOOR['spring'] + half * 0.8
    k.solid_hull([edge(r, sign) + [0, 0, z] for sign in (-1, 1) for r, z in ((INNER, low), (outer(low), low), (INNER, TOP), (outer(TOP), TOP))])
    # 胸壁
    center, width, period = CRENEL['center'], CRENEL['half'], CRENEL['period']
    for i in range(round(360 / period)):
        low = center + i * period
        rest = (period - width * 2) / 2
        for a, b, top in (
            (low - width, low + width, CRENEL['low']), (low + width, low + width + rest, CRENEL['high']),
            (low + width + rest, low + width + rest * 2, CRENEL['high'])
        ):
            k.solid_hull([at(x, r, z) for x in (a, b) for r in (INNER + 0.1, 6.3) for z in (TOP - 0.2, top)])


def sconce(k, a, z):
    """壁に掛けた松明。火の位置を控える"""
    out = ray(a)[0]
    up = np.array([0, 0, 1.0])
    root, tip = out * (INNER - 0.02) + up * (z - 0.34), out * (INNER - 0.3) + up * (z - 0.02)
    k.box('iron', out * (INNER - 0.015) + up * (z - 0.3), (0.12, 0.03, 0.3), facing(a), bevel=0.006, wobble=0)
    k.beam(out * INNER + up * (z - 0.24), out * (INNER - 0.24) + up * (z - 0.18), 0.03, 0.03, 'iron')
    k.log(root + out * -0.06, tip, 0.026, segments=7, rows=3)
    k.lathe('iron', [(0.035, -0.12), (0.07, -0.03), (0.085, 0.03)], tip, 10)
    k.lathe('coal', [(0.08, 0.0), (0.05, 0.05), (0.002, 0.07)], tip, 9, rough=0.1)
    return tip + up * 0.05


def den(k):
    """ねぐらにした略奪者の持ち物。床の中央の焚き火と、壁際の寝床と荷"""
    rng = k.rng
    # 石畳の円い縁取りの中
    x, y = 0.0, 0.0
    for i in range(10):
        a = i * 36
        stone(k, at(a, 0.56, FLOOR + 0.06), (0.33, 0.2, rng.uniform(0.15, 0.21)), facing(a + rng.uniform(-9, 9)), bevel=0.05, wobble=0.035)
    k.lathe('coal', [(0.44, 0.0), (0.3, 0.05), (0.001, 0.08)], (x, y, FLOOR), 14, rough=0.12)
    for i in range(5):
        t = i / 5 * 2 * math.pi + 0.3
        k.log((x + math.sin(t) * 0.4, y - math.cos(t) * 0.4, FLOOR + 0.06), (x - math.sin(t) * 0.06, y + math.cos(t) * 0.06, FLOOR + 0.3), 0.045, segments=7, rows=3)
    k.mark('hearth', (x, y, FLOOR + 0.1))
    k.solid_cylinder((x, y, FLOOR), 0.62, 0.24)
    for a, r, turn in ((78, 3.45, 12), (118, 3.4, -8)):
        center, spin = at(a, r, FLOOR), facing(a + 90 + turn)
        v, u = np.meshgrid(np.linspace(0, 1, 13), np.linspace(0, 1, 7), indexing='ij')
        lift = 0.07 * np.sin(np.pi * np.clip(u, 0.02, 0.98)) ** 0.4 * np.sin(np.pi * np.clip(v, 0.02, 0.98)) ** 0.3
        pad = np.stack([(u - 0.5) * 0.78, (v - 0.5) * 1.8, lift + 0.012 * np.sin(u * 9 + v * 13)], -1)
        k.surface('hide', pad @ spin.T + center, np.stack([u * 0.5, v * 1.1], -1))
        roll = [np.array([side, -0.74, 0.12]) @ spin.T + center for side in (-0.36, 0.36)]
        k.log(roll[0], roll[1], 0.115, 'cloth', 11, rough=0.1)
    for a, r, z, size, turn in ((158, 4.05, 0, (0.8, 0.52, 0.5), 8), (172, 4.1, 0, (0.62, 0.5, 0.46), -14), (163, 4.08, 0.5, (0.6, 0.44, 0.4), 22)):
        crate(k, at(a, r, FLOOR + z), size, a + turn)
    # 外れて壁に立てかけた、入口の戸
    lean = facing(35) @ rotation('X', 10)
    for i in range(5):
        k.box('planks', at(35, 4.28, FLOOR + 1.08) + lean @ np.array([(i - 2) * 0.24, 0, -0.05 * (i % 2)]), (0.23, 0.06, 2.15 - 0.09 * (i % 3)), lean, bevel=0.01, grain=2)
    for z in (-0.7, 0.62):
        k.box('iron', at(35, 4.28, FLOOR + 1.08) + lean @ np.array([0.02, -0.04, z]), (1.12, 0.014, 0.07), lean, bevel=0.004, wobble=0)
    k.solid_box(at(35, 4.32, FLOOR + 1.0), (1.2, 0.5, 2.0), math.radians(35))
    # 崩れた石
    for a, r, size in ((205, 3.9, 0.34), (199, 4.3, 0.24), (212, 4.3, 0.2), (54, 4.4, 0.2), (20, 4.35, 0.16)):
        k.rock('rock', at(a, r, FLOOR - 0.02), (size, size * 0.8, size * 0.7), rng.uniform(0, 6), rough=0.18, sides=7, top=0.7, rows=3)


def crate(k, foot, size, turn):
    width, depth, height = size
    spin = facing(turn)
    put = lambda x, y, z: np.asarray(foot) + spin @ np.array([x, y, z])
    boards = 4
    for i in range(boards):
        z = (i + 0.5) * height / boards
        for sign in (-1, 1):
            k.box('planks', put(0, sign * (depth / 2 - 0.012), z), (width, 0.024, height / boards - 0.01), spin, bevel=0.004, wobble=0.002)
            k.box('planks', put(sign * (width / 2 - 0.012), 0, z), (0.024, depth - 0.05, height / boards - 0.01), spin, bevel=0.004, wobble=0.002)
    for i in range(3):
        k.box('planks', put((i - 1) * width / 3, 0, height + 0.01), (width / 3 - 0.008, depth + 0.02, 0.024), spin, bevel=0.004, wobble=0.002)
    for x in (-1, 1):
        for y in (-1, 1):
            k.box('timber', put(x * width / 2, y * depth / 2, height / 2), (0.055, 0.055, height + 0.01), spin, bevel=0.008, wobble=0.002)
    k.solid_box(put(0, 0, height / 2), (width, depth, height), math.radians(turn))


def beacon(k):
    """屋上の、火の絶えた狼煙台"""
    for row, (count, r) in enumerate(((9, 0.62), (8, 0.58))):
        for i in range(count):
            a = (i + row * 0.5) / count * 360
            stone(k, at(a, r, TOP + 0.13 + row * 0.24), (2 * math.pi * r / count + 0.02, 0.32, 0.24), facing(a), bevel=0.04, wobble=0.03)
    k.lathe('coal', [(0.5, 0.36), (0.3, 0.44), (0.001, 0.47)], (0, 0, TOP), 14, rough=0.1)
    for t, length in ((0.4, 0.8), (1.9, 0.66), (2.7, 0.74)):
        x, y = math.sin(t) * length / 2, math.cos(t) * length / 2
        k.log((-x, -y, TOP + 0.47), (x, y, TOP + 0.55), 0.05, 'coal', 7, rows=3)
    k.solid_cylinder((0, 0, TOP), 0.78, 0.5)


def watchtower():
    k = Kit('watchtower', 97)
    shell, names = load_shell()
    wall = inner_wall()
    doorway(k, shell, wall)
    for step in (10, 20, 30, 39):
        slit(k, shell, wall, angle_of(step + 0.5), line(step) + 1.6)
    slit(k, shell, wall, 100, FLOOR + 2.5)
    # 下の床にも、屋上と同じ石畳を敷く
    take(k, shell, names, FLOOR - TOP, lambda c: abs(c.z - TOP) < 0.06 and c.xy.length < INNER + 0.1)
    upper_floor(k, shell)
    take(k, shell, names)
    # 中央の柱を外した跡に残る、床の継ぎ目を塞ぐ
    for z in (FLOOR, TOP):
        k.lathe(TRIM, [(1.6, z - 0.025), (0.8, z - 0.025)], segments=32)
    take(k, wall, [INSIDE])
    staircase(k)
    railing(k, [at(angle_of(i + 0.5), EDGE + 0.09, line(i + 1)) for i in range(1, STEPS - 2, 4)] + [at(angle_of(STEPS) + 1.2, EDGE + 0.09, TOP)])
    solid_walls(k)
    # 石の床は、塔が地面を塞ぐ範囲も表す
    k.solid_cylinder((0, 0, GROUND - 1.5), 7.7, FLOOR - GROUND + 1.5)
    den(k)
    beacon(k)
    # 登る人を後ろから映すカメラの前を炎が塞がないよう、頭よりずっと高く掛ける
    k.points['lamps'] = [[round(float(v), 3) for v in (x, z, -y)] for x, y, z in (sconce(k, angle_of(i), line(i) + up) for i, up in ((6, 3.3), (24, 3.3), (34.5, 2.7)))]
    # 広さは内壁に接する四角で表す。角は厚い壁の中に収まる。上の床へ頭を出したら、外にいるとみなす
    k.room = {'width': INNER * 2, 'depth': INNER * 2, 'floor': FLOOR, 'height': 9.2}
    k.inside = lambda p: (np.hypot(p[:, 0], p[:, 1]) < INNER + 0.01) & (p[:, 2] < TOP - 0.05)
    return k


BUILDERS = {'watchtower': watchtower}
