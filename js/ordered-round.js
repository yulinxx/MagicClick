// ====== ordered-round.js — 有序拼合题的内容、候选与逐句进度 ======
// 动态飞行与静态槽位只负责呈现和输入，不各自维护诗句与当前 token。

(function () {
    'use strict';

    App.register('orderedRound', function (exports, _App) {
        let _session = null;
        let _options = null;

        const EN_COMPOUND_CUTS = {
            goodbye: [4]
        };

        function isPoemItem(item) {
            return !!(item && Array.isArray(item.lines) && item.lines.length > 0);
        }

        function charPinyins(text, pinyin) {
            const source = String(text || '').trim();
            if (!source) return [];
            const chars = Array.from(source);
            const raw = String(pinyin || '').trim();
            if (!raw) return chars.map(() => '');
            const parts = raw.split(/\s+/).filter(Boolean);
            return chars.map((_, index) => parts[index] || '');
        }

        function splitEnglishChunks(word) {
            const raw = String(word == null ? '' : word);
            const cuts = EN_COMPOUND_CUTS[raw.toLowerCase()];
            if (!cuts || !cuts.length) return [raw];
            const parts = [];
            let previous = 0;
            cuts.forEach(cut => {
                if (cut > previous && cut < raw.length) {
                    parts.push(raw.slice(previous, cut));
                    previous = cut;
                }
            });
            if (previous < raw.length) parts.push(raw.slice(previous));
            return parts.length ? parts : [raw];
        }

        function splitTokens(text, options) {
            const raw = String(text == null ? '' : text).trim();
            if (!raw) return [];
            if (options.wholeWord) return [raw];
            if (options.language === 'en') {
                const words = raw.split(/\s+/).filter(Boolean);
                if (options.chunkEnglishWords) {
                    return words.reduce((all, word) => all.concat(splitEnglishChunks(word)), []);
                }
                if (/\s/.test(raw)) return words;
                return splitEnglishChunks(raw);
            }
            if (/\s/.test(raw)) return raw.split(/\s+/).filter(Boolean);
            return Array.from(raw);
        }

        function pinyinsFor(target, display, tokens, options) {
            if (options.wholeWord) return [String((target && target.pinyin) || '').trim()];
            // 动态旧规则：token 与原文字符不能一一对应时不注入拼音。
            if (!options.alignAllPinyins && tokens.length !== Array.from(String(display || '')).length) {
                return tokens.map(() => '');
            }
            return charPinyins(display, target && target.pinyin);
        }

        function singleLine(target, display, options) {
            const tokens = options.wholeWord
                ? [String(display || '')]
                : splitTokens(display, options);
            return { text: String(display || ''), tokens, pinyins: pinyinsFor(target, display, tokens, options) };
        }

        function poemLines(target, display, _options) {
            const parts = String(display || '').split(/[。！？\n]+/).map(text => text.trim()).filter(Boolean);
            return target.lines.map((rawLine, index) => {
                const text = parts[index] || String(rawLine || '').trim();
                const tokens = Array.from(text);
                const pinyin = Array.isArray(target.pinyins) ? (target.pinyins[index] || '') : '';
                return { text, tokens, pinyins: charPinyins(text, pinyin) };
            });
        }

        function linesFor(target, display, options) {
            return isPoemItem(target) ? poemLines(target, display, options) : [singleLine(target, display, options)];
        }

        function candidateLines(target, item, display, options) {
            // 只有当前目标是静态古诗时，其它诗作才逐句拆分；普通题沿用整串分词。
            if (options.poemCandidates && isPoemItem(target) && isPoemItem(item)) {
                return poemLines(item, display, options);
            }
            return [singleLine(item, display, options)];
        }

        function candidateKey(token, options) {
            const text = String(token);
            return options.lowercaseCandidates ? text.toLowerCase() : text;
        }

        function collectCandidates(topic, target, lines, options) {
            const avoid = new Set();
            lines.forEach(line => line.tokens.forEach(token => avoid.add(candidateKey(token, options))));
            const seen = new Set();
            const pool = [];
            const items = topic && Array.isArray(topic.items) ? topic.items : [];
            items.forEach(item => {
                if (!item || item === target || item.text === target.text) return;
                const display = options.displayText(item);
                candidateLines(target, item, display, options).forEach(line => {
                    line.tokens.forEach((token, index) => {
                        const key = candidateKey(token, options);
                        if (avoid.has(key) || seen.has(key)) return;
                        seen.add(key);
                        pool.push({ text: String(token), pinyin: line.pinyins[index] || '' });
                    });
                });
            });
            return pool;
        }

        function prepareDistractors(session) {
            if (!_options || typeof _options.prepareLine !== 'function') return;
            _options.prepareLine(session);
        }

        function create(target, topic, options) {
            _options = options || {};
            const display = options.displayText(target);
            const lines = linesFor(target, display, options);
            const first = lines[0] || { text: '', tokens: [], pinyins: [] };
            const candidates = collectCandidates(topic, target, lines, options);
            _session = {
                lines,
                lineIdx: 0,
                index: 0,
                done: false,
                candidates,
                expected: first.tokens.slice(),
                expectedPinyins: first.pinyins.slice(),
                distractors: [],
                targetText: String(display || ''),
                isPoem: isPoemItem(target),
                title: target.title || '',
                author: target.author || ''
            };
            prepareDistractors(_session);
            return _session;
        }

        function current() {
            return _session;
        }

        function clear() {
            _session = null;
            _options = null;
        }

        function currentToken() {
            const session = _session;
            if (!session || session.done) return null;
            return session.expected[session.index] || null;
        }

        function currentPinyin() {
            const session = _session;
            if (!session || session.done) return '';
            return session.expectedPinyins[session.index] || '';
        }

        function currentLine() {
            const session = _session;
            return session ? session.lines[session.lineIdx] || null : null;
        }

        function setProgress(index) {
            if (_session) _session.index = Math.max(0, Number(index) || 0);
        }

        function completeToken() {
            if (!_session || _session.done) return { lineComplete: false, wholeComplete: true };
            _session.index += 1;
            const lineComplete = _session.index >= _session.expected.length;
            // 单句题没有下一句，token 填满即整题完成；多句诗由 advanceLine 进入下一句。
            if (lineComplete && !(_session.isPoem && _session.lines.length > 1)) {
                _session.done = true;
            }
            return { lineComplete, wholeComplete: lineComplete && _session.done };
        }

        function finishWhole() {
            if (!_session) return true;
            _session.index = _session.expected.length;
            _session.done = true;
            if (_session.isPoem) _session.lineIdx = _session.lines.length;
            return true;
        }

        function advanceLine() {
            const session = _session;
            if (!session || !session.isPoem || session.done) return true;
            if (session.lineIdx + 1 >= session.lines.length) return finishWhole();
            session.lineIdx += 1;
            const line = session.lines[session.lineIdx];
            session.expected = line.tokens.slice();
            session.expectedPinyins = line.pinyins.slice();
            session.index = 0;
            prepareDistractors(session);
            return false;
        }

        exports.charPinyins = charPinyins;
        exports.splitEnglishChunks = splitEnglishChunks;
        exports.splitTokens = splitTokens;
        exports.linesFor = linesFor;
        exports.create = create;
        exports.current = current;
        exports.clear = clear;
        exports.currentToken = currentToken;
        exports.currentPinyin = currentPinyin;
        exports.currentLine = currentLine;
        exports.setProgress = setProgress;
        exports.completeToken = completeToken;
        exports.finishWhole = finishWhole;
        exports.advanceLine = advanceLine;
        exports.isPoemItem = isPoemItem;
    });
})();
