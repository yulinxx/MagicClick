#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gen-missing-speech.py — 为当前题库补齐缺失的本地 MP3（男女双音色，增量生成）

覆盖：
  - en-words / en-sentences / en-word-pairs / en-common 所有 English 文本
  - en-common 复用 en-words 目录
  - zh-antonyms / zh-synonyms 中尚未被其它中文录音覆盖的部分词

用法：
  python3 scripts/gen-missing-speech.py --dry-run
  python3 scripts/gen-missing-speech.py
  python3 scripts/gen-missing-speech.py --only en
  python3 scripts/gen-missing-speech.py --only zh
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
from pathlib import Path

try:
    import edge_tts
except ImportError:
    raise SystemExit('缺少 edge-tts：pip install edge-tts')

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
AUDIO = ROOT / 'assets' / 'audio'
TODAY = '2026-12-08'
RATE = '-15%'
GENDERS = ('female', 'male')
EN_VOICES = {'female': 'en-US-AvaNeural', 'male': 'en-US-BrianNeural'}
ZH_VOICES = {'female': 'zh-CN-XiaoxiaoNeural', 'male': 'zh-CN-YunxiaNeural'}
SPEECH_TEXT_OVERRIDE = {'icecream': 'ice cream'}


def read_json(path: Path):
    with path.open(encoding='utf-8') as fh:
        return json.load(fh)


def write_json(path: Path, data):
    # 清单统一带一条说明，便于区分“发布版缺音频”与“数据损坏”。
    if isinstance(data, dict):
        data.setdefault('note', '本地预生成录音清单（schema v2）：保留已生成的女声/男声音频；缺少对应文件时运行时静默跳过。')
    with path.open('w', encoding='utf-8') as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
        fh.write('\n')


def slugify(text: str) -> str:
    s = str(text or '').strip().lower()
    s = re.sub(r'[^a-z0-9]+', '-', s)
    return s.strip('-') or 'item'


def load_topic_items(lang: str, key: str):
    manifest = read_json(DATA / 'manifest.json')
    topic = (manifest.get('languages') or {}).get(lang, {}).get('topics', {}).get(key)
    if not topic:
        return []
    out = []
    seen_files = set()
    for level in topic.get('levels') or []:
        rel = level.get('file')
        if not rel or rel in seen_files or str(rel).startswith('fallback:'):
            continue
        seen_files.add(rel)
        path = DATA / rel
        if not path.exists():
            continue
        data = read_json(path)
        items = data.get('items') or []
        if level.get('sliceTo') and len(items) > level['sliceTo']:
            items = items[:level['sliceTo']]
        out.extend(items)
    return out


def add_english_jobs(jobs, base: str, table: str, key: str, speech_text: str | None = None):
    key = str(key or '').strip().lower()
    if not key:
        return
    speech_text = str(speech_text if speech_text is not None else key).strip() or key
    speech_text = SPEECH_TEXT_OVERRIDE.get(key, speech_text)
    jobs.setdefault(('en', base, table), {})[key] = speech_text


def collect_english():
    jobs = {}   # (lang, dir, manifest_table) -> {key: speech_text}

    for item in load_topic_items('en', 'words'):
        text = str(item.get('text') or '').strip()
        if text:
            add_english_jobs(jobs, 'en-words', 'words', text, text)

    for item in load_topic_items('en', 'sentences'):
        text = str(item.get('text') or '').strip()
        if text:
            key = text.lower()
            jobs.setdefault(('en', 'en-sentences', 'sentences'), {})[key] = text

    for item in load_topic_items('en', 'word-pairs'):
        text = str(item.get('text') or '').strip()
        if text:
            key = text.lower()
            jobs.setdefault(('en', 'en-word-pairs', 'words'), {})[key] = text

    # 日常口语共享 en-words。读取完整 grade-pool，而不是只读第一级的 sliceTo 前缀。
    common_pool = DATA / 'en' / 'common_grade-pool.json'
    if common_pool.exists():
        common_data = read_json(common_pool)
        common_items = common_data.get('items') if isinstance(common_data, dict) else common_data
        for item in common_items or []:
            text = str(item.get('text') or '').strip()
            if text:
                add_english_jobs(jobs, 'en-words', 'words', text, text)
    else:
        for item in load_topic_items('en', 'common'):
            text = str(item.get('text') or '').strip()
            if text:
                add_english_jobs(jobs, 'en-words', 'words', text, text)

    return jobs


