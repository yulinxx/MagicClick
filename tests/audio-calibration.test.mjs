import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const audioSource = fs.readFileSync(path.join(ROOT, 'js/audio.js'), 'utf-8');

function makeApp(profile = { id: 'teacher_female', pitch: 1.1, rate: 1.05 }) {
    const modules = {};
    const factories = {};
    const App = {
        register(name, factory) { factories[name] = factory; },
        get(name) {
            if (!modules[name] && factories[name]) { modules[name] = {}; factories[name](modules[name], App); }
            return modules[name];
        }
    };
    App._modules = modules;
    App._factories = factories;
    return App;
}

function installBrowser(App, profile) {
    const spoken = [];
    const synth = {
        voices: [{ name: 'TestZh', lang: 'zh-CN', localService: true, default: true }],
        getVoices() { return this.voices; },
        speak(u) { spoken.push(u); },
        cancel() {},
        speaking: false,
        pending: false,
        onvoiceschanged: null
    };
    const document = {
        documentElement: { style: { setProperty() {} } },
        addEventListener() {},
        removeEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        getElementById() { return null; }
    };
    const window = { document, speechSynthesis: synth };
    globalThis.window = window;
    globalThis.document = document;
    globalThis.SpeechSynthesisUtterance = class {
        constructor(text) { this.text = text; this.volume = 1; this.rate = 1; this.pitch = 1; this.lang = ''; this.voice = null; }
    };
    globalThis.fetch = async () => { throw new Error('no local pinyin audio in test'); };

    App.register('events', (exports) => { exports.emit = () => {}; });
    App.register('config', (exports) => { exports.VOICE_PROFILES = { teacher_female: profile }; });
    App.register('state', (exports) => {
        const values = { voiceProfile: 'teacher_female', paused: false, language: 'zh' };
        exports.get = key => values[key];
        exports.set = (key, value) => { values[key] = value; };
    });

    // eslint-disable-next-line no-eval
    eval(audioSource);
    globalThis.App = App;
    return spoken;
}

test('中文统一语速/音高：所有 Chinese TTS 共用 0.92 / 1.0，两遍不切换快慢', async () => {
    const App = makeApp();
    const spoken = installBrowser(App, { id: 'teacher_female', pitch: 1.1, rate: 1.05 });
    const audio = App.get('audio');
    audio.forceStop();
    audio.speakTwice('你好', 'zh-CN');
    await sleep(150);
    assert.equal(spoken.length, 1, '第一遍等待 onend 才会播第二遍');
    spoken[0].onend();
    await sleep(430);
    assert.equal(spoken.length, 2);
    for (const u of spoken) {
        assert.equal(u.text, '你好');
        assert.equal(u.lang, 'zh-CN');
        assert.ok(Math.abs(u.rate - 0.92) < 1e-6);
        assert.equal(u.pitch, 1);
    }
    assert.equal(spoken[0].rate, spoken[1].rate);
    spoken[1].onend();
    audio.forceStop();
});

test('学拼音：没有本地录音时，不把裸拼音交给中文 TTS；退到同音字', async () => {
    const App = makeApp();
    const spoken = installBrowser(App, { id: 'teacher_female', pitch: 1.1, rate: 1.05 });
    const audio = App.get('audio');
    audio.forceStop();
    audio.speak('ai', 'zh-CN', { kind: 'alphabet', twice: false });
    await sleep(180);
    assert.equal(spoken.length, 1);
    assert.equal(spoken[0].text, '爱');
    assert.equal(spoken[0].lang, 'zh-CN');
    spoken[0].onend();
    audio.forceStop();

    const spoken2 = spoken;
    spoken2.length = 0;
    audio.speak('ang', 'zh-CN', { kind: 'alphabet', twice: false });
    await sleep(180);
    assert.equal(spoken2[0].text, '昂');
    spoken2[0].onend();
    audio.forceStop();
});

test('显式传入的 rate / pitch 优先于中文默认校准', async () => {
    const App = makeApp();
    const spoken = installBrowser(App, { id: 'teacher_female', pitch: 1.1, rate: 1.05 });
    const audio = App.get('audio');
    audio.forceStop();
    audio.speak('你好', 'zh-CN', { rate: 1.12, pitch: 1.08, twice: false });
    await sleep(150);
    assert.ok(Math.abs(spoken[0].rate - 1.12) < 1e-6);
    assert.ok(Math.abs(spoken[0].pitch - 1.08) < 1e-6);
    spoken[0].onend();
    audio.forceStop();
});

test('源码不再保留中文“先慢后快”双遍', () => {
    assert.ok(audioSource.includes('const CHINESE_SPEECH_RATE = 0.92'));
    assert.ok(audioSource.includes('const chineseCalm = chineseCalmDefaults(lang, o, profile);'));
});

test('voice settings collapse recommendations without hiding the saved voice', async () => {
    const App = makeApp();
    const spoken = installBrowser(App);
    window.speechSynthesis.voices = [
        { name: 'Best Neural', lang: 'zh-CN', localService: true },
        { name: 'Second Enhanced', lang: 'zh-CN', localService: true },
        { name: 'Third Premium', lang: 'zh-CN', localService: true },
        { name: 'Fourth Local', lang: 'zh-CN', localService: true },
        { name: 'Low Ranked', lang: 'zh-CN', localService: true }
    ];
    const audio = App.get('audio');

    const collapsed = audio.getVoiceChoices('zh', 'Low Ranked', false);
    assert.equal(collapsed.total, 5);
    assert.equal(collapsed.recommendedCount, 3);
    assert.deepEqual(collapsed.options.map(v => v.name), [
        'Best Neural', 'Second Enhanced', 'Third Premium', 'Low Ranked'
    ]);

    const expanded = audio.getVoiceChoices('zh', 'Low Ranked', true);
    assert.equal(expanded.options.length, 5);
    assert.equal(audio.getVoiceOptions('zh').length, 5, 'playback must retain the full voice list');

    audio.previewVoice('zh-CN', 'Low Ranked');
    await sleep(180);
    assert.equal(spoken.length, 1);
    assert.equal(spoken[0].voice.name, 'Low Ranked', 'a saved non-recommended voice must remain usable');
    spoken[0].onend();
    audio.forceStop();
});
