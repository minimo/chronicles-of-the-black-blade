"""建物を組み立てる部品。Blender の座標 (Z が上、正面 -Y) で作り、当たり判定も同じ寸法から控える"""
import json
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
import shapes as s

# 画像1枚が覆う長さ (m)
TILE = {
    'timber': 1.5, 'planks': 2.1, 'thatch': 2.2, 'hay': 1.1, 'plaster': 3.2, 'masonry': 2.4, 'cloth': 1.6, 'linen': 1.6, 'bronze': 1.8, 'bone': 1.6, 'iron': 0.8,
    'rock': 2.6, 'pale': 2.6, 'black': 2.6, 'soil': 1.7, 'clay': 1.2, 'glaze': 1.2, 'hide': 1.6
}
# 部屋の中の物に残す明るさ。外の光が届かない分を、頂点の色で暗くする
INDOOR_SHADE = 0.62


def noise3(p, scale, seed=0):
    """位置に応じたなめらかな乱数 (-1 から 1)"""
    p = np.asarray(p) * scale + 57.3
    return (s.fractal(p[..., 0] + p[..., 2] * 0.71, p[..., 1] - p[..., 2] * 0.63, seed, 2) - 0.5) * 2


class Kit:
    """1つの建物。部品を材質ごとに貯める"""

    def __init__(self, name, seed=1):
        self.name = name
        self.rng = np.random.default_rng(seed)
        self.parts = []
        self.solid = {'boxes': [], 'cylinders': [], 'hulls': [], 'bars': []}
        # 描画と進行へ渡す、煙突や炉の位置、戸、部屋の広さ
        self.points, self.doors, self.room = {}, [], None
        # 人が使う寝台と腰掛け。足元か寝る面の中心と、体の向き
        self.beds, self.seats = [], []
        # 部屋の中にあるか。inside は、頂点ごとに部屋の内側の面かどうかを返す関数。shell は一緒に陰を計算する家の名前
        self.indoor, self.inside, self.shell = False, None, None
        # 足元に地面がない物か。陰を計算するときに、地面を置かない
        self.aloft = False

    def add(self, material, vertices, faces, uvs):
        self.parts.append((material, np.asarray(vertices, float), [tuple(f) for f in faces], np.asarray(uvs, float)))

    # ---- 形 ----

    def box(self, material, center, size, turn=None, bevel=0.014, wobble=0.006, step=0.6, grain=None):
        """角を落とした直方体。画像の縦を最も長い辺に合わせる。turn は 3x3 の回転"""
        size = np.asarray(size, float)
        mesh = bmesh.new()
        bmesh.ops.create_cube(mesh, size=1)
        for v in mesh.verts:
            v.co = Vector(np.array(v.co) * size)
        for axis in range(3):
            for i in range(1, int(size[axis] / step) + 1):
                n = Vector([1.0 if k == axis else 0.0 for k in range(3)])
                at = n * (-size[axis] / 2 + size[axis] * i / (int(size[axis] / step) + 1))
                bmesh.ops.bisect_plane(mesh, geom=[*mesh.verts, *mesh.edges, *mesh.faces], plane_co=at, plane_no=n)
        corner = [e for e in mesh.edges if e.is_manifold and e.calc_face_angle() > 1]
        if bevel:
            bmesh.ops.bevel(mesh, geom=corner, offset=min(bevel, size.min() * 0.3), segments=1, affect='EDGES')
        mesh.normal_update()
        long_axis = int(np.argmax(size)) if grain is None else grain
        tile, shift = TILE.get(material, 1.0), self.rng.uniform(0, 1, 2)
        vertices, faces, uvs = [], [], []
        for face in mesh.faces:
            n = np.abs(np.array(face.normal))
            facing = int(np.argmax(n))
            axes = [a for a in range(3) if a != facing]
            v_axis = long_axis if long_axis in axes else axes[1]
            u_axis = next(a for a in axes if a != v_axis)
            faces.append(range(len(vertices), len(vertices) + len(face.verts)))
            for v in face.verts:
                vertices.append(np.array(v.co))
                uvs.append((v.co[u_axis] / tile + shift[0] + facing * 0.31, v.co[v_axis] / tile + shift[1]))
        mesh.free()
        vertices = np.array(vertices)
        if wobble:
            seed = int(self.rng.integers(1000))
            for axis in range(3):
                vertices[:, axis] += noise3(vertices + seed, 1.7, seed + axis) * wobble
        if turn is not None:
            vertices = vertices @ np.asarray(turn).T
        self.add(material, vertices + np.asarray(center, float), faces, uvs)

    def beam(self, a, b, width, height, material='timber', roll=(0, 0, 1), **options):
        """a から b へ渡す角材"""
        a, b = np.asarray(a, float), np.asarray(b, float)
        along = s.unit(b - a)
        up = np.asarray(roll, float)
        if abs(along @ up) > 0.95:
            up = np.array([0, 1.0, 0])
        side = s.unit(np.cross(along, up))
        self.box(material, (a + b) / 2, (width, np.linalg.norm(b - a), height), np.stack([side, along, np.cross(side, along)], 1), **options)

    def tube(self, material, path, radii, segments, **options):
        """曲線に沿った管。表が外を向くよう、面の並びを返す"""
        vertices, faces, uvs = s.tube(path, radii, segments, tile=TILE.get(material, 1.0), **options)
        self.add(material, vertices, [f[::-1] for f in faces], uvs + self.rng.uniform(0, 1, 2))
        return vertices

    def log(self, a, b, radius, material='timber', segments=9, point=0.0, taper=1.0, rough=0.06, rows=None):
        """丸太。point は b の側を尖らせる長さ"""
        a, b = np.asarray(a, float), np.asarray(b, float)
        length = np.linalg.norm(b - a)
        n = rows or max(3, int(length / 0.5) + 2)
        t = np.linspace(0, 1, n)
        radii = radius * (1 + (taper - 1) * t)
        if point:
            t = np.concatenate([t[:-1] * (1 - point / length), [1 - point / length, 1]])
            radii = np.concatenate([radii[:-1], [radius * taper, radius * 0.12]])
        seed = int(self.rng.integers(1000))
        path = a + (b - a) * t[:, None]
        vertices = self.tube(material, path, radii, segments, up=(0.3, 0.2, 1),
                             bump=lambda f, angle: 1 + rough * noise3([math.cos(angle), math.sin(angle), f * length], 1.3, seed))
        for end, reverse in ((0, True), (len(path) - 1, False)):
            ring = vertices[end * (segments + 1):end * (segments + 1) + segments]
            cap = list(range(segments))
            self.add(material, ring, [cap if reverse else cap[::-1]], ring[:, :2] / TILE.get(material, 1.0))

    def surface(self, material, grid, uvs, flip=False):
        """(行, 列, 3) の点を張った面"""
        grid = np.asarray(grid, float)
        rows, columns = grid.shape[:2]
        faces = s.grid_faces(rows, columns)
        self.add(material, grid.reshape(-1, 3), [f[::-1] for f in faces] if flip else faces, np.asarray(uvs, float).reshape(-1, 2))

    def wall(self, material, a, b, height, base=0.0, top=None, bulge=0.018, step=0.3, flip=False):
        """a から b へ立てた壁の外側の面。top(割合) を渡すと、上端を屋根の形に合わせる"""
        a, b = np.array([*a, 0.0]), np.array([*b, 0.0])
        length = np.linalg.norm(b - a)
        out = s.unit(np.cross(b - a, [0, 0, 1.0]))
        columns, rows = int(length / step) + 2, int((height if top is None else 3) / step) + 2
        u = np.linspace(0, 1, columns)
        ceiling = np.full(columns, height) if top is None else np.array([top(x) for x in u])
        v = np.linspace(0, 1, rows)[:, None]
        z = base + v * ceiling
        points = a + (b - a) * u[None, :, None] + np.stack([z * 0, z * 0, z], -1)
        points += out * (noise3(points, 0.8, int(self.rng.integers(99))) * bulge)[..., None]
        uv = np.stack([np.broadcast_to(u * length, z.shape), z], -1) / TILE.get(material, 1.0) + self.rng.uniform(0, 1, 2)
        self.surface(material, points, uv, flip)

    def lathe(self, material, profile, center=(0, 0, 0), segments=24, rough=0.0, turn=None, squash=1.0):
        """輪郭 [(半径, 高さ), ...] を回した形"""
        seed = int(self.rng.integers(1000))
        profile = np.asarray(profile, float)
        length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(profile, axis=0), axis=1))])
        around = max(1, round(2 * np.pi * profile[:, 0].max() / TILE.get(material, 1.0)))
        grid, uvs = [], []
        for (r, z), d in zip(profile, length):
            angle = np.linspace(0, 2 * np.pi, segments + 1)
            point = np.stack([np.sin(angle) * r, -np.cos(angle) * r * squash, np.full_like(angle, z)], 1)
            wave = np.stack([np.sin(angle), np.cos(angle), np.full_like(angle, z)], 1)
            grid.append(point * (1 + noise3(wave, 1.9, seed) * rough)[:, None] if rough else point)
            uvs.append(np.stack([angle / (2 * np.pi) * around, np.full_like(angle, d / TILE.get(material, 1.0))], 1))
        grid = np.array(grid)
        if turn is not None:
            grid = grid @ np.asarray(turn).T
        self.surface(material, grid + np.asarray(center, float), uvs)

    def rock(self, material, center, size, turn=0.0, lean=(0, 0), rough=0.1, sides=9, top=0.55, rows=9):
        """削り残した立石。上へ向かって細くなり、面ごとに平らに割れている"""
        rng = self.rng
        seed = int(rng.integers(1000))
        w, d, h = size
        angles = np.sort((np.arange(sides) + rng.uniform(-0.28, 0.28, sides)) / sides * 2 * np.pi)
        radius = rng.uniform(0.84, 1.08, sides)
        grid, uvs = [], []
        for j in range(rows + 1):
            t = j / rows
            shrink = 1 - (1 - top) * t ** 1.5 - 0.35 * max(0, t - 0.86) / 0.14
            points = []
            for a, r in zip([*angles, angles[0] + 2 * np.pi], [*radius, radius[0]]):
                p = np.array([np.sin(a) * w / 2 * r * shrink, -np.cos(a) * d / 2 * r * shrink, h * t - 0.35 * (1 - t)])
                p[:2] *= 1 + noise3([np.sin(a), np.cos(a), t * h], 1.1, seed) * rough
                points.append(p + [lean[0] * t * h, lean[1] * t * h, 0])
            grid.append(points)
            uvs.append([(k / sides * max(1, round((w + d) * 1.6 / TILE.get(material, 1.0))), t * h / TILE.get(material, 1.0)) for k in range(sides + 1)])
        rotation = np.array(Matrix.Rotation(turn, 3, 'Z'))
        grid = np.array(grid) @ rotation.T + np.asarray(center, float)
        self.surface(material, grid, np.array(uvs) + rng.uniform(0, 1, 2))
        crown = grid[-1][:-1]
        peak = crown.mean(0) + [0, 0, 0.08 * min(w, d)]
        self.add(material, [*crown, peak], [(k, (k + 1) % sides, sides) for k in range(sides)], np.array([*crown, peak])[:, :2] / TILE.get(material, 1.0))

    # ---- 当たり判定 ----

    def solid_box(self, center, size, yaw=0.0):
        """yaw は glTF の水平角。Blender の Z まわりの回転と同じ向き"""
        x, y, z = center
        self.solid['boxes'].append([*(round(float(v), 3) for v in (x, z, -y, size[0], size[2], size[1])), round(float(yaw), 4)])

    def solid_cylinder(self, center, radius, height):
        """center は底面の中心"""
        x, y, z = center
        self.solid['cylinders'].append([round(float(v), 3) for v in (x, z + height / 2, -y, radius, height)])

    def solid_hull(self, points):
        self.solid['hulls'].append([[round(float(x), 3), round(float(z), 3), round(float(-y), 3)] for x, y, z in points])

    def solid_bar(self, a, b, radius):
        """手すりなどの細い棒。人は止まるが、カメラと視線は遮らず、地面を塞ぐ範囲にも数えない"""
        self.solid['bars'].append([round(float(v), 3) for x, y, z in (a, b) for v in (x, z, -y)] + [radius])

    # ---- 描画と進行へ渡す位置 ----

    def mark(self, name, point):
        x, y, z = point
        self.points[name] = [round(float(v), 3) for v in (x, z, -y)]

    def ladder(self, foot, spacing, rungs, lean, grip, top, landing):
        """登れる梯子。正面 (-Y) から奥へ向かって登る。

        foot は一番下の横木の中央、spacing は横木の上下の間隔、lean は1m登るごとに奥へ寄る長さ、
        grip は中央から縦木までの幅、top は縦木の上端の高さ、landing は登り切って立つ所"""
        at = lambda x, y, z: [round(float(v), 3) for v in (x, z, -y)]
        self.points['ladder'] = {
            'foot': at(*foot), 'spacing': spacing, 'rungs': rungs, 'lean': round(float(lean), 4), 'grip': grip,
            'top': round(float(top), 3), 'landing': at(*landing)
        }

    def door(self, model, hinge, turn, swing, width, height):
        """hinge は蝶番の足元。turn は閉じたときの向き (度)、swing は開く向き"""
        x, y, z = hinge
        self.doors.append({
            'model': model, 'x': round(float(x), 3), 'y': round(float(z), 3), 'z': round(float(-y), 3),
            'yaw': round(math.radians(turn), 4), 'swing': swing, 'width': width, 'height': height
        })

    def spot(self, places, point, turn, *size):
        """人が使う場所を places (beds か seats) に加える。turn は、座れば体の正面、寝れば足の向く側 (度)。0 で正面の -Y。size は寝台の幅"""
        x, y, z = point
        places.append([*(round(float(v), 3) for v in (x, z, -y)), round(math.radians(turn), 4), *size])

    # ---- 書き出し ----

    def build(self):
        names = list(dict.fromkeys(p[0] for p in self.parts))
        vertices, faces, uvs, slots = [], [], [], []
        start = 0
        for material, v, f, uv in self.parts:
            vertices.append(v)
            uvs.append(uv)
            faces += [tuple(i + start for i in face) for face in f]
            slots += [names.index(material)] * len(f)
            start += len(v)
        vertices, uvs = np.vstack(vertices), np.vstack(uvs)
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(vertices.tolist(), [], faces)
        layer = mesh.uv_layers.new(name='UVMap')
        index = np.empty(len(mesh.loops), np.int32)
        mesh.loops.foreach_get('vertex_index', index)
        layer.data.foreach_set('uv', uvs[index].astype(np.float32).ravel())
        for name in names:
            mesh.materials.append(bpy.data.materials.get(name) or bpy.data.materials.new(name))
        mesh.polygons.foreach_set('material_index', slots)
        edit = bmesh.new()
        edit.from_mesh(mesh)
        # 同じ部品の中で重なる点だけをつなぐ
        bmesh.ops.remove_doubles(edit, verts=edit.verts, dist=1e-5)
        edit.to_mesh(mesh)
        edit.free()
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=math.radians(36))
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def bake_shade(obj, kit=None, shell=None, samples=48, distance=1.6):
    """周りの物に遮られて暗くなる度合いを、頂点の色に焼き込む。shell を渡すと、その家の壁と屋根も陰を落とす"""
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    if scene.world is None:
        scene.world = bpy.data.worlds.new('World')
    scene.world.light_settings.distance = distance
    ground = None
    if not (kit and kit.aloft):
        bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0.0))
        ground = bpy.context.object
    for other in scene.objects:
        other.hide_render = other not in (obj, ground, shell)
    mesh = obj.data
    layer = mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='CORNER')
    mesh.color_attributes.active_color = layer
    mesh.color_attributes.render_color_index = 0
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    if ground:
        bpy.data.objects.remove(ground)
    for other in scene.objects:
        other.hide_render = False
    if kit and (kit.indoor or kit.inside):
        dim_indoors(mesh, layer, kit)