def collect_missing_chinese():
    """补齐近义词 / 反义词的两字词；单字已在 zh-chars，不重复。"""
    existing_dirs = []
    for dir_key in ('zh-chars', 'zh-word-pairs', 'zh-words', 'zh-phrases', 'zh-idioms', 'zh-poems'):
        path = AUDIO / dir_key / 'manifest.json'
        if not path.exists():
            continue
        data = read_json(path)
        table = data.get('words') or data.get('sentences') or data.get('letters') or data.get('pinyin') or {}
        existing_dirs.append(set(table.keys()))

    def exists_any(key: str) -> bool:
        return any(key in keys for keys in existing_dirs)

    need = set()
    for topic in ('antonyms', 'synonyms'):
        # 近/反义词是「按难度排序 + sliceTo」共享池；读取完整 pool，不能只读第一级。
        pool_path = DATA / 'zh' / f'{topic}_grade-pool.json'
        if pool_path.exists():
            pool_data = read_json(pool_path)
            pool_items = pool_data.get('items') or []
        else:
            pool_items = load_topic_items('zh', topic)
        for item in pool_items:
            for side in ('left', 'right'):
                value = str(item.get(side) or '').strip()
                if value:
                    need.add(value)

    pairs_manifest_path = AUDIO / 'zh-word-pairs' / 'manifest.json'
    pairs_manifest = read_json(pairs_manifest_path) if pairs_manifest_path.exists() else {'schema': 'v2', 'words': {}}
    table = pairs_manifest.setdefault('words', {})

    selected = {}
    for word in sorted(need):
        if exists_any(word) or word in table:
            continue
        if re.fullmatch(r'[\u4e00-\u9fff]{2}', word):
            selected[word] = word
    return pairs_manifest_path, pairs_manifest, 'words', selected


async def generate_zh_words(dry_run=False):
    """补齐学词语全词库；文件名与 key 都用完整词语，不走英文 slugify。"""
    base_path = AUDIO / 'zh-words'
    manifest_path = base_path / 'manifest.json'
    if manifest_path.exists():
        manifest = read_json(manifest_path)
    else:
        manifest = {'schema': 'v2', 'base': 'assets/audio/zh-words/', 'words': {}}
    entries = manifest.setdefault('words', {})

    existing_dirs = []
    for dir_key in ('zh-chars', 'zh-word-pairs', 'zh-words', 'zh-phrases', 'zh-idioms', 'zh-poems'):
        path = AUDIO / dir_key / 'manifest.json'
        if not path.exists():
            continue
        data = read_json(path)
        table = data.get('words') or data.get('sentences') or data.get('letters') or data.get('pinyin') or {}
        existing_dirs.append(set(table.keys()))

    def exists_any(key: str) -> bool:
        return any(key in keys for keys in existing_dirs)

    need = set()
    pool_path = DATA / 'zh' / 'words_grade-pool.json'
    if pool_path.exists():
        pool_data = read_json(pool_path)
        for item in pool_data.get('items') or []:
            value = str(item.get('text') or '').strip()
            if value:
                need.add(value)
    else:
        for item in load_topic_items('zh', 'words'):
            value = str(item.get('text') or '').strip()
            if value:
                need.add(value)

    selected = sorted(word for word in need if word not in entries and not exists_any(word))
    print(f'\n[zh-words] 学词语缺失补齐 {len(selected)}')
    if dry_run:
        for word in selected[:12]:
            print(' ', word)
        return

    jobs = []
    for word in selected:
        entries[word] = {'female': f'female/{word}.mp3', 'male': f'male/{word}.mp3'}
        for gender in GENDERS:
            path = base_path / entries[word][gender]
            if path.exists() and path.stat().st_size > 800:
                continue
            voice = ZH_VOICES[gender]
            jobs.append((word, voice, path))

    if jobs:
        sem = asyncio.Semaphore(8)
        results = await asyncio.gather(*[synth(text, voice, path, sem) for text, voice, path in jobs])
        print(f'  生成 {sum(1 for ok in results if ok)}/{len(results)}')
    else:
        print('  无需补齐')

    manifest['schema'] = 'v2'
    manifest['updated'] = TODAY
    manifest['voices'] = ZH_VOICES
    manifest['rate'] = RATE
    write_json(manifest_path, manifest)


async def synth(text: str, voice: str, path: Path, sem: asyncio.Semaphore, retries=3) -> bool:
    async with sem:
        path.parent.mkdir(parents=True, exist_ok=True)
        for attempt in range(1, retries + 1):
            try:
                await edge_tts.Communicate(text, voice, rate=RATE).save(str(path))
                if path.stat().st_size < 800:
                    raise RuntimeError('音频过小')
                return True
            except Exception as exc:
                try:
                    if path.exists():
                        path.unlink()
                except OSError:
                    pass
                if attempt == retries:
                    print(f'    ! fail {path}: {exc}')
                    return False
                await asyncio.sleep(0.8 * attempt)
        return False


