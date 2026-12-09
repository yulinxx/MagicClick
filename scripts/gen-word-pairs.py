#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gen-word-pairs.py — 把 zh-word-pairs 的 m4a 重新生成为 MP3（男女双音色）

Windows 上 Chrome/Edge 不支持原生 M4A 解码，edge-tts 默认输出 MP3，
所以直接用 edge-tts 重新生成即可（不做 trim/normalize，先让语音能播）。

用法：
  python scripts/gen-word-pairs.py           # 全量重建
  python scripts/gen-word-pairs.py --dry-run # 只打印，不实际生成

依赖：pip install edge-tts
"""

import argparse
import asyncio
import json
import os
import sys

try:
    import edge_tts
except ImportError:
    sys.exit('缺少 edge-tts：pip install edge-tts')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AUDIO = os.path.join(ROOT, 'assets', 'audio')
PAIR_DIR = os.path.join(AUDIO, 'zh-word-pairs')
TODAY = '2026-12-08'

VOICES = {
    'female': 'zh-CN-XiaoxiaoNeural',
    'male': 'zh-CN-YunxiaNeural',
}
RATE = '-15%'
GENDERS = ('female', 'male')


async def synth(text, voice, rate, path, sem, retries=3):
    """edge-tts 直接输出 MP3，跳过 trim/normalize"""
    async with sem:
        for attempt in range(1, retries + 1):
            try:
                await edge_tts.Communicate(text, voice, rate=rate).save(path)
                if os.path.getsize(path) < 1000:
                    raise RuntimeError('音频文件过小')
                return True
            except Exception as e:
                if attempt == retries:
                    print(f'  ! 失败 {os.path.basename(path)} ({text}): {e}')
                    return False
                await asyncio.sleep(1.0 * attempt)
        return False


def load_words():
    """从现有 manifest 拿全部词语 key"""
    mpath = os.path.join(PAIR_DIR, 'manifest.json')
    with open(mpath, encoding='utf-8') as fh:
        data = json.load(fh)
    return list((data.get('words') or {}).keys())


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()

    words = load_words()
    print(f'共 {len(words)} 个词语')

    # 构建任务列表
    jobs = []
    for word in words:
        for g in GENDERS:
            rel = f'{g}/{word}.mp3'
            path = os.path.join(PAIR_DIR, rel)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            jobs.append((word, VOICES[g], RATE, path))

    if args.dry_run:
        for word, voice, rate, path in jobs[:10]:
            print(f'  {os.path.relpath(path, ROOT)}  <- "{word}"  {voice}')
        print(f'  ... 共 {len(jobs)} 个')
        return 0

    print(f'开始生成 {len(jobs)} 个 MP3 文件（并行度 4）...')
    sem = asyncio.Semaphore(4)
    results = await asyncio.gather(*[
        synth(word, voice, rate, path, sem) for word, voice, rate, path in jobs
    ])
    ok = sum(1 for r in results if r)
    print(f'完成 {ok}/{len(jobs)}')

    # 写 manifest v2
    manifest = {
        'schema': 'v2',
        'updated': TODAY,
        'base': 'assets/audio/zh-word-pairs/',
        'description': 'Chinese word-pair pronunciations. Two voices (female XiaoxiaoNeural / male YunxiaNeural), each recorded at -15% rate.',
        'voices': VOICES,
        'rate': RATE,
        'words': {
            word: {g: f'{g}/{word}.mp3' for g in GENDERS}
            for word in words
        },
    }
    mpath = os.path.join(PAIR_DIR, 'manifest.json')
    with open(mpath, 'w', encoding='utf-8') as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
        fh.write('\n')
    print(f'manifest -> {os.path.relpath(mpath, ROOT)}')

    # 旧 m4a 文件可删：由用户决定
    print(f'\n完成！旧的 .m4a 文件仍在 {os.path.relpath(PAIR_DIR, ROOT)}/ 下，可手动删除')
    return 0 if ok == len(jobs) else 1


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