def dim_indoors(mesh, layer, kit):
    colors = np.empty(len(mesh.loops) * 4, np.float32)
    layer.data.foreach_get('color', colors)
    colors = colors.reshape(-1, 4)
    if kit.indoor:
        chosen = np.ones(len(colors), bool)
    else:
        place, index = np.empty(len(mesh.vertices) * 3, np.float32), np.empty(len(mesh.loops), np.int32)
        mesh.vertices.foreach_get('co', place)
        mesh.loops.foreach_get('vertex_index', index)
        chosen = kit.inside(place.reshape(-1, 3))[index]
    colors[chosen, :3] *= INDOOR_SHADE
    layer.data.foreach_set('color', colors.ravel())


def save_solids(path, kits):
    json.dump({k.name: {key: value for key, value in k.solid.items() if value} for k in kits}, open(path, 'w'), separators=(',', ':'))


def save_parts(path, kits):
    """戸、部屋、炉、煙突、寝台、腰掛け、梯子の位置を書き出す"""
    table = {}
    for k in kits:
        entry = {**({'doors': k.doors} if k.doors else {}), **({'room': k.room} if k.room else {}), **({'beds': k.beds} if k.beds else {}), **({'seats': k.seats} if k.seats else {}), **k.points}
        if entry:
            table[k.name] = entry
    json.dump(table, open(path, 'w'), separators=(',', ':'))
