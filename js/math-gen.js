// ====== math-gen.js — 数学题生成器（纯逻辑，无 DOM）======
// 级数严格对齐现有「学数字」主题的 5 级：
//   1 初级 0–9 / 2 一级 一百以内 / 3 二级 一千以内 /
//   4 三级 负十万到十万（含小数）/ 5 四级 分数与百分数
// P2 起覆盖加、减、乘、除；P3 起分数加减；P4 起天平缺数题。
// 选项带错误标签，供学习反馈、错题本和复习队列使用。
// 单元测试入口：tests/math-gen.test.mjs

(function () {
    'use strict';

    App.register('mathGen', function (exports) {
        // 学数字主题不可用时的兜底；正常运行时优先读取 manifest 的 numbers levels
        const FALLBACK_LEVELS = [
            { level: 1, name: '初级', anchor: '阿拉伯数字 0–9', count: 10, max: 9 },
            { level: 2, name: '一级', anchor: '一百以内的整数', count: 101, max: 100 },
            { level: 3, name: '二级', anchor: '一千以内的整数', count: 1001, max: 1000 },
            { level: 4, name: '三级', anchor: '负十万到十万 · 含正负小数', count: 297, max: 100000 },
            { level: 5, name: '四级', anchor: '分数与百分数', count: 90, max: 1 }
        ];
        const MAX_LEVEL = 5;

        const CN_DIGITS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
        const CN_UNITS = ['', '十', '百', '千'];

        function randInt(min, max) {
            return min + Math.floor(Math.random() * (max - min + 1));
        }
        function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
        function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
        function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
        function fmt(n) {
            const v = round2(n);
            if (Object.is(v, -0)) return '0';
            return String(v);
        }
        function gcd(a, b) {
            let x = Math.abs(Math.trunc(a)), y = Math.abs(Math.trunc(b));
            while (y) { const t = x % y; x = y; y = t; }
            return x || 1;
        }
        function lcm(a, b) { return Math.abs(a * b) / gcd(a, b); }
        function simplify(n, d) {
            const g = gcd(n, d);
            return [n / g, d / g];
        }
        function fracStr(n, d) { return `${n}/${d}`; }

        function readInt(v) {
            const n = Math.abs(Math.trunc(Number(v) || 0));
            if (n === 0) return '零';
            const wan = Math.floor(n / 10000);
            const rest = n % 10000;
            function under10000(x) {
                let out = '';
                for (let i = 3; i >= 0; i--) {
                    const unit = Math.pow(10, i);
                    const d = Math.floor(x / unit) % 10;
                    if (!d) {
                        if (out && (x % unit) > 0 && !out.endsWith('零')) out += '零';
                        continue;
                    }
                    if (i === 1 && d === 1 && !out) out += '十';
                    else out += CN_DIGITS[d] + CN_UNITS[i];
                }
                return out;
            }
            let out = '';
            if (wan) out += under10000(wan) + '万';
            if (rest) {
                if (wan && rest < 1000) out += '零';
                out += under10000(rest);
            }
            return out;
        }

        /** 中文读法：支持整数、负数、小数、分数、百分数 */
        function readZh(n) {
            if (typeof n === 'string' && n.indexOf('/') >= 0) {
                const [a, b] = n.split('/').map(Number);
                return readFraction(a, b);
            }
            const raw = String(n);
            const neg = raw.trim().startsWith('-');
            const body = raw.replace(/^-/, '');
            const parts = body.split('.');
            let out = readInt(Number(parts[0]) || 0);
            if (parts[1]) {
                out += '点' + parts[1].split('').map(d => CN_DIGITS[Number(d)] || d).join('');
            }
            return (neg ? '负' : '') + out;
        }

        function readFraction(n, d) { return `${readZh(d)}分之${readZh(n)}`; }
        function readPercent(n) { return `百分之${readZh(n)}`; }

        function speakOp(op) {
            // 兼容键盘 '-' 与数学字符 '−'，语音只读“减”，不读符号名
            return ({ '+': '加', '−': '减', '-': '减', '×': '乘', '÷': '除以', '*': '乘', '/': '除以' })[op] || op;
        }

        /** 数学朗读只保留算式本身：九 减 三；不读等于几/点出得数/拼一拼等提示 */
        function speakExpression(parts) {
            return parts.filter(x => x != null && x !== '').join(' ');
        }

        /** 学数字 5 级 → 出题范围；运行时从 manifest 读取，缺失则用兜底 */
        function levels() {
            try {
                const DL = (typeof window !== 'undefined') ? window.DataLoader : null;
                const meta = DL && typeof DL.getTopicMeta === 'function'
                    ? DL.getTopicMeta('zh', 'numbers') : null;
                if (meta && Array.isArray(meta.levels) && meta.levels.length) {
                    return meta.levels.slice(0, MAX_LEVEL).map((lv, i) => ({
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
            if (level === 3) return 1000;
            if (level === 4) return 100000;
            return 1;
        }

        function shuffle(arr) {
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [arr[i], arr[j]] = [arr[j], arr[i]];
            }
            return arr;
        }

        /** 数值选项：正确答案 + 3 个有教学意义的错误项 */
        function buildNumericChoices(ans, meta) {
            const m = meta || {};
            const out = [{ text: fmt(ans), value: round2(ans), errorTag: '' }];
            const seen = new Set([fmt(ans)]);
            const candidates = [];
            const allowNegative = !!m.negative;
            const push = (v, tag) => {
                if (!Number.isFinite(v)) return;
                if (!allowNegative && v < 0) return;
                const text = fmt(v);
                if (seen.has(text)) return;
                seen.add(text);
                candidates.push({ text, value: round2(v), errorTag: tag });
            };
            const op = m.op;
            const a = m.a;
            const b = m.b;
            if (op === '+') {
                push(ans + 1, '计算错（多 1）');
                push(ans - 1, '计算错（少 1）');
                push(ans - 10, '进位/数位错');
                push(ans + 10, '进位/数位错');
                if (Number(a) !== undefined) push(Number(a) - Number(b), '运算符号看错');
            } else if (op === '−') {
                push(ans + 1, '计算错（多 1）');
                push(ans - 1, '计算错（少 1）');
                push(ans + 10, '退位/数位错');
                push(ans - 10, '退位/数位错');
                if (Number(a) !== undefined) push(Number(a) + Number(b), '运算符号看错');
            } else if (op === '×') {
                push(ans + Number(a || 0), '漏乘了一项');
                push(ans - Number(b || 1), '口诀/进位错');
                push(ans + Number(b || 1), '口诀/进位错');
                push(ans - Number(a || 0), '漏乘了一项');
                push(ans * 10, '小数点错');
            } else if (op === '÷') {
                push(ans + 1, '商算错');
                push(ans - 1, '商算错');
                push(Number(a || 0) - Number(b || 0), '乘除互逆错');
                push(ans * 10, '小数点/数位错');
            } else {
                push(ans + 1, '计算错（多 1）');
                push(ans - 1, '计算错（少 1）');
            }
            if (m.negative || m.decimal) {
                push(-ans, '符号错');
                push(ans + 0.1, '小数点错');
                push(ans - 0.1, '小数点错');
                push(ans * 10, '小数点错');
            }
            shuffle(candidates);
            for (const c of candidates) {
                if (out.length >= 4) break;
                out.push(c);
            }
            let guard = 0;
            while (out.length < 4 && guard++ < 80) {
                const delta = pick([1, -1, 2, -2, 5, -5, 10, -10, 0.1, -0.1]);
                push(ans + delta, '估算偏差');
            }
            let extra = 1;
            while (out.length < 4 && extra < 1000) {
                push(ans + extra, '估算偏差');
                extra++;
            }
            for (const c of candidates) {
                if (out.length >= 4) break;
                if (!out.some(x => x.text === c.text)) out.push(c);
            }
            return shuffle(out);
        }

        /** 天平缺数题：把算式中的一个数盖住，用逆运算找回 */
        function makeBalance(lv) {
            // 天平题只做整数四则：即使 4/5 级也复用 1–3 级范围，避免负数/多位小数心算
            const base = makeArithmetic(Math.min(3, Math.max(1, lv)));
            const hideSecond = Math.random() < 0.5;
            const missing = hideSecond ? base.b : base.a;
            const known = hideSecond ? base.a : base.b;
            const left = hideSecond ? `${fmt(known)} ${base.op} ?` : `? ${base.op} ${fmt(known)}`;
            const right = fmt(base.ans);
            const prompt = `${left} = ${right}`;
            const decimal = String(missing).includes('.');
            return {
                id: `math-balance-${lv}-${Date.now()}-${randInt(1000, 9999)}`,
                key: `balance:${left}=${right}`,
                text: prompt,
                prompt,
                promptHTML: `<span class="math-balance-prompt"><b>${left}</b> <span class="math-op">=</span> <b>${right}</b></span>`,
                promptSpeak: hideSecond
                    ? `${readZh(known)}${speakOp(base.op)}几等于${readZh(base.ans)}`
                    : `几${speakOp(base.op)}${readZh(known)}等于${readZh(base.ans)}`,
                form: 'balance',
                answer: fmt(missing),
                answerValue: missing,
                level: lv,
                skill: 'balance',
                balance: { left, right, missing, known, op: base.op, hideSecond },
                hint: '把已知的数先移一移，想想缺的是哪一个；可以用逆运算检查。',
                explain: `${fmt(base.a)} ${base.op} ${fmt(base.b)} = ${fmt(base.ans)}`,
                choices: buildNumericChoices(missing, {
                    op: base.op, a: base.a, b: base.b,
                    negative: false, decimal
                })
            };
        }

        function makeArithmetic(lv, opts) {
            if (opts && opts.form === 'balance') return makeBalance(lv);
            if (opts && opts.boss) return makeBossArithmetic(lv);
            if (opts && opts.form === 'puzzle') return makePuzzle(lv);

            const max = maxForLevel(lv);
            const ops = lv <= 1 ? ['+', '−'] : ['+', '−', '×', '÷'];
            const op = pick(ops);
            let a, b, ans;
            if (op === '+') {
                a = randInt(1, max - 1);
                b = randInt(1, max - a);
                ans = a + b;
            } else if (op === '−') {
                a = randInt(2, max);
                b = randInt(1, a - 1);
                ans = a - b;
            } else if (op === '×') {
                if (lv <= 2) {
                    a = randInt(2, 9);
                    b = randInt(2, 9);
                } else {
                    a = randInt(10, 99);
                    b = randInt(2, 9);
                }
                ans = a * b;
            } else {
                b = randInt(2, 9);
                ans = randInt(2, lv <= 2 ? 9 : 99);
                a = b * ans;
            }
            if (ans > max && op !== '×' && op !== '÷') {
                // 极端情况下保证结果不越级
                return makeArithmetic(lv, opts);
            }
            const skill = ({ '+': 'add', '−': 'sub', '×': 'mul', '÷': 'div' })[op];
            const prompt = `${a} ${op} ${b} = ?`;
            return {
                id: `math-${lv}-${a}${op}${b}-${Date.now()}-${randInt(1000, 9999)}`,
                key: `${skill}:${a}${op}${b}`,
                text: prompt,
                prompt,
                promptSpeak: speakExpression([readZh(a), speakOp(op), readZh(b)]),
                answer: String(ans),
                answerValue: ans,
                a, b, op, ans, level: lv, max,
                skill,
                hint: ({
                    '+': (a % 10 + b % 10 >= 10) ? '个位相加满十，别忘了进位' : '先算个位，再算十位',
                    '−': (a % 10 < b % 10) ? '个位不够减，记得退位' : '从个位开始减',
                    '×': '想一想对应的乘法口诀',
                    '÷': '用乘法口诀倒过来想：几乘除数等于被除数'
                })[op],
                explain: `${a} ${op} ${b} = ${ans}`,
                choices: buildNumericChoices(ans, { op, a, b })
            };
        }

        /** 两操作数的算式拼图：用给出的数字/符号拼出目标 */
        function makePuzzle(lv) {
            let a, b, op, ans;
            let guard = 0;
            do {
                if (lv <= 2) {
                    a = randInt(2, 9);
                    b = randInt(2, 9);
                    op = pick(['+', '−', '×']);
                } else {
                    a = randInt(10, 40);
                    b = randInt(2, 9);
                    op = pick(['+', '−', '×', '÷']);
                }
                if (op === '×') ans = a * b;
                else if (op === '+') ans = a + b;
                else if (op === '−') ans = a - b;
                else {
                    if (a % b !== 0) { op = '×'; ans = a * b; }
                    else ans = a / b;
                }
            } while (ans <= 0 && guard++ < 50);
            if (op === '÷') { a = b * ans; }
            const tokens = shuffle([String(a), op, String(b)]);
            return {
                id: `math-puzzle-${lv}-${a}${op}${b}-${Date.now()}-${randInt(1000, 9999)}`,
                key: `puzzle:${a}${op}${b}`,
                text: `拼出 ${ans}`,
                prompt: `拼出 ${ans}`,
                promptHTML: `用下面的数字和符号，拼出一个等于 <b>${ans}</b> 的算式`,
                promptSpeak: `拼出一个等于${readZh(ans)}的算式`,
                form: 'puzzle',
                tokens,
                target: ans,
                answer: String(ans),
                answerValue: ans,
                a, b, op, ans, level: lv,
                skill: 'mixed',
                hint: '先想想用哪两个数、做哪种运算，再按顺序点它们',
                explain: `${a} ${op} ${b} = ${ans}`,
                steps: [`${a} ${op} ${b} = ${ans}`]
            };
        }

        /** 多步 Boss：一个算式里含两个运算，按运算顺序计算 */
        function makeBossArithmetic(lv) {
            let a, b, c, op1, op2, ans, steps;
            if (lv <= 1) {
                a = randInt(1, 9);
                b = randInt(1, 9 - Math.min(a, 8));
                c = randInt(1, a + b);
                ans = a + b - c;
                op1 = '+'; op2 = '−';
                steps = [`先算 ${a} + ${b} = ${a + b}`, `再算 ${a + b} − ${c} = ${ans}`];
            } else if (lv <= 3) {
                a = lv === 2 ? randInt(2, 9) : randInt(10, 40);
                b = randInt(2, 9);
                c = randInt(1, 9);
                op1 = '×'; op2 = pick(['+', '−']);
                ans = op2 === '+' ? a * b + c : a * b - c;
                steps = [`先算 ${a} × ${b} = ${a * b}`, `再算 ${a * b} ${op2} ${c} = ${ans}`];
            } else {
                a = randInt(-9, 9);
                b = randInt(2, 9);
                c = randInt(-20, 20);
                op1 = '×'; op2 = '+';
                ans = a * b + c;
                steps = [`先算 ${a} × ${b} = ${a * b}`, `再算 ${a * b} + ${c} = ${ans}`];
            }
            const prompt = `${a} ${op1} ${b} ${op2} ${c} = ?`;
            return {
                id: `math-boss-${lv}-${Date.now()}-${randInt(1000, 9999)}`,
                key: `boss:${a}${op1}${b}${op2}${c}`,
                text: prompt,
                prompt,
                promptSpeak: `${readZh(a)}${speakOp(op1)}${readZh(b)}${speakOp(op2)}${readZh(c)}等于几`,
                answer: String(ans),
                answerValue: ans,
                a, b, c, op: op1, op2, ans, level: lv,
                skill: 'mixed',
                boss: true,
                hint: 'Boss 题有两个运算，先乘除、后加减',
                explain: steps.join('；'),
                steps,
                choices: buildNumericChoices(ans, { op: op2, a, b: c })
            };
        }

        /** 三级：一位小数与负数，范围控制在小学高年级/初中口算难度 */
        function makeLevel4(lv, opts) {
            if (opts && opts.boss) return makeBossArithmetic(lv);
            const op = pick(['+', '−', '×', '÷']);
            const withDecimal = Math.random() < 0.7;
            // 只给一个操作数加负号，避免两个符号同时变化造成额外负担
            const allowNegative = (op === '+' || op === '−')
                ? Math.random() < 0.45
                : Math.random() < 0.2;
            const oneDecimal = (max) => round2(randInt(1, max) + randInt(1, 9) / 10);
            let a, b, ans;
            if (op === '+' || op === '−') {
                // 100 以内、最多一位小数；不做四位数/两位小数心算
                a = withDecimal ? oneDecimal(99) : randInt(1, 99);
                b = withDecimal ? oneDecimal(99) : randInt(1, 99);
                if (allowNegative && Math.random() < 0.5) a = -a;
                if (allowNegative && Math.random() < 0.5) b = -b;
                ans = op === '+' ? round2(a + b) : round2(a - b);
            } else if (op === '×') {
                // 20 以内一位小数 × 一位整数：例如 12.5 × 4，可拆成整数部分和半/小数部分
                a = withDecimal ? oneDecimal(20) : randInt(2, 20);
                b = randInt(2, 9);
                if (allowNegative) a = -a;
                ans = round2(a * b);
            } else {
                // 除数 2–9，商为一位小数（0.5–5.0）或整数，保证能整除
                b = randInt(2, 9);
                const q = withDecimal ? round2(randInt(5, 50) / 10) : randInt(2, 9);
                a = round2(b * q);
                if (allowNegative) a = -a;
                ans = round2(a / b);
            }
            const prompt = `${fmt(a)} ${op} ${fmt(b)} = ?`;
            const decimal = String(fmt(ans)).includes('.');
            return {
                id: `math-${lv}-${Date.now()}-${randInt(1000, 9999)}`,
                key: `num4:${fmt(a)}${op}${fmt(b)}`,
                text: prompt,
                prompt,
                promptSpeak: `${readZh(fmt(a))}${speakOp(op)}${readZh(fmt(b))}等于几`,
                answer: fmt(ans),
                answerValue: ans,
                a, b, op, ans, level: lv,
                skill: ({ '+': 'add', '−': 'sub', '×': 'mul', '÷': 'div' })[op],
                hint: allowNegative
                    ? ((op === '+' || op === '−')
                        ? '先定符号，再算绝对值；减去负数等于加上正数。'
                        : `先定符号，再把绝对值${op === '×' ? '相乘' : '相除'}。`)
                    : (decimal ? '先按整数算，再点上小数点，最后检查小数位数。' : '先估一估结果大概是多少。'),
                explain: `${fmt(a)} ${op} ${fmt(b)} = ${fmt(ans)}`,
                choices: buildNumericChoices(ans, {
                    op, a, b, negative: allowNegative, decimal
                })
            };
        }

        /** 五级：分数加减 / 百分数 */
        function makeFractionQuestion(lv, opts) {
            if (Math.random() < 0.18 && !(opts && opts.boss) && !(opts && opts.form === 'pizza')) {
                return makePercent(lv);
            }
            return makeFraction(lv, opts);
        }

        function fractionHTML(n, d) {
            return `<span class="math-frac"><span>${n}</span><span>${d}</span></span>`;
        }
        function fractionPromptHTML(n1, d1, op, n2, d2) {
            return `${fractionHTML(n1, d1)} <span class="math-op">${op}</span> ${fractionHTML(n2, d2)} <span class="math-op">=</span> <b>?</b>`;
        }

        // 分数题只使用小分母与好通分的组合：同分母，或一个分母是另一个的倍数
        const FRACTION_DENOMS = [3, 4, 5, 6, 8, 10, 12];
        const FRACTION_RELATED_PAIRS = [
            [2, 4], [2, 6], [2, 8], [2, 10], [2, 12],
            [3, 6], [3, 9], [3, 12],
            [4, 8], [4, 12],
            [5, 10],
            [6, 12],
            [2, 3], [3, 4]
        ];

        function makeFraction(lv, opts) {
            const boss = !!(opts && opts.boss);
            let n1, d1, n2, d2, n3, d3, op;
            let num, den;
            let guard = 0;

            if (boss) {
                // Boss 固定同分母三分数相加，结果小于 1：不做三分母大通分
                d1 = d2 = d3 = pick([4, 5, 6, 8]);
                while (guard++ < 80) {
                    n1 = randInt(1, d1 - 1);
                    n2 = randInt(1, d1 - 1);
                    n3 = randInt(1, d1 - 1);
                    num = n1 + n2 + n3;
                    den = d1;
                    if (num > 0 && num < den) break;
                }
                op = '+';
            } else {
                const sameDen = Math.random() < 0.55;
                if (sameDen) {
                    d1 = d2 = pick(FRACTION_DENOMS);
                } else {
                    const pair = pick(FRACTION_RELATED_PAIRS);
                    d1 = pair[0];
                    d2 = pair[1];
                }
                while (guard++ < 80) {
                    n1 = randInt(1, d1 - 1);
                    n2 = randInt(1, d2 - 1);
                    op = Math.random() < 0.55 ? '+' : '−';
                    num = op === '+' ? n1 * d2 + n2 * d1 : n1 * d2 - n2 * d1;
                    den = d1 * d2;
                    if (num <= 0) continue;
                    if (num >= den) continue;
                    break;
                }
            }

            const [sn, sd] = simplify(num, den);
            const sameDen = d1 === d2;
            const displayOp = op;
            const prompt = boss
                ? `${n1}/${d1} + ${n2}/${d2} + ${n3}/${d3} = ?`
                : `${n1}/${d1} ${op} ${n2}/${d2} = ?`;
            const promptHTML = boss
                ? `${fractionHTML(n1, d1)} <span class="math-op">+</span> ${fractionHTML(n2, d2)} <span class="math-op">+</span> ${fractionHTML(n3, d3)} <span class="math-op">=</span> <b>?</b>`
                : fractionPromptHTML(n1, d1, op, n2, d2);
            const choices = [];
            const seen = new Set();
            const add = (n, d, tag) => {
                if (n <= 0 || d <= 0) return;
                const [a, b] = simplify(n, d);
                const text = fracStr(a, b);
                if (seen.has(text)) return;
                seen.add(text);
                choices.push({ text, frac: [a, b], value: a / b, errorTag: tag });
            };
            add(sn, sd, '');
            add(num, den, '忘记约分');
            if (boss) {
                add(n1 + n2, d1, '漏加一个分数');
                add(num + 1, den, '分子算错');
            } else {
                add(n1 + n2, d1 + d2, '分母也相加了');
                add(n1 + n2, Math.max(d1, d2), '只把分子相加');
            }
            add(sn + 1, sd, '分子算错');
            add(sn, sd + 1, '分母算错');
            add(n1 * n2, d1 * d2, '分子分母交叉相乘');
            const picked = choices.slice(0, 4);
            while (picked.length < 4) {
                const n = sn + randInt(1, 3), d = sd + randInt(0, 2) + 1;
                const [a, b] = simplify(n, d);
                const text = fracStr(a, b);
                if (!picked.some(c => c.text === text)) {
                    picked.push({ text, frac: [a, b], value: a / b, errorTag: '估算偏差' });
                }
            }
            shuffle(picked);
            const steps = boss
                ? [`三个分数分母相同，分子相加：${n1} + ${n2} + ${n3} = ${num}`, `得到 ${fracStr(num, den)}，约分后是 ${fracStr(sn, sd)}`]
                : (sameDen
                    ? [`分母相同，分子${op === '+' ? '相加' : '相减'}：${n1} ${op} ${n2} = ${num}`, `得到 ${fracStr(num, den)}，约分后是 ${fracStr(sn, sd)}`]
                    : [`通分：${n1}/${d1} = ${n1 * d2}/${d1 * d2}，${n2}/${d2} = ${n2 * d1}/${d1 * d2}`, `分子${op === '+' ? '相加' : '相减'}得 ${num}/${den}，约分后是 ${fracStr(sn, sd)}`]);
            return {
                id: `math-frac-${lv}-${Date.now()}-${randInt(1000, 9999)}`,
                key: `frac:${prompt}`,
                text: prompt,
                prompt,
                promptHTML,
                promptSpeak: boss
                    ? `${readFraction(n1, d1)}加${readFraction(n2, d2)}加${readFraction(n3, d3)}等于几`
                    : `${readFraction(n1, d1)}${op === '+' ? '加' : '减'}${readFraction(n2, d2)}等于几`,
                form: (opts && opts.form) || 'choice',
                answer: fracStr(sn, sd),
                answerFrac: [sn, sd],
                answerValue: sn / sd,
                n1, d1, n2, d2, n3, d3, op: displayOp,
                level: lv,
                skill: boss ? 'frac-mixed' : (op === '+' ? 'frac-add' : 'frac-sub'),
                boss,
                hint: boss
                    ? '三个分数分母相同，只把分子相加，最后别忘了约分'
                    : (sameDen
                        ? '分母相同，只把分子相加减，分母不变'
                        : '分母不同，先化成同分母再加减，最后别忘了约分'),
                explain: `${prompt.replace(' = ?', '')} = ${fracStr(sn, sd)}（${steps.join('；')}）`,
                steps,
                choices: picked
            };
        }

        function makePercent(lv) {
            const p = pick([10, 20, 25, 50, 75, 100]);
            const base = pick([40, 60, 80, 100, 120, 200]);
            const ans = round2(base * p / 100);
            const prompt = `${base} 的 ${p}% = ?`;
            return {
                id: `math-pct-${lv}-${Date.now()}-${randInt(1000, 9999)}`,
                key: `pct:${base}:${p}`,
                text: prompt,
                prompt,
                promptSpeak: `${readZh(base)}的${readPercent(p)}等于几`,
                answer: fmt(ans),
                answerValue: ans,
                level: lv,
                skill: 'percent',
                hint: '百分数就是“每一百份取几份”，先化成小数或分数再算',
                explain: `${base} × ${p}/100 = ${fmt(ans)}`,
                choices: buildNumericChoices(ans, { op: '×', a: base, b: p })
            };
        }

        /**
         * 生成题目池（按顺序使用，数学局不洗牌）
         * 每 7 题安排 1 道 Boss；2–3 级每 5 题安排 1 道算式拼图。
         * @param {number} level 1–5；0 表示随机级
         * @param {number} totalLevels 可用级数
         * @param {number} count 题量
         */
        function buildPool(level, totalLevels, count) {
            const maxLv = Math.max(1, Math.min(MAX_LEVEL, Number(totalLevels) || MAX_LEVEL));
            const n = Math.max(1, Number(count) || 24);
            const out = [];
            const seen = new Set();
            let guard = 0;
            while (out.length < n && guard++ < n * 50) {
                const lv = (Number(level) === 0)
                    ? randInt(1, maxLv)
                    : clamp(Number(level) || 1, 1, maxLv);
                const idx = out.length;
                const opts = {};
                if (idx > 0 && idx % 7 === 6) opts.boss = true;
                else if (lv >= 2 && lv <= 4 && idx % 5 === 2) opts.form = 'puzzle';
                else if (lv === 5 && idx % 4 === 3) opts.form = 'pizza';
                else if (lv <= 4 && idx % 6 === 4) opts.form = 'balance';
                const q = makeQuestion(lv, opts);
                if (seen.has(q.text)) continue;
                seen.add(q.text);
                out.push(q);
            }
            // 保证前 10 题里至少有一道 Boss
            if (out.length > 6 && !out.slice(0, 10).some(q => q.boss)) {
                const lv = Number(level) === 0 ? randInt(1, maxLv) : clamp(Number(level) || 1, 1, maxLv);
                const boss = makeQuestion(lv, { boss: true });
                if (!seen.has(boss.text)) out[6] = boss;
            }
            return out;
        }

        function makeQuestion(level, opts) {
            const lv = clamp(Number(level) || 1, 1, MAX_LEVEL);
            if (opts && opts.form === 'balance') return makeBalance(lv);
            if (lv === 5) return makeFractionQuestion(lv, opts);
            if (lv === 4) return makeLevel4(lv, opts);
            return makeArithmetic(lv, opts);
        }

        // ================= 九九乘法表 =================
        const MUL_MAX = 9;

        /**
         * 九九乘法表难度分级：初 / 中 / 高（随机档由游戏层自动追加）。
         * 初级只用 1–5 的小口诀并且语音报答案（口诀本身即"二五一十"式的答案）；
         * 中 / 高 / 随机只报"二乘五等于几"，不揭晓得数，逼孩子自己想。
         */
        const MUL_LEVELS = [
            { level: 1, name: '初级', anchor: '1–5 口诀 · 语音报答案', maxFactor: 5, speakAnswer: true },
            { level: 2, name: '中级', anchor: '1–7 口诀 · 不报答案', maxFactor: 7, speakAnswer: false },
            { level: 3, name: '高级', anchor: '1–9 全表 · 不报答案', maxFactor: 9, speakAnswer: false }
        ];
        function mulLevels() { return MUL_LEVELS.map(l => ({ ...l })); }

        /**
         * 九九乘法口诀 —— 按 a ≤ b 排序，共 45 句。
         * 小学口语化：1×1 念"一一得一"，1×2 念"一二得二"，1×5 念"一五得五"，
         * 2×5 念"二五一十"（不是"二五得十"），7×8 念"七八五十六"等。
         */
        const MUL_KOUG = {
            '1,1': '一一得一',
            '1,2': '一二得二', '2,2': '二二得四',
            '1,3': '一三得三', '2,3': '二三得六', '3,3': '三三得九',
            '1,4': '一四得四', '2,4': '二四得八', '3,4': '三四十二', '4,4': '四四十六',
            '1,5': '一五得五', '2,5': '二五一十', '3,5': '三五十五', '4,5': '四五二十', '5,5': '五五二十五',
            '1,6': '一六得六', '2,6': '二六十二', '3,6': '三六十八', '4,6': '四六二十四', '5,6': '五六三十', '6,6': '六六三十六',
            '1,7': '一七得七', '2,7': '二七十四', '3,7': '三七二十一', '4,7': '四七二十八', '5,7': '五七三十五', '6,7': '六七四十二', '7,7': '七七四十九',
            '1,8': '一八得八', '2,8': '二八十六', '3,8': '三八二十四', '4,8': '四八三十二', '5,8': '五八四十', '6,8': '六八四十八', '7,8': '七八五十六', '8,8': '八八六十四',
            '1,9': '一九得九', '2,9': '二九十八', '3,9': '三九二十七', '4,9': '四九三十六', '5,9': '五九四十五', '6,9': '六九五十四', '7,9': '七九六十三', '8,9': '八九七十二', '9,9': '九九八十一'
        };

        function mulKougu(a, b) {
            const x = Math.min(a, b), y = Math.max(a, b);
            return MUL_KOUG[`${x},${y}`] || `${readZh(a)}乘${readZh(b)}`;
        }

        /**
         * 一道乘法口诀题。
         * @param {boolean} opts.speakAnswer 初级=true：语音报出口诀答案（"二五一十"）；
         *        中/高/随机=false：只读"二乘五等于几"，不揭晓得数。
         */
        function makeMulTableQuestion(a, b, opts) {
            const x = clamp(Number(a) || 1, 1, MUL_MAX);
            const y = clamp(Number(b) || 1, 1, MUL_MAX);
            const ans = x * y;
            const prompt = `${x} × ${y} = ?`;
            const speakAnswer = !!(opts && opts.speakAnswer);
            return {
                id: `math-mul-${x}x${y}-${Date.now()}-${randInt(1000, 9999)}`,
                key: `mul:${x}x${y}`,
                text: prompt,
                prompt,
                // 初级口语化口诀直接报答案（"二五一十"）；其它级只报题面不给答案
                promptSpeak: speakAnswer
                    ? mulKougu(x, y)
                    : speakExpression([readZh(x), speakOp('×'), readZh(y)]),
                answer: String(ans),
                answerValue: ans,
                a: x, b: y, op: '×', ans, level: 1,
                skill: 'mul',
                mulTable: true,
                speakAnswer,
                hint: '想一想对应的乘法口诀',
                explain: `${x} × ${y} = ${ans}`,
                choices: buildNumericChoices(ans, { op: '×', a: x, b: y })
            };
        }

        /**
         * 乘法口诀题池：初 1–5 / 中 1–7 / 高 1–9，从对应因数范围的口诀（a ≤ b）中洗牌抽取。
         * level=0（随机档）用全表 1–9 且不报答案。每局重新洗牌；题量超过口诀总数时循环复用。
         */
        function buildMulTablePool(count, level) {
            const n = Math.max(1, Number(count) || 15);
            const cfg = MUL_LEVELS.find(l => l.level === Number(level)) || null;
            const maxFactor = cfg ? cfg.maxFactor : MUL_MAX;
            const speakAnswer = !!(cfg && cfg.speakAnswer);
            const pairs = [];
            for (let a = 1; a <= maxFactor; a++) {
                for (let b = a; b <= maxFactor; b++) pairs.push([a, b]);
            }
            shuffle(pairs);
            const out = [];
            let idx = 0;
            while (out.length < n) {
                if (idx >= pairs.length) {
                    shuffle(pairs);
                    idx = 0;
                }
                const [a, b] = pairs[idx++];
                out.push(makeMulTableQuestion(a, b, { speakAnswer }));
            }
            return out;
        }

        /**
         * 错题星球题池：优先按到期时间排序，直接复用错题快照。
         * 旧版本错题没有 question 快照时跳过，不阻塞复习。
         */
        function buildReviewPool(reviewList, count) {
            const list = Array.isArray(reviewList) ? reviewList.slice() : [];
            list.sort((a, b) => (Number(a && a.dueAt) || 0) - (Number(b && b.dueAt) || 0));
            const out = [];
            const seen = new Set();
            for (const rec of list) {
                if (!rec || !rec.question) continue;
                const q = Object.assign({}, rec.question);
                if (seen.has(q.text)) continue;
                seen.add(q.text);
                q.review = true;
                q.reviewKey = rec.id || q.key || q.id;
                out.push(q);
                if (out.length >= Math.max(1, Number(count) || 24)) break;
            }
            return out;
        }

        /** 判题：分数交叉相乘，小数按容差，整数按值 */
        function isCorrect(question, choice) {
            if (!question || !choice) return false;
            if (question.answerFrac && choice.frac) {
                return choice.frac[0] * question.answerFrac[1] === question.answerFrac[0] * choice.frac[1];
            }
            if (question.answerValue != null) {
                const v = (choice.value != null) ? Number(choice.value) : Number(choice.text);
                if (Number.isFinite(v)) return Math.abs(v - Number(question.answerValue)) < 1e-9;
            }
            return String(choice.text).trim() === String(question.answer).trim();
        }

        exports.levels = levels;
        exports.maxForLevel = maxForLevel;
        exports.readZh = readZh;
        exports.readFraction = readFraction;
        exports.makeQuestion = makeQuestion;
        exports.buildPool = buildPool;
        exports.buildMulTablePool = buildMulTablePool;
        exports.mulLevels = mulLevels;
        exports.buildReviewPool = buildReviewPool;
        exports.isCorrect = isCorrect;
        exports.simplify = simplify;
        exports.fmt = fmt;
        exports.MAX_LEVEL = MAX_LEVEL;
    });
})();
