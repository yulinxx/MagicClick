// ====== audio.js — 语音合成 + Web Audio 音效 ======
(function () {
    'use strict';

    App.register('audio', function (exports, App) {
        const events = App.get('events');
        const config = App.get('config');

        let _voiceCache = [];
        let _voiceLoaded = false;

        // 缺失音色告警（每种语言只提示一次）与朗读诊断日志
        const _missingVoiceWarned = {};
        const _speechLog = [];

        // voice 列表就绪/变化时通知设置面板刷新下拉框
        const _voiceListeners = new Set();
        let _lastVoiceCount = -1;

        function notifyVoicesChanged() {
            const list = getVoiceList();
            _voiceListeners.forEach(fn => { try { fn(list); } catch (e) {} });
        }

        /** 加载系统 voice 列表（Chrome 需要等 onvoiceschanged） */
        function loadVoices() {
            if (_voiceLoaded) return;
            const synth = window.speechSynthesis;
            if (!synth) return;

            const fill = () => {
                const v = synth.getVoices();
                if (v && v.length > 0) {
                    const changed = !_voiceLoaded || v.length !== _lastVoiceCount;
                    _voiceCache = v;
                    _voiceLoaded = true;
                    _lastVoiceCount = v.length;
                    if (changed) notifyVoicesChanged();
                }
            };
            fill();
            if (synth.onvoiceschanged !== undefined) {
                synth.onvoiceschanged = fill;
            }
            setTimeout(fill, 300);
            setTimeout(fill, 800);
        }

        /** 监听系统音色就绪（用于设置面板动态填充；返回取消订阅函数） */
        function onVoicesChanged(fn) {
            if (typeof fn !== 'function') return () => {};
            _voiceListeners.add(fn);
            loadVoices();
            if (_voiceLoaded) { try { fn(getVoiceList()); } catch (e) {} }
            return () => _voiceListeners.delete(fn);
        }

        /** 当前可用 voice 列表（可能为空，表示浏览器尚未就绪） */
        function getVoiceList() {
            loadVoices();
            return _voiceCache.length > 0 ? _voiceCache : (window.speechSynthesis?.getVoices() || []);
        }

        /** 缺少目标语言音色时明确告警一次，避免静默用其它语言音色朗读 */
        function warnMissingVoice(lang) {
            if (_missingVoiceWarned[lang]) return;
            _missingVoiceWarned[lang] = true;
            console.warn('[audio] 当前设备缺少 ' + lang + ' 音色，已停止用其它语言音色朗读，以免把汉字/拼音读成外语；请安装对应语音包后刷新页面。');
        }

        /** 记录每次实际朗读的文本与音色，便于在控制台核对发音 */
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
            try { window.speechSynthesis?.cancel(); } catch (e) {}
        }

        // 系统自带的玩具/特效音色，不列入可选音色
        const NOVELTY_VOICE = /bad news|bahh|bells|boing|bubbles|cellos|jester|organ|superstar|trinoids|whisper|wobble|zarvox|albert|fred|ralph|kathy|junior|good news/i;

        function langPrefixOf(lang) {
            const l = String(lang || '').toLowerCase();
            return l.startsWith('zh') ? 'zh' : (l.startsWith('en') ? 'en' : null);
        }

        function voiceLangScore(voice, prefix) {
            const l = String((voice && voice.lang) || '').toLowerCase();
            if (!prefix || !l.startsWith(prefix)) return 0;
            if (prefix === 'zh') return l === 'zh-cn' ? 100 : 60;
            if (prefix === 'en') {
                if (l === 'en-us') return 100;
                if (['en-gb', 'en-au', 'en-ie', 'en-nz', 'en-za', 'en-ca'].includes(l)) return 80;
                return 60;
            }
            return 50;
        }

        function voiceQualityScore(voice, prefix) {
            const n = String((voice && voice.name) || '');
            let s = 0;
            // 在线 Google 音色依赖网络，且不同设备上的音质差异很大；自动选择时
            // 让位于本机稳定、清晰的音色。用户手动指定的音色仍始终优先。
            if (/google/i.test(n)) s += 8;
            if (/enhanced|premium|neural|natural/i.test(n)) s += 30;
            if (/siri/i.test(n)) s += 25;
            if (voice && voice.localService === true) s += 42;
            if (voice && voice.default) s += 5;
            if (NOVELTY_VOICE.test(n)) s -= 80;
            // 中文音色名里的中文说明可能表示多语言支持；英文音色不能靠这个加分，
            // 否则同一批系统音色会因本地化名称而不是朗读清晰度被选中。
            if (prefix === 'zh' && /[\u4e00-\u9fa5]/.test(n)) s += 5;
            // 英语启蒙优先选择清晰、稳定的经典系统音色，避免自动选到含混的角色音。
            if (prefix === 'en' && /samantha|serena|karen|moira|tessa|allison|ava|susan|zira/i.test(n)) s += 30;
            // 离线时进一步惩罚在线音色，避免整题没有声音。
            if (voice && voice.localService === false && typeof navigator !== 'undefined' && navigator.onLine === false) s -= 100;
            return s;
        }

        function voiceScore(voice, prefix) {
            return voiceLangScore(voice, prefix) * 10 + voiceQualityScore(voice, prefix);
        }

        // 设置页默认只展示少量高分音色，完整列表仅在用户主动展开时显示
        const RECOMMENDED_VOICE_LIMIT = 3;

        /** 某语言下真实可用的系统音色（去重、按推荐度排序） */
        function getVoiceOptionsFor(prefix) {
            const all = getVoiceList();
            const seen = new Set();
            const out = [];
            all.forEach(v => {
                if (!v || !v.lang) return;
                if (!voiceLangScore(v, prefix)) return;
                if (NOVELTY_VOICE.test(v.name || '')) return; // 不把玩具/特效音色给孩子选
                const key = `${v.name}|${v.lang}`;
                if (seen.has(key)) return;
                seen.add(key);
                out.push(v);
            });
            out.sort((a, b) => voiceScore(b, prefix) - voiceScore(a, prefix));
            return out;
        }

        /** 设置页音色列表：默认折叠低分音色，当前已选音色即使不在推荐区也保留 */
        function getVoiceChoices(prefix, currentName, showAll) {
            const all = getVoiceOptionsFor(prefix);
            const recommended = showAll ? all : all.slice(0, RECOMMENDED_VOICE_LIMIT);
            const selected = currentName ? all.find(v => v.name === currentName) : null;
            if (selected && !recommended.some(v => v.name === selected.name)) recommended.push(selected);
            return { options: recommended, total: all.length, recommendedCount: Math.min(RECOMMENDED_VOICE_LIMIT, all.length) };
        }

        /** 当前语言下用户显式选择的音色名（空 = 自动） */
        function selectedVoiceName(lang) {
            const key = langPrefixOf(lang) === 'zh' ? 'voiceZhName' : 'voiceEnName';
            const st = App.get('state');
            try { return (st && st.get(key)) || ''; } catch (e) { return ''; }
        }

        /** 选音色：显式选择优先；否则按「语言匹配 + 音质/可用性」自动挑最佳 */
        function pickVoice(lang, explicitName) {
            const prefix = langPrefixOf(lang);
            if (!prefix) return getVoiceList()[0] || null;
            const options = getVoiceOptionsFor(prefix);
            if (options.length === 0) {
                // 中文缺失必须明确降级：退回英文音色会把拼音字母读成英文字母（如 b → "bee"）
                if (prefix === 'zh') { warnMissingVoice(lang); return null; }
                return getVoiceList()[0] || null;
            }
            if (explicitName) {
                const hit = options.find(v => v.name === explicitName);
                if (hit) return hit;
            }
            return options[0];
        }

        function profileForVoice() {
            const st = App.get('state');
            const id = st && st.get('voiceProfile');
            return config.VOICE_PROFILES[id] || config.VOICE_PROFILES.teacher_female;
        }

        const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

        /* 中文默认音色校准：
           - 儿童友好但不夸张的音高，避免 pitch >1 造成“生硬/变声”；
           - 两遍朗读第一遍/第二遍保持同一语速，不再“先慢后快”；
           - 所有中文入口（找一找 / 拼句 / 拼音 / 关联词）共用同一基准。 */
        const CHINESE_SPEECH_RATE = 0.92;
        const CHINESE_SPEECH_PITCH = 1.0;

        function chineseCalmDefaults(lang, o, profile) {
            return langPrefixOf(lang) === 'zh'
                && o.rate == null
                && o.pitch == null
                && (!profile || !profile.id || profile.id === 'teacher_female');
        }

        function mkUtterance(text, lang, voice, rate, pitch) {
            const u = new SpeechSynthesisUtterance(text);
            u.lang = (voice && voice.lang) || lang;
            u.rate = clamp(Number(rate) || 1, 0.5, 1.6);
            u.pitch = clamp(Number(pitch) || 1, 0.8, 1.25); // 极端音高会明显失真
            u.volume = 1.0;
            if (voice) u.voice = voice;
            return u;
        }

        /**
         * 统一朗读入口。
         * - twice=true：自然语速读一遍，停顿后再稍慢重复（替代旧版 1.25x + 0.6x 的机械感）；
         *   中文默认音色下两遍保持同速，避免“先慢后快”。
         * - voiceName：显式指定音色（试听用）；不传则用当前语言保存的音色
         */
        /**
         * 送给 TTS 的文本一律经过这里。
         * 学字母时只允许出现「字母本身」：系统 TTS（macOS / iOS / Android）会把单独的大写
         * 字母念成 "capital A"（大写 A），所以单个英文字母统一转小写再朗读。
         * 小写单字母只会念字母名（a→/eɪ/、b→/biː/），不会附加任何大小写描述。
         * 这里不看 kind：只要是一个英文字母，就不存在说出 capital 的路径。
         */
        function normalizeSpeechText(text, lang) {
            const raw = String(text == null ? '' : text);
            if (langPrefixOf(lang) !== 'en') return raw;
            const one = raw.trim();
            if (!/^[A-Za-z]$/.test(one)) return raw;
            return one.toLowerCase();
        }

        const WORD_AUDIO_BASE = 'assets/audio/en-words/';
        const SENTENCE_AUDIO_BASE = 'assets/audio/en-sentences/';
        const PINYIN_AUDIO_BASE = 'assets/audio/zh-pinyin/';
        const ALPHABET_AUDIO_BASE = 'assets/audio/en-alphabet/';

        /**
         * 字母录音清单：和单词/口语同一套音色（en-US-AvaNeural）。
         * 有录音时完全不走系统 TTS，也就不存在 "capital X" 这种引擎差异。
         */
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
                    console.warn('[audio] alphabet 录音清单加载失败，改用系统语音', err);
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
                    console.warn('[audio] ' + kind + ' 录音清单加载失败，改用系统语音', err);
                    return sentence ? _sentenceManifest : (pinyin ? _pinyinManifest : _wordManifest);
                });
            if (sentence) _sentenceManifestPromise = promise;
            else if (pinyin) _pinyinManifestPromise = promise;
            else _wordManifestPromise = promise;
            return promise;
        }

        /** 英文单词/口语/字母/中文拼音录音按文本映射；未覆盖的内容继续走 TTS。 */
        function localAudioFile(text, lang, kind) {
            const pinyin = kind === 'pinyin';
            const sentence = kind === 'sentence';
            const englishWord = !pinyin && !sentence && kind === 'word';
            // 学字母：录音 key 就是单个小写字母，有录音时不再依赖系统 TTS
            if (kind === 'alphabet' && langPrefixOf(lang) === 'en') {
                if (!_alphabetManifest) return '';
                const key = String(text == null ? '' : text).trim().toLowerCase();
                if (!/^[a-z]$/.test(key)) return '';
                const file = _alphabetManifest[key];
                return typeof file === 'string' && /\.mp3$/i.test(file)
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
                const file = entries && entries[key];
                return typeof file === 'string' && /\.(mp3|m4a)$/i.test(file)
                    ? base + file : '';
            }
            if (langPrefixOf(lang) === 'zh' && pinyin) {
                if (!_pinyinManifest) return '';
                const key = String(text == null ? '' : text).trim().toLowerCase();
                if (!key) return '';
                const file = _pinyinManifest[key];
                return typeof file === 'string' && /\.(mp3|m4a)$/i.test(file)
                    ? PINYIN_AUDIO_BASE + file : '';
            }
            return '';
        }

        /* 部分拼音音节（ai / ang / zhi / ying …）暂没有单独录音。
           兜底时不要把裸拉丁拼音交给中文 TTS 按英文字母读；
           选一个拼音一致的中文同音字，让中文语音稳定地发出这个音节。
           已有 `assets/audio/zh-pinyin/*.m4a` 的音节仍优先用本地拼音录音。 */
        const PINYIN_SPEECH_FALLBACK = {
            a: '啊', o: '哦', e: '鹅', i: '衣', u: '乌', 'ü': '鱼',
            ai: '爱', ei: '誒', ui: '微', ao: '傲', ou: '偶', iu: '优',
            ie: '叶', 'üe': '月', er: '耳', an: '安', en: '恩', in: '因',
            un: '温', 'ün': '云', ang: '昂', eng: '鞥', ing: '英', ong: '翁',
            zhi: '纸', chi: '吃', shi: '狮', ri: '日', zi: '字', ci: '刺', si: '丝',
            yi: '衣', wu: '乌', yu: '鱼', ye: '叶', yue: '月', yuan: '圆',
            yin: '音', yun: '云', ying: '英',
            b: '波', p: '坡', m: '摸', f: '佛', d: '德', t: '特', n: '呢', l: '乐',
            g: '哥', k: '可', h: '喝', j: '鸡', q: '气', x: '西',
            zh: '之', ch: '吃', sh: '诗', r: '日', z: '字', c: '次', s: '丝'
        };

        function pinyinSpeechFallback(text) {
            const key = String(text == null ? '' : text).trim().toLowerCase();
            return PINYIN_SPEECH_FALLBACK[key] || key;
        }

        function speakSystemText(text, lang, o, speechText) {
            if (!window.speechSynthesis || !text) return false;
            const voices = getVoiceList();
            const profile = profileForVoice();
            const isAlphabet = o.kind === 'alphabet';
            const chineseCalm = chineseCalmDefaults(lang, o, profile);
            const voice = pickVoice(lang, o.voiceName != null ? o.voiceName : selectedVoiceName(lang));
            // 列表已就绪但没有中文音色：明确降级为不出声，不拿英文音色硬读
            if (!voice && voices.length > 0 && langPrefixOf(lang) === 'zh') return false;
            logSpeech(speechText, lang, voice, { kind: o.kind || 'text', source: 'system-tts' });

            forceStopSpeaking();
            const gen = _speechGeneration;
            // 字母名短、易混：比普通词语更慢、更清晰，第二遍再略慢。
            // 普通英文词也限制过快语速，避免儿童听到连读含糊的一整串。
            const requestedRate = o.rate != null ? Number(o.rate)
                : (chineseCalm ? CHINESE_SPEECH_RATE : (isAlphabet ? 0.72 : profile.rate));
            const rate = langPrefixOf(lang) === 'en' && !isAlphabet
                ? clamp(Math.min(requestedRate, 0.86), 0.6, 1)
                : requestedRate;
            const pitch = o.pitch != null ? o.pitch
                : (chineseCalm ? CHINESE_SPEECH_PITCH : (isAlphabet ? 1 : profile.pitch));
            const gap = o.gap == null ? (isAlphabet ? 480 : 380) : o.gap;
            const firstRateMul = chineseCalm ? 1 : (isAlphabet ? 0.78 : 0.82);   // 第一遍慢；中文默认保持同速

            const prefix = langPrefixOf(lang);
            const fallbackVoice = (prefix && voice)
                ? (getVoiceOptionsFor(prefix).find(v => v.name !== voice.name && v.localService) || null)
                : null;

            const speakOne = (rateMul, when, cb) => {
                const run = (v, retried) => {
                    if (gen !== _speechGeneration) return;
                    const u = mkUtterance(speechText, lang, v, rate * rateMul, pitch);
                    let done = false;
                    const finish = () => {
                        if (done) return;
                        done = true;
                        if (gen !== _speechGeneration) return;
                        if (cb) cb();
                    };
                    u.onend = finish;
                    u.onerror = () => {
                        if (done) return;
                        // 在线音色（如 Google）失败时，自动退回本机音色，避免整题没声音
                        if (!retried && fallbackVoice) { run(fallbackVoice, true); return; }
                        done = true;
                        if (gen !== _speechGeneration) return;
                        if (cb) cb();
                    };
                    try { window.speechSynthesis.speak(u); } catch (e) { finish(); }
                };
                scheduleSpeech(() => run(voice, false), when, gen);
            };

            // 全部朗读结束（且没有被新朗读打断）后通知调用方，
            // 让换题等后续动作等到念完，而不是固定延时把整首/整句掐断。
            const done = () => {
                if (gen !== _speechGeneration) return;
                if (typeof o.onDone === 'function') { try { o.onDone(); } catch (e) {} }
            };
            if (o.twice === false) {
                speakOne(1, 80, done);
            } else {
                // **读一遍 → 停顿 → 读第二遍**：中文默认 `firstRateMul=1` 保持同速；
                // 其它音色/语言仍为第一遍慢 → 第二遍正常语速。
                speakOne(firstRateMul, 80, () => speakOne(1, gap, done));
            }
            return true;
        }

        function speakRecordedFile(text, lang, o, speechText, file, gen, kind) {
            const seq = ++_wordAudioSeq;
            const gap = o.gap == null ? (kind === 'sentence' ? 420 : 300) : o.gap;
            const profile = profileForVoice();
            const chineseCalm = chineseCalmDefaults(lang, o, profile);
            const rawRate = o.rate != null ? Number(o.rate) : null;
            const rate = clamp(rawRate || (chineseCalm ? CHINESE_SPEECH_RATE : 0.94), 0.75, 1.15);
            let copies = o.twice === false ? 1 : 2;
            // **两遍朗读**：第一次 `rate*FIRST_SLOW`，第二次 `rate`。
            // 中文默认不切换“慢→快”，保持两遍同速；其它音色/语言沿用原慢重听。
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
                const spokenSpeech = kind === 'pinyin' ? pinyinSpeechFallback(speechText) : speechText;
                const fallbackOpts = { ...o, kind };
                if (!(langPrefixOf(lang) === 'zh' && chineseCalm)) {
                    fallbackOpts.rate = kind === 'sentence' ? 0.82 : 0.84;
                }
                // 中文默认音色不显式覆盖 rate/pitch，让 speakSystemText 用共享 0.92 / 1.0；
                // 其它音色/语言保留原兜底语速。
                speakSystemText(text, lang, fallbackOpts, spokenSpeech);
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
                    : kind === 'alphabet' ? ALPHABET_AUDIO_BASE : WORD_AUDIO_BASE;
                logSpeech(speechText, lang, null, {
                    kind: kind || 'word', source: 'local-audio',
                    file: file.slice(logBase.length), seq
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

            if (recordedKind) {
                const fallbackText = o.audioFallback || text;
                const fallbackSpeech = normalizeSpeechText(fallbackText, lang);
                const startManifest = () => {
                    if (gen !== _speechGeneration) return false;
                    const file = localAudioFile(speechText, lang, recordedKind);
                    if (file) return speakRecordedFile(text, lang, o, speechText, file, gen, recordedKind);
                    // `fallbackSpeech` 是裸拼音；没有本地录音时不把裸拉丁字母交给中文 TTS。
                    const spokenFallback = recordedKind === 'pinyin'
                        ? pinyinSpeechFallback(fallbackSpeech) : fallbackSpeech;
                    return speakSystemText(fallbackText, lang, o, spokenFallback);
                };
                const manifestReady = recordedKind === 'sentence' ? _sentenceManifest
                    : recordedKind === 'word' ? _wordManifest
                    : recordedKind === 'pinyin' ? _pinyinManifest
                    : _alphabetManifest;
                if (manifestReady) return startManifest();
                const loadManifest = recordedKind === 'alphabet' ? loadAlphabetManifest : loadAudioManifest;
                loadManifest(recordedKind).then(() => startManifest()).catch(() => {
                    if (gen !== _speechGeneration) return;
                    const spokenFallback = recordedKind === 'pinyin'
                        ? pinyinSpeechFallback(fallbackSpeech) : fallbackSpeech;
                    speakSystemText(fallbackText, lang, o, spokenFallback);
                });
                // 清单加载期间先返回 true；失败会自动回退 TTS，不会卡住出题流程。
                return true;
            }
            return speakSystemText(text, lang, o, speechText);
        }

        function speakTwice(text, lang, opts) {
            const o = opts || {};
            // **读两遍**：中文默认音色同速；其它音色/语言第一遍慢，第二遍正常语速。
            // 学字母也读两遍（只报字母本身，不读辅助/例词）。
            return speakText(text, lang, { ...o, twice: true });
        }
        function speak(text, lang, opts) {
            return speakText(text, lang, { ...(opts || {}), twice: false });
        }

        /** 试听某个真实音色（不改变当前设置） */
        function previewVoice(lang, explicitName) {
            const sample = langPrefixOf(lang) === 'en'
                ? 'Hello! Let us learn together.'
                : '小朋友，你好！我们一起来学习吧。';
            return speakText(sample, lang, { voiceName: explicitName || '', twice: false });
        }

    /** v2.6：成语纯语音 — 整条成语播放一次（方案 B：浏览器 TTS，开发期兜底） */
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
        exports.loadVoices = loadVoices;
        exports.onVoicesChanged = onVoicesChanged;
        exports.getVoiceList = getVoiceList;
        exports.getVoiceOptions = getVoiceOptionsFor;
        exports.getVoiceChoices = getVoiceChoices;
        exports.selectedVoiceName = selectedVoiceName;
        exports.previewVoice = previewVoice;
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
        window.loadVoices = loadVoices;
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
