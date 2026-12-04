#!/usr/bin/env node
// 静态玩法端到端测试（无头 Chrome + CDP，仅使用 Node 内置能力）
// 运行：node tests/static-modes-e2e.mjs
// 覆盖：静态点选固定/点错不换批/点对换批、静态拖拽排序（错序可重排）、触屏拖拽、动态玩法回归、控制台零错误。

import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVE_ROOT = process.env.E2E_SERVE_ROOT || path.join(ROOT, 'dist');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const HTTP_PORT = 8777;
const CDP_PORT = 9333;
const PAGE_URL = `http://127.0.0.1:${HTTP_PORT}/index.html`;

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
            } catch (e) { /* page may still be loading */ }
            await sleep(120);
        }
        throw new Error('timeout waiting for ' + label);
    }
}

const PAGE_HELPERS = `window.__ftest = {
  async enter(lang, topicId, subset) {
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
      slots: [...document.querySelectorAll('.static-slot')].map(s => {
        const t = s.querySelector('.static-token');
        return { filled: s.classList.contains('filled'), wrong: s.classList.contains('wrong'), correct: s.classList.contains('correct'), text: t ? t.dataset.text : null };
      }),
      tokens: [...document.querySelectorAll('.static-token')].map(t => ({ text: t.dataset.text, inSlot: t.classList.contains('in-slot'), selected: t.classList.contains('selected') }))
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
    const b = [...document.querySelectorAll('.static-bubble')].find(x => {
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
    for (let i = 0; i < n; i++) {
      const text = exp[n - 1 - i];
      const t = [...document.querySelectorAll('.static-token')].find(x => x.dataset.text === text && !x.classList.contains('in-slot'));
      const s = document.querySelectorAll('.static-slot')[i];
      if (t && s) { this.tap(t); s.click(); }
    }
    return true;
  },
  ejectAll() {
    document.querySelectorAll('.static-slot').forEach(s => s.click());
    return true;
  },
  placeCorrect() {
    const exp = App.get('staticModes').getOrderData().expected.slice();
    for (let i = 0; i < exp.length; i++) {
      const t = [...document.querySelectorAll('.static-token')].find(x => x.dataset.text === exp[i] && !x.classList.contains('in-slot'));
      const s = document.querySelectorAll('.static-slot')[i];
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
        const t = [...document.querySelectorAll('.static-token')].find(x => x.dataset.text === exp[i] && !x.classList.contains('in-slot'));
        const s = document.querySelectorAll('.static-slot')[i];
        if (t && s) { this.tap(t); s.click(); }
      }
      await new Promise(r => setTimeout(r, 850));
      const now = st.get('currentTarget');
      if (!now || now.text !== start) return true;
    }
    return false;
  },
  dragCoords(text, index) {
    const t = [...document.querySelectorAll('.static-token')].find(x => x.dataset.text === text && !x.classList.contains('in-slot'));
    const s = document.querySelectorAll('.static-slot')[index];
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
      lefts: els.map(e => Math.round(e.getBoundingClientRect().left))
    };
  },
  resolveIds() {
    App.get('state').savePref('playStyle', 'static');
    App.get('state').savePref('orderedStyle', 'tap');
    const m = App.get('modes');
    const g = (lang, id) => window.topicsByLanguage[lang].find(t => t.id === id);
    const rid = (lang, id) => { App.get('state').set('language', lang); return m.resolveModeId(g(lang, id)); };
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
    const t = [...document.querySelectorAll('.static-token')].find(x => !x.classList.contains('in-slot') && wanted.has(x.dataset.text));
    if (!t) return false;
    t.click();
    return true;
  },
  enterDistinct(lang, topicId) {
    App.get('ui').showLanguageMenu(lang);
    const topic = window.topicsByLanguage[lang].find(t => t.id === topicId);
    const items = topic.items.filter(it => new Set(String(it.text)).size === String(it.text).length);
    App.get('game').enterTopic(Object.assign({}, topic, { items }));
    return items.length;
  },
  finishByForce() {
    const st = App.get('state');
    st.set('correctOnce', st.get('targetTotal'));
    App.get('game').endGame();
    return {
      score: document.getElementById('end-score').textContent,
      title: document.getElementById('end-title').textContent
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
    const sw = document.getElementById('order-style-switch');
    return {
      mode: st.get('currentMode'),
      fighter: st.get('fighterMode'),
      active: !!st.get('gameActive'),
      staticLayer: !!document.querySelector('#static-layer'),
      orderSwitch: sw ? getComputedStyle(sw).display : 'missing'
    };
  }
};`;

