// ====== audio-gender.test.mjs — 字母 / 拼音的男女双音色录音 ======
// 现在没有系统合成兜底：清单里查不到、文件不存在 = 整题没声音。
// 所以这里既校验资源完整性，也校验运行时确实按设置选对了男女目录。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO = path.join(ROOT, 'assets', 'audio');
const audioSource = fs.readFileSync(path.join(ROOT, 'js/audio.js'), 'utf-8');

function readManifest(dir) {
    return JSON.parse(fs.readFileSync(path.join(AUDIO, dir, 'manifest.json'), 'utf-8'));
}

function pinyinKeys() {
    const keys = new Set();
    for (const f of fs.readdirSync(path.join(ROOT, 'data', 'zh'))) {
        if (!/^pinyin_L\d+\.json$/.test(f)) continue;
        const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'zh', f), 'utf-8'));
        for (const it of data.items || []) {
            const t = String(it.text || '').trim();
            if (t) keys.add(t);
        }
    }
    return keys;
}

function assertMp3(file) {
    const stat = fs.statSync(file);
    assert.ok(stat.size > 2000, `${path.basename(file)} 体积过小（${stat.size}B），疑似空音频`);
    const head = fs.readFileSync(file, { encoding: null }).subarray(0, 3);
    const isId3 = head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33;
    const isFrame = head[0] === 0xff && (head[1] & 0xe0) === 0xe0;
    assert.ok(isId3 || isFrame, `${path.basename(file)} 不是有效 mp3`);
}

test('字母录音：26 个字母男女双音色文件齐全', () => {
    const m = readManifest('en-alphabet');
    assert.equal(m.schema, 'v2', '清单应为 v2');
    assert.ok(m.voices && m.voices.female, '清单应记录 female 音色名');
    assert.ok(m.voices && m.voices.male, '清单应记录 male 音色名');
    const keys = Object.keys(m.letters).sort();
    assert.deepEqual(keys, 'abcdefghijklmnopqrstuvwxyz'.split(''), '字母 key 应正好是 a–z');
    for (const [k, entry] of Object.entries(m.letters)) {
        for (const g of ['female', 'male']) {
            assert.equal(typeof entry[g], 'string', `${k} 缺 ${g} 文件`);
            assert.ok(entry[g].startsWith(g + '/'), `${k} 的 ${g} 文件应放在 ${g}/ 目录`);
            assertMp3(path.join(AUDIO, 'en-alphabet', entry[g]));
        }
    }
});

test('拼音录音：题库里的每个拼音都有 female 录音', () => {
    const m = readManifest('zh-pinyin');
    assert.equal(m.schema, 'v2');
    const need = pinyinKeys();
    assert.ok(need.size >= 50, `拼音条目应足够，实际 ${need.size}`);
    for (const k of need) {
        const entry = m.pinyin[k];
        assert.ok(entry, `清单缺拼音 ${k}（没有录音 = 该题静音）`);
        assert.equal(typeof entry.female, 'string', `${k} 缺 female 文件`);
        assertMp3(path.join(AUDIO, 'zh-pinyin', entry.female));
    }
});

test('拼音录音：不再有裸拉丁音节，全部用同音汉字喂给引擎', () => {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/gen-speech.py'), 'utf-8');
    for (const key of ['ang', 'zhi', 'eng']) {
        assert.ok(new RegExp(`'${key}':\\s*'[\\u4e00-\\u9fa5]'`).test(src),
            `${key} 应映射到汉字，否则中文引擎会逐字母念成英文`);
    }
});

test('单词 / 口语录音：发布版男女双音色，清单 v2 完整', () => {
    for (const [dir, key, samples] of [['en-words', 'words', ['cat', 'dog']], ['en-sentences', 'sentences', ['hello', 'good morning']]]) {
        const m = readManifest(dir);
        assert.equal(m.schema, 'v2', `${dir} 清单应为 v2`);
        assert.ok(Object.keys(m[key]).length > 0, `${dir} 应有音频条目`);
        assert.ok(m.voices && m.voices.female, `${dir} 清单应记录 female 音色`);
        assert.ok(m.voices && m.voices.male, `${dir} 清单应记录 male 音色`);
        assert.ok(fs.existsSync(path.join(AUDIO, dir, 'female')), `${dir} 应有 female 目录`);
        assert.ok(fs.existsSync(path.join(AUDIO, dir, 'male')), `${dir} 应有 male 目录`);
        for (const s of samples) {
            const entry = m[key][s];
            assert.ok(entry && entry.female, `${dir}: 样本 ${s} 应有 female`);
            assert.ok(entry && entry.male, `${dir}: 样本 ${s} 应有 male`);
            for (const rel of [entry.female, entry.male]) {
                const abs = path.join(AUDIO, dir, rel);
                assert.ok(fs.existsSync(abs), `${dir}: 缺少 ${s} 录音 ${rel}`);
                assert.ok(fs.statSync(abs).size > 800, `${dir}: ${s} 录音过小 ${rel}`);
            }
        }
    }
});

