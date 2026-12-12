import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAuthUrl } from './auth.mjs';

const P = {
  apiKey: 'k',
  apiSecret: 's',
  host: 'tts-api.xfyun.cn',
  path: '/v2/tts',
  date: 'Mon, 01 Jan 2024 00:00:00 GMT',
};

test('URL 含 host 参数且与传入一致', () => {
  const url = buildAuthUrl(P);
  const u = new URL(url);
  assert.equal(u.searchParams.get('host'), 'tts-api.xfyun.cn');
  assert.equal(u.host, 'tts-api.xfyun.cn');
  assert.equal(u.protocol, 'wss:');
  assert.equal(u.pathname, '/v2/tts');
});

test('URL 含 date 参数且与传入一致', () => {
  const url = buildAuthUrl(P);
  assert.equal(new URL(url).searchParams.get('date'), P.date);
});

test('authorization 参数存在且是合法 base64（可解码）', () => {
  const url = buildAuthUrl(P);
  const auth = new URL(url).searchParams.get('authorization');
  assert.ok(auth);
  const decoded = Buffer.from(auth, 'base64').toString('utf8');
  // 讯飞规定的 authorization 原始串前缀
  assert.ok(decoded.startsWith('api_key="k"'));
  assert.ok(decoded.includes('algorithm="hmac-sha256"'));
  assert.ok(decoded.includes('signature="'));
});

test('同输入两次调用结果相同（确定性）', () => {
  assert.equal(buildAuthUrl(P), buildAuthUrl(P));
});

test('不同 date → 不同 URL', () => {
  const a = buildAuthUrl(P);
  const b = buildAuthUrl({ ...P, date: 'Tue, 02 Jan 2024 00:00:00 GMT' });
  assert.notEqual(a, b);
});
