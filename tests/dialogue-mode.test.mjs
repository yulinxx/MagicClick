// 英语「对话」主题必须解析成 dialogue 玩法，而不是回落到 find。
// 回归背景：9ca16125 把 modes.resolveMode 里的主动 App.get('dialogue') 改成反向注册后，
// dialogue 模块必须在 App.init 的 LOAD_ORDER 里被实例化，否则 _dialogueResolver 一直是 null：
// 首次进入「学英语 → 对话」会静默回落成动态找一找，泡泡上显示的全是中文场景名。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const loadOrder = (() => {
    const src = readFileSync(new URL('../js/app.ts', import.meta.url), 'utf8');
    const m = src.match(/LOAD_ORDER\s*=\s*\[([\s\S]*?)\]/);
    assert.ok(m, 'js/app.ts 应保留 LOAD_ORDER 定义');
    return [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map(x => x[1]);
})();

test('dialogue: LOAD_ORDER 在 modes 之后实例化 dialogue 与 staticModes（反向注册必须先于 resolveMode）', () => {
    for (const name of ['dialogue', 'staticModes']) {
        assert.ok(loadOrder.includes(name), `LOAD_ORDER 应包含 ${name}，否则 resolver 不会注册`);
    }
    const modesIdx = loadOrder.indexOf('modes');
    assert.ok(modesIdx >= 0, 'LOAD_ORDER 应包含 modes');
    assert.ok(loadOrder.indexOf('dialogue') > modesIdx, 'dialogue 必须排在 modes 之后（工厂末尾要 registerDialogueResolver）');
    assert.ok(loadOrder.indexOf('staticModes') > modesIdx, 'staticModes 必须排在 modes 之后（工厂末尾要 registerStaticResolver）');
});

test('dialogue: 实现方在工厂末尾反向注册，modes 侧保留对应槽位', () => {
    const dialogueSrc = readFileSync(new URL('../js/dialogue.js', import.meta.url), 'utf8');
    const modesSrc = readFileSync(new URL('../js/modes.js', import.meta.url), 'utf8');
    const staticSrc = readFileSync(new URL('../js/modes-static.js', import.meta.url), 'utf8');

    assert.match(dialogueSrc, /registerDialogueResolver\(/, 'dialogue.js 应反向注册 resolver');
    assert.match(staticSrc, /registerStaticResolver\(/, 'modes-static.js 应反向注册 resolver');
    assert.match(modesSrc, /exports\.registerDialogueResolver\s*=/, 'modes.js 应导出 registerDialogueResolver');
    assert.match(modesSrc, /exports\.registerStaticResolver\s*=/, 'modes.js 应导出 registerStaticResolver');
    // resolveMode 不得再主动 App.get('dialogue')，依赖方向保持实现方 → modes。
    const resolveModeBody = modesSrc.match(/function resolveMode\([\s\S]*?\n        \}/)?.[0] || '';
    assert.ok(resolveModeBody.length > 0, 'modes.js 应保留 resolveMode');
    assert.ok(!/App\.get\(['"]dialogue['"]\)/.test(resolveModeBody), 'resolveMode 不应主动 App.get(dialogue)');
});

test('dialogue: 未注册时不会静默回落 find（dialogue 主题在 resolveMode 里有专属分支）', () => {
    const modesSrc = readFileSync(new URL('../js/modes.js', import.meta.url), 'utf8');
    assert.match(modesSrc, /id === 'dialogue'/, 'resolveMode 应识别 dialogue 分支');
    const domainSrc = readFileSync(new URL('../src/domain/gameplay/resolve.ts', import.meta.url), 'utf8');
    assert.match(domainSrc, /isDialogueTopic[\s\S]*?playType === 'dialogue'/, '领域解析器应把 playType=playMode=dialogue 的主题判为 dialogue');
});
