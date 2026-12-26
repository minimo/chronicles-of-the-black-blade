"""CC0 の音源を切り出し、整え、重ねて、ゲーム用の音にまとめる。numpy、scipy、soundfile が必要。
使い方: python build_sounds.py 音源フォルダ public/assets/sounds data/soundBank.json [short]
short を付けると、短い音だけを作り直し、環境音と曲には触れない

音源フォルダには、docs/ASSETS.md の「音」の表にある名前で、配布元の書庫を展開した物を置く。
短い音は1本の bank.flac に並べ、位置を soundBank.json に書く。mp3 は先頭に無音が付いて位置がずれるため、短い音には使わない。
環境音は、前後に同じ内容の余白を付けて書き出す。mp3 の無音がどこに付いても、余白の内側で繰り返せば継ぎ目が出ない"""
import glob
import json
import os
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, resample_poly, sosfiltfilt

source, output, table, *only = sys.argv[1:]
RATE = LOOP_RATE = 44100
# 短い音どうしの間隔と、環境音の前後の余白 (秒)
GAP = 0.05
PAD = 0.25
# 咆哮の演技に合わせた声の長さ (秒)
ROAR = 2.7
# 弦の音の高さ (Hz)。data/audio.ts の AUDIO.string と合わせる
STRING = 220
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


def pick(folder, *names):
    """同じ書庫の音を、名前の順に読む"""
    prefix = {'breakhit': 'bfh1_', 'sfx100b': 'sfx100v2_'}.get(folder, '')
    return [read(f'{folder}/x/**/{prefix}{name}.ogg') for name in names]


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


def blow(x, longest=0.4):
    """打撃の音を、当たった瞬間から切り出す。重ねる音どうしの頭がそろい、鈍く聞こえなくなる"""
    peak = envelope(x, 0.002)
    first = np.argmax(peak > peak.max() * 0.4)
    x = x[max(0, first - int(0.0015 * RATE)):][:int(longest * RATE)]
    return fade(x, 0.001, min(0.12, len(x) / RATE * 0.5))


def snick(x):
    """当たった瞬間だけを短く残した、鋭い頭"""
    x = blow(x, 0.06)
    return x * np.exp(-np.arange(len(x)) / RATE * 55)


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
    """
    聞こえの大きさをそろえる。最も大きい 50ms の実効値を合わせ、はみ出す頂点は丸める。
    小さなスピーカーでは鳴らない低音は軽く数える。同じに数えると、低音の多い音だけが痩せて聞こえる
    """
    loud = max(envelope(band(x, 180), 0.05).max(), envelope(x, 0.05).max() * 0.5)
    x = x / loud * 10 ** (loudness / 20)
    return np.tanh(x * 1.05) / np.tanh(1.05) * 0.98 if abs(x).max() > 0.9 else x


def mix(*parts):
    """(音, 大きさ, 遅れ) を重ねる"""
    length = max(len(x) + int(delay * RATE) for x, _, delay in parts)
    out = np.zeros(length)
    for x, gain, delay in parts:
        at = int(delay * RATE)
        out[at:at + len(x)] += level(x) * gain
    return out


def close(x):
    """聞こえなくなった響きの終わりを切る"""
    loud = np.flatnonzero(envelope(x) > envelope(x).max() * 0.006)
    return fade(x[:loud[-1] + 1], 0, min(0.08, len(x) / RATE * 0.2))


def split(x, quiet=0.05, shortest=0.35):
    """無音で区切られた声を1つずつに分ける"""
    loud = envelope(x, 0.06) > envelope(x, 0.06).max() * quiet
    edges = np.flatnonzero(np.diff(np.concatenate([[0], loud.astype(int), [0]])))
    return [x[a:b] for a, b in edges.reshape(-1, 2) if b - a > shortest * RATE]


def thump(low, seconds, start=None, drive=3.0):
    """体や地面に響く低い打撃。歪ませて倍音を足し、小さなスピーカーでも重さが残るようにする"""
    t = np.arange(int(seconds * RATE)) / RATE
    frequency = low + ((start or low * 2.2) - low) * np.exp(-t * 34)
    return np.tanh(np.sin(np.cumsum(frequency) / RATE * 2 * np.pi) * np.exp(-t * 5.5 / seconds) * drive) * np.minimum(1, t / 0.0015) * np.minimum(1, (seconds - t) / 0.02)


