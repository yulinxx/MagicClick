import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tokens = fs.readFileSync(path.join(ROOT, 'tokens.css'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const fairytale = fs.readFileSync(path.join(ROOT, 'style-fairytale.css'), 'utf8');

test('tokens.css 是设计令牌单一来源，并声明 @layer 顺序', () => {
    assert.match(tokens, /css-guardrail:\s*approved/);
    assert.match(tokens, /@layer\s+tokens,\s*base,\s*components,\s*skins,\s*utilities/);
    assert.match(tokens, /@layer\s+tokens\s*\{/);
    for (const name of ['--macaron-ink', '--macaron-pink', '--macaron-focus', '--ft-shadow-soft']) {
        assert.ok(tokens.includes(`${name}:`), `tokens.css 应定义 ${name}`);
    }
    assert.doesNotMatch(fairytale, /--macaron-ink:/, '旧皮肤表不再重复定义令牌');
    assert.ok(html.indexOf('href="tokens.css"') < html.indexOf('href="style.css"'), 'tokens 必须先于旧样式表加载');
});

test('tokens.css 只使用 class 选择器，不引入强制声明或 id 选择器', () => {
    assert.doesNotMatch(tokens, /!important/);
    assert.doesNotMatch(tokens, /^\s*#[A-Za-z]/m);
});
