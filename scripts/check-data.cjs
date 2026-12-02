// 校验 data/ 真实性：文件存在、数量一致、拼音无 '*'、无重复填充、canonical id
const fs = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '..', 'data');
const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'manifest.json'), 'utf-8'));
let bad = 0;
for (const [lang, o] of Object.entries(manifest.languages)) {
    for (const [key, topic] of Object.entries(o.topics)) {
        if (!topic.id) { console.error('❌ 缺 id', lang, key); bad++; }
        let sum = 0;
        for (const lv of (topic.levels || [])) {
            const full = path.join(DATA, lv.file);
            if (!fs.existsSync(full)) { console.error('❌ 缺失', lv.file); bad++; continue; }
            const d = JSON.parse(fs.readFileSync(full, 'utf-8'));
            const items = d.items || [];
            sum += items.length;
            if (items.length !== lv.count) { console.error('⚠️ count', lv.file); bad++; }
            const seen = new Set();
            for (const it of items) {
                const k = it.text || `${it.left}|${it.right}` || it.title;
                if (!topic.id.includes('poems') && seen.has(k)) { console.error('⚠️ 重复', lv.file, k); bad++; }
                seen.add(k);
                if (it.pinyin && String(it.pinyin).includes('*')) { console.error('❌ 无效拼音', lv.file, k); bad++; }
            }
        }
        if (sum !== topic.totalItems) { console.error('⚠️ totalItems', lang, key, sum, topic.totalItems); bad++; }
    }
}
console.log(bad === 0 ? '✅ data check passed' : `❌ ${bad} problems`);
process.exit(bad ? 1 : 0);
