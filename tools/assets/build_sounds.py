"""CC0 の音源を切り出し、整え、重ねて、ゲーム用の音にまとめる。numpy、scipy、soundfile が必要。
使い方: python build_sounds.py 音源フォルダ public/assets/sounds data/soundBank.json

音源フォルダには、docs/ASSETS.md の「音」の表にある名前で、配布元の書庫を展開した物を置く。
短い音は1本の bank.flac に並べ、位置を soundBank.json に書く。mp3 は先頭に無音が付いて位置がずれるため、短い音には使わない。
環境音は、前後に同じ内容の余白を付けて書き出す。mp3 の無音がどこに付いても、余白の内側で繰り返せば継ぎ目が出ない"""
import glob
import json
import os
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfiltfilt

source, output, table = sys.argv[1:]
RATE = 32000
LOOP_RATE = 44100
# 短い音どうしの間隔と、環境音の前後の余白 (秒)
GAP = 0.05
PAD = 0.25
# 咆哮の演技に合わせた声の長さ (秒)
ROAR = 2.7
random = np.random.default_rng(7)


# ---- 部品 ----

def read(path, rate=RATE, mono=True):
    found = sorted(glob.glob(f'{source}/{path}', recursive=True))
    assert len(found) == 1, f'音源が1つに決まりません: {path} {found}'
    data, original = sf.read(found[0], always_2d=True)
    if mono:
        data = data.mean(1, keepdims=True)
    divisor = np.gcd(rate, original)
    data = resample_poly(data, rate // divisor, original // divisor, axis=0)
    return data[:, 0] if mono else data


def cut(x, start, end):
    return x[int(start * RATE):int(end * RATE)]


def band(x, low=None, high=None, rate=RATE):
    if low:
        x = sosfiltfilt(butter(2, low, 'high', fs=rate, output='sos'), x, axis=0)
    if high:
        x = sosfiltfilt(butter(2, high, 'low', fs=rate, output='sos'), x, axis=0)
    return x


def pitch(x, ratio, end=None):
    """速さごと高さを変える。end を渡すと、終わりへ向けて滑らかに変わる"""
    end = ratio if end is None else end
    at, places = 0.0, []
    while at < len(x) - 1:
        places.append(at)
        at += ratio + (end - ratio) * at / len(x)
    return np.interp(places, np.arange(len(x)), x)


def envelope(x, seconds=0.01):
    size = max(1, int(seconds * RATE))
    return np.sqrt(np.convolve(x * x, np.ones(size) / size, 'same'))


def trim(x, threshold=0.04, tail=0.03, longest=None):
    """前後の静かな部分を落とす。鳴り始めの遅れをなくすため、頭は詰めて切る"""
    loud = np.where(envelope(x) > envelope(x).max() * threshold)[0]
    x = x[max(0, loud[0] - int(0.002 * RATE)):loud[-1] + int(tail * RATE)]
    if longest:
        x = x[:int(longest * RATE)]
    return fade(x, 0.002, min(0.06, len(x) / RATE * 0.3))


def strike(x, lead=0.02, longest=0.34):
    """最も強い瞬間の直前から切り出し、動きと同時に聞こえるようにする。鋭い山は抑えて、耳に刺さらなくする"""
    peak = envelope(x, 0.02)
    # 強い山がいくつもあるときは、最初の山に合わせる
    first = np.argmax(peak > peak.max() * 0.6)
    x = x[max(0, first - int(lead * RATE)):][:int(longest * RATE)]
    return fade(soften(x), 0.004, 0.08)


def soften(x, amount=0.55):
    """周りより飛び出した山だけを下げる"""
    around = envelope(x, 0.04) * 2.2 + 1e-6
    over = np.maximum(1, abs(x) / around)
    return x / over ** amount


def fade(x, start, end):
    x = x.copy()
    a, b = int(start * RATE), int(end * RATE)
    if a:
        x[:a] *= np.linspace(0, 1, a)
    if b:
        x[-b:] *= np.linspace(1, 0, b) ** 1.5
    return x


def level(x, loudness=-15.0):
    """聞こえの大きさをそろえる。最も大きい 50ms の実効値を合わせ、はみ出す頂点は丸める"""
    x = x / envelope(x, 0.05).max() * 10 ** (loudness / 20)
    return np.tanh(x * 1.05) / np.tanh(1.05) * 0.98 if abs(x).max() > 0.9 else x


def mix(*parts):
    """(音, 大きさ, 遅れ) を重ねる"""
    length = max(len(x) + int(delay * RATE) for x, _, delay in parts)
    out = np.zeros(length)
    for x, gain, delay in parts:
        at = int(delay * RATE)
        out[at:at + len(x)] += level(x) * gain
    return out


def split(x, quiet=0.05, shortest=0.35):
    """無音で区切られた声を1つずつに分ける"""
    loud = envelope(x, 0.06) > envelope(x, 0.06).max() * quiet
    edges = np.flatnonzero(np.diff(np.concatenate([[0], loud.astype(int), [0]])))
    return [x[a:b] for a, b in edges.reshape(-1, 2) if b - a > shortest * RATE]


def thump(low, seconds, start=None):
    """地面や体に響く低い打撃"""
    t = np.arange(int(seconds * RATE)) / RATE
    frequency = low + ((start or low * 2.2) - low) * np.exp(-t * 28)
    return np.sin(np.cumsum(frequency) / RATE * 2 * np.pi) * np.exp(-t * 5.5 / seconds) * np.minimum(1, t / 0.003)


def cavern(x, seconds, share):
    """広い石の部屋の残響を足す"""
    t = np.arange(int(seconds * RATE)) / RATE
    impulse = band(random.normal(size=len(t)), 150, 3200) * np.exp(-t * 6 / seconds)
    wet = np.convolve(x, impulse)
    return mix((np.pad(x, (0, len(wet) - len(x))), 1, 0), (wet, share, 0))


# ---- 短い音 ----

def steps():
    grass = [read(f'stepgrass/x/**/flac/*Sand{side}{i}.flac') for side in 'LR' for i in (1, 2, 3)]
    stone = [read(f'stepgrass/x/**/flac/*Stone{side}{i}.flac') for side in 'LR' for i in (1, 2, 3)]
    gravel = [read(f'stepgravel/x/**/*gravel_{i}.flac') for i in ('04', '09', '10', '12')]
    gravel += [read(f'stepgravel/x/**/*and_ice_{i}.flac') for i in ('02', '04', '09', '21')]
    dirt = [strike(band(pitch(x, 0.92), 90, 2600), longest=0.28) for x in gravel]
    return {
        'stepGrass': [strike(band(x, 120, 6500)) for x in grass],
        'stepStone': [strike(band(x, 80, 6000)) for x in stone],
        'stepDirt': dirt,
        'stepPaw': [strike(band(pitch(x, 1.25), 200, 3000), 0.01, 0.14) for x in dirt[:4]],
        'stepHuge': [mix((thump(44, 0.42), 1, 0), (band(pitch(x, 0.5), 40, 900), 0.55, 0.01)) for x in dirt[:4]],
        'leather': [trim(band(read(f'stepwear/x/**/step_lth{i}.ogg'), 180), 0.1) for i in (1, 2, 33, 4)],
        'mail': [trim(band(read(f'rpgpack/x/**/chainmail{i}.wav'), 500), 0.06, longest=0.32) for i in (1, 2)]
    }


def arms():
    clashes = [read(f'swordclash/x/**/sword_clash.{i}.ogg') for i in range(1, 11)]
    plates = [read(f'stepmetal/x/**/metal_steps_{i}.wav') for i in ('09', '10', '11', '25', '18')]
    blades = [read(f'swordswing/x/**/sword.{i}.ogg') for i in (1, 4, 7, 9, 10)]
    air = [read(f'swishes/x/**/swish-{i}.wav') for i in (4, 6, 8, 9, 7)]
    cloth = read('rpgpack/x/**/cloth-heavy.wav')
    bites = [read(f'rpgpack/x/**/bite-small{i}.wav') for i in ('', 2, 3)]
    return {
        'clash': [trim(band(x, 400, 11000), 0.03, longest=0.8) for x in clashes],
        # 盾の板が受け止める鈍い響きに、刃の当たる音を重ねる
        'block': [mix((pitch(plate, 0.62), 1, 0), (thump(95, 0.16), 0.7, 0), (trim(band(clash, 900, 9000), 0.05, longest=0.4), 0.42, 0.002))
                  for plate, clash in zip(plates, clashes[3:])],
        'blade': [trim(band(pitch(x, 0.8), 1500, 9000), 0.08, longest=0.5) for x in blades],
        'whoosh': [mix((trim(pitch(x, 0.42), 0.05), 1, 0), (trim(band(pitch(x, 0.6), 250), 0.05), 0.5, 0.02)) for x in air],
        'flesh': [mix((thump(62, 0.2, 170), 0.9, 0), (trim(pitch(cloth, 0.8 + i * 0.12), 0.06, longest=0.24), 0.8, 0), (trim(band(bite, 300, 4200), 0.06, longest=0.22), 0.5, 0.006))
                  for i, bite in enumerate(bites)],
        'draw': [trim(band(read(f'rpgpack/x/**/sword-unsheathe{i}.wav'), 900), 0.03) for i in ('', 2, 3)],
        'sheathe': [mix((trim(band(pitch(read(f'rpgpack/x/**/sword-unsheathe{i}.wav')[::-1], 0.85), 700, 8000), 0.05), 0.7, 0), (thump(150, 0.07, 320), 0.6, 0.2)) for i in (4, 5)]
    }


def things():
    return {
        'coin': [trim(read(f'rpgpack/x/**/coin{i}.wav'), 0.05) for i in ('', 2, 3)],
        'bottle': [trim(read('rpgpack/x/**/bottle.wav'))],
        'gulp': [trim(read(f'rpgpack/x/**/bubble{i}.wav'), longest=0.4) for i in ('', 2)],
        'gear': [trim(read('rpgpack/x/**/armor-light.wav')), trim(read('rpgpack/x/**/chainmail1.wav'))],
        'latch': [mix((trim(read('rpgpack/x/**/metal-small1.wav')), 0.7, 0), (trim(pitch(read('rpgpack/x/**/wood-small.wav'), 0.55)), 1, 0.05))],
        'paper': [trim(band(read('rpgpack/x/**/cloth.wav'), 500), 0.05)]
    }


def voices():
    calls = split(band(read('snarl5/a.ogg'), 60))
    attacks = split(band(read('snarl4/a.ogg'), 60))
    growls = {i: read(f'beasts/x/**/Beast Growl {i}.wav') for i in (2, 3, 5)}
    demon = read('beasts/x/**/Demon Growl.wav')
    spirit = read('beasts/x/**/Spirit Shout.wav')
    lament = read('beasts/x/**/Demon Call One Voice.wav')
    dying = read('beasts/x/**/Dieing Beast.wav')
    human = lambda i: trim(band(read(f'creature2/x/**/human_0{i}.ogg'), 90, 5200), 0.05)

    def swell(seconds):
        """すぐに立ち上がり、息が切れるように消える"""
        t = np.linspace(0, 1, int(seconds * RATE))
        return np.minimum(1, t / 0.08) * np.clip((1 - t) / 0.4, 0, 1) ** 1.2

    def roar(a, b, start):
        return cavern(mix(
            (fade(pitch(growls[3], 0.72, 0.62), 0.12, 0.7), 1, 0), (fade(pitch(a, 0.44, 0.34), 0.05, 0.6), 0.85, 0.05),
            (fade(pitch(b, 0.36, 0.3), 0.1, 0.6), 0.6, 0.5), (fade(pitch(cut(demon, start, start + 2.4), 0.8), 0.2, 0.8), 0.45, 0.1)
        )[:int(ROAR * RATE)] * swell(ROAR), 1.3, 0.35)

    return {
        'houndGrowl': [trim(pitch(x, 0.94), 0.05) for x in calls[:5]],
        'houndLunge': [strike(pitch(x, 1.06), 0.05, 0.75) for x in attacks[3:8]],
        'houndDie': [trim(pitch(x, 1.5, 0.95), 0.05, longest=0.8) for x in calls[5:7]],
        'manLunge': [pitch(human(i), 0.88) for i in (1, 3, 7)],
        'manHurt': [pitch(human(i), 0.9) for i in (2, 5, 6)],
        'manDie': [trim(pitch(read(f'creature2/x/**/die_0{i}.ogg'), 0.86, 0.76), 0.04) for i in (2, 3)],
        'wraithCall': [cavern(fade(pitch(band(spirit, 200), a, b), 0.15, 0.4), 1.4, 0.7) for a, b in ((0.6, 0.72), (0.5, 0.56))],
        'wraithDie': [cavern(fade(pitch(cut(lament, 9.6, 12.4), 1.2, 0.9), 0.3, 0.9), 1.6, 0.6)],
        'beastRoar': [roar(attacks[4], calls[2], 0.4), roar(attacks[6], calls[4], 2.2)],
        'beastGrowl': [fade(mix((pitch(growls[5], 0.78), 1, 0), (pitch(calls[i], 0.42), 0.5, 0.1))[:int(1.7 * RATE)], 0.06, 0.7) for i in (3, 7)],
        'beastHurt': [strike(mix((pitch(attacks[i], 0.5, 0.42), 1, 0), (pitch(growls[2], 0.9), 0.4, 0)), 0.06, 1.1) for i in (5, 7)],
        'beastDie': [cavern(mix((fade(pitch(growls[3], 0.7, 0.42), 0.1, 1.2), 1, 0), (fade(pitch(dying, 0.6, 0.36), 0.05, 0.8), 0.6, 0.6))[:int(3.4 * RATE)] * swell(3.4), 1.4, 0.35)]
    }


# ---- 環境音と音楽 ----

def loop(x, seconds, blend, rate):
    """終わりを始まりに重ねて、繰り返せるようにする"""
    size, overlap = int(seconds * rate), int(blend * rate)
    assert len(x) >= size + overlap, f'長さが足りません: {len(x) / rate:.1f}秒'
    x = x[:size + overlap].copy()
    ramp = np.sin(np.linspace(0, np.pi / 2, overlap)).reshape(-1, *[1] * (x.ndim - 1))
    x[:overlap] = x[:overlap] * ramp + x[size:] * ramp[::-1]
    return x[:size]


def steady(x, target, rate):
    x = x / np.sqrt((x ** 2).mean()) * 10 ** (target / 20)
    return np.tanh(x) if abs(x).max() > 0.95 else x


def ambience():
    """繰り返す環境音。値は (音, 1周期の秒数)"""
    get = lambda path, mono: read(path, LOOP_RATE, mono)
    wind = band(get('mildwind/w.wav', False), 110, 5200, LOOP_RATE)
    whistle = band(get('wind1/wind1.wav', True), 300, 2400, LOOP_RATE)
    fire = band(get('fire2/fire.wav', True), 55, None, LOOP_RATE)
    # 爆ぜる音は燃える音に埋もれているため、高い側だけを持ち上げる
    fire = steady(fire, -20, LOOP_RATE) + band(steady(fire, -20, LOOP_RATE), 1400, None, LOOP_RATE) * 5
    return {'wind': (loop(wind[LOOP_RATE:], 38, 4, LOOP_RATE), 38), 'whistle': (loop(whistle, 40, 4, LOOP_RATE), 40), 'fire': (loop(fire, 24, 2, LOOP_RATE), 24)}


def music():
    """繰り返しで継ぎ目なくつながる曲。値は (音源, 1周期の秒数。無ければ全体)"""
    return {'wander': 'cathedral/a.ogg', 'depths': 'cavern2/a.ogg', 'battle': 'pursuit/a.wav'}


def write_mp3(name, data, quality):
    sf.write(f'{output}/{name}.mp3', data, LOOP_RATE, format='MP3', subtype='MPEG_LAYER_III', bitrate_mode='VARIABLE', compression_level=quality)


os.makedirs(output, exist_ok=True)
bank, places, at = [], {}, 0
gap = np.zeros(int(GAP * RATE))
for name, variants in {**steps(), **arms(), **things(), **voices()}.items():
    places[name] = []
    for x in variants:
        x = level(x)
        places[name].append([round(at / RATE, 4), round(len(x) / RATE, 4)])
        bank += [x, gap]
        at += len(x) + len(gap)
sf.write(f'{output}/bank.flac', np.concatenate(bank), RATE, subtype='PCM_16')

loops = {}
for name, (data, seconds) in ambience().items():
    edge = int(PAD * LOOP_RATE)
    data = steady(data, -20, LOOP_RATE)
    write_mp3(name, np.concatenate([data[-edge:], data, data[:edge]]), 0.45)
    loops[name] = {'start': PAD, 'end': PAD + seconds}

# 曲は2つの再生を重ねてつなぐ。重ねる分だけ、頭の部分を終わりにも付けておく
OVERLAP = 4
tracks = {}
for name, path in music().items():
    data = steady(read(path, LOOP_RATE, False), -20, LOOP_RATE)
    tracks[name] = {'seconds': round(len(data) / LOOP_RATE, 3), 'overlap': OVERLAP}
    write_mp3(name, np.concatenate([data, data[:OVERLAP * LOOP_RATE]]), 0.5)

with open(table, 'w') as file:
    file.write(json.dumps({'cues': places, 'loops': loops, 'music': tracks}, separators=(',', ':')) + '\n')
print(f'短い音 {sum(map(len, places.values()))} 個 {at / RATE:.1f} 秒', {name: len(v) for name, v in places.items()})
for path in sorted(glob.glob(f'{output}/*')):
    print(os.path.basename(path), f'{os.path.getsize(path) / 1024:.0f}KB')
