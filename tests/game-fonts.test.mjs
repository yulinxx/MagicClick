import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createGameActions } from './helpers-gameplay-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadGameFonts() {
    let registered;
    const actions = createGameActions();
    const App = {
        register(name, factory) { if (name === 'gameFonts') registered = factory; },
        get(name) { return name === 'gameActions' ? actions : null; }
    };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'game-fonts.js'), 'utf8'), {
        App, Math, JSON, Number, String, Array, Object, Promise, console,
        requestAnimationFrame(fn) { fn(); }
    });
    const api = {};
    registered(api, App);
    return api;
}

test('每局随机字体：预设本地字体池；随机选择；不绑定题目 / 音频 / 判定', () => {
    const fonts = loadGameFonts();
    assert.ok(fonts.GAME_FONTS.length >= 3 && fonts.GAME_FONTS.length <= 4);
    assert.equal(new Set(fonts.GAME_FONTS.map(f => f.id)).size, fonts.GAME_FONTS.length);
    for (const font of fonts.GAME_FONTS) {
        assert.ok(font.id && font.label && font.family);
    }
    assert.ok(fonts.GAME_FONTS.some(f => f.loadFamily === 'Andika'));
    assert.ok(fonts.GAME_FONTS.some(f => f.id === 'cjk-sans'));
    assert.ok(fonts.GAME_FONTS.some(f => f.id === 'cjk-kai'));

    const originalRandom = Math.random;
    try {
        for (let i = 0; i < fonts.GAME_FONTS.length; i++) {
            Math.random = () => i / fonts.GAME_FONTS.length;
            assert.equal(fonts.pickRandomGameFont().id, fonts.GAME_FONTS[i].id);
        }
    } finally {
        Math.random = originalRandom;
    }
});

test('字体文件 + licenses：仅保留 Andika 与说明文件', () => {
    const style = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    assert.ok(!style.includes('ZCOOL KuaiLe'));
    assert.ok(!style.includes('zcool-xiaowei'));
    assert.ok(!style.includes('zcool-qingke-huangyou'));
    assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'fonts', 'andika-regular-latin.woff2')));
    assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'fonts', 'OFL.txt')));
});

test('每局 hook：startGame 每局一次；换题不触发；字体加载只 reflow，不重新出题', () => {
    const game = fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf8');
    const gameFonts = fs.readFileSync(path.join(ROOT, 'js/game-fonts.js'), 'utf8');
    const gameFlowPath = path.join(ROOT, 'src/app/game/game-flow.ts');
    const gameFlowSrc = fs.existsSync(gameFlowPath) ? fs.readFileSync(gameFlowPath, 'utf8') : '';

    const startIdx = game.indexOf('exports.startGame = function');
    const pickIdx = game.indexOf('exports.pickNewTarget = function', startIdx >= 0 ? startIdx : 0);
    const skipIdx = game.indexOf('exports.skipCurrentTarget', pickIdx >= 0 ? pickIdx : 0);

    const startBody = startIdx >= 0 && pickIdx > startIdx ? game.slice(startIdx, pickIdx) : '';
    const pickBody = pickIdx >= 0 && skipIdx > pickIdx ? game.slice(pickIdx, skipIdx) : '';

    assert.ok(!pickBody.includes("App.get('gameFonts')?.applyRandomGameFont?.();"), 'applyRandomGameFont must not be called in pickNewTarget');

    const inGameFlow = /applyRandomGameFont\?\.\(\)/.test(gameFlowSrc) || gameFlowSrc.includes("applyRandomGameFont");
    const inStartJs = /applyRandomGameFont\?\.\(\)/.test(startBody) || startBody.includes("applyRandomGameFont");
    assert.ok(inGameFlow || inStartJs, 'applyRandomGameFont should be called from start flow (game-flow.ts or game.js startGame body)');

    assert.ok(gameFonts.includes('Promise.allSettled([loaded, ready])'));
    assert.ok(gameFonts.includes('function relayout()'));
    assert.ok(gameFonts.includes("actions.run('reflowFontMetrics');"));
    assert.ok(!gameFonts.includes("App.get('game')?.updateTargetDisplay?.();"));
    assert.ok(gameFonts.includes('const fonts = document.fonts;'));
    assert.ok(gameFonts.includes('fonts.load'));
    assert.ok(gameFonts.includes('fonts.ready'));

    const reflow = game.slice(game.indexOf('exports.reflowFontMetrics'), game.indexOf('exports.refreshAuxLabels'));
    assert.ok(reflow.includes('fitTargetText(targetEl);'));
    assert.ok(!reflow.includes('pickNewTarget'));
    assert.ok(!reflow.includes('updateTargetDisplay'));
    assert.ok(!reflow.includes('renderPairWordSuccess'));
});

test('场景皮肤不能覆盖每局 `--game-font-family`', () => {
    const skins = fs.readFileSync(path.join(ROOT, 'style-skins.css'), 'utf8');
    const base = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    assert.ok(base.includes('font-family: var(--game-font-family);'));
    assert.ok(skins.includes('font-family: var(--game-font-family,'));
    assert.ok(!skins.includes("font-family: 'Songti SC', 'STSong', 'Noto Serif CJK SC', 'Noto Serif SC', 'SimSun', serif;"));
    assert.ok(!skins.includes("font-family: 'Songti SC', 'STSong', 'SimSun', serif;"));
    assert.ok(!base.includes(".skin-pixel .target-text { font-family: 'Courier New', monospace;"));
});
