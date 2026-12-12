// collect-texts.mjs — 从项目 data/ 中枚举需要 TTS 的文本（纯函数，便于测试）
import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { normalizeText } from './normalize.mjs';

const SPEAK_KEYS = new Set(['text', 'left', 'right']);
const SKIP_KEY_RE = /^(zh|trad|pinyin|meaning|emoji|icon|author|title|id|scene|speaker|name|anchor|grade|file|label|nativeName|description|generatedAt|schema)$/;

function detectLangFromPath(filePath) {
  const p = String(filePath).replace(/\\/g, '/');
  if (p.includes('/en/')) return 'en';
  if (p.includes('/zh/')) return 'zh';
  return null;
}

function isSpeakableString(v) {
  if (typeof v !== 'string') return false;
  const s = v.trim();
  if (!s) return false;
  // 跳过纯 emoji/符号/数字占位（但保留单个字母/汉字/数字词）
  if (/^[\p{Emoji_Presentation}\p{Extended_Pictographic}\s]+$/u.test(s)) return false;
  return true;
}

function langMatchesText(lang, text) {
  const s = String(text || '');
  const hasCJK = /[\u3400-\u9FFF\uF900-\uFAFF]/.test(s);
  if (lang === 'en' && hasCJK) return false; // en 文件里的中文翻译/场景名不作为 en TTS
  return true;
}

function add(out, seen, text, lang, source) {
  if (!isSpeakableString(text)) return;
  if (!langMatchesText(lang, text)) return;
  const spoken = normalizeText(text, lang);
  if (!spoken) return;
  const key = `${lang}|${spoken}`;
  if (seen.has(key)) return;
  seen.add(key);
  out.push({ text: String(text).trim(), spokenText: spoken, lang, source });
}

/**
 * 从一个 JSON 值中递归提取可朗读文本。
 * @param {any} value
 * @param {'zh'|'en'} lang
 * @param {string} source
 * @param {Array} out
 * @param {Set} seen
 * @param {string} [parentKey]
 */
export function collectFromValue(value, lang, source, out = [], seen = new Set(), parentKey = '') {
  if (value == null) return out;
  if (Array.isArray(value)) {
    for (const item of value) collectFromValue(item, lang, source, out, seen, parentKey);
    return out;
  }
  if (typeof value !== 'object') return out;

  for (const [k, v] of Object.entries(value)) {
    if (SKIP_KEY_RE.test(k)) continue;

    // dialogues: turns[].text 是英文（在 en 文件里），turns[].zh 是中文说明（跳过）
    if (k === 'turns' && Array.isArray(v)) {
      for (const turn of v) {
        if (turn && typeof turn === 'object') {
          if (typeof turn.text === 'string') add(out, seen, turn.text, lang, source);
          // turn.zh 是翻译，不作为该语种朗读目标
        }
      }
      continue;
    }

    // poems: lines[] 是逐句文本
    if (k === 'lines' && Array.isArray(v)) {
      for (const line of v) {
        if (typeof line === 'string') add(out, seen, line, lang, source);
      }
      // 也保留顶层 text（整首）由下面 text 键处理；这里不重复
      continue;
    }

    if (SPEAK_KEYS.has(k) && typeof v === 'string') {
      add(out, seen, v, lang, source);
      continue;
    }

    // 递归子对象/数组（但避免无意义深挖）
    if (v && typeof v === 'object') {
      // 不递归进 words/examples 之类的大型嵌套说明字段，除非它们包含 text
      if (k === 'words' || k === 'examples' || k === 'pinyins' || k === 'parts' || k === 'partPinyins' || k === 'levels') continue;
      collectFromValue(v, lang, source, out, seen, k);
    }
  }
  return out;
}

async function walkJsonFiles(dir) {
  const out = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (e && e.code === 'ENOENT') return out;
    throw e;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) out.push(...await walkJsonFiles(full));
    else if (ent.isFile() && ent.name.endsWith('.json') && ent.name !== 'manifest.json') out.push(full);
  }
  return out;
}

/**
 * 扫描 data 根目录，返回去重后的待合成文本列表。
 * @param {string} dataRoot  项目 data/ 目录
 * @param {{langs?: string[]}} [opts]
 * @returns {Promise<Array<{text:string, spokenText:string, lang:string, source:string}>>}
 */
export async function collectSpeakTexts(dataRoot, opts = {}) {
  const allowLangs = new Set(opts.langs && opts.langs.length ? opts.langs : ['zh', 'en']);
  const files = await walkJsonFiles(dataRoot);
  const out = [];
  const seen = new Set();
  for (const file of files) {
    const lang = detectLangFromPath(file);
    if (!lang || !allowLangs.has(lang)) continue;
    let data;
    try {
      data = JSON.parse(await readFile(file, 'utf8'));
    } catch {
      continue; // 坏文件跳过，不阻塞整体预生成
    }
    const source = relative(dataRoot, file).replace(/\\/g, '/');
    collectFromValue(data, lang, source, out, seen);
  }
  return out;
}

export const _internal = { detectLangFromPath, isSpeakableString, walkJsonFiles };
