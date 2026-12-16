import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';
import { createGameActions } from './helpers-gameplay-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_ID = 'sample-extension';
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

function loadDomain() {
    const files = [
        'src/domain/model.ts',
        'src/domain/gameplay/variants.ts',
        'src/domain/gameplay/resolve.ts'
    ];
    const modules = new Map();
    for (const file of files) {
        const source = read(file);
        const output = ts.transpileModule(source, {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2022,
                importsNotUsedAsValues: ts.ImportsNotUsedAsValues.Remove
            },
            fileName: file
        }).outputText;
        const module = { exports: {} };
        modules.set(file, module);
        const requireLocal = request => {
            if (request === '../model') return {};
            const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), request));
            const candidate = base.endsWith('.ts') ? base : `${base}.ts`;
            const target = modules.get(candidate);
            if (!target) throw new Error(`Missing test domain module: ${candidate}`);
            return target.exports;
        };
        const wrapped = vm.runInNewContext(
            `(function (exports, require, module) { ${output}\n})`,
            { console, Set, Map, Array, String, RegExp }
        );
        wrapped(module.exports, requireLocal, module);
    }
    return {
        variants: modules.get('src/domain/gameplay/variants.ts').exports,
        resolve: modules.get('src/domain/gameplay/resolve.ts').exports
    };
}

function loadModes(core, values = {}) {
    const stateData = {
        language: 'zh',
        playStyle: 'dynamic',
        orderedStyle: 'tap',
        playVariant: TEST_ID,
        currentMode: TEST_ID,
        fighterMode: false,
        gameActive: true,
        paused: false,
        ...values
    };
    const state = {
        get(key) { return stateData[key]; },
        set(key, value) { stateData[key] = value; }
    };
    const modules = {
        state,
        utils: {
            shuffle(items) { return items; },
            randPick(items) { return items[0]; }
        },
        access: { canUse() { return true; } }
    };
    const factories = {};
    const app = {
        register(name, factory) { factories[name] = factory; },
        get(name) { return modules[name] || null; }
    };
    const sandbox = { App: app, console, __gameplayCore: core };
    sandbox.window = sandbox;
    vm.runInNewContext(read('js/modes.js'), sandbox);
    const modes = {};
    factories.modes(modes, app);
    return { modes, stateData };
}

function context(overrides = {}) {
    return {
        settings: { playVariant: TEST_ID, playStyle: 'dynamic', orderedStyle: 'tap', language: 'zh' },
        sessionVariantId: null,
        fighterMode: false,
        ...overrides
    };
}

const charTopic = { id: 'zh-extension-chars', type: 'char', lang: 'zh', items: [{ text: '甲' }] };

test('variant registry: unknown prefs fall back safely; duplicates and built-in removal are rejected', () => {
    const domain = loadDomain();
    assert.equal(domain.resolve.normalizeVariantPref('legacy-removed-mode'), 'find');
    assert.equal(domain.resolve.normalizeVariantPref(TEST_ID), 'find');
    assert.equal(JSON.stringify(domain.variants.listPlayVariants().map(v => v.id)),
        JSON.stringify(['find', 'odd', 'rush', 'peek']));
    assert.equal(JSON.stringify(domain.variants.PLAY_VARIANTS.filter(v => v.randomEligible)
        .map(v => v.id)), JSON.stringify(['odd', 'rush']));
    assert.throws(() => domain.variants.registerPlayVariant({ id: 'find' }), /name and hint/);
    assert.throws(() => domain.variants.registerPlayVariant({
        id: 'find', name: 'duplicate', hint: 'duplicate', access: { minTier: 'free' }
    }), /duplicate/);
    assert.equal(domain.variants.unregisterPlayVariant('peek'), false);
});

test('peek keeps its explicit topic exceptions while staying outside the random pool', () => {
    const domain = loadDomain();
    const settings = { ...context().settings, playVariant: 'peek' };
    assert.equal(domain.resolve.resolveGameplayId(charTopic, context({ settings })), 'peek');
    for (const id of ['en-alphabet', 'en-words', 'en-common', 'zh-pinyin', 'zh-numbers', 'math']) {
        const topic = id === 'math'
            ? { ...charTopic, id, type: 'math', generator: 'math' }
            : { ...charTopic, id, type: 'char', lang: id.startsWith('en') ? 'en' : 'zh' };
        const expected = id === 'math' ? 'math' : 'peek';
        assert.equal(domain.resolve.resolveGameplayId(topic, context({ settings })), expected, id);
    }
    const staticSettings = { ...settings, playStyle: 'static' };
    assert.equal(domain.resolve.resolveGameplayId(charTopic, context({ settings: staticSettings })), 'peek');
});

