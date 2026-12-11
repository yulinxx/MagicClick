import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadRender() {
    const modules = {};
    const factories = {};
    globalThis.window = globalThis.window || globalThis;
    const App = {
        register(name, factory) { factories[name] = factory; },
        get(name) { if (!modules[name] && factories[name]) { modules[name] = {}; factories[name](modules[name], App); } return modules[name]; }
    };
    globalThis.App = App;
    // eslint-disable-next-line no-eval
    eval(fs.readFileSync(path.join(ROOT, 'js/render.js'), 'utf-8'));
    return App.get('render');
}

test('render.chineseMeaning: 取中文释义，不拿英文 meaning 冒充', () => {
    const render = loadRender();
    assert.equal(render.chineseMeaning({ meaningZh: '阿姨；姑母；舅母', meaning: 'aunt' }), '阿姨；姑母；舅母');
    assert.equal(render.chineseMeaning({ meaningCn: '朋友；伙伴' }), '朋友；伙伴');
    assert.equal(render.chineseMeaning({ zh: '老师；教师' }), '老师；教师');
    assert.equal(render.chineseMeaning({ meaning: 'friend' }), '');
    assert.equal(render.chineseMeaning({ meaning: '中文释义' }), '中文释义');
});

test('拼词语成功：完整词 `kind=word` + 中文意思 `.sentence-zh` + `meaningZh`', () => {
    const game = fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf-8');
    const announce = game.slice(game.indexOf('function announcePairWord'), game.indexOf('/** 飞行物点击入口', game.indexOf('function announcePairWord')));
    assert.ok(announce.includes("kind: 'word'") && announce.includes("gender: 'male'"), '拼词语答对后应以男声再报完整词');
    assert.ok(announce.includes('renderPairWordSuccess(String(wordText), state.get(\'currentTarget\') || {})'));
    const renderSuccess = game.slice(game.indexOf('function renderPairWordSuccess'), game.indexOf('function announcePairWord'));
    assert.ok(renderSuccess.includes("className = 'sentence-zh sentence-zh-break pair-word-meaning'"));
    assert.ok(renderSuccess.includes('render.chineseMeaning(item || {})'));
});

test('中文拼词语本地录音：发布版男女双音色，清单 v2 完整', () => {
    const base = path.join(ROOT, 'assets/audio/zh-word-pairs');
    const manifest = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf-8'));
    assert.equal(manifest.schema, 'v2', '应为 v2 清单');
    assert.ok(Object.keys(manifest.words).length > 0, 'zh-word-pairs 应有音频条目');
    assert.ok(manifest.voices && manifest.voices.female, '应保留 female 音色声明');
    assert.ok(manifest.voices && manifest.voices.male, '应保留 male 音色声明');
    assert.ok(fs.existsSync(path.join(base, 'female')), '应有 female 目录');
    assert.ok(fs.existsSync(path.join(base, 'male')), '应有 male 目录');
    const entry = manifest.words['阿姨'];
    assert.ok(entry && entry.female && entry.male, '阿姨 应有 female / male 两个文件');
    for (const rel of [entry.female, entry.male]) {
        const abs = path.join(base, rel);
        assert.ok(fs.existsSync(abs), '阿姨 录音缺失 ' + rel);
        assert.ok(fs.statSync(abs).size > 800, '阿姨 录音过小 ' + rel);
    }
});
