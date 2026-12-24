"""手続きで作る形の部品。Blender の座標 (Z が上) で頂点と面を返す"""
import numpy as np


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def value_noise(x, y, seed=0):
    """0 から 1 のなめらかな乱数"""
    ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    fx, fy = x - ix, y - iy
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)

    def at(a, b):
        h = (a * 374761393 + b * 668265263 + seed * 982451653) & 0xffffffff
        h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
        return ((h ^ (h >> 16)) & 0xffffffff) / 4294967296

    return (at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy


def fractal(x, y, seed=0, octaves=4):
    total, weight, amount = 0, 0, 1.0
    for i in range(octaves):
        total = total + value_noise(x * 2 ** i, y * 2 ** i, seed + i) * amount
        weight += amount
        amount *= 0.5
    return total / weight


def grid_faces(rows, columns, closed=False, start=0):
    """(rows, columns) に並んだ点を四角形でつなぐ。closed なら横方向を輪にする"""
    faces = []
    for j in range(rows - 1):
        for k in range(columns if closed else columns - 1):
            n = (k + 1) % columns
            faces.append((start + j * columns + k, start + j * columns + n, start + (j + 1) * columns + n, start + (j + 1) * columns + k))
    return faces


def curve(points, count):
    """制御点を通るなめらかな曲線 (Catmull-Rom)"""
    p = np.asarray(points, float)
    p = np.vstack([p[0] * 2 - p[1], p, p[-1] * 2 - p[-2]])
    t = np.linspace(0, len(p) - 3 - 1e-6, count)
    i = t.astype(int)
    f = (t - i)[:, None]
    a, b, c, d = p[i], p[i + 1], p[i + 2], p[i + 3]
    return 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3)


def tube(path, radii, segments=12, up=(0, 0, 1), bump=None, tile=1.0, flatten=1.0):
    """曲線に沿った管。bump(進んだ割合, 角度) は半径の倍率。頂点、面、UV を返す"""
    path = np.asarray(path, float)
    radii = np.broadcast_to(np.asarray(radii, float), (len(path),))
    tangent = unit(np.gradient(path, axis=0))
    side = unit(np.cross(tangent, np.asarray(up, float)) + 1e-6)
    lift = np.cross(side, tangent)
    length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    vertices, uvs = [], []
    columns = segments + 1
    for j in range(len(path)):
        for k in range(columns):
            a = k / segments * 2 * np.pi
            r = radii[j] * (bump(j / (len(path) - 1), a % (2 * np.pi)) if bump else 1)
            vertices.append(path[j] + side[j] * np.cos(a) * r + lift[j] * np.sin(a) * r * flatten)
            uvs.append((k / segments * max(1, round(2 * np.pi * radii.max() / tile)), length[j] / tile))
    return np.array(vertices), grid_faces(len(path), columns), np.array(uvs)


def flare_radius(h):
    """破片の反り。h は外へ開いた縁 (0) から、すぼまった側 (1) まで"""
    return 0.5 * np.interp(h, [0, 0.05, 0.14, 0.35, 0.65, 0.86, 0.95, 1.0], [1.0, 0.985, 0.9, 0.72, 0.62, 0.56, 0.44, 0.0])


def bronze_shard(rng, width, height, thickness=0.06, size=1.0, low=0.0):
    """反りのある青銅の破片。厚い縁の側を +Z へ向けて立て、外側を +Y へ向ける。高さは size、幅は角度 width (rad)"""
    notch, side_low = rng.uniform(-0.6, 0.6), rng.choice([-1, 1])
    rows, columns = 13, 11
    phase = rng.uniform(0, 50)
    outer, inner, uvs = [], [], []
    for j in range(rows):
        t = j / (rows - 1)
        for k in range(columns):
            s = k / (columns - 1) * 2 - 1
            # 割れ口は不規則に欠け、先は片側が高く尖って折れている
            ragged = 1 - 0.34 * value_noise(np.array(t * 6 + phase), np.array(np.sign(s) * 3.0))
            a = s * width / 2 * ragged * (0.72 + 0.28 * np.sin(t * np.pi) - 0.22 * t ** 3)
            bite = (0.42 * abs(s - notch) ** 0.8 * (1.25 if s * side_low > 0 else 0.7) + 0.16 * value_noise(np.array(s * 4 + phase), np.array(1.0))) * t ** 2.5
            h = low + height * (1 - t * (1 - bite))
            r = flare_radius(h)
            for shell, out in ((outer, 0), (inner, thickness)):
                shell.append((np.sin(a) * (r - out), np.cos(a) * (r - out) - r, (low + height - h) / height))
            uvs.append((a * r * 1.2, t * height))
    outer, inner = np.array(outer), np.array(inner)
    scale = np.array([size / height, size / height, size])
    count = len(outer)
    faces = grid_faces(rows, columns)
    faces += [tuple(reversed([i + count for i in f])) for f in grid_faces(rows, columns)]
    edge = [*range(columns), *(j * columns + columns - 1 for j in range(1, rows)), *((rows - 1) * columns + k for k in range(columns - 2, -1, -1)), *(j * columns for j in range(rows - 2, 0, -1))]
    for a, b in zip(edge, edge[1:] + edge[:1]):
        faces.append((b, a, a + count, b + count))
    return np.vstack([outer, inner]) * scale, faces, np.array([*uvs, *uvs])


def patina(size, rng_seed=3):
    """緑青の浮いた青銅の、色 (sRGB)、粗さ、金属の度合い、高さ"""
    y, x = np.mgrid[0:size, 0:size] / size * 8
    broad = fractal(x, y, rng_seed)
    fine = fractal(x * 5, y * 5, rng_seed + 9)
    drips = fractal(x * 3.2, y * 0.5, rng_seed + 21)
    green = np.clip((broad * 0.55 + drips * 0.35 + fine * 0.3 - 0.52) * 5, 0, 1)
    dark = np.clip((fine - 0.55) * 4, 0, 1)
    bronze = np.array([0.40, 0.29, 0.17]) * (0.72 + 0.5 * fine[..., None])
    verdigris = np.array([0.27, 0.40, 0.35]) * (0.65 + 0.6 * fine[..., None])
    color = bronze * (1 - green[..., None]) + verdigris * green[..., None]
    color = color * (1 - 0.5 * dark[..., None])
    return np.clip(color, 0, 1), np.clip(0.42 + green * 0.4 + fine * 0.12, 0, 1), np.clip(1 - green * 0.85, 0, 1), broad * 0.3 + fine * 0.7


def height_to_normal(height, strength):
    dy, dx = np.gradient(height)
    normal = np.dstack([-dx * strength, -dy * strength, np.ones_like(height)])
    return unit(normal) * 0.5 + 0.5
