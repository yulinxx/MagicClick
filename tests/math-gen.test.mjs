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

test('数学题：兜底级数与学数字前 3 级对齐', () => {
    const gen = loadMathGen();
    const levels = gen.levels();
    assert.equal(levels.length, 3);
    assert.deepEqual(levels.map(l => l.level), [1, 2, 3]);
    assert.deepEqual(levels.map(l => l.max), [9, 100, 1000]);
});

test('数学题：加减结果正确、选项唯一且包含答案', () => {
    const gen = loadMathGen();
    for (let level = 1; level <= 3; level++) {
        for (let i = 0; i < 80; i++) {
            const q = gen.makeQuestion(level);
            const expected = q.op === '+' ? q.a + q.b : q.a - q.b;
            assert.equal(q.ans, expected);
            assert.equal(q.answer, String(expected));
            assert.ok(q.ans >= 0 && q.ans <= gen.maxForLevel(level));
            assert.equal(q.choices.length, 4);
            assert.equal(new Set(q.choices.map(c => c.text)).size, 4, '选项不能重复');
            assert.ok(q.choices.some(c => c.text === q.answer), '必须包含正确答案');
            q.choices.forEach(c => assert.match(c.text, /^\d+$/));
            assert.equal(typeof q.hint, 'string');
            assert.ok(q.prompt.includes('?'));
            assert.ok(q.promptSpeak.includes(q.op === '+' ? '加' : '减'));
        }
    }
});

test('数学题：随机级只在前 3 级内混题，题面不重复', () => {
    const gen = loadMathGen();
    const pool = gen.buildPool(0, 3, 30);
    assert.equal(pool.length, 30);
    assert.equal(new Set(pool.map(q => q.text)).size, 30);
    pool.forEach(q => assert.ok(q.level >= 1 && q.level <= 3));
});

test('数学题：中文读法覆盖个位/十位/百位/千', () => {
    const gen = loadMathGen();
    assert.equal(gen.readZh(0), '零');
    assert.equal(gen.readZh(9), '九');
    assert.equal(gen.readZh(10), '十');
    assert.equal(gen.readZh(15), '十五');
    assert.equal(gen.readZh(105), '一百零五');
    assert.equal(gen.readZh(1000), '一千');
});