def air(seconds, low, high, peak=0.5, narrow=1.6, rough=0.25):
    """空気を切る音。雑音の帯が、peak の時点で最も高く強くなり、過ぎると下がる"""
    count = int(seconds * RATE)
    t = np.linspace(0, 1, count)
    shape = np.where(t < peak, t / peak, (1 - t) / (1 - peak))
    centre = low * (high / low) ** (shape ** 1.3)
    noise = random.normal(size=count)
    # 刃の揺れで、わずかに波打つ
    flutter = 1 + rough * np.interp(t, np.linspace(0, 1, 9), random.normal(size=9))
    out, slow, fast = np.zeros(count), 0.0, 0.0
    step = 2 * np.sin(np.pi * np.minimum(centre, RATE / 7) / RATE)
    for i in range(count):
        slow += step[i] * fast
        fast += step[i] * (noise[i] - slow - fast / narrow)
        out[i] = fast
    return out * shape ** 1.7 * flutter


def cavern(x, seconds, share):
    """広い石の部屋の残響を足す"""
    t = np.arange(int(seconds * RATE)) / RATE
    impulse = band(random.normal(size=len(t)), 150, 3200) * np.exp(-t * 6 / seconds)
    return mix((np.pad(x, (0, len(t) - 1)), 1, 0), (fftconvolve(x, impulse), share, 0))


def field(x, share=0.16, seconds=0.5):
    """開けた土地の返り。地面と木立からの短い響きで、録音の途切れを隠す"""
    t = np.arange(int(seconds * RATE)) / RATE
    impulse = band(random.normal(size=len(t)), 260, 5200) * np.exp(-t * 7 / seconds) * np.minimum(1, t / 0.012)
    for at in (0.011, 0.019, 0.031, 0.047):
        impulse[int(at * RATE)] += 14 * np.exp(-at * 20) * random.choice((-1, 1))
    return mix((np.pad(x, (0, len(t) - 1)), 1, 0), (fftconvolve(x, impulse), share, 0))


def ringing(x, partials, seconds):
    """当たった音で刃を震わせる。整数倍にならない倍音を、高いものほど早く消す"""
    t = np.arange(int(seconds * RATE)) / RATE
    bars = sum(np.sin(2 * np.pi * f * t + i) * np.exp(-t * 6.5 / seconds * (1 + i * 0.45)) / (1 + i * 0.35) for i, f in enumerate(partials))
    return fftconvolve(band(blow(x, 0.05), 900), bars)[:len(t)] * np.minimum(1, (seconds - t) / 0.05)


def string(note, seconds):
    """太い腸線を指で弾いた音。弾いた雑音を弦の長さだけ巡らせ、巡るたびに高い側から消す"""
    size = int(RATE / note)
    count = int(seconds * RATE)
    out = np.zeros(count + size)
    out[:size] = band(np.tile(random.uniform(-1, 1, size), 3), 80, 2600)[size:size * 2]
    for i in range(size + 1, count + size):
        out[i] = 0.985 * (0.5 * out[i - size] + 0.5 * out[i - size - 1])
    # 胴の響き
    body = sum(np.sin(2 * np.pi * f * np.arange(int(0.12 * RATE)) / RATE) * np.exp(-np.arange(int(0.12 * RATE)) / RATE * 45) for f in (118, 214, 397))
    wood = fftconvolve(out[size:], body)[:count]
    return fade(out[size:] / abs(out).max() + wood / abs(wood).max() * 0.6, 0.002, 0.4)


# ---- 短い音 ----

