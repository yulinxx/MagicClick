"""后台生成 zh-chars 单字（学汉字 + 近反义词依赖）"""
import asyncio, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
from importlib.machinery import SourceFileLoader
mod = SourceFileLoader('gas', 'scripts/gen-all-speech.py').load_module()

async def main():
    buckets = mod.collect('zh')
    texts = buckets.get('zh-chars', set())
    print(f'zh-chars: {len(texts)} 个单字')
    sem = asyncio.Semaphore(4)
    await mod.generate_dir('zh-chars', texts, 'zh', sem)

asyncio.run(main())
