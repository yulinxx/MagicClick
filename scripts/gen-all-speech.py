"""
gen-all-speech.py — 扫描全部 topic 的全部文本，去重后生成 MP3 本地录音

产物按 kind 分目录：
  assets/audio/zh-chars/{female,male}/<字>.mp3           —— 汉字（单字 + 近反义）
  assets/audio/zh-words/{female,male}/<词>.mp3            —— 词语（爸爸/妈妈 + zh-word-pairs 已有 467 词）
  assets/audio/zh-idioms/{female,male}/<成语>.mp3         —— 成语
  assets/audio/zh-phrases/{female,male}/<句>.mp3          —— 短句（词句组合）
  assets/audio/zh-poems/{female,male}/<诗>.mp3            —— 古诗
  assets/audio/zh-numbers/{female,male}/<数字>.mp3        —— 数字
  assets/audio/en-word-pairs/{female,male}/<复合词>.mp3   —— 英文复合词

manifest 统一 schema v2。

用法：
  python scripts/gen-all-speech.py               # 全量生成（增量：已存在的跳过）
  python scripts/gen-all-speech.py --only zh     # 只做中文
  python scripts/gen-all-speech.py --only en     # 只做英文
  python scripts/gen-all-speech.py --dry-run     # 只打印清单

依赖：pip install edge-tts
"""

import argparse, asyncio, json, os, re, sys

try:
    import edge_tts
except ImportError:
    sys.exit('pip install edge-tts')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
AUDIO = os.path.join(ROOT, 'assets', 'audio')
TODAY = '2026-12-08'

ZH_VOICES = {'female': 'zh-CN-XiaoxiaoNeural', 'male': 'zh-CN-YunxiaNeural'}
EN_VOICES = {'female': 'en-US-AvaNeural', 'male': 'en-US-BrianNeural'}
RATE = '-15%'
GENDERS = ('female', 'male')

def load_topic_items(lang, key):
    """按 manifest 加载 topic 的全部 item"""
    m = json.load(open(os.path.join(DATA, 'manifest.json'), encoding='utf-8'))
    meta = m['languages'][lang]['topics'].get(key)
    if not meta: return []
    all_items = []
    seen_files = set()
    for lv in meta.get('levels', []):
        f = lv.get('file')
        if not f or f in seen_files: continue
        seen_files.add(f)
        fp = os.path.join(DATA, f)
        if not os.path.exists(fp): continue
        data = json.load(open(fp, encoding='utf-8'))
        all_items.extend(data.get('items', []))
    return all_items

def collect(lang):
    """收集某语言全部 topic 需要朗读的文本，按目标目录分组"""
    buckets = {}  # dir_key -> set of texts
    def add(dir_key, text):
        t = str(text or '').strip()
        if t: buckets.setdefault(dir_key, set()).add(t)
    
    if lang == 'zh':
        # zh-chars: 单字
        for it in load_topic_items('zh', 'chars'):
            t = str(it.get('text', '') or '').strip()
            if t and re.match(r'^[\u4e00-\u9fff]$', t):
                add('zh-chars', t)
        
        # zh-words: 双字/多字词
        for it in load_topic_items('zh', 'words'):
            t = str(it.get('text', '') or '').strip()
            if t and re.match(r'^[\u4e00-\u9fff]{2,}$', t):
                add('zh-words', t)
        
        # zh-antonyms / zh-synonyms: left + right 单字
        for pair_key in ('antonyms', 'synonyms'):
            for it in load_topic_items('zh', pair_key):
                for side in ('left', 'right'):
                    t = str(it.get(side, '') or '').strip()
                    if t and re.match(r'^[\u4e00-\u9fff]$', t):
                        add('zh-chars', t)
        
        # zh-idioms: 成语（4 字以上）
        for it in load_topic_items('zh', 'idioms'):
            t = str(it.get('text', '') or '').strip()
            if t and len(t) >= 4:
                add('zh-idioms', t)
        
        # zh-phrases: 短句（带标点或空格分隔）
        for it in load_topic_items('zh', 'phrases'):
            t = str(it.get('text', '') or '').strip()
            if t and (len(t) >= 3):
                add('zh-phrases', t)
        
        # zh-poems: 整诗
        for it in load_topic_items('zh', 'poems'):
            t = str(it.get('text', '') or '').strip()
            if t and len(t) >= 8:
                add('zh-poems', t)
        
        # zh-numbers: 数字
        for it in load_topic_items('zh', 'numbers'):
            t = str(it.get('text', '') or '').strip()
            if t:
                add('zh-numbers', t)
        
        # zh-word-pairs: 已有 467 条 MP3，不需要重新生成
        # 但我们确保目录里已有就行
    
    if lang == 'en':
        # en-word-pairs: 复合词（字典序 > 已有 en-words）
        en_words_manifest = os.path.join(AUDIO, 'en-words', 'manifest.json')
        existing = set()
        if os.path.exists(en_words_manifest):
            m = json.load(open(en_words_manifest, encoding='utf-8'))
            existing = set((m.get('words') or {}).keys())
        for it in load_topic_items('en', 'word-pairs'):
            t = str(it.get('text', '') or '').strip().lower()
            if t and ' ' not in t and t not in existing:
                add('en-word-pairs', t)
    
    return buckets

