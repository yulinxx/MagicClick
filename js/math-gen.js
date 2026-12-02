// ====== math-gen.js — 数学题生成器（纯逻辑，无 DOM）======
// P1：对齐现有「学数字」主题的前 3 级范围：
//   1 初级 0–9 / 2 一级 一百以内 / 3 二级 一千以内
// 只生成加、减两种运算；选项带错误标签，供学习反馈与错题本使用。
// 单元测试入口：tests/math-gen.test.mjs

(function () {
    'use strict';

    App.register('mathGen', function (exports) {
        // 学数字主题不可用时的兜底；正常运行时优先读取 manifest 的 numbers levels
        const FALLBACK_LEVELS = [
            { level: 1, name: '初级', anchor: '阿拉伯数字 0–9', count: 10, max: 9 },
            { level: 2, name: '一级', anchor: '一百以内的整数', count: 101, max: 100 },
            { level: 3, name: '二级', anchor: '一千以内的整数', count: 1001, max: 1000 }
        ];
        const P1_MAX_LEVEL = 3;

        const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];

        function randInt(min, max) {
            return min + Math.floor(Math.random() * (max - min + 1));
        }

        /** 0–1000 的中文读法；用于 TTS 读题 */
        function readZh(n) {
            const v = Math.trunc(Number(n) || 0);
            if (v === 0) return '零';
            if (v === 1000) return '一千';
            const neg = v < 0;
            let x = Math.abs(v);
            let out = '';
            if (x >= 100) {
                out += CN_DIGITS[Math.floor(x / 100)] + '百';
                x %= 100;
                if (x === 0) return (neg ? '负' : '') + out;
                if (x < 10) out += '零';
            }
            if (x >= 10) {
                out += (x < 20 ? '十' : CN_DIGITS[Math.floor(x / 10)] + '十');
                x %= 10;
            }
            if (x > 0) out += CN_DIGITS[x];
            return (neg ? '负' : '') + out;
        }

        /** 学数字前 3 级 → 出题上限；运行时从 manifest 读取，缺失则用兜底 */
        function levels() {
            try {
                const DL = (typeof window !== 'undefined') ? window.DataLoader : null;
                const meta = DL && typeof DL.getTopicMeta === 'function'
                    ? DL.getTopicMeta('zh', 'numbers') : null;
                if (meta && Array.isArray(meta.levels) && meta.levels.length) {
                    return meta.levels.slice(0, P1_MAX_LEVEL).map((lv, i) => ({
                        level: lv.level || (i + 1),
                        name: lv.name || lv.anchor || `第${i + 1}级`,
                        anchor: lv.anchor || '',
                        count: lv.count || 0,
                        max: maxForLevel(lv.level || (i + 1))
                    }));
                }
            } catch (e) { /* fallback */ }
            return FALLBACK_LEVELS.map(l => ({ ...l }));
        }

        function maxForLevel(level) {
            if (level <= 1) return 9;
            if (level === 2) return 100;
            return 1000;
        }

        /** 生成一组选项：正确项 + 3 个有教学意义的错误项 */
        function buildChoices(a, b, op, ans, max) {
            const seen = new Set([ans]);
            const out = [{ text: String(ans), errorTag: '' }];
            const candidates = [];
            const push = (v, tag) => {
                if (!Number.isFinite(v) || v < 0 || seen.has(v)) return;
                candidates.push({ v, tag });
            };
            // 常见的真实错误模型
            push(ans + 1, '计算错（多 1）');
            push(ans - 1, '计算错（少 1）');
            push(op === '+' ? a - b : a + b, '运算符号看错');
            push(ans + 10, '进位/数位错');
            push(ans - 10, '进位/数位错');
            push(ans + 9, '进位错');
            push(ans - 9, '退位错');
            push(ans + 2, '计算错');
            push(ans - 2, '计算错');

            // 洗牌后取前 3 个；不足时用邻近数补齐
            for (let i = candidates.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
            }
            for (const c of candidates) {
                if (out.length >= 4) break;
                if (seen.has(c.v)) continue;
                seen.add(c.v);
                out.push({ text: String(c.v), errorTag: c.tag });
            }
            let guard = 0;
            while (out.length < 4 && guard++ < 100) {
                const v = ans + randInt(-max, max);
                if (v < 0 || seen.has(v)) continue;
                seen.add(v);
                out.push({ text: String(v), errorTag: '估算偏差' });
            }
            // 正确项位置随机，避免“第一个就是答案”
            for (let i = out.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [out[i], out[j]] = [out[j], out[i]];
            }
            return out;
        }

        /** 生成一道加减题 */
        function makeQuestion(level) {
            const lv = Math.max(1, Math.min(P1_MAX_LEVEL, Number(level) || 1));
            const max = maxForLevel(lv);
            const op = Math.random() < 0.5 ? '+' : '-';
            let a, b, ans;
            if (op === '+') {
                a = randInt(1, max - 1);
                b = randInt(1, max - a);
                ans = a + b;
            } else {
                a = randInt(2, max);
                b = randInt(1, a - 1);
                ans = a - b;
            }
            const symbol = op === '+' ? '+' : '−';
            const prompt = `${a} ${symbol} ${b} = ?`;
            const skill = op === '+' ? 'add' : 'sub';
            const unitA = a % 10;
            const unitB = b % 10;
            let hint;
            if (op === '+') {
                hint = (unitA + unitB >= 10)
                    ? '个位相加满十，别忘了进位'
                    : '先算个位，再算十位';
            } else {
                hint = (unitA < unitB)
                    ? '个位不够减，记得退位'
                    : '从个位开始减';
            }
            return {
                id: `math-${lv}-${a}${op}${b}-${Date.now()}-${randInt(1000, 9999)}`,
                text: prompt,
                prompt,
                promptSpeak: `${readZh(a)}${op === '+' ? '加' : '减'}${readZh(b)}等于几`,
                answer: String(ans),
                a, b, op, ans, level: lv, max,
                skill,
                hint,
                explain: `${a} ${symbol} ${b} = ${ans}`,
                choices: buildChoices(a, b, op, ans, max)
            };
        }

        /**
         * 生成题目池
         * @param {number} level 1–3；0 表示随机级
         * @param {number} totalLevels 可用级数（P1 固定 3）
         * @param {number} count 题量
         */
        function buildPool(level, totalLevels, count) {
            const maxLv = Math.max(1, Math.min(P1_MAX_LEVEL, Number(totalLevels) || P1_MAX_LEVEL));
            const n = Math.max(1, Number(count) || 24);
            const out = [];
            const seen = new Set();
            let guard = 0;
            while (out.length < n && guard++ < n * 60) {
                const lv = (Number(level) === 0)
                    ? randInt(1, maxLv)
                    : Math.max(1, Math.min(maxLv, Number(level) || 1));
                const q = makeQuestion(lv);
                if (seen.has(q.text)) continue;
                seen.add(q.text);
                out.push(q);
            }
            return out;
        }

        exports.levels = levels;
        exports.maxForLevel = maxForLevel;
        exports.readZh = readZh;
        exports.makeQuestion = makeQuestion;
        exports.buildPool = buildPool;
        exports.P1_MAX_LEVEL = P1_MAX_LEVEL;
    });
})();
