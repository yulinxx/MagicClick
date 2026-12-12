#!/usr/bin/env node
/**
 * 领域层边界检查：
 * - src/domain/** 与 src/ports/** 不得引用浏览器/DOM/存储/网络等平台 API
 * - 只做静态文本扫描（足够抓住回归；不是完整 TS 语义分析）
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TARGET_DIRS = ['src/domain', 'src/ports'];
const EXT = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs']);

const FORBIDDEN = [
  { label: 'window', re: /\bwindow\b/ },
  { label: 'document', re: /\bdocument\b/ },
  { label: 'localStorage', re: /\blocalStorage\b/ },
  { label: 'sessionStorage', re: /\bsessionStorage\b/ },
  { label: 'navigator', re: /\bnavigator\b/ },
  { label: 'fetch', re: /\bfetch\s*\(/ },
  { label: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
  { label: 'requestAnimationFrame', re: /\brequestAnimationFrame\b/ },
  { label: 'cancelAnimationFrame', re: /\bcancelAnimationFrame\b/ },
  { label: 'HTMLElement/DOM types', re: /\b(HTMLElement|HTMLDivElement|Node|EventTarget|KeyboardEvent|MouseEvent)\b/ },
  { label: 'DOM import', re: /from\s+['"](?:jsdom|canvas|whatwg-[^'"]+)['"]/ }
];

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else if (EXT.has(path.extname(ent.name))) out.push(p);
  }
  return out;
}

const files = TARGET_DIRS.flatMap(d => walk(path.join(ROOT, d)));
const violations = [];

for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const lines = src.split(/\r?\n/);
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//')) return;
    for (const rule of FORBIDDEN) {
      if (rule.re.test(line)) {
        violations.push({
          file: path.relative(ROOT, file),
          line: i + 1,
          label: rule.label,
          text: line.trim()
        });
      }
    }
  });
}

if (violations.length === 0) {
  console.log(`domain boundary check: OK (${files.length} files scanned)`);
  process.exit(0);
}

console.error(`domain boundary check: FAILED (${violations.length} violation(s))`);
for (const v of violations) {
  console.error(`- ${v.file}:${v.line} [${v.label}] ${v.text}`);
}
process.exit(1);
