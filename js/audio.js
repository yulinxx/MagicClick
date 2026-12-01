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

        /** 加载系统 voice 列表（Chrome 需要等 onvoiceschanged） */
        function loadVoices() {
            if (_voiceLoaded) return;
            const synth = window.speechSynthesis;
            if (!synth) return;

            const fill = () => {
                const v = synth.getVoices();
                if (v && v.length > 0) {
                    _voiceCache = v;
                    _voiceLoaded = true;
                }
            };
            fill();
            if (synth.onvoiceschanged !== undefined) {
                synth.onvoiceschanged = fill;
            }
            setTimeout(fill, 300);
            setTimeout(fill, 800);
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
        function logSpeech(text, lang, voice) {
            _speechLog.push({
                text: text,
                lang: lang,
                voice: voice ? voice.name : null,
                voiceLang: voice ? voice.lang : null
            });
            if (_speechLog.length > 50) _speechLog.shift();
        }

        // 朗读代次：每次 forceStop 递增，所有在途的延迟朗读据此失效
        let _speechGeneration = 0;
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
            clearSpeechTimers();
            try { window.speechSynthesis?.cancel(); } catch (e) {}
        }

        /** 根据语言 + 性别关键词匹配合适的系统 voice */
        function pickVoice(lang, gender) {
            const voices = getVoiceList();
            if (voices.length === 0) return null;

            const langPrefix = lang.startsWith('zh') ? 'zh' : (lang.startsWith('en') ? 'en' : null);
            if (!langPrefix) return voices[0];

            const langVoices = voices.filter(v => v.lang && v.lang.toLowerCase().startsWith(langPrefix));
            if (langVoices.length === 0) {
                // 中文缺失必须明确降级：退回英文音色会把拼音字母读成英文字母（如 b → "bee"）
                if (langPrefix === 'zh') { warnMissingVoice(lang); return null; }
                return voices[0];
            }

            const femaleKeywords = /tingting|sinji|meijia|hong|yunxi|fiona|samantha|victoria|karen|zira|hui-ting|mei-jia|yaoyao|tracy|moira|fiona/i;
            const maleKeywords   = /yunjian|hui|david|mark|daniel|fred|alex|tom|diego|aaron|arthur|brandon|peter/i;

            const target = gender === 'female' ? femaleKeywords : maleKeywords;
            const found = langVoices.find(v => target.test(v.name));
            return found || langVoices.find(v => !target.test(v.name)) || langVoices[0];
        }

        /** 读两遍（慢 + 稍慢） */
        function speakTwice(text, lang) {
            if (!window.speechSynthesis || !text) return;

            const voices = getVoiceList();
            const profile = config.VOICE_PROFILES[App.get('state').get('voiceProfile')]
                          || config.VOICE_PROFILES.teacher_female;
            const voice = pickVoice(lang, profile.gender);
            // 列表已就绪但没有中文音色：明确降级为不出声（pickVoice 已告警），不拿英文音色硬读
            if (!voice && voices.length > 0 && String(lang || '').toLowerCase().startsWith('zh')) return;
            logSpeech(text, lang, voice);

            forceStopSpeaking();

            const mkUtterance = (rateMul, pitchMul) => {
                const u = new SpeechSynthesisUtterance(text);
                u.lang = lang;
                u.rate = Math.max(0.1, Math.min(2.0, rateMul * profile.rate));
                u.pitch = Math.max(0, Math.min(2, pitchMul * profile.pitch));
                u.volume = 1.0;
                if (voice) u.voice = voice;
                return u;
            };

            const gen = _speechGeneration;
            const u1 = mkUtterance(1.25, 1.00);
            const u2 = mkUtterance(0.60, 1.00);

            u1.onend = () => scheduleSpeech(() => {
                try { window.speechSynthesis.speak(u2); } catch (e) {}
            }, 250, gen);
            u1.onerror = () => {};
            u2.onerror = () => {};

            scheduleSpeech(() => { try { window.speechSynthesis.speak(u1); } catch (e) {} }, 80, gen);
        }

    /** v2.6：通用单句 TTS（可用于整条成语等有意义文本） */
    function speak(text, lang) {
        if (!window.speechSynthesis || !text) return;

        const voices = getVoiceList();
        const profile = config.VOICE_PROFILES[App.get('state').get('voiceProfile')]
                      || config.VOICE_PROFILES.teacher_female;
        const voice = pickVoice(lang, profile.gender);
        // 列表已就绪但没有中文音色：明确降级为不出声（pickVoice 已告警）
        if (!voice && voices.length > 0 && String(lang || '').toLowerCase().startsWith('zh')) return;
        logSpeech(text, lang, voice);

        forceStopSpeaking();

        const gen = _speechGeneration;
        const u = new SpeechSynthesisUtterance(text);
        u.lang = lang;
        u.rate = Math.max(0.1, Math.min(2.0, profile.rate));
        u.pitch = Math.max(0, Math.min(2, profile.pitch));
        u.volume = 1.0;
        if (voice) u.voice = voice;
        u.onend = () => {};
        u.onerror = () => {};

        scheduleSpeech(() => { try { window.speechSynthesis.speak(u); } catch (e) {} }, 80, gen);
    }

    /** v2.6：成语纯语音 — 整条成语播放一次（方案 B：浏览器 TTS，开发期兜底） */
    function speakIdiom(text, lang) {
        speak(text, lang);
    }

    /** v2.6：成语重听 */
    function replayIdiom() {
        const st = App.get('state');
        const text = (st.get('currentTarget') && st.get('currentTarget').text)
                   || (st.get('phraseChars') || []).join('');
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
                    p.notes.forEach((f, i) => toneAt(f, start + i * (p.step || 0.09), p.dur, p.wave, p.vol));
                } else if (type === 'osc') {
                    toneAt(p.f0 != null ? p.f0 : (p.f || 600), ctx.currentTime, p.dur, p.wave, vol, p.f1);
                } else if (type === 'tone') {
                    toneAt(p.f || 600, ctx.currentTime, dur, p.wave, vol);
                } else if (type === 'arpeggio') {
                    const start = ctx.currentTime;
                    (p.notes || [523, 659, 784]).forEach((f, i) => toneAt(f, start + i * (p.step || 0.12), p.dur, 'triangle', p.vol));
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
