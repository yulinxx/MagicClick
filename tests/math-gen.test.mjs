import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadMathGen() {
    const reg = {};
    const App = {
        register(name, factory) { reg[name] = factory; },
        get() { return {}; }
    };
    const win = {};
    const src = fs.readFileSync(path.join(ROOT, 'js', 'math-gen.js'), 'utf-8');
    new Function('App', 'window', src)(App, win);
    const exportsObj = {};
    reg.mathGen(exportsObj, App);
    return exportsObj;
}

test('数学题：5 级与学数字等级范围对齐', () => {
    const gen = loadMathGen();
    const levels = gen.levels();
    assert.equal(levels.length, 5);
    assert.deepEqual(levels.map(l => l.level), [1, 2, 3, 4, 5]);
    assert.deepEqual(levels.map(l => l.max), [9, 100, 1000, 100000, 1]);
});

test('数学题：1–4 级加减乘除结果正确、选项唯一且包含答案', () => {
    const gen = loadMathGen();
    const ops = new Set();
    for (let level = 1; level <= 4; level++) {
        for (let i = 0; i < 120; i++) {
            const q = gen.makeQuestion(level);
            if (q.form === 'puzzle') continue;
            assert.ok(q.answerValue != null, '数值题必须有 answerValue');
            assert.equal(q.choices.length, 4);
            assert.equal(new Set(q.choices.map(c => c.text)).size, 4, '选项不能重复');
            assert.ok(q.choices.some(c => gen.isCorrect(q, c)), '必须包含正确答案');
            assert.ok(q.prompt.includes('?'));
            assert.equal(typeof q.hint, 'string');
            ops.add(q.op);
            if (level <= 3) {
                q.choices.forEach(c => assert.match(c.text, /^-?\d+(\.\d+)?$/));
            }
        }
    }
    assert.deepEqual([...ops].sort(), ['+', '×', '÷', '−'].sort());
});

test('数学题：算式拼图用给出的 token 能算出目标', () => {
    const gen = loadMathGen();
    let found = 0;
    for (let i = 0; i < 300 && found < 20; i++) {
        const q = gen.makeQuestion(2 + (i % 2), { form: 'puzzle' });
        assert.equal(q.form, 'puzzle');
        assert.ok(Array.isArray(q.tokens) && q.tokens.length === 3);
        assert.ok(q.tokens.includes(q.op));
        let value;
        if (q.op === '+') value = q.a + q.b;
        else if (q.op === '−') value = q.a - q.b;
        else if (q.op === '×') value = q.a * q.b;
        else value = q.a / q.b;
        assert.equal(value, q.target);
        assert.equal(q.target, q.ans);
        found++;
    }
    assert.ok(found >= 20);
});

test('数学题：Boss 是两运算多步题，前 10 题必有一道', () => {
    const gen = loadMathGen();
    for (let level = 1; level <= 4; level++) {
        const boss = gen.makeQuestion(level, { boss: true });
        assert.equal(boss.boss, true);
        assert.ok(Array.isArray(boss.steps) && boss.steps.length >= 2);
        assert.ok(boss.prompt.split(' ').length >= 7, 'Boss 题面应包含两个运算符');
    }
    const pool = gen.buildPool(2, 5, 24);
    assert.ok(pool.slice(0, 10).some(q => q.boss), '前 10 题必须包含 Boss');
    assert.equal(new Set(pool.map(q => q.text)).size, pool.length);
});

test('数学题：分数加减答案正确、约分且选项唯一', () => {
    const gen = loadMathGen();
    for (let i = 0; i < 200; i++) {
        const q = gen.makeQuestion(5);
        if (q.skill === 'percent') {
            assert.ok(q.answerValue > 0);
            assert.equal(q.choices.length, 4);
            continue;
        }
        assert.ok(q.answerFrac, '分数题必须有 answerFrac');
        const [n, d] = q.answerFrac;
        assert.ok(n > 0 && d > 0);
        assert.equal(gen.simplify(n, d)[0], n);
        assert.equal(gen.simplify(n, d)[1], d);
        assert.equal(q.choices.length, 4);
        assert.equal(new Set(q.choices.map(c => c.text)).size, 4);
        assert.ok(q.choices.some(c => gen.isCorrect(q, c)));
        assert.ok(q.prompt.includes('/'));
    }
});

