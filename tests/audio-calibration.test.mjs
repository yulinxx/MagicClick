import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const audioSource = fs.readFileSync(path.join(ROOT, 'js/audio.js'), 'utf-8');

function makeApp() {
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

function installBrowser(App, opts = {}) {
    const document = {
        documentElement: { style: { setProperty() {} } },
        addEventListener() {},
        removeEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        getElementById() { return null; }
    };
    globalThis.window = { document };
    globalThis.document = document;
    globalThis.fetch = opts.fetch || (async () => { throw new Error('offline'); });
    if (opts.Audio) globalThis.Audio = opts.Audio;
    else delete globalThis.Audio;

    App.register('events', (exports) => { exports.emit = () => {}; });
    App.register('config', (exports) => { exports.SOUND_PACKS = [{ id: 'default', sounds: {} }]; });
    App.register('state', (exports) => {
        const values = { paused: false, language: 'zh' };
        exports.get = key => values[key];
        exports.set = (key, value) => { values[key] = value; };
    });

    // eslint-disable-next-line no-eval
    eval(audioSource);
    globalThis.App = App;
}

test('已移除浏览器合成：无本地音频时静默不抛错', async () => {
    const App = makeApp();
    installBrowser(App); // fetch 抛错、无 Audio：模拟没有任何本地录音
    const audio = App.get('audio');
    audio.forceStop();
    let ok = true;
    try {
        audio.speak('你好', 'zh-CN');                              // 中文无本地录音目录 → 静默
        audio.speakTwice('hello', 'en-US');                        // 清单加载失败 → 静默
        audio.speak('ai', 'zh-CN', { kind: 'alphabet', twice: false }); // 拼音无录音 → 静默
    } catch (e) { ok = false; }
    assert.ok(ok, '无合成兜底时不应抛错');
    await sleep(250);
    audio.forceStop();
});

test('源码不再包含 Web Speech 合成实现，保留本地音频播放', () => {
    assert.ok(!/SpeechSynthesisUtterance/.test(audioSource), '不应创建合成 utterance');
    assert.ok(!/speechSynthesis\.speak/.test(audioSource), '不应调用 speechSynthesis.speak');
    assert.ok(!/function (getVoiceOptionsFor|pickVoice|previewVoice|loadVoices|speakSystemText|mkUtterance)\b/.test(audioSource), '不应保留合成函数');
    assert.ok(/new Audio\(/.test(audioSource), '应保留本地音频播放');
    assert.ok(/function localAudioFile/.test(audioSource), '应保留本地音频映射');
    assert.ok(/缺少本地音频，已跳过/.test(audioSource), '缺音频时应静默提示');
});

test('本地音频可用时播放文件并在结束后触发 onDone', async () => {
    const App = makeApp();
    const savedFetch = globalThis.fetch;
    const savedAudio = globalThis.Audio;
    let playedSrc = null;
    let triggerEnd = null;
    installBrowser(App, {
        fetch: async () => ({ ok: true, json: async () => ({ words: { hello: 'hello.mp3' } }) }),
        Audio: function (src) {
            const el = { src, preload: '', playbackRate: 1, play: () => Promise.resolve(), pause: () => {}, onplaying: null, onended: null, onerror: null };
            playedSrc = src;
            triggerEnd = () => { if (el.onended) el.onended(); };
            return el;
        }
    });
    try {
        const audio = App.get('audio');
        let done = false;
        audio.speak('hello', 'en-US', { kind: 'word', twice: false, onDone: () => { done = true; } });
        await sleep(180);
        assert.ok(playedSrc && playedSrc.endsWith('hello.mp3'), '应播放本地单词音频，实际: ' + playedSrc);
        triggerEnd();
        await sleep(120);
        assert.ok(done, '播放结束应触发 onDone');
        audio.forceStop();
    } finally {
        globalThis.fetch = savedFetch;
        globalThis.Audio = savedAudio;
    }
});
