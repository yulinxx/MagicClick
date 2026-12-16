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

test('dialogue: 独立 chunk 在进入对话题时加载，staticModes 仍在 modes 之后实例化', () => {
    assert.ok(!loadOrder.includes('dialogue'), 'dialogue 已拆成懒加载 chunk，不再进入首屏 LOAD_ORDER');
    assert.ok(loadOrder.includes('staticModes'), 'LOAD_ORDER 应包含 staticModes');
    const modesIdx = loadOrder.indexOf('modes');
    assert.ok(modesIdx >= 0, 'LOAD_ORDER 应包含 modes');
    assert.ok(loadOrder.indexOf('staticModes') > modesIdx, 'staticModes 必须排在 modes 之后（工厂末尾要 registerStaticResolver）');
    const lazy = readFileSync(new URL('../src/app/lazy-modules.ts', import.meta.url), 'utf8');
    assert.match(lazy, /ensureDialogue[\s\S]*import\('\.\.\/\.\.\/js\/dialogue\.js'\)/, '对话 chunk 由 ensureDialogue 加载');
    const game = readFileSync(new URL('../js/game.js', import.meta.url), 'utf8');
    assert.match(game, /wantsDialogue[\s\S]*?ensureDialogue\(\)/, '进入对话题前必须等待 chunk 就绪');
});

test('dialogue: 懒加载后必须实例化模块以触发反向注册（仅 import 不够）', () => {
    const lazy = readFileSync(new URL('../src/app/lazy-modules.ts', import.meta.url), 'utf8');
    // dialogue.js 是 IIFE 自注册：import() 只把 factory 放入 App.register，
    // 必须 App.get('dialogue') 触发工厂执行，末尾 registerDialogueResolver 才会生效。
    assert.match(lazy, /ensureDialogue[\s\S]*?instantiateDialogue/,
        'ensureDialogue 必须在 import 后实例化 dialogue 模块');
    assert.match(lazy, /App\.get\('dialogue'\)/, '应通过 App.get("dialogue") 触发工厂执行');
    assert.match(lazy, /App\.get\('math'\)/, 'ensureMath 同样应实例化 math 模块');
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

// 「对话显示中文」开关：家长可整体隐藏中文脚手架，关闭后气泡与回应卡只留英文。
test('dialogue: 中文脚手架受 showDialogueZh 开关控制，关闭时渲染 none 态并暴露 repaintCurrent', () => {
    const dialogueSrc = readFileSync(new URL('../js/dialogue.js', import.meta.url), 'utf8');
    const schemaSrc = readFileSync(new URL('../js/settings-schema.js', import.meta.url), 'utf8');
    const stateSrc = readFileSync(new URL('../js/state.js', import.meta.url), 'utf8');
    const settingsUiSrc = readFileSync(new URL('../js/settings-ui.js', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');

    // 状态字段 + 设置项 + 切换后立即重绘
    assert.match(stateSrc, /showDialogueZh\s*:\s*\{\s*type:\s*'boolean'/, 'state.js 应注册 showDialogueZh');
    assert.match(schemaSrc, /key:\s*'showDialogueZh'/, 'settings-schema.js 应提供对话中文开关');
    assert.match(schemaSrc, /after:\s*'refresh-dialogue'/, '开关应触发 refresh-dialogue');
    assert.match(settingsUiSrc, /refresh-dialogue[\s\S]*?repaintDialogue/, 'settings-ui 应在切换后通过动作槽重绘对话面板');
    assert.match(dialogueSrc, /register\('repaintDialogue'[\s\S]*?repaintCurrent|repaintCurrent[\s\S]*?register\('repaintDialogue'/, 'dialogue 应把 repaintCurrent 注册到动作槽');

    // 内核：关闭时 chineseLevel 返回 none，且导出 repaintCurrent
    assert.match(dialogueSrc, /showDialogueZh[\s\S]{0,80}return 'none'/, '关闭开关时 chineseLevel 应返回 none');
    assert.match(dialogueSrc, /exports\.repaintCurrent\s*=/, 'dialogue.js 应导出 repaintCurrent');

    // 样式：none 态隐藏中文
    assert.match(css, /data-chinese="none"[^}]*?\.talk-zh/, 'CSS 应在 none 态隐藏气泡中文');
    assert.match(css, /data-chinese="none"[^}]*?\.talk-option-zh/, 'CSS 应在 none 态隐藏选项中文');
});
