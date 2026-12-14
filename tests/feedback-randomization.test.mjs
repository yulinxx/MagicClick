import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function loadEffects(mathRandom = Math.random, options = {}) {
    const created = [];
    const listeners = {};
    const document = {
        body: {
            appendChild(el) { created.push(el); return el; }
        },
        createElement() {
            return {
                className: '',
                textContent: '',
                style: {},
                remove() {}
            };
        },
        addEventListener(type, fn) { listeners[type] = fn; }
    };
    const window = {
        innerWidth: 800,
        innerHeight: 600,
        matchMedia: () => ({ matches: !!options.reducedMotion })
    };
    const rect = { left: 0, top: 0, right: 20, bottom: 20, width: 20, height: 20 };
    const mount = { appendChild(el) { created.push(el); return el; } };
    const stageShakes = [];
    const stage = {
        classList: {
            add(name) { if (name === 'shake') stageShakes.push('add'); },
            remove(name) { if (name === 'shake') stageShakes.push('remove'); }
        }
    };
    const emptyTarget = { getBoundingClientRect() { return rect; } };
    const utils = {
        $(id) {
            if (id === 'effects-layer') return mount;
            if (id === 'flying-items') return emptyTarget;
            if (id === 'game-screen') return stage;
            return emptyTarget;
        }
    };
    const state = { fighterMode: !!options.fighterMode };
    const App = {
        register(name, factory) { factory(effects, App); },
        get(name) {
            if (name === 'utils') return utils;
            if (name === 'state') return { get: key => state[key] };
            return null;
        }
    };
    const effects = {};

    // 测试里让延迟立即执行；只验证粒子创建，不等待动画移除。
    const immediateSetTimeout = (fn) => { fn(); return 0; };
    const sandboxMath = Object.create(Math);
    sandboxMath.random = mathRandom;
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'effects.js'), 'utf8'), {
        App, document, window, Math: sandboxMath, Number, String, Array, Object, console,
        setTimeout: immediateSetTimeout
    });

    return { created, listeners, effects, stageShakes };
}

test('空白点击：非交互区域放出少量、不拦截点击的随机小烟花', () => {
    const { created, listeners } = loadEffects();
    assert.equal(typeof listeners.click, 'function');

    listeners.click({
        target: { closest() { return null; } },
        button: 0,
        clientX: 123,
        clientY: 45
    });

    const sparks = created.filter(el => el.className === 'mc-blank-spark');
    assert.ok(sparks.length >= 4, '至少有几颗小粒子');
    assert.ok(sparks.length <= 5, '数量要明显少于答题粒子');
    assert.ok(sparks.every(el => el.style.cssText.includes('pointer-events:none')));
    assert.ok(sparks.every(el => el.style.cssText.includes('left:123px;top:45px;')));
    assert.ok(sparks.some(el => el.style.cssText.includes('animation:burstOut')));
});

test('空白点击：按钮 / 输入 / 答题卡片 / 已触发答题 / 非左键不重复触发', () => {
    for (const testCase of [
        { button: 0, target: { closest(sel) { return sel.includes('button') ? {} : null; } } },
        { button: 0, target: { closest(sel) { return sel.includes('input') ? {} : null; } } },
        { button: 0, target: { closest(sel) { return sel.includes('.flying-item') ? {} : null; } } },
        { button: 0, target: { closest(sel) { return sel.includes('.static-bubble') ? {} : null; } } },
        { button: 2, target: { closest() { return null; } } }
    ]) {
        const { created, listeners } = loadEffects();
        listeners.click({ clientX: 10, clientY: 10, ...testCase });
        assert.equal(created.filter(el => el.className === 'mc-blank-spark').length, 0);
    }

    const { created, listeners } = loadEffects();
    listeners.click({
        target: { closest() { return null; } },
        button: 0,
        clientX: 10,
        clientY: 10,
        _mcSkipBlankSparks: true
    });
    assert.equal(created.length, 0);
});

function loadAudio(mathRandom) {
    const oscillators = [];
    const gains = [];

    class FakeOscillator {
        constructor() {
            this.frequency = {
                value: 0,
                exponentialRampToValueAtTime() {}
            };
            this.type = 'sine';
            oscillators.push(this);
        }
        connect() {}
        start() {}
        stop() {}
    }

    class FakeGain {
        constructor() {
            this.gain = {
                setValueAtTime(value) { this.value = value; },
                exponentialRampToValueAtTime() {}
            };
            gains.push(this);
        }
        connect() {}
    }

    class FakeAudioContext {
        constructor() {
            this.currentTime = 0;
            this.destination = {};
            this.state = 'running';
        }
        createOscillator() { return new FakeOscillator(); }
        createGain() { return new FakeGain(); }
        resume() {}
    }

    const config = {
        SOUND_PACKS: [{
            id: 'classic',
            name: '经典',
            masterVolume: 1,
            sounds: {
                hit: { type: 'osc', wave: 'triangle', notes: [523, 659, 784], step: 0.09, dur: 0.28, vol: 0.3 },
                miss: { type: 'osc', wave: 'square', f: 110, dur: 0.3, vol: 0.18 },
                phrase: { type: 'tone', wave: 'sine', f: 600, dur: 0.2, vol: 0.25 }
            }
        }]
    };

    let registered;
    const App = {
        register(name, factory) { if (name === 'audio') registered = factory; },
        get(name) { return name === 'config' ? config : null; }
    };
    const document = { addEventListener() {}, removeEventListener() {} };
    const window = { AudioContext: FakeAudioContext, webkitAudioContext: FakeAudioContext };
    const sandboxMath = Object.create(Math);
    sandboxMath.random = mathRandom;

    vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'audio.js'), 'utf8'), {
        App, document, window, Math: sandboxMath,
        console, setTimeout, clearTimeout, Promise, Date, Number, String, Array, Object, RegExp, JSON
    });

    const api = {};
    registered(api, App);
    return { api, oscillators, gains };
}