def steps():
    grass = [read(f'stepgrass/x/**/flac/*Sand{side}{i}.flac') for side in 'LR' for i in (1, 2, 3)]
    stone = [read(f'stepgrass/x/**/flac/*Stone{side}{i}.flac') for side in 'LR' for i in (1, 2, 3)]
    gravel = [read(f'stepgravel/x/**/*gravel_{i}.flac') for i in ('04', '09', '10', '12')]
    gravel += [read(f'stepgravel/x/**/*and_ice_{i}.flac') for i in ('02', '04', '09', '21')]
    # 踵が沈む重さを、砂利の粒の下に敷く
    dirt = [mix((strike(band(pitch(x, 0.92), 90, 5600), 0.012, 0.28), 1, 0), (thump(78, 0.09, 170, 1.6), 0.3, 0.008)) for x in gravel]
    rubble = pick('breakhit', 'rock_falling_01', 'rock_falling_02', 'rock_falling_04', 'rock_falling_06')
    return {
        'stepGrass': [strike(band(x, 120, 9000)) for x in grass],
        'stepStone': [strike(band(x, 80, 8500)) for x in stone],
        'stepDirt': dirt,
        'stepPaw': [strike(band(pitch(x, 1.25), 200, 4200), 0.01, 0.14) for x in dirt[:4]],
        # 巨体が踏み込むと、土が沈み、石が転がる
        'stepHuge': [field(mix((thump(44, 0.42, 130, 5), 1, 0), (blow(band(boom, 40, 1600), 0.5), 0.6, 0), (band(pitch(x, 0.5), 60, 2400), 0.5, 0.01), (trim(stones, longest=0.5), 0.2, 0.06)), 0.2, 0.7)
                     for boom, x, stones in zip(pick('bang', 'bang_03', 'bang_09', 'cannon_02', 'bang_07'), dirt, rubble)],
        'leather': [trim(band(read(f'stepwear/x/**/step_lth{i}.ogg'), 180), 0.1) for i in (1, 2, 33, 4)],
        'mail': [trim(band(read(f'rpgpack/x/**/chainmail{i}.wav'), 500), 0.06, longest=0.32) for i in (1, 2)]
    }


