// cache.mjs — 内容哈希缓存键 + 2 级分片磁盘缓存 + 并发单飞
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, unlink, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';

/** 缓存键 = sha256(lang|voice|spokenText)。改任一输入都会得到新键 → 自动失效。 */
export function cacheKey(lang, voice, spokenText) {
  return createHash('sha256')
    .update(`${lang}|${voice}|${spokenText}`)
    .digest('hex');
}

/**
 * 缓存存储接口（可替换）：
 *   get(key) -> Buffer|null
 *   has(key) -> boolean
 *   put(key, Buffer) -> void
 * key 为 cacheKey() 生成的内容哈希（与存储介质无关）。
 * 未来切 OSS/S3 时新增 adapter 实现同接口即可，不改调用方/键规则。
 */

/** 2 级分片磁盘缓存：<dir>/<hash[0:2]>/<hash[2:4]>/<hash>.mp3 */
export class DiskCache {
  constructor(dir) {
    this.dir = dir;
  }

  _path(key) {
    return join(this.dir, key.slice(0, 2), key.slice(2, 4), `${key}.mp3`);
  }

  async get(key) {
    try {
      return await readFile(this._path(key));
    } catch (e) {
      if (e && e.code === 'ENOENT') return null;
      throw e;
    }
  }

  async has(key) {
    try {
      await access(this._path(key));
      return true;
    } catch {
      return false;
    }
  }

  async put(key, buf) {
    const path = this._path(key);
    await mkdir(dirname(path), { recursive: true });
    // 原子写：先写临时文件再 rename，避免半写文件被读到
    const tmp = `${path}.tmp.${process.pid}.${Math.random().toString(36).slice(2)}`;
    try {
      await writeFile(tmp, buf);
      await rename(tmp, path);
    } catch (e) {
      try { await unlink(tmp); } catch { /* ignore */ }
      throw e;
    }
  }
}

/** 从环境变量创建缓存存储（默认本地磁盘）。后续可在此注册 oss/s3 等 adapter。 */
export function createCacheFromEnv(env = process.env) {
  const driver = String(env.TTS_CACHE_DRIVER || 'disk').toLowerCase();
  if (driver === 'disk') {
    const dir = env.TTS_CACHE_DIR || env.CACHE_DIR || new URL('../cache', import.meta.url).pathname;
    return new DiskCache(dir);
  }
  throw new Error(`不支持的 TTS_CACHE_DRIVER: ${driver}（当前仅支持 disk；后续可扩展 oss/s3）`);
}

/** 同 key 并发只执行一次 fn；后续调用共享同一个 Promise。 */
export class SingleFlight {
  constructor() {
    this._inflight = new Map();
  }

  async run(key, fn) {
    const existing = this._inflight.get(key);
    if (existing) return existing;
    const promise = (async () => {
      try {
        return await fn();
      } finally {
        this._inflight.delete(key);
      }
    })();
    this._inflight.set(key, promise);
    return promise;
  }
}