def slugify(text):
    """生成安全的文件名"""
    s = text.strip()
    # 中文汉字串：直接用
    if re.match(r'^[\u4e00-\u9fff]+$', s): return s
    # 数字（含负号/小数点）：直接用（-0.5 → -0.5，安全）
    if re.match(r'^-?\d+(\.\d+)?$', s): return s
    # 中文句子/诗：取第一句的前 10 字作为标识（避免太长）
    if re.search(r'[\u4e00-\u9fff]', s):
        first_sentence = re.split(r'[。！？，；]', s)[0].strip()
        if first_sentence:
            short = first_sentence[:12]
            if re.match(r'^[\u4e00-\u9fff]+$', short): return short
        # fallback: 取前 8 个中文
        zh_chars = re.findall(r'[\u4e00-\u9fff]', s)[:8]
        if zh_chars: return ''.join(zh_chars)
    # 英文：小写 + 连字符
    s = s.lower().strip()
    s = re.sub(r'[^a-z0-9]+', '-', s)
    return s.strip('-') or 'item'

async def synth(text, voice, rate, path, sem, retries=3):
    """edge-tts 直接输出 MP3"""
    async with sem:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        for attempt in range(1, retries + 1):
            try:
                await edge_tts.Communicate(text, voice, rate=rate).save(path)
                if os.path.getsize(path) < 800:
                    raise RuntimeError('音频过小')
                return True
            except Exception as e:
                if attempt == retries:
                    print(f'    ! fail {path}: {e}')
                    return False
                await asyncio.sleep(1.0 * attempt)
        return False

