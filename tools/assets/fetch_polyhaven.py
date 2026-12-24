"""Poly Haven から素材を取得する。
使い方: python fetch_polyhaven.py 出力先 種類:名前:解像度 ...
種類は model、tex、hdri、alpha (透明度の画像だけ)"""
import json
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

output = sys.argv[1]
AGENT = {'User-Agent': 'game-asset-fetcher/1.0'}


def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=60).read()


jobs = []
for spec in sys.argv[2:]:
    kind, name, resolution = spec.split(':')
    files = json.loads(get('https://api.polyhaven.com/files/' + name))
    folder = f'{output}/{name}'
    if kind == 'model':
        model = files['gltf'][resolution]['gltf']
        jobs.append((model['url'], f'{folder}/{name}.gltf'))
        for relative, item in model['include'].items():
            path = os.path.normpath(f'{folder}/{relative}')
            assert path.startswith(os.path.normpath(folder) + os.sep), f'フォルダの外を指しています: {relative}'
            jobs.append((item['url'], path))
    elif kind == 'alpha':
        jobs.append((files['Alpha'][resolution]['png']['url'], f'{folder}/alpha.png'))
    elif kind == 'hdri':
        jobs.append((files['hdri'][resolution]['hdr']['url'], f'{folder}/{name}.hdr'))
    else:
        for part in ('Diffuse', 'nor_gl', 'arm', 'Displacement'):
            if part in files:
                jobs.append((files[part][resolution]['jpg']['url'], f'{folder}/{part}.jpg'))
            else:
                print('なし', name, part, list(files))


def run(job):
    url, path = job
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if not os.path.exists(path):
        with open(path, 'wb') as file:
            file.write(get(url))
    return os.path.getsize(path)


with ThreadPoolExecutor(8) as pool:
    print(len(jobs), 'files', sum(pool.map(run, jobs)) // 1000000, 'MB')
