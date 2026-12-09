import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadVisuals() {
    const reg = {};
    const win = {};
    const App = {
        register(name, factory) { reg[name] = factory; },
        get() { return {}; }
    };
    const src = fs.readFileSync(path.join(ROOT, 'js', 'visuals.js'), 'utf-8');
    new Function('App', 'window', src)(App, win);
    const exportsObj = {};
    reg.visuals(exportsObj, App);
    return exportsObj;
}

function fakeEl(natural, client = 100) {
    const props = new Map();
    const classes = new Set();
    return {
        scrollWidth: natural,
        clientWidth: client,
        scrollHeight: 20,
        clientHeight: 20,
        style: {
            setProperty(name, value) { props.set(name, String(value)); },
            getPropertyValue(name) { return props.get(name) || ''; },
            removeProperty(name) { props.delete(name); }
        },
        classList: {
            add(name) { classes.add(name); },
            remove(name) { classes.delete(name); },
            contains(name) { return classes.has(name); }
        },
        props,
        classes
    };
}

test('fitTextToWidth：放得下保持原字号；放不下可改为框内换行；原有缩放行为保留', () => {
    const visuals = loadVisuals();

    const fitting = fakeEl(80);
    assert.equal(visuals.fitTextToWidth(fitting, 100, {
        property: '--slot-word-fit', target: fitting,
        wrapOnOverflow: true, wrapClass: 'slot-word-wrap'
    }), 1);
    assert.equal(fitting.props.get('--slot-word-fit'), '1');
    assert.equal(fitting.classList.contains('slot-word-wrap'), false);

    const wrapping = fakeEl(200);
    wrapping.classList.add('slot-word-wrap');
    assert.equal(visuals.fitTextToWidth(wrapping, 100, {
        property: '--slot-word-fit', target: wrapping,
        wrapOnOverflow: true, wrapClass: 'slot-word-wrap'
    }), 1);
    assert.equal(wrapping.props.get('--slot-word-fit'), '1');
    assert.equal(wrapping.classList.contains('slot-word-wrap'), true, 'class 会在测量后加上，不会在测量前误触发换行');
    // 进入时先移除旧 class；本次放不下时再加回，覆盖已经换行的 token。
    assert.equal(wrapping.classes.size, 1);

    const shrinking = fakeEl(200);
    const scale = visuals.fitTextToWidth(shrinking, 100, {
        property: '--slot-word-fit', target: shrinking,
        floor: 0.5
    });
    assert.equal(scale, 0.5);
    assert.equal(shrinking.props.get('--slot-word-fit'), '0.500');
});

test('English 槽位：长词换行样式已加载', () => {
    const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf-8');
    assert.match(css, /\.order-panel-en[\s\S]*?\.slot-word-wrap\s*\{[\s\S]*?white-space:\s*normal\s*!important/);
    assert.match(css, /\.order-panel-en[\s\S]*?\.slot-word-wrap\s*\{[\s\S]*?overflow-wrap:\s*anywhere/);
    assert.match(css, /\.order-panel-en[\s\S]*?\.slot-word-wrap\s*\{[\s\S]*?overflow:\s*visible/);
});
