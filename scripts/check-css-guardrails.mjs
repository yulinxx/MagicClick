#!/usr/bin/env node
/**
 * CSS 护栏：!important 与 id 选择器只允许减少，不允许新增。
 * 现有 5 个全局样式表按加载顺序层叠，特异性失控是最大的长期维护风险；
 * 新增样式应使用 class / data-* / @layer，局部皮肤样式随皮肤模块走。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const BASELINE = {
  'style.css': { important: 82, ids: 140 },
  'style-skins.css': { important: 236, ids: 359 },
  'style-kids.css': { important: 18, ids: 37 },
  'style-playful.css': { important: 23, ids: 92 },
  'style-fairytale.css': { important: 38, ids: 67 }
};

function count(text) {
  return {
    important: (text.match(/!important/g) || []).length,
    ids: (text.match(/^\s*#[A-Za-z][\w-]*/gm) || []).length
  };
}

const files = fs.readdirSync(ROOT).filter(f => f.endsWith('.css')).sort();
const violations = [];
const total = { important: 0, ids: 0 };

for (const file of files) {
  const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const current = count(text);
  total.important += current.important;
  total.ids += current.ids;
  const base = BASELINE[file];
  if (!base) {
    if (!text.slice(0, 300).includes('css-guardrail: approved')) {
      violations.push(`新增样式表 ${file} 未声明 /* css-guardrail: approved */（请优先用 class / data-* / @layer 局部化）`);
    }
    continue;
  }
  for (const key of ['important', 'ids']) {
    if (current[key] > base[key]) {
      violations.push(`${file}: ${key} ${current[key]} > 基线 ${base[key]}（只允许减少）`);
    }
  }
}

console.log(`css guardrail: ${files.length} files, !important ${total.important}, id selectors ${total.ids}`);
if (violations.length) {
  console.error('css guardrail: FAILED');
  violations.forEach(v => console.error(`  - ${v}`));
  process.exit(1);
}
console.log('css guardrail: OK');
