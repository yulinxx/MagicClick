#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gen-speech.py — 生成「学字母 / 学拼音」的本地录音（男女双音色）

为什么不用系统 TTS 现场合成：
  1. 每台设备的系统音色不同，同一个孩子在两种设备上听到的是两个人；
  2. macOS/iOS 会把单独的大写字母念成 "capital A"；
  3. 裸拉丁拼音（ang / zhi）交给中文引擎会被逐字母念成英文。

产物：
  assets/audio/en-alphabet/{female,male}/<letter>.mp3
  assets/audio/zh-pinyin/{female,male}/<slug>.mp3
  两个目录下的 manifest.json（schema v2，每条含 female / male 两个文件）

用法：
  python3 scripts/gen-speech.py            # 全量重建
  python3 scripts/gen-speech.py --only zh  # 只做拼音
  python3 scripts/gen-speech.py --dry-run  # 只打印将要合成的文本

依赖：pip install --user edge-tts

TODO（等玩法侧完善后再做）：把 en-words / en-sentences 也纳入同一条管线——
现成录音是 AvaNeural 女声，男声缺一整套；中文汉字/词语/古诗还没有任何录音。
扩的时候只要在 build() 里加一组 entries + manifest key，并让 audio.js 的
recordedKind 多认一种 kind 即可。
"""

import argparse
import array
import asyncio
import glob
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import wave

try:
    import edge_tts
except ImportError:
    sys.exit('缺少 edge-tts：pip install --user edge-tts')
try:
    import lameenc
except ImportError:
    sys.exit('缺少 lameenc：pip install --user lameenc')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO = os.path.join(ROOT, 'assets', 'audio')
TODAY = '2026-12-08'

# ---- 音色：每个语言只保留一个女声 + 一个男声（选定后其它音色不再保留）----
# 中文男声为什么不是 Yunxi / Yunjian：
#   Yunxi 对 e / en / eng 会拖到 0.9–1.1 秒（额、恩、鞥 都是），单韵母像叹气；
#   Yunjian 是体育解说腔，单个音节偏"喊"。Yunxia 是卡通童声，最贴儿童场景。
# 英文男声 Brian 比 Andrew 更随和口语化，单个字母不"念稿"。
VOICES = {
    'zh': {'female': 'zh-CN-XiaoxiaoNeural', 'male': 'zh-CN-YunxiaNeural'},
    'en': {'female': 'en-US-AvaNeural', 'male': 'en-US-BrianNeural'},
}
# 语速放慢：单字母/单音节本身极短，慢一点孩子才跟得上；
# 运行时还会再叠一次 playbackRate，这里只做温和的 -15%，避免过度拖沓。
RATE = {'zh': '-15%', 'en': '-15%'}
GENDERS = ('female', 'male')

# 合成出来的 mp3 首尾各带 0.7–1.3 秒静音（引擎默认填充），
# 两遍朗读之间就会多出一大段空白，所以统一裁掉，只留自然的起落。
TRIM_LEAD = 0.08
TRIM_TAIL = 0.18
TRIM_FLOOR = 0.02      # 相对峰值的静音阈值
# 响度对齐：不同音色出厂音量差 4–7dB（Yunxia 明显偏轻），
# 不归一化的话切男女声会一下大声一下小声。统一拉到 -20 dBFS RMS，峰值留 5% 余量。
TARGET_RMS_DBFS = -20.0
PEAK_CEILING = 0.95
MP3_BITRATE = 64       # kbps，24kHz 单声道足够

# ---- 拼音朗读文本（呼读音）----
# 送进 TTS 的不是裸拼音字母，而是同音汉字：中文引擎读 "b" 会念成英文 "bee"。
# 优先用第一声（小学呼读音），没有常用字时才退到别的声调。
PINYIN_TEXT = {
    'a': '啊', 'o': '哦', 'e': '鹅', 'i': '衣', 'u': '乌', 'ü': '鱼',
    'b': '波', 'p': '坡', 'm': '摸', 'f': '佛', 'd': '得', 't': '特',
    'n': '呢', 'l': '勒', 'g': '哥', 'k': '科', 'h': '喝', 'j': '鸡',
    'q': '七', 'x': '西', 'zh': '知', 'ch': '吃', 'sh': '诗', 'r': '日',
    'z': '资', 'c': '次', 's': '思',
    'ai': '爱', 'ei': '诶', 'ui': '威', 'ao': '袄', 'ou': '偶', 'iu': '优',
    'ie': '耶', 'üe': '月', 'er': '耳', 'an': '安', 'en': '恩', 'in': '因',
    'un': '温', 'ün': '晕', 'ang': '昂', 'eng': '鞥', 'ing': '英', 'ong': '翁',
    'zhi': '知', 'chi': '吃', 'shi': '诗', 'ri': '日', 'zi': '资', 'ci': '次',
    'si': '思', 'yi': '衣', 'wu': '乌', 'yu': '鱼', 'ye': '耶', 'yue': '月',
    'yuan': '圆', 'yin': '音', 'yun': '晕', 'ying': '英',
}

SLUG = {'ü': 'v', 'üe': 've'}

# 单词里少数连写的词，朗读时要断开，否则引擎会念成一个怪词（文件名不变）
SPEECH_TEXT_OVERRIDE = {'icecream': 'ice cream'}


def slug_of(key, hyphen=False):
    k = SLUG.get(key, key)
    return k.replace(' ', '-') if hyphen else k


def pinyin_items():
    """从题库里取全部拼音条目：text → 朗读文本（示例字兜底）。"""
    out = {}
    for f in sorted(glob.glob(os.path.join(ROOT, 'data', 'zh', 'pinyin_L*.json'))):
        with open(f, encoding='utf-8') as fh:
            for it in json.load(fh).get('items', []):
                key = str(it.get('text', '')).strip()
                if not key:
                    continue
                out.setdefault(key, PINYIN_TEXT.get(key) or it.get('word') or key)
    return out


def letters():
    return {c: c for c in 'abcdefghijklmnopqrstuvwxyz'}


def words_items():
    """以现有 en-words 清单的 key 为准（177 个词），朗读文本默认就是词本身。"""
    path = os.path.join(AUDIO, 'en-words', 'manifest.json')
    with open(path, encoding='utf-8') as fh:
        keys = list((json.load(fh).get('words') or {}).keys())
    return {k: SPEECH_TEXT_OVERRIDE.get(k, k) for k in keys}


def sentence_items():
    path = os.path.join(AUDIO, 'en-sentences', 'manifest.json')
    with open(path, encoding='utf-8') as fh:
        keys = list((json.load(fh).get('sentences') or {}).keys())
    return {k: k for k in keys}


def decode_wav(src_mp3, dst_wav):
    """用系统自带 afconvert 解码成 24kHz 单声道 PCM（macOS 无需装 ffmpeg）。"""
    subprocess.run(
        ['afconvert', '-f', 'WAVE', '-d', 'LEI16@24000', '-c', '1', src_mp3, dst_wav],
        check=True, capture_output=True)


def trim_pcm(path):
    """裁掉首尾静音：按 10ms 窗算包络，留出自然起落与 8ms 淡出。"""
    w = wave.open(path)
    sr = w.getframerate()
    pcm = array.array('h')
    pcm.frombytes(w.readframes(w.getnframes()))
    w.close()
    win = max(1, int(sr * 0.01))
    env = [sum(abs(x) for x in pcm[i:i + win]) / win
           for i in range(0, max(1, len(pcm) - win + 1), win)]
    peak = max(env) or 1
    idx = [i for i, v in enumerate(env) if v > peak * TRIM_FLOOR]
    if not idx:
        return pcm, sr
    start = max(0, int((idx[0] * 0.01 - TRIM_LEAD) * sr))
    end = min(len(pcm), int((idx[-1] * 0.01 + 0.01 + TRIM_TAIL) * sr))
    out = pcm[start:end]
    fade = min(len(out), int(sr * 0.008))
    for i in range(fade):
        out[len(out) - 1 - i] = int(out[len(out) - 1 - i] * i / fade)

    # 响度归一化：先算 RMS 增益，再用峰值上限夹一次，避免削顶
    if len(out):
        rms = math.sqrt(sum(x * x for x in out) / len(out))
        peak = max(abs(x) for x in out) or 1
        if rms > 0:
            gain = min((32768 * 10 ** (TARGET_RMS_DBFS / 20)) / rms,
                       (32767 * PEAK_CEILING) / peak)
            for i, x in enumerate(out):
                v = int(x * gain)
                out[i] = 32767 if v > 32767 else (-32768 if v < -32768 else v)
    return out, sr


def encode_mp3(pcm, sr, dst):
    enc = lameenc.Encoder()
    enc.set_bit_rate(MP3_BITRATE)
    enc.set_in_sample_rate(sr)
    enc.set_channels(1)
    enc.set_quality(2)
    data = enc.encode(pcm.tobytes()) + enc.flush()
    with open(dst, 'wb') as fh:
        fh.write(data)


async def synth(text, voice, rate, path, sem, retries=3):
    async with sem:
        for attempt in range(1, retries + 1):
            tmp = tempfile.mkdtemp(prefix='tts-')
            raw = os.path.join(tmp, 'raw.mp3')
            wav = os.path.join(tmp, 'raw.wav')
            try:
                await edge_tts.Communicate(text, voice, rate=rate).save(raw)
                if os.path.getsize(raw) < 1200:
                    raise RuntimeError('音频为空')
                decode_wav(raw, wav)
                pcm, sr = trim_pcm(wav)
                if len(pcm) < sr * 0.08:
                    raise RuntimeError('有声段过短')
                encode_mp3(pcm, sr, path)
                return True
            except Exception as e:  # noqa: BLE001 — 网络抖动重试即可
                if attempt == retries:
                    print(f'  ! 失败 {os.path.basename(path)} ({text}): {e}')
                    return False
                await asyncio.sleep(1.2 * attempt)
            finally:
                shutil.rmtree(tmp, ignore_errors=True)
        return False


async def build(lang, entries, base_dir, manifest_key, desc, dry, slug=None):
    slug_fn = slug or slug_of
    jobs = []
    sem = asyncio.Semaphore(4)
    for key, text in entries.items():
        for g in GENDERS:
            rel = f'{g}/{slug_fn(key)}.mp3'
            path = os.path.join(base_dir, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            jobs.append((key, text, VOICES[lang][g], RATE[lang], path))
    if dry:
        for key, text, voice, rate, path in jobs:
            print(f'  {os.path.relpath(path, ROOT)}  <-  "{text}"  {voice} {rate}')
        return True

    print(f'[{lang}] {len(entries)} 条 × {len(GENDERS)} 音色 = {len(jobs)} 个文件')
    results = await asyncio.gather(*[
        synth(text, voice, rate, path, sem) for _, text, voice, rate, path in jobs
    ])
    ok = sum(1 for r in results if r)
    print(f'[{lang}] 完成 {ok}/{len(jobs)}')

    manifest = {
        'schema': 'v2',
        'note': '本地预生成录音清单（schema v2）：保留已生成的女声/男声音频；缺少对应文件时运行时静默跳过。',
        'updated': TODAY,
        'base': f'assets/audio/{os.path.basename(base_dir)}/',
        'description': desc,
        'voices': VOICES[lang],
        'rate': RATE[lang],
        manifest_key: {
            key: {g: f'{g}/{slug_fn(key)}.mp3' for g in GENDERS}
            for key in entries
        },
    }
    mpath = os.path.join(base_dir, 'manifest.json')
    with open(mpath, 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
        fh.write('\n')
    print(f'[{lang}] manifest -> {os.path.relpath(mpath, ROOT)}')
    return ok == len(jobs)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', choices=['zh', 'en', 'words', 'sentences'],
                    help='只生成某一类（zh 拼音 / en 字母 / words 单词 / sentences 口语）')
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()

    all_ok = True
    if args.only in (None, 'en'):
        all_ok &= await build(
            'en', letters(), os.path.join(AUDIO, 'en-alphabet'), 'letters',
            'Letter-name pronunciations for en-alphabet. Two voices (female / male), '
            'each recorded at -15% rate. Key is the lowercase letter; a single lowercase '
            'letter is read as the letter name only, never with a "capital" prefix.',
            args.dry_run)
    if args.only in (None, 'zh'):
        all_ok &= await build(
            'zh', pinyin_items(), os.path.join(AUDIO, 'zh-pinyin'), 'pinyin',
            'Pinyin syllable pronunciations for zh-pinyin. Two voices (female / male), '
            'each recorded at -15% rate. The spoken text is a homophone character '
            '(b -> 波, ang -> 昂), never the bare Latin syllable.',
            args.dry_run)
    if args.only in (None, 'words'):
        all_ok &= await build(
            'en', words_items(), os.path.join(AUDIO, 'en-words'), 'words',
            'English vocabulary pronunciations for en-words / en-common. Two voices '
            '(female AvaNeural / male BrianNeural), each recorded at -15% rate.',
            args.dry_run, slug=lambda k: slug_of(k))
    if args.only in (None, 'sentences'):
        all_ok &= await build(
            'en', sentence_items(), os.path.join(AUDIO, 'en-sentences'), 'sentences',
            'English sentence pronunciations for en-sentences. Two voices '
            '(female AvaNeural / male BrianNeural), each recorded at -15% rate.',
            args.dry_run, slug=lambda k: slug_of(k, hyphen=True))
    return 0 if all_ok else 1


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
