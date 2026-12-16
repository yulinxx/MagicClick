import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createUiScreens } from '../js/ui-screens.mjs';

const SCREEN_NAMES = [
    'welcome-screen', 'language-menu', 'settings-panel',
    'game-screen', 'pause-screen', 'end-screen'
];

function loadScreens() {
    const elements = new Map();
    globalThis.document = { getElementById: id => elements.get(id) || null };
    return { screens: createUiScreens(), elements };
}

function button(id, attrs = {}) {
    return {
        id,
        attrs,
        listeners: new Map(),
        getAttribute(name) { return this.attrs[name] ?? null; },
        addEventListener(type, fn) {
            const list = this.listeners.get(type) || [];
            list.push(fn);
            this.listeners.set(type, list);
        },
        removeEventListener(type, fn) {
            const list = this.listeners.get(type) || [];
            this.listeners.set(type, list.filter(item => item !== fn));
        },
        click() { (this.listeners.get('click') || []).slice().forEach(fn => fn({ target: this })); }
    };
}

function screen(children) {
    const byId = new Map(children.map(child => [child.id, child]));
    return {
        querySelector(selector) {
            const id = selector.match(/^#([\w-]+)$/)?.[1];
            return id ? byId.get(id) || null : null;
        },
        querySelectorAll(selector) {
            if (selector.includes('[data-mode]')) return children.filter(c => c.attrs['data-mode']);
            if (selector.includes('pair-relation-switch')) return children.filter(c => c.attrs['data-pair-relation']);
            return [];
        }
    };
}

function allButtons() {
    return [
        button('btn-en'), button('btn-zh'), button('btn-math'),
        button('btn-settings-from-welcome'), button('btn-home-menu'),
        button('btn-settings-from-menu'), button('btn-close-settings'),
        button('dynamic', { 'data-mode': 'dynamic' }),
        button('synonym', { 'data-pair-relation': 'synonym' }),
        button('btn-resume-game'), button('btn-start-in-pause'),
        button('btn-exit-game-2'), button('btn-play-again'),
        button('btn-back-menu'), button('btn-settings-from-end')
    ];
}

test('六个屏幕都实现 mount(el, props)，mountAll 后重复挂载不叠加监听器', () => {
    const { screens, elements } = loadScreens();
    const calls = [];
    for (const name of SCREEN_NAMES) elements.set(name, screen(allButtons()));
    const props = new Proxy({}, {
        get: (_target, key) => (...args) => calls.push([key, ...args])
    });
    screens.mountAll(props);
    screens.mountAll(props);
    const welcome = elements.get('welcome-screen').querySelector('#btn-en');
    welcome.click();
    assert.deepEqual(calls, [['selectLanguage', 'en']], '重复 mount 后事件仍只触发一次');
    screens.unmountAll();
    welcome.click();
    assert.equal(calls.length, 1, 'unmount 后监听器必须撤掉');
});

test('屏幕不反向依赖业务：所有按钮动作都通过 props 注入', () => {
    const { screens, elements } = loadScreens();
    const calls = [];
    const spy = label => (...args) => calls.push([label, ...args]);
    const props = {
        selectLanguage: spy('select'), goHome: spy('home'),
        openSettings: spy('settings'), closeSettings: spy('close'),
        setMode: spy('mode'), setPairRelation: spy('relation'),
        resume: spy('resume'), restart: spy('restart'), exit: spy('exit'),
        playAgain: spy('again'), backToMenu: spy('menu')
    };
    const all = allButtons();
    for (const name of SCREEN_NAMES) elements.set(name, screen(all));
    screens.mountAll(props);
    const click = id => all.find(btn => btn.id === id).click();
    click('btn-en');
    click('btn-home-menu');
    click('btn-close-settings');
    click('dynamic');
    click('synonym');
    click('btn-resume-game');
    click('btn-start-in-pause');
    click('btn-exit-game-2');
    click('btn-play-again');
    click('btn-back-menu');
    click('btn-settings-from-end');
    assert.deepEqual(calls.map(entry => entry[0]), [
        'select', 'home', 'close', 'mode', 'relation',
        'resume', 'restart', 'exit', 'again', 'menu', 'settings'
    ]);
});