async def generate_manifest_dir(lang: str, base: str, table: str, items: dict[str, str], dry_run=False):
    base_path = AUDIO / base
    manifest_path = base_path / 'manifest.json'
    if manifest_path.exists():
        manifest = read_json(manifest_path)
    else:
        manifest = {'schema': 'v2', 'base': f'assets/audio/{base}/', 'words' if table == 'words' else 'sentences': {}}
    entries = manifest.setdefault(table, {})

    voices = EN_VOICES if lang == 'en' else ZH_VOICES
    manifest['schema'] = 'v2'
    manifest['updated'] = TODAY
    manifest.setdefault('base', f'assets/audio/{base}/')
    manifest['voices'] = voices
    manifest['rate'] = RATE

    jobs = []
    skipped = 0
    for key, speech_text in sorted(items.items()):
        existing = entries.get(key) or {}
        if isinstance(existing, str):
            existing_files = {'female': existing, 'male': existing}
        else:
            existing_files = existing
        for gender in GENDERS:
            current = existing_files.get(gender) if isinstance(existing_files, dict) else None
            rel = current or f'{gender}/{slugify(key)}.mp3'
            # 对新增词条使用稳定 slug；不改写已有 value。
            path = base_path / rel
            if path.exists() and path.stat().st_size > 800 and current:
                skipped += 1
                continue
            if not current:
                rel = f'{gender}/{slugify(key)}.mp3'
                path = base_path / rel
            if path.exists() and path.stat().st_size > 800:
                skipped += 1
            else:
                jobs.append((speech_text, voices[gender], path))
            if key in entries and isinstance(entries[key], dict):
                entries[key].setdefault(gender, rel)
            elif key in entries and isinstance(entries[key], str):
                old = entries[key]
                entries[key] = {'female': old, 'male': old}
                entries[key][gender] = rel
            else:
                entries[key] = entries[key] if isinstance(entries.get(key), dict) else {}
                entries[key][gender] = rel

    print(f'\n[{base}] {len(items)} 条，已有 {skipped}，待生成 {len(jobs)}')
    if dry_run:
        for speech_text, voice, path in jobs[:12]:
            print(f'  {path.relative_to(ROOT)} <- {speech_text!r} {voice}')
        return

    if jobs:
        sem = asyncio.Semaphore(8)
        results = await asyncio.gather(*[synth(text, voice, path, sem) for text, voice, path in jobs])
        print(f'  生成 {sum(1 for ok in results if ok)}/{len(results)}')
    else:
        print('  全部已存在，跳过')

    manifest['words' if table == 'words' else 'sentences'] = entries
    if table == 'words':
        manifest.pop('sentences', None)
    write_json(manifest_path, manifest)


async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--only', choices=('zh', 'en', 'all'), default='all')
    args = parser.parse_args()

    if args.only in ('en', 'all'):
        groups = collect_english()
        for (lang, base, table), items in groups.items():
            await generate_manifest_dir(lang, base, table, items, args.dry_run)

    if args.only in ('zh', 'all'):
        await generate_zh_words(args.dry_run)
        manifest_path, manifest, table, selected = collect_missing_chinese()
        print(f'\n[zh-word-pairs] 近反义词缺失补齐 {len(selected)}')
        if args.dry_run:
            for word in list(selected)[:12]:
                print(' ', word)
            return
        if selected:
            entries = manifest.setdefault(table, {})
            base_path = AUDIO / 'zh-word-pairs'
            voices = ZH_VOICES
            jobs = []
            for word in selected:
                key = word
                entries[key] = {'female': f'female/{word}.mp3', 'male': f'male/{word}.mp3'}
                for gender in GENDERS:
                    rel = entries[key][gender]
                    path = base_path / rel
                    if path.exists() and path.stat().st_size > 800:
                        continue
                    jobs.append((word, voices[gender], path))
            sem = asyncio.Semaphore(8)
            results = await asyncio.gather(*[synth(text, voice, path, sem) for text, voice, path in jobs])
            print(f'  生成 {sum(1 for ok in results if ok)}/{len(results)}')
            write_json(manifest_path, manifest)
        else:
            print('  无需补齐')


if __name__ == '__main__':
    asyncio.run(main())
