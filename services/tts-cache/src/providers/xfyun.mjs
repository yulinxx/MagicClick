// providers/xfyun.mjs — 讯飞在线语音合成（流式版）适配器
// 端点：wss://tts-api.xfyun.cn/v2/tts
// 协议：common / business / data（国内流式版；header/parameter/payload 会报 10163）
// 鉴权：优先方式一 x-api-key（XFYUN_API_PASSWORD），否则方式二 HMAC（APIKey+APISecret）
import WebSocket from 'ws';
import { buildAuthUrl } from '../auth.mjs';

export const DEFAULT_ENDPOINT = 'wss://tts-api.xfyun.cn/v2/tts';

/**
 * 音色映射：voice 入参是 female|male，vcn 是讯飞发音人参数。
 * zh：female=x4_xiaoyan（讯飞小燕），male=x4_yezi（讯飞小露）—— 控制台「基础发音人」均已开通。
 *     注：旧值 x_xiaoyan（缺 x4_ 前缀）会 11200；当前账号未开通中文男声，male 暂用女声小露。
 * en：female=x4_enus_luna_assist（luna），male=x4_enus_ryan_assist（Ryan）—— 控制台「特色发音人」已开通。
 *     注：旧版 x_Catherine/x_John 未授权（11200），已停用。
 */
export const VOICE_MAP = {
  zh: { female: 'x4_xiaoyan', male: 'x4_yezi' },
  en: { female: 'x4_enus_luna_assist', male: 'x4_enus_ryan_assist' },
};

export function vcnOf(lang, voice) {
  const map = VOICE_MAP[lang] || VOICE_MAP.zh;
  return map[voice] || map.female;
}

function buildBody({ appId, vcn, spokenText, speed }) {
  return {
    common: { app_id: appId },
    business: {
      aue: 'lame',  // mp3
      sfl: 1,       // aue=lame 时必传，开启流式 mp3
      auf: 'audio/L16;rate=16000',
      vcn,
      tte: 'utf8',
      speed,        // 0~100，默认 50；<50 更慢
    },
    data: {
      status: 2,    // 一次性合成：文本一次发完
      text: Buffer.from(spokenText, 'utf8').toString('base64'),
    },
  };
}

/**
 * 合成一段文本，返回 mp3 Buffer。
 * @param {string} spokenText 已归一化的朗读文本
 * @param {object} opts
 * @param {'zh'|'en'} opts.lang
 * @param {'female'|'male'} opts.voice
 * @param {string} opts.appId
 * @param {string} [opts.apiPassword]  方式一
 * @param {string} [opts.apiKey]       方式二
 * @param {string} [opts.apiSecret]    方式二
 * @param {string} [opts.endpoint]
 * @param {number} [opts.speed]        默认 42（≈ -15% 语速，对齐旧管线）
 * @param {number} [opts.timeoutMs]    默认 10000
 * @returns {Promise<Buffer>}
 */
export function synthesize(spokenText, opts) {
  return new Promise((resolve, reject) => {
    const {
      lang, voice, appId, apiPassword, apiKey, apiSecret,
      endpoint = DEFAULT_ENDPOINT,
      speed = 42,
      timeoutMs = 10000,
    } = opts || {};

    if (!appId) return reject(new Error('synthesize: 缺少 appId'));
    if (!apiPassword && !(apiKey && apiSecret)) {
      return reject(new Error('synthesize: 需要 apiPassword 或 (apiKey+apiSecret)'));
    }
    const vcn = vcnOf(lang, voice);

    let url = endpoint;
    const headers = {};
    if (apiPassword) {
      headers['x-api-key'] = apiPassword;
    } else {
      const date = new Date().toUTCString();
      const u = new URL(endpoint);
      url = buildAuthUrl({ apiKey, apiSecret, host: u.host, path: u.pathname, date });
    }

    const ws = new WebSocket(url, { headers, handshakeTimeout: 10000 });
    const chunks = [];
    let settled = false;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* ignore */ }
      err ? reject(err) : resolve(val);
    };
    const timer = setTimeout(() => finish(new Error('讯飞合成超时')), timeoutMs);

    ws.on('unexpected-response', (req, res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => finish(new Error(`讯飞握手失败 HTTP ${res.statusCode}: ${b.slice(0, 120)}`)));
    });
    ws.on('open', () => {
      try { ws.send(JSON.stringify(buildBody({ appId, vcn, spokenText, speed }))); }
      catch (e) { finish(new Error('发送合成请求失败: ' + (e?.message || e))); }
    });
    ws.on('message', (data) => {
      const s = typeof data === 'string' ? data : data.toString();
      let m;
      try { m = JSON.parse(s); } catch { return finish(new Error('讯飞响应非 JSON: ' + s.slice(0, 80))); }
      const code = m?.code;
      if (code !== undefined && code !== 0) {
        return finish(new Error(
          `讯飞错误 code=${code} message=${m?.message} vcn=${vcn}` +
          (code === 11200 ? '（11200=发音人未授权，请到控制台确认已开通该 vcn 且有服务量）' : '')
        ));
      }
      if (m?.data?.audio) chunks.push(Buffer.from(m.data.audio, 'base64'));
      if (m?.data?.status === 2) finish(null, Buffer.concat(chunks));
    });
    ws.on('error', (err) => finish(new Error('讯飞 WebSocket 错误: ' + (err?.message || err))));
    ws.on('close', () => {
      if (!settled) {
        if (chunks.length > 0) finish(null, Buffer.concat(chunks));
        else finish(new Error('讯飞连接提前关闭且无音频数据'));
      }
    });
  });
}