def arms():
    clashes = [read(f'swordclash/x/**/sword_clash.{i}.ogg') for i in range(1, 11)]
    blades = [read(f'swordswing/x/**/sword.{i}.ogg') for i in (1, 4, 7, 9, 10)]
    swishes = [read(f'swishes/x/**/swish-{i}.wav') for i in (4, 6, 8, 9, 7)]
    plates = [read(f'stepmetal/x/**/metal_steps_{i}.wav') for i in ('09', '10', '11', '25', '18', '09')]
    cloth = read('rpgpack/x/**/cloth-heavy.wav')
    rattle = read('rpgpack/x/**/armor-light.wav')
    boards = pick('metalwood', 'wood_slam_01', 'wood_slam_03', 'wood_slam_04', 'wood_hit_04', 'wood_hit_08', 'wood_close_01')
    snaps = pick('sfx100', 'hit_01', 'hit_02') + pick('breakhit', 'hit_01', 'hit_03', 'hit_12', 'hit_08')
    wet = pick('rpgsfx', 'creature_slime_01', 'creature_slime_02', 'creature_slime_03') + pick('sfx100b', 'footstep_wet_01', 'footstep_wet_03', 'footstep_wet_02')
    bones = pick('metalwood', 'wood_cracking_01', 'wood_cracking_04') + pick('breakhit', 'wood_breaking_02', 'wood_breaking_04')
    slams = pick('sfx100', 'slam_02', 'slam_04', 'slam_07', 'slam_06')
    chains = pick('rpgsfx', 'chain_01', 'chain_02') + pick('breakhit', 'metal_hit_02', 'metal_falling_03') + pick('metalwood', 'metal_sheet_05')
    # 刃の震え。剣ごとに違う高さにする
    tones = [(1870, 3120, 4730, 6480, 8210), (2140, 3390, 5210, 7060, 9120), (1690, 2950, 4380, 6120, 7890), (2380, 3710, 5560, 7730, 9640)]
    return {
        'clash': [field(mix((trim(band(x, 400, 14000), 0.03, longest=0.8), 1, 0), (ringing(x, tones[i % 4], 0.7), 0.4, 0)), 0.14) for i, x in enumerate(clashes)],
        # 盾の板が受け止める鈍い響きに、刃の当たる音と、鉄の縁の鳴りを重ねる
        'block': [field(mix((blow(board, 0.3), 1, 0), (thump(105, 0.14, 380, 4), 0.7, 0), (snick(band(clash, 900)), 1, 0), (blow(band(clash, 900, 12000), 0.4), 0.5, 0), (blow(band(plate, 200), 0.3), 0.5, 0.003)), 0.16)
                  for board, clash, plate in zip(boards, clashes[3:], plates)],
        # 弾いた刃が澄んだ音で長く鳴る
        'parry': [field(mix((snick(band(clash, 500)), 1.6, 0), (blow(band(clash, 500), 0.5), 0.8, 0), (ringing(clash, partials, 1.7), 0.75, 0), (blow(board, 0.2), 0.5, 0), (thump(120, 0.12, 420, 4), 0.4, 0)), 0.2, 0.9)
                  for clash, partials, board in zip((clashes[8], clashes[1], clashes[9]), tones, boards)],
        # 構えが崩れ、板が割れ、金具が鳴る
        'shatter': [field(mix((blow(board, 0.35), 1, 0), (thump(70, 0.3, 300, 5), 0.8, 0), (blow(bone, 0.3), 0.6, 0.004), (blow(slam, 0.4), 0.7, 0), (trim(rattle), 0.45, 0.09)), 0.2, 0.7)
                    for board, bone, slam in zip(boards[1:], bones[2:], slams)],
        'blade': [trim(band(pitch(x, 0.8), 1500, 13000), 0.08, longest=0.5) for x in blades],
        # 判定が始まった時に鳴らす。刃が体に届く頃に、最も高く強くなる
        'whoosh': [mix((air(0.25 + i * 0.012, 420, 2300 + i * 130, 0.3), 1, 0), (trim(pitch(x, 0.55), 0.05), 0.5, 0), (air(0.18, 2600, 6800, 0.35, 1.1), 0.24, 0.015)) for i, x in enumerate(swishes)],
        'heave': [mix((air(0.4 + i * 0.03, 240, 1350 + i * 120, 0.28, 1.4), 1, 0), (trim(pitch(x, 0.36), 0.05), 0.5, 0), (air(0.26, 1700, 5200, 0.35, 1.1), 0.24, 0.03), (trim(pitch(cloth, 0.7)), 0.3, 0)) for i, x in enumerate(swishes[:3])],
        # 刃が食い込む鋭い音、体に響く重さ、裂ける湿った音の順に重ねる
        'cut': [field(mix((snick(snap), 1.5, 0), (thump(98 + i * 5, 0.13, 420, 4), 0.9, 0), (blow(band(moist, 260, 9000), 0.26), 0.42, 0.01), (blow(pitch(cloth, 0.9 + i * 0.05), 0.2), 0.3, 0.002)), 0.08, 0.35)
                for i, (snap, moist) in enumerate(zip(snaps, wet))],
        # 重い一撃は、骨まで届く
        'cleave': [field(mix((snick(snap), 1.6, 0), (thump(66 + i * 4, 0.24, 360, 5), 1.1, 0), (blow(slam, 0.34), 0.6, 0), (blow(bone, 0.2), 0.6, 0.006), (blow(pitch(band(moist, 200, 8000), 0.82), 0.4), 0.42, 0.018)), 0.12, 0.5)
                   for i, (snap, slam, bone, moist) in enumerate(zip(snaps[2:], slams, bones, wet))],
        # 相手の体に合わせて、斬った音に重ねる。鎖帷子、揺らぎの体、青銅の浮いた皮
        'ironHide': [field(mix((blow(band(x, 300), 0.3), 1, 0), (blow(band(plate, 500), 0.25), 0.6, 0), (ringing(clash, tones[i % 4], 0.35), 0.3, 0)), 0.1, 0.35) for i, (x, plate, clash) in enumerate(zip(chains, plates, clashes))],
        'mistHide': [cavern(mix((air(0.34, 700, 3600 + i * 500, 0.12, 2.4), 1, 0), (blow(pitch(glass, 0.5 + i * 0.07), 0.4), 0.42, 0)), 0.9, 0.4) for i, glass in enumerate(pick('sfx100', 'glass_01', 'glass_02', 'glass_04'))],
        'bronzeHide': [field(mix((blow(pitch(metal, 0.72), 0.6), 1, 0), (blow(pitch(slam, 0.8), 0.4), 0.8, 0), (thump(60, 0.22, 240, 4), 0.6, 0)), 0.16, 0.6)
                       for metal, slam in zip(pick('sfx100', 'metal_05', 'metal_04', 'metal_09', 'metal_07'), slams)],
        'draw': [field(mix((trim(band(read(f'rpgpack/x/**/sword-unsheathe{i}.wav'), 700), 0.03), 1, 0), (ringing(clashes[n], tones[n], 0.9), 0.32, 0.12)), 0.12) for n, i in enumerate(('', 2, 3))],
        'sheathe': [mix((trim(band(pitch(read(f'rpgpack/x/**/sword-unsheathe{i}.wav')[::-1], 0.85), 600, 10000), 0.05), 0.7, 0), (blow(lock, 0.12), 0.8, 0.2), (thump(150, 0.07, 320, 2), 0.4, 0.2)) for i, lock in zip((4, 5), pick('rpgsfx', 'lock_02', 'lock_03'))],
        # 地面を転がり、革と金具が鳴る
        'roll': [mix((trim(pitch(cloth, 0.72 + i * 0.08)), 0.9, 0), (blow(ground, 0.24), 1, 0.13), (trim(rattle), 0.4, 0.16), (blow(pitch(ground, 0.85), 0.24), 0.7, 0.34)) for i, ground in enumerate(pick('sfx100b', 'footstep_01', 'misc_16', 'misc_14'))]
    }


