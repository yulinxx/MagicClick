// normalize.mjs — 把题库文本归一化成送进 TTS 的朗读文本（spokenText）。
// 迁移自 scripts/gen-speech.py：
//   - PINYIN_TEXT：裸拉丁拼音 → 同音汉字（中文引擎读 "b" 会念成英文 "bee"）
//   - SPEECH_TEXT_OVERRIDE：连写词朗读时断开（icecream → ice cream）
// 硬规则：不折叠空格 / 连字符（"apple juice" 必须保持 "apple juice"）。

/** 裸拼音 → 同音汉字（呼读音，优先第一声） */
export const PINYIN_TEXT = {
  'a': '啊', 'o': '哦', 'e': '鹅', 'i': '衣', 'u': '乌', 'ü': '鱼',
  'b': '波', 'p': '坡', 'm': '摸', 'f': '佛', 'd': '得', 't': '特',
  'n': '呢', 'l': '勒', 'g': '哥', 'k': '科', 'h': '喝', 'j': '鸡',
  'q': '七', 'x': '西', 'zh': '知', 'ch': '吃', 'sh': '诗', 'r': '日',
  'z': '资', 'c': '次', 's': '思',
  'ai': '爱', 'ei': '诶', 'ui': '威', 'ao': '袄', 'ou': '偶', 'iu': '优',
  'ie': '耶', 'üe': '月', 'er': '耳', 'an': '安', 'en': '恩', 'in': '因',
  'un': '温', 'ün': '晕', 'ang': '昂', 'eng': '鞥', 'ing': '英', 'ong': '翁',
  'zhi': '知', 'chi': '吃', 'shi': '诗', 'ri': '日', 'zi': '资', 'ci': '次',
  'si': '思', 'yi': '衣', 'wu': '乌', 'yu': '鱼', 'ye': '耶', 'yue': '月',
  'yuan': '圆', 'yin': '音', 'yun': '晕', 'ying': '英',
};

/** 朗读文本覆盖：文件名不变，但送进 TTS 的文本要替换 */
export const SPEECH_TEXT_OVERRIDE = {
  'icecream': 'ice cream',
};

function langPrefix(lang) {
  const l = String(lang || '').toLowerCase();
  return l.startsWith('zh') ? 'zh' : 'en';
}

/**
 * 归一化顺序：
 *   trim → 去尾部标点 → (en) 全小写 + 应用 override → (zh) 整体是纯拉丁拼音则换同音汉字 → 返回
 * 任何一步都不折叠空格或连字符。
 */
export function normalizeText(text, lang) {
  let s = String(text == null ? '' : text).trim();
  if (!s) return '';
  // 去尾部标点（中英文）
  s = s.replace(/[.!?。！？,，;；]+$/g, '').trim();
  if (!s) return '';

  const prefix = langPrefix(lang);
  if (prefix === 'en') {
    s = s.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(SPEECH_TEXT_OVERRIDE, s)) {
      s = SPEECH_TEXT_OVERRIDE[s];
    }
    return s;
  }

  // zh：仅当整体是纯拉丁字母（含 ü）且在拼音表中，才换同音汉字
  const token = s.toLowerCase();
  if (/^[a-zA-ZüÜ]+$/.test(s) && Object.prototype.hasOwnProperty.call(PINYIN_TEXT, token)) {
    return PINYIN_TEXT[token];
  }
  return s;
}