test('new dynamic variant resolves through metadata without any shared id branch', () => {
    const domain = loadDomain();
    const meta = {
        id: TEST_ID,
        name: 'Extension Sample',
        hint: 'Registered only by a test',
        access: { minTier: 'free' },
        deniedTopicIds: ['blocked-extension-topic'],
        excludedTopicKinds: ['math', 'pair-word', 'dialogue'],
        randomEligible: false
    };
    domain.variants.registerPlayVariant(meta);
    try {
        assert.equal(domain.resolve.normalizeVariantPref(TEST_ID), TEST_ID);
        assert.equal(domain.resolve.isPlayVariant(TEST_ID), true);
        assert.equal(domain.resolve.resolveGameplayId(charTopic, context()), TEST_ID);
        assert.equal(domain.resolve.resolveGameplayId(
            { ...charTopic, id: 'blocked-extension-topic' }, context()), 'find');
        assert.equal(domain.resolve.resolveGameplayId(
            { ...charTopic, generator: 'math', type: 'math' }, context()), 'math');
        assert.equal(domain.resolve.resolveGameplayId(
            { ...charTopic, playType: 'word-pair', type: 'word-pair' }, context()), 'pair-word');
        assert.equal(domain.resolve.resolveGameplayId(
            { ...charTopic, playType: 'dialogue', type: 'dialogue' }, context()), 'dialogue');

        const core = {
            listPlayVariants: () => domain.variants.listPlayVariants(),
            getPlayVariantMeta: id => domain.variants.getPlayVariantMeta(id),
            isPlayVariant: id => domain.resolve.isPlayVariant(id),
            registerPlayVariant: value => domain.variants.registerPlayVariant(value),
            unregisterPlayVariant: id => domain.variants.unregisterPlayVariant(id),
            normalizeVariantPref: value => domain.resolve.normalizeVariantPref(value),
            resolveModeId: (topic, ctx) => domain.resolve.resolveGameplayId(topic, ctx),
            buildResolutionContext: () => context()
        };
        const { modes } = loadModes(core);
        let replayCalls = 0;
        const definition = {
            id: TEST_ID,
            label: 'Extension Sample',
            runner: 'dynamic',
            presentation: { label: 'Extension label', hint: 'Extension hint' },
            speech: {
                strategy: 'word',
                beforeNext: 'idiom',
                replay({ text }) { replayCalls++; assert.equal(text, '甲'); return true; }
            },
            layout: { fit: 'none', reflow: true, hintRelayout: () => {} },
            spawn: { cardSize: 'large', staggerMs: 123, maxOnScreen: 2, noEmoji: true, requestRefill: true },
            timer: { seconds: 3 },
            detect() { return false; }
        };
        modes.registerVariant(meta, definition);
        assert.equal(modes.resolveMode(charTopic).id, TEST_ID);
        assert.equal(modes.getMode().id, TEST_ID);
        assert.equal(modes.resolveRunner(charTopic, modes.getMode()).id, 'dynamic');
        assert.equal(modes.getCapability('presentation').hint, 'Extension hint');
        assert.equal(modes.getCapability('speech').strategy, 'word');
        assert.equal(modes.getCapability('timer').seconds, 3);
        assert.equal(modes.getCapability('spawn').staggerMs, 123);
        assert.equal(modes.beginVariantSession(), TEST_ID);

        const targetClassList = new Set();
        const targetDisplay = {
            classList: {
                add(name) { targetClassList.add(name); },
                remove(name) { targetClassList.delete(name); }
            }
        };
        const hintActions = createGameActions();
        const hintApp = {
            register(name, factory) { this.factory = factory; },
            get(name) {
                if (name === 'gameActions') return hintActions;
                if (name === 'modes') return modes;
                if (name === 'state') return { get: key => (key === 'currentMode' ? TEST_ID : undefined) };
                if (name === 'utils') return { $: id => (id === 'target-display' ? targetDisplay : null) };
                return null;
            }
        };
        const hintSandbox = {
            App: hintApp,
            console,
            requestAnimationFrame() {},
            setTimeout() { return 1; },
            clearTimeout() {}
        };
        vm.runInNewContext(read('js/hints.js'), hintSandbox);
        const hints = {};
        hintApp.factory(hints, hintApp);
        hints.hideHint();
        assert.equal(targetClassList.has('hint-hidden'), true);
        hints.showHint();
        assert.equal(targetClassList.has('hint-hidden'), false);

        const timers = new Map();
        let timerSequence = 1;
        let timeoutCalls = 0;
        const timerApp = {
            register(name, factory) { this.factory = factory; },
            get(name) {
                if (name === 'modes') return modes;
                if (name === 'state') return { get: key => (key === 'gameActive' || key === 'paused'
                    ? (key === 'gameActive') : undefined) };
                if (name === 'utils') return { $: id => (id === 'stage' ? stage : null) };
                return null;
            }
        };
        const fill = { style: {}, offsetWidth: 0 };
        const stage = { appendChild() {} };
        const timerSandbox = {
            App: timerApp,
            console,
            document: {
                createElement() {
                    return {
                        style: {},
                        classList: { remove() {}, add() {} },
                        setAttribute() {},
                        appendChild() {},
                        querySelector() { return fill; }
                    };
                },
                querySelector() { return null; }
            },
            setTimeout(fn, ms) { const id = timerSequence++; timers.set(id, { fn, ms }); return id; },
            clearTimeout(id) { timers.delete(id); }
        };
        vm.runInNewContext(read('js/rush-timer.js'), timerSandbox);
        const rushTimer = {};
        timerApp.factory(rushTimer, timerApp);
        rushTimer.configure({ onTimeout() { timeoutCalls++; } });
        rushTimer.start();
        const timeoutEntry = [...timers.entries()].find(([, value]) => value.ms === 3000);
        assert.ok(timeoutEntry, 'declared timer duration is used');
        timeoutEntry[1].fn();
        assert.equal(timeoutCalls, 1, 'timer timeout delegates to game');

        // 从限时变体切回无计时玩法时，start 必须作废旧计时会话。
        modes.getMode().timer = null;
        rushTimer.start();
        assert.equal(timers.size, 0);
        assert.equal(timeoutCalls, 1);

        const gameSource = read('js/game.js');
        const replayStart = gameSource.indexOf('exports.replayTarget = function');
        const replayEnd = gameSource.indexOf('exports.showFullPoem = function', replayStart);
        assert.ok(replayStart >= 0 && replayEnd > replayStart);
        // 函数表达式内部引用 exports，因此通过包装对象提供同名局部变量。
        const replayWithContext = new Function('audio', 'state', 'modes', 'utils', 'hints', 'App', 'exports',
            `const currentCapabilities = namespace => modes.getCapability(namespace);
            ${gameSource.slice(replayStart, replayEnd)}; return exports.replayTarget;`)(
            { speak() { throw new Error('custom replay should own speech'); } },
            { get(key) {
                if (key === 'gameActive') return true;
                if (key === 'currentMode') return TEST_ID;
                return undefined;
            } },
            modes,
            { $: () => ({ dataset: { speakText: '甲' }, textContent: '甲' }) },
            { showHint() {} },
            { get() { return null; } },
            {}
        );
        replayWithContext();
        assert.equal(replayCalls, 1, 'custom speech replay is invoked without game id branches');

        const sharedFiles = ['js/game.js', 'js/hints.js', 'js/spawn.js', 'js/rush-timer.js',
            'js/static-layout.js', 'js/modes.js', 'js/state.js',
            'src/domain/gameplay/resolve.ts', 'src/app/legacy/gameplay-facade.ts'];
        for (const file of sharedFiles) {
            assert.ok(!read(file).includes(TEST_ID), `${file} must not know the test variant id`);
        }
    } finally {
        domain.variants.unregisterPlayVariant(TEST_ID);
    }
});

