// audio-remote.test.mjs — 远程 TTS URL 构造（纯函数，不依赖 DOM）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSpeakUrl } from '../js/audio-url.mjs';

test('空 endpoint 返回空串（不发起远程请求）', () => {
  assert.equal(buildSpeakUrl('', '你好', 'zh', 'female'), '');
  assert.equal(buildSpeakUrl(null, '你好', 'zh', 'female'), '');
});

test('构造的 URL 含正确编码的 query', () => {
  const url = buildSpeakUrl('https://example.com/speak', '你好', 'zh', 'female');
  const u = new URL(url);
  assert.equal(u.origin, 'https://example.com');
  assert.equal(u.pathname, '/speak');
  assert.equal(u.searchParams.get('text'), '你好');
  assert.equal(u.searchParams.get('lang'), 'zh');
  assert.equal(u.searchParams.get('voice'), 'female');
});

test('lang 带区域后缀归一化为 zh/en', () => {
  assert.equal(new URL(buildSpeakUrl('https://x/speak', 'a', 'zh-CN', 'female')).searchParams.get('lang'), 'zh');
  assert.equal(new URL(buildSpeakUrl('https://x/speak', 'a', 'en-US', 'male')).searchParams.get('lang'), 'en');
});

test('voice 非 male 一律归为 female', () => {
  assert.equal(new URL(buildSpeakUrl('https://x/speak', 'a', 'en', 'alien')).searchParams.get('voice'), 'female');
  assert.equal(new URL(buildSpeakUrl('https://x/speak', 'a', 'en', 'male')).searchParams.get('voice'), 'male');
});

test('改文本 → 不同 URL', () => {
  assert.notEqual(
    buildSpeakUrl('https://x/speak', '你好', 'zh', 'female'),
    buildSpeakUrl('https://x/speak', '你好啊', 'zh', 'female')
  );
});

test('非法 endpoint 不抛错，返回空串', () => {
  assert.equal(buildSpeakUrl('not-a-url', '你好', 'zh', 'female'), '');
});
