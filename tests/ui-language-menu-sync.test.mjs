import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const uiSrc = fs.readFileSync(path.join(ROOT, 'js', 'ui.js'), 'utf8');

/**
 * 回归：showLanguageMenu 必须同步渲染菜单。
 * 曾因改为 ensureMath().then(() => renderLanguageMenu(lang)) 导致异步 render
 * 在「点卡进入请求」之后再次执行 invalidateTopicRequests('menu:math')，
 * 把刚发起的开局取消（E2E 报 `zh-numbers entry cancelled: menu:math`）。
 *
 * 这里用源码契约断言（而非重造复杂 DOM harness），稳定锁定该回归点：
 *   1) showLanguageMenu 函数体内同步调用 renderLanguageMenu(lang)；
 *   2) renderLanguageMenu 不得出现在任何 Promise 回调里；
 *   3) math 模块只做后台预取，不参与渲染时序。
 */
function showLanguageMenuBody() {
    const start = uiSrc.indexOf('exports.showLanguageMenu = function');
    assert.ok(start >= 0, '找不到 showLanguageMenu 定义');
    // 从函数起始截取到下一个 exports.xxx = function 或合理的结束标记
    const rest = uiSrc.slice(start);
    const next = rest.indexOf('\n        function ', 5);
    const nextExport = rest.indexOf('\n        exports.', 5);
    const end = Math.min(next > 0 ? next : Infinity, nextExport > 0 ? nextExport : Infinity);
    return rest.slice(0, end === Infinity ? rest.length : end);
}

test('showLanguageMenu 同步调用 renderLanguageMenu', () => {
    const body = showLanguageMenuBody();
    assert.ok(/renderLanguageMenu\(lang\)/.test(body),
        'showLanguageMenu 必须同步调用 renderLanguageMenu(lang)');
    // 同步调用不能包在 then/catch 回调里
    assert.ok(!/\.then\([^)]*renderLanguageMenu/.test(body),
        'renderLanguageMenu 不得放在 .then 异步回调中');
    assert.ok(!/\.catch\([^)]*renderLanguageMenu/.test(body),
        'renderLanguageMenu 不得放在 .catch 异步回调中');
});

test('math 模块只在后台预取，不作为渲染前置条件', () => {
    const body = showLanguageMenuBody();
    if (/ensureMath/.test(body)) {
        assert.ok(!/return[\s\S]{0,80}ensureMath/.test(body),
            'showLanguageMenu 不得因 ensureMath 提前 return 而跳过同步渲染');
        // ensureMath 调用后不得直接跟 .then(render)
        assert.ok(!/ensureMath\(\)[\s\S]{0,160}\.then\(\(\)\s*=>\s*renderLanguageMenu/.test(body),
            'ensureMath 的 .then 中不得重新渲染菜单');
    }
});

test('renderLanguageMenu 以 invalidateTopicRequests(menu:<lang>) 开头（唯一失效点）', () => {
    const start = uiSrc.indexOf('function renderLanguageMenu(');
    assert.ok(start >= 0, '找不到 renderLanguageMenu 定义');
    const body = uiSrc.slice(start, start + 260);
    assert.ok(/actions\.run\('invalidateTopicRequests', `menu:\$\{lang\}`\)/.test(body),
        'renderLanguageMenu 开头应使主题请求失效，且参数形如 menu:<lang>');
});