test('new static variant uses the generic mount and relayout declarations', () => {
    const domain = loadDomain();
    const meta = {
        id: TEST_ID,
        name: 'Static Extension Sample',
        hint: 'Registered only by a test',
        access: { minTier: 'free' },
        preferStatic: true,
        allowExplicitTopicOverride: true,
        randomEligible: false
    };
    domain.variants.registerPlayVariant(meta);
    try {
        const core = {
            listPlayVariants: () => domain.variants.listPlayVariants(),
            getPlayVariantMeta: id => domain.variants.getPlayVariantMeta(id),
            isPlayVariant: id => domain.resolve.isPlayVariant(id),
            registerPlayVariant: value => domain.variants.registerPlayVariant(value),
            unregisterPlayVariant: id => domain.variants.unregisterPlayVariant(id),
            normalizeVariantPref: value => domain.resolve.normalizeVariantPref(value),
            resolveModeId: (topic, ctx) => domain.resolve.resolveGameplayId(topic, ctx),
            buildResolutionContext: () => context()
        };
        const { modes } = loadModes(core, { playStyle: 'static' });
        let mounted = 0;
        let relaidOut = 0;
        modes.registerVariant(meta, {
            id: TEST_ID,
            runner: 'static',
            mount() { mounted++; },
            layout: { relayout() { relaidOut++; } }
        });
        assert.equal(domain.resolve.resolveGameplayId(charTopic,
            context({ settings: { ...context().settings, playStyle: 'static' } })), TEST_ID);
        assert.equal(modes.resolveMode(charTopic).id, TEST_ID);
        assert.equal(modes.resolveRunner(charTopic, modes.getMode()).id, 'static');

        const stateData = { currentMode: TEST_ID, playStyle: 'static', flyingElements: [] };
        const state = {
            get: key => stateData[key],
            all: () => stateData
        };
        const classList = { add() {}, remove() {}, contains() { return false; } };
        const stage = {
            appendChild(node) { this.lastChild = node; }
        };
        const gameScreen = { classList };
        const utils = {
            $(id) {
                if (id === 'stage') return stage;
                if (id === 'game-screen') return gameScreen;
                return null;
            }
        };
        const factories = {};
        const actions = createGameActions();
        const app = {
            register(name, factory) { factories[name] = factory; },
            get(name) {
                if (name === 'gameActions') return actions;
                if (name === 'modes') return modes;
                if (name === 'state') return state;
                if (name === 'utils') return utils;
                if (name === 'config') return { SKINS: [] };
                // 静态布局的指针交互已拆到独立控制器；该用例只验证通用 mount 分支。
                if (name === 'orderInteractions') return {
                    configure() {}, cancelDrag() {}, selectToken() {}, onSlotClick() {},
                    onLayerClick() {}, startTokenDrag() {}, placeToken() {},
                    removeTokenFromSlot() {}, updateCounter() {}, clearWrong() {}
                };
                return null;
            }
        };
        const sandbox = {
            App: app,
            console,
            innerWidth: 1024,
            innerHeight: 768,
            addEventListener() {},
            removeEventListener() {},
            document: {
                documentElement: {},
                createElement() {
                    return {
                        id: '',
                        className: '',
                        isConnected: true,
                        style: {},
                        children: [],
                        childNodes: [],
                        hasChildNodes() { return this.childNodes.length > 0; },
                        removeChild(child) {
                            this.childNodes = this.childNodes.filter(node => node !== child);
                            this.children = this.children.filter(node => node !== child);
                        },
                        classList: { add() {}, remove() {}, contains() { return false; } },
                        addEventListener() {},
                        appendChild(child) { this.children.push(child); this.childNodes.push(child); },
                        querySelectorAll() { return []; },
                        querySelector() { return null; }
                    };
                },
                querySelector() { return null; },
                querySelectorAll() { return []; },
                fonts: null
            },
            requestAnimationFrame(fn) { fn(); },
            setTimeout,
            clearTimeout
        };
        sandbox.window = sandbox;
        sandbox.addEventListener = sandbox.window.addEventListener;
        sandbox.removeEventListener = sandbox.window.removeEventListener;
        sandbox.innerWidth = sandbox.window.innerWidth;
        sandbox.innerHeight = sandbox.window.innerHeight;
        vm.runInNewContext(read('js/static-layout.js'), sandbox);
        const layout = {};
        factories.staticLayout(layout, app);
        assert.equal(layout.isActiveMode(TEST_ID), true);
        layout.start();
        assert.equal(mounted, 1, '通用 mount 被调用');
        layout.relayout();
        assert.equal(relaidOut, 1, '通用重排回调被调用');
        layout.stop();
    } finally {
        domain.variants.unregisterPlayVariant(TEST_ID);
    }
});
