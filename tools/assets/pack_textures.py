"""地面、壁、樹木、空の画像をゲーム用にまとめる。Pillow と numpy が必要。
使い方: python pack_textures.py 素材フォルダ 変換済みフォルダ 空の画像 出力フォルダ"""
import shutil
import sys

import numpy as np
from PIL import Image

Image.MAX_IMAGE_PIXELS = None
raw, built, sky, output = sys.argv[1:]


def load(name, kind, size):
    return Image.open(f'{raw}/{name}/{kind}.jpg').convert('RGB').resize((size, size), Image.LANCZOS)


def detail(name, size):
    """法線の x, y と高さを1枚に収める。z は描画時に復元する"""
    normal = np.array(load(name, 'nor_gl', size))
    height = np.array(load(name, 'Displacement', size).convert('L')).astype(np.float32)
    low, high = np.percentile(height, (0.5, 99.5))
    normal[..., 2] = np.clip((height - low) / (high - low + 1e-6) * 255, 0, 255)
    return Image.fromarray(normal)


def shaded(name, size):
    """陰りを色に焼き込み、奥まった部分を締める"""
    color = np.array(load(name, 'Diffuse', size)).astype(np.float32)
    occlusion = np.array(load(name, 'arm', size)).astype(np.float32)[..., :1] / 255
    return Image.fromarray(np.clip(color * (0.35 + 0.65 * occlusion), 0, 255).astype(np.uint8))


def stack(images):
    width, height = images[0].size
    sheet = Image.new('RGB', (width, height * len(images)))
    for i, image in enumerate(images):
        sheet.paste(image, (0, i * height))
    return sheet


GROUND = ['forrest_ground_01', 'brown_mud_leaves_01', 'forest_ground_04', 'mossy_rock', 'mossy_cobblestone']
stack([shaded(n, 1024) for n in GROUND]).save(f'{output}/ground_color.webp', quality=84)
stack([detail(n, 1024) for n in GROUND]).save(f'{output}/ground_detail.jpg', quality=90, subsampling=0)
for name, source, size in (('wall', 'medieval_blocks_03', 2048), ('floor', 'mossy_cobblestone', 1024), ('cloth', 'rough_linen', 1024)):
    shaded(source, size).save(f'{output}/{name}_color.webp', quality=84)
    detail(source, size).save(f'{output}/{name}_detail.jpg', quality=90, subsampling=0)

bark = f'{raw}/fir_tree_01/textures/fir_tree_01_trunk_b'
Image.open(f'{bark}_diff_1k.jpg').convert('RGB').save(f'{output}/bark_color.webp', quality=84)
Image.open(f'{bark}_nor_gl_1k.jpg').convert('RGB').save(f'{output}/bark_normal.jpg', quality=88, subsampling=0)
for name in ('fir_branch', 'fir_far'):
    Image.open(f'{built}/{name}.png').save(f'{output}/{name}_color.webp', quality=86, exact=True)
Image.open(f'{built}/fir_branch_normal.png').convert('RGB').save(f'{output}/fir_branch_normal.jpg', quality=88, subsampling=0)

# 空は地平線より上だけを使う。わずかに下まで残して継ぎ目を霧に隠す
panorama = Image.open(sky).convert('RGB')
width, height = panorama.size
panorama.crop((0, 0, width, height // 2)).resize((6144, 1536), Image.LANCZOS).save(f'{output}/sky.webp', quality=88)
shutil.copy(f'{raw}/belfast_sunset_puresky/belfast_sunset_puresky.hdr', f'{output}/sky_light.hdr')
