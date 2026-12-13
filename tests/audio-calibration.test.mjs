import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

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

    App.register('events', (exports) => { exports.emit = () => {}; exports.EVENTS = {}; });
    App.register('config', (exports) => { exports.SOUND_PACKS = [{ id: 'default', sounds: {} }]; });
    App.register('state', (exports) => {
        const values = { paused: false, language: 'zh' };
        exports.get = key => values[key];
        exports.set = (key, value) => { values[key] = value; };
    });

    // eslint-disable-next-line no-eval
    eval(audioSource.replace("import('./audio-url.mjs')", `import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'js', 'audio-url.mjs')).href)})`));
    globalThis.App = App;
}

test('无合成环境下缺本地音频时静默不抛错', async () => {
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

test('源码保留本地音频优先，并在缺录音时回退浏览器语音合成', () => {
    assert.ok(/new Audio\(/.test(audioSource), '应保留本地音频播放');
    assert.ok(/function (findLocalAudio|inferDirKeys)/.test(audioSource), '应保留本地音频映射与推断');
    assert.ok(/SpeechSynthesisUtterance/.test(audioSource), '缺录音时应能创建合成 utterance 兜底');
    assert.ok(/speechSynthesis/.test(audioSource), '缺录音时应调用 speechSynthesis 兜底');
    assert.ok(/speakWithTTS/.test(audioSource), '应存在 speakWithTTS 兜底函数');
    assert.ok(/缺少本地音频，回退语音合成/.test(audioSource), '缺音频时应回退语音合成提示');
});

test('缺本地音频时不触发 onDone，交给调用方兜底计时保持停留节奏', async () => {
    const App = makeApp();
    installBrowser(App, {
        fetch: async () => ({ ok: true, json: async () => ({ words: {}, sentences: {}, pinyin: {}, letters: {} }) })
    });
    const audio = App.get('audio');
    let done = 0;
    audio.speak('hello', 'en-US', { kind: 'word', twice: false, onDone: () => { done++; } });
    audio.speakTwice('你好', 'zh-CN', { onDone: () => { done++; } });
    await sleep(250);
    // onDone 的语义是“念完了”；缺录音立刻回调会让换题在几百毫秒内发生，题面一闪而过
    assert.equal(done, 0, '缺录音不应触发 onDone');
    audio.forceStop();
});

test('录音播放失败时不触发 onDone（避免题面闪走）', async () => {
    const App = makeApp();
    installBrowser(App, {
        fetch: async () => ({ ok: true, json: async () => ({ words: { hello: { female: 'female/hello.mp3', male: 'male/hello.mp3' } } }) }),
        Audio: function (src) {
            const el = {
                src, preload: '', playbackRate: 1, onplaying: null, onended: null, onerror: null,
                play: () => Promise.reject(new Error('decode failed')),
                pause: () => {}
            };
            setTimeout(() => { if (el.onerror) el.onerror(); }, 20);
            return el;
        }
    });
    const audio = App.get('audio');
    let done = 0;
    audio.speak('hello', 'en-US', { kind: 'word', twice: false, onDone: () => { done++; } });
    await sleep(300);
    assert.equal(done, 0, '播放失败不应触发 onDone');
    audio.forceStop();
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

test('远程语音两遍播放结束后才撤销同一个 Blob URL', async (t) => {
    const App = makeApp();
    const savedAudio = globalThis.Audio;
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    const revoked = [];
    const instances = [];
    URL.createObjectURL = () => 'blob:two-pass-test';
    URL.revokeObjectURL = url => revoked.push(url);
    t.after(() => {
        globalThis.Audio = savedAudio;
        if (originalCreate) URL.createObjectURL = originalCreate;
        else delete URL.createObjectURL;
        if (originalRevoke) URL.revokeObjectURL = originalRevoke;
        else delete URL.revokeObjectURL;
    });

    installBrowser(App, {
        fetch: async () => ({
            ok: true,
            headers: { get: () => 'audio/mpeg' },
            arrayBuffer: async () => new ArrayBuffer(2048)
        }),
        Audio: function (src) {
            const el = {
                src,
                currentTime: 0,
                preload: '',
                playbackRate: 1,
                onplaying: null,
                onended: null,
                onerror: null,
                play() {
                    if (el.onplaying) el.onplaying();
                    return Promise.resolve();
                },
                pause() {}
            };
            instances.push(el);
            return el;
        }
    });
    const config = App.get('config');
    config.audio = { SPEECH_ENDPOINT: 'https://speech.test/speak', REMOTE_TIMEOUT_MS: 5000 };
    const audio = App.get('audio');
    let done = 0;

    audio.speakTwice('hello', 'en-US', { kind: 'word', onDone: () => { done++; } });
    for (let i = 0; i < 30 && instances.length === 0; i++) await sleep(20);
    assert.equal(instances.length, 1, '远程音频应创建第一个播放器');
    assert.equal(instances[0].src, 'blob:two-pass-test');

    instances[0].onended();
    await sleep(40);
    assert.deepEqual(revoked, [], '第一遍结束后不能撤销第二遍仍需使用的 URL');
    assert.equal(instances.length, 1);

    await sleep(340);
    assert.equal(instances.length, 2, '间隔后应开始第二遍播放');
    assert.equal(instances[1].src, instances[0].src, '两遍应复用同一个有效 URL');
    instances[1].onended();
    await sleep(20);

    assert.deepEqual(revoked, ['blob:two-pass-test'], '全部遍数结束后只释放一次');
    assert.equal(done, 1, '第二遍结束应触发一次 onDone');
    audio.forceStop();
    assert.deepEqual(revoked, ['blob:two-pass-test'], '正常结束后的强制停止不能重复释放');
});
