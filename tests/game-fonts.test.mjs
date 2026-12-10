import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadGameFonts() {
    let registered;
    const App = {
        register(name, factory) { if (name === 'gameFonts') registered = factory; },
        get() { return null; }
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
    assert.ok(fonts.GAME_FONTS.length >= 4);
    assert.equal(new Set(fonts.GAME_FONTS.map(f => f.id)).size, fonts.GAME_FONTS.length);
    for (const font of fonts.GAME_FONTS) {
        assert.ok(font.id && font.label && font.family && font.loadFamily);
        assert.ok(font.family.includes(font.loadFamily));
    }
    assert.ok(fonts.GAME_FONTS.some(f => f.loadFamily === 'Andika'));
    assert.ok(fonts.GAME_FONTS.some(f => f.loadFamily === 'ZCOOL KuaiLe'));
    assert.ok(fonts.GAME_FONTS.some(f => f.loadFamily === 'ZCOOL XiaoWei'));
    assert.ok(fonts.GAME_FONTS.some(f => f.loadFamily === 'ZCOOL QingKe HuangYou'));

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

test('字体文件 + licenses 已随项目 / 发布物保留', () => {
    const style = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
    const kuaiLe = path.join(ROOT, 'assets', 'fonts', 'ZCOOLKuaiLe-Regular.woff2');
    assert.ok(fs.existsSync(kuaiLe));
    assert.ok(fs.statSync(kuaiLe).size > 800);
    assert.ok(style.includes("url('assets/fonts/ZCOOLKuaiLe-Regular.woff2')"));

    assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'fonts', 'zcool-xiaowei.css')));
    assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'fonts', 'zcool-qingke-huangyou.css')));
    assert.ok(!style.includes("@import 'assets/fonts/zcool-xiaowei.css';"));
    assert.ok(!style.includes("@import 'assets/fonts/zcool-qingke-huangyou.css';"));
    const gameFontsSrc = fs.readFileSync(path.join(ROOT, 'js', 'game-fonts.js'), 'utf8');
    assert.ok(gameFontsSrc.includes("import('../assets/fonts/zcool-xiaowei.css')"));
    assert.ok(gameFontsSrc.includes("import('../assets/fonts/zcool-qingke-huangyou.css')"));

    for (const cssFile of ['zcool-xiaowei.css', 'zcool-qingke-huangyou.css']) {
        const generated = fs.readFileSync(path.join(ROOT, 'assets', 'fonts', cssFile), 'utf8');
        const sources = [...generated.matchAll(/url\(([^)]+\.woff2)\)/g)].map(m => m[1].replace(/['"]/g, ''));
        assert.ok(sources.length > 0);
        for (const source of sources) {
            assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'fonts', source)), `${cssFile}: ${source}`);
        }
        assert.ok(generated.includes('unicode-range:'));
    }

    const rootFont = path.join(ROOT, 'assets', 'fonts', 'OFL.txt');
    assert.ok(fs.existsSync(rootFont));
    for (const name of ['ZCOOLKuaiLe-OFL.txt', 'ZCOOLXiaoWei-OFL.txt', 'ZCOOLQingKeHuangYou-OFL.txt']) {
        const license = path.join(ROOT, 'assets', 'fonts', 'licenses', name);
        assert.ok(fs.existsSync(license), name);
        assert.ok(fs.readFileSync(license, 'utf8').includes('SIL OPEN FONT LICENSE'));
    }

    const vite = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    assert.ok(vite.includes("cpSync(path.join(FONTS_DIR, 'OFL.txt')"));
    assert.ok(vite.includes("cpSync(path.join(FONTS_DIR, 'licenses')"));
});

test('每局 hook：startGame 每局一次；换题不触发；字体加载只 reflow，不重新出题', () => {
    const game = fs.readFileSync(path.join(ROOT, 'js/game.js'), 'utf8');
    const gameFonts = fs.readFileSync(path.join(ROOT, 'js/game-fonts.js'), 'utf8');
    const startGame = game.slice(game.indexOf('exports.startGame = function'), game.indexOf('exports.skipCurrentTarget'));
    const pickNewTarget = game.slice(game.indexOf('exports.pickNewTarget'), game.indexOf('exports.skipCurrentTarget'));

    assert.ok(startGame.includes('App.get(\'gameFonts\')?.applyRandomGameFont?.();'));
    assert.ok(!pickNewTarget.includes('applyRandomGameFont'));
    assert.equal((startGame.match(/applyRandomGameFont/g) || []).length, 1);

    assert.ok(gameFonts.includes('Promise.allSettled([loaded, ready])'));
    assert.ok(gameFonts.includes('function relayout()'));
    assert.ok(gameFonts.includes("App.get('game')?.reflowFontMetrics?.();"));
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
