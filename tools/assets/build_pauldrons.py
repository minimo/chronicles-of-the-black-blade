"""主人公の左上腕に付ける革、鎖、板金の肩当て。右はゲーム側で反転する。

Blender の作業中のシーンには触れず、独立した BMesh で作る。座標は glTF (Y 上)。
"""
import math
from pathlib import Path
import sys

import bmesh
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    from people_glb import write_glb
finally:
    sys.path.pop(0)

import numpy as np

# 左上腕から肘へ向かう軸。外側を角度0、正面を正の角度とする
DOWN = Vector((0.106, -0.220, 0.004)).normalized()
OUT = Vector((-DOWN.y, DOWN.x, 0)).normalized()
FRONT = DOWN.cross(OUT)
BRASS = (0.36, 0.20, 0.079)
LEATHER = (0.12, 0.048, 0.026)
IRON = (0.085, 0.098, 0.12)
STEEL = (0.255, 0.28, 0.31)
RIM = (0.065, 0.043, 0.029)


def point(height, radius, angle):
    return DOWN * height + (OUT * math.cos(angle) + FRONT * math.sin(angle)) * radius


def make(kind):
    mesh = bmesh.new()
    colors = mesh.loops.layers.float_color.new('Tint')

    def paint(face, rgb):
        for loop in face.loops:
            loop[colors] = (*rgb, 1)

    crowns = set()

    def strip(profile, extent, tint, ribs=0, hem=0, smooth=0):
        n = 32
        last = None
        for k, (height, radius) in enumerate(profile):
            row = []
            for i in range(n + 1):
                a = extent * (2 * i / n - 1)
                raised = ribs * max(0, math.cos(a * 8)) ** 4
                end = hem * (1 - abs(a / extent)) ** 3
                row.append(mesh.verts.new(point(height + end, radius + raised, a)))
                if i and last:
                    face = mesh.faces.new([last[i - 1], last[i], row[i], row[i - 1]])
                    if k <= smooth:
                        crowns.update(face.verts)
                    paint(face, tint[k - 1])
            last = row

    def studs(height, radius, angles, size):
        for a in angles:
            sphere = bmesh.ops.create_icosphere(mesh, subdivisions=1, radius=size,
                                                matrix=Matrix.Translation(point(height, radius, a)))
            for v in sphere['verts']:
                for f in v.link_faces:
                    paint(f, BRASS)

    # 肩の丸みを覆う冠と、上から順に重なる裾。頂点の色で縁金と革の芯を分ける
    if kind == 'leatherArmor':
        strip([(-.113, .018), (-.102, .062), (-.070, .096), (-.025, .119),
               (-.016, .122), (-.012, .124), (-.008, .122), (.030, .125), (.034, .126),
               (.055, .124), (.059, .126), (.066, .124), (.066, .115)], 1.72,
              [LEATHER] * 4 + [RIM, BRASS, LEATHER, RIM, LEATHER, BRASS, LEATHER, RIM], smooth=4)
        studs(.046, .125, [-1.47, -1.1, -.74, -.37, 0, .37, .74, 1.1, 1.47], .0048)
    if kind == 'mailArmor':
        strip([(-.115, .018), (-.102, .067), (-.060, .110), (-.012, .127), (.097, .118)],
              1.84, [IRON, IRON, IRON, RIM], smooth=3)
        for row in range(6):
            h = -.014 + row * .021
            radius = .131 - .0016 * row
            strip([(h, radius - .008), (h + .019, radius), (h + .024, radius - .002)],
                  1.79, [IRON, STEEL if row < 5 else BRASS], ribs=.0018)
        studs(-.019, .127, [-1.35, -.65, .65, 1.35], .005)
    if kind == 'plateArmor':
        strip([(-.128, .012), (-.116, .071), (-.088, .102), (-.036, .134), (.018, .142),
               (.026, .145), (.032, .143), (.033, .135)], 1.94,
              [STEEL] * 4 + [BRASS, BRASS, IRON], ribs=.006, smooth=4)
        for i in range(3):
            h, r = .015 + i * .036, .14 - i * .006
            strip([(h, r - .013), (h + .039, r), (h + .046, r), (h + .048, r - .009)],
                  1.85 - i * .12, [STEEL, BRASS if i == 2 else IRON, IRON], hem=.019)
            studs(h + .028, r - .002, [-1.34, 1.34], .0055)
        studs(-.029, .142, [0], .011)

    bmesh.ops.triangulate(mesh, faces=list(mesh.faces))
    mesh.normal_update()
    # 展開した三角形の頂点を色、法線ごとに共有する。表は腕から外側を向く
    vertices, faces, lookup = [], [], {}
    for face in mesh.faces:
        indices = []
        for loop in face.loops:
            v = loop.vert
            normal = v.normal.copy() if v in crowns else (v.normal + face.normal).normalized()
            if normal.dot(v.co - DOWN * v.co.dot(DOWN)) < 0:
                normal.negate()
            # 縁の両端を暗くし、革と金属の打ちむらを同じ頂点色に焼く
            angle = math.atan2(v.co.dot(FRONT), v.co.dot(OUT))
            grain = math.sin(v.co.dot(Vector((743, 1219, 2317))))
            shade = 0.93 - 0.24 * (abs(angle) / 1.94) ** 3 + 0.095 * grain
            key = (*v.co, *normal, *(loop[colors].xyz * shade))
            if key not in lookup:
                lookup[key] = len(vertices)
                vertices.append(key)
            indices.append(lookup[key])
        faces.append(indices)
    mesh.free()
    return np.array(vertices, '<f4'), np.array(faces, '<u2')


def build(path):
    doc = {'asset': {'version': '2.0', 'generator': 'build_pauldrons.py'}, 'scene': 0,
           'scenes': [{'nodes': []}], 'nodes': [], 'meshes': [], 'materials': [],
           'buffers': [{}], 'bufferViews': [], 'accessors': []}
    binary = bytearray()

    def attribute(values, position=False):
        binary.extend(bytes(-len(binary) % 4))
        view = len(doc['bufferViews'])
        doc['bufferViews'].append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': values.nbytes})
        binary.extend(values.tobytes())
        a = {'bufferView': view, 'count': len(values), 'componentType': 5126 if values.ndim == 2 else 5123,
             'type': 'VEC3' if values.ndim == 2 else 'SCALAR'}
        if position:
            a.update(min=values.min(0).tolist(), max=values.max(0).tolist())
        doc['accessors'].append(a)
        return view

    for i, (kind, metal, rough) in enumerate([('leatherArmor', .14, .7), ('mailArmor', .78, .53), ('plateArmor', .9, .31)]):
        verts, faces = make(kind)
        doc['scenes'][0]['nodes'].append(i)
        doc['nodes'].append({'name': kind, 'mesh': i})
        attrs = {'POSITION': attribute(verts[:, :3], True), 'NORMAL': attribute(verts[:, 3:6]), 'COLOR_0': attribute(verts[:, 6:])}
        doc['meshes'].append({'primitives': [{'attributes': attrs, 'indices': attribute(faces.ravel()), 'material': i}]})
        doc['materials'].append({'name': kind, 'doubleSided': True,
                                 'pbrMetallicRoughness': {'metallicFactor': metal, 'roughnessFactor': rough}})
        print(kind, len(faces))
    write_glb(path, doc, binary)


if __name__ == '__main__':
    build(sys.argv[sys.argv.index('--') + 1])