async def generate_dir(dir_key, texts, lang, sem, dry_run=False):
    """为一个目录（含男女双音色）批量生成"""
    if not texts: return True
    
    voices = ZH_VOICES if lang == 'zh' else EN_VOICES
    base = os.path.join(AUDIO, dir_key)
    
    # 跳过已有文件
    jobs = []
    skipped = 0
    for text in sorted(texts):
        sl = slugify(text)
        for g in GENDERS:
            rel = f'{g}/{sl}.mp3'
            path = os.path.join(base, rel)
            if os.path.exists(path) and os.path.getsize(path) > 800:
                skipped += 1
                continue
            jobs.append((text, voices[g], path))
    
    total = len(texts) * 2
    print(f'\n  [{dir_key}] {len(texts)} 文本 × 2 = {total} 文件 (已有 {skipped}, 待生成 {len(jobs)})')
    
    if dry_run:
        for t, v, p in jobs[:5]:
            print(f'    {os.path.relpath(p, ROOT)} <- "{t}" {v}')
        return True
    
    if not jobs:
        print(f'    全部已存在，跳过')
        # 仍要写 manifest
    else:
        results = await asyncio.gather(*[synth(t, v, RATE, p, sem) for t, v, p in jobs])
        ok = sum(1 for r in results if r)
        print(f'    生成 {ok}/{len(jobs)}')
    
    # 写 manifest
    manifest = {
        'schema': 'v2',
        'updated': TODAY,
        'base': f'assets/audio/{dir_key}/',
        'voices': voices,
        'rate': RATE,
    }
    
    os.makedirs(base, exist_ok=True)
    
    if dir_key == 'zh-chars':
        manifest['description'] = 'Chinese single-character pronunciations (学汉字 + 近反义词).'
        manifest['letters'] = {slugify(t): {g: f'{g}/{slugify(t)}.mp3' for g in GENDERS} for t in sorted(texts)}
    elif dir_key == 'zh-words':
        manifest['description'] = 'Chinese word pronunciations (学词语).'
        manifest['words'] = {slugify(t): {g: f'{g}/{slugify(t)}.mp3' for g in GENDERS} for t in sorted(texts)}
    elif dir_key == 'zh-idioms':
        manifest['description'] = 'Chinese idiom pronunciations (学成语).'
        manifest['words'] = {t: {g: f'{g}/{slugify(t)}.mp3' for g in GENDERS} for t in sorted(texts)}
    elif dir_key == 'zh-phrases':
        manifest['description'] = 'Chinese short-phrase pronunciations (词句组合).'
        manifest['sentences'] = {t: {g: f'{g}/{slugify(t)}.mp3' for g in GENDERS} for t in sorted(texts)}
    elif dir_key == 'zh-poems':
        manifest['description'] = 'Chinese poem pronunciations (学古诗).'
        manifest['sentences'] = {t: {g: f'{g}/{slugify(t)}.mp3' for g in GENDERS} for t in sorted(texts)}
    elif dir_key == 'zh-numbers':
        manifest['description'] = 'Chinese number pronunciations (学数字).'
        manifest['words'] = {slugify(t): {g: f'{g}/{slugify(t)}.mp3' for g in GENDERS} for t in sorted(texts)}
    elif dir_key == 'en-word-pairs':
        manifest['description'] = 'English compound-word pronunciations (拼词语).'
        manifest['words'] = {t: {g: f'{g}/{slugify(t)}.mp3' for g in GENDERS} for t in sorted(texts)}
    
    os.makedirs(base, exist_ok=True)
    with open(os.path.join(base, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(f'    manifest -> assets/audio/{dir_key}/manifest.json')
    return True

async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', choices=['zh', 'en'])
    ap.add_argument('--dry-run', action='store_true')
    args = ap.parse_args()
    
    all_buckets = {}
    for lang in ('zh', 'en'):
        if args.only and args.only != lang: continue
        buckets = collect(lang)
        for k, v in buckets.items():
            all_buckets[k] = v
        total = sum(len(v) for v in buckets.values())
        print(f'{lang}: 收集到 {len(buckets)} 个目录, {total} 个唯一文本')
    
    sem = asyncio.Semaphore(4)
    all_ok = True
    for dir_key, texts in all_buckets.items():
        all_ok &= await generate_dir(dir_key, texts, 'zh' if dir_key.startswith('zh-') else 'en', sem, args.dry_run)
    
    # 额外：zh-word-pairs 确保目录存在（上次 gen-word-pairs.py 已生成）
    wp_dir = os.path.join(AUDIO, 'zh-word-pairs')
    wp_manifest = os.path.join(wp_dir, 'manifest.json')
    if os.path.exists(wp_manifest):
        m = json.load(open(wp_manifest, encoding='utf-8'))
        print(f'\nzh-word-pairs: 已有 {len(m.get("words",{}))} 条 (跳过)')
    
    print(f'\n完成 {"✓" if all_ok else "✗"}')
    return 0 if all_ok else 1

if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
