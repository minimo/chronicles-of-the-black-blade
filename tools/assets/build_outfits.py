"""住人の仕事着を Blender で作る。素材は既存の体、織り目は手続き的に描く。"""
import json
from math import cos, sin, pi, tau
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

import bpy
import numpy as np
from mathutils import Vector


sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import blur, smoothstep, read_image
from motion_file import MotionFile
from people_glb import write_part
from people_heads import Body

MODELS = Path(__file__).resolve().parents[2] / 'public/assets/models'
# 上衣、袖、裾、前掛け、帯、裾の高さ、胴の幅。色は染める前の麻や土、木炭の色から取る
CLOTHES = {
    'farm':     (0xb4a181, 0xb4a181, 0xa89677, None,     0x726040, .694, .189),
    'pasture':  (0x696b51, 0x696b51, 0x67684e, None,     0x503f2e, .501, .176),
    'workshop': (0x817864, 0xa49880, 0x756c58, 0x744932, 0x493325, .749, .194),
    'garden':   (0x787c62, 0xb7a58a, 0x686c54, 0xa69678, 0x6f5b40, .241, .15),
    'kiln':     (0x484644, 0x5e5950, 0x484644, None,     0x40362c, .562, .162),
    'inn':      (0x74483d, 0x93675a, 0x694137, 0xc2b49c, 0x55382a, .177, .166)
}


