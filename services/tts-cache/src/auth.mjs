// auth.mjs — 讯飞在线语音合成（流式版）鉴权方式二：HMAC-SHA256 签名 URL
// 纯函数，便于单测。鉴权方式一（x-api-key 头）在 provider 中直接使用，不需要本模块。
import { createHmac } from 'node:crypto';

/**
 * 构造带签名 query 的完整 wss URL。
 * @param {{apiKey:string, apiSecret:string, host:string, path:string, date:string}} p
 *   date 应为 RFC1123 GMT（new Date().toUTCString()），服务端允许 ≤300s 时钟偏差。
 */
export function buildAuthUrl({ apiKey, apiSecret, host, path, date }) {
  const signatureOrigin = `host: ${host}\ndate: ${date}\nGET ${path} HTTP/1.1`;
  const signature = createHmac('sha256', apiSecret)
    .update(signatureOrigin)
    .digest('base64');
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
