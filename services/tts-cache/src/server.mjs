// server.mjs — 按需 TTS 合成 + 缓存 HTTP 服务
// GET /speak?text=<...>&lang=zh|en&voice=female|male  →  audio/mpeg (immutable cache)
import { createServer } from 'node:http';
import { URL } from 'node:url';
import { existsSync, readFileSync } from 'node:fs';
import { DiskCache, SingleFlight, cacheKey, createCacheFromEnv } from './cache.mjs';
import { normalizeText } from './normalize.mjs';
import { synthesize, VOICE_MAP, vcnOf } from './providers/xfyun.mjs';

// 加载本地 .env（可选）：已在 shell 显式导出的变量不会被覆盖，便于部署时注入密钥。
// 不引入 dotenv 依赖，保持本服务只依赖 ws。
(function loadDotEnv() {
  try {
    const p = new URL('../.env', import.meta.url);
    if (!existsSync(p)) return;
    for (const line of readFileSync(p, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (process.env[m[1]] == null) process.env[m[1]] = v;
    }
  } catch (e) { /* .env 缺失或损坏不影响启动 */ }
})();

const DEFAULT_MAX_CHARS = 200;
const DEFAULT_RATE_LIMIT = 60; // 次 / 分钟 / IP
const RATE_WINDOW_MS = 60_000;
const BAD_VCN_TTL_MS = 10 * 60_000; // 已知未授权发音人 10 分钟内不再重试

function normalizeOrigin(raw) {
  if (!raw) return '';
  try {
    const parsed = new URL(String(raw));
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function parseAllowedOrigins(raw) {
  if (!raw || !String(raw).trim()) return []; // 空 = 未配置，请求一律拒绝
  const allowed = [];
  for (const part of String(raw).split(',')) {
    const token = part.trim();
    if (!token) continue;
    if (token === '*') return ['*'];
    const normalized = normalizeOrigin(token);
    if (!normalized) throw new Error(`Invalid ALLOWED_ORIGINS entry: ${token}`);
    if (!allowed.includes(normalized)) allowed.push(normalized);
  }
  return allowed;
}

function originAllowed(origin, allowed) {
  if (!allowed || allowed.length === 0 || !origin) return false;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  return allowed.includes('*') || allowed.includes(normalized);
}

function envFlag(value) {
  return /^(?:1|true|yes)$/i.test(String(value || '').trim());
}

/**
 * 构造请求处理函数（依赖注入，便于测试）。
 * @param {object} deps
 * @param {{get:(k)=>Promise<Buffer|null>, put:(k,b)=>Promise<void>}} deps.cache
 * @param {(text,opts)=>Promise<Buffer>} deps.synthesize
 * @param {object} deps.config  { appId, apiPassword?, apiKey?, apiSecret?, endpoint?, allowedOrigins, maxChars, rateLimitPerMin, speed? }
 */
export function buildRequestHandler(deps) {
  const { cache, synthesize, config } = deps;
  const singleFlight = new SingleFlight();
  const rate = new Map(); // ip -> { count, resetAt }
  const badVcns = new Map(); // vcn -> expiryMs

  const maxChars = config.maxChars ?? DEFAULT_MAX_CHARS;
  const rateLimit = config.rateLimitPerMin ?? DEFAULT_RATE_LIMIT;
  const allowed = parseAllowedOrigins(config.allowedOrigins);
  const allowMissingOrigin = config.allowMissingOrigin === true;
  const trustProxy = config.trustProxy === true;

  const isBadVcn = (vcn) => {
    const exp = badVcns.get(vcn);
    if (!exp) return false;
    if (Date.now() > exp) { badVcns.delete(vcn); return false; }
    return true;
  };
  const markBadVcn = (vcn) => badVcns.set(vcn, Date.now() + BAD_VCN_TTL_MS);

  // 同语言的备用发音人（用于 11200 兜底）
  const alternateVcn = (lang, voice) => {
    const map = VOICE_MAP[lang];
    if (!map) return null;
    const cur = vcnOf(lang, voice);
    for (const g of Object.keys(map)) {
      if (map[g] !== cur) return { vcn: map[g], voice: g };
    }
    return null;
  };

  const pickVoice = (lang, requestedVoice) => {
    // 若首选发音人已知未授权，直接选备用
    const cur = vcnOf(lang, requestedVoice);
    if (!isBadVcn(cur)) return { voice: requestedVoice, vcn: cur };
    const alt = alternateVcn(lang, requestedVoice);
    if (alt && !isBadVcn(alt.vcn)) return alt;
    return { voice: requestedVoice, vcn: cur };
  };

  const synthCall = (spokenText, lang, voiceSel) => synthesize(spokenText, {
    lang, voice: voiceSel.voice,
    appId: config.appId, apiPassword: config.apiPassword,
    apiKey: config.apiKey, apiSecret: config.apiSecret,
    endpoint: config.endpoint, speed: config.speed,
  });

  // 选定音色 → 查缓存 → 未命中则合成（11200 时切同语言备用）。
  // 关键：缓存键用「实际合成时使用的音色」，fallback 成功后落在备用音色键下，
  // 后续请求 pickVoice 会跳过已知坏音色直接命中该缓存，不再重复扣费。
  const resolveAudio = async (lang, voice, spokenText) => {
    let sel = pickVoice(lang, voice);
    let key = cacheKey(lang, sel.voice, spokenText);
    let buf = await cache.get(key);
    if (buf) return { buf, cache: 'HIT' };

    try {
      buf = await singleFlight.run(key, () => synthCall(spokenText, lang, sel));
    } catch (e) {
      if (e && /code=11200/.test(e.message)) {
        markBadVcn(sel.vcn);
        const alt = alternateVcn(lang, voice);
        if (alt && alt.vcn !== sel.vcn && !isBadVcn(alt.vcn)) {
          sel = alt;
          key = cacheKey(lang, sel.voice, spokenText);
          buf = await cache.get(key);
          if (!buf) buf = await singleFlight.run(key, () => synthCall(spokenText, lang, sel));
        } else throw e;
      } else throw e;
    }
    if (!buf || buf.length < 64) throw new Error('合成结果为空');
    await cache.put(key, buf);
    return { buf, cache: 'MISS' };
  };

  const clientIp = (req) => {
    if (trustProxy) {
      const fwd = req.headers['x-forwarded-for'];
      if (fwd) return String(fwd).split(',')[0].trim();
    }
    return req.socket?.remoteAddress || 'unknown';
  };

  const checkRateLimit = (ip) => {
    if (rateLimit <= 0) return true;
    const now = Date.now();
    let rec = rate.get(ip);
    if (!rec || now > rec.resetAt) { rec = { count: 0, resetAt: now + RATE_WINDOW_MS }; rate.set(ip, rec); }
    rec.count++;
    return rec.count <= rateLimit;
  };

  return (req, res) => {
    const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    // CORS / 预检：本地跨端口测试需要
    const origin = req.headers.origin || '';
    if (origin && originAllowed(origin, allowed)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'X-Cache, Content-Type, Content-Length');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };

    if (req.method !== 'GET' || u.pathname !== '/speak') {
      return send(404, { error: 'not found' });
    }
    if (allowed.length === 0) {
      return send(503, { error: 'tts origin allowlist is not configured' });
    }
    const requestAllowed = origin
      ? originAllowed(origin, allowed)
      : (allowMissingOrigin || originAllowed(req.headers.referer || '', allowed));
    if (!requestAllowed) {
      return send(403, { error: 'origin not allowed' });
    }
    const ip = clientIp(req);
    if (!checkRateLimit(ip)) return send(429, { error: 'rate limited' });

    const text = u.searchParams.get('text') || '';
    const lang = (u.searchParams.get('lang') || 'zh').toLowerCase();
    const voice = (u.searchParams.get('voice') || 'female').toLowerCase();

    if (!['zh', 'en'].includes(lang)) return send(400, { error: 'invalid lang' });
    if (!['female', 'male'].includes(voice)) return send(400, { error: 'invalid voice' });
    const trimmed = text.trim();
    if (!trimmed) return send(400, { error: 'empty text' });
    if (trimmed.length > maxChars) return send(413, { error: 'text too long', max: maxChars });

    const spokenText = normalizeText(text, lang);
    if (!spokenText) return send(400, { error: 'empty text after normalize' });

    (async () => {
      try {
        const { buf, cache: cacheStatus } = await resolveAudio(lang, voice, spokenText);
        res.writeHead(200, {
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Content-Length': buf.length,
          'X-Cache': cacheStatus,
        });
        res.end(buf);
      } catch (e) {
        const msg = e?.message || String(e);
        const m = msg.match(/code=(\d+)/);
        if (m && m[1] === '11200') return send(502, { error: 'tts voice unauthorized', detail: msg });
        return send(502, { error: 'tts synthesize failed', detail: msg });
      }
    })().catch(err => send(500, { error: 'internal', detail: String(err?.message || err) }));
  };
}

/** 用真实依赖启动服务（供 `npm start` / 部署）。 */
export function startServer(port = process.env.PORT ? Number(process.env.PORT) : 8787) {
  const allowedOrigins = process.env.ALLOWED_ORIGINS;
  if (!allowedOrigins || !allowedOrigins.trim()) {
    throw new Error('[tts-cache] ALLOWED_ORIGINS is required (comma-separated origins; use * only for explicit open access)');
  }
  const cache = createCacheFromEnv(process.env);
  const handler = buildRequestHandler({
    cache,
    synthesize,
    config: {
      appId: process.env.XFYUN_APP_ID,
      apiPassword: process.env.XFYUN_API_PASSWORD,
      apiKey: process.env.XFYUN_API_KEY,
      apiSecret: process.env.XFYUN_API_SECRET,
      endpoint: process.env.XFYUN_ENDPOINT,
      allowedOrigins,
      allowMissingOrigin: envFlag(process.env.ALLOW_MISSING_ORIGIN),
      trustProxy: envFlag(process.env.TRUST_PROXY),
      maxChars: Number(process.env.MAX_CHARS) || undefined,
      rateLimitPerMin: process.env.RATE_LIMIT != null ? Number(process.env.RATE_LIMIT) : undefined,
      speed: process.env.XFYUN_SPEED != null ? Number(process.env.XFYUN_SPEED) : undefined,
    },
  });
  const server = createServer(handler);
  server.listen(port, () => {
    console.log(`[tts-cache] listening on http://localhost:${port}`);
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startServer();
}
