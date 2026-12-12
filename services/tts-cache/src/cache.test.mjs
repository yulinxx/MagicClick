import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cacheKey, DiskCache, SingleFlight } from './cache.mjs';

test('cacheKey：改文本 → key 变化', () => {
  assert.notEqual(cacheKey('zh', 'female', '你好'), cacheKey('zh', 'female', '你好啊'));
});

test('cacheKey：同输入稳定', () => {
  assert.equal(cacheKey('zh', 'female', '你好'), cacheKey('zh', 'female', '你好'));
});

test('cacheKey：lang 域隔离', () => {
  assert.notEqual(cacheKey('zh', 'female', '你好'), cacheKey('en', 'female', '你好'));
});

test('cacheKey：voice 域隔离', () => {
  assert.notEqual(cacheKey('zh', 'female', '你好'), cacheKey('zh', 'male', '你好'));
});

test('DiskCache：put 后 get 返回相同 Buffer；不存在返回 null', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mc-cache-'));
  try {
    const cache = new DiskCache(dir);
    const key = cacheKey('zh', 'female', '测试');
    assert.equal(await cache.get(key), null);
    const payload = Buffer.from('hello-mp3-bytes');
    await cache.put(key, payload);
    const got = await cache.get(key);
    assert.ok(Buffer.isBuffer(got));
    assert.deepEqual(got, payload);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('DiskCache：2 级分片路径存在（ab/cd/<hash>.mp3）', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'mc-cache-'));
  try {
    const cache = new DiskCache(dir);
    const key = 'aabbccdd11223344';
    await cache.put(key, Buffer.from('x'));
    const got = await cache.get(key);
    assert.deepEqual(got, Buffer.from('x'));
    // 验证目录结构
    const { readdir } = await import('node:fs/promises');
    const lvl1 = await readdir(dir);
    assert.ok(lvl1.includes('aa'));
    const lvl2 = await readdir(join(dir, 'aa'));
    assert.ok(lvl2.includes('bb'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('SingleFlight：同 key 并发只调用 fn 一次', async () => {
  const sf = new SingleFlight();
  let calls = 0;
  const fn = () => new Promise((resolve) => {
    calls++;
    setTimeout(() => resolve(Buffer.from('shared')), 30);
  });
  const results = await Promise.all([
    sf.run('k1', fn),
    sf.run('k1', fn),
    sf.run('k1', fn),
  ]);
  assert.equal(calls, 1);
  for (const r of results) assert.deepEqual(r, Buffer.from('shared'));
});

test('SingleFlight：不同 key 各自执行；失败后清理可重试', async () => {
  const sf = new SingleFlight();
  let callsA = 0;
  const ok = sf.run('a', async () => { callsA++; return Buffer.from('ok'); });
  const fail = sf.run('b', async () => { throw new Error('boom'); });
  await assert.doesNotReject(ok);
  await assert.rejects(fail, /boom/);
  assert.equal(callsA, 1);
  // b 失败后应从 inflight 清除，再次调用应重新执行
  let callsB = 0;
  await sf.run('b', async () => { callsB++; return Buffer.from('retry'); });
  assert.equal(callsB, 1);
});