def things():
    strings = [string(STRING, 2) for _ in range(2)]
    coins = pick('rpgsfx', 'item_coins_01', 'item_coins_02', 'item_coins_03')
    hammers = pick('metalwood', 'hammer_02', 'hammer_04', 'hammer_01')
    lock, second = pick('rpgsfx', 'lock_02', 'lock_03')
    creak, groan = pick('metalwood', 'wood_squeak_01', 'wood_squeak_02')
    return {
        'string': strings,
        'coin': [trim(mix((trim(x), 1, 0), (trim(read(f'rpgpack/x/**/coin{i}.wav')), 0.4, 0.03))) for x, i in zip(coins, ('', 2, 3))],
        'bottle': [trim(read('rpgpack/x/**/bottle.wav'))],
        'gulp': [trim(read(f'rpgpack/x/**/bubble{i}.wav'), longest=0.4) for i in ('', 2)],
        'gear': [trim(mix((trim(read('rpgpack/x/**/armor-light.wav')), 1, 0), (trim(x), 0.6, 0.05))) for x in (read('rpgpack/x/**/chainmail1.wav'), *pick('rpgsfx', 'metal_02', 'metal_03'))],
        # 毛皮や布を、袋へ押し込む
        'pelt': [trim(mix((trim(pitch(read('rpgpack/x/**/cloth-heavy.wav'), 0.85)), 1, 0), (trim(pitch(read('rpgpack/x/**/cloth.wav'), rate)), 0.7, 0.1))) for rate in (0.8, 0.95)],
        'latch': [mix((blow(lock, 0.2), 1, 0), (trim(read('rpgpack/x/**/metal-small1.wav')), 0.6, 0.02)), mix((trim(second), 1, 0), (trim(read('rpgpack/x/**/metal-small2.wav')), 0.4, 0.06))],
        # 蓋がきしんで開き、縁に当たる
        'lid': [mix((trim(pitch(creak, 0.55, 0.8)), 0.55, 0), (blow(read('sfx100/x/**/wooded_box_open.ogg'), 0.3), 0.7, 0.02), (blow(pitch(read('metalwood/x/**/wood_close_01.ogg'), 0.8), 0.3), 1, 0.5))],
        'doorOpen': [mix((trim(pitch(x, 0.5, 0.72)), 0.6, 0.06), (blow(read('metalwood/x/**/door_open_01.ogg'), 0.25), 1, 0)) for x in (creak, groan)],
        'doorClose': [mix((trim(pitch(x, 0.62, 0.5)), 0.4, 0), (blow(shut, 0.4), 1, 0.68)) for x, shut in zip((creak, groan), pick('sfx100', 'door_close_03', 'door_close_04'))],
        'paper': [trim(x, 0.06, longest=0.8) for x in pick('rpgsfx', 'book_02', 'book_04')],
        # 槌が焼けた鉄を打つ
        'anvil': [field(mix((blow(x, 0.2), 1, 0), (ringing(x, (980, 2310, 3870, 5640), 0.9), 0.7, 0), (thump(130, 0.09, 300, 3), 0.4, 0)), 0.14) for x in hammers],
        'chop': [field(mix((blow(x, 0.25), 1, 0), (blow(y, 0.2), 0.6, 0.004), (thump(120, 0.09, 300, 3), 0.5, 0)), 0.14) for x, y in zip(pick('metalwood', 'wood_hit_04', 'wood_hit_01', 'wood_hammer_01'), pick('breakhit', 'wood_breaking_03', 'wood_breaking_04', 'wood_breaking_02'))],
        'creak': [trim(pitch(x, 0.6), 0.05) for x in (creak, groan)]
    }