test('数学题：第 5 级题池包含分饼实验室题', () => {
    const gen = loadMathGen();
    const pool = gen.buildPool(5, 5, 24);
    assert.ok(pool.slice(0, 10).some(q => q.form === 'pizza'), '前 10 题应包含 pizza');
    const pizza = pool.find(q => q.form === 'pizza');
    assert.ok(pizza.choices.every(c => c.frac), '分饼题选项必须是分数');
});

test('数学题：天平缺数题可还原并出现在题池', () => {
    const gen = loadMathGen();
    for (let level = 1; level <= 4; level++) {
        const q = gen.makeQuestion(level, { form: 'balance' });
        assert.equal(q.form, 'balance');
        assert.equal(q.skill, 'balance');
        assert.ok(q.balance && q.balance.left.includes('?'));
        assert.equal(q.choices.length, 4);
        assert.ok(q.choices.some(c => gen.isCorrect(q, c)));
    }
    const pool = gen.buildPool(2, 5, 24);
    assert.ok(pool.slice(0, 10).some(q => q.form === 'balance'), '前 10 题应包含天平题');
});

test('数学题：错题星球复用原题快照', () => {
    const gen = loadMathGen();
    const q = gen.makeQuestion(5);
    const list = [
        { id: q.key, dueAt: 1, question: q },
        { id: 'later', dueAt: 2, question: Object.assign({}, q, { id: 'later', key: 'later', text: q.text + ' ' }) }
    ];
    const pool = gen.buildReviewPool(list, 10);
    assert.equal(pool.length, 2);
    assert.equal(pool[0].review, true);
    assert.equal(pool[0].reviewKey, q.key);
    assert.equal(pool[0].text, q.text);
});

test('数学题：中文读法覆盖负数、小数、分数', () => {
    const gen = loadMathGen();
    assert.equal(gen.readZh(0), '零');
    assert.equal(gen.readZh(9), '九');
    assert.equal(gen.readZh(10), '十');
    assert.equal(gen.readZh(15), '十五');
    assert.equal(gen.readZh(105), '一百零五');
    assert.equal(gen.readZh(1000), '一千');
    assert.equal(gen.readZh(100000), '十万');
    assert.equal(gen.readZh(-12.5), '负十二点五');
    assert.equal(gen.readZh('3/4'), '四分之三');
});

test('数学题：随机级在 5 级内混题且题面不重复', () => {
    const gen = loadMathGen();
    const pool = gen.buildPool(0, 5, 40);
    assert.equal(pool.length, 40);
    assert.equal(new Set(pool.map(q => q.text)).size, 40);
    pool.forEach(q => assert.ok(q.level >= 1 && q.level <= 5));
});

test('数学题：九九乘法表随机抽题、1–9 口诀且选项唯一', () => {
    const gen = loadMathGen();
    const pool = gen.buildMulTablePool(24);
    assert.equal(pool.length, 24);
    assert.equal(new Set(pool.map(q => q.text)).size, 24, '同一局不应出现重复口诀');
    pool.forEach(q => {
        assert.equal(q.mulTable, true);
        assert.equal(q.op, '×');
        assert.equal(q.skill, 'mul');
        assert.ok(q.a >= 1 && q.a <= 9, '第一个因数在 1–9');
        assert.ok(q.b >= 1 && q.b <= 9, '第二个因数在 1–9');
        assert.ok(q.a <= q.b, '按九九乘法表取 a ≤ b');
        assert.equal(q.answerValue, q.a * q.b);
        assert.equal(q.choices.length, 4);
        assert.equal(new Set(q.choices.map(c => c.text)).size, 4, '选项不能重复');
        assert.ok(q.choices.some(c => gen.isCorrect(q, c)), '必须包含正确答案');
        assert.ok(!q.promptSpeak.includes(String(q.answer)), '朗读只报题面，不能报出答案');
    });

    // 每次练习重新洗牌抽题
    const first = new Set(pool.map(q => q.text));
    let reshuffled = false;
    for (let i = 0; i < 5 && !reshuffled; i++) {
        reshuffled = gen.buildMulTablePool(24).some(q => !first.has(q.text));
    }
    assert.ok(reshuffled, '每次进入应重新随机抽取口诀');

    // 题量高于 45 条口诀时仍能继续生成
    assert.equal(gen.buildMulTablePool(50).length, 50);
});