async function main() {
    if (!fs.existsSync(CHROME)) throw new Error('未找到 Google Chrome: ' + CHROME);

    // 用 Node 静态服务器替代 python http.server（避免并发 ERR_CONNECTION_RESET）
    const server = spawn(process.execPath, ['-e', `
        const http=require('http');const fs=require('fs');const path=require('path');const R=${JSON.stringify(SERVE_ROOT)};
        http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(R,p);
        fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end('nf');return;}const ext=path.extname(f);const ct=ext==='.html'?'text/html':ext==='.js'?'application/javascript':ext==='.json'?'application/json':ext==='.css'?'text/css':'application/octet-stream';res.writeHead(200,{'Content-Type':ct});res.end(d);});}).listen(${HTTP_PORT},'127.0.0.1');
    `], { stdio: 'ignore' });
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-static-'));
    const chrome = spawn(CHROME, [
        '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
        '--mute-audio', '--no-first-run', '--no-default-browser-check',
        `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'
    ], { stdio: 'ignore' });

    let cdp;
    try {
        await waitHttp(`http://127.0.0.1:${CDP_PORT}/json/version`, 15000);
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

        // ---- 1. 模式解析 ----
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
        }

        // ---- 2. 静态点选（汉字）----
        await cdp.eval(`App.get('state').savePref('playStyle','static'); App.get('state').savePref('itemCount', 6); __ftest.enter('zh','zh-chars');`);
        await sleep(400);
        let info = await cdp.eval('__ftest.info()');
        check('静态点选：进入 static-find 且一批 6 个泡泡', info.mode === 'static-find' && info.bubbleCount === 6, { mode: info.mode, count: info.bubbleCount });
        check('静态点选：本批必含当前目标', info.hasTarget === true, { target: info.target, bubbles: info.bubbles });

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

        await cdp.eval('__ftest.clickBubble(true)');
        await sleep(120);
        const rightAfter = await cdp.eval('__ftest.info()');
        check('静态点选：点对后整屏立即清空', rightAfter.bubbleCount === 0, { count: rightAfter.bubbleCount });

        await sleep(1400);
        const nextBatch = await cdp.eval('__ftest.info()');
        check('静态点选：自动换下一批且新批仍含目标',
            nextBatch.correctOnce === beforeWrong.correctOnce + 1
            && nextBatch.target !== beforeWrong.target
            && nextBatch.bubbleCount >= 4
            && nextBatch.hasTarget === true,
            { correctOnce: nextBatch.correctOnce, target: nextBatch.target, old: beforeWrong.target, count: nextBatch.bubbleCount });

        // ---- 3. 静态拖拽排序（拼音/古诗）----
        await cdp.eval(`App.get('state').savePref('playStyle','static'); App.get('state').savePref('orderedStyle','drag'); __ftest.enter('zh','zh-poems', 2);`);
        await sleep(350);
        info = await cdp.eval('__ftest.info()');
        check('静态排序：进入 static-order，槽位数 = 诗句字数', info.mode === 'static-order' && info.slots.length === info.order.expected.length && info.slots.length > 0,
            { mode: info.mode, slots: info.slots.length, expected: info.order.expected });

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
        check('静态排序：过关后清空进入下一批', orderNext.target !== orderBefore.target && orderNext.slots.length === nextExpected && !orderNext.slots.some(s => s.correct),
            { target: orderNext.target, old: orderBefore.target, slots: orderNext.slots.length });

        // ---- 4. 触屏拖拽（CDP Input.dispatchTouchEvent）----
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        await cdp.eval(`App.get('state').savePref('playStyle','static'); App.get('state').savePref('orderedStyle','drag'); __ftest.enter('zh','zh-poems', 2);`);
        await sleep(400);
        const touchInfo = await cdp.eval('__ftest.info()');
        const coords = await cdp.eval(`__ftest.dragCoords(${JSON.stringify(touchInfo.order.expected[0])}, 0)`);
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
            touchOk = afterTouch.slots[0].filled && afterTouch.slots[0].text === touchInfo.order.expected[0];
            check('触屏拖拽：CDP 触摸事件把 token 拖入槽位', touchOk,
                { expected: touchInfo.order.expected[0], slot0: afterTouch.slots[0] });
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
        await cdp.eval(`App.get('state').savePref('playStyle','static'); App.get('state').savePref('orderedStyle','drag'); __ftest.enterDistinct('zh','zh-words');`);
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
            ui.showLanguageMenu('zh');
            const on = document.getElementById('trad-label').textContent;
            const toggle = document.getElementById('trad-toggle');
            toggle.checked = false;
            toggle.dispatchEvent(new Event('change', { bubbles: true }));
            const off = document.getElementById('trad-label').textContent;
            return { on, off };
        })()`);
        check('简繁标签：开启显示“繁体”，关闭显示“简体”',
            tradLabels.on === '繁体' && tradLabels.off === '简体',
            tradLabels);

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

        // ---- 10.5 静态偏好回归（战斗机入口已下线，不应残留开关或强制动态） ----
        await cdp.eval(`App.get('state').savePref('playStyle','static'); App.get('state').savePref('orderedStyle','tap');`);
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
        await cdp.eval(`App.get('state').savePref('playStyle','dynamic'); App.get('state').savePref('orderedStyle','tap');`);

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
            const hint = document.getElementById('mode-hint');
            const level = document.getElementById('level-switch');
            const hr = hint.getBoundingClientRect(), lr = level.getBoundingClientRect();
            const overlap = !(hr.right <= lr.left || hr.left >= lr.right || hr.bottom <= lr.top || hr.top >= lr.bottom);
            g.exitGame();
            return { color, overlap, hintRight: Math.round(hr.right), levelLeft: Math.round(lr.left) };
        })()`);
        check('深色皮肤白卡片文字为深色、底部提示与级数按钮不重叠',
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
                const sw = document.getElementById('order-style-switch').getBoundingClientRect();
                const tokens = [...document.querySelectorAll('.tap-token:not(.used)')].map(el => {
                    const r = el.getBoundingClientRect();
                    return { text: el.dataset.text, top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
                });
                const hint = document.getElementById('target-display').getBoundingClientRect();
                const panel = document.querySelector('.tap-progress-panel').getBoundingClientRect();
                return {
                    expected: sm.getOrderData().expected.join(''),
                    lineIdx: sm.getOrderData().lineIdx,
                    hintText: document.getElementById('target-text').textContent.trim(),
                    hintVisible: hint.width > 0 && hint.height > 0,
                    hintSeparated: hint.bottom <= panel.top + 2,
                    covered: tokens.filter(r => r.bottom > sw.top && r.top < sw.bottom && r.right > sw.left && r.left < sw.right).map(r => r.text),
                    out: tokens.filter(r => r.left < -1 || r.right > 321 || r.top < 0 || r.bottom > 569).map(r => r.text),
                    tooSmall: tokens.filter(r => r.width < 44 || r.height < 44).map(r => r.text)
                };
            }
            const first = measure();
            // 完成第一句，验证“已完成诗句”增加面板高度后，第二句仍然安全。
            for (let i = 0; i < 7; i++) {
                const d = sm.getOrderData();
                const idx = Number(st.get('phraseNextIdx') || 0);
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
            && smallScreenInfo.first.tooSmall.length === 0
            && smallScreenInfo.second.lineIdx === 1
            && smallScreenInfo.second.hintText === smallScreenInfo.second.expected
            && smallScreenInfo.second.hintText !== smallScreenInfo.first.hintText
            && smallScreenInfo.second.hintVisible && smallScreenInfo.second.hintSeparated
            && smallScreenInfo.second.covered.length === 0 && smallScreenInfo.second.out.length === 0
            && smallScreenInfo.second.tooSmall.length === 0,
            smallScreenInfo);
        // ---- 10.9 手机横屏：静态点选不能压到提示条/级数按钮 ----
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 667, height: 375, deviceScaleFactor: 2, mobile: true });
        const landscapeFind = await cdp.eval(`(async () => {
            const g = App.get('game'), st = App.get('state');
            st.savePref('playStyle','static');
            await __ftest.enter('zh','zh-chars');
            await new Promise(r => setTimeout(r, 650));
            const hint = document.getElementById('mode-hint').getBoundingClientRect();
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
        await cdp.send('Emulation.clearDeviceMetricsOverride');

        // ---- 10.10 动态拼一拼：题面常显同样有效，且定位在槽位面板下方 ----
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
            const tr = td.getBoundingClientRect(), pr = panel.getBoundingClientRect();
            const chars = (st.get('phraseChars') || []).join('');
            const shown = document.getElementById('target-text').textContent.trim();
            const visible = tr.width > 0 && tr.height > 0 && getComputedStyle(td).display !== 'none';
            const belowPanel = tr.top >= pr.bottom - 2 && tr.left >= pr.left - 2;
            toggle.checked = false;
            toggle.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise(r => setTimeout(r, 300));
            const immediateHidden = getComputedStyle(td).display === 'none';
            g.exitGame();
            st.savePref('showHintAlways', false);
            st.savePref('playStyle','static');
            return { mode: st.get('currentMode'), hiddenDisplay, shown, chars, visible, belowPanel, immediateHidden,
                targetTop: Math.round(tr.top), panelBottom: Math.round(pr.bottom) };
        })()`);
        check('动态拼一拼：常显当前词句，不遮挡槽位，开关即时生效',
            buildHintInfo.mode === 'build' && buildHintInfo.hiddenDisplay === 'none'
            && buildHintInfo.shown === buildHintInfo.chars && buildHintInfo.visible && buildHintInfo.belowPanel
            && buildHintInfo.immediateHidden,
            buildHintInfo);

        // ---- 11. 控制台零错误 ----
        check('控制台零错误', cdp.errors.length === 0, cdp.errors);
    } finally {
        try { chrome.kill('SIGKILL'); } catch (e) {}
        try { server.kill('SIGKILL'); } catch (e) {}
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