def magic():
    fires = pick('rpgsfx', 'spell_fire_02', 'spell_fire_04', 'spell_fire_06')
    glints = pick('sfx100', 'glass_02', 'glass_04', 'glass_01')
    booms = pick('bang', 'bang_06', 'cannon_04', 'bang_09')
    hum = read('rpgpack/x/**/spell.wav')
    spirit = band(read('beasts/x/**/Spirit Shout.wav'), 200)
    lament = read('beasts/x/**/Demon Call One Voice.wav')
    whisper = trim(read('rpgsfx/x/**/spell_02.ogg'))

    def rise(seconds, share):
        """力が集まり、放つ瞬間へ向けて高まる"""
        t = np.linspace(0, 1, int(seconds * RATE))
        drawn = trim(fires[2])[::-1]
        drone = pitch(cut(hum, 0.3, 1.9), 1, 1.7)[:len(t)]
        voices = mix((air(seconds, 260, 3000, 0.93, 2.2), 1, 0), (np.pad(drone, (0, len(t) - len(drone))) * t, 0.8, 0), (drawn[-len(t):], share, max(0, seconds - len(drawn) / RATE)))
        return fade(voices[:len(t)] * t ** 1.4, 0.02, 0.05)

    return {
        'rise': [rise(0.9, 0.5), rise(0.9, 0.7)],
        # 塊が手を離れ、空気を裂いて飛ぶ
        'bolt': [field(mix((blow(band(x, 120), 0.5), 1, 0), (thump(110, 0.18, 620, 4), 0.7, 0), (air(0.4, 500, 3800, 0.14, 1.8), 0.6, 0)), 0.18, 0.6) for x in fires],
        'burst': [field(mix((blow(boom, 0.5), 1, 0), (blow(pitch(glint, 0.62), 0.3), 0.36, 0), (blow(band(x, 300), 0.45), 0.6, 0.01), (thump(74, 0.24, 380, 5), 0.6, 0)), 0.22, 0.8) for boom, glint, x in zip(booms, glints, fires)],
        # 揺らぎの膜が張る、受け止める、ほどける
        'ward': [cavern(mix((air(0.7, 380, 2600, 0.35, 2.6), 1, 0), (fade(pitch(cut(hum, 0.2, 2), 0.75), 0.05, 0.9), 0.8, 0), (trim(pitch(glints[0], 0.4)), 0.3, 0.12)), 1.4, 0.4)],
        'absorb': [cavern(mix((thump(140, 0.14, 420, 4), 0.7, 0), (blow(pitch(x, 0.55), 0.4), 0.7, 0), (air(0.3, 500, 2400, 0.1, 2.4), 1, 0)), 0.8, 0.35) for x in glints[:2]],
        'unravel': [cavern(air(0.8, 300, 2300, 0.15, 2.6), 0.9, 0.4)],
        # 亡霊の塊は、声を引きずって飛ぶ
        'orb': [cavern(mix((blow(pitch(cut(spirit, 0.1, 1.2), rate, rate * 0.6), 0.7), 0.8, 0), (air(0.5, 420, 2600, 0.15, 2), 1, 0)), 0.9, 0.35) for rate in (0.9, 1.05)],
        'quake': [cavern(mix((thump(50, 0.6, 260, 6), 1, 0), (blow(pitch(boom, 0.7), 0.8), 0.9, 0), (blow(pitch(cut(spirit, 0.1, 1.4), 0.5), 0.9), 0.5, 0.02), (air(0.7, 300, 2200, 0.12, 1.6), 0.5, 0)), 1.2, 0.3) for boom in booms[:2]],
        # 刃が魂を啜る
        'soul': [cavern(mix((air(0.95, 300, 3400, 0.8, 3), 1, 0), (fade(pitch(cut(lament, 9.6, 11.6), 1.5, 2.1)[::-1], 0.3, 0.1), 0.7, 0), (thump(58, 0.4, 150, 5), 0.8, 0.86)), 1.2, 0.35)],
        'whisper': [cavern(fade(mix((air(1.5, 700, 3000, 0.45, 2.2), 1, 0), (pitch(whisper, 0.5), 0.3, 0.3)), 0.2, 0.6), 1.4, 0.4)],
        'maw': [cavern(fade(mix((pitch(cut(lament, 9.6, 12.4), 0.7, 0.55), 1, 0), (pitch(cut(spirit, 0, 2), 0.42), 0.7, 0.3), (thump(40, 1.2, 60, 6), 0.7, 0.1)), 0.4, 1.2), 1.6, 0.5)]
    }


