import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { collectFromValue, collectSpeakTexts } from './collect-texts.mjs';

test('collectFromValue: 收集 text/left/right 并按 lang+spokenText 去重', () => {
  const out = [];
  const seen = new Set();
  collectFromValue([{ text: 'apple', zh: '苹果' }, { text: 'Apple' }], 'en', 'en/words.json', out, seen);
  collectFromValue([{ left: '大', right: '小' }], 'zh', 'zh/antonyms.json', out, seen);
  assert.deepEqual(out.map(x => x.spokenText), ['apple', '大', '小']);
  assert.equal(out[0].lang, 'en');
  assert.equal(out[1].lang, 'zh');
});

test('collectFromValue: 拼音文本保留原文但 spokenText 归一化为同音汉字', () => {
  const out = [];
  collectFromValue([{ text: 'a' }, { text: 'zh' }], 'zh', 'zh/pinyin.json', out, new Set());
  assert.equal(out[0].text, 'a');
  assert.equal(out[0].spokenText, '啊');
  assert.equal(out[1].spokenText, '知');
});

test('collectFromValue: dialogues turns[].text 收集，turns[].zh 不收集', () => {
  const out = [];
  collectFromValue({ turns: [{ text: 'Hello!', zh: '你好！' }, { text: 'Hi!', zh: '嗨！' }] }, 'en', 'en/dialogues.json', out, new Set());
  assert.deepEqual(out.map(x => x.text), ['Hello!', 'Hi!']);
  assert.ok(out.every(x => x.lang === 'en'));
});

test('collectFromValue: poems lines 收集', () => {
  const out = [];
  collectFromValue({ text: '床前明月光。', lines: ['床前明月光', '疑是地上霜'] }, 'zh', 'zh/poems.json', out, new Set());
  // text + lines（lines 里第一句与 text 不同形态，第二句新增）
  assert.ok(out.some(x => x.spokenText.includes('床前明月光')));
  assert.ok(out.some(x => x.spokenText === '疑是地上霜'));
});

test('collectSpeakTexts: 扫描 data 目录并按语言过滤', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tts-collect-'));
  try {
    await mkdir(join(root, 'en'), { recursive: true });
    await mkdir(join(root, 'zh'), { recursive: true });
    await writeFile(join(root, 'en', 'words_L01.json'), JSON.stringify([{ text: 'cat', zh: '猫' }]));
    await writeFile(join(root, 'zh', 'chars_L01.json'), JSON.stringify([{ text: '人' }]));
    await writeFile(join(root, 'manifest.json'), JSON.stringify({ schema: 'manifest-v1' }));

    const enOnly = await collectSpeakTexts(root, { langs: ['en'] });
    assert.deepEqual(enOnly.map(x => x.spokenText), ['cat']);

    const all = await collectSpeakTexts(root);
    assert.deepEqual(all.map(x => x.spokenText).sort(), ['cat', '人']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('collectFromValue: en 路径下的中文字段不作为 en 朗读目标', () => {
  const out = [];
  collectFromValue({ text: '初次见面', turns: [{ text: 'Hello', zh: '你好' }] }, 'en', 'en/dialogues.json', out, new Set());
  assert.deepEqual(out.map(x => x.text), ['Hello']);
});