function makeApp(speakGender) {
    // audio.js 在模块顶层就会挂 window.* 和 document 监听，eval 之前先给个最小桩
    const doc = {
        documentElement: { style: { setProperty() {} } },
        addEventListener() {}, removeEventListener() {},
        querySelector() { return null; }, querySelectorAll() { return []; },
        getElementById() { return null; }
    };
    globalThis.document = doc;
    globalThis.window = { document: doc };

    const modules = {};
    const factories = {};
    const App = {
        register(name, factory) { factories[name] = factory; },
        get(name) {
            if (!modules[name] && factories[name]) { modules[name] = {}; factories[name](modules[name], App); }
            return modules[name];
        }
    };
    App.register('config', (exports) => { exports.SOUND_PACKS = [{ id: 'default', sounds: {} }]; });
    App.register('state', (exports) => {
        const values = { paused: false, language: 'en', speakGender };
        exports.get = key => values[key];
        exports.set = (key, v) => { values[key] = v; };
    });
    // eslint-disable-next-line no-eval
    eval(audioSource);
    globalThis.App = App;
    return App;
}

function installBrowser(App, opts) {
    const document = {
        documentElement: { style: { setProperty() {} } },
        addEventListener() {}, removeEventListener() {},
        querySelector() { return null; }, querySelectorAll() { return []; },
        getElementById() { return null; }
    };
    globalThis.window = { document };
    globalThis.document = document;
    globalThis.fetch = opts.fetch;
    globalThis.Audio = opts.Audio;
}

async function playLetter(opts, manifest, letter = 'a') {
    const o = (opts && typeof opts === 'object') ? opts : { setting: opts };
    const App = makeApp(o.setting || 'female');
    const savedFetch = globalThis.fetch;
    const savedAudio = globalThis.Audio;
    let playedSrc = null;
    installBrowser(App, {
        fetch: async () => ({ ok: true, json: async () => manifest }),
        Audio: function (src) {
            playedSrc = src;
            return { src, preload: '', playbackRate: 1, play: () => Promise.resolve(), pause() {}, onplaying: null, onended: null, onerror: null };
        }
    });
    try {
        const audio = App.get('audio');
        const speakOpts = { kind: 'alphabet', twice: false };
        if (o.gender) speakOpts.gender = o.gender;
        audio.speak(letter, 'en-US', speakOpts);
        await sleep(160);
        audio.forceStop();
        return playedSrc;
    } finally {
        globalThis.fetch = savedFetch;
        globalThis.Audio = savedAudio;
    }
}

test('统一规则：默认使用女声，答对/最终再报可指定男声', async () => {
    const manifest = { letters: { a: { female: 'female/a.mp3', male: 'male/a.mp3' } } };
    const promptVoice = await playLetter({}, manifest); // 使用时默认：女声
    const reportVoice = await playLetter({ gender: 'male' }, manifest); // 点击对了/最终再报：男声
    assert.ok(promptVoice && promptVoice.endsWith('en-alphabet/female/a.mp3'), '使用时默认应播女声，实际: ' + promptVoice);
    assert.ok(reportVoice && reportVoice.endsWith('en-alphabet/male/a.mp3'), '最终再报应播男声，实际: ' + reportVoice);
});

test('某性别缺文件时退回另一性别，不静默', async () => {
    const manifest = { letters: { a: { female: 'female/a.mp3' } } };
    const src = await playLetter({ gender: 'male' }, manifest);
    assert.ok(src && src.endsWith('female/a.mp3'), '男声缺文件应退回女声，实际: ' + src);
});

test('旧版 v1 清单（纯字符串）仍然可用', async () => {
    const manifest = { letters: { a: 'a.mp3' } };
    const src = await playLetter({ gender: 'male' }, manifest);
    assert.ok(src && src.endsWith('en-alphabet/a.mp3'), 'v1 条目应直接使用，实际: ' + src);
});

test('源码按场景选音色：默认女声，报对/再报支持 male', () => {
    assert.ok(/preferredGender/.test(audioSource), 'audio.js 应支持按场景传入音色');
    assert.ok(/DEFAULT_RECORDED_VOICE\s*=\s*'female'/.test(audioSource), '默认使用音色应为女声');
});
