import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeText } from './normalize.mjs';

test('裸拼音 b → 同音汉字 波（zh）', () => {
  assert.equal(normalizeText('b', 'zh'), '波');
});

test('override: icecream → ice cream（en）', () => {
  assert.equal(normalizeText('icecream', 'en'), 'ice cream');
});

test('不折叠空格：apple juice 保持原样（en）', () => {
  assert.equal(normalizeText('apple juice', 'en'), 'apple juice');
});

test('去尾标点 + 小写：Hello! → hello（en）', () => {
  assert.equal(normalizeText('Hello!', 'en'), 'hello');
});

test('trim 且中文原样："  你好  " → 你好（zh）', () => {
  assert.equal(normalizeText('  你好  ', 'zh'), '你好');
});

test('单字母小写：A → a（en）', () => {
  assert.equal(normalizeText('A', 'en'), 'a');
});

test('空文本返回空串', () => {
  assert.equal(normalizeText('', 'zh'), '');
  assert.equal(normalizeText('   ', 'en'), '');
  assert.equal(normalizeText(null, 'zh'), '');
});

test('纯标点去尾后为空 → 返回空串', () => {
  assert.equal(normalizeText('!!!', 'en'), '');
});

test('英文单字母 b 不被当作拼音（保持 b）', () => {
  assert.equal(normalizeText('b', 'en'), 'b');
});

test('整体拼音 zh → 同音汉字（ang → 昂）', () => {
  assert.equal(normalizeText('ang', 'zh'), '昂');
});

test('改文本不影响其它归一化（用于缓存 key 差异的前置保障）', () => {
  assert.notEqual(normalizeText('你好', 'zh'), normalizeText('你好啊', 'zh'));
});
