#!/usr/bin/env node
// 静态玩法端到端测试（无头 Chrome + CDP，仅使用 Node 内置能力）
// 运行：node tests/static-modes-e2e.mjs
// 覆盖：静态点选固定/点错不换批/点对换批、静态拖拽排序（错序可重排）、触屏拖拽、动态玩法回归、控制台零错误。

import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVE_ROOT = process.env.E2E_SERVE_ROOT || path.join(ROOT, 'dist');

function findChromeExecutable() {
    const explicit = process.env.CHROME_PATH || process.env.CHROME_BIN || process.env.CHROMIUM_PATH || process.env.CHROME;
    if (explicit) return explicit;

    const platform = process.platform;
    const home = os.homedir();
    const candidates = [];
    if (platform === 'win32') {
        const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
        const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
        const programFilesX86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
        candidates.push(
            path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
        );
    } else if (platform === 'darwin') {
        candidates.push(
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            path.join(home, 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome')
        );
    } else {
        candidates.push(
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/microsoft-edge',
            '/snap/bin/chromium',
            '/opt/google/chrome/chrome'
        );
    }
    for (const candidate of candidates) {
        if (candidate && fs.existsSync(candidate)) return candidate;
    }

    const commands = platform === 'win32'
        ? ['chrome.exe', 'msedge.exe', 'chromium.exe']
        : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'chrome'];
    const finder = platform === 'win32' ? 'where' : 'which';
    for (const command of commands) {
        try {
            const output = execFileSync(finder, [command], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
            const first = output.split(/\r?\n/).map(line => line.trim()).find(line => line && fs.existsSync(line));
            if (first) return first;
        } catch {}
    }
    return candidates[0] || commands[0];
}

const CHROME = process.env.CHROME_PATH || findChromeExecutable();

async function freePort(excluded = new Set()) {
    for (;;) {
        const port = await new Promise((resolve, reject) => {
            const server = net.createServer();
            server.once('error', reject);
            server.listen(0, '127.0.0.1', () => {
                const address = server.address();
                const selected = typeof address === 'object' && address ? address.port : null;
                server.close(err => err ? reject(err) : resolve(selected));
            });
        });
        if (!excluded.has(port)) return port;
    }
}

function killProcessTree(child) {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32') {
        try {
            execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
            return;
        } catch {}
    }
    try { child.kill('SIGKILL'); } catch {}
}