def linen():
    """色は頂点で指定し、同じ織り目を各パーツの UV に沿わせる。"""
    n = 512
    y, x = np.mgrid[:n, :n]
    noise = np.random.default_rng(9).normal(size=(n, n))
    grain = 0.85 + 0.075 * noise + 0.19 * blur(noise, 2) + 0.7 * blur(noise, 9) + 2.1 * blur(noise, 28)
    grain += 0.06 * np.sin(x * tau / 4) * np.sin(y * tau / 6) + 0.04 * np.sin(y * tau / 3)
    pixels = np.ones((n, n, 4), np.float32)
    pixels[:, :, :3] = np.clip(grain, 0.45, 1)[..., None]
    image = bpy.data.images.new('Linen', n, n, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(pixels.ravel())
    image.file_format = 'WEBP'
    with TemporaryDirectory() as folder:
        path = Path(folder) / 'linen.webp'
        image.save(filepath=str(path), quality=85)
        return path.read_bytes()


class Outfit:
    """胴、袖、脚を共通の骨格に合わせ、手と靴だけ元の形を使う。"""

    def __init__(self, kind, name):
        self.kind, self.name = kind, name
        self.body = Body(MODELS / f'{kind}.glb')
        bones = MotionFile(MODELS.parent / 'motions' / f'{kind}.bin').bones
        self.joint = {b['name']: np.array([x, -z, y]) for b in bones for x, y, z in [b['position']]}
        self.waist = self.joint['Hips'][2] + (.04 if kind != 'herbalist' else -.035)
        self.points, self.faces, self.colors, self.uv, self.skin = [], [], [], [], []
        self.binding = self.drape
        self.width = CLOTHES[name][-1]
        self.rng = np.random.default_rng(sum(map(ord, name)))

    def drape(self, p):
        """上体は背骨に沿わせる。裾は左右へ行くほど近い脚の動きを強く受ける。"""
        x, _, z = p
        legs = smoothstep(self.waist - .04, self.waist - .32, z)
        if legs > 0:
            knee = smoothstep(.58, .43, z)
            left = smoothstep(-.155, .155, x)
            return {'Hips': 1-legs, 'LeftUpLeg': legs*left*(1-knee), 'LeftLeg': legs*left*knee,
                    'RightUpLeg': legs*(1-left)*(1-knee), 'RightLeg': legs*(1-left)*knee}
        names = ['Hips', 'Spine02', 'Spine01', 'Spine']
        for a, b in zip(names, names[1:]):
            if z < self.joint[b][2]:
                t = smoothstep(self.joint[a][2], self.joint[b][2], z)
                return {a: 1-t, b: t}
        return {'Spine': 1}

    def surface(self, rows, color, shade=None):
        # 各行の先頭と末尾は UV の切れ目。縫い目の法線は書き出し時にそろえる
        height, width = len(rows), len(rows[0])
        rgb = np.array([color >> 16, color >> 8 & 255, color & 255]) / 255
        for j, row in enumerate(rows):
            for i, point in enumerate(row):
                k = len(self.points)
                self.points.append(point)
                self.skin.append(self.binding(point))
                self.uv.append((i / (width - 1), 1 - j / (height - 1)))
                light = (shade(j, i) if shade else 1) * self.rng.uniform(.965, 1.035)
                self.colors.append(np.clip(rgb * light, 0, 1))
                if i and j:
                    self.faces.extend([(k - width - 1, k - width, k), (k, k - 1, k - width - 1)])

    def tube(self, path, radius, color, sides=6):
        path = np.asarray(path, float)
        rings = []
        closed = np.allclose(path[0], path[-1])
        normal = None
        for i, p in enumerate(path):
            a, b = max(i - 1, 0), min(i + 1, len(path) - 1)
            if closed and i in (0, len(path) - 1):
                a, b = -2, 1
            tangent = Vector(path[b] - path[a]).normalized()
            if normal is None:
                normal = tangent.orthogonal()
            side = tangent.cross(normal).normalized()
            normal = side.cross(tangent)
            r = radius if np.isscalar(radius) else radius[i]
            rings.append([p + r * np.array(normal * cos(t) + side * sin(t)) for t in np.linspace(0, tau, sides + 1)])
        if closed:
            rings[-1] = rings[0]
        self.surface(rings, color, lambda j, i: 0.92 + 0.08 * cos(i * tau / sides))

    def bead(self, point, size, color, sides=10):
        rows = [[np.asarray(point) + np.array(size) * (cos(t) * sin(a), -cos(t) * cos(a), sin(t))
                 for a in np.linspace(0, tau, sides + 1)] for t in np.linspace(-1.54, 1.54, 6)]
        self.surface(rows, color, lambda j, i: 0.68 + 0.085 * j)

    def weights(self):
        weights = np.zeros((len(self.skin), len(self.body.joints)))
        for i, groups in enumerate(self.skin):
            if isinstance(groups, dict):
                for name, w in groups.items():
                    weights[i, self.body.joints.index(name)] = w
            else:
                weights[i] = groups
        order = np.argsort(-weights, axis=1)[:, :4]
        best = np.take_along_axis(weights, order, axis=1)
        best = np.rint(255 * best / best.sum(axis=1, keepdims=True))
        best[:, 0] += 255 - best.sum(axis=1)
        return np.where(best > 0, order, 0).astype('u1'), best.astype('u1')

    def save(self, name, fabric):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.shade_smooth()
        mesh.update()
        normals = np.array([v.normal[:] for v in mesh.vertices])
        points = np.array(self.points)
        _, same = np.unique(points.round(6), axis=0, return_inverse=True)
        total = np.zeros_like(normals)
        np.add.at(total, same.ravel(), normals)
        normals = total[same.ravel()]
        normals /= np.maximum(1e-9, np.linalg.norm(normals, axis=1, keepdims=True))
        turned = np.column_stack((normals[:, 0], normals[:, 2], -normals[:, 1], np.zeros(len(points))))
        joints, weights = self.weights()
        color = np.array(self.colors)
        linear = np.where(color < 0.04045, color / 12.92, ((color + 0.055) / 1.055) ** 2.4)
        rgba = np.column_stack([linear, np.ones(len(points))])
        attributes = {
            'POSITION': (self.body.to_local(points).astype('<f4'), 5126, False, 'VEC3'),
            'NORMAL': (np.rint(127 * turned).astype('i1'), 5120, True, 'VEC3'),
            'COLOR_0': (np.rint(255 * rgba).astype('u1'), 5121, True, 'VEC4'),
            'TEXCOORD_0': (np.rint(65535 * np.array(self.uv)).astype('<u2'), 5123, True, 'VEC2'),
            'JOINTS_0': (joints, 5121, False, 'VEC4'), 'WEIGHTS_0': (weights, 5121, True, 'VEC4')
        }
        path = MODELS / 'outfits' / f'{name}.glb'
        path.parent.mkdir(exist_ok=True)
        print(name, write_part(path, name, attributes, np.array(self.faces), fabric, 'Material_0'))
        bpy.data.meshes.remove(mesh)

    def hands_and_boots(self, skin):
        """手の握りと足裏を残す。元の画像から色を頂点へ移し、袖口とすね当ての内側で切る。"""
        body = self.body
        doc = body.rig.json
        tex = doc['materials'][body.primitives[0]['material']]['pbrMetallicRoughness']['baseColorTexture']['index']
        source = doc['textures'][tex]['extensions']['EXT_texture_webp']['source']
        view = doc['bufferViews'][doc['images'][source]['bufferView']]
        start = view.get('byteOffset', 0)
        with TemporaryDirectory() as folder:
            original = Path(folder) / 'body.webp'
            original.write_bytes(body.rig.binary[start:start + view['byteLength']])
            image = bpy.data.images.load(str(original))
            image.colorspace_settings.name = 'Non-Color'
            pixels = read_image(image)
            bpy.data.images.remove(image)
        faces = body.read(body.primitives[0]['indices'], raw=True).reshape(-1, 3)
        keep = body.points[:, 2] < .195
        for side in ('Left', 'Right'):
            wrist = self.joint[side + 'Hand']
            direction = wrist - self.joint[side + 'ForeArm']
            direction /= np.linalg.norm(direction)
            delta = body.points - wrist
            arm = body.weights[:, [body.joints.index(side + bone) for bone in ('Hand', 'ForeArm')]]
            keep |= (arm.sum(1) > .6) & (delta @ direction > -.027)
        ids, f = np.unique(faces[keep[faces].sum(1) >= 2], return_inverse=True)
        self.faces.extend(f.reshape(-1, 3) + len(self.points))
        self.points.extend(body.points[ids])
        self.skin.extend(body.weights[ids])
        u, v = np.clip(body.uv[ids], 0, 1).T
        rgb = pixels[((1-v)*(len(pixels)-1)).astype(int), (u*(pixels.shape[1]-1)).astype(int), :3].copy()
        hands = body.points[ids, 2] > .5
        rgb[hands] *= np.sqrt(skin)
        rgb[~hands] *= [.9, .83, .75]
        self.colors.extend(np.clip(rgb, 0, 1))
        self.uv.extend(body.uv[ids])

    def limb(self, side, arm, color):
        """肘と膝で曲がる筒。袖口、肘、膝に細かな布のたるみを作る。"""
        chain = ['Arm', 'ForeArm', 'Hand'] if arm else ['UpLeg', 'Leg', 'Foot']
        a, b, c = [self.joint[side + part] for part in chain]
        axis = (c-a)/np.linalg.norm(c-a)
        wide = np.cross(axis, [0, 1, 0])
        wide /= np.linalg.norm(wide)
        forward = np.cross(axis, wide)
        scale = {'smith': 1.12, 'merchant': 1, 'keeper': .93, 'herbalist': .83}[self.kind]
        if arm:
            levels = [-.14, -.11, -.065, .02, .13, .24, .34, .41, .446, .475, .51, .535, .58, .69, .75, .78, .81, .85, .88, .91, .925, .97, .99, 1, 1.01]
            radius = [.018, .055, .076, .087, .091, .083, .08, .074, .08, .07, .083, .074, .077, .074, .071, .076, .067, .073, .069, .057, .059, .058, .057, .053, .028]
        else:
            levels = [-.09, .04, .18, .29, .36, .391, .425, .46, .5, .54, .56, .575, .59, .615, .65, .68, .7, .72, .74, .76, .80, .84, .88, .93, .958]
            radius = [.101, .109, .104, .095, .081, .087, .081, .082, .071, .076, .084, .079, .071, .077, .077, .078, .074, .076, .071, .073, .069, .065, .061, .057, .039]
        rings = []
        for j, (t, r) in enumerate(zip(levels, radius)):
            center = a + (b-a)*min(1, t*2) + (c-b)*max(0, t*2-1)
            if arm:
                shoulder = 1 - smoothstep(-.09, .23, t)
                inset = .012 if self.kind == 'herbalist' else .032
                center += np.array([-inset * np.sign(a[0]), 0, -.013]) * shoulder
                r *= .84 + .12 * smoothstep(.15, .93, t)
            else:
                # 素材の靴は足の骨より後ろにある。足首で巻き布を靴の中へ納める
                r *= .76 + .24 * smoothstep(.03, .29, t)
                offset = {'smith': .072, 'merchant': .056, 'keeper': .025, 'herbalist': .045}
                center[1] += offset[self.kind] * smoothstep(.45, .93, t)
            row = []
            for angle in np.linspace(0, tau, 21):
                wrinkle = .003 * sin(7*angle + t*9) + .002 * sin(4*angle - t*13)
                drop = (.012 * sin(angle + t*17) + .005 * cos(3*angle + t*4)) * (1 - smoothstep(.83, .95, t))
                row.append(center + (r*scale + wrinkle) * (wide*cos(angle) + forward*sin(angle)) + axis*drop)
            rings.append(np.array(row))
        def bind(p):
            t = smoothstep(-.086, .09, (p-b) @ axis)
            if arm:
                inset = smoothstep(.065, -.045, (p-a) @ axis)
                return {'Spine': .4*inset, side+'Arm': 1-t-.4*inset, side+'ForeArm': t}
            return {side+chain[0]: 1-t, side+chain[1]: t}
        self.binding = bind
        # 長い上着の奥で隠れる腿を切り、前屈したときに腰を突き抜けないようにする
        start = {'farm': 2, 'workshop': 1, 'pasture': 4, 'kiln': 4, 'garden': 11, 'inn': 12}
        self.surface(rings[:20] if arm else rings[start[self.name]:14], color, lambda j, i: .86 + .1*cos(3*j + sin(i*.3)) + .06*sin(i*tau/5))
        if arm:
            self.surface(rings[19:], color, lambda j, i: .72 if j in (0, 4) else .94)
            self.tube(rings[-3], .0024, 0x65523e, 4)
        else:
            self.surface(rings[13:], 0x594b3d, lambda j, i: .80 if j % 2 else 1.04)
            self.tube(rings[-2], .004, 0x453626, 5)
        self.binding = self.drape

    def tunic(self, color):
        waist = self.waist
        shoulder = self.joint['LeftArm']
        neck = self.joint['neck']
        w = self.width
        center = self.joint['Hips'][1]
        # 腹、胸、肩、首。襟を少し開き、帯にたまる余り布を不均等に折る
        rows = []
        for i, (t, width, depth) in enumerate([
                (-.08,.91,.68), (0,.88,.69), (.06,.96,.73), (.09,1,.78), (.14,.96,.75),
                (.18,.99,.78), (.27,.95,.78), (.31,.97,.8), (.44,.99,.81), (.53,1.01,.8),
                (.7,1.05,.87), (.81,1.06,.88), (.96,1.09,.83), (1.04,1.08,.77), (1.12,.92,.63),
                (1.18,.58,.51), (1.2,.47,.46)]):
            z = waist + t*(shoulder[2]-waist)
            mid = center*(1-t) + shoulder[1]*t
            mid -= .023*sin(pi*t)
            if self.kind == 'smith':
                mid -= .047*smoothstep(.53, 1.02, t)
            if self.kind == 'herbalist':
                width *= 1 - .14*smoothstep(.7, .99, t)
            if i >= 14:
                mid = .65*neck[1] + .35*mid
                z = neck[2] + [-.009,.013,.02][i-14]
            row = []
            for a in np.linspace(0,tau,49):
                wave = .006*sin(11*a+t*2)+.003*sin(17*a-t*3)+.004*cos(6*a-t*2)
                fold = .013*sin(3*a+8*t) + .009*cos(5*a+t*9)
                x = (width*w+wave)*sin(a)
                y = mid-(depth*w+wave)*cos(a)
                if i >= 14:
                    y = .03 - (.109 - .013*(i-14))*cos(a)
                    fold = .014 - .027*cos(a)
                row.append((x,y,z + fold))
            rows.append(np.array(row))
        self.surface(rows, color, lambda j,i: .85+.11*cos(11*i*tau/48+j*.18) + .055*sin(j*2.2+i*.13))
        seam = rows[-1]
        lining = seam*[.65,.66,1]+[0,.01,-.016]
        self.surface([seam, lining, lining*[.1,.1,1]+[0,.022,-.017]], color, lambda j,i: .83-.23*j)
        self.tube(seam, .0055, color)
        if self.name == 'pasture':
            # 首に緩く巻いた毛織りの布
            wrap = []
            for i, r in enumerate([.095, .14, .158, .145, .148, .127, .132, .107, .089, .052]):
                row = []
                for a in np.linspace(0, tau, 49):
                    h = 1.326 + .014*i - .021*cos(a) + .012*sin(2*a+i*.4)
                    row.append((r*sin(a)-.005, .019-r*cos(a), h))
                wrap.append(row)
            self.surface(wrap, 0x72563d, lambda j, i: .85-.16*cos(j*2.4))
            return rows
        if self.name != 'farm':
            return rows
        for i in (1, -2):
            self.tube([row[i]+[0,-.003,0] for row in rows[12:]], .0024, 0x62533d, 5)
        for j in (12, 13):
            for i, k in ((-2, 1), (1, -2)):
                self.tube([rows[j][i]+[0,-.008,0], rows[j+1][k]+[0,-.008,0]], .0026, 0x67543a, 4)
        return rows

    def skirt(self, color, hem):
        long = hem < .4
        rows = []
        n = 32 if long else 18
        for t in np.linspace(0, 1, n):
            row = []
            for a in np.linspace(0, tau, 57):
                folds = .58*sin(12*a+t*1.8)+.27*cos(7*a-t*1.3)+.26*sin(19*a+.45*t)
                wrinkle = (.004+.018*t)*folds
                w = self.width*(.89+.31*smoothstep(0,.34,t))+t*(.109 if long else .05)
                depth = self.width*.7 + .052*smoothstep(.02,.46,t) + t*(.049 if long else .011)
                z = self.waist+.03 + (hem-self.waist-.03)*t + (.009*sin(5*a)+.005*cos(9*a)+.009*sin(a))*t
                y = self.joint['Hips'][1]*(1-.5*t) - (depth + wrinkle)*cos(a)
                row.append(((w+wrinkle)*sin(a),y,z))
            rows.append(np.array(row))
        self.surface(np.array(rows)[:, ::-1], color, lambda j,i: .86-.09*sin(12*i*tau/56+1.8*j/n)-.16*(j/n)**6)
        self.tube(rows[-1], .003, color, 5)
        return rows

    def waist_band(self, skirt, color):
        center = np.array([0, self.joint['Hips'][1], 0])
        path = (skirt[1] - center) * [1.105, 1.16, 0] + center + [0, -.006, self.waist]
        path[:, 2] += .012*np.sin(np.linspace(0, tau, len(path))+.7)
        if self.name in ('farm','garden'):
            self.tube(path, .009, color)
            self.tube(path+[0,0,.015], .008, color)
            for i, d in enumerate([-.02, .034]):
                pos = path[5]
                self.tube([pos, pos+[d,-.038,-.05], pos+[d,-.077,-.158-i*.058]], [.012,.008,.004], color)
            self.bead(path[5], .021, color)
        else:
            self.surface([path+[0,0,-.024], path, path+[0,0,.024]], color, lambda j,i: (.78, 1, .87)[j])
            self.tube(path+[0,0,.024], .004, color)
            self.tube(path-[0,0,.024], .004, color)
            if self.name in ('pasture','kiln'):
                for sign in (-1,1):
                    self.bead(path[sign*2], .006, 0x948262, 6)

    def apron(self, skirt, blouse, color):
        # 前掛けの幅は裾へ少し広げる。縫い代と片側だけの継ぎ当て
        panel = []
        if self.name == 'workshop':
            for row in reversed(blouse[1:12]):
                panel.append(np.vstack([row[-7:-1], row[:7]])*[1,1.06,1] + [0,-.023,0])
            for sign in (-1, 1):
                line = [r[5 if sign > 0 else -6] + [0, -.025, 0] for r in blouse[10:15]]
                line += [np.array([sign*.098, .025, 1.527]), np.array([sign*.09, .102, 1.488])]
                self.tube(line, .013, 0x563824)
        else:
            for row in skirt[:-3]:
                panel.append(np.vstack([row[-8:-1], row[:8]])*[1.04,1.04,1] + [0,-.012,0])
        if self.name == 'workshop':
            for i,row in enumerate(skirt[1:]):
                panel.append(np.vstack([row[-7:-1],row[:7]])*[1.04,1.1,1]+[0,-.016,-.095*(i/len(skirt))**2])
        panel = np.array(panel)
        self.surface(panel[:, ::-1], color, lambda j,i: .84+.1*sin(i*2.32+j*.1)-.14*(j/len(panel))**5)
        for edge in (panel[:,0],panel[:,-1],panel[-1]):
            self.tube(edge, .004, color, 5)
        if self.name != 'inn':
            patch = panel[-9:-4,2:6]+[0,-.005,0]
            self.surface(patch[:, ::-1], 0x5b402e if self.name=='workshop' else 0x807462)
            for row in patch[[0,-1]]:
                self.tube(row, .002, 0x73614f, 4)

    def make(self, skin):
        upper, sleeve, lower, apron, belt, hem, _ = CLOTHES[self.name]
        for side in ('Left','Right'):
            self.limb(side, True, sleeve)
            self.limb(side, False, 0x574b40 if self.name!='kiln' else 0x3b3935)
        blouse = self.tunic(upper)
        skirt = self.skirt(lower, hem)
        if apron:
            self.apron(skirt, blouse, apron)
        self.waist_band(skirt, belt)
        self.hands_and_boots(skin)


if __name__ == '__main__':
    people = json.loads(Path(sys.argv[sys.argv.index('--') + 1]).read_text())
    faces = json.loads((MODELS.parents[2] / 'data/villagerHeads.json').read_text())
    fabric = linen()
    for person, info in people.items():
        if 'outfit' in info:
            name = info['outfit']
            outfit = Outfit(info['model'], name)
            outfit.make(faces[person]['skin'])
            outfit.save(name, fabric)