test('数学题：乘法初/中/高分级，因数范围递增，仅初级语音报答案', () => {
    const gen = loadMathGen();
    const levels = gen.mulLevels();
    assert.deepEqual(levels.map(l => l.level), [1, 2, 3]);
    assert.deepEqual(levels.map(l => l.name), ['初级', '中级', '高级']);
    assert.deepEqual(levels.map(l => l.maxFactor), [5, 7, 9]);
    assert.deepEqual(levels.map(l => l.speakAnswer), [true, false, false]);

    // 每档的因数不超出本级上限
    for (const lv of levels) {
        const pool = gen.buildMulTablePool(20, lv.level);
        assert.equal(pool.length, 20);
        pool.forEach(q => {
            assert.ok(q.a >= 1 && q.a <= lv.maxFactor, `初级以外的因数不越级: ${q.a}`);
            assert.ok(q.b >= 1 && q.b <= lv.maxFactor, `因数不越级: ${q.b}`);
            assert.equal(q.speakAnswer, lv.speakAnswer);
            if (lv.speakAnswer) {
                // 初级：口诀式报出答案（含"得/十/二十"等答案字眼）
                assert.ok(/[得十百]/.test(q.promptSpeak), `初级口诀应报答案: ${q.promptSpeak}`);
            } else {
                // 中/高：只读"二 乘 五"，不含答案数字或结果字眼
                assert.ok(!q.promptSpeak.includes(String(q.answer)), `不应报答案: ${q.promptSpeak}`);
                assert.ok(!/[得]/.test(q.promptSpeak), `口诀答案字眼不应出现: ${q.promptSpeak}`);
            }
        });
    }

    // 随机档（level=0）：全表 1–9 且不报答案
    const randomPool = gen.buildMulTablePool(20, 0);
    randomPool.forEach(q => {
        assert.ok(q.a <= 9 && q.b <= 9);
        assert.equal(q.speakAnswer, false);
        assert.ok(!q.promptSpeak.includes(String(q.answer)));
    });
});

test('数学题：小数与分数控制在小学/初中口算范围', () => {
    const gen = loadMathGen();
    const gcd = (a, b) => {
        let x = Math.abs(a), y = Math.abs(b);
        while (y) { const t = x % y; x = y; y = t; }
        return x || 1;
    };
    const lcm = (a, b) => Math.abs(a * b) / gcd(a, b);
    const decimals = (n) => {
        const s = String(Math.abs(Number(n)));
        return s.includes('.') ? s.split('.')[1].length : 0;
    };

    // 4 级：最多一位小数；乘法只到“20 以内 × 一位整数”，除法商不超过 9
    for (let i = 0; i < 300; i++) {
        const q = gen.makeQuestion(4);
        assert.ok(decimals(q.a) <= 1 && decimals(q.b) <= 1 && decimals(q.ans) <= 1,
            `小数位数受控: ${q.prompt}`);
        if (q.op === '×') {
            assert.ok(Math.abs(q.a) <= 20.9, `乘法不出现大数: ${q.prompt}`);
            assert.ok(q.b >= 2 && q.b <= 9);
        } else if (q.op === '÷') {
            assert.ok(q.b >= 2 && q.b <= 9);
            assert.ok(Math.abs(q.ans) <= 9, `除法商受控: ${q.prompt}`);
        } else {
            assert.ok(Math.abs(q.a) <= 99.9 && Math.abs(q.b) <= 99.9,
                `加减法在 100 以内: ${q.prompt}`);
        }
    }

    // 天平题即使 4 级也只做整数四则，不叠加负数/多位小数
    for (let i = 0; i < 50; i++) {
        const q = gen.makeQuestion(4, { form: 'balance' });
        assert.match(q.answer, /^-?\d+$/, `天平答案为整数: ${q.prompt}`);
    }

    // 5 级分数：真分数结果，分母只使用小分母或好通分组合
    for (let i = 0; i < 300; i++) {
        const q = gen.makeQuestion(5);
        if (!q.answerFrac) continue;
        assert.ok(q.answerFrac[0] > 0 && q.answerFrac[0] < q.answerFrac[1], `结果为真分数: ${q.prompt}`);
        const dens = [q.d1, q.d2, q.d3].filter(Boolean);
        dens.forEach(d => assert.ok([2, 3, 4, 5, 6, 8, 9, 10, 12].includes(d), `分母在常见范围: ${q.prompt}`));
        if (q.d3) assert.equal(q.d3, q.d1, 'Boss 使用同分母，避免三分母通分');
        assert.ok(lcm(q.d1, q.d2) <= 12, `通分公倍数不超过 12: ${q.prompt}`);
    }
});
