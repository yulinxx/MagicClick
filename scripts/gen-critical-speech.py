"""
gen-critical-speech.py — 只生成用户反馈的关键目录（快速修复）
  en-word-pairs (274) + zh-idioms (136) + zh-phrases (302) + zh-poems (36) = 748 个
跑完全部主题都应该有语音了。
"""
import asyncio, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from importlib.machinery import SourceFileLoader
mod = SourceFileLoader('gas', 'scripts/gen-all-speech.py').load_module()

async def main():
    all_buckets = {}
    for lang in ('zh', 'en'):
        buckets = mod.collect(lang)
        for k, v in buckets.items():
            all_buckets[k] = v
    
    # 只跑关键目录
    critical = ['en-word-pairs', 'zh-idioms', 'zh-phrases', 'zh-poems']
    sem = asyncio.Semaphore(4)
    for dir_key in critical:
        texts = all_buckets.get(dir_key, set())
        if not texts:
            print(f'[SKIP] {dir_key}: 无文本'); continue
        lang = 'zh' if dir_key.startswith('zh-') else 'en'
        await mod.generate_dir(dir_key, texts, lang, sem)
    
    print('\n关键目录生成完成！')
    print('后台还可以跑：zh-chars (3489) + zh-words (1604) + zh-numbers (1374)')

asyncio.run(main())