const results = [];
function check(name, ok, detail) {
    results.push({ name, ok: !!ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + JSON.stringify(detail) : ''}`);
}

async function waitHttp(url, timeoutMs) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            const r = await fetch(url);
            if (r.ok) return await r.json().catch(() => true);
        } catch (e) { /* retry */ }
        await sleep(120);
    }
    throw new Error('timeout waiting for ' + url);
}

class CDP {
    constructor(ws) {
        this.ws = ws;
        this.id = 0;
        this.pending = new Map();
        this.errors = [];
        ws.addEventListener('message', (ev) => {
            const msg = JSON.parse(ev.data);
            if (msg.id && this.pending.has(msg.id)) {
                const p = this.pending.get(msg.id);
                this.pending.delete(msg.id);
                if (msg.error) p.reject(new Error(msg.error.message));
                else p.resolve(msg.result);
                return;
            }
            if (msg.method === 'Runtime.exceptionThrown') {
                const d = msg.params.exceptionDetails || {};
                this.errors.push('exception: ' + (d.exception && (d.exception.description || d.exception.value) || d.text));
            }
            if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
                this.errors.push('console.error: ' + msg.params.args.map(a => a.value || a.description || '').join(' '));
            }
            if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
                // 忽略网络资源 404（favicon 等无害）；仍捕获真正的应用错误
                if (/Failed to load resource/i.test(msg.params.entry.text)) return;
                this.errors.push('log.error: ' + msg.params.entry.text);
            }
        });
    }
    send(method, params = {}) {
        const id = ++this.id;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.ws.send(JSON.stringify({ id, method, params }));
        });
    }
    async eval(expression) {
        const r = await this.send('Runtime.evaluate', {
            expression,
            awaitPromise: true,
            returnByValue: true,
            userGesture: true
        });
        if (r.exceptionDetails) {
            throw new Error('page eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        }
        return r.result.value;
    }
    async waitFor(expression, timeoutMs = 6000, label = expression) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            try {
                if (await this.eval(expression)) return true;
            } catch (e) {
                if (String(e && e.message || e).includes('entry cancelled:')) throw e;
                /* page may still be loading */
            }
            await sleep(120);
        }
        let snapshot = null;
        try {
            snapshot = await this.eval(`(() => {
                const st = App.get('state');
                const target = st.get('currentTarget');
                const nodes = [...document.querySelectorAll('#flying-items .flying-item')];
                return {
                    active: st.get('gameActive'),
                    paused: st.get('paused'),
                    mode: st.get('currentMode'),
                    playStyle: st.get('playStyle'),
                    fighter: st.get('fighterMode'),
                    topicId: st.get('currentTopic') && st.get('currentTopic').id,
                    skin: st.get('currentSkin'),
                    topicItems: st.get('currentTopic') && st.get('currentTopic').items && st.get('currentTopic').items.length,
                    poolLeft: (st.get('targetPool') || []).length,
                    target: target && target.text,
                    pairPicked: st.get('pairWordPicked'),
                    pairNeed: st.get('pairWordNeedCount'),
                    pairAnswer: st.get('pairWordAnswer'),
                    pairDistractors: (st.get('pairWordDistractors') || []).length,
                    spawn: App.get('spawn')?.getDiagnostics?.() || null,
                    topicRequest: App.get('game')?.getTopicRequestDiagnostics?.() || null,
                    visibility: document.visibilityState,
                    nodes: nodes.length,
                    hidden: nodes.filter(el => el.style.display === 'none').length,
                    expired: nodes.filter(el => el.classList.contains('target-expired')).length,
                    clicked: nodes.filter(el => el.classList.contains('already-clicked')).length,
                    stage: { width: document.getElementById('stage')?.clientWidth, height: document.getElementById('stage')?.clientHeight },
                    screenClass: document.getElementById('game-screen')?.className
                };
            })()`);
        } catch (e) {
            snapshot = { evalError: String(e && e.message || e) };
        }
        throw new Error('timeout waiting for ' + label + ' | snapshot=' + JSON.stringify(snapshot)
            + ' | consoleErrors=' + JSON.stringify(this.errors));
    }
}

const PAGE_HELPERS = `window.__ftest = {
  async enter(lang, topicId, subset) {
    // 本套件验证静态/经典内核：关闭随机拓展玩法以隔离随机性（玩法本身另有单测覆盖）
    App.get('state').savePref('playVariant', 'off');
    App.get('ui').showLanguageMenu(lang);
    let topic = window.topicsByLanguage[lang].find(t => t.id === topicId);
    if (subset) topic = Object.assign({}, topic, { items: topic.items.slice(0, subset) });
    await App.get('game').enterTopic(topic);
    return topic.id;
  },
  info() {
    const st = App.get('state');
    const target = st.get('currentTarget');
    const bubbles = [...document.querySelectorAll('#static-layer .static-bubble')];
    const order = App.get('staticModes').getOrderData();
    const disp = target ? App.get('modes').displayTextFor(target) : '';
    return {
      mode: st.get('currentMode'),
      active: st.get('gameActive'),
      target: target && target.text,
      bubbleCount: bubbles.length,
      bubbles: bubbles.map(b => b.dataset.itemText),
      hasTarget: bubbles.some(b => String(b.dataset.itemText).toLowerCase() === String(disp).toLowerCase()),
      correctOnce: st.get('correctOnce'),
      wrongAttempts: st.get('wrongAttempts'),
      order: order ? { expected: order.expected.slice(), distractors: order.distractors.map(d => d.text) } : null,
      slots: [...document.querySelectorAll('#static-layer .static-slot')].map(s => {
        const t = s.querySelector('.static-token');
        return { filled: s.classList.contains('filled'), wrong: s.classList.contains('wrong'), correct: s.classList.contains('correct'), text: t ? t.dataset.text : null };
      }),
      tokens: [...document.querySelectorAll('#static-layer .static-token')].map(t => ({ text: t.dataset.text, inSlot: t.classList.contains('in-slot'), selected: t.classList.contains('selected') }))
    };
  },
  rects() {
    return [...document.querySelectorAll('#static-layer .static-bubble')].map(el => {
      const r = el.getBoundingClientRect();
      return [Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10, Math.round(r.width * 10) / 10, Math.round(r.height * 10) / 10];
    });
  },
  tap(el) {
    const r = el.getBoundingClientRect();
    const base = { bubbles: true, cancelable: true, pointerId: 9, pointerType: 'touch', isPrimary: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
    el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ button: 0, buttons: 1 }, base)));
    el.dispatchEvent(new PointerEvent('pointerup', Object.assign({ button: 0, buttons: 0 }, base)));
  },
  clickBubble(matchTarget) {
    const st = App.get('state');
    const text = String(App.get('modes').displayTextFor(st.get('currentTarget'))).toLowerCase();
    const b = [...document.querySelectorAll('#static-layer .static-bubble')].find(x => {
      const same = String(x.dataset.itemText).toLowerCase() === text;
      return matchTarget ? same : !same;
    });
    if (!b) return false;
    b.click();
    return true;
  },
  placeReversed() {
    const exp = App.get('staticModes').getOrderData().expected.slice();
    const n = exp.length;
    let placed = 0;
    for (let i = 0; i < n; i++) {
      const text = exp[n - 1 - i];
      const t = [...document.querySelectorAll('#static-layer .static-token')].find(x => x.dataset.text === text && !x.classList.contains('in-slot'));
      const s = document.querySelectorAll('#static-layer .static-slot')[i];
      if (t && s) { this.tap(t); s.click(); placed++; }
    }
    return n > 0 && placed === n;
  },
  ejectAll() {
    document.querySelectorAll('#static-layer .static-slot').forEach(s => s.click());
    return true;
  },
  placeCorrect() {
    const exp = App.get('staticModes').getOrderData().expected.slice();
    for (let i = 0; i < exp.length; i++) {
      const t = [...document.querySelectorAll('#static-layer .static-token')].find(x => x.dataset.text === exp[i] && !x.classList.contains('in-slot'));
      const s = document.querySelectorAll('#static-layer .static-slot')[i];
      if (t && s) { this.tap(t); s.click(); }
    }
    return true;
  },
  async placePoemLines() {
    const st = App.get('state');
    const start = st.get('currentTarget') && st.get('currentTarget').text;
    for (let guard = 0; guard < 12; guard++) {
      const data = App.get('staticModes').getOrderData();
      if (!data || !data.isPoem) return false;
      if (data.lineIdx >= data.lines.length) return true;
      const exp = data.expected.slice();
      for (let i = 0; i < exp.length; i++) {
        const t = [...document.querySelectorAll('#static-layer .static-token')].find(x => x.dataset.text === exp[i] && !x.classList.contains('in-slot'));
        const s = document.querySelectorAll('#static-layer .static-slot')[i];
        if (t && s) { this.tap(t); s.click(); }
      }
      await new Promise(r => setTimeout(r, 850));
      const now = st.get('currentTarget');
      if (!now || now.text !== start) return true;
    }
    return false;
  },
  dragCoords(text, index) {
    const t = [...document.querySelectorAll('#static-layer .static-token')].find(x => x.dataset.text === text && !x.classList.contains('in-slot'));
    const s = document.querySelectorAll('#static-layer .static-slot')[index];
    const tr = t.getBoundingClientRect();
    const sr = s.getBoundingClientRect();
    return { tx: tr.left + tr.width / 2, ty: tr.top + tr.height / 2, sx: sr.left + sr.width / 2, sy: sr.top + sr.height / 2 };
  },
  flying() {
    const els = [...document.querySelectorAll('#flying-items .flying-item')];
    return {
      count: els.length,
      ids: els.map(e => e.dataset.flyId),
      animations: els.map(e => getComputedStyle(e).animationName),
      lefts: els.map(e => Math.round(e.getBoundingClientRect().left)),
      tops: els.map(e => Math.round(e.getBoundingClientRect().top)),
      flowUp: els.map(e => e.classList.contains('flow-up'))
    };
  },
  resolveIds() {
    App.get('state').savePref('playStyle', 'static');
    App.get('state').savePref('orderedStyle', 'tap');
    App.get('state').savePref('playVariant', 'off');
    const m = App.get('modes');
    const g = (lang, id) => window.topicsByLanguage[lang].find(t => t.id === id);
    // 纯解析检查不切换全局语言，避免引入菜单等副作用；
    // 主题需像真实内容仓库返回的数据一样携带 lang。
    const rid = (lang, id) => m.resolveModeId(Object.assign({ lang }, g(lang, id)));
    return {
      alphabet: rid('en', 'en-alphabet'),
      enWords: rid('en', 'en-words'),
      chars: rid('zh', 'zh-chars'),
      zhWords: rid('zh', 'zh-words'),
      poems: rid('zh', 'zh-poems'),
      sentences: rid('en', 'en-sentences'),
      antonyms: rid('zh', 'zh-antonyms')
    };
  },
  layerExists() { return !!document.querySelector('#static-layer'); },
  clearPlayStyle() { localStorage.removeItem('funnytype_play_style'); },
  flyIds() { return [...document.querySelectorAll('#flying-items .flying-item')].map(e => e.dataset.flyId); },
  rememberFlyers() {
    window.__oldFlyers = [...document.querySelectorAll('#flying-items .flying-item')];
    return window.__oldFlyers.length;
  },
  staleFlyers() {
    return (window.__oldFlyers || []).filter(el => el.isConnected).length;
  },
  tapWrongStaticToken() {
    const data = App.get('staticModes').getOrderData();
    if (!data || !data.distractors || !data.distractors.length) return false;
    const wanted = new Set(data.distractors.map(d => d.text));
    const t = [...document.querySelectorAll('#static-layer .static-token')].find(x => !x.classList.contains('in-slot') && wanted.has(x.dataset.text));
    if (!t) return false;
    t.click();
    return true;
  },
  enterDistinct(lang, topicId) {
    App.get('ui').showLanguageMenu(lang);
    const topic = window.topicsByLanguage[lang].find(t => t.id === topicId);
    let items = topic.items || [];
    if (topicId === 'zh-poems') {
      // 错序测试需要当前行 ≥2 个互不相同的字；单字诗行无法构造“错序”。
      items = items.filter(it => {
        const firstLine = String(((it.lines || [])[0]) || it.text || '').replace(/[，。！？；：、,.!?;:\s]/g, '');
        const chars = Array.from(firstLine);
        return chars.length > 1 && new Set(chars).size === chars.length
            && chars.slice().reverse().join('') !== chars.join('');
      });
    } else {
      items = items.filter(it => new Set(String(it.text)).size === String(it.text).length);
    }
    App.get('game').enterTopic(Object.assign({}, topic, { items }));
    return items.length;
  },
  finishByForce() {
    const st = App.get('state');
    st.set('correctOnce', st.get('targetTotal'));
    App.get('game').endGame();
    // v2.9 儿童化文案后，"点错 N 次"从标题移到了副标题 #end-detail。
    // 探针把两段拼起来读，断言语义不变：结算信息里必须体现点错次数。
    const endTitle = document.getElementById('end-title').textContent;
    const endDetail = document.getElementById('end-detail')?.textContent || '';
    return {
      score: document.getElementById('end-score').textContent,
      title: endTitle + ' ' + endDetail
    };
  },
  enterByCard(lang, name) {
    App.get('ui').showLanguageMenu(lang);
    const card = [...document.querySelectorAll('.topic-card')].find(c =>
      (c.querySelector('.topic-name')?.textContent || '').startsWith(name));
    if (!card) return false;
    card.click();
    return true;
  },
  mathInfo() {
    const st = App.get('state');
    const topic = st.get('currentTopic') || {};
    const q = st.get('mathQuestion') || null;
    return {
      mode: st.get('currentMode'),
      active: st.get('gameActive'),
      topicId: topic.id,
      targetTotal: st.get('targetTotal'),
      poolSize: Array.isArray(topic.items) ? topic.items.length : 0,
      question: q ? {
        text: q.text, a: q.a, b: q.b, ans: q.ans,
        mulTable: !!q.mulTable, promptSpeak: q.promptSpeak
      } : null,
      choiceCount: (st.get('mathChoices') || []).length,
      display: (document.getElementById('target-text') || {}).textContent || ''
    };
  },
  fighterInfo() {
    const st = App.get('state');
    const sw = document.getElementById('mode-speed-bar');
    return {
      mode: st.get('currentMode'),
      fighter: st.get('fighterMode'),
      active: !!st.get('gameActive'),
      staticLayer: !!document.querySelector('#static-layer'),
      orderSwitch: sw ? getComputedStyle(sw).display : 'missing'
    };
  },
  async enterRealWords() {
    App.get('ui').showLanguageMenu('en');
    const base = window.topicsByLanguage.en.find(t => t.id === 'en-words');
    const data = await DataLoader.loadLevel('en', 'words', 1);
    await App.get('game').enterTopic(Object.assign({}, base, { items: data.items }));
    return data.items.length;
  },
  async enterEnglishSentences(style) {
    const st = App.get('state');
    st.savePref('orderedStyle', style);
    st.savePref('showHintAlways', true);
    App.get('ui').showLanguageMenu('en');
    const base = window.topicsByLanguage.en.find(t => t.id === 'en-sentences');
    // 日常口语按年级独立分文件（不是累计前缀），跨年级合并取 fixture。
    const allItems = await DataLoader.loadRange('en', 'sentences', 1, 10);
    const wanted = ['Where is the bathroom', 'She has three brothers'];
    const items = wanted.map(text => allItems.find(it => it.text === text)).filter(Boolean);
    if (items.length !== wanted.length) throw new Error('English sentence fixtures missing');
    await App.get('game').enterTopic(Object.assign({}, base, { items }));
    await new Promise(r => setTimeout(r, 350));
    const mode = st.get('currentMode');
    const expected = App.get('orderedRound').current()?.expected || [];
    return expected.join(' ');
  },
  englishOrderLayout() {
    const st = App.get('state');
    const spawn = App.get('spawn');
    const visible = el => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    const box = el => {
      const r = el.getBoundingClientRect();
      // 拼句飞行卡的外层可能是 0×0，真实文字在绝对定位的 .flying-label 中。
      const label = el.querySelector('.flying-label, .token-text, .static-bubble-text');
      const lr = label ? label.getBoundingClientRect() : null;
      const left = lr && lr.width ? Math.min(r.left, lr.left) : r.left;
      const right = lr && lr.width ? Math.max(r.right, lr.right) : r.right;
      const top = lr && lr.height ? Math.min(r.top, lr.top) : r.top;
      const bottom = lr && lr.height ? Math.max(r.bottom, lr.bottom) : r.bottom;
      const cs = getComputedStyle(el);
      return {
        el, text: el.dataset?.text || el.dataset?.itemText || el.textContent.trim(),
        left, right, top, bottom, width: right - left, height: bottom - top,
        visible: right > left && bottom > top && cs.display !== 'none' && cs.visibility !== 'hidden'
      };
    };
    const mode = st.get('currentMode');
    const isBuild = mode === 'build';
    const expected = App.get('orderedRound').current()?.expected || [];
    const sr = document.getElementById('stage').getBoundingClientRect();
    const tokens = [...document.querySelectorAll('.static-token:not(.in-slot), #flying-items .flying-item')]
      .map(box).filter(r => r.visible);
    const controls = ['mode-speed-bar', 'level-switch']
      .map(id => document.getElementById(id)).filter(el => el && visible(el)).map(el => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      });
    const vertical = innerHeight > innerWidth;
    const inStage = r => r.right > sr.left + 2 && r.left < sr.right - 2
      && r.bottom > sr.top + 2 && r.top < sr.bottom - 2;
    const xInside = r => r.left >= sr.left - 1 && r.right <= sr.right + 1;
    const overlapsControls = r => controls.some(c =>
      r.bottom > c.top + 2 && r.top < c.bottom - 2 && r.right > c.left + 2 && r.left < c.right - 2);
    const safeTop = sr.top + (spawn.topSafePx ? spawn.topSafePx() : 64) - 2;
    // 横屏飞行卡会从右侧入场、左侧离场，半截在舞台外是正常动画；
    // 竖屏的 X 固定，进入舞台后必须完整位于左右边界内。两种方向都不能压住底部控件。
    const outside = tokens.filter(r => inStage(r) && (
      (vertical && !xInside(r))
      || overlapsControls(r)
      // 顶部安全区包含题面/换一个的最大下沿；只在卡片确实侵入其下方可玩区时报告。
      || (r.top < safeTop - 2 && r.bottom > safeTop + 2)
      || (mode === 'static-order' && !xInside(r))
      || (mode === 'static-order' && (r.top < sr.top - 1 || r.bottom > sr.bottom + 1))
    )).map(r => ({ text: r.text, left: r.left, right: r.right, top: r.top, bottom: r.bottom }));
    const phraseSource = isBuild
      ? document.querySelector('#phrase-slot-panel .phrase-source-text')
      : null;
    const phraseSlots = isBuild ? document.querySelector('#phrase-slot-panel .phrase-slots') : null;
    const target = phraseSource || document.getElementById('target-text');
    const measureTarget = phraseSlots || target;
    const tr = measureTarget.getBoundingClientRect();
    const slotFit = !isBuild || (!!phraseSlots && expected.length > 0
      && [...phraseSlots.querySelectorAll('.phrase-slot')].length === expected.length
      && [...phraseSlots.querySelectorAll('.phrase-slot')].every(slot => {
        const sr = slot.getBoundingClientRect();
        const label = slot.querySelector('.slot-char');
        return sr.width > 0 && sr.height > 0
          && sr.left >= -1 && sr.right <= innerWidth + 1
          && (!label || label.scrollWidth <= label.clientWidth + 2);
      }));
    const panels = [...document.querySelectorAll('.tap-progress-panel, #static-order-panel, #phrase-slot-panel')]
      .filter(el => visible(el)).map(el => el.getBoundingClientRect());
    return {
      mode,
      active: !!st.get('gameActive'),
      paused: !!st.get('paused'),
      locked: !!App.get('game').isLocked?.(),
      nextIdx: App.get('orderedRound').current()?.index || 0,
      expected,
      safeTop,
      safeBottom: spawn.bottomSafePx(),
      stageTop: sr.top,
      controls,
      targetRect: { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom,
        width: tr.width, height: tr.height, display: getComputedStyle(measureTarget.closest('.target-display, .phrase-slot-panel') || measureTarget).display },
      target: isBuild ? expected.join(' ') : target.textContent.trim(),
      targetFits: tr.width > 0 && tr.height > 0
        && (isBuild ? slotFit : target.scrollWidth <= target.clientWidth + 2)
        && tr.left >= -1 && tr.right <= innerWidth + 1,
      panels: panels.map(r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })),
      panelCount: panels.length,
      panelFits: panels.every(r => r.left >= -1 && r.right <= innerWidth + 1
        && r.top >= -1 && r.bottom <= innerHeight + 1),
      panelBottom: panels.length ? Math.max(...panels.map(r => r.bottom)) : 0,
      outside,
      covered: outside.filter(r => controls.some(c =>
        r.bottom > c.top + 2 && r.top < c.bottom - 2 && r.right > c.left + 2 && r.left < c.right - 2)),
      needVisible: tokens.some(r => r.el.dataset.isNeed === 'true'),
      tokenCount: tokens.length
    };
  },
  async playEnglishBuild() {
    const st = App.get('state');
    const steps = [];
    for (let i = 0; i < 4; i++) {
      const round = App.get('orderedRound').current();
      const expected = round?.expected?.[round.index || 0];
      const deadline = Date.now() + 9000;
      let el = null;
      while (Date.now() < deadline) {
        el = [...document.querySelectorAll('#flying-items .flying-item')].find(x =>
          x.isConnected && !x.classList.contains('already-clicked')
          && x.dataset.isNeed === 'true' && x.dataset.itemText === expected);
        if (el) break;
        await new Promise(r => setTimeout(r, 150));
      }
      if (!el) {
        steps.push({ i, expected, missing: true,
          present: [...document.querySelectorAll('#flying-items .flying-item')].map(x => ({
            text: x.dataset.itemText, need: x.dataset.isNeed
          })) });
        break;
      }
      const r = el.querySelector('.flying-label').getBoundingClientRect();
      steps.push({ i, expected, left: r.left, right: r.right, top: r.top, bottom: r.bottom });
      el.click();
      await new Promise(r => setTimeout(r, 300));
    }
    return {
      steps,
      next: App.get('orderedRound').current()?.index,
      correctOnce: st.get('correctOnce'),
      target: st.get('currentTarget')?.text
    };
  },
  async fillFirstEnglishWord() {
    const st = App.get('state');
    const expected = App.get('staticModes').getOrderData().expected;
    const word = expected[0];
    const token = [...document.querySelectorAll('#static-layer .static-token')].find(t => t.dataset.text === word && !t.classList.contains('in-slot'));
    const slot = document.querySelectorAll('#static-layer .static-slot')[0];
    if (!token || !slot) return null;
    const tapStyle = st.get('orderedStyle') === 'tap';
    if (tapStyle) {
      // 点按式只绑定 click；pointerdown/up 不会生成 click，不能用触摸手势代替。
      token.click();
    } else {
      this.tap(token);
      slot.click();
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise(r => setTimeout(r, 80));
    const label = token.querySelector('.token-text');
    return {
      word, tapStyle, inSlot: token.classList.contains('in-slot'),
      slotWidth: slot.clientWidth, labelWidth: label?.scrollWidth || 0,
      fit: label?.style.getPropertyValue('--slot-word-fit') || '',
      overflow: !!label && label.scrollWidth > label.clientWidth + 2
    };
  },
  async completeEnglishSentence() {
    const st = App.get('state');
    const data = App.get('staticModes').getOrderData();
    const expected = data.expected.map(t => String(t));
    const tapStyle = st.get('orderedStyle') === 'tap';
    for (let i = 0; i < expected.length; i++) {
      const token = [...document.querySelectorAll('#static-layer .static-token')]
        .find(t => t.dataset.text === expected[i] && !t.classList.contains('in-slot'));
      const slot = document.querySelectorAll('#static-layer .static-slot')[i];
      if (!token || !slot) return null;
      if (tapStyle) token.click();
      else { this.tap(token); slot.click(); }
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    await new Promise(r => setTimeout(r, 140));
    const panel = document.querySelector('#static-layer .static-order-panel');
    const meaning = panel && panel.querySelector('.order-meaning');
    const td = document.getElementById('target-display');
    const tr = td && td.getBoundingClientRect();
    return {
      text: meaning && meaning.textContent,
      fontSize: meaning && parseFloat(getComputedStyle(meaning).fontSize),
      count: panel ? panel.querySelectorAll('.order-meaning').length : 0,
      inPanel: !!meaning && meaning.parentElement === panel,
      slotsCorrect: [...document.querySelectorAll('#static-layer .static-slot')]
        .every(s => s.classList.contains('correct')),
      targetWidth: tr && tr.width,
      targetHeight: tr && tr.height,
      targetHasChinese: !!(td && td.querySelector('.sentence-zh'))
    };
  },
  async enterLongWords(style, fontValue = 10, emojiValue = 20) {
    const st = App.get('state');
    st.savePref('playVariant', 'off');   // 布局测试需要经典 find 的稳定出题
    st.savePref('playStyle', style);
    st.savePref('itemCount', 4);
    st.savePref('fontScaleValue', fontValue);
    st.savePref('emojiScaleValue', emojiValue);
    st.loadPrefs();
    App.get('ui').showLanguageMenu('en');
    const base = window.topicsByLanguage.en.find(t => t.id === 'en-words');
    // 学单词分级后长词在 L3/L4，不再都在 L1
    const data3 = await DataLoader.loadLevel('en', 'words', 3);
    const data4 = await DataLoader.loadLevel('en', 'words', 4);
    const pool = [...(data3.items || []), ...(data4.items || [])];
    const longs = ['grandmother', 'grandfather', 'sandwich', 'children']
      .map(text => pool.find(it => it.text === text)).filter(Boolean);
    if (longs.length !== 4) throw new Error('long-word fixtures missing');
    await App.get('game').enterTopic(Object.assign({}, base, { items: longs }));
    // 本用例固定测量 grandmother；竖屏限流只保证当前答案出生，不能把它当随机干扰项等待。
    const target = longs.find(it => it.text === 'grandmother');
    st.set('targetPool', [target]);
    App.get('game').pickNewTarget();
    return longs.map(it => it.text);
  },
  wordLayout() {
    const sr = document.getElementById('stage').getBoundingClientRect();
    const isStatic = !!document.querySelector('#static-layer .static-bubble');
    const els = [...document.querySelectorAll(isStatic ? '#static-layer .static-bubble' : '#flying-items .flying-item')];
    const controls = {};
    const controlIds = ['target-display', 'level-switch'];
    if (isStatic) controlIds.push('mode-speed-bar');
    controlIds.forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (cs.display !== 'none' && cs.visibility !== 'hidden' && r.height > 0) {
        controls[id] = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }
    });
    const boxes = els.map(el => {
      const r = el.getBoundingClientRect();
      const label = el.querySelector('.flying-label, .static-bubble-text');
      const lr = label ? label.getBoundingClientRect() : r;
      return {
        text: el.dataset.itemText,
        left: Math.min(r.left, lr.left), right: Math.max(r.right, lr.right),
        top: Math.min(r.top, lr.top), bottom: Math.max(r.bottom, lr.bottom),
        display: getComputedStyle(el).display,
        fit: el.style.getPropertyValue('--find-label-fit') || el.style.getPropertyValue('--bubble-text-fit')
      };
    });
    const inStage = b => b.display !== 'none' && b.right > sr.left + 2 && b.left < sr.right - 2
      && b.bottom > sr.top + 2 && b.top < sr.bottom - 2;
    const spawn = App.get('spawn');
    const vertical = innerHeight > innerWidth;
    const safeTop = isStatic
      ? (controls['target-display']?.bottom || sr.top + 70) + 2
      : sr.top + (spawn.topSafePx ? spawn.topSafePx() : 70) - 2;
    const safeBottom = isStatic
      ? Math.min(controls['mode-speed-bar']?.top || sr.bottom, controls['level-switch']?.top || sr.bottom) - 2
      : sr.top + sr.height - (spawn.bottomSafePx ? spawn.bottomSafePx() : 10) - 2;
    const xInside = b => b.left >= sr.left - 1 && b.right <= sr.right + 1;
    const yInside = b => b.top >= safeTop - 2 && b.bottom <= safeBottom + 8;
    const overlapsControls = b => (isStatic ? ['mode-speed-bar', 'level-switch'] : ['level-switch']).some(id => {
      const c = controls[id];
      return c && b.left < c.right - 2 && b.right > c.left + 2
        && b.top < c.bottom - 2 && b.bottom > c.top - 2;
    });
    // 横屏的 X 会随飞行自然出入屏幕，不能把入场时的右侧半截误判为越界；
    // 竖屏的 X 是固定轨道，任何进入舞台的卡片都必须完整夹在左右边界内。
    const bad = boxes.filter(inStage).filter(b =>
      (vertical && !xInside(b))
      || overlapsControls(b)
      || (b.top < safeTop - 2 && b.bottom > safeTop + 12));
    const visible = boxes.filter(inStage).filter(b => yInside(b) && (!vertical || xInside(b)));
    const target = document.getElementById('target-text');
    const tr = target.getBoundingClientRect();
    const targetVisible = tr.width > 0 && tr.height > 0;
    return {
      mode: App.get('state').get('currentMode'), count: els.length, visible: visible.length,
      bad, controls, target: target.textContent,
      targetOverflow: targetVisible && target.scrollWidth > target.clientWidth + 2,
      targetRect: { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom },
      grandmother: boxes.find(b => b.text === 'grandmother') || null
    };
  }
};`;

async function main() {
    if (!fs.existsSync(CHROME)) throw new Error('未找到 Google Chrome: ' + CHROME);

    const HTTP_PORT = await freePort();
    const CDP_PORT = await freePort(new Set([HTTP_PORT]));
    const PAGE_URL = `http://127.0.0.1:${HTTP_PORT}/index.html`;
    // 用独立端口避免误连上次遗留的浏览器；Node 静态服务器避免并发 ERR_CONNECTION_RESET。
    const server = spawn(process.execPath, ['-e', `
        const http=require('http');const fs=require('fs');const path=require('path');const R=${JSON.stringify(SERVE_ROOT)};
        http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(R,p);
        fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end('nf');return;}const ext=path.extname(f);const ct=ext==='.html'?'text/html':ext==='.js'?'application/javascript':ext==='.json'?'application/json':ext==='.css'?'text/css':ext==='.svg'?'image/svg+xml':'application/octet-stream';res.writeHead(200,{'Content-Type':ct});res.end(d);});}).listen(${HTTP_PORT},'127.0.0.1');
    `], { stdio: 'ignore' });
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-static-'));
    const chrome = spawn(CHROME, [
        '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
        '--mute-audio', '--no-first-run', '--no-default-browser-check',
        `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'
    ], { stdio: 'ignore' });

    let cdp;
    try {
        // CDP 端口等待：GHA 上 Chrome 启动可能因资源竞争慢于 15s，给 30s 保险
        await waitHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 30000);
        const created = await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent(PAGE_URL)}`, { method: 'PUT' });
        const target = await created.json();
        const ws = new WebSocket(target.webSocketDebuggerUrl);
        await new Promise((res, rej) => {
            ws.addEventListener('open', res, { once: true });
            ws.addEventListener('error', rej, { once: true });
        });
        cdp = new CDP(ws);
        await cdp.send('Runtime.enable');
        await cdp.send('Page.enable');
        await cdp.send('Log.enable');

        await cdp.waitFor(`document.readyState === 'complete' && !!window.App && !!window.topicsByLanguage && typeof App.get('game').enterTopic === 'function'`, 12000, 'app ready');
        await cdp.eval(`(async () => { if (window.App && App.ready) await App.ready(); })()`);
        await cdp.eval(PAGE_HELPERS);
        await cdp.eval(`localStorage.removeItem('funnytype_play_style'); App.get('state').loadPrefs();`);
        // 经典点选与布局用例需要直接点击泡泡，使用无战斗机能力的稳定皮肤；
        // 天空皮肤的动态战斗机行为由专门用例验证，静态玩法另由静态用例覆盖。
        await cdp.eval(`App.get('state').savePref('skinChoice', 'candy');`);

        // ---- 0. 首页英语/中文按钮 ----
        await cdp.eval(`App.get('ui').goHome()`); await sleep(120);
        await cdp.eval(`document.getElementById('btn-en').click()`); await sleep(150);
        check('首页「英语」按钮可进入英文菜单', (await cdp.eval(`document.querySelector('.screen.active')?.id`)) === 'language-menu' && (await cdp.eval(`App.get('state').get('language')`)) === 'en', { active: await cdp.eval(`document.querySelector('.screen.active')?.id`), lang: await cdp.eval(`App.get('state').get('language')`) });
        await cdp.eval(`App.get('ui').goHome()`); await sleep(120);
        await cdp.eval(`document.getElementById('btn-zh').click()`); await sleep(150);
        check('首页「中文」按钮可进入中文菜单', (await cdp.eval(`document.querySelector('.screen.active')?.id`)) === 'language-menu' && (await cdp.eval(`App.get('state').get('language')`)) === 'zh', { active: await cdp.eval(`document.querySelector('.screen.active')?.id`), lang: await cdp.eval(`App.get('state').get('language')`) });
        await cdp.eval(`App.get('ui').goHome()`); await sleep(120);

        // ---- 0b. 数学：九九乘法表选项卡 ----
        await cdp.eval(`App.get('ui').showLanguageMenu('math')`); await sleep(150);
        const hasMulCard = await cdp.eval(`[...document.querySelectorAll('.topic-card .topic-name')].some(n => n.textContent.includes('九九乘法表'))`);
        check('数学菜单新增「九九乘法表」选项卡', hasMulCard === true, { hasMulCard });

        const clickedMul = await cdp.eval(`__ftest.enterByCard('math', '九九乘法表')`);
        await sleep(600);
        const mulInfo = await cdp.eval('__ftest.mathInfo()');
        check('九九乘法表：随机 1–9 乘法题，每局至少 15 题',
            clickedMul === true && mulInfo.mode === 'math' && mulInfo.active === true
            && mulInfo.topicId === 'zh-math-mul' && mulInfo.targetTotal >= 15
            && mulInfo.poolSize >= 15 && mulInfo.question && mulInfo.question.mulTable
            && mulInfo.question.a >= 1 && mulInfo.question.a <= 9
            && mulInfo.question.b >= 1 && mulInfo.question.b <= 9
            && mulInfo.question.ans === mulInfo.question.a * mulInfo.question.b
            && mulInfo.choiceCount === 4,
            mulInfo);

        // 乘除法分级：乘法/除法各初、中、高 3 档；仅乘法初级语音报答案
        const mulTiers = await cdp.eval(`(async () => {
          const topic = App.get('math').listTopics().find(t => t.id === 'zh-math-mul');
          const out = { labels: [], cases: [] };
          const levels = topic.mathLevels || [];
          out.labels = levels.map(l => l.name || l.anchor);
          // 随机档由 levels.optionsFor 自动追加，这里逐档验证题池与朗读
          for (const lv of levels) {
            await App.get('game').enterTopic(topic, { manifestLevel: lv.level, difficulty: lv.level, levelId: 'zh-math-mul-lv' + lv.level });
            await new Promise(r => setTimeout(r, 420));
            const st = App.get('state');
            const pool = (st.get('currentTopic') || {}).items || [];
            const q = pool[0] || {};
            out.cases.push({
              level: lv.level,
              name: lv.name,
              op: q.op,
              speakAnswer: !!q.speakAnswer,
              promptSpeak: q.promptSpeak || '',
              answer: q.answer,
              maxFactor: Math.max(q.a || 0, q.b || 0),
              poolSize: pool.length
            });
            App.get('game').exitGame();
          }
          return out;
        })()`);
        const mulCases = mulTiers.cases || [];
        const expectedMulTiers = [
            { name: '乘法·初级', op: '×', maxFactor: 5, speakAnswer: true },
            { name: '乘法·中级', op: '×', maxFactor: 7, speakAnswer: false },
            { name: '乘法·高级', op: '×', maxFactor: 9, speakAnswer: false },
            { name: '除法·初级', op: '÷', maxFactor: 5, speakAnswer: false },
            { name: '除法·中级', op: '÷', maxFactor: 7, speakAnswer: false },
            { name: '除法·高级', op: '÷', maxFactor: 9, speakAnswer: false }
        ];
        check('Mul/div tiers: 6 levels use expected operations and factors; only mul L1 speaks answer',
            JSON.stringify(mulTiers.labels) === JSON.stringify(expectedMulTiers.map(t => t.name))
            && mulCases.length === expectedMulTiers.length
            && mulCases.every((c, i) => c.level === i + 1
                && c.op === expectedMulTiers[i].op
                && c.maxFactor >= 1 && c.maxFactor <= expectedMulTiers[i].maxFactor
                && c.speakAnswer === expectedMulTiers[i].speakAnswer)
            && /[得十]/.test(mulCases[0]?.promptSpeak || '')
            && mulCases.every(c => !c.promptSpeak.includes(String(c.answer)) || c.speakAnswer),
            mulTiers);

        // 学数字：阿拉伯数字不标拼音（朗读仍给中文读法）
        const numbersEntry = await cdp.eval(`(() => {
          localStorage.setItem('funnytype_play_style','static');
          localStorage.setItem('funnytype_ordered_style','tap');
          localStorage.setItem('funnytype_play_variant','off');
          App.get('state').loadPrefs();
          const before = {
            language: App.get('state').get('language'),
            activeScreen: document.querySelector('.screen.active')?.id,
            hasEnterAction: App.get('gameActions').has('enterTopic'),
            cardCount: [...document.querySelectorAll('.topic-card .topic-name')].filter(n => (n.textContent || '').startsWith('学数字')).length
          };
          const entered = __ftest.enterByCard('math', '学数字');
          return { entered, before, request: App.get('game').getTopicRequestDiagnostics() };
        })()`);
        const numbersRequestId = numbersEntry.request?.id;
        await cdp.waitFor(`(() => {
          const request = App.get('game').getTopicRequestDiagnostics();
          if (!request || request.id !== ${Number(numbersRequestId) || 0}) return false;
          if (request.phase === 'cancelled') throw new Error('zh-numbers entry cancelled: ' + request.reason);
          return request.phase === 'started'
            && App.get('state').get('currentTopic')?.id === 'zh-numbers'
            && App.get('state').get('gameActive')
            && document.querySelectorAll('#static-layer .static-bubble').length > 0;
        })()`, 12000, 'zh-numbers topic request and static bubbles ready');
        const numbersNoPinyin = await cdp.eval(`(() => {
          const label = document.querySelector('#static-layer .static-bubble-text');
          const target = document.getElementById('target-text');
          return {
            after: { active: App.get('state').get('gameActive'), paused: App.get('state').get('paused'), activeScreen: document.querySelector('.screen.active')?.id },
            topicId: App.get('state').get('currentTopic')?.id,
            bubbleHTML: label ? label.innerHTML : '',
            bubbleText: label ? label.textContent.trim() : '',
            targetHTML: target ? target.innerHTML : ''
          };
        })()`);
        check('学数字：阿拉伯数字卡片与题面都不标拼音',
            numbersEntry.entered === true
            && numbersNoPinyin.topicId === 'zh-numbers'
            && /^\d+$/.test(numbersNoPinyin.bubbleText)
            && !numbersNoPinyin.bubbleHTML.includes('hanzi-pinyin')
            && !numbersNoPinyin.bubbleHTML.includes('bubble-ruby-pinyin')
            && !numbersNoPinyin.targetHTML.includes('<rt>'),
            { ...numbersEntry, ...numbersNoPinyin });

        const delayedEntry = await cdp.eval(`(async () => {
            const game = App.get('game');
            game.exitGame();
            App.get('ui').showLanguageMenu('math');
            const originalLoadLevel = DataLoader.loadLevel;
            window.__ftestRestoreLoadLevel = originalLoadLevel;
            DataLoader.loadLevel = async function (...args) {
                const result = await originalLoadLevel.apply(this, args);
                if (args[0] === 'zh' && args[1] === 'numbers') {
                    await new Promise(r => setTimeout(r, 700));
                }
                return result;
            };
            return __ftest.enterByCard('math', '学数字');
        })()`);
        const delayedRequestId = await cdp.eval(`App.get('game').getTopicRequestDiagnostics().id`);
        const delayedBeforeReady = await cdp.eval(`App.get('game').getTopicRequestDiagnostics().phase`);
        await cdp.waitFor(`(() => {
            const request = App.get('game').getTopicRequestDiagnostics();
            return request && request.id === ${Number(delayedRequestId)} && request.phase === 'started'
                && App.get('state').get('currentTopic')?.id === 'zh-numbers'
                && document.querySelectorAll('#static-layer .static-bubble').length > 0;
        })()`, 12000, 'delayed zh-numbers entry');
        const delayedInfo = await cdp.eval(`(() => {
            DataLoader.loadLevel = window.__ftestRestoreLoadLevel;
            delete window.__ftestRestoreLoadLevel;
            return {
                request: App.get('game').getTopicRequestDiagnostics(),
                topicId: App.get('state').get('currentTopic')?.id,
                bubbles: document.querySelectorAll('#static-layer .static-bubble').length
            };
        })()`);
        check('学数字：700ms 异步加载期间不误判旧主题，完成后正常进入',
            delayedEntry === true && delayedBeforeReady === 'loading'
            && delayedInfo.request.phase === 'started' && delayedInfo.topicId === 'zh-numbers'
            && delayedInfo.bubbles > 0,
            { delayedBeforeReady, ...delayedInfo });

        const cancelledEntry = await cdp.eval(`(async () => {
            const game = App.get('game');
            game.exitGame();
            App.get('ui').showLanguageMenu('math');
            const originalLoadLevel = DataLoader.loadLevel;
            window.__ftestRestoreLoadLevel = originalLoadLevel;
            DataLoader.loadLevel = async function (...args) {
                const result = await originalLoadLevel.apply(this, args);
                if (args[0] === 'zh' && args[1] === 'numbers') {
                    await new Promise(r => setTimeout(r, 1500));
                }
                return result;
            };
            const clicked = __ftest.enterByCard('math', '学数字');
            const request = App.get('game').getTopicRequestDiagnostics();
            App.get('ui').showLanguageMenu('math');
            return { clicked, requestId: request.id, request: App.get('game').getTopicRequestDiagnostics() };
        })()`);
        const cancelledInfo = await cdp.eval(`(() => {
            DataLoader.loadLevel = window.__ftestRestoreLoadLevel;
            delete window.__ftestRestoreLoadLevel;
            return App.get('game').getTopicRequestDiagnostics();
        })()`);
        check('学数字：加载中再次打开菜单会明确记录取消来源，不重开旧请求',
            cancelledEntry.clicked === true
            && cancelledInfo.id === cancelledEntry.requestId
            && cancelledInfo.phase === 'cancelled'
            && cancelledInfo.reason === 'menu:math',
            { ...cancelledEntry, cancelledInfo });

        // ---- 1. 模式解析 ----
        // 通过 storage + loadPrefs 生效静态偏好（savePref 写入可能被后续状态重置覆盖）
        await cdp.eval(`localStorage.setItem('funnytype_play_style','static'); localStorage.setItem('funnytype_ordered_style','tap'); localStorage.setItem('funnytype_play_variant','off'); App.get('state').loadPrefs();`);
        const ids = await cdp.eval('__ftest.resolveIds()');
        check('静态开关下：字母/汉字/英文单词 → static-find', ids.alphabet === 'static-find' && ids.chars === 'static-find' && ids.enWords === 'static-find', ids);
        check('古诗/日常口语句 → static-order（无需开关）', ids.poems === 'static-order' && ids.sentences === 'static-order', ids);
        check('中文词语 → static-order；配对型保留 match', ids.zhWords === 'static-order' && ids.antonyms === 'match', ids);

        // 静态点选覆盖三种单选型内容
        for (const [lang, topicId, label] of [['en', 'en-alphabet', '字母'], ['en', 'en-words', '英文单词']]) {
            await cdp.eval(`__ftest.enter(${JSON.stringify(lang)}, ${JSON.stringify(topicId)});`);
            await sleep(350);
            const t = await cdp.eval('__ftest.info()');
            check(`静态点选覆盖${label}：static-find 且含目标`,
                t.mode === 'static-find' && t.bubbleCount >= 4 && t.hasTarget === true,
                { mode: t.mode, target: t.target, count: t.bubbleCount });
            if (topicId === 'en-alphabet') {
                const caseSpeech = await cdp.eval(`(() => {
                    const m = App.get('modes');
                    return {
                        upper: m.speakTextFor({ text: 'A' }, 'A'),
                        lower: m.speakTextFor({ text: 'A' }, 'a')
                    };
                })()`);
                check('学字母：朗读只给字母本身（统一小写，不出 capital）',
                    caseSpeech.upper === 'a' && caseSpeech.lower === 'a', caseSpeech);
            }
        }

        // ---- 2. 静态点选（汉字）----
        await cdp.eval(`(async () => {
            App.get('state').savePref('playStyle','static');
            App.get('state').savePref('itemCount', 6);
            App.get('state').savePref('playVariant', 'off');
            App.get('ui').showLanguageMenu('zh');
            const meta = window.topicsByLanguage.zh.find(t => t.id === 'zh-chars');
            const data = await DataLoader.loadLevel('zh', 'chars', 1);
            const items = data.items.filter(it => Array.isArray(it.words) && it.words.length > 0).slice(0, 24);
            await App.get('game').enterTopic(Object.assign({}, meta, data, { items }));
        })()`);
        await sleep(400);
        let info = await cdp.eval('__ftest.info()');
        check('静态点选：进入 static-find 且一批 6 个泡泡', info.mode === 'static-find' && info.bubbleCount === 6, { mode: info.mode, count: info.bubbleCount });
        check('静态点选：本批必含当前目标', info.hasTarget === true, { target: info.target, bubbles: info.bubbles });

        // 等随机字体加载和重排结束，避免把一次性的字体度量补偿误判为泡泡移动
        await cdp.eval(`document.fonts ? document.fonts.ready : Promise.resolve()`);
        await sleep(500);
        const r1 = await cdp.eval('__ftest.rects()');
        await sleep(2000);
        const r2 = await cdp.eval('__ftest.rects()');
        check('静态点选：2 秒内位置完全不变', JSON.stringify(r1) === JSON.stringify(r2), { before: r1, after: r2 });

        const beforeWrong = await cdp.eval('__ftest.info()');
        await cdp.eval('__ftest.clickBubble(false)');
        await sleep(700);
        const afterWrong = await cdp.eval('__ftest.info()');
        check('静态点选：点错不换批、不清屏、目标不变',
            afterWrong.bubbleCount === beforeWrong.bubbleCount
            && afterWrong.target === beforeWrong.target
            && afterWrong.correctOnce === beforeWrong.correctOnce
            && afterWrong.wrongAttempts === beforeWrong.wrongAttempts + 1,
            { before: beforeWrong, after: afterWrong });

        await cdp.eval(`(() => {
            const audio = App.get('audio');
            window.__charWordSpoken = [];
            if (!audio.__charWordHintSpy) {
                const originalSpeak = audio.speak;
                audio.speak = function (text, ...args) {
                    window.__charWordSpoken.push(text);
                    return originalSpeak.apply(this, [text, ...args]);
                };
                audio.__charWordHintSpy = true;
            }
            return __ftest.clickBubble(true);
        })()`);
        await sleep(120);
        const rightAfter = await cdp.eval(`(() => {
            const info = __ftest.info();
            info.exitLayers = document.querySelectorAll('.static-layer-exit').length;
            return info;
        })()`);
        check('Static find: correct click removes only the hit bubble and keeps the rest',
            rightAfter.bubbleCount >= beforeWrong.bubbleCount - 1
            && rightAfter.bubbleCount >= 4
            && rightAfter.exitLayers === 0,
            { before: beforeWrong.bubbleCount, after: rightAfter.bubbleCount, exits: rightAfter.exitLayers });

        await cdp.waitFor(`!!document.getElementById('char-word-hint')`, 1800, 'char word hint after correct click');
        const charWord = await cdp.eval(`(() => {
            const st = App.get('state');
            const item = st.get('currentTarget');
            const hint = document.getElementById('char-word-hint');
            const targetText = document.getElementById('target-text');
            const highlighted = hint && hint.querySelector('.char-word-part.is-target');
            const rect = hint && hint.getBoundingClientRect();
            return {
                target: item && item.text,
                words: (item && item.words || []).map(w => w.text || w.word),
                word: hint && hint.dataset.word,
                pinyin: hint && hint.dataset.pinyin,
                text: hint && hint.textContent,
                highlight: highlighted && (highlighted.querySelector('rb') || highlighted).textContent,
                highlightCount: hint ? hint.querySelectorAll('.char-word-part.is-target').length : 0,
                spoken: (window.__charWordSpoken || []).slice(),
                originalTarget: targetText && targetText.dataset.plainText,
                visible: !!(rect && rect.width > 0 && rect.height > 0
                    && getComputedStyle(hint).visibility !== 'hidden'
                    && getComputedStyle(hint).display !== 'none'),
                insideViewport: !!(rect && rect.left >= 0 && rect.right <= innerWidth
                    && rect.top >= 0 && rect.bottom <= innerHeight)
            };
        })()`);
        check('zh-chars: correct answer shows and speaks the same word, highlights only the target character, and stays in viewport',
            charWord.words.includes(charWord.word)
            && charWord.spoken.includes(charWord.word)
            && charWord.pinyin.split(/\s+/).length === Array.from(charWord.word).length
            && charWord.highlight === charWord.target
            && charWord.highlightCount === 1
            && charWord.originalTarget === charWord.target
            && charWord.visible && charWord.insideViewport, charWord);

        await sleep(1400);
        const nextBatch = await cdp.eval(`(() => {
            const info = __ftest.info();
            info.charWordHint = !!document.getElementById('char-word-hint');
            return info;
        })()`);
        check('静态点选：自动换下一批且新批仍含目标',
            nextBatch.correctOnce === beforeWrong.correctOnce + 1
            && nextBatch.target !== beforeWrong.target
            && nextBatch.bubbleCount >= 4
            && nextBatch.hasTarget === true,
            { correctOnce: nextBatch.correctOnce, target: nextBatch.target, old: beforeWrong.target, count: nextBatch.bubbleCount });
        check('zh-chars: next target clears the previous word hint', nextBatch.charWordHint === false);

        await cdp.eval(`(async () => {
            App.get('state').savePref('playStyle', 'dynamic');
            App.get('ui').showLanguageMenu('zh');
            const meta = window.topicsByLanguage.zh.find(t => t.id === 'zh-chars');
            const data = await DataLoader.loadLevel('zh', 'chars', 1);
            const items = data.items.filter(it => Array.isArray(it.words) && it.words.length > 0).slice(0, 24);
            await App.get('game').enterTopic(Object.assign({}, meta, data, { items }));
        })()`);
        await cdp.waitFor(`[...document.querySelectorAll('#flying-items .flying-item')].some(el => !el.classList.contains('target-expired') && !el.classList.contains('already-clicked'))`, 12000, 'dynamic char choices spawned');
        await cdp.eval(`(() => {
            const wanted = String(App.get('modes').displayTextFor(App.get('state').get('currentTarget'))).toLowerCase();
            const bubble = [...document.querySelectorAll('#flying-items .flying-item')].find(el =>
                !el.classList.contains('target-expired') && !el.classList.contains('already-clicked')
                && String(el.dataset.itemText).toLowerCase() === wanted);
            if (!bubble) throw new Error('dynamic target bubble not found');
            bubble.click();
        })()`);
        await cdp.waitFor(`!!document.getElementById('char-word-hint')`, 1800, 'dynamic char word hint');
        const dynamicWord = await cdp.eval(`(() => {
            const hint = document.getElementById('char-word-hint');
            const rect = hint.getBoundingClientRect();
            return { word: hint.dataset.word, visible: rect.width > 0 && rect.height > 0 };
        })()`);
        check('zh-chars dynamic bubble: correct click also shows the spoken word hint', dynamicWord.visible && !!dynamicWord.word, dynamicWord);
        await cdp.eval(`App.get('game').exitGame()`);
        check('zh-chars: exiting the game removes the word hint', await cdp.eval(`!document.getElementById('char-word-hint')`));

        // 所有动态玩法换题都不清屏：旧节点原地停用并自然飞走，新题继续补入。
        await cdp.eval(`(async () => {
            App.get('state').savePref('playStyle','dynamic');
            App.get('ui').showLanguageMenu('en');
            const meta = DataLoader.listTopics('en').find(t => t.id === 'en-word-pairs');
            const data = await DataLoader.loadLevel('en', 'word-pairs', 1);
            const topic = Object.assign({}, meta, data, { items: data.items.slice(0, 12) });
            await App.get('game').enterTopic(topic);
        })()`);
        await cdp.waitFor(`document.querySelectorAll('#flying-items .flying-item').length >= 4`, 12000, 'pair-word choices spawned');
        const pairSkip = await cdp.eval(`(() => {
            const st = App.get('state');
            const before = [...document.querySelectorAll('#flying-items .flying-item')];
            const beforeIds = before.map(el => el.dataset.flyId);
            const target = st.get('currentTarget')?.text;
            const correct = st.get('correctOnce');
            const wrong = st.get('wrongAttempts');
            document.getElementById('skip-target-btn').click();
            const all = [...document.querySelectorAll('#flying-items .flying-item')];
            const old = all.filter(el => beforeIds.includes(el.dataset.flyId));
            return {
                target, before: before.length, kept: old.length,
                expired: old.filter(el => el.classList.contains('target-expired')).length,
                clickThrough: old.every(el => getComputedStyle(el).pointerEvents === 'none'),
                correctUnchanged: st.get('correctOnce') === correct,
                wrongUnchanged: st.get('wrongAttempts') === wrong
            };
        })()`);
        check('Dynamic pair-word: skip keeps every old bubble and disables its judgement',
            pairSkip.before >= 4
            && pairSkip.kept === pairSkip.before
            && pairSkip.expired === pairSkip.before
            && pairSkip.clickThrough
            && pairSkip.correctUnchanged && pairSkip.wrongUnchanged,
            pairSkip);
        await cdp.waitFor(`[...document.querySelectorAll('#flying-items .flying-item')].some(el => !el.classList.contains('target-expired') && !el.classList.contains('already-clicked'))`, 12000, 'new pair-word choices spawned');
        const pairNext = await cdp.eval(`(() => {
            const st = App.get('state');
            const bubbles = [...document.querySelectorAll('#flying-items .flying-item')];
            return { mode: st.get('currentMode'), target: st.get('currentTarget')?.text,
                active: bubbles.filter(el => !el.classList.contains('target-expired') && !el.classList.contains('already-clicked')).length };
        })()`);
        check('Dynamic pair-word: next target spawns while old bubbles are fading',
            pairNext.mode === 'pair-word' && pairNext.target !== pairSkip.target && pairNext.active > 0,
            pairNext);
        await sleep(700);   // 让 0.55s 的过期淡化过渡走完
        const expiredLook = await cdp.eval(`(() => {
            const expired = [...document.querySelectorAll('#flying-items .flying-item.target-expired')];
            return expired.map(el => Number(getComputedStyle(el).opacity));
        })()`);
        check('Dynamic pair-word: expired bubbles stay visible instead of vanishing',
            expiredLook.length > 0 && expiredLook.every(o => o > 0.05),
            { opacities: expiredLook });

        // 系统“减少动态效果”会把装饰动画压到 0.01ms，但飞行轨道同时承担到点回收职责；
        // 这里必须验证泡泡不会在出生瞬间被当成“飞完”而删除。
        const reducedMotionOriginal = await cdp.eval(`matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduce' : 'no-preference'`);
        await cdp.eval(`(async () => {
            const st = App.get('state');
            App.get('game').exitGame();
            window.__ftestRestorePairStyle = st.get('playStyle');
            window.__ftestRestorePairVariant = st.get('playVariant');
            st.savePref('playStyle', 'dynamic');
            st.savePref('playVariant', 'off');
            App.get('ui').showLanguageMenu('en');
            const meta = DataLoader.listTopics('en').find(t => t.id === 'en-word-pairs');
            const data = await DataLoader.loadLevel('en', 'word-pairs', 1);
            window.__ftestPairTopic = Object.assign({}, meta, data, { items: data.items.slice(0, 12) });
        })()`);
        await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        await cdp.eval(`App.get('game').enterTopic(window.__ftestPairTopic)`);
        await cdp.waitFor(`document.querySelectorAll('#flying-items .flying-item').length >= 4`, 12000, 'pair-word choices under reduced motion');
        await sleep(350);
        const reducedMotionInfo = await cdp.eval(`(() => {
            const nodes = [...document.querySelectorAll('#flying-items .flying-item')];
            return {
                reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
                count: nodes.length,
                connected: nodes.every(el => el.isConnected && el.parentNode === document.getElementById('flying-items')),
                durations: nodes.map(el => Number.parseFloat(getComputedStyle(el).animationDuration)),
                inlineImportant: nodes.every(el => el.style.getPropertyPriority('animation-duration') === 'important')
            };
        })()`);
        await cdp.send('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-reduced-motion', value: reducedMotionOriginal }]
        });
        await cdp.eval(`App.get('game').exitGame()`);
        await cdp.eval(`(() => {
            App.get('state').savePref('playStyle', window.__ftestRestorePairStyle);
            App.get('state').savePref('playVariant', window.__ftestRestorePairVariant);
            delete window.__ftestRestorePairStyle;
            delete window.__ftestRestorePairVariant;
            delete window.__ftestPairTopic;
        })()`);
        check('Reduced-motion preference keeps pair-word flight lifetimes and nodes alive',
            reducedMotionInfo.reduced && reducedMotionInfo.count >= 4 && reducedMotionInfo.connected
            && reducedMotionInfo.inlineImportant
            && reducedMotionInfo.durations.length >= 4
            && reducedMotionInfo.durations.every(seconds => Number.isFinite(seconds) && seconds >= 1),
            reducedMotionInfo);

        // 三字词只完成第一部分时，不能重建整批；其它节点保持原位，命中位置补入下一个字。
        const pairPartial = await cdp.eval(`(async () => {
            const st = App.get('state');
            st.savePref('playStyle', 'static');
            const meta = DataLoader.listTopics('zh').find(t => t.id === 'zh-word-pairs');
            let data = null;
            let three = null;
            for (let level = 1; level <= 10 && !three; level++) {
                data = await DataLoader.loadLevel('zh', 'word-pairs', level);
                three = data.items.find(it => Array.isArray(it.parts) && it.parts.length === 3
                    && new Set(it.parts.map(part => part.text)).size === 3);
            }
            if (!three) return { error: 'missing three-part item' };
            const topic = Object.assign({}, meta, data);
            topic.items = [three, ...data.items.slice(0, 20)];
            await App.get('game').enterTopic(topic);
            st.set('targetPool', [three]);
            App.get('game').pickNewTarget();
            await new Promise(r => setTimeout(r, 500));
            const queue = st.get('pairWordAnswerQueue') || [];
            const first = queue[0]?.text;
            const next = queue[1]?.text;
            const bubbles = [...document.querySelectorAll('#static-layer .static-bubble')];
            const hit = bubbles.find(el => el.dataset.itemText === first);
            if (!hit || !next) return { error: 'missing first answer', first, next, count: bubbles.length };
            const hitRect = { left: hit.style.left, top: hit.style.top };
            const others = bubbles.filter(el => el !== hit);
            window.__pairPartialOthers = others;
            window.__pairPartialLayer = document.getElementById('static-layer');
            hit.click();
            const after = [...document.querySelectorAll('#static-layer .static-bubble')];
            const replacement = after.find(el => el.dataset.itemText === next);
            return {
                targetUnchanged: st.get('currentTarget') === three,
                picked: st.get('pairWordPicked'),
                beforeCount: bubbles.length,
                afterCount: after.length,
                othersKept: others.every(el => el.isConnected && el.parentNode === window.__pairPartialLayer),
                noLayerRetire: document.querySelectorAll('.static-layer-exit').length === 0,
                replacement: !!replacement,
                sameSlot: !!replacement && replacement.style.left === hitRect.left && replacement.style.top === hitRect.top,
                next
            };
        })()`);
        check('Static pair-word: partial answer replaces only the hit card',
            pairPartial.targetUnchanged && pairPartial.picked === 1
            && pairPartial.beforeCount >= 2
            && pairPartial.afterCount === pairPartial.beforeCount
            && pairPartial.othersKept && pairPartial.noLayerRetire
            && pairPartial.replacement && pairPartial.sameSlot,
            pairPartial);

        // 英语拼词语：中文说明不逐字换行；最长英文词和答对后的中文释义都不能被省略。
        const pairPromptLayouts = [];
        for (const [width, height] of [[1280, 800], [390, 844], [667, 375], [320, 568], [568, 320]]) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
            const promptLayout = await cdp.eval(`(async () => {
                const st = App.get('state'), g = App.get('game');
                st.savePref('playStyle', 'static');
                st.savePref('playVariant', 'off');
                App.get('ui').showLanguageMenu('en');
                const meta = DataLoader.listTopics('en').find(t => t.id === 'en-word-pairs');
                const data = await DataLoader.loadLevel('en', 'word-pairs', 10);
                const item = data.items.find(it => it.text === 'water fountain');
                if (!item) return { error: 'water fountain fixture missing' };
                await g.enterTopic(Object.assign({}, meta, data, { items: [item] }));
                st.set('targetPool', [item]);
                g.pickNewTarget();
                document.getElementById('target-display').classList.remove('hint-hidden');
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                const read = phase => {
                    const display = document.getElementById('target-display');
                    const box = display.querySelector('.target-box');
                    const label = document.getElementById('target-label');
                    const text = document.getElementById('target-text');
                    const meaning = document.getElementById('pair-word-meaning');
                    const skip = document.getElementById('skip-target-btn');
                    const snapshot = (el, allowHidden = false) => {
                        if (!el || (!allowHidden && getComputedStyle(el).display === 'none')) return null;
                        const cs = getComputedStyle(el);
                        let r = el.getBoundingClientRect();
                        const positioning = el.id === 'target-display' ? {
                            top: cs.top,
                            inlineTop: el.style.top,
                            avoidSkip: el.classList.contains('pair-word-avoid-skip'),
                            pairTop: el.style.getPropertyValue('--pair-target-top')
                        } : undefined;
                        const range = document.createRange();
                        range.selectNodeContents(el);
                        const lines = [...range.getClientRects()].filter(rect => rect.width > 1 && rect.height > 1);
                        // 脉冲动画会整体缩放题面；临时关闭后测量未变换的排版边界。
                        const animatedBox = el.closest('.target-box');
                        const previousAnimation = animatedBox?.style.animation;
                        if (animatedBox) animatedBox.style.animation = 'none';
                        r = el.getBoundingClientRect();
                        const boxRect = animatedBox?.getBoundingClientRect();
                        const contentOutsideBox = boxRect && (
                            r.left < boxRect.left - 1 || r.right > boxRect.right + 1
                            || r.top < boxRect.top - 1 || r.bottom > boxRect.bottom + 1);
                        const paintedOutside = contentOutsideBox
                            || el.scrollWidth > el.clientWidth + 2;
                        if (animatedBox) animatedBox.style.animation = previousAnimation || '';
                        return {
                            text: el.textContent,
                            display: cs.display,
                            whiteSpace: cs.whiteSpace,
                            overflow: cs.overflow,
                            textOverflow: cs.textOverflow,
                            fontSize: parseFloat(cs.fontSize),
                            scrollWidth: el.scrollWidth,
                            clientWidth: el.clientWidth,
                            lines: new Set(lines.map(rect => Math.round(rect.top))).size,
                            paintedOutside,
                            positioning,
                            left: r.left, right: r.right, top: r.top, bottom: r.bottom
                        };
                    };
                    return {
                        phase,
                        expectedQuestion: window.__pairPromptExpected?.question || '',
                        expectedWord: window.__pairPromptExpected?.word || '',
                        label: snapshot(label),
                        text: snapshot(text),
                        meaning: snapshot(meaning),
                        box: snapshot(box),
                        display: snapshot(display),
                        skip: snapshot(skip),
                        viewport: { width: innerWidth, height: innerHeight }
                    };
                };
                const parts = st.get('pairWordParts') || [];
                const hintIndex = st.get('pairWordHintIndex');
                const expectedQuestion = parts.map((part, index) => index === hintIndex ? part : '?').join(' ');
                const expectedWord = st.get('pairWordText');
                window.__pairPromptExpected = { question: expectedQuestion, word: expectedWord };
                const before = read('question');
                // 走真实成功反馈入口；冻结延迟换题和语音，避免测量期间进入下一题。
                const originalRunWhenActive = g.runWhenActive;
                g.runWhenActive = () => null;
                let verdict = null;
                try {
                    const answer = st.get('pairWordAnswer');
                    const hit = [...document.querySelectorAll('#static-layer .static-bubble')]
                        .find(el => el.dataset.itemText === answer && !el.classList.contains('already-clicked'));
                    if (!hit) return { error: 'correct pair-word bubble missing', answer };
                    verdict = g.handleFlyingClick(hit, hit._itemData, hit.dataset.itemText);
                } finally {
                    g.runWhenActive = originalRunWhenActive;
                }
                if (!document.getElementById('pair-word-meaning')) {
                    return { error: 'real correct click did not render meaning', verdict: verdict && verdict.outcome };
                }
                await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
                g.fitTargetText();
                const after = read('success');
                g.exitGame();
                return { before, after };
            })()`);
            pairPromptLayouts.push({ width, height, ...promptLayout });
        }
        const promptFailures = [];
        for (const entry of pairPromptLayouts) {
            for (const snap of [entry.before, entry.after]) {
                if (!snap || snap.error) {
                    promptFailures.push(`${entry.width}x${entry.height}:setup`);
                    continue;
                }
                const text = snap.text;
                const label = snap.label;
                const meaning = snap.meaning;
                const expectedText = snap.phase === 'question' ? snap.expectedQuestion : snap.expectedWord;
                if (!text || !expectedText
                    || text.text.replace(/\s+/g, ' ').trim() !== expectedText
                    || text.scrollWidth > text.clientWidth + 2
                    || text.textOverflow === 'ellipsis'
                    || text.paintedOutside
                    || text.whiteSpace !== 'nowrap') {
                    promptFailures.push(`${entry.width}x${entry.height}:${snap.phase}:english`);
                }
                if (!label || label.display === 'none' || label.whiteSpace !== 'nowrap'
                    || label.textOverflow === 'ellipsis' || label.paintedOutside) {
                    promptFailures.push(`${entry.width}x${entry.height}:${snap.phase}:label`);
                }
                if ((snap.phase === 'success' && !meaning)
                    || (meaning && (meaning.text !== '喷泉' || meaning.scrollWidth > meaning.clientWidth + 2
                    || meaning.whiteSpace !== 'nowrap' || meaning.textOverflow === 'ellipsis'
                    || meaning.paintedOutside))) {
                    promptFailures.push(`${entry.width}x${entry.height}:${snap.phase}:meaning`);
                }
                const box = snap.box;
                if (box && (box.left < -1 || box.right > snap.viewport.width + 1
                    || box.top < -1 || box.bottom > snap.viewport.height + 1)) {
                    promptFailures.push(`${entry.width}x${entry.height}:${snap.phase}:outside`);
                }
                if (box && snap.skip) {
                    const overlaps = box.left < snap.skip.right - 2 && box.right > snap.skip.left + 2
                        && box.top < snap.skip.bottom - 2 && box.bottom > snap.skip.top + 2;
                    if (overlaps) promptFailures.push(`${entry.width}x${entry.height}:${snap.phase}:skip-overlap`);
                }
            }
        }
        check('English pair-word prompt: Chinese label and full English/meaning stay on one untruncated line at five sizes',
            !pairPromptLayouts.some(x => x.error) && promptFailures.length === 0,
            { failures: promptFailures, layouts: pairPromptLayouts.map(x => ({
                size: `${x.width}x${x.height}`,
                before: x.before && { label: x.before.label?.text, labelFit: x.before.label?.fontSize,
                    english: x.before.text?.text, englishFit: x.before.text?.fontSize,
                    englishOverflow: x.before.text && x.before.text.scrollWidth - x.before.text.clientWidth,
                    box: x.before.box && [Math.round(x.before.box.left), Math.round(x.before.box.right), Math.round(x.before.box.bottom)],
                    skip: x.before.skip && [Math.round(x.before.skip.left), Math.round(x.before.skip.right), Math.round(x.before.skip.top)] },
                after: x.after && { english: x.after.text?.text, meaning: x.after.meaning?.text,
                    meaningFit: x.after.meaning?.fontSize,
                    meaningOverflow: x.after.meaning && x.after.meaning.scrollWidth - x.after.meaning.clientWidth,
                    box: x.after.box && [Math.round(x.after.box.left), Math.round(x.after.box.right), Math.round(x.after.box.bottom)],
                    skip: x.after.skip && [Math.round(x.after.skip.left), Math.round(x.after.skip.right), Math.round(x.after.skip.top)] }
            })) });
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await sleep(200);

        // ---- 3. 静态拖拽排序（拼音/古诗）----
        await cdp.eval(`localStorage.setItem('funnytype_play_style','static'); localStorage.setItem('funnytype_ordered_style','drag'); localStorage.setItem('funnytype_play_variant','off'); App.get('state').loadPrefs(); __ftest.enter('zh','zh-poems', 2);`);
        await sleep(350);
        info = await cdp.eval('__ftest.info()');
        check('静态排序：进入 static-order，槽位数 = 诗句字数', info.mode === 'static-order' && !!info.order && info.slots.length === info.order.expected.length && info.slots.length > 0,
            { mode: info.mode, slots: info.slots.length, expected: info.order ? info.order.expected : null });

        const orderBefore = await cdp.eval('__ftest.info()');
        await cdp.eval('__ftest.placeReversed()');
        await sleep(250);
        const orderWrong = await cdp.eval('__ftest.info()');
        check('静态排序：顺序错误不判过关且标记失败',
            orderWrong.slots.every(s => s.filled)
            && orderWrong.slots.some(s => s.wrong)
            && orderWrong.correctOnce === orderBefore.correctOnce,
            { slots: orderWrong.slots, correctOnce: orderWrong.correctOnce });

        await cdp.eval('__ftest.ejectAll()');
        await sleep(120);
        const ejected = await cdp.eval('__ftest.info()');
        check('静态排序：错后可拖回/取出重排（不整批重置）',
            ejected.slots.every(s => !s.filled) && ejected.correctOnce === orderBefore.correctOnce,
            { slots: ejected.slots.map(s => s.filled) });

        await cdp.eval('__ftest.placePoemLines()');
        await sleep(150);
        const orderDone = await cdp.eval('__ftest.info()');
        check('静态排序：整首逐句拼完 → 整首命中过关',
            orderDone.correctOnce === orderBefore.correctOnce + 1 && orderDone.slots.every(s => s.correct),
            { correctOnce: orderDone.correctOnce, slots: orderDone.slots });

        // 古诗会先按整首朗读，再切下一首；轮询等待换题（最长 14s）
        let orderNext = await cdp.eval('__ftest.info()');
        for (let i = 0; i < 56 && orderNext.target === orderBefore.target; i++) {
            await sleep(250);
            orderNext = await cdp.eval('__ftest.info()');
        }
        const nextExpected = (orderNext.order && orderNext.order.expected) ? orderNext.order.expected.length : orderNext.slots.length;
        check('静态排序：过关后进入下一批且新槽位可作答', orderNext.target !== orderBefore.target && orderNext.slots.length === nextExpected && !orderNext.slots.some(s => s.correct),
            { target: orderNext.target, old: orderBefore.target, slots: orderNext.slots.length });

        // ---- 4. 触屏拖拽（CDP Input.dispatchTouchEvent）----
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await cdp.eval(`localStorage.setItem('funnytype_play_style','static'); localStorage.setItem('funnytype_ordered_style','drag'); localStorage.setItem('funnytype_play_variant','off'); App.get('state').loadPrefs(); __ftest.enter('zh','zh-poems', 2);`);
        await sleep(400);
        const touchInfo = await cdp.eval('__ftest.info()');
        const dragFirst = (touchInfo.order && touchInfo.order.expected && touchInfo.order.expected[0]) || null;
        const coords = dragFirst ? await cdp.eval(`__ftest.dragCoords(${JSON.stringify(dragFirst)}, 0)`) : null;
        let touchOk = false;
        if (coords && typeof coords.tx === 'number') {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: coords.tx, y: coords.ty, id: 1 }] });
            const steps = 8;
            for (let i = 1; i <= steps; i++) {
                const x = coords.tx + (coords.sx - coords.tx) * (i / steps);
                const y = coords.ty + (coords.sy - coords.ty) * (i / steps);
                await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
                await sleep(16);
            }
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
            await sleep(250);
            const afterTouch = await cdp.eval('__ftest.info()');
            touchOk = afterTouch.slots[0] && afterTouch.slots[0].filled && afterTouch.slots[0].text === dragFirst;
            check('触屏拖拽：CDP 触摸事件把 token 拖入槽位', touchOk,
                { expected: dragFirst, slot0: afterTouch.slots[0] });
        } else {
            check('触屏拖拽：获取拖拽坐标', false, { coords });
        }

        // ---- 5. 动态玩法回归 ----
        await cdp.send('Emulation.clearDeviceMetricsOverride');
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
        await cdp.eval(`App.get('state').savePref('playStyle','dynamic'); __ftest.enter('en','en-words');`);
        await sleep(900);
        const dyn1 = await cdp.eval('__ftest.info().mode + "|" + JSON.stringify(__ftest.flying())');
        const dynMode = dyn1.split('|')[0];
        const fly1 = JSON.parse(dyn1.slice(dyn1.indexOf('|') + 1));
        await sleep(1000);
        const fly2 = await cdp.eval('__ftest.flying()');
        const sharedMoved = fly1.ids.some((id, i) => {
            const j = fly2.ids.indexOf(id);
            return j >= 0 && fly2.lefts[j] < fly1.lefts[i];
        });
        check('动态玩法未被破坏：仍为 find 且飞行物在动',
            dynMode === 'find' && fly1.count > 0 && sharedMoved
            && fly2.animations.some(a => a && a !== 'none')
            && !(await cdp.eval('__ftest.layerExists()')),
            { mode: dynMode, first: fly1, second: fly2, sharedMoved });

        // ---- 6. 回归：重开本关不残留上一局飞行物 ----
        await cdp.eval(`App.get('state').savePref('playStyle','dynamic'); __ftest.enter('en','en-words');`);
        await cdp.waitFor('__ftest.flyIds().length > 0', 6000, 'dynamic bubbles before restart');
        const ghostBefore = await cdp.eval('__ftest.rememberFlyers()');
        const ghostBeforeIds = await cdp.eval('__ftest.flyIds()');
        await cdp.eval(`document.getElementById('btn-toggle-pause').click()`);
        await sleep(250);
        await cdp.eval(`document.getElementById('btn-start-in-pause').click()`);
        await sleep(600);
        const staleFlyers = await cdp.eval('__ftest.staleFlyers()');
        const ghostAfterIds = await cdp.eval('__ftest.flyIds()');
        check('重开本关：上一局飞行物已清空，不残留可点击旧节点',
            ghostBefore > 0 && staleFlyers === 0,
            { beforeCount: ghostBefore, beforeIds: ghostBeforeIds, afterIds: ghostAfterIds, staleFlyers });

        // ---- 7. 回归：静态点击拼句点错计入准确率 ----
        await cdp.eval(`App.get('state').savePref('playStyle','static'); App.get('state').savePref('orderedStyle','tap'); __ftest.enter('zh','zh-words');`);
        await sleep(400);
        const tapWrongClicked = await cdp.eval('__ftest.tapWrongStaticToken()');
        await sleep(120);
        const tapEnd = await cdp.eval('__ftest.finishByForce()');
        check('静态点击拼句：点错被计入准确率（不再恒 100）',
            tapWrongClicked && tapEnd.score !== '100 / 100' && /点错 1 次/.test(tapEnd.title),
            { clicked: tapWrongClicked, end: tapEnd });

        // ---- 8. 回归：静态拖拽拼句错序计入准确率 ----
        // 用古诗（多字槽）验证错序计分：学词语现在整词一张卡，只有 1 个槽无法构造错序
        await cdp.eval(`App.get('state').savePref('playStyle','static'); App.get('state').savePref('orderedStyle','drag'); __ftest.enterDistinct('zh','zh-poems');`);
        await sleep(400);
        const reversedPlaced = await cdp.eval('__ftest.placeReversed()');
        await sleep(250);
        const dragEnd = await cdp.eval('__ftest.finishByForce()');
        check('静态拖拽拼句：错序被计入准确率（不再恒 100）',
            reversedPlaced && dragEnd.score !== '100 / 100' && /点错 1 次/.test(dragEnd.title),
            { placed: reversedPlaced, end: dragEnd });

        // ---- 9. 回归：简繁开关关闭后不出现繁体，标签随开关更新 ----
        const tradOff = await cdp.eval(`(() => {
            const st = App.get('state');
            const modes = App.get('modes');
            st.savePref('tradMode', false);
            __ftest.enter('zh','zh-chars');
            let anyTrad = false;
            for (let i = 0; i < 60; i++) {
                modes.initForTarget(st.get('currentTarget') || { text: '爱' }, st.get('currentTopic'));
                if (modes.isTraditionalQuestion()) anyTrad = true;
            }
            return { anyTrad, shown: modes.displayTextFor({ text: '爱' }) };
        })()`);
        check('简繁关闭：连续 60 题不出现繁体，爱仍保持简体',
            tradOff.anyTrad === false && tradOff.shown === '爱',
            tradOff);

        const tradLabels = await cdp.eval(`(() => {
            const st = App.get('state');
            const ui = App.get('ui');
            st.savePref('tradMode', true);
            ui.openSettingsPanel();
            const on = document.getElementById('trad-toggle-state').textContent;
            const toggle = document.getElementById('trad-toggle');
            toggle.checked = false;
            toggle.dispatchEvent(new Event('change', { bubbles: true }));
            const off = document.getElementById('trad-toggle-state').textContent;
            const menuSwitchGone = !document.getElementById('trad-switch');
            ui.closeSettingsPanel();
            st.savePref('tradMode', false);
            return { on, off, menuSwitchGone };
        })()`);
        check('简繁设置项：开启显示“繁体”，关闭显示“简体”，中文菜单不再有浮条',
            tradLabels.on === '繁体' && tradLabels.off === '简体' && tradLabels.menuSwitchGone,
            tradLabels);

        const settingsCount = await cdp.eval(`(() => {
            const count = id => document.querySelectorAll('#' + id + ' .setting-row').length;
            return { main: count('settings-mount'), pause: count('pause-settings-mount') };
        })()`);
        check('设置页精简为 8 项，主面板与暂停面板数量一致',
            settingsCount.main === 8 && settingsCount.pause === 8,
            settingsCount);

        // ---- 10. 回归：飞行物大小迁移只执行一次 ----
        const emojiMigrate = await cdp.eval(`(() => {
            const st = App.get('state');
            localStorage.removeItem('funnytype_emoji_scale_v2');
            localStorage.setItem('funnytype_emoji', '8');
            st.loadPrefs();
            const first = st.get('emojiScaleValue');
            st.loadPrefs();
            const second = st.get('emojiScaleValue');
            st.savePref('emojiScaleValue', 8);
            st.loadPrefs();
            const third = st.get('emojiScaleValue');
            const marker = localStorage.getItem('funnytype_emoji_scale_v2');
            st.savePref('emojiScaleValue', 20);
            return { first, second, third, marker };
        })()`);
        check('飞行物大小迁移：旧值只翻倍一次，新值刷新不再翻倍',
            emojiMigrate.first === 16 && emojiMigrate.second === 16
            && emojiMigrate.third === 8 && emojiMigrate.marker === '1',
            emojiMigrate);

        // ---- 10.4 回归：随机级切换呈现方式不回退 ----
        const randomBefore = await cdp.eval(`(async () => {
            const st = App.get('state');
            st.savePref('playStyle', 'static');
            st.savePref('orderedStyle', 'tap');
            const topic = window.topicsByLanguage.zh.find(t => t.id === 'zh-words');
            await App.get('game').enterTopic(topic, { random: true });
            return { id: st.get('currentLevelId'), items: (st.get('currentTopic') || {}).items.length };
        })()`);
        await sleep(600);
        await cdp.eval(`document.querySelector('#order-style-switch button[data-order-style="drag"]').click()`);
        await sleep(1000);
        const randomAfter = await cdp.eval(`(() => {
            const st = App.get('state');
            return { id: st.get('currentLevelId'), items: (st.get('currentTopic') || {}).items.length };
        })()`);
        check('随机级切换呈现方式后仍保持随机级与全量词库',
            /-lv0-random$/.test(randomBefore.id || '')
            && randomAfter.id === randomBefore.id
            && randomAfter.items === randomBefore.items,
            { before: randomBefore, after: randomAfter });

        // ---- 10.5 静态偏好回归（天空战斗机皮肤也不能锁住静态模式） ----
        await cdp.eval(`App.get('state').savePref('playStyle','static'); App.get('state').savePref('orderedStyle','tap'); App.get('state').savePref('skinChoice','sky');`);
        await cdp.eval(`App.get('ui').showLanguageMenu('zh')`); await sleep(150);
        const fighterEntry = await cdp.eval(`!!document.getElementById('fighter-mode-toggle')`);
        const staticCardClicked = await cdp.eval(`__ftest.enterByCard('zh','学汉字')`);
        await sleep(1000);
        const staticInfo = await cdp.eval(`__ftest.fighterInfo()`);
        check('静态玩法：无战斗机入口残留，汉字进入 static-find',
            fighterEntry === false && staticCardClicked
            && staticInfo.mode === 'static-find' && staticInfo.fighter === false
            && staticInfo.active === true && staticInfo.staticLayer === true,
            { fighterEntry, clicked: staticCardClicked, info: staticInfo });

        await cdp.eval(`document.getElementById('btn-exit-game').click()`); await sleep(300);
        const orderedCardClicked = await cdp.eval(`__ftest.enterByCard('zh','学词语')`);
        await sleep(1000);
        const orderedInfo = await cdp.eval(`__ftest.fighterInfo()`);
        check('静态呈现：词语进入 static-order，呈现切换可见',
            orderedCardClicked && orderedInfo.mode === 'static-order' && orderedInfo.fighter === false
            && orderedInfo.active === true && orderedInfo.staticLayer === true
            && orderedInfo.orderSwitch !== 'none',
            { clicked: orderedCardClicked, info: orderedInfo });

        await cdp.eval(`document.getElementById('btn-exit-game').click()`); await sleep(300);
        const normalCardClicked = await cdp.eval(`__ftest.enterByCard('zh','学汉字')`);
        await sleep(900);
        const normalInfo = await cdp.eval(`__ftest.fighterInfo()`);
        check('退出后静态玩法偏好保留',
            normalCardClicked && normalInfo.mode === 'static-find'
            && normalInfo.fighter === false && normalInfo.staticLayer === true,
            { clicked: normalCardClicked, info: normalInfo });
        await cdp.eval(`App.get('state').savePref('playStyle','dynamic'); App.get('state').savePref('orderedStyle','tap'); App.get('state').savePref('skinChoice','candy');`);

        // ---- 10.6 深色皮肤下白卡片文字必须保持高对比，底部提示不与级数按钮重叠 ----
        const contrastInfo = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state');
            const skins = App.get('config').SKINS || [];
            st.savePref('playStyle','static');
            App.get('ui').showLanguageMenu('zh');
            await g.enterTopic(window.topicsByLanguage.zh.find(t => t.id === 'zh-chars'), { level: 1 });
            await new Promise(r => setTimeout(r, 500));
            const gs = document.getElementById('game-screen');
            gs.classList.remove(...skins.map(s => 'skin-' + s.id));
            gs.classList.add('skin-fireworks');
            const bubble = document.querySelector('#static-layer .static-bubble');
            const textEl = bubble && (bubble.querySelector('.hanzi-char') || bubble.querySelector('.static-bubble-text'));
            const color = textEl ? getComputedStyle(textEl).color : '';
            const hint = document.getElementById('mode-speed-bar');
            const level = document.getElementById('level-switch');
            const hr = hint.getBoundingClientRect(), lr = level.getBoundingClientRect();
            const overlap = !(hr.right <= lr.left || hr.left >= lr.right || hr.bottom <= lr.top || hr.top >= lr.bottom);
            g.exitGame();
            return { color, overlap, hintRight: Math.round(hr.right), levelLeft: Math.round(lr.left) };
        })()`);
        check('深色皮肤白卡片文字为深色、底部动态/静态与级数按钮不重叠',
            /rgb\(75, 59, 51\)/.test(contrastInfo.color) && contrastInfo.overlap === false,
            contrastInfo);

        // ---- 10.7 题面常显：拼句/排序模式默认无答案，开启后必须显示可见题面 ----
        const hintInfo = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state');
            st.savePref('playStyle','static'); st.savePref('orderedStyle','tap');
            st.savePref('showHintAlways', false);
            App.get('ui').showLanguageMenu('zh');
            await g.enterTopic(window.topicsByLanguage.zh.find(t => t.id === 'zh-words'), { level: 1 });
            await new Promise(r => setTimeout(r, 500));
            const hidden = document.getElementById('target-text').textContent.trim();
            const hiddenDisplay = getComputedStyle(document.getElementById('target-display')).display;
            g.exitGame(); await new Promise(r => setTimeout(r, 250));
            st.savePref('showHintAlways', true);
            await g.enterTopic(window.topicsByLanguage.zh.find(t => t.id === 'zh-words'), { level: 1 });
            await new Promise(r => setTimeout(r, 500));
            const shown = document.getElementById('target-text').textContent.trim();
            const targetDisplay = document.getElementById('target-display');
            const shownBox = targetDisplay.getBoundingClientRect();
            const panel = document.querySelector('.tap-progress-panel').getBoundingClientRect();
            const order = App.get('staticModes').getOrderData();
            const visible = shownBox.width > 0 && shownBox.height > 0
                && getComputedStyle(targetDisplay).display !== 'none'
                && getComputedStyle(document.getElementById('target-text')).opacity !== '0';
            const separated = shownBox.bottom <= panel.top + 2;
            const toggle = document.getElementById('hint-toggle');
            toggle.checked = false;
            toggle.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise(r => setTimeout(r, 300));
            const immediateHidden = getComputedStyle(targetDisplay).display === 'none';
            toggle.checked = true;
            toggle.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise(r => setTimeout(r, 300));
            const immediateBox = targetDisplay.getBoundingClientRect();
            const immediatePanel = document.querySelector('.tap-progress-panel').getBoundingClientRect();
            const immediateShown = immediateBox.width > 0 && immediateBox.height > 0
                && immediateBox.bottom <= immediatePanel.top + 2;
            g.exitGame();
            st.savePref('showHintAlways', false);
            return { hidden, hiddenDisplay,
                shown, expected: order && order.expected.join(''), visible, separated,
                immediateHidden, immediateShown,
                targetBottom: Math.round(shownBox.bottom), panelTop: Math.round(panel.top) };
        })()`);
        check('题面常显：排序模式默认隐藏，开启后可见且不与槽位面板重叠',
            hintInfo.hidden === '' && hintInfo.hiddenDisplay === 'none'
            && hintInfo.shown.length >= 2 && hintInfo.expected && hintInfo.shown === hintInfo.expected
            && hintInfo.visible === true && hintInfo.separated === true
            && hintInfo.immediateHidden === true && hintInfo.immediateShown === true,
            hintInfo);

        // ---- 10.8 iPhone SE 窄屏：七言诗候选字不得被底部呈现方式开关遮挡 ----
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 320, height: 568, deviceScaleFactor: 2, mobile: true });
        const smallScreenInfo = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state'), sm = App.get('staticModes');
            st.savePref('playStyle','static'); st.savePref('orderedStyle','tap');
            st.savePref('showHintAlways', true);
            App.get('ui').showLanguageMenu('zh');
            const base = window.topicsByLanguage.zh.find(t => t.id === 'zh-poems');
            const seven = base.items.find(it => (it.lines || []).some(line => String(line).length === 7));
            const topic = Object.assign({}, base, { items: [seven] });
            await g.enterTopic(topic);
            await new Promise(r => setTimeout(r, 650));

            function measure() {
                const modeBar = document.getElementById('mode-speed-bar').getBoundingClientRect();
                const lv = document.getElementById('level-switch').getBoundingClientRect();
                const tokens = [...document.querySelectorAll('.tap-token:not(.used)')].map(el => {
                    const r = el.getBoundingClientRect();
                    return { text: el.dataset.text, top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
                });
                const hint = document.getElementById('target-display').getBoundingClientRect();
                const panel = document.querySelector('.tap-progress-panel').getBoundingClientRect();
                const hit = (r, c) => r.bottom > c.top && r.top < c.bottom && r.right > c.left && r.left < c.right;
                const targetDisplay = document.getElementById('target-display');
                return {
                    expected: sm.getOrderData().expected.join(''),
                    lineIdx: sm.getOrderData().lineIdx,
                    mode: st.get('currentMode'),
                    targetClass: targetDisplay.className,
                    gameClass: document.getElementById('game-screen').className,
                    hintText: document.getElementById('target-text').textContent.trim(),
                    hintVisible: hint.width > 0 && hint.height > 0,
                    hintTop: Math.round(hint.top),
                    hintBottom: Math.round(hint.bottom),
                    panelTop: Math.round(panel.top),
                    displayTop: getComputedStyle(targetDisplay).top,
                    inlineTop: targetDisplay.style.top,
                    displayMaxWidth: targetDisplay.style.maxWidth,
                    boxMaxWidth: targetDisplay.querySelector('.target-box')?.style.maxWidth || '',
                    hintSeparated: hint.bottom <= panel.top + 2,
                    covered: tokens.filter(r => hit(r, modeBar) || hit(r, lv)).map(r => r.text),
                    out: tokens.filter(r => r.left < -1 || r.right > 321 || r.top < 0 || r.bottom > 569).map(r => r.text),
                    tooSmall: tokens.filter(r => r.width < 44 || r.height < 44).map(r => r.text),
                    replayTooSmall: [...document.querySelectorAll('.static-replay-btn')].filter(btn => {
                        const r = btn.getBoundingClientRect();
                        return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
                    }).length
                };
            }
            const first = measure();
            // 完成第一句，验证“已完成诗句”增加面板高度后，第二句仍然安全。
            for (let i = 0; i < 7; i++) {
                const d = sm.getOrderData();
                const idx = Number(App.get('orderedRound').current()?.index || 0);
                const el = [...document.querySelectorAll('.tap-token:not(.used)')].find(x => x.dataset.text === d.expected[idx]);
                if (!el) throw new Error('small-screen missing token: ' + d.expected[idx]);
                el.click();
                await new Promise(r => setTimeout(r, 45));
            }
            await new Promise(r => setTimeout(r, 900));
            const second = measure();
            g.exitGame();
            st.savePref('showHintAlways', false);
            return { first, second };
        })()`);
        check('320×568 七言诗：候选字无越界/遮挡，点按尺寸足够，常显题面随诗句更新',
            smallScreenInfo.first.expected.length === 7
            && smallScreenInfo.first.hintText === smallScreenInfo.first.expected
            && smallScreenInfo.first.hintVisible && smallScreenInfo.first.hintSeparated
            && smallScreenInfo.first.covered.length === 0 && smallScreenInfo.first.out.length === 0
            && smallScreenInfo.first.tooSmall.length === 0 && smallScreenInfo.first.replayTooSmall === 0
            && smallScreenInfo.second.lineIdx === 1
            && smallScreenInfo.second.hintText === smallScreenInfo.second.expected
            && smallScreenInfo.second.hintText !== smallScreenInfo.first.hintText
            && smallScreenInfo.second.hintVisible && smallScreenInfo.second.hintSeparated
            && smallScreenInfo.second.covered.length === 0 && smallScreenInfo.second.out.length === 0
            && smallScreenInfo.second.tooSmall.length === 0 && smallScreenInfo.second.replayTooSmall === 0,
            smallScreenInfo);
        // ---- 10.9 手机横屏：静态点选不能压到提示条/级数按钮 ----
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 667, height: 375, deviceScaleFactor: 2, mobile: true });
        const landscapeFind = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state');
            st.savePref('playStyle','static');
            await __ftest.enter('zh','zh-chars');
            await new Promise(r => setTimeout(r, 650));
            const hint = document.getElementById('mode-speed-bar').getBoundingClientRect();
            const level = document.getElementById('level-switch').getBoundingClientRect();
            const bubbles = [...document.querySelectorAll('#static-layer .static-bubble')].map(el => {
                const r = el.getBoundingClientRect();
                const hit = c => !!c && r.bottom > c.top && r.top < c.bottom && r.right > c.left && r.left < c.right;
                return {
                    width: Math.round(r.width), height: Math.round(r.height),
                    out: r.left < -1 || r.right > 668 || r.top < 0 || r.bottom > 376,
                    hint: hit(hint), level: hit(level)
                };
            });
            g.exitGame();
            return { count: bubbles.length, bad: bubbles.filter(b => b.out || b.hint || b.level), bubbles };
        })()`);
        check('667×375 横屏点选：泡泡不越界、不压提示条/级数按钮',
            landscapeFind.count >= 4 && landscapeFind.bad.length === 0,
            { count: landscapeFind.count, bad: landscapeFind.bad });

        // ---- 10.9b 横屏飞行卡避开顶部 HUD，高频按钮保持 44px 触控尺寸 ----
        for (const [width, height] of [[844, 390], [667, 375], [568, 320], [390, 844]]) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
            const hud = await cdp.eval(`(async () => {
                const g = App.get('game'), st = App.get('state');
                st.savePref('playStyle', 'dynamic');
                st.savePref('showHintAlways', true);
                await __ftest.enter('zh', 'zh-chars');
                await new Promise(r => setTimeout(r, 1500));

                const visible = el => {
                    if (!el) return false;
                    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
                    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
                };
                const box = el => {
                    const r = el.getBoundingClientRect();
                    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
                };
                const hudEls = [
                    '.game-header', '#target-display', '#skip-target-btn', '#phrase-slot-panel'
                ].map(sel => {
                    const el = document.querySelector(sel);
                    return visible(el) ? { name: sel, ...box(el) } : null;
                }).filter(Boolean);
                const sr = document.getElementById('stage').getBoundingClientRect();
                const safeBottom = sr.top + App.get('spawn').topSafePx();
                const items = [...document.querySelectorAll('#flying-items .flying-item')]
                    .filter(visible).map(el => {
                        const r = el.getBoundingClientRect();
                        const label = el.querySelector('.flying-label');
                        const lr = label ? label.getBoundingClientRect() : null;
                        return {
                            text: el.dataset.itemText || el.textContent.trim().slice(0, 16),
                            left: lr && lr.width ? Math.min(r.left, lr.left) : r.left,
                            right: lr && lr.width ? Math.max(r.right, lr.right) : r.right,
                            top: lr && lr.height ? Math.min(r.top, lr.top) : r.top,
                            bottom: lr && lr.height ? Math.max(r.bottom, lr.bottom) : r.bottom
                        };
                    }).filter(r => r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight);
                const overlaps = (a, b) => a.left < b.right - 2 && a.right > b.left + 2
                    && a.top < b.bottom - 2 && a.bottom > b.top + 2;
                const covered = items.flatMap(item => hudEls.filter(h => overlaps(item, h))
                    .map(h => ({ text: item.text, hud: h.name, top: Math.round(item.top), bottom: Math.round(item.bottom) })));
                const buttons = [
                    ['back', document.getElementById('btn-exit-game')],
                    ['pause', document.getElementById('btn-toggle-pause')],
                    ['replay', document.getElementById('replay-btn')],
                    ['skip', document.getElementById('skip-target-btn')],
                    ['mode-dynamic', document.querySelector('[data-mode="dynamic"]')],
                    ['mode-static', document.querySelector('[data-mode="static"]')],
                    ['level', document.querySelector('.level-trigger')],
                    ['build-replay', document.querySelector('.build-replay-btn')],
                    ['static-replay', document.querySelector('.static-replay-btn')]
                ].filter(([, el]) => visible(el)).map(([name, el]) => ({ name, ...box(el) }));
                const tooSmall = buttons.filter(r => r.width < 43.5 || r.height < 43.5)
                    .map(r => ({ name: r.name, width: +r.width.toFixed(1), height: +r.height.toFixed(1) }));
                const safeTopCoversHud = innerHeight > innerWidth || hudEls.every(h => safeBottom >= h.bottom - 1);
                g.exitGame();
                return {
                    mode: st.get('currentMode'), vertical: innerHeight > innerWidth,
                    itemCount: items.length, covered, tooSmall, safeTopCoversHud,
                    safeBottom: Math.round(safeBottom), hudBottom: Math.round(Math.max(0, ...hudEls.map(h => h.bottom)))
                };
            })()`);
            check(`${width}×${height} ${hud.vertical ? '竖屏' : '横屏'}：飞行卡避开顶部 HUD，高频按钮触控尺寸≥44px`,
                hud.mode === 'find' && hud.itemCount > 0 && hud.covered.length === 0
                && hud.tooSmall.length === 0 && hud.safeTopCoversHud,
                hud);
            await sleep(250);
        }

        // 幽暗森林使用独立的随机散落轨迹，单独验证横屏出生与后续动画时刻。
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 568, height: 320, deviceScaleFactor: 2, mobile: true });
        const gloom = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state');
            st.savePref('playStyle', 'dynamic');
            st.savePref('showHintAlways', true);
            await __ftest.enter('zh', 'zh-chars');
            g.applySkinById('gloom-forest');
            await new Promise(r => setTimeout(r, 500));
            const overlaps = [];
            const measure = () => {
                const visible = el => {
                    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
                    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
                };
                const hud = ['.game-header', '#target-display', '#skip-target-btn'].map(sel => {
                    const el = document.querySelector(sel);
                    if (!visible(el)) return null;
                    const r = el.getBoundingClientRect();
                    return { name: sel, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
                }).filter(Boolean);
                for (const el of document.querySelectorAll('#flying-items .flying-item.scatter-free')) {
                    if (!visible(el)) continue;
                    const r = el.getBoundingClientRect(), label = el.querySelector('.flying-label');
                    const lr = label?.getBoundingClientRect();
                    const c = {
                        text: el.dataset.itemText || '',
                        left: lr?.width ? Math.min(r.left, lr.left) : r.left,
                        right: lr?.width ? Math.max(r.right, lr.right) : r.right,
                        top: lr?.height ? Math.min(r.top, lr.top) : r.top,
                        bottom: lr?.height ? Math.max(r.bottom, lr.bottom) : r.bottom
                    };
                    if (c.right <= 0 || c.left >= innerWidth) continue;
                    for (const h of hud) {
                        if (c.left < h.right - 2 && c.right > h.left + 2 && c.top < h.bottom - 2 && c.bottom > h.top + 2) {
                            overlaps.push({ text: c.text, hud: h.name, top: Math.round(c.top), bottom: Math.round(c.bottom) });
                        }
                    }
                }
            };
            for (let i = 0; i < 6; i++) {
                measure();
                await new Promise(r => setTimeout(r, 250));
            }
            const result = { overlaps, skin: st.get('currentSkin') };
            g.exitGame();
            g.applySkinById('candy');
            return result;
        })()`);
        check('568×320 幽暗森林：随机散落卡在多个动画时刻均不侵入顶部 HUD',
            gloom.skin === 'gloom-forest' && gloom.overlaps.length === 0, gloom);
        await cdp.send('Emulation.clearDeviceMetricsOverride');

        // ---- 10.10 动态拼一拼：槽位完整展示词句，重复原句保持隐藏 ----
        const buildHintInfo = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state');
            st.savePref('playStyle','dynamic'); st.savePref('orderedStyle','dynamic'); st.savePref('showHintAlways',false);
            await __ftest.enter('zh','zh-words');
            await new Promise(r => setTimeout(r, 600));
            const td = document.getElementById('target-display');
            const toggle = document.getElementById('hint-toggle');
            const hiddenDisplay = getComputedStyle(td).display;
            toggle.checked = true;
            toggle.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise(r => setTimeout(r, 350));
            const panel = document.getElementById('phrase-slot-panel');
            const replayTooSmall = [...panel.querySelectorAll('.build-replay-btn')].filter(btn => {
                const r = btn.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && (r.width < 43.5 || r.height < 43.5);
            }).length;
            const source = panel.querySelector('.phrase-source-hint');
            const sourceText = panel.querySelector('.phrase-source-text');
            const pr = panel.getBoundingClientRect();
            const slots = [...panel.querySelectorAll('.phrase-slot .slot-char')];
            const chars = (App.get('orderedRound').current()?.expected || []).join('');
            const shown = sourceText ? sourceText.textContent.trim() : '';
            const slotText = slots.map(s => s.textContent.trim()).join('');
            const sourceHidden = !!source && getComputedStyle(source).display === 'none';
            const slotsVisible = slots.length > 0 && slots.every(s => {
                const r = s.getBoundingClientRect();
                return r.width > 0 && r.height > 0;
            });
            const slotsInPanel = slots.every(s => {
                const r = s.getBoundingClientRect();
                return r.top >= pr.top - 2 && r.bottom <= pr.bottom + 2;
            });
            toggle.checked = false;
            toggle.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise(r => setTimeout(r, 300));
            const slotsAfterOff = [...panel.querySelectorAll('.phrase-slot .slot-char')]
                .map(s => s.textContent.trim()).join('');
            g.exitGame();
            st.savePref('showHintAlways', false);
            st.savePref('playStyle','static');
            return { mode: st.get('currentMode'), hiddenDisplay, shown, chars, slotText, sourceHidden,
                slotsVisible, slotsInPanel, slotsAfterOff, replayTooSmall,
                panelTop: Math.round(pr.top), panelBottom: Math.round(pr.bottom) };
        })()`);
        check('动态拼一拼：槽位完整展示当前词句，重复原句隐藏且开关不改变槽位',
            buildHintInfo.mode === 'build' && buildHintInfo.hiddenDisplay === 'none'
            && buildHintInfo.shown === buildHintInfo.chars
            && buildHintInfo.slotText === buildHintInfo.chars
            && buildHintInfo.sourceHidden && buildHintInfo.slotsVisible && buildHintInfo.slotsInPanel
            && buildHintInfo.replayTooSmall === 0
            && buildHintInfo.slotsAfterOff === buildHintInfo.slotText,
            buildHintInfo);

        // ---- 10.11 学数字：可爱动物图标 + 本地 SVG 必须随发布产物提供 ----
        const numberIconInfo = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state'), ui = App.get('ui');
            st.savePref('playStyle','static');
            ui.showLanguageMenu('math');
            const card = [...document.querySelectorAll('.topic-card')].find(c =>
                (c.querySelector('.topic-name')?.textContent || '').startsWith('学数字'));
            const entryIcon = card?.querySelector('.topic-icon')?.textContent || '';
            card.click();
            await new Promise(r => setTimeout(r, 700));
            const bubbles = [...document.querySelectorAll('#static-layer .static-bubble')].map(el => {
                const img = el.querySelector('.carrier-img');
                return {
                    text: el.dataset.itemText,
                    glyph: el.querySelector('.carrier-emoji')?.textContent || '',
                    src: img?.getAttribute('src') || '',
                    loaded: !!img && img.complete && img.naturalWidth > 0
                };
            });
            g.exitGame();
            const animals = ['🐰','🐱','🐶','🐼','🐨','🦊','🐯','🦁','🐷','🐸'];
            const visuals = App.get('visuals');
            const assets = await Promise.all(animals.map(emoji => new Promise(resolve => {
                const file = visuals.getCarrierAsset(emoji);
                const img = new Image();
                img.onload = () => resolve({ emoji, file, ok: img.naturalWidth > 0 });
                img.onerror = () => resolve({ emoji, file, ok: false });
                img.src = 'assets/twemoji/' + file;
            })));
            return {
                entryIcon, mode: st.get('currentMode'), count: bubbles.length, bubbles, assets,
                hasNumberKeycap: [entryIcon, ...bubbles.map(b => b.glyph)].some(x => /[0-9]️⃣|🔢/.test(x)),
                bubbleImagesLoaded: bubbles.every(b => !b.src || b.loaded),
                allAnimalAssetsLoaded: assets.every(a => a.ok)
            };
        })()`);
        check('学数字：入口和题卡使用动物图标，本地素材全部加载成功',
            numberIconInfo.entryIcon === '🐼'
            && numberIconInfo.mode === 'static-find' && numberIconInfo.count >= 4
            && !numberIconInfo.hasNumberKeycap && numberIconInfo.bubbleImagesLoaded
            && numberIconInfo.allAnimalAssetsLoaded,
            numberIconInfo);

        // ---- 11. 字母只朗读字母；游戏内动态/静态切换可用 ----
        const alphabetInfo = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state');
            st.savePref('playStyle', 'dynamic');
            await __ftest.enter('en', 'en-alphabet');
            await new Promise(r => setTimeout(r, 450));
            const target = st.get('currentTarget');
            const targetEl = document.getElementById('target-text');
            // 题面/朗读文本要在同一个时刻取，避免切玩法换题后读到下一题
            const display = targetEl?.dataset.speakText;
            const kind = targetEl?.dataset.speakKind;
            const before = App.get('audio').getSpeechLog().slice(-1)[0];
            document.getElementById('replay-btn').click();
            await new Promise(r => setTimeout(r, 80));
            const replay = App.get('audio').getSpeechLog().slice(-1)[0];
            const switchEl = document.getElementById('order-style-switch');
            const dynamicPressed = switchEl.querySelector('[data-play-style="dynamic"]')?.getAttribute('aria-pressed');
            switchEl.querySelector('[data-play-style="static"]').click();
            await new Promise(r => setTimeout(r, 500));
            const staticPressed = switchEl.querySelector('[data-play-style="static"]')?.getAttribute('aria-pressed');
            return {
                word: target && target.word,
                display, kind,
                before, replay,
                switchKind: switchEl.dataset.switchKind,
                dynamicPressed, staticPressed,
                mode: st.get('currentMode'),
                staticBubbles: document.querySelectorAll('#static-layer .static-bubble').length,
                preference: st.get('playStyle'),
                homeStyleBar: !!document.getElementById('play-style-bar')
            };
        })()`);
        // 朗读文本统一为小写单字母：系统 TTS 对单独大写字母会念 "capital X"
        const isLetterSpeech = entry => !!entry && /^[a-z]$/.test(String(entry.text))
            && entry.kind === 'alphabet'
            && entry.text.toLowerCase() !== String(alphabetInfo.word || '').toLowerCase();
        check('学字母：自动出题与重听只读字母（小写字母名，无 capital），不读 Apple 等例词',
            isLetterSpeech(alphabetInfo.before) && isLetterSpeech(alphabetInfo.replay)
            && /^[A-Za-z]$/.test(alphabetInfo.display) && alphabetInfo.display === alphabetInfo.display.toLowerCase()
            && alphabetInfo.kind === 'alphabet',
            alphabetInfo);
        check('游戏内切换：字母题可切到静态点选，主页无重复开关',
            alphabetInfo.switchKind === 'find' && alphabetInfo.dynamicPressed === 'true'
            && alphabetInfo.staticPressed === 'true' && alphabetInfo.mode === 'static-find'
            && alphabetInfo.staticBubbles >= 4 && alphabetInfo.preference === 'static'
            && alphabetInfo.homeStyleBar === false,
            alphabetInfo);

        // ---- 12. 动态泡泡方向：竖屏上升，横屏水平 ----
        await cdp.eval(`App.get('state').savePref('playStyle','dynamic')`);
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await cdp.eval(`__ftest.enter('en','en-alphabet')`);
        await cdp.waitFor('__ftest.flying().count > 0', 6000, 'vertical bubbles');
        await sleep(350);
        const verticalTracked = await cdp.eval(`(() => {
            const el = document.querySelector('#flying-items .flying-item');
            if (!el) return null;
            window.__verticalFlyer = el;
            const r = el.getBoundingClientRect();
            return { id: el.dataset.flyId, top: r.top, left: r.left, flowUp: el.classList.contains('flow-up') };
        })()`);
        await sleep(650);
        const verticalMoved = await cdp.eval(`(() => {
            const el = window.__verticalFlyer;
            if (!el || !el.isConnected) return false;
            return el.getBoundingClientRect().top < (${verticalTracked?.top || 0}) - 3;
        })()`);
        const vertical1 = await cdp.eval('__ftest.flying()');
        const vertical2 = await cdp.eval('__ftest.flying()');
        const verticalCss = await cdp.eval(`(() => {
            const el = document.querySelector('#flying-items .flying-item');
            if (!el) return null;
            const before = getComputedStyle(el).animationName;
            el.classList.add('creature-swim');
            const after = getComputedStyle(el).animationName;
            el.classList.remove('creature-swim');
            return { before, after };
        })()`);
        check('390×844 竖屏：泡泡向上移动，皮肤动画不改成横向游动',
            verticalMoved && !!verticalTracked?.flowUp && vertical1.flowUp.length > 0 && vertical1.flowUp.every(Boolean)
            && verticalCss.before === 'flyUp' && verticalCss.after === 'flyUp',
            { verticalMoved, vertical1, vertical2, verticalCss });

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
        await cdp.waitFor(`[...document.querySelectorAll('#flying-items .flying-item')].some(el => !el.classList.contains('flow-up'))`, 4000, 'horizontal flyers after rotation');
        await sleep(350);
        const horizontal1 = await cdp.eval('__ftest.flying()');
        await sleep(850);
        const horizontal2 = await cdp.eval('__ftest.flying()');
        const horizontalMoved = horizontal1.ids.some((id, i) => {
            const j = horizontal2.ids.indexOf(id);
            return j >= 0 && horizontal2.lefts[j] < horizontal1.lefts[i] - 3;
        });
        check('844×390 横屏：泡泡改为水平向左移动',
            horizontalMoved && horizontal1.flowUp.every(v => v === false)
            && horizontal2.animations.every(name => /Left|Bird/.test(name)),
            { horizontalMoved, horizontal1, horizontal2 });

        // 暂停期间旋转：恢复时不能继续沿用旧坐标轴上的节点。
        const rotated = await cdp.eval(`(async () => {
            const g = App.get('game');
            g.pauseForSettings();
            return { paused: App.get('state').get('paused'), oldCount: document.querySelectorAll('#flying-items .flying-item').length };
        })()`);
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await sleep(350);
        const rotatedBeforeResume = await cdp.eval(`[...document.querySelectorAll('#flying-items .flying-item')].map(el => el.classList.contains('flow-up'))`);
        await cdp.eval(`App.get('game').resumeFromSettings()`);
        await cdp.waitFor(`document.querySelectorAll('#flying-items .flying-item.flow-up').length > 0`, 5000, 'vertical refill after rotation');
        const rotatedAfter = await cdp.eval(`(() => {
            const els = [...document.querySelectorAll('#flying-items .flying-item')];
            return { count: els.length, allVertical: els.every(el => el.classList.contains('flow-up')),
                paused: App.get('state').get('paused') };
        })()`);
        check('暂停后横竖屏切换：恢复时清除旧方向并按新方向补铺',
            rotated.paused && rotatedBeforeResume.every(v => v === false)
            && rotatedAfter.count > 0 && rotatedAfter.allVertical && !rotatedAfter.paused,
            { rotated, rotatedBeforeResume, rotatedAfter });
        await cdp.send('Emulation.clearDeviceMetricsOverride');

        // ---- 12.5 学单词：本地录音 + 动态/静态长词在多尺寸下不越界 ----
        await cdp.eval(`App.get('audio').forceStop()`);
        const audioInfo = await cdp.eval(`(async () => {
            const audio = App.get('audio'), g = App.get('game'), st = App.get('state');
            st.savePref('playStyle', 'static');
            await __ftest.enterRealWords();
            await new Promise(r => setTimeout(r, 500));
            const el = document.getElementById('target-text');
            const text = el.dataset.speakText;
            document.getElementById('replay-btn').click();
            await new Promise(r => setTimeout(r, 250));
            const logs = audio.getSpeechLog();
            const replay = logs.slice().reverse().find(x => x.text === text && x.kind === 'word');
            const response = await fetch('assets/audio/en-words/manifest.json');
            const manifest = await response.json();
            g.exitGame();
            return { text, kind: el.dataset.speakKind, replay, hasFile: !!manifest.words[text], status: response.status };
        })()`);
        check('学单词：重听使用本地英文录音且发布资源可访问',
            audioInfo.kind === 'word' && audioInfo.hasFile && audioInfo.status === 200
            && audioInfo.replay?.text === audioInfo.text
            && audioInfo.replay?.source === 'local-audio' && audioInfo.replay?.file,
            audioInfo);

        const commonAudio = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state'), audio = App.get('audio');
            await __ftest.enter('en', 'en-common');
            await new Promise(r => setTimeout(r, 400));
            const el = document.getElementById('target-text');
            const text = el.dataset.speakText;
            document.getElementById('replay-btn').click();
            await new Promise(r => setTimeout(r, 220));
            const log = audio.getSpeechLog().slice().reverse().find(x => x.text === text && x.kind === 'word');
            const manifest = await (await fetch('assets/audio/en-words/manifest.json')).json();
            const entry = manifest.words[String(text).toLowerCase()];
            // v2 清单：{ female, male }；提问/重听统一女声（缺该性别则退回另一性别，与运行时一致）
            const gender = 'female';
            const file = typeof entry === 'string' ? entry : (entry && (entry[gender] || entry.female || entry.male));
            const status = file ? (await fetch('assets/audio/en-words/' + file)).status : 0;
            g.exitGame();
            return { text, kind: el.dataset.speakKind, log, file, status };
        })()`);
        check('英文数字/星期/月份：同样使用本地单词发音',
            commonAudio.kind === 'word' && commonAudio.file && commonAudio.status === 200
            && commonAudio.log?.source === 'local-audio', commonAudio);

        const sentenceAudio = await cdp.eval(`(async () => {
            const g = App.get('game'), audio = App.get('audio');
            await __ftest.enterEnglishSentences('tap');
            const expected = App.get('staticModes').getOrderData().expected.join(' ');
            document.querySelector('.static-replay-btn').click();
            await new Promise(r => setTimeout(r, 220));
            const log = audio.getSpeechLog().slice().reverse().find(x => x.text === expected && x.kind === 'sentence');
            const manifest = await (await fetch('assets/audio/en-sentences/manifest.json')).json();
            const entry = manifest.sentences[expected.toLowerCase()];
            // 提问/重听统一女声（缺该性别则退回另一性别，与运行时一致）
            const gender = 'female';
            const file = typeof entry === 'string' ? entry : (entry && (entry[gender] || entry.female || entry.male));
            const status = file ? (await fetch('assets/audio/en-sentences/' + file)).status : 0;
            g.exitGame();
            return { expected, log, file, status };
        })()`);
        check('英文日常口语：重听使用本地整句发音',
            sentenceAudio.file && sentenceAudio.status === 200
            && sentenceAudio.log?.source === 'local-audio', sentenceAudio);

        const wordLayouts = [];
        for (const style of ['dynamic', 'static']) {
            for (const [width, height] of [[320, 568], [390, 844], [667, 375], [844, 390]]) {
                await cdp.send('Emulation.setDeviceMetricsOverride', {
                    width, height, deviceScaleFactor: 2, mobile: width < 600
                });
                await cdp.eval(`__ftest.enterLongWords(${JSON.stringify(style)})`);
                if (style === 'dynamic') {
                    // grandmother 已被固定为当前目标，竖屏限流也会优先放行答案；
                    // 仍给足真实出生周期，避免把生成延迟误判成布局失败。
                    await cdp.waitFor(`[...document.querySelectorAll('#flying-items .flying-item')].some(el => el.dataset.itemText === 'grandmother')`, 9000, 'grandmother spawned');
                    await sleep(700);
                } else {
                    await sleep(850);
                }
                await cdp.eval(`document.getElementById('target-display').classList.remove('hint-hidden')`);
                await sleep(80);
                const layout = await cdp.eval('__ftest.wordLayout()');
                wordLayouts.push({ style, width, height, ...layout });
                check(`单词布局 ${style} ${width}×${height}：长词完整、无越界/底部遮挡`,
                    layout.count >= (style === 'static' ? 4 : 1) && layout.visible > 0 && layout.bad.length === 0
                    && !layout.targetOverflow
                    && layout.targetRect.left >= -1 && layout.targetRect.right <= width + 1
                    && layout.grandmother && layout.grandmother.fit
                    && (style !== 'dynamic' || width > height
                        || (layout.grandmother.left >= -1 && layout.grandmother.right <= width + 1))
                    && (style === 'dynamic' || (layout.grandmother.left >= -1 && layout.grandmother.right <= width + 1)),
                    { count: layout.count, visible: layout.visible, bad: layout.bad,
                        target: layout.target, targetOverflow: layout.targetOverflow,
                        grandmother: layout.grandmother && {
                            left: layout.grandmother.left, right: layout.grandmother.right,
                            top: layout.grandmother.top, bottom: layout.grandmother.bottom,
                            fit: layout.grandmother.fit
                        } });
                await cdp.eval(`App.get('game').exitGame()`);
                await sleep(180);
            }
        }

        // 大字号 + 大载体：静态布局应继续降档/缩尺寸，而不是把长词推出屏幕。
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await cdp.eval(`__ftest.enterLongWords('static', 14, 30)`);
        await sleep(900);
        const largeFontLayout = await cdp.eval('__ftest.wordLayout()');
        check('大字号设置：静态英文长词仍完整可见且不压底部开关',
            largeFontLayout.visible >= 4 && largeFontLayout.bad.length === 0 && !largeFontLayout.targetOverflow,
            { visible: largeFontLayout.visible, bad: largeFontLayout.bad, targetOverflow: largeFontLayout.targetOverflow });
        await cdp.eval(`App.get('game').exitGame()`);

        // 学单词也必须保留游戏内动态/静态切换，而不是只对字母生效。
        const wordSwitch = await cdp.eval(`(async () => {
            const st = App.get('state'), g = App.get('game');
            st.savePref('playStyle', 'dynamic');
            await __ftest.enter('en', 'en-words');
            await new Promise(r => setTimeout(r, 350));
            const sw = document.getElementById('mode-speed-bar');
            const before = { display: getComputedStyle(sw).display,
                kind: 'find',
                pressed: sw.querySelector('[data-mode="dynamic"]')?.classList.contains('selected') };
            sw.querySelector('[data-mode="static"]').click();
            await new Promise(r => setTimeout(r, 700));
            const after = { mode: st.get('currentMode'), preference: st.get('playStyle'),
                pressed: sw.querySelector('[data-mode="static"]')?.classList.contains('selected'),
                count: document.querySelectorAll('#static-layer .static-bubble').length,
                level: st.get('currentLevelId') };
            g.exitGame();
            return { before, after };
        })()`);
        check('学单词：游戏内动态/静态切换可用并重开本关',
            wordSwitch.before.display !== 'none' && wordSwitch.before.kind === 'find'
            && wordSwitch.before.pressed === true
            && wordSwitch.after.mode === 'static-find' && wordSwitch.after.preference === 'static'
            && wordSwitch.after.pressed === true && wordSwitch.after.count >= 4
            && /-lv1$/.test(wordSwitch.after.level || ''),
            wordSwitch);

        // 其他 find 主题（汉字）同样检查；拼句/配对/数学不显示无效的动态静态开关。
        const otherTopics = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state');
            st.savePref('playStyle', 'static');
            const out = {};
            await __ftest.enter('zh', 'zh-chars');
            await new Promise(r => setTimeout(r, 500));
            App.get('hints').relayout();
            await new Promise(r => setTimeout(r, 300));
            out.chars = __ftest.fighterInfo();
            out.charsLayout = __ftest.wordLayout();
            g.exitGame();
            await new Promise(r => setTimeout(r, 200));
            st.savePref('orderedStyle', 'tap');
            await __ftest.enter('zh', 'zh-words');
            await new Promise(r => setTimeout(r, 450));
            out.order = __ftest.fighterInfo();
            out.orderButtons = [...document.querySelectorAll('#order-style-switch [data-order-style]')].map(b => b.dataset.orderStyle);
            g.exitGame();
            await new Promise(r => setTimeout(r, 200));
            await __ftest.enter('zh', 'zh-antonyms');
            await new Promise(r => setTimeout(r, 450));
            out.match = __ftest.fighterInfo();
            g.exitGame();
            await new Promise(r => setTimeout(r, 200));
            App.get('ui').showLanguageMenu('math');
            const mathCard = [...document.querySelectorAll('.topic-card')].find(c =>
                (c.querySelector('.topic-name')?.textContent || '').startsWith('数学闯关'));
            mathCard?.click();
            await new Promise(r => setTimeout(r, 650));
            out.math = __ftest.fighterInfo();
            g.exitGame();
            return out;
        })()`);
        check('其他主题：汉字布局正常，拼句保留三种操作，配对/数学无无效开关',
            otherTopics.chars.mode === 'static-find' && otherTopics.charsLayout.bad.length === 0
            && otherTopics.order.mode === 'static-order' && otherTopics.order.orderSwitch !== 'none'
            && JSON.stringify(otherTopics.orderButtons.sort()) === JSON.stringify(['tap', 'drag', 'dynamic'].sort())
            && otherTopics.match.mode === 'match' && otherTopics.match.orderSwitch === 'flex'
            && otherTopics.math.mode === 'math' && otherTopics.math.orderSwitch === 'none',
            otherTopics);

        // 学近反义词：两套题库合并一个入口；左下角近/反义词切换保留级数。
        const pairRelation = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state');
            g.exitGame();
            await new Promise(r => setTimeout(r, 200));
            st.savePref('pairRelation', 'antonym');
            await __ftest.enter('zh', 'zh-antonyms');
            await new Promise(r => setTimeout(r, 450));

            const readState = () => ({
                mode: st.get('currentMode'),
                relation: st.get('pairRelation'),
                topicMode: st.get('currentTopic')?.mode,
                levelId: st.get('currentLevelId'),
                first: st.get('currentTopic')?.items?.[0],
                label: document.querySelector('#target-label')?.textContent || '',
                buttons: [...document.querySelectorAll('#pair-relation-switch .btn')].map(b => ({
                    text: b.textContent,
                    relation: b.dataset.pairRelation,
                    selected: b.classList.contains('selected'),
                    pressed: b.getAttribute('aria-pressed')
                })),
                switchDisplay: document.querySelector('#pair-relation-switch')?.style.display,
                modeDisplay: document.querySelector('[data-mode="dynamic"]')?.style.display,
                barLeftBottom: (() => {
                    const r = document.querySelector('#mode-speed-bar')?.getBoundingClientRect();
                    return r ? { left: r.left, bottom: window.innerHeight - r.bottom } : null;
                })()
            });

            const initial = readState();
            document.querySelector('#pair-relation-switch .btn[data-pair-relation="synonym"]')?.click();
            await new Promise(r => setTimeout(r, 600));
            const synonym = readState();
            document.querySelector('#pair-relation-switch .btn[data-pair-relation="antonym"]')?.click();
            await new Promise(r => setTimeout(r, 600));
            const antonym = readState();
            g.exitGame();
            return { initial, synonym, antonym };
        })()`);
        const selectedButton = (state, relation) => state.buttons.find(b =>
            b.relation === relation && b.selected && b.pressed === 'true');
        check('学近反义词：合并入口 + 左下角近/反义词切换，级数不丢失',
            pairRelation.initial.mode === 'match'
            && pairRelation.initial.relation === 'antonym'
            && pairRelation.initial.topicMode === 'antonym'
            && selectedButton(pairRelation.initial, 'antonym')
            && pairRelation.synonym.relation === 'synonym'
            && pairRelation.synonym.topicMode === 'synonym'
            && selectedButton(pairRelation.synonym, 'synonym')
            && pairRelation.synonym.first?.right === '巨'
            && /近义词/.test(pairRelation.synonym.label)
            && pairRelation.synonym.levelId === pairRelation.initial.levelId
            && pairRelation.antonym.relation === 'antonym'
            && pairRelation.antonym.topicMode === 'antonym'
            && selectedButton(pairRelation.antonym, 'antonym')
            && pairRelation.antonym.first?.right === '小'
            && /反义词/.test(pairRelation.antonym.label)
            && pairRelation.antonym.levelId === pairRelation.initial.levelId
            && pairRelation.initial.switchDisplay === 'inline-flex'
            && pairRelation.initial.modeDisplay === 'none'
            && pairRelation.initial.buttons.some(b => b.text === '近义词')
            && pairRelation.initial.buttons.some(b => b.text === '反义词'),
            pairRelation);

        // 竖屏学词语静态：n=4 时补到 6；长词 / 窄屏优先单列或对称，不丢答案、不压控件。
        for (const [width, height] of [[320, 568], [390, 844]]) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
            for (const orderedStyle of ['tap', 'drag']) {
                await cdp.eval(`(async () => {
                    const s = App.get('state'), g = App.get('game');
                    g.exitGame();
                    await new Promise(r => setTimeout(r, 180));
                    s.savePref('playStyle', 'static');
                    s.savePref('orderedStyle', ${JSON.stringify(orderedStyle)});
                    s.savePref('itemCount', 4);
                    s.savePref('playVariant', 'off');
                    await __ftest.enter('zh', 'zh-words');
                    await new Promise(r => setTimeout(r, 550));
                })()`);

                const result = await cdp.eval(`(() => {
                    const board = document.querySelector(${orderedStyle === 'tap' ? `'.tap-board'` : `'.static-order-tokens'`});
                    const scope = board || document.querySelector('#static-layer');
                    const tokens = [...(scope?.querySelectorAll(${orderedStyle === 'tap' ? `'.tap-token:not(.in-slot)'` : `'.static-token:not(.in-slot)'`}) || [])]
                        .filter(el => el.style.display !== 'none');
                    const rects = tokens.map(el => {
                        const r = el.getBoundingClientRect();
                        const text = el.querySelector('.token-text');
                        return {
                            text: el.dataset.text,
                            answer: el.dataset.answer === '1',
                            left: r.left, right: r.right, top: r.top, bottom: r.bottom,
                            width: r.width, height: r.height,
                            scrollWidth: text?.scrollWidth || 0,
                            clientWidth: text?.clientWidth || 0
                        };
                    });
                    const overlap = (a, b) => a.left < b.right - 2 && a.right > b.left + 2
                        && a.top < b.bottom - 2 && a.bottom > b.top + 2;
                    const overlaps = [];
                    for (let i = 0; i < rects.length; i++) {
                        for (let j = i + 1; j < rects.length; j++) {
                            if (overlap(rects[i], rects[j])) overlaps.push([rects[i].text, rects[j].text]);
                        }
                    }
                    const innerWidthNow = innerWidth;
                    const innerHeightNow = innerHeight;
                    const inside = rects.every(r => r.left >= -1 && r.right <= innerWidthNow + 1
                        && r.top >= -1 && r.bottom <= innerHeightNow + 1);
                    const answerCount = rects.filter(r => r.answer).length;
                    const total = rects.length;
                    return { rects, overlaps, inside, answerCount, total, singleColumn: board?.classList.contains('tap-board--single-column') || false };
                })()`);
                check(`竖屏学词语 ${orderedStyle} ${width}×${height}：六个完整 token、对称 / 不重叠 / 不越界，其它项不丢`,
                    result.total === 6 && result.answerCount >= 1
                    && result.overlaps.length === 0 && result.inside
                    && result.rects.every(r => r.scrollWidth <= r.clientWidth + 2)
                    && result.rects.every(r => r.width >= 40 && r.height >= 36),
                    result);
            }
        }

        // ---- 12.5b 数学/配对：没有无效开关，答案卡同样不能钻进底部控件 ----
        const otherLayouts = [];
        for (const [width, height] of [[320, 568], [667, 375]]) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 600 });
            const auditOther = async kind => {
                await cdp.eval(`App.get('game').exitGame()`);
                await sleep(180);
                if (kind === 'match') {
                    await cdp.eval(`__ftest.enter('zh', 'zh-antonyms')`);
                } else {
                    await cdp.eval(`(() => {
                        App.get('ui').showLanguageMenu('math');
                        [...document.querySelectorAll('.topic-card')].find(c =>
                            (c.querySelector('.topic-name')?.textContent || '').startsWith('数学闯关'))?.click();
                    })()`);
                }
                await cdp.waitFor(`document.querySelectorAll('#flying-items .flying-item').length > 0`, 8000, `${kind} choices`);
                await sleep(650);
                const info = await cdp.eval(`({ ...__ftest.fighterInfo(), ...__ftest.englishOrderLayout(), math: __ftest.mathInfo() })`);
                otherLayouts.push({ kind, width, height, ...info });
                check(`${kind === 'math' ? '数学' : '配对'} ${width}×${height}：无无效开关，题面/答案卡不压底部控件`,
                    info.active && info.mode === kind
                    && (kind === 'match' ? info.orderSwitch === 'flex' : info.orderSwitch === 'none')
                    && info.targetFits && info.panelFits && info.outside.length === 0
                    && info.tokenCount > 0,
                    { mode: info.mode, orderSwitch: info.orderSwitch, target: info.target,
                        targetFits: info.targetFits, panelFits: info.panelFits,
                        outside: info.outside, tokenCount: info.tokenCount,
                        choices: info.math?.choiceCount, question: info.math?.question?.text });
            };
            await auditOther('match');
            await auditOther('math');
        }

        // ---- 12.6 英文数字/月份与口语：完整题面、候选词、槽位和底部开关 ----
        const englishLayouts = [];
        for (const [width, height] of [[320, 568], [390, 844], [667, 375], [844, 390]]) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 600 });
            for (const style of ['tap', 'drag', 'dynamic']) {
                await cdp.eval(`__ftest.enterEnglishSentences(${JSON.stringify(style)})`);
                if (style !== 'dynamic') {
                    // 刚切换视口/上一局退出时，题面可能还处于 hint-hidden 或尚未渲染完成；
                    // 等它真正可见后再测，避免把一帧过渡态当成布局回归。
                    await cdp.waitFor(`(() => {
                        const gs = document.getElementById('game-screen');
                        const d = document.getElementById('target-display');
                        const t = document.getElementById('target-text');
                        if (!gs || !d || !t) return false;
                        return gs.classList.contains('order-hint-visible')
                            && getComputedStyle(d).display !== 'none'
                            && !d.classList.contains('hint-hidden')
                            && t.getBoundingClientRect().width > 0;
                    })()`, 4000, 'english target visible');
                    await sleep(220);
                }
                const samples = [];
                let layout;
                if (style === 'dynamic') {
                    await cdp.send('Page.bringToFront');
                    // 首批会延迟补发并逐个错开出生；等待当前所需词真正出现，而不是只取一个空帧。
                    const deadline = Date.now() + 8000;
                    do {
                        layout = await cdp.eval('__ftest.englishOrderLayout()');
                        samples.push(layout);
                        if (layout.needVisible) break;
                        if (Date.now() < deadline) await sleep(300);
                    } while (Date.now() < deadline && !layout.needVisible);
                    // 字体就绪、题面换行和开局校正会多次 reflow。等待动画继续推进后再测一次，
                    // 防止把含 translateY 的屏幕坐标重复写回 top，造成卡片突然跳过题面。
                    await cdp.eval(`App.get('spawn').reflowVisible?.()`);
                    await sleep(650);
                    layout = await cdp.eval('__ftest.englishOrderLayout()');
                    samples.push(layout);
                } else {
                    await sleep(650);
                    layout = await cdp.eval('__ftest.englishOrderLayout()');
                    samples.push(layout);
                }
                const outside = samples.flatMap(s => s.outside);
                const sawTokens = samples.some(s => s.tokenCount > 0);
                const sawNeed = samples.some(s => s.needVisible);
                let filled = null;
                if (style !== 'dynamic' && width === 320) filled = await cdp.eval('__ftest.fillFirstEnglishWord()');
                englishLayouts.push({ width, height, style, ...layout, filled });
                check(`英文口语 ${style} ${width}×${height}：题面/面板完整，候选词不越界、不压开关`,
                    layout.active && !layout.paused
                    && layout.expected.length === 4
                    && layout.target === layout.expected.join(' ') && layout.targetFits && layout.panelFits
                    && outside.length === 0
                    && (style === 'dynamic' ? (sawTokens && sawNeed) : layout.tokenCount >= 4)
                    && (!filled || (filled.inSlot && !filled.overflow)),
                    { target: layout.target, expected: layout.expected, targetFits: layout.targetFits,
                        panelFits: layout.panelFits, outside, tokenCount: layout.tokenCount,
                        sampleCounts: samples.map(s => s.tokenCount), sawNeed,
                        mode: layout.mode, active: layout.active, paused: layout.paused,
                        locked: layout.locked, nextIdx: layout.nextIdx, hidden: await cdp.eval('document.hidden'),
                        visibility: await cdp.eval('document.visibilityState'), filled });
                await cdp.eval(`App.get('game').exitGame()`);
                await sleep(220);
            }

            await cdp.eval(`(async () => {
                App.get('state').savePref('playStyle', 'static');
                await __ftest.enter('en', 'en-common');
                await new Promise(r => setTimeout(r, 600));
                document.getElementById('target-display').classList.remove('hint-hidden');
                App.get('hints').relayout();
                await new Promise(r => setTimeout(r, 350));
            })()`);
            const common = await cdp.eval('__ftest.wordLayout()');
            check(`英文月份/星期 ${width}×${height}：长词完整且无底部遮挡`,
                common.bad.length === 0 && !common.targetOverflow
                && common.targetRect.left >= -1 && common.targetRect.right <= width + 1,
                { target: common.target, bad: common.bad, targetOverflow: common.targetOverflow });
            await cdp.eval(`App.get('game').exitGame()`);
            await sleep(200);
        }
        // ---- 12.6b 英文口语：答对后的中文释义整行显示在槽位下方，左上角胶囊不膨胀 ----
        for (const style of ['tap', 'drag']) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
            await cdp.eval(`__ftest.enterEnglishSentences(${JSON.stringify(style)})`);
            await sleep(500);
            const before = await cdp.eval(`(() => {
                const r = document.getElementById('target-display').getBoundingClientRect();
                return { width: r.width, height: r.height };
            })()`);
            const meaning = await cdp.eval(`__ftest.completeEnglishSentence()`);
            check(`英文口语 ${style}：答对后中文释义整行显示在槽位下方`,
                !!meaning && meaning.inPanel && !!meaning.text
                && meaning.count === 1 && meaning.slotsCorrect
                && meaning.fontSize >= 15
                && !meaning.targetHasChinese
                && meaning.targetWidth <= before.width + 2
                && meaning.targetHeight <= before.height + 2,
                { style, before, meaning });
            await cdp.eval(`App.get('game').exitGame()`);
            await sleep(200);
        }
        await cdp.eval(`App.get('state').savePref('showHintAlways', false); App.get('state').savePref('orderedStyle', 'tap');`);

        for (const [width, height] of [[320, 568], [667, 375]]) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 600 });
            await cdp.eval(`__ftest.enterEnglishSentences('dynamic')`);
            await cdp.send('Page.bringToFront');
            const play = await cdp.eval(`__ftest.playEnglishBuild()`);
            check(`英文动态拼句 ${width}×${height}：按顺序点完四词并完成整句`,
                play.steps.length === 4 && play.steps.every(s => !s.missing)
                && play.next === 4 && play.correctOnce === 1,
                play);
            await cdp.eval(`App.get('game').exitGame()`);
            await sleep(200);
        }

        await cdp.send('Emulation.clearDeviceMetricsOverride');

        // ---- 11.1 正确词飞出屏幕后必须很快重新出现 ----
        // 模拟旧泡泡已飞出屏幕、但还没到 animationend 被移除；它不能长期挡住正确答案补发。
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        const needRespawn = await cdp.eval(`(async () => {
            const sleep = ms => new Promise(r => setTimeout(r, ms));
            const g = App.get('game'), st = App.get('state');
            st.savePref('speedLevel', 5);
            st.savePref('playStyle', 'dynamic');
            App.get('ui').showLanguageMenu('en');
            await g.enterTopic(window.topicsByLanguage.en.find(t => t.id === 'en-words'));
            await sleep(900);
            const target = st.get('currentTarget');
            const text = target ? App.get('modes').getDisplayText(target) : null;
            const layer = document.getElementById('flying-items');
            // 清掉屏上已有的同名泡泡，模拟「正确单词已经消失」
            [...layer.querySelectorAll('.flying-item')].forEach(el => {
                if (el.dataset.itemText !== text) return;
                el.remove();
                st.all().flyingElements = st.all().flyingElements.filter(x => x !== el);
            });
            // 再放一个已飞出屏幕、但仍 connected 的旧元素
            const stale = document.createElement('div');
            stale.className = 'flying-item';
            stale.dataset.itemText = text;
            stale.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:10px;height:10px;';
            layer.appendChild(stale);
            st.all().flyingElements.push(stale);
            const spawned = [];
            const mo = new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) {
                if (n.nodeType !== 1) return;
                spawned.push(n.dataset.itemText);
            }});
            mo.observe(layer, { childList: true });
            await sleep(6000);
            mo.disconnect();
            st.all().flyingElements = st.all().flyingElements.filter(x => x !== stale);
            stale.remove();
            g.exitGame();
            const idx = spawned.indexOf(text);
            return { text, spawned: spawned.slice(0, 8), firstNeedIndex: idx, withinFive: idx >= 0 && idx < 5 };
        })()`);
        check('正确词消失后（屏外旧元素仍在）能在后续 5 个词内重新出现',
            needRespawn.text && needRespawn.withinFive, needRespawn);
        await cdp.send('Emulation.clearDeviceMetricsOverride');

        // ---- 13. 新功能：皮肤 / 玩法 / 学单词中文释义 ----
        const featureInfo = await cdp.eval(`(() => {
          const cfg = App.get('config');
          const modes = App.get('modes');
          const st = App.get('state');
          return {
            skins: cfg.SKINS.map(s => s.id),
            variants: modes.PLAY_VARIANTS.map(v => v.id),
            hasRefresh: typeof App.get('game').refreshAuxLabels === 'function'
          };
        })()`);
        const newSkins = ['magic', 'pixel', 'underwater', 'jungle'];
        const newVariants = ['odd', 'rush'];
        check('新增 4 款皮肤已注册', newSkins.every(id => featureInfo.skins.includes(id)), featureInfo.skins);
        check('新增 2 种玩法已注册', newVariants.every(id => featureInfo.variants.includes(id)), featureInfo.variants);
        check('辅助标签即时刷新接口存在', featureInfo.hasRefresh, featureInfo.hasRefresh);

        // 学单词泡泡：默认显示中文，关闭后消失
        const wordAux = await cdp.eval(`(async () => {
          const st = App.get('state');
          st.savePref('playVariant', 'off');
          st.savePref('playStyle', 'dynamic');
          st.savePref('showWordZh', true);
          await __ftest.enter('en', 'en-words');
          await new Promise(r => setTimeout(r, 900));
          const on = [...document.querySelectorAll('#flying-items .flying-item')]
            .map(el => ({ zh: !!el.querySelector('.word-zh'), text: el.dataset.itemText }));
          st.savePref('showWordZh', false);
          App.get('game').refreshAuxLabels();
          const off = [...document.querySelectorAll('#flying-items .flying-item')]
            .map(el => ({ zh: !!el.querySelector('.word-zh'), text: el.dataset.itemText }));
          return { on, off };
        })()`);
        check('学单词泡泡默认显示中文释义', wordAux.on.length > 0 && wordAux.on.every(x => x.zh), wordAux.on);
        check('关闭设置后中文释义消失且英文保留',
            wordAux.off.length > 0 && wordAux.off.every(x => !x.zh && !!x.text), wordAux.off);
        await cdp.eval(`App.get('state').savePref('showWordZh', true); App.get('game').exitGame()`);

        // 字母朗读：显示形态与朗读文本大小写一致（小写不再被强制念成大写）
        const letterSpeak = await cdp.eval(`(async () => {
          const st = App.get('state');
          st.savePref('playVariant', 'off');
          App.get('ui').showLanguageMenu('en');
          await App.get('game').enterTopic(window.topicsByLanguage.en.find(t => t.id === 'en-alphabet'));
          await new Promise(r => setTimeout(r, 450));
          const out = [];
          for (let i = 0; i < 4; i++) {
            const el = document.getElementById('target-text');
            const shown = el ? (el.dataset.plainText || el.textContent) : '';
            App.get('game').replayTarget();
            await new Promise(r => setTimeout(r, 90));
            // 朗读日志上限 50 条，用最后一条，不能按长度切片
            const last = App.get('audio').getSpeechLog().slice(-1)[0] || {};
            out.push({ shown, spoken: last.text, kind: last.kind });
            App.get('game').skipCurrentTarget();
            await new Promise(r => setTimeout(r, 320));
          }
          return out;
        })()`);
        check('字母朗读：屏幕上大写也只听小写字母名（不出 capital）',
            letterSpeak.length > 0 && letterSpeak.every(x =>
                x.spoken === String(x.shown).toLowerCase() && x.kind === 'alphabet'), letterSpeak);
        await cdp.eval(`App.get('game').exitGame()`);

        // 学字母三级：小写 / 大写 / 随机；屏幕形态随之变化，朗读始终只给字母本身
        const alphabetLevels = await cdp.eval(`(async () => {
          const st = App.get('state'), cfg = App.get('config');
          st.savePref('playStyle', 'dynamic');
          st.savePref('playVariant', 'off');
          const levels = (cfg.LEVELS || []).filter(l => l.categoryId === 'en-alphabet')
              .sort((a, b) => a.difficulty - b.difficulty);
          const out = { labels: levels.map(l => l.levelName || ('第' + l.difficulty + '级')), cases: [] };
          const topic = window.topicsByLanguage.en.find(t => t.id === 'en-alphabet');
          for (const lv of levels) {
            await App.get('game').enterTopic(topic, lv);
            await new Promise(r => setTimeout(r, 420));
            const el = document.getElementById('target-text');
            out.cases.push({
              level: lv.levelId,
              shown: el ? (el.dataset.plainText || '') : '',
              speak: el ? (el.dataset.speakText || '') : ''
            });
            App.get('game').exitGame();
          }
          return out;
        })()`);
        const lvCase = alphabetLevels.cases || [];
        check('学字母三级：小写 / 大写 / 随机，屏幕按级变化且朗读只给字母',
            JSON.stringify(alphabetLevels.labels) === JSON.stringify(['小写', '大写', '随机'])
            && lvCase.length === 3
            && /^[a-z]$/.test(lvCase[0].shown) && /^[A-Z]$/.test(lvCase[1].shown)
            && /^[A-Za-z]$/.test(lvCase[2].shown)
            && lvCase.every(c => /^[a-z]$/.test(c.speak)),
            alphabetLevels);

        // 年级级数：日常口语 + 中文成语/词语等，幼儿园→初三 10 档 + 随机
        const gradePicker = await cdp.eval(`(async () => {
          const out = {};
          for (const [lang, id] of [['en','en-sentences'],['zh','zh-idioms'],['zh','zh-words']]) {
            App.get('state').set('language', lang);
            App.get('ui').showLanguageMenu(lang);
            const topic = window.topicsByLanguage[lang].find(t => t.id === id);
            await App.get('game').enterTopic(topic);
            await new Promise(r => setTimeout(r, 260));
            const sw = document.getElementById('level-switch');
            sw.querySelector('button').click();
            const pop = document.getElementById('level-picker-overlay');
            out[id] = {
              visible: getComputedStyle(sw).display !== 'none',
              labels: Array.from(pop.querySelectorAll('button')).map(b => b.textContent)
            };
          }
          return out;
        })()`);
        const grades = ['幼儿园','一年级','二年级','三年级','四年级','五年级','六年级','初一','初二','初三'];
        check('日常口语/成语/词语：级数按钮含幼儿园→初三 10 档 + 随机',
            Object.values(gradePicker).every(x => x.visible
                && JSON.stringify(x.labels.slice(0, 10)) === JSON.stringify(grades)
                && x.labels[10] === '🎲 随机'), gradePicker);

        // 学词语：整词一行、整串拼音下一行（学汉字等仍按字拆）
        const wordCard = await cdp.eval(`(async () => {
          App.get('state').savePref('playStyle', 'static');
          App.get('state').savePref('orderedStyle', 'tap');
          const topic = window.topicsByLanguage.zh.find(t => t.id === 'zh-words');
          await App.get('game').enterTopic(topic, { manifestLevel: 10, difficulty: 10, levelId: 'zh-words-lv10' });
          let target = '';
          for (let i = 0; i < 40; i++) {
            target = (App.get('state').get('currentTarget') || {}).text || '';
            if (Array.from(target).length >= 2) break;
            App.get('game').skipCurrentTarget();
            await new Promise(r => setTimeout(r, 120));
          }
          await new Promise(r => setTimeout(r, 220));
          const card = document.querySelector('#static-layer .static-token[data-answer="1"]');
          return {
            target,
            text: card ? (card.querySelector('.token-text') || {}).textContent || '' : '',
            pinyin: card ? (card.querySelector('.token-pinyin') || {}).textContent || '' : '',
            slots: document.querySelectorAll('#static-layer .static-slot').length
          };
        })()`);
        check('学词语：整词在一行、整串拼音在下一行',
            Array.from(wordCard.target).length >= 2
            && wordCard.text === wordCard.target
            && /\s/.test(wordCard.pinyin)
            && wordCard.slots === 1, wordCard);

        // 底部只保留「动态/静态」和「级数」两个入口，旧的玩法浮钮/长提示不再出现
        const switchBar = await cdp.eval(`(async () => {
          App.get('state').savePref('orderedStyle', 'tap');
          const topic = window.topicsByLanguage.en.find(t => t.id === 'en-sentences');
          await App.get('game').enterTopic(topic);
          await new Promise(r => setTimeout(r, 280));
          const lv = document.getElementById('level-switch').getBoundingClientRect();
          const modeBar = document.getElementById('mode-speed-bar');
          const modeRect = modeBar.getBoundingClientRect();
          const cs = id => getComputedStyle(document.getElementById(id));
          return {
            sameRow: Math.abs(lv.top - modeRect.top) < 8,
            levelVisible: lv.width > 0 && lv.height > 0,
            modeVisible: cs('mode-speed-bar').display !== 'none',
            modeButtons: [...modeBar.querySelectorAll('[data-mode]')].map(b => b.dataset.mode),
            orderHidden: cs('order-style-switch').display === 'none',
            hintHidden: cs('mode-hint').display === 'none'
          };
        })()`);
        check('底部只保留动态/静态与级数两个入口，旧玩法浮钮和长提示已下线',
            switchBar.sameRow && switchBar.levelVisible && switchBar.modeVisible
            && JSON.stringify(switchBar.modeButtons) === JSON.stringify(['dynamic', 'static'])
            && switchBar.orderHidden && switchBar.hintHidden, switchBar);

        // 限时冲刺进度条：不与返回/暂停按钮及题面重叠
        // 认读类主题（字母/单词/拼音/数字）已禁用变体，这里用汉字主题验证冲刺玩法
        const rushBar = await cdp.eval(`(async () => {
          App.get('state').savePref('playStyle', 'dynamic');
          App.get('state').savePref('playVariant', 'rush');
          App.get('ui').showLanguageMenu('zh');
          await App.get('game').enterTopic(window.topicsByLanguage.zh.find(t => t.id === 'zh-chars'));
          await new Promise(r => setTimeout(r, 550));
          const bar = document.getElementById('rush-timer');
          if (!bar) return { bar: false };
          const r = bar.getBoundingClientRect();
          const overlap = (b) => { if (!b) return false; return r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top; };
          const backRect = document.getElementById('btn-exit-game')?.getBoundingClientRect();
          const pauseRect = document.getElementById('btn-toggle-pause')?.getBoundingClientRect();
          return {
            bar: true,
            mode: App.get('state').get('currentMode'),
            overlapBack: overlap(backRect),
            overlapPause: overlap(pauseRect),
            overlapTarget: overlap(document.getElementById('target-display')?.getBoundingClientRect()),
            barRect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom,
              height: r.height, position: getComputedStyle(bar).position },
            backRect: backRect && { top: backRect.top, bottom: backRect.bottom, left: backRect.left, right: backRect.right },
            pauseRect: pauseRect && { top: pauseRect.top, bottom: pauseRect.bottom, left: pauseRect.left, right: pauseRect.right }
          };
        })()`);
        check('限时冲刺进度条不与按钮/题面重叠',
            rushBar.bar && rushBar.mode === 'rush' && !rushBar.overlapBack && !rushBar.overlapPause && !rushBar.overlapTarget, rushBar);
        await cdp.eval(`App.get('state').savePref('playVariant', 'random'); App.get('game').exitGame()`);

        // ---- 15. 控制台零错误 ----
        check('控制台零错误', cdp.errors.length === 0, cdp.errors);
    } finally {
        killProcessTree(chrome);
        killProcessTree(server);
        try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) {}
    }

    const failed = results.filter(r => !r.ok);
    console.log(`\n==== ${results.length - failed.length}/${results.length} PASS ====`);
    if (failed.length) {
        console.log('FAILED:', failed.map(f => f.name).join(' | '));
        process.exitCode = 1;
    }
}

main().catch((e) => {
    console.error('E2E ERROR:', e);
    process.exitCode = 1;
});
