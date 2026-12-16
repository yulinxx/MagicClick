// @ts-check
// audio-url.mjs — 构造远程 TTS 请求 URL 的纯函数（不依赖 DOM，可在 Node 单测）。
// 被 js/audio.js 导入使用；端点为空时返回 ''，保证未配置部署不发起任何远程请求。
// 用 .mjs 扩展名：根 package.json 非 type:module，Node 需以此识别为 ESM；Vite 同样支持。

/** @param {string} lang */
function langPrefix(lang) {
  const l = String(lang || '').toLowerCase();
  return l.startsWith('zh') ? 'zh' : 'en';
}

/**
 * @param {string} endpoint  远程 /speak 端点（空串 = 禁用远程）
 * @param {string} text      待朗读文本
 * @param {string} lang      'zh' / 'zh-CN' / 'en' / 'en-US' …
 * @param {string} voice     'female' / 'male'
 * @returns {string} 完整 URL；端点为空或非法时返回 ''
 */
export function buildSpeakUrl(endpoint, text, lang, voice) {
  if (!endpoint) return '';
  let u;
  try {
    u = new URL(endpoint);
  } catch {
    return '';
  }
  const v = String(voice || '').toLowerCase() === 'male' ? 'male' : 'female';
  u.searchParams.set('text', String(text == null ? '' : text));
  u.searchParams.set('lang', langPrefix(lang));
  u.searchParams.set('voice', v);
  return u.toString();
}