def voices():
    calls = split(band(read('snarl5/a.ogg'), 60))
    attacks = split(band(read('snarl4/a.ogg'), 60))
    growls = {i: read(f'beasts/x/**/Beast Growl {i}.wav') for i in (2, 3, 5)}
    demon = read('beasts/x/**/Demon Growl.wav')
    spirit = read('beasts/x/**/Spirit Shout.wav')
    lament = read('beasts/x/**/Demon Call One Voice.wav')
    dying = read('beasts/x/**/Dieing Beast.wav')
    human = lambda i: trim(band(read(f'creature2/x/**/human_0{i}.ogg'), 90, 7000), 0.05)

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
        'houndHurt': [strike(pitch(x, 1.55, 1.15), 0.03, 0.34) for x in (attacks[4], attacks[6], calls[5])],
        'houndDie': [trim(pitch(x, 1.5, 0.95), 0.05, longest=0.8) for x in calls[5:7]],
        'manLunge': [pitch(human(i), 0.88) for i in (1, 3, 7)],
        'manHurt': [pitch(human(i), 0.9) for i in (2, 5, 6)],
        'manDie': [trim(pitch(read(f'creature2/x/**/die_0{i}.ogg'), 0.86, 0.76), 0.04) for i in (2, 3)],
        'wraithCall': [cavern(fade(pitch(band(spirit, 200), a, b), 0.15, 0.4), 1.4, 0.7) for a, b in ((0.6, 0.72), (0.5, 0.56))],
        # 斬られた瞬間に形が破れ、声が遠のく
        'wraithDie': [cavern(mix((air(0.7, 500, 3800, 0.08, 2.2), 1.2, 0), (fade(pitch(cut(lament, 9.9, 12.4), 1.35, 0.8), 0.04, 1.4), 0.9, 0)), 1.5, 0.5)],
        'beastRoar': [roar(attacks[4], calls[2], 0.4), roar(attacks[6], calls[4], 2.2)],
        'beastGrowl': [fade(mix((pitch(growls[5], 0.78), 1, 0), (pitch(calls[i], 0.42), 0.5, 0.1))[:int(1.7 * RATE)], 0.06, 0.7) for i in (3, 7)],
        'beastHurt': [fade(mix((strike(pitch(attacks[i], 0.62, 0.42), 0.04, 0.9), 1, 0), (strike(pitch(growls[2], 0.9), 0.04, 0.8), 0.5, 0)), 0.02, 0.35) for i in (5, 7)],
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
for name, variants in {**steps(), **arms(), **things(), **magic(), **voices()}.items():
    places[name] = []
    for x in variants:
        x = level(close(x))
        places[name].append([round(at / RATE, 4), round(len(x) / RATE, 4)])
        bank += [x, gap]
        at += len(x) + len(gap)
sf.write(f'{output}/bank.flac', np.concatenate(bank), RATE, subtype='PCM_16')

if 'short' in only:
    with open(table) as file:
        kept = json.load(file)
    loops, tracks = kept['loops'], kept['music']
else:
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
