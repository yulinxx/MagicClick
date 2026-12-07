// 校验 data/ 真实性：文件存在、数量一致、拼音无 '*'、无重复填充、canonical id
const fs = require('fs');
const path = require('path');
const DATA = path.join(__dirname, '..', 'data');
const manifest = JSON.parse(fs.readFileSync(path.join(DATA, 'manifest.json'), 'utf-8'));
let bad = 0;
for (const [lang, o] of Object.entries(manifest.languages)) {
    for (const [key, topic] of Object.entries(o.topics)) {
        if (!topic.id) { console.error('❌ 缺 id', lang, key); bad++; }
        const levels = topic.levels || [];
        const graded = levels.some(lv => lv.sliceTo != null);
        let sum = 0;
        let pool = null;
        if (graded) {
            pool = JSON.parse(fs.readFileSync(path.join(DATA, levels[0].file), 'utf-8'));
            if (pool.items.length !== topic.totalItems) {
                console.error('⚠️ 词池 totalItems', lang, key, pool.items.length, topic.totalItems); bad++;
            }
        }
        for (const lv of levels) {
            const full = path.join(DATA, lv.file);
            if (!fs.existsSync(full)) { console.error('❌ 缺失', lv.file); bad++; continue; }
            const d = graded ? pool : JSON.parse(fs.readFileSync(full, 'utf-8'));
            const items = d.items || [];
            const count = lv.sliceTo != null ? Math.min(lv.sliceTo, items.length) : items.length;
            if (count !== lv.count) { console.error('⚠️ count', lv.file, count, lv.count); bad++; }
            if (!graded) sum += items.length;
            // 累计词池同一份文件会重复检查；只检查一次
            if (graded && lv.level !== levels[0].level) continue;
            const seen = new Set();
            for (const it of items) {
                const k = it.text || `${it.left}|${it.right}` || it.title;
                if (!topic.id.includes('poems') && seen.has(k)) { console.error('⚠️ 重复', lv.file, k); bad++; }
                seen.add(k);
                if (it.pinyin && String(it.pinyin).includes('*')) { console.error('❌ 无效拼音', lv.file, k); bad++; }
            }
        }
        if (!graded && sum !== topic.totalItems) {
            console.error('⚠️ totalItems', lang, key, sum, topic.totalItems); bad++;
        }
        if (topic.totalLevels !== levels.length) {
            console.error('⚠️ totalLevels', lang, key, levels.length, topic.totalLevels); bad++;
        }
    }
}
console.log(bad === 0 ? '✅ data check passed' : `❌ ${bad} problems`);
process.exit(bad ? 1 : 0);
