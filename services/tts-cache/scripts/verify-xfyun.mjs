// 讯飞在线语音合成（流式版）冒烟验证脚本
// 用法（在 services/tts-cache 目录下注入环境变量执行）：
//
//   方式一（推荐，最简单）——用 APIPassword：
//     XFYUN_APP_ID=*** XFYUN_API_PASSWORD=*** \
//       node scripts/verify-xfyun.mjs
//
//   方式二——用 APIKey + APISecret 签名：
//     XFYUN_APP_ID=*** XFYUN_API_KEY=*** XFYUN_API_SECRET=*** \
//       node scripts/verify-xfyun.mjs
//
//   可选覆盖：
//     XFYUN_ENDPOINT   默认 wss://tts-api.xfyun.cn/v2/tts
//     XFYUN_VCN_ZH     默认 x_xiaoyan
//     XFYUN_VCN_EN     默认 x4_enus_ryan_assist（控制台「特色发音人」Ryan，已开通）
//
// 产物：/tmp/verify-zh.mp3、/tmp/verify-en.mp3
// 注意：脚本不会打印或落盘任何密钥。
// 常见错误：code=11200 licc failed → 发音人未授权，请到控制台「发音人授权管理」确认该 vcn 已开通且有服务量。

import { createHmac } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import WebSocket from 'ws';

const DEFAULT_ENDPOINT = 'wss://tts-api.xfyun.cn/v2/tts';

function mask(s) {
  if (!s) return '(空)';
  return s.slice(0, 3) + '***' + s.slice(-2);
}

// 鉴权方式二：HMAC-SHA256 签名 URL
function buildAuthUrl({ apiKey, apiSecret, host, path, date }) {
  const signatureOrigin = `host: ${host}\ndate: ${date}\nGET ${path} HTTP/1.1`;
  const signature = createHmac('sha256', apiSecret).update(signatureOrigin).digest('base64');
  const authorizationOrigin =
    `api_key="${apiKey}", algorithm="hmac-sha256", ` +
    `headers="host date request-line", signature="${signature}"`;
  const authorization = Buffer.from(authorizationOrigin).toString('base64');
  return (
    `wss://${host}${path}` +
    `?authorization=${encodeURIComponent(authorization)}` +
    `&date=${encodeURIComponent(date)}` +
    `&host=${host}`
  );
}

// 在线语音合成（流式版）请求体：common / business / data
function buildBody({ appId, vcn, text }) {
  return {
    common: { app_id: appId },
    business: {
      aue: 'lame', // mp3
      sfl: 1,      // aue=lame 时必传，开启流式 mp3
      auf: 'audio/L16;rate=16000',
      vcn,
      tte: 'utf8',
    },
    data: {
      status: 2, // 一次性合成（文本一次发完）
      text: Buffer.from(text, 'utf8').toString('base64'),
    },
  };
}

function synthesize({ text, vcn, appId, endpoint, apiPassword, apiKey, apiSecret }) {
  return new Promise((resolve, reject) => {
    let url = endpoint;
    const headers = {};
    if (apiPassword) {
      // 方式一：x-api-key 头
      headers['x-api-key'] = apiPassword;
    } else if (apiKey && apiSecret) {
      // 方式二：签名 URL
      const date = new Date().toUTCString(); // RFC1123 GMT
      const u = new URL(endpoint);
      url = buildAuthUrl({ apiKey, apiSecret, host: u.host, path: u.pathname, date });
    } else {
      return reject(new Error('需要 XFYUN_API_PASSWORD 或 (XFYUN_API_KEY + XFYUN_API_SECRET)'));
    }

    const ws = new WebSocket(url, { headers, handshakeTimeout: 10000 });
    const chunks = [];
    let settled = false;
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { ws.close(); } catch {}
      err ? reject(err) : resolve(val);
    };
    const timer = setTimeout(() => finish(new Error('合成超时(12s)')), 12000);

    ws.on('unexpected-response', (req, res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => finish(new Error(`握手失败 HTTP ${res.statusCode}: ${b.slice(0, 120)}`)));
    });
    ws.on('open', () => ws.send(JSON.stringify(buildBody({ appId, vcn, text }))));
    ws.on('message', (data) => {
      const s = typeof data === 'string' ? data : data.toString();
      let m;
      try { m = JSON.parse(s); }
      catch { return finish(new Error('响应非 JSON: ' + s.slice(0, 80))); }
      const code = m?.code;
      if (code !== undefined && code !== 0) {
        return finish(new Error(`讯飞错误 code=${code} message=${m?.message}（11200=发音人未授权，请到控制台确认已开通该 vcn 且有服务量）`));
      }
      if (m?.data?.audio) chunks.push(Buffer.from(m.data.audio, 'base64'));
      if (m?.data?.status === 2) finish(null, Buffer.concat(chunks));
    });
    ws.on('error', (err) => finish(new Error('WebSocket 错误: ' + (err?.message || err))));
    ws.on('close', () => {
      if (!settled) {
        if (chunks.length > 0) finish(null, Buffer.concat(chunks));
        else finish(new Error('连接提前关闭且无音频数据'));
      }
    });
  });
}

async function main() {
  const appId = process.env.XFYUN_APP_ID;
  const apiPassword = process.env.XFYUN_API_PASSWORD;
  const apiKey = process.env.XFYUN_API_KEY;
  const apiSecret = process.env.XFYUN_API_SECRET;
  const endpoint = process.env.XFYUN_ENDPOINT || DEFAULT_ENDPOINT;
  const vcnZh = process.env.XFYUN_VCN_ZH || 'x_xiaoyan';
  const vcnEn = process.env.XFYUN_VCN_EN || 'x4_enus_ryan_assist';

  if (!appId) {
    console.error('缺少环境变量 XFYUN_APP_ID');
    process.exit(1);
  }
  const authMode = apiPassword ? 'APIPassword(x-api-key)' : (apiKey && apiSecret ? 'APIKey+APISecret(HMAC)' : null);
  if (!authMode) {
    console.error('需要 XFYUN_API_PASSWORD，或 XFYUN_API_KEY + XFYUN_API_SECRET');
    process.exit(1);
  }

  console.log(`appId=${mask(appId)}  鉴权=${authMode}  端点=${endpoint}`);

  const samples = [
    { file: '/tmp/verify-zh.mp3', text: '你好，世界', vcn: vcnZh, label: `中文 ${vcnZh}` },
    { file: '/tmp/verify-en.mp3', text: 'apple juice', vcn: vcnEn, label: `英文 ${vcnEn}` },
  ];

  for (const s of samples) {
    process.stdout.write(`合成 "${s.text}" (${s.label}) ... `);
    try {
      const buf = await synthesize({ text: s.text, vcn: s.vcn, appId, endpoint, apiPassword, apiKey, apiSecret });
      writeFileSync(s.file, buf);
      console.log(`OK → ${s.file} (${buf.length} bytes)`);
    } catch (e) {
      console.log('FAIL');
      console.error('  ' + e.message);
      process.exitCode = 1;
    }
  }
}

main();