test('点对 / 点错 / 拼一拼：多种短音效每次随机选择，而不是固定一个音调', () => {
    let randomValue = 0;
    const { api, oscillators } = loadAudio(() => randomValue);
    const setRandomForCall = (i) => { randomValue = i / 8; };

    function sweep(key) {
        const firstFreqs = [];
        for (let i = 0; i < 8; i++) {
            setRandomForCall(i);
            const before = oscillators.length;
            api.playSound(key);
            firstFreqs.push(oscillators[before].frequency.value);
        }
        return firstFreqs;
    }

    for (const [key, minVariants] of [['success', 4], ['fail', 4], ['phrase', 4]]) {
        const firstFreqs = sweep(key);
        const unique = new Set(firstFreqs.map(v => Math.round(v * 100) / 100));
        assert.ok(unique.size >= minVariants,
            `${key}: expected multiple sound variants, got ${[...unique].join(', ')}`);
    }

    // 上面 sweep 明确覆盖 correct=success、wrong=fail、build=phrase 三条真实入口。
});

test('点对 / 点错：原有多种随机视觉效果仍然每次重新随机选择', () => {
    let randomValue = 0;
    const { created, effects } = loadEffects(() => randomValue);
    const target = {
        getBoundingClientRect() { return { left: 0, top: 0, width: 20, height: 20 }; },
        querySelector() { return null; }
    };

    function sweep(feedback, minVariants) {
        const firstSymbols = [];
        for (let i = 0; i < 8; i++) {
            randomValue = i / 8;
            const before = created.length;
            feedback(target);
            firstSymbols.push(created[before] && created[before].textContent);
        }
        const unique = new Set(firstSymbols.filter(Boolean));
        assert.ok(unique.size >= minVariants,
            `expected multiple visual variants, got ${[...unique].join(', ')}`);
    }

    sweep(element => effects.celebrateHit(element), 4);
    sweep(element => effects.showFail(element), 4);
});

function createWrongBubble(className = 'flying-item') {
    const classes = new Set(className ? [className] : []);
    return {
        animations: [],
        canceled: false,
        classList: { contains: name => classes.has(name) },
        getBoundingClientRect() { return { left: 0, top: 0, width: 40, height: 40 }; },
        querySelector() { return null; },
        animate(keyframes, options) {
            const animation = {
                keyframes,
                options,
                canceled: false,
                onfinish: null,
                oncancel: null,
                cancel() {
                    if (this.canceled) return;
                    this.canceled = true;
                    this.canceledCount = (this.canceledCount || 0) + 1;
                    if (this.oncancel) this.oncancel();
                }
            };
            this.animations.push(animation);
            return animation;
        }
    };
}

test('wrong flying bubble shakes only itself without screen shake or flight transform changes', () => {
    const { effects, stageShakes } = loadEffects(() => 0);
    const bubble = createWrongBubble();

    effects.showFail(bubble);

    assert.equal(bubble.animations.length, 1);
    const [animation] = bubble.animations;
    assert.equal(animation.options.duration, 280);
    assert.ok(animation.keyframes.length >= 4);
    assert.ok(animation.keyframes.every(frame => !('transform' in frame)),
        'shake must use the independent translate property instead of replacing flight transform');
    assert.ok(animation.keyframes.every(frame => typeof frame.translate === 'string'));
    assert.ok(animation.keyframes.some(frame => frame.translate.startsWith('-6px ')));
    assert.ok(animation.keyframes.some(frame => frame.translate.startsWith('6px ')));
    assert.deepEqual(stageShakes, [], 'ordinary flying bubbles replace screen shake with local feedback');
});

test('repeated wrong clicks restart the shake without canceling an already finished animation', () => {
    const { effects } = loadEffects(() => 0);
    const bubble = createWrongBubble();

    effects.showFail(bubble);
    const first = bubble.animations[0];
    effects.showFail(bubble);
    const second = bubble.animations[1];

    assert.equal(bubble.animations.length, 2);
    assert.equal(first.canceled, true);
    assert.equal(first.canceledCount, 1);
    assert.equal(second.canceled, false);

    if (second.onfinish) second.onfinish();
    effects.showFail(bubble);
    assert.equal(second.canceled, false, 'finished animations must be cleared before the next wrong click');
    assert.equal(bubble.animations.length, 3);
});

test('reduced motion skips local shake; fighter and non-flying elements keep screen shake', () => {
    const reduced = loadEffects(() => 0, { reducedMotion: true });
    const reducedBubble = createWrongBubble();
    reduced.effects.showFail(reducedBubble);
    assert.equal(reducedBubble.animations.length, 0);
    assert.deepEqual(reduced.stageShakes, []);

    const fighter = loadEffects(() => 0, { fighterMode: true });
    const fighterBubble = createWrongBubble();
    fighter.effects.showFail(fighterBubble);
    assert.equal(fighterBubble.animations.length, 0, 'fighter mode owns its separate drop animation');
    assert.deepEqual(fighter.stageShakes, ['add', 'remove']);

    const normal = loadEffects(() => 0);
    const staticBubble = createWrongBubble('static-bubble');
    normal.effects.showFail(staticBubble);
    assert.equal(staticBubble.animations.length, 0);
    assert.deepEqual(normal.stageShakes, ['add', 'remove']);
});
