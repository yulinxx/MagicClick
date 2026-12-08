// ====== audio.js — 本地音频播放 + Web Audio 音效 ======
(function () {
    'use strict';

    App.register('audio', function (exports, App) {
        const config = App.get('config');

        // 朗读诊断日志
        const _speechLog = [];

        /** 记录每次实际播放的文本与来源，便于在控制台核对发音 */
        function logSpeech(text, lang, voice, extra) {
            _speechLog.push({
                text: text,
                lang: lang,
                voice: voice ? voice.name : null,
                voiceLang: voice ? voice.lang : null,
                ...(extra || {})
            });
            if (_speechLog.length > 50) _speechLog.shift();
        }

        // 朗读代次：每次 forceStop 递增，所有在途的延迟朗读据此失效
        let _speechGeneration = 0;
        let _wordAudio = null;
        let _wordAudioSeq = 0;
        let _wordManifest = null;
        let _wordManifestPromise = null;
        let _pairWordManifest = null;
        let _pairWordManifestPromise = null;
        let _sentenceManifest = null;
        let _sentenceManifestPromise = null;
        let _pinyinManifest = null;
        let _pinyinManifestPromise = null;
        let _alphabetManifest = null;
        let _alphabetManifestPromise = null;
        const _speechTimers = new Set();

        function clearSpeechTimers() {
            _speechTimers.forEach(id => clearTimeout(id));
            _speechTimers.clear();
        }

        /** 受控朗读延迟：代次失效或暂停中直接丢弃，避免退出/暂停后仍发声 */
        function scheduleSpeech(fn, ms, gen) {
            const id = setTimeout(() => {
                _speechTimers.delete(id);
                if (gen !== _speechGeneration) return;
                if (App.get('state').get('paused')) return;
                fn();
            }, ms);
            _speechTimers.add(id);
            return id;
        }

        function forceStopSpeaking() {
            _speechGeneration++;
            _wordAudioSeq++;
            clearSpeechTimers();
            if (_wordAudio) {
                try { _wordAudio.pause(); _wordAudio.currentTime = 0; } catch (e) {}
                _wordAudio = null;
            }
        }

        function langPrefixOf(lang) {
            const l = String(lang || '').toLowerCase();
            return l.startsWith('zh') ? 'zh' : (l.startsWith('en') ? 'en' : null);
        }

        const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

        // 录音清单支持 v1（字符串）与 v2（{female, male} 对象）两种值。
        // 性别来自设置项 speakGender：字母 / 拼音各有一套男女录音，
        // 该性别缺文件时退回另一性别——宁可音色不对，也别整题没声音。
        const RECORDED_VOICES = ['female', 'male'];
        const DEFAULT_RECORDED_VOICE = 'female';

        /** 当前录音音色（female / male），取设置项 speakGender */
        function recordedVoice() {
            const st = App.get('state');
            let v = '';
            try { v = st && st.get('speakGender'); } catch (e) { v = ''; }
            return RECORDED_VOICES.includes(v) ? v : DEFAULT_RECORDED_VOICE;
        }

        function resolveRecordedFile(value) {
            if (typeof value === 'string') return value;
            if (value && typeof value === 'object') {
                const want = recordedVoice();
                if (typeof value[want] === 'string') return value[want];
                for (const g of RECORDED_VOICES) {
                    if (typeof value[g] === 'string') return value[g];
                }
                const first = Object.values(value).find(v => typeof v === 'string');
                if (first) return first;
            }
            return '';
        }

        /* 中文本地音频语速校准：两遍朗读保持同一语速，不“先慢后快”。 */
        const CHINESE_SPEECH_RATE = 0.92;

        function chineseCalmDefaults(lang, o) {
            return langPrefixOf(lang) === 'zh'
                && o.rate == null
                && o.pitch == null;
        }

        /**
         * 朗读文本规范化。英文字母录音清单的 key 是小写单字母，
         * 所以单个英文字母统一转小写后再查本地录音。
         */
        function normalizeSpeechText(text, lang) {
            const raw = String(text == null ? '' : text);
            if (langPrefixOf(lang) !== 'en') return raw;
            const one = raw.trim();
            if (!/^[A-Za-z]$/.test(one)) return raw;
            return one.toLowerCase();
        }

        const WORD_AUDIO_BASE = 'assets/audio/en-words/';
        const PAIR_WORD_AUDIO_BASE = 'assets/audio/zh-word-pairs/';
        const SENTENCE_AUDIO_BASE = 'assets/audio/en-sentences/';
        const PINYIN_AUDIO_BASE = 'assets/audio/zh-pinyin/';
        const ALPHABET_AUDIO_BASE = 'assets/audio/en-alphabet/';

        /** 字母录音清单（assets/audio/en-alphabet/manifest.json） */
        function loadAlphabetManifest() {
            if (_alphabetManifestPromise) return _alphabetManifestPromise;
            _alphabetManifestPromise = fetch(ALPHABET_AUDIO_BASE + 'manifest.json', { cache: 'force-cache' })
                .then(r => {
                    if (!r.ok) throw new Error('alphabet manifest HTTP ' + r.status);
                    return r.json();
                })
                .then(data => (_alphabetManifest = (data && data.letters) || {}))
                .catch(err => {
                    _alphabetManifest = {};
                    console.warn('[audio] alphabet 录音清单加载失败，已静默跳过', err);
                    return _alphabetManifest;
                });
            return _alphabetManifestPromise;
        }

        function loadAudioManifest(kind) {
            const sentence = kind === 'sentence';
            const pinyin = kind === 'pinyin';
            let pending = sentence ? _sentenceManifestPromise : (pinyin ? _pinyinManifestPromise : _wordManifestPromise);
            if (pending) return pending;
            const base = sentence ? SENTENCE_AUDIO_BASE : (pinyin ? PINYIN_AUDIO_BASE : WORD_AUDIO_BASE);
            const promise = fetch(base + 'manifest.json', { cache: 'force-cache' })
                .then(r => {
                    if (!r.ok) throw new Error(kind + ' manifest HTTP ' + r.status);
                    return r.json();
                })
                .then(data => {
                    const entries = (data && (sentence ? data.sentences : (pinyin ? data.pinyin : data.words))) || {};
                    if (sentence) _sentenceManifest = entries;
                    else if (pinyin) _pinyinManifest = entries;
                    else _wordManifest = entries;
                    return entries;
                })
                .catch(err => {
                    if (sentence) _sentenceManifest = {};
                    else if (pinyin) _pinyinManifest = {};
                    else _wordManifest = {};
                    console.warn('[audio] ' + kind + ' 录音清单加载失败，已静默跳过', err);
                    return sentence ? _sentenceManifest : (pinyin ? _pinyinManifest : _wordManifest);
                });
            if (sentence) _sentenceManifestPromise = promise;
            else if (pinyin) _pinyinManifestPromise = promise;
            else _wordManifestPromise = promise;
            return promise;
        }

        /** 英文单词/口语/字母/中文拼音录音按文本映射；未覆盖的内容静默跳过（不再合成）。 */
        /** 中文「拼词语」完整词本地录音清单。 */
        function loadPairWordManifest() {
            if (_pairWordManifestPromise) return _pairWordManifestPromise;
            _pairWordManifestPromise = fetch(PAIR_WORD_AUDIO_BASE + 'manifest.json', { cache: 'force-cache' })
                .then(r => {
                    if (!r.ok) throw new Error('pair-word manifest HTTP ' + r.status);
                    return r.json();
                })
                .then(data => (_pairWordManifest = (data && data.words) || {}))
                .catch(err => {
                    _pairWordManifest = {};
                    console.warn('[audio] 拼词语录音清单加载失败，已静默跳过', err);
                    return _pairWordManifest;
                });
            return _pairWordManifestPromise;
        }

        function localAudioFile(text, lang, kind) {
            const pinyin = kind === 'pinyin';
            const sentence = kind === 'sentence';
            const englishWord = !pinyin && !sentence && kind === 'word';
            // 学字母：录音 key 就是单个小写字母，有录音时不再依赖系统 TTS
            if (kind === 'alphabet' && langPrefixOf(lang) === 'en') {
                if (!_alphabetManifest) return '';
                const key = String(text == null ? '' : text).trim().toLowerCase();
                if (!/^[a-z]$/.test(key)) return '';
                const file = resolveRecordedFile(_alphabetManifest[key]);
                return file && /\.mp3$/i.test(file)
                    ? ALPHABET_AUDIO_BASE + file : '';
            }
            if (langPrefixOf(lang) === 'en') {
                if (!sentence && !englishWord) return '';
                if (sentence && !_sentenceManifest) return '';
                if (englishWord && !_wordManifest) return '';
                const key = String(text == null ? '' : text).trim().replace(/\s+/g, ' ').toLowerCase();
                if (!key) return '';
                if (!sentence && !/^[a-z]+$/.test(key)) return '';
                const entries = sentence ? _sentenceManifest : _wordManifest;
                const base = sentence ? SENTENCE_AUDIO_BASE : WORD_AUDIO_BASE;
                const file = resolveRecordedFile(entries && entries[key]);
                return file && /\.(mp3|m4a)$/i.test(file)
                    ? base + file : '';
            }
            if (langPrefixOf(lang) === 'zh' && kind === 'word') {
                if (!_pairWordManifest) return '';
                const key = String(text == null ? '' : text).trim();
                if (!key) return '';
                const file = resolveRecordedFile(_pairWordManifest[key]);
                return file && /\.(mp3|m4a)$/i.test(file)
                    ? PAIR_WORD_AUDIO_BASE + file : '';
            }
            if (langPrefixOf(lang) === 'zh' && pinyin) {
                if (!_pinyinManifest) return '';
                const key = String(text == null ? '' : text).trim().toLowerCase();
                if (!key) return '';
                const file = resolveRecordedFile(_pinyinManifest[key]);
                return file && /\.(mp3|m4a)$/i.test(file)
                    ? PINYIN_AUDIO_BASE + file : '';
            }
            return '';
        }

        function speakRecordedFile(text, lang, o, speechText, file, gen, kind) {
            const seq = ++_wordAudioSeq;
            const gap = o.gap == null ? (kind === 'sentence' ? 420 : 300) : o.gap;
            const chineseCalm = chineseCalmDefaults(lang, o);
            const rawRate = o.rate != null ? Number(o.rate) : null;
            const rate = clamp(rawRate || (chineseCalm ? CHINESE_SPEECH_RATE : 0.94), 0.75, 1.15);
            let copies = o.twice === false ? 1 : 2;
            // **两遍朗读**：第一次 `rate*FIRST_SLOW`，第二次 `rate`。
            // 中文默认不切换“慢→快”，保持两遍同速；其它语言沿用原慢重听。
            const FIRST_SLOW = chineseCalm ? 1 : 0.8;
            const firstPass = { value: true };
            let fallbackStarted = false;

            const fallback = () => {
                if (fallbackStarted || seq !== _wordAudioSeq || gen !== _speechGeneration) return;
                fallbackStarted = true;
                clearSpeechTimers();
                if (_wordAudio) {
                    try { _wordAudio.pause(); } catch (e) {}
                    _wordAudio = null;
                }
                // 不再回退浏览器合成：本地音频播放失败时静默，提示后续补 TTS 音频。
                // **故意不触发 onDone**：onDone 的语义是“真的念完了”，业务侧用它来决定何时换题；
                // 播不出声却立刻回调，会让题面只停留不到 1 秒就闪走（孩子根本来不及看）。
                // 每个带 onDone 的调用点都另有按字数估算的兜底计时，由它决定停留多久。
                console.warn('[audio] 本地音频播放失败，已跳过（不再合成）：', speechText, file);
            };

            const playOne = () => {
                if (seq !== _wordAudioSeq || gen !== _speechGeneration) return;
                if (App.get('state').get('paused')) return;
                const audio = new Audio(file);
                _wordAudio = audio;
                audio.preload = 'auto';
                // 两遍：第一遍慢，第二遍正常语速
                audio.playbackRate = (copies === 2 && firstPass.value) ? clamp(rate * FIRST_SLOW, 0.5, 1.15) : rate;
                let settled = false;
                let started = false;
                let watchdog = null;
                const finish = () => {
                    if (settled) return;
                    settled = true;
                    if (watchdog) clearTimeout(watchdog);
                    if (_wordAudio === audio) _wordAudio = null;
                    if (seq !== _wordAudioSeq || gen !== _speechGeneration) return;
                    copies--;
                    firstPass.value = false;
                    if (copies > 0) {
                        const id = setTimeout(playOne, gap);
                        _speechTimers.add(id);
                    } else if (typeof o.onDone === 'function') {
                        try { o.onDone(); } catch (e) {}
                    }
                };
                audio.onplaying = () => { started = true; };
                audio.onended = finish;
                audio.onerror = fallback;
                // 日志里的文件名按各自目录前缀裁剪，方便诊断是哪一套录音在响
                const logBase = kind === 'sentence' ? SENTENCE_AUDIO_BASE
                    : kind === 'pinyin' ? PINYIN_AUDIO_BASE
                    : kind === 'alphabet' ? ALPHABET_AUDIO_BASE
                    : (kind === 'word' && langPrefixOf(lang) === 'zh') ? PAIR_WORD_AUDIO_BASE
                    : WORD_AUDIO_BASE;
                logSpeech(speechText, lang, null, {
                    kind: kind || 'word', source: 'local-audio',
                    gender: recordedVoice(), file: file.slice(logBase.length), seq
                });
                const playPromise = audio.play();
                if (playPromise && typeof playPromise.catch === 'function') {
                    playPromise.catch(fallback);
                }
                // 某些 WebView 会让 play() 一直 pending 且不报错；不能因此永远不出声。
                watchdog = setTimeout(() => {
                    _speechTimers.delete(watchdog);
                    if (!settled && !started && seq === _wordAudioSeq && gen === _speechGeneration) fallback();
                }, 2500);
                _speechTimers.add(watchdog);
            };

            playOne();
            return true;
        }

        function speakText(text, lang, opts) {
            if (!text) return false;
            const o = opts || {};
            const speechText = normalizeSpeechText(text, lang);

            // 先让上一轮声音/定时器全部失效；录音清单返回后还要再次核对代次。
            forceStopSpeaking();
            const gen = _speechGeneration;

            // 本地音频优先级：英文 sentence / word / alphabet，中文拼音 alphabet
            const isZh = langPrefixOf(lang) === 'zh';
            const recordedKind = o.kind === 'sentence' ? 'sentence'
                : o.kind === 'word' ? 'word'
                : (o.kind === 'alphabet' ? (isZh ? 'pinyin' : 'alphabet') : '');

            // 没有本地录音的内容：不再回退浏览器合成，静默提示，等后续补 TTS 音频
            // 缺录音时只静默，**不触发 onDone**：onDone 代表“念完了”，
            // 缺录音却立刻回调会让换题提前到几百毫秒内，题面一闪而过。
            // 各调用点自带的「按字数估算朗读时长」兜底计时负责保持正常的停留节奏。
            const silentMissing = (reason) => {
                if (gen !== _speechGeneration) return;
                console.warn('[audio] 缺少本地音频，已跳过（不再合成）：', reason, { text, lang, kind: o.kind });
            };

            if (recordedKind) {
                const startManifest = () => {
                    if (gen !== _speechGeneration) return false;
                    const file = localAudioFile(speechText, lang, recordedKind);
                    if (file) return speakRecordedFile(text, lang, o, speechText, file, gen, recordedKind);
                    return silentMissing('manifest 中无此条目');
                };
                const manifestReady = recordedKind === 'sentence' ? _sentenceManifest
                    : recordedKind === 'word' ? (isZh ? _pairWordManifest : _wordManifest)
                    : recordedKind === 'pinyin' ? _pinyinManifest
                    : _alphabetManifest;
                if (manifestReady) return startManifest();
                const loadManifest = recordedKind === 'alphabet' ? loadAlphabetManifest
                    : (recordedKind === 'word' && isZh) ? loadPairWordManifest
                    : loadAudioManifest;
                loadManifest(recordedKind).then(() => startManifest()).catch(() => {
                    silentMissing('manifest 加载失败');
                });
                // 清单加载期间先返回 true；失败会静默提示，不会卡住出题流程。
                return true;
            }
            return silentMissing('该内容无本地录音目录');
        }

        function speakTwice(text, lang, opts) {
            const o = opts || {};
            // **读两遍**：中文保持同速；其它语言第一遍慢，第二遍正常语速。
            // 学字母也读两遍（只报字母本身，不读辅助/例词）。
            return speakText(text, lang, { ...o, twice: true });
        }
        function speak(text, lang, opts) {
            return speakText(text, lang, { ...(opts || {}), twice: false });
        }

    /** v2.6：成语纯语音 — 整条成语播放一次（本地音频优先，缺则静默） */
    function speakIdiom(text, lang, opts) {
        const isEnglishSentence = langPrefixOf(lang) === 'en'
            && String(text || '').trim().split(/\s+/).length >= 2;
        speak(text, lang, Object.assign(isEnglishSentence ? { kind: 'sentence' } : {}, opts || {}));
    }

    /** v2.6：成语重听 */
    function replayIdiom() {
        const st = App.get('state');
        const current = st.get('currentTarget');
        const text = (current && current.text)
                   || (st.get('phraseChars') || []).join(st.get('language') === 'en' ? ' ' : '');
        if (!text) return;
        speakIdiom(text, st.get('language') === 'en' ? 'en-US' : 'zh-CN');
    }

        /** Web Audio API 生成音效（无外部音频文件） */
        // ====== v2.6：SoundPack 驱动的音效系统 ======
        let _currentPackId = 'classic';
        let _audioCtx = null;

        /** Web Audio 单例 context（浏览器有并发数限制，必须复用） */
        function getCtx() {
            if (!_audioCtx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (!AC) return null;
                _audioCtx = new AC();
            }
            if (_audioCtx.state === 'suspended') {
                try { _audioCtx.resume(); } catch (e) {}
            }
            return _audioCtx;
        }

        // 首次用户手势解锁 AudioContext（移动端/浏览器自动播放策略）
        const _unlockAudio = () => {
            getCtx();
            ['pointerdown', 'touchstart', 'keydown'].forEach(e => document.removeEventListener(e, _unlockAudio, true));
            ['pointerdown', 'touchstart', 'keydown'].forEach(e => document.removeEventListener(e, _unlockAudio, false));
        };
        ['pointerdown', 'touchstart', 'keydown'].forEach(evt => {
            document.addEventListener(evt, _unlockAudio, { passive: true });
        });

        function getSoundPack(packId) {
            const list = (config.SOUND_PACKS || []);
            const found = list.find(p => p && p.id === packId);
            if (found) return found;
            // 兜底：classic
            return {
                id: 'classic', name: '经典', masterVolume: 0.8, unlocked: true,
                sounds: {
                    shoot: { type: 'osc', wave: 'sawtooth', f0: 800, f1: 200, dur: 0.15, vol: 0.15 },
                    hit: { type: 'osc', wave: 'triangle', notes: [523, 659, 784], step: 0.09, dur: 0.28, vol: 0.3 },
                    miss: { type: 'osc', wave: 'square', f: 110, dur: 0.3, vol: 0.18 },
                    combo: { type: 'arpeggio', notes: [660, 880, 1320, 1760], step: 0.07, dur: 0.35, vol: 0.25 },
                    ui: { type: 'click', dur: 0.06, vol: 0.2 },
                    levelUp: { type: 'arpeggio', notes: [523, 659, 784, 1047], step: 0.12, dur: 0.6, vol: 0.3 },
                    phrase: { type: 'tone', wave: 'sine', f: 600, dur: 0.2, vol: 0.25 }
                }
            };
        }

        function playSoundByKey(soundKey, params) {
            try {
                const ctx = getCtx();
                const p = params || {};
                const type = p.type || 'tone';
                const vol = (p.vol == null ? 0.3 : p.vol) * (getSoundPack(_currentPackId).masterVolume || 1);
                const dur = p.dur == null ? 0.25 : p.dur;
                const toneAt = (freq, start, d, wave, v, f1) => {
                    if (!ctx) return;
                    const o = ctx.createOscillator();
                    const g = ctx.createGain();
                    o.connect(g); g.connect(ctx.destination);
                    o.type = wave || 'sine';
                    o.frequency.value = freq;
                    if (f1 != null) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), start + (d == null ? dur : d));
                    g.gain.setValueAtTime(v == null ? vol : v, start);
                    g.gain.exponentialRampToValueAtTime(0.01, start + (d == null ? dur : d));
                    o.start(start); o.stop(start + (d == null ? dur : d));
                };
                if (type === 'osc' && Array.isArray(p.notes)) {
                    const start = ctx.currentTime;
                    p.notes.forEach((f, i) => toneAt(f, start + i * (p.step || 0.09), p.dur, p.wave, vol));
                } else if (type === 'osc') {
                    toneAt(p.f0 != null ? p.f0 : (p.f || 600), ctx.currentTime, p.dur, p.wave, vol, p.f1);
                } else if (type === 'tone') {
                    toneAt(p.f || 600, ctx.currentTime, dur, p.wave, vol);
                } else if (type === 'arpeggio') {
                    const start = ctx.currentTime;
                    (p.notes || [523, 659, 784]).forEach((f, i) => toneAt(f, start + i * (p.step || 0.12), p.dur, 'triangle', vol));
                } else if (type === 'click') {
                    toneAt(800, ctx.currentTime, p.dur || 0.06, 'square', vol);
                }
            } catch (e) {}
        }

        /** v2.6：按 SoundPack + 音效键播放 */
        function playSound(packIdOrKey, maybeKey) {
            try {
                let packId = _currentPackId;
                let key = maybeKey;
                if (typeof packIdOrKey === 'string' && maybeKey === undefined) {
                    // 兼容旧调用：playSound('success' | 'fail' | 'shoot')
                    const legacyMap = { success: 'hit', ok: 'hit', correct: 'hit', fail: 'miss', wrong: 'miss', shoot: 'shoot', combo: 'combo', ui: 'ui', levelUp: 'levelUp', phrase: 'phrase' };
                    key = legacyMap[packIdOrKey] || packIdOrKey;
                    packId = _currentPackId;
                }
                const pack = getSoundPack(packId);
                const sounds = pack.sounds || {};
                const p = sounds[key] || sounds.hit || { type: 'tone', wave: 'sine', f: 600, dur: 0.2, vol: 0.25 };
                playSoundByKey(key, p);
            } catch (e) {}
        }

        /** v2.6：切换当前音效包（关卡皮肤切换时调用） */
        function setSoundPack(packId) { _currentPackId = packId; }

        /** v2.6：获取当前音效包 id */
        function getSoundPackId() { return _currentPackId; }

        // 对外暴露
        exports.forceStop = forceStopSpeaking;
        exports.speakTwice = speakTwice;
        exports.speak = speak;
        exports.speakIdiom = speakIdiom;
        exports.replayIdiom = replayIdiom;
        exports.getSpeechLog = () => _speechLog.slice();
        exports.playSound = playSound;
        exports.playSoundByKey = playSoundByKey;
        exports.setSoundPack = setSoundPack;
        exports.getSoundPackId = getSoundPackId;

        // 兼容旧代码的全局函数名
        window.speakTwice = speakTwice;
        window.speak = speak;
        window.speakIdiom = speakIdiom;
        window.replayIdiom = replayIdiom;
        window.getSpeechLog = exports.getSpeechLog;
        window.playSound = playSound;
        window.playSoundByKey = playSoundByKey;
        window.setSoundPack = setSoundPack;
        window.getSoundPackId = getSoundPackId;
        window.forceStopSpeaking = forceStopSpeaking;
        window.playSound = playSound;

    });
})();
