import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { DiskCache } from './cache.mjs';
import { buildRequestHandler } from './server.mjs';

const ORIGIN = 'https://magicclick.test';

function withServer(deps, cb) {
  return new Promise((resolve, reject) => {
    const handler = buildRequestHandler(deps);
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const base = `http://127.0.0.1:${port}`;
      cb(base).then(
        (v) => { server.close(() => resolve(v)); },
        (e) => { server.close(() => reject(e)); }
      );
    });
  });
}

function makeCache() { return new DiskCache(join(tmpdir(), 'mc-srv-' + Math.random().toString(36).slice(2))); }

function config(extra = {}) {
  return { appId: 'a', apiPassword: 'p', allowedOrigins: ORIGIN, ...extra };
}

function get(url, init = {}) {
  return fetch(url, {
    ...init,
    headers: { Origin: ORIGIN, ...(init.headers || {}) }
  });
}

test('空文本 → 400 且不调 provider', async () => {
  let calls = 0;
  const cache = makeCache();
  await withServer({ cache, synthesize: async () => { calls++; return Buffer.from('x'); }, config: config() }, async (base) => {
    const r = await get(`${base}/speak?text=&lang=zh`);
    assert.equal(r.status, 400);
    assert.equal(calls, 0);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('缺 text → 400', async () => {
  let calls = 0;
  const cache = makeCache();
  await withServer({ cache, synthesize: async () => { calls++; return Buffer.from('x'); }, config: config() }, async (base) => {
    const r = await get(`${base}/speak?lang=zh`);
    assert.equal(r.status, 400);
    assert.equal(calls, 0);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('超长文本(201字) → 413 不调 provider', async () => {
  let calls = 0;
  const cache = makeCache();
  const long = '你'.repeat(201);
  await withServer({ cache, synthesize: async () => { calls++; return Buffer.from('x'); }, config: config({ maxChars: 200 }) }, async (base) => {
    const r = await get(`${base}/speak?text=${encodeURIComponent(long)}&lang=zh`);
    assert.equal(r.status, 413);
    assert.equal(calls, 0);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('非法 voice → 400；非法 lang → 400', async () => {
  const cache = makeCache();
  await withServer({ cache, synthesize: async () => Buffer.from('x'), config: config() }, async (base) => {
    assert.equal((await get(`${base}/speak?text=hi&lang=zh&voice=alien`)).status, 400);
    assert.equal((await get(`${base}/speak?text=hi&lang=fr`)).status, 400);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('正常请求 → 200 audio/mpeg，provider 被调用；缓存命中不二次调用', async () => {
  let calls = 0;
  const cache = makeCache();
  const fakeBuf = Buffer.from('fake-mp3-payload-' + '0123456789'.repeat(8));
  await withServer({ cache, synthesize: async () => { calls++; return fakeBuf; }, config: config() }, async (base) => {
    const r1 = await get(`${base}/speak?text=${encodeURIComponent('你好')}&lang=zh&voice=male`);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('content-type'), 'audio/mpeg');
    assert.ok(r1.headers.get('cache-control').includes('immutable'));
    assert.equal(r1.headers.get('x-cache'), 'MISS');
    const b1 = Buffer.from(await r1.arrayBuffer());
    assert.deepEqual(b1, fakeBuf);
    assert.equal(calls, 1);

    const r2 = await get(`${base}/speak?text=${encodeURIComponent('你好')}&lang=zh&voice=male`);
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('x-cache'), 'HIT');
    assert.equal(calls, 1, '缓存命中不应再次调用 provider');
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('改文本 → 不同缓存键，provider 再次调用', async () => {
  let calls = 0;
  const cache = makeCache();
  await withServer({ cache, synthesize: async () => { calls++; return Buffer.from('x'.repeat(100)); }, config: config() }, async (base) => {
    await get(`${base}/speak?text=${encodeURIComponent('你好')}&lang=zh`);
    await get(`${base}/speak?text=${encodeURIComponent('你好啊')}&lang=zh`);
    assert.equal(calls, 2);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('11200 → 自动切同语言备用发音人并成功', async () => {
  let calls = [];
  const cache = makeCache();
  const synth = async (text, opts) => {
    calls.push(opts.voice);
    if (opts.voice === 'female') throw new Error('讯飞错误 code=11200 message=licc failed vcn=x_xiaoyan');
    return Buffer.from('alt-mp3-bytes-' + '0'.repeat(80));
  };
  await withServer({ cache, synthesize: synth, config: config() }, async (base) => {
    const r = await get(`${base}/speak?text=${encodeURIComponent('你好')}&lang=zh&voice=female`);
    assert.equal(r.status, 200, `expected 200, got ${r.status}: ${await r.text()}`);
    assert.deepEqual(calls, ['female', 'male'], '应先试 female 失败再切 male');
    // 第二次请求：female 已知坏，直接走 male 缓存
    calls = [];
    const r2 = await get(`${base}/speak?text=${encodeURIComponent('你好')}&lang=zh&voice=female`);
    assert.equal(r2.status, 200);
    assert.equal(calls.length, 0, '已知坏音色应直接命中备用缓存，不再调 provider');
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('provider 非 11200 失败 → 502', async () => {
  const cache = makeCache();
  await withServer({ cache, synthesize: async () => { throw new Error('network down'); }, config: config() }, async (base) => {
    const r = await get(`${base}/speak?text=${encodeURIComponent('你好')}&lang=zh`);
    assert.equal(r.status, 502);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('限流：超过 rateLimitPerMin → 429', async () => {
  const cache = makeCache();
  let calls = 0;
  await withServer({ cache, synthesize: async () => { calls++; return Buffer.from('x'.repeat(100)); }, config: config({ rateLimitPerMin: 2 }) }, async (base) => {
    const s1 = (await get(`${base}/speak?text=a&lang=zh`)).status;
    const s2 = (await get(`${base}/speak?text=b&lang=zh`)).status;
    const s3 = (await get(`${base}/speak?text=c&lang=zh`)).status;
    assert.deepEqual([s1, s2, s3], [200, 200, 429]);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('未配置 ALLOWED_ORIGINS → 503 且不调 provider', async () => {
  let calls = 0;
  const cache = makeCache();
  await withServer({ cache, synthesize: async () => { calls++; return Buffer.from('x'.repeat(100)); }, config: { appId: 'a', apiPassword: 'p' } }, async (base) => {
    const r = await get(`${base}/speak?text=${encodeURIComponent('你好')}&lang=zh`);
    assert.equal(r.status, 503);
    assert.equal(calls, 0);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('来源必须精确匹配，后缀伪造与缺失 Origin/Referer 均被拒绝', async () => {
  let calls = 0;
  const cache = makeCache();
  await withServer({ cache, synthesize: async () => { calls++; return Buffer.from('x'.repeat(100)); }, config: config({ rateLimitPerMin: 0 }) }, async (base) => {
    const spoofed = await fetch(`${base}/speak?text=a&lang=zh`, {
      headers: { Origin: 'https://evil-magicclick.test' }
    });
    assert.equal(spoofed.status, 403);
    const missing = await fetch(`${base}/speak?text=a&lang=zh`);
    assert.equal(missing.status, 403);
    const byReferer = await fetch(`${base}/speak?text=a&lang=zh`, {
      headers: { Referer: `${ORIGIN}/MagicClick/` }
    });
    assert.equal(byReferer.status, 200);
    assert.equal(calls, 1);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('显式 ALLOW_MISSING_ORIGIN 时允许无来源请求（用于同源代理）', async () => {
  const cache = makeCache();
  await withServer({ cache, synthesize: async () => Buffer.from('x'.repeat(100)), config: config({ allowMissingOrigin: true }) }, async (base) => {
    const r = await fetch(`${base}/speak?text=a&lang=zh`);
    assert.equal(r.status, 200);
  });
  await rm(cache.dir, { recursive: true, force: true });
});

test('默认不信任 X-Forwarded-For，无法通过伪造头绕过限流', async () => {
  const cache = makeCache();
  await withServer({ cache, synthesize: async () => Buffer.from('x'.repeat(100)), config: config({ rateLimitPerMin: 1 }) }, async (base) => {
    const s1 = (await get(`${base}/speak?text=a&lang=zh`, { headers: { 'X-Forwarded-For': '203.0.113.1' } })).status;
    const s2 = (await get(`${base}/speak?text=b&lang=zh`, { headers: { 'X-Forwarded-For': '203.0.113.2' } })).status;
    assert.deepEqual([s1, s2], [200, 429]);
  });
  await rm(cache.dir, { recursive: true, force: true });
});
