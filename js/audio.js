// ====== audio.js — 本地音频播放 + Web Audio 音效 ======
// buildSpeakUrl 不做顶层静态 import：部分单测夹具用 eval / vm.runInNewContext 按 Script
// 解析本文件，静态 import 声明会触发语法错误。改为首次远程朗读时动态加载并缓存——
// 夹具从不配置 SPEECH_ENDPOINT，不会走到这条路径；浏览器/Vite 构建正常处理动态 import。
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
        // 新增多目录 manifest（懒加载）
        const _zhCharsManifest = null, _zhCharsManifestPromise = null;
        const _zhWordsManifest = null, _zhWordsManifestPromise = null;
        const _zhIdiomsManifest = null, _zhIdiomsManifestPromise = null;
        const _zhPhrasesManifest = null, _zhPhrasesManifestPromise = null;
        const _zhPoemsManifest = null, _zhPoemsManifestPromise = null;
        const _zhNumbersManifest = null, _zhNumbersManifestPromise = null;
        const _enWordPairsManifest = null, _enWordPairsManifestPromise = null;
        const _speechTimers = new Set();
        // 浏览器语音合成兜底：本地录音缺失 / 播放失败时用系统 TTS 念出，
        // 保证每个模式都能出声（录音仍然优先）。_ttsUtterance 供 forceStop 取消。
        let _ttsUtterance = null;
        // 远程合成请求控制器：forceStop 时主动 abort（超时回退时不 abort，让后台暖缓存）。
        let _remoteController = null;
        let _releaseRecordedFile = null;

        function clearSpeechTimers() {
            _speechTimers.forEach(id => clearTimeout(id));
            _speechTimers.clear();
        }

        function synthAvailable() {
            return typeof window !== 'undefined' && !!window.speechSynthesis
                && typeof window.SpeechSynthesisUtterance === 'function';
        }

        function cancelTTS() {
            if (!synthAvailable()) return;
            try { window.speechSynthesis.cancel(); } catch (e) {}
            _ttsUtterance = null;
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
            if (_releaseRecordedFile) {
                const release = _releaseRecordedFile;
                _releaseRecordedFile = null;
                release();
            }
            clearSpeechTimers();
            cancelTTS();
            if (_remoteController) {
                try { _remoteController.abort(); } catch (e) {}
                _remoteController = null;
            }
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

        /**
         * 当前录音音色（female / male）。
         * 统一规则：使用/提问播报默认女声；点击答对/最终再报由调用方传入 male。
         * preferredGender 优先；未指定时默认女声（不再跟随旧设置切换）。
         */
        function recordedVoice(preferredGender) {
            const v = String(preferredGender || '').toLowerCase();
            if (RECORDED_VOICES.includes(v)) return v;
            return DEFAULT_RECORDED_VOICE;
        }

        function resolveRecordedFile(value, preferredGender) {
            if (typeof value === 'string') return value;
            if (value && typeof value === 'object') {
                const want = recordedVoice(preferredGender);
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

        /**
         * 浏览器语音合成兜底：本地录音缺失或播放失败时调用，保证每个模式都能出声。
         * 录音仍然优先；仅在没有可用本地音频时才走到这里。
         * 返回 true 表示已尝试启动合成，false 表示当前环境不支持合成（此时保持静默）。
         */
        function speakWithTTS(text, lang, opts, gen) {
            if (!synthAvailable()) return false;
            const synth = window.speechSynthesis;
            const o = opts || {};
            const speechText = normalizeSpeechText(text, lang);
            if (!speechText) return false;
            const chineseCalm = chineseCalmDefaults(lang, o);
            const rawRate = o.rate != null ? Number(o.rate) : null;
            const baseRate = clamp(rawRate || (chineseCalm ? CHINESE_SPEECH_RATE : 0.94), 0.75, 1.15);
            const gap = o.gap == null ? 300 : o.gap;
            let copies = o.twice === false ? 1 : 2;
            const FIRST_SLOW = chineseCalm ? 1 : 0.8;
            let firstPass = true;
            let settled = false;

            const pickVoice = () => {
                try {
                    const voices = synth.getVoices() || [];
                    const prefix = langPrefixOf(lang);
                    const inLang = voices.filter(v => v.lang && prefix && v.lang.toLowerCase().startsWith(prefix));
                    const pool = inLang.length ? inLang : voices;
                    const want = String(o.gender || '').toLowerCase();
                    const nameOf = (v) => String((v && (v.name || v.voiceURI)) || '').toLowerCase();
                    const isFemale = (v) => /female|woman|girl|ting-?ting|huihui|yaoyao|samantha|victoria|karen|tessa|fiona|serena|ava|allison|susan|lili|xiaoxiao|xiaoyi|jiajia|siti/.test(nameOf(v));
                    const isMale = (v) => /male|man|boy|kangkang|yunyang|li-?mu|daniel|alex|thomas|yunjian|yunxi|yunyang|hanhan|zhiwei|bobo/.test(nameOf(v));
                    if (want === 'female') return pool.find(isFemale) || inLang[0] || null;
                    if (want === 'male') return pool.find(isMale) || inLang[0] || null;
                    return inLang[0] || null;
                } catch (e) { return null; }
            };

            const playOne = () => {
                if (settled || gen !== _speechGeneration) { settled = true; return; }
                try {
                    if (App.get('state').get('paused')) { settled = true; return; }
                } catch (e) {}
                const utter = new window.SpeechSynthesisUtterance(speechText);
                utter.lang = lang || (langPrefixOf(lang) === 'zh' ? 'zh-CN' : 'en-US');
                const v = pickVoice();
                if (v) utter.voice = v;
                utter.rate = (copies === 2 && firstPass) ? clamp(baseRate * FIRST_SLOW, 0.5, 1.15) : baseRate;
                utter.pitch = o.pitch != null ? Number(o.pitch) : 1;
                utter.onend = () => {
                    if (settled || gen !== _speechGeneration) { settled = true; return; }
                    copies--;
                    firstPass = false;
                    if (copies > 0) {
                        const id = setTimeout(playOne, gap);
                        _speechTimers.add(id);
                    } else {
                        settled = true;
                        _ttsUtterance = null;
                        if (typeof o.onDone === 'function') { try { o.onDone(); } catch (e) {} }
                    }
                };
                utter.onerror = () => { settled = true; _ttsUtterance = null; };
                _ttsUtterance = utter;
                logSpeech(speechText, lang, v, { kind: o.kind || 'word', source: 'browser-tts', gender: o.gender || null, seq: _wordAudioSeq });
                synth.speak(utter);
            };

            playOne();
            return true;
        }

        const WORD_AUDIO_BASE = 'assets/audio/en-words/';
        const PAIR_WORD_AUDIO_BASE = 'assets/audio/zh-word-pairs/';
        const SENTENCE_AUDIO_BASE = 'assets/audio/en-sentences/';
        const PINYIN_AUDIO_BASE = 'assets/audio/zh-pinyin/';
        const ALPHABET_AUDIO_BASE = 'assets/audio/en-alphabet/';
        // 新增中文多目录（边缘-tts 全量生成后填充）
        const ZH_CHARS_BASE = 'assets/audio/zh-chars/';
        const ZH_WORDS_BASE = 'assets/audio/zh-words/';
        const ZH_IDIOMS_BASE = 'assets/audio/zh-idioms/';
        const ZH_PHRASES_BASE = 'assets/audio/zh-phrases/';
        const ZH_POEMS_BASE = 'assets/audio/zh-poems/';
        const ZH_NUMBERS_BASE = 'assets/audio/zh-numbers/';
        const EN_WORD_PAIRS_BASE = 'assets/audio/en-word-pairs/';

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
            const pending = sentence ? _sentenceManifestPromise : (pinyin ? _pinyinManifestPromise : _wordManifestPromise);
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

        // ====== 多目录统一加载 ======
        // 每个目录的 manifest 里可能用 words / sentences / letters / pinyin 作为 key。
        // 这里统一读取时取第一个存在的条目集合。
        function _loadManifestImpl(baseUrl, varRef, promiseRef, label) {
            if (promiseRef.value) return promiseRef.value;
            promiseRef.value = fetch(baseUrl + 'manifest.json', { cache: 'force-cache' })
                .then(r => {
                    if (!r.ok) throw new Error(label + ' HTTP ' + r.status);
                    return r.json();
                })
                .then(data => {
                    varRef.value = {};
                    if (data) {
                        for (const k of ['words', 'sentences', 'letters', 'pinyin']) {
                            if (data[k]) { varRef.value = data[k]; break; }
                        }
                    }
                    return varRef.value;
                })
                .catch(err => {
                    varRef.value = {};
                    console.warn('[audio] ' + label + ' 录音清单加载失败，已静默跳过', err);
                    return varRef.value;
                });
            return promiseRef.value;
        }

        function _mkLoader(varObj, promiseObj, base, label) {
            return () => _loadManifestImpl(base, varObj, promiseObj, label);
        }

        // 用对象包装让函数内部能通过 .value 访问外部 var
        var _zcv = { value: _zhCharsManifest }, _zcp = { value: _zhCharsManifestPromise };
        var _zwv = { value: _zhWordsManifest }, _zwp = { value: _zhWordsManifestPromise };
        var _ziv = { value: _zhIdiomsManifest }, _zip = { value: _zhIdiomsManifestPromise };
        var _zpv = { value: _zhPhrasesManifest }, _zpp = { value: _zhPhrasesManifestPromise };
        var _zov = { value: _zhPoemsManifest }, _zop = { value: _zhPoemsManifestPromise };
        var _znv = { value: _zhNumbersManifest }, _znp = { value: _zhNumbersManifestPromise };
        var _ewv = { value: _enWordPairsManifest }, _ewp = { value: _enWordPairsManifestPromise };

        function loadZhChars() { return _mkLoader(_zcv, _zcp, ZH_CHARS_BASE, 'zh-chars')(); }
        function loadZhWords() { return _mkLoader(_zwv, _zwp, ZH_WORDS_BASE, 'zh-words')(); }
        function loadZhIdioms() { return _mkLoader(_ziv, _zip, ZH_IDIOMS_BASE, 'zh-idioms')(); }
        function loadZhPhrases() { return _mkLoader(_zpv, _zpp, ZH_PHRASES_BASE, 'zh-phrases')(); }
        function loadZhPoems() { return _mkLoader(_zov, _zop, ZH_POEMS_BASE, 'zh-poems')(); }
        function loadZhNumbers() { return _mkLoader(_znv, _znp, ZH_NUMBERS_BASE, 'zh-numbers')(); }
        function loadEnWordPairs() { return _mkLoader(_ewv, _ewp, EN_WORD_PAIRS_BASE, 'en-word-pairs')(); }

        // 目录表：dirKey → { base, getManifest, load, manifestObj }
        // manifestObj 是包装对象，让 getManifest 能读到最新值
        const DIR_TABLE = {
            'en-alphabet':    { base: ALPHABET_AUDIO_BASE,    getManifest: () => _alphabetManifest,     load: loadAlphabetManifest },
            'en-words':       { base: WORD_AUDIO_BASE,         getManifest: () => _wordManifest,         load: () => loadAudioManifest('word') },
            'en-sentences':   { base: SENTENCE_AUDIO_BASE,     getManifest: () => _sentenceManifest,     load: () => loadAudioManifest('sentence') },
            'en-word-pairs':  { base: EN_WORD_PAIRS_BASE,      getManifest: () => _ewv.value,            load: loadEnWordPairs },
            'zh-pinyin':      { base: PINYIN_AUDIO_BASE,       getManifest: () => _pinyinManifest,       load: () => loadAudioManifest('pinyin') },
            'zh-word-pairs':  { base: PAIR_WORD_AUDIO_BASE,    getManifest: () => _pairWordManifest,     load: loadPairWordManifest },
            'zh-chars':       { base: ZH_CHARS_BASE,           getManifest: () => _zcv.value,            load: loadZhChars },
            'zh-words':       { base: ZH_WORDS_BASE,           getManifest: () => _zwv.value,            load: loadZhWords },
            'zh-idioms':      { base: ZH_IDIOMS_BASE,          getManifest: () => _ziv.value,            load: loadZhIdioms },
            'zh-phrases':     { base: ZH_PHRASES_BASE,         getManifest: () => _zpv.value,            load: loadZhPhrases },
            'zh-poems':       { base: ZH_POEMS_BASE,           getManifest: () => _zov.value,            load: loadZhPoems },
            'zh-numbers':     { base: ZH_NUMBERS_BASE,         getManifest: () => _znv.value,            load: loadZhNumbers },
        };

        /** 录音 manifest key：英文查找统一小写；其余保留大小写。 */
        function recordedLookupKeys(dirKey, text) {
            const trimmed = String(text == null ? '' : text).trim();
            if (!trimmed) return [];
            if (dirKey === 'en-alphabet') return [trimmed.toLowerCase()];

            if (dirKey === 'en-words' || dirKey === 'en-word-pairs' || dirKey === 'en-sentences') {
                const lower = trimmed.toLowerCase();
                const out = [lower];
                // 常见归一化：去尾标点（dialogue 有 "Hello!"，manifest 可能是 "hello"）
                const noEndPunct = lower.replace(/[.!?。！？]+$/g, '').trim();
                if (noEndPunct && !out.includes(noEndPunct)) out.push(noEndPunct);
                // 合成词空格/连字符归一化（data: "apple juice" -> manifest: "applejuice"）
                const compact = lower.replace(/[\s-]+/g, '');
                if (compact && !out.includes(compact)) out.push(compact);
                const compactNoEnd = noEndPunct.replace(/[\s-]+/g, '');
                if (compactNoEnd && !out.includes(compactNoEnd)) out.push(compactNoEnd);
                // 仅保留字母数字空格再折叠（兼容 smart quote / 省略号等）
                const plain = lower.replace(/['’]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
                if (plain && !out.includes(plain)) out.push(plain);
                const plainNoEnd = noEndPunct.replace(/['’]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
                if (plainNoEnd && !out.includes(plainNoEnd)) out.push(plainNoEnd);
                return out;
            }

            return [trimmed];
        }

        function recordedLookupKey(dirKey, text) {
            return recordedLookupKeys(dirKey, text)[0] || '';
        }

        function lookupManifestValue(manifest, dirKey, text) {
            if (!manifest) return null;
            const keys = recordedLookupKeys(dirKey, text);
            for (const key of keys) {
                if (key && Object.prototype.hasOwnProperty.call(manifest, key)) return manifest[key];
            }
            return null;
        }

        /** 根据 text + lang + explicitKind 返回候选目录数组（按优先级） */
        function inferDirKeys(text, lang, explicitKind) {
            const trimmed = String(text || '').trim();
            if (!trimmed) return [];
            const prefix = langPrefixOf(lang);
            const out = [];

            // 显式指定 kind：映射到目录
            if (explicitKind) {
                if (explicitKind === 'sentence') out.push(prefix === 'zh' ? 'zh-phrases' : 'en-sentences');
                else if (explicitKind === 'word') {
                    if (prefix === 'zh') out.push('zh-word-pairs');
                    else if (prefix === 'en') { out.push('en-words'); out.push('en-word-pairs'); }
                }
                else if (explicitKind === 'alphabet') out.push(prefix === 'zh' ? 'zh-pinyin' : 'en-alphabet');
                else if (explicitKind === 'pinyin') out.push('zh-pinyin');
            }

            // 按特征追加候选（低优先级）
            if (prefix === 'zh') {
                const hasHanzi = /[\u4e00-\u9fff]/.test(trimmed);
                const isAllDigits = /^-?\d+(\.\d+)?$/.test(trimmed);
                const isAllHanzi = /^[\u4e00-\u9fff]+$/.test(trimmed);
                const hasPunct = /[。！？，；：、]/.test(trimmed);
                const len = trimmed.length;

                if (isAllDigits) out.push('zh-numbers');
                if (/^[a-zA-ZüÜ]+$/.test(trimmed)) out.push('zh-pinyin');
                if (isAllHanzi && len === 1) out.push('zh-chars');
                if (isAllHanzi && len >= 2 && len <= 3) { out.push('zh-word-pairs'); out.push('zh-words'); out.push('zh-chars'); }
                if (isAllHanzi && len === 4 && !hasPunct) { out.push('zh-idioms'); out.push('zh-phrases'); out.push('zh-words'); }
                if (isAllHanzi && len >= 5) { out.push('zh-phrases'); out.push('zh-poems'); }
                if (hasHanzi && hasPunct) { out.push('zh-poems'); out.push('zh-phrases'); }
                // 数字读法（如 "二分之一" / "上午七点零五分"）也可能落在 zh-numbers
                if (hasHanzi) out.push('zh-numbers');
            } else if (prefix === 'en') {
                const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
                if (/^[A-Za-z]$/.test(trimmed)) out.push('en-alphabet');
                if (/^[A-Za-z]+$/.test(trimmed)) { out.push('en-words'); out.push('en-word-pairs'); }
                if (wordCount >= 2) out.push('en-sentences');
            }

            // 去重，保持顺序
            return [...new Set(out)];
        }

        /** 按 dirKeys 顺序查找本地音频文件（懒加载 manifest） */
        async function findLocalAudio(text, lang, dirKeys, preferredGender) {
            for (const dirKey of dirKeys) {
                const entry = DIR_TABLE[dirKey];
                if (!entry) continue;
                const manifest = entry.getManifest();
                if (!manifest) {
                    try { await entry.load(); } catch (e) { continue; }
                }
                const m = entry.getManifest();
                if (!m) continue;

                const value = lookupManifestValue(m, dirKey, text);
                if (!value) continue;
                const file = resolveRecordedFile(value, preferredGender);
                if (!file) continue;
                if (!/\.(mp3|m4a)$/i.test(file)) continue;
                return entry.base + file;
            }
            return '';
        }

        function speakRecordedFile(text, lang, o, speechText, file, gen, kind, gender) {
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
            let fileReleased = false;
            const releaseFile = () => {
                if (fileReleased) return;
                fileReleased = true;
                if (typeof file === 'string' && file.startsWith('blob:')) {
                    try { URL.revokeObjectURL(file); } catch (e) {}
                }
                if (_releaseRecordedFile === releaseFile) _releaseRecordedFile = null;
            };
            _releaseRecordedFile = releaseFile;

            const fallback = () => {
                if (fallbackStarted || seq !== _wordAudioSeq || gen !== _speechGeneration) return;
                fallbackStarted = true;
                releaseFile();
                clearSpeechTimers();
                if (_wordAudio) {
                    try { _wordAudio.pause(); } catch (e) {}
                    _wordAudio = null;
                }
                // 本地音频播放失败 → 回退浏览器语音合成（录音仍然优先）。
                // 合成念完会正常触发 onDone；若环境不支持合成则保持静默、不触发 onDone，
                // 由业务侧按字数估算的兜底计时决定停留节奏（避免题面一闪而过）。
                console.warn('[audio] 本地音频播放失败，回退语音合成：', speechText, file);
                if (!speakWithTTS(speechText, lang, o, gen)) {
                    /* 合成不可用：静默，不触发 onDone */
                }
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
                    } else {
                        releaseFile();
                        if (typeof o.onDone === 'function') {
                            try { o.onDone(); } catch (e) {}
                        }
                    }
                };
                audio.onplaying = () => { started = true; };
                audio.onended = finish;
                // 浏览器偶尔在 onended 之后补发 error / play rejection；已正常结束就不能再清空下一遍或 onDone。
                audio.onerror = () => { if (settled) return; fallback(); };
                // 日志里的文件名按各自目录前缀裁剪，方便诊断是哪一套录音在响
                const logBase = kind === 'sentence' ? SENTENCE_AUDIO_BASE
                    : kind === 'pinyin' ? PINYIN_AUDIO_BASE
                    : kind === 'alphabet' ? ALPHABET_AUDIO_BASE
                    : (kind === 'word' && langPrefixOf(lang) === 'zh') ? PAIR_WORD_AUDIO_BASE
                    : WORD_AUDIO_BASE;
                logSpeech(speechText, lang, null, {
                    kind: kind || 'word', source: 'local-audio',
                    gender: recordedVoice(gender), file: file.slice(logBase.length), seq
                });
                const playPromise = audio.play();
                if (playPromise && typeof playPromise.catch === 'function') {
                    playPromise.catch(() => { if (!settled) fallback(); });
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
            const o = Object.assign({}, opts || {});
            const speechText = normalizeSpeechText(text, lang);
            const gender = recordedVoice(o.gender);
            o.gender = gender; // 统一规则：默认女声（使用中），报对/最终再报显式传 male

            // 先让上一轮声音/定时器全部失效；录音清单返回后还要再次核对代次。
            forceStopSpeaking();
            const gen = _speechGeneration;

            // 远程优先：配置了 SPEECH_ENDPOINT 时走远程合成，失败/超时回退。
            // 空端点 = 不启用远程，直接走本地/浏览器合成，行为与现状一致。
            const audioCfg = config.audio || {};
            if (audioCfg.SPEECH_ENDPOINT) {
                return speakRemote(speechText, text, lang, o, gen);
            }
            return playLocal(speechText, text, lang, o, gen);
        }

        /** 本地 manifest 录音优先，缺则浏览器合成（原有行为，抽离供远程回退复用）。 */
        function playLocal(speechText, text, lang, o, gen) {
            const gender = o.gender;
            // 推断候选目录数组（按优先级轮询）
            const dirKeys = inferDirKeys(text, lang, o.kind);

            // 缺本地录音时回退浏览器语音合成，保证每个模式都能出声（录音仍然优先）。
            const silentMissing = (reason) => {
                if (gen !== _speechGeneration) return;
                console.warn('[audio] 缺少本地音频，回退语音合成：', reason, { text, lang, dirKeys });
                speakWithTTS(text, lang, o, gen);
            };

            if (!dirKeys.length) {
                silentMissing('无法推断录音目录');
                return false;
            }

            // 用第一个 dirKey 推 kind（用于 speakRecordedFile 的 gap 调整和日志）
            const firstDir = dirKeys[0] || '';
            const primaryKind = firstDir.includes('sentences')
                || firstDir === 'zh-phrases' || firstDir === 'zh-poems' ? 'sentence'
                : firstDir === 'zh-pinyin' || firstDir === 'en-alphabet' ? 'alphabet'
                : 'word';

            const tryPlay = (file) => {
                if (gen !== _speechGeneration) return false;
                if (!file) { silentMissing('manifest 中无此条目（已查 ' + dirKeys.join(',') + '）'); return false; }
                return speakRecordedFile(text, lang, o, speechText, file, gen, primaryKind, gender);
            };

            // 同步快速路径：manifest 已加载的直接查
            for (const dk of dirKeys) {
                const entry = DIR_TABLE[dk];
                if (entry && entry.getManifest()) {
                    const m = entry.getManifest();
                    const value = lookupManifestValue(m, dk, speechText);
                    if (value) {
                        const file = resolveRecordedFile(value, gender);
                        if (file && /\.(mp3|m4a)$/i.test(file)) {
                            return tryPlay(entry.base + file);
                        }
                    }
                }
            }

            // 异步路径：manifest 还没加载 → 逐个懒加载后查
            findLocalAudio(speechText, lang, dirKeys, gender).then(file => tryPlay(file)).catch(() => {
                silentMissing('manifest 加载失败');
            });
            return true;
        }

        /**
         * 远程合成优先：fetch /speak 拿 mp3 → 转 blob URL 走 speakRecordedFile
         * （复用两遍/语速/看门狗/onDone）。首字节超时（默认 800ms）先回退浏览器合成出声，
         * 但不 abort fetch——让服务端继续合成写缓存，二次请求命中秒播。
         * 远程失败 / 非音频响应 / 体积过小 → 回退；USE_LOCAL_AUDIO 时先试本地录音。
         */
        let _buildSpeakUrlPromise = null;
        function loadBuildSpeakUrl() {
            // 懒加载并缓存纯函数（首次远程朗读时才加载；夹具不配置端点，不会走到这里）。
            if (!_buildSpeakUrlPromise) {
                _buildSpeakUrlPromise = import('./audio-url.mjs').then(m => m.buildSpeakUrl);
            }
            return _buildSpeakUrlPromise;
        }

        function speakRemote(speechText, text, lang, o, gen) {
            const audioCfg = config.audio || {};

            const dirKeys = inferDirKeys(text, lang, o.kind);
            const firstDir = dirKeys[0] || '';
            const primaryKind = firstDir.includes('sentences')
                || firstDir === 'zh-phrases' || firstDir === 'zh-poems' ? 'sentence'
                : firstDir === 'zh-pinyin' || firstDir === 'en-alphabet' ? 'alphabet'
                : 'word';

            let done = false;
            const controller = new AbortController();
            _remoteController = controller;

            const fallback = () => {
                if (done || gen !== _speechGeneration) return;
                done = true;
                if (audioCfg.USE_LOCAL_AUDIO) { playLocal(speechText, text, lang, o, gen); return; }
                if (!speakWithTTS(text, lang, o, gen)) {
                    if (typeof o.onDone === 'function') { try { o.onDone(); } catch (e) {} }
                }
            };

            // 首字节超时：先出声；不 abort（后台暖缓存，二次命中秒播）
            const timer = setTimeout(fallback, audioCfg.REMOTE_TIMEOUT_MS || 800);
            _speechTimers.add(timer);

            loadBuildSpeakUrl()
                .then(buildSpeakUrl => buildSpeakUrl(audioCfg.SPEECH_ENDPOINT, speechText, lang, o.gender))
                .then(url => {
                    if (!url) { fallback(); return null; }
                    return fetch(url, { signal: controller.signal }).then(res => ({ res, url }));
                })
                .then(async (got) => {
                    if (!got) return;
                    const { res, url } = got;
                    if (done || gen !== _speechGeneration) return; // 已回退或代次失效，忽略（服务端仍会缓存）
                    const ct = res.headers.get('content-type') || '';
                    if (!res.ok || !/^audio\//i.test(ct)) { fallback(); return; }
                    const buf = await res.arrayBuffer();
                    if (done || gen !== _speechGeneration) return;
                    if (buf.byteLength < 200) { fallback(); return; }
                    // 拿到有效音频：取消超时回退，播放
                    clearTimeout(timer); _speechTimers.delete(timer);
                    done = true;
                    const objectUrl = URL.createObjectURL(new Blob([buf], { type: ct }));
                    logSpeech(speechText, lang, null, { kind: primaryKind, source: 'remote-tts', gender: o.gender, url });
                    speakRecordedFile(text, lang, o, speechText, objectUrl, gen, primaryKind, o.gender);
                })
                .catch(() => {
                    if (controller.signal.aborted) return; // forceStop 主动取消，不回退
                    fallback();
                });

            return true;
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
        const round = App.get('orderedRound').current();
        const text = (current && current.text)
                   || (round ? round.expected.join(st.get('language') === 'en' ? ' ' : '') : '');
        if (!text) return;
        speakIdiom(text, st.get('language') === 'en' ? 'en-US' : 'zh-CN');
    }

        /** Web Audio API 生成音效（无外部音频文件） */
        // ====== v2.6：SoundPack 驱动的音效系统 ======
        let _currentPackId = 'classic';
        let _audioCtx = null;

        /** 每次答题随机选一个轻快、短促的变体；保留当前音效包自己的原声。 */
        const CORRECT_SOUND_VARIANTS = [
            { type: 'arpeggio', notes: [523, 659, 784], step: 0.08, dur: 0.18, vol: 0.24 },       // 欢快三音
            { type: 'arpeggio', notes: [587, 740, 880, 1175], step: 0.06, dur: 0.15, vol: 0.23 }, // 明亮四音
            { type: 'osc', wave: 'sine', f0: 520, f1: 980, dur: 0.16, vol: 0.22 },                // 泡泡上扬
            { type: 'osc', wave: 'triangle', f0: 660, f1: 1320, dur: 0.15, vol: 0.22 },           // 轻快 pop
            { type: 'tone', wave: 'sine', f: 784, dur: 0.2, vol: 0.22 },                          // 温暖铃声
            { type: 'arpeggio', notes: [440, 554, 659, 880], step: 0.055, dur: 0.13, vol: 0.22 }  // 快乐跳跃
        ];

        /** 点错也给反馈，但用短、低、轻的“再试一次”，不刺耳、不否定。 */
        const WRONG_SOUND_VARIANTS = [
            { type: 'tone', wave: 'sine', f: 329, dur: 0.16, vol: 0.14 },             // 温柔提示
            { type: 'osc', wave: 'sine', f0: 392, f1: 294, dur: 0.18, vol: 0.14 },    // 轻轻滑一下
            { type: 'arpeggio', notes: [392, 329], step: 0.07, dur: 0.12, vol: 0.14 },// 两个软音
            { type: 'tone', wave: 'triangle', f: 262, dur: 0.18, vol: 0.13 },         // 软软的“再来”
            { type: 'osc', wave: 'sine', f0: 300, f1: 360, dur: 0.12, vol: 0.12 },    // 小小摆动
            { type: 'tone', wave: 'sine', f: 349, dur: 0.14, vol: 0.13 }              // 柔和提醒
        ];

        function pickRandom(list) {
            return list[Math.floor(Math.random() * list.length)];
        }

        function randomSoundVariant(packSound, variants) {
            const choices = packSound ? [packSound, ...variants] : variants.slice();
            return pickRandom(choices);
        }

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
                id: 'classic', name: '经典', masterVolume: 0.8, access: { minTier: 'free' },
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
                // 兼容旧调用：playSound('success' | 'fail' | 'shoot')；两参数调用也统一别名。
                const legacyMap = { success: 'hit', ok: 'hit', correct: 'hit', fail: 'miss', wrong: 'miss', shoot: 'shoot', combo: 'combo', ui: 'ui', levelUp: 'levelUp', phrase: 'phrase' };
                if (typeof packIdOrKey === 'string' && maybeKey === undefined) {
                    key = legacyMap[packIdOrKey] || packIdOrKey;
                    packId = _currentPackId;
                } else if (typeof key === 'string') {
                    key = legacyMap[key] || key;
                }
                const pack = getSoundPack(packId);
                const sounds = pack.sounds || {};
                const packSound = sounds[key] || sounds.hit || { type: 'tone', wave: 'sine', f: 600, dur: 0.2, vol: 0.25 };
                let p = packSound;

                // 点对 / 点错 / 拼一拼每次随机换一种短音效，不只换视觉。
                if (key === 'hit' || key === 'phrase') {
                    p = randomSoundVariant(packSound, CORRECT_SOUND_VARIANTS);
                } else if (key === 'miss') {
                    p = randomSoundVariant(packSound, WRONG_SOUND_VARIANTS);
                }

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
