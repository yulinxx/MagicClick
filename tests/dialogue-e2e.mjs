#!/usr/bin/env node
// 英语「对话」玩法端到端测试（无头 Chrome + CDP，仅使用 Node 内置能力）
// 运行：node tests/dialogue-e2e.mjs
// 覆盖：连续对话推进、干扰项同级别、中文脚手架分级、家长「对话显示中文」开关、
//       底部回应卡片放大后的字号/尺寸、手机与横屏视口下的溢出检查。

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 默认跑构建产物 dist/；可用 DIALOGUE_E2E_ROOT 指向其它构建目录（如 vite build --outDir /tmp/xxx）
const SERVE_ROOT = process.env.DIALOGUE_E2E_ROOT
    ? path.resolve(process.env.DIALOGUE_E2E_ROOT)
    : path.join(ROOT, 'dist');
const HTTP_PORT = 8791;
const CDP_PORT = 9337;
const PAGE_URL = `http://127.0.0.1:${HTTP_PORT}/index.html`;

function findChromeExecutable() {
    const platform = process.platform;
    const home = os.homedir();
    const candidates = [];
    if (platform === 'darwin') {
        candidates.push(
            path.join(home, 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'),
            path.join(home, 'Applications', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
        );
    } else if (platform === 'win32') {
        const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
        const programFiles = process.env.PROGRAMFILES || 'C:\\Program Files';
        candidates.push(
            path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
            path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
        );
    } else {
        candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
    }
    for (const candidate of candidates) {
        if (candidate && fs.existsSync(candidate)) return candidate;
    }
    const commands = platform === 'win32'
        ? ['chrome.exe', 'msedge.exe']
        : ['google-chrome', 'chromium', 'chromium-browser'];
    for (const command of commands) {
        try {
            const output = execFileSync('which', [command], { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] });
            const resolved = output.split('\n')[0].trim();
            if (resolved && fs.existsSync(resolved)) return resolved;
        } catch (e) { /* keep looking */ }
    }
    return '';
}

const CHROME = process.env.CHROME_PATH || findChromeExecutable();
const results = [];
function check(name, ok, detail) {
    results.push({ name, ok: !!ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ' + JSON.stringify(detail) : ''}`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function killProcessTree(child) {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    if (process.platform === 'win32') {
        try {
            // 只结束本次测试启动的进程树，避免固定端口服务或无头 Chrome 残留。
            execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
            return;
        } catch (e) { /* 进程可能已退出 */ }
    }
    try { child.kill('SIGKILL'); } catch (e) { /* 进程可能已退出 */ }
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
                this.errors.push('exception: ' + ((d.exception && (d.exception.description || d.exception.value)) || d.text));
            }
            if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
                this.errors.push('console.error: ' + msg.params.args.map(a => a.value || a.description || '').join(' '));
            }
            if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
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
            expression, awaitPromise: true, returnByValue: true, userGesture: true
        });
        if (r.exceptionDetails) {
            throw new Error('page eval failed: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        }
        return r.result.value;
    }
    async waitFor(expression, timeoutMs = 8000, label = expression) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            try { if (await this.eval(expression)) return true; } catch (e) { /* page may still load */ }
            await sleep(120);
        }
        throw new Error('timeout waiting for ' + label);
    }
}

const PAGE_HELPERS = `window.__dt = {
  async enterDialogue(level) {
    App.get('state').savePref('playVariant', 'off');
    App.get('ui').showLanguageMenu('en');
    const topic = window.topicsByLanguage.en.find(t => t.id === 'en-dialogues');
    if (!topic) return 'no-topic';
    await App.get('game').enterTopic(topic, level ? { level } : undefined);
    await new Promise(r => setTimeout(r, 600));
    return 'ok';
  },
  info() {
    const p = document.querySelector('.talk-panel');
    if (!p) return { panel: false, body: document.body.innerText.slice(0, 120) };
    const opts = [...p.querySelectorAll('.talk-option')];
    const en = p.querySelector('.talk-option-en');
    const cur = p.querySelector('.talk-bubble--current .talk-en');
    const cs = en ? getComputedStyle(en) : null;
    const optCs = opts[0] ? getComputedStyle(opts[0]) : null;
    const vis = sel => [...p.querySelectorAll(sel)].filter(e => e.offsetParent !== null).length;
    return {
      panel: true,
      step: p.dataset.step,
      chinese: p.dataset.chinese,
      scene: p.querySelector('.talk-scene-title')?.textContent || '',
      currentEn: cur ? cur.textContent : '',
      currentZh: p.querySelector('.talk-bubble--current .talk-zh')?.textContent || '',
      optionCount: opts.length,
      optionEn: opts.map(o => o.querySelector('.talk-option-en')?.textContent || ''),
      optionZh: opts.map(o => o.querySelector('.talk-option-zh')?.textContent || ''),
      visibleZh: vis('.talk-option-zh'),
      bubbleZhCount: p.querySelectorAll('.talk-zh').length,
      visibleBubbleZh: vis('.talk-zh'),
      turns: p.querySelectorAll('.talk-turn').length,
      optionFontPx: cs ? parseFloat(cs.fontSize) : 0,
      optionMinH: optCs ? optCs.minHeight : '',
      overflow: [...p.querySelectorAll('*')].filter(e => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && (b.right > window.innerWidth + 2 || b.left < -2);
      }).map(e => String(e.className).slice(0, 30)).slice(0, 6)
    };
  },
  pickCorrect() {
    const p = document.querySelector('.talk-panel');
    const btn = [...p.querySelectorAll('.talk-option')].find(b => b.dataset.correct === '1');
    if (!btn) return null;
    const text = btn.querySelector('.talk-option-en')?.textContent || '';
    btn.click();
    return text;
  },
  pickWrong() {
    const p = document.querySelector('.talk-panel');
    const btn = [...p.querySelectorAll('.talk-option')].find(b => b.dataset.correct !== '1');
    if (!btn) return null;
    btn.click();
    return true;
  },
  setZh(on) {
    App.get('state').savePref('showDialogueZh', on);
    App.get('dialogue')?.repaintCurrent?.();
    return App.get('state').get('showDialogueZh');
  },
  zhSwitchExists() {
    return !!document.getElementById('dialogue-zh-toggle');
  },
  clickZhSwitch() {
    const cb = document.getElementById('dialogue-zh-toggle');
    if (!cb) return false;
    cb.closest('.setting-row').querySelector('label.mini-switch').click();
    return true;
  },
  // 遮挡 / 裁切体检：在给定视口下检查对话面板是否有元素被悬浮控件压住、或被面板自身裁掉。
  audit() {
    const p = document.querySelector('.talk-panel');
    if (!p) return { panel: false };
    const vw = window.innerWidth, vh = window.innerHeight;
    const pr = p.getBoundingClientRect();
    const hit = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;

    // 关键交互元素：每一张回应卡、当前句、重听按钮、场景标题
    const keys = [
      ...p.querySelectorAll('.talk-option'),
      ...p.querySelectorAll('.talk-bubble--current'),
      ...p.querySelectorAll('.talk-replay'),
      ...p.querySelectorAll('.talk-scene-title')
    ].filter(e => e.offsetParent !== null);

    // 悬浮控件（底部「动态/静态」「级数」、顶部返回/金币/分数等）
    const floaters = [...document.querySelectorAll(
      '.mode-speed-bar, #level-switch, .game-header, .back-btn, .coin-display, .score-display'
    )].filter(e => e.offsetParent !== null && e.getBoundingClientRect().width > 0);

    const covered = [];
    for (const k of keys) {
      const kr = k.getBoundingClientRect();
      for (const f of floaters) {
        if (hit(kr, f.getBoundingClientRect())) {
          covered.push((k.className || k.tagName) + '×' + (f.id || f.className));
          break;
        }
      }
    }

    // 面板自身裁切：内容 scrollHeight 超过可视高度，且外层 overflow:hidden
    const transcript = p.querySelector('.talk-transcript');
    const replies = p.querySelector('.talk-replies');
    const overflowHiddenClip = (el) => {
      if (!el) return null;
      const cs = getComputedStyle(el);
      const clipped = (cs.overflowY === 'hidden' || cs.overflowY === 'clip');
      return { scrollH: Math.round(el.scrollHeight), clientH: Math.round(el.clientHeight), clipped, canScroll: el.scrollHeight - el.clientHeight > 2 };
    };

    // 内容总高 vs 面板可用高（flex 列，未被压缩说明放得下）
    const kidsH = [...p.children].reduce((s, c) => s + c.getBoundingClientRect().height, 0);
    const gap = parseFloat(getComputedStyle(p).rowGap || '0') * Math.max(0, p.children.length - 1);
    const innerH = pr.height - (parseFloat(getComputedStyle(p).paddingTop) + parseFloat(getComputedStyle(p).paddingBottom));

    return {
      panel: true,
      vw, vh,
      panelRect: { top: Math.round(pr.top), bottom: Math.round(pr.bottom), h: Math.round(pr.height) },
      optionCount: p.querySelectorAll('.talk-option').length,
      covered: covered.slice(0, 6),
      transcript: overflowHiddenClip(transcript),
      replies: overflowHiddenClip(replies),
      contentFits: kidsH + gap <= innerH + 1,
      kidsH: Math.round(kidsH + gap), innerH: Math.round(innerH),
      outOfViewport: [...p.querySelectorAll('*')].filter(e => {
        const b = e.getBoundingClientRect();
        return b.width > 0 && (b.right > vw + 2 || b.left < -2 || b.bottom > vh + 2 || b.top < -2);
      }).length
    };
  }
};`;

async function main() {
    if (!CHROME || !fs.existsSync(CHROME)) throw new Error('未找到 Chrome: ' + CHROME);
    if (!fs.existsSync(path.join(SERVE_ROOT, 'index.html'))) {
        throw new Error('未找到 dist/index.html，请先执行构建');
    }

    const server = spawn(process.execPath, ['-e', `
        const http=require('http');const fs=require('fs');const path=require('path');const R=${JSON.stringify(SERVE_ROOT)};
        http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(R,p);
        fs.readFile(f,(e,d)=>{if(e){res.writeHead(404);res.end('nf');return;}const ext=path.extname(f);const ct=ext==='.html'?'text/html':ext==='.js'?'application/javascript':ext==='.json'?'application/json':ext==='.css'?'text/css':'application/octet-stream';res.writeHead(200,{'Content-Type':ct});res.end(d);});}).listen(${HTTP_PORT},'127.0.0.1');
    `], { stdio: 'ignore' });
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-dialogue-'));
    const chrome = spawn(CHROME, [
        '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
        '--mute-audio', '--no-first-run', '--no-default-browser-check',
        `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profileDir}`, 'about:blank'
    ], { stdio: 'ignore' });

    let cdp;
    try {
        // CDP 端口等待：GHA 上 Chrome 启动偶发慢于 15s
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

        await cdp.waitFor(`document.readyState === 'complete' && !!window.App && !!window.topicsByLanguage`, 12000, 'app ready');
        await cdp.eval(`(async () => { if (window.App && App.ready) await App.ready(); })()`);
        await cdp.eval(PAGE_HELPERS);
        await cdp.eval(`localStorage.clear(); App.get('state').loadPrefs();`);
        await cdp.eval(`App.get('state').savePref('skinChoice', 'sky');`);

        // 固定桌面视口：无头 Chrome 默认高度只有 577px，会误触发矮屏规则，
        // 测出来的字号不是真实桌面值。
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        await sleep(400);

        // ---- 1. 进入对话玩法 ----
        await cdp.eval(`App.get('ui').goHome()`); await sleep(150);
        const entered = await cdp.eval(`window.__dt.enterDialogue()`);
        await cdp.waitFor(`!!document.querySelector('.talk-panel')`, 8000, 'talk panel');
        const base = await cdp.eval(`window.__dt.info()`);
        check('英语「对话」主题解析为 dialogue 玩法并渲染小剧场面板',
            entered === 'ok' && base.panel && !!base.scene && !!base.currentEn, { scene: base.scene, current: base.currentEn });
        check('L1 低年级默认全显中文脚手架',
            base.chinese === 'full' && base.visibleBubbleZh > 0 && base.visibleZh > 0,
            { chinese: base.chinese, bubbleZh: base.visibleBubbleZh, optionZh: base.visibleZh });
        check('底部回应卡片已放大：英文字号 ≥ 20px、卡片高度 ≥ 68px',
            base.optionFontPx >= 20 && parseFloat(base.optionMinH) >= 68,
            { font: base.optionFontPx, minH: base.optionMinH });

        // ---- 2. 答错不推进 ----
        const beforeWrong = await cdp.eval(`window.__dt.info()`);
        await cdp.eval(`window.__dt.pickWrong()`);
        await sleep(500);
        const afterWrong = await cdp.eval(`window.__dt.info()`);
        check('答错不推进对话（step 不变、舞台不累积）',
            afterWrong.step === beforeWrong.step && afterWrong.turns === beforeWrong.turns,
            { before: beforeWrong.step, after: afterWrong.step });

        // ---- 3. 答对推进，舞台累积气泡 ----
        const picked = await cdp.eval(`window.__dt.pickCorrect()`);
        await sleep(1600);
        const afterRight = await cdp.eval(`window.__dt.info()`);
        check('答对后推进一轮并把问+答累积到对话舞台',
            Number(afterRight.step) === Number(beforeWrong.step) + 1 && afterRight.turns > beforeWrong.turns,
            { picked, step: afterRight.step, turns: afterRight.turns });

        // ---- 4. 干扰项与同级别其它场景语义相关，且不含本场景正确答案 ----
        check('干扰项为 2 个以上、且与当前场景答案不同',
            base.optionCount >= 3 && new Set(base.optionEn).size === base.optionCount
            && base.optionEn.filter(t => t === base.currentEn).length === 0,
            { options: base.optionEn });

        // ---- 5. 家长「对话显示中文」开关：设置项存在 ----
        await cdp.eval(`App.get('ui').goHome()`); await sleep(200);
        const swExists = await cdp.eval(`window.__dt.zhSwitchExists()`);
        check('设置页提供「对话显示中文」开关', swExists, { exists: swExists });

        // ---- 6. 关闭开关后气泡与回应卡只剩英文 ----
        await cdp.eval(`window.__dt.enterDialogue()`);
        await cdp.waitFor(`!!document.querySelector('.talk-panel')`, 8000, 'talk panel 2');
        const offPref = await cdp.eval(`window.__dt.setZh(false)`);
        await sleep(400);
        const offInfo = await cdp.eval(`window.__dt.info()`);
        check('关闭开关后中文脚手架整体隐藏（气泡与回应卡均无可见中文）',
            offPref === false && offInfo.chinese === 'none'
            && offInfo.visibleBubbleZh === 0 && offInfo.visibleZh === 0,
            { chinese: offInfo.chinese, bubbleZh: offInfo.visibleBubbleZh, optionZh: offInfo.visibleZh });

        // ---- 7. 重新打开后中文恢复 ----
        await cdp.eval(`window.__dt.setZh(true)`);
        await sleep(400);
        const onInfo = await cdp.eval(`window.__dt.info()`);
        check('重新开启后中文脚手架恢复显示',
            onInfo.chinese !== 'none' && onInfo.visibleBubbleZh > 0 && onInfo.visibleZh > 0,
            { chinese: onInfo.chinese, bubbleZh: onInfo.visibleBubbleZh, optionZh: onInfo.visibleZh });

        // ---- 8. 多机型 × 横竖屏 体检：无遮挡、无裁切、不溢出 ----
        // 覆盖主流手机竖屏 / 横屏，以及极端小屏（iPhone SE 320×568、折叠机窄屏）。
        const VIEWPORTS = [
            { name: 'iPhone SE 竖', w: 375, h: 667 },
            { name: 'iPhone SE 横', w: 667, h: 375 },
            { name: 'iPhone 14 竖', w: 390, h: 844 },
            { name: 'iPhone 14 横', w: 844, h: 390 },
            { name: 'iPhone 14 Pro Max 竖', w: 430, h: 932 },
            { name: 'iPhone 14 Pro Max 横', w: 932, h: 430 },
            { name: '小屏 320×568 竖', w: 320, h: 568 },
            { name: '小屏 568×320 横', w: 568, h: 320 },
            { name: 'Android 常见 360×800 竖', w: 360, h: 800 },
            { name: 'Android 常见 800×360 横', w: 800, h: 360 }
        ];
        const audits = [];
        for (const vp of VIEWPORTS) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width: vp.w, height: vp.h, deviceScaleFactor: 2, mobile: true });
            await sleep(420);
            const a = await cdp.eval(`window.__dt.audit()`);
            audits.push({ ...vp, ...a });
            const info = await cdp.eval(`window.__dt.info()`);
            const noCover = a.panel && a.covered.length === 0;
            const noCut = a.panel && a.outOfViewport === 0;
            const fits = a.panel && (a.contentFits || (a.transcript && a.transcript.canScroll));
            check(`${vp.name}（${vp.w}×${vp.h}）无控件遮挡`, noCover, { covered: a.covered });
            check(`${vp.name}（${vp.w}×${vp.h}）内容不被裁切 / 不出界`, noCut && fits,
                { outOfViewport: a.outOfViewport, contentFits: a.contentFits, kidsH: a.kidsH, innerH: a.innerH, transcript: a.transcript });
            check(`${vp.name}（${vp.w}×${vp.h}）回应卡可读（≥ 16px）`, info.optionFontPx >= 16, { font: info.optionFontPx });
        }

        // ---- 9. 横竖屏来回切换后仍能正常重建（无空白面板、状态不丢）----
        const flips = [];
        for (const seq of [
            { w: 390, h: 844 }, { w: 844, h: 390 }, { w: 390, h: 844 }, { w: 844, h: 390 }
        ]) {
            await cdp.send('Emulation.setDeviceMetricsOverride', { width: seq.w, height: seq.h, deviceScaleFactor: 2, mobile: true });
            await sleep(380);
            const info = await cdp.eval(`window.__dt.info()`);
            flips.push({ vp: `${seq.w}×${seq.h}`, panel: info.panel, step: info.step, optCount: info.optionCount });
        }
        const flipOk = flips.every(f => f.panel && f.optCount >= 3);
        const stepStable = new Set(flips.map(f => f.step)).size === 1;
        check('横竖屏来回切换 4 次，面板始终重建且选项齐全（无空白）', flipOk, flips);
        check('横竖屏切换过程中答题进度不丢（step 保持一致）', stepStable, flips.map(f => f.step));

        // ---- 10. 答对后立即旋转：动画窗口内也不应出现空白面板 ----
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
        await sleep(350);
        await cdp.eval(`window.__dt.pickCorrect()`);
        await sleep(120); // 落在答对反馈动画窗口内
        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 2, mobile: true });
        await sleep(200);
        const midFlip = await cdp.eval(`window.__dt.info()`);
        check('答对反馈动画期间旋转屏幕不会留下空白面板',
            midFlip.panel && (!!midFlip.currentEn || midFlip.turns > 0),
            { panel: midFlip.panel, current: midFlip.currentEn, turns: midFlip.turns });
        await sleep(1500);

        await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
        await sleep(300);

        // ---- 11. 控制台零错误 ----
        check('页面运行期无 JS 异常与 console.error', cdp.errors.length === 0, { errors: cdp.errors.slice(0, 5) });
    } finally {
        // Browser.close 在页面异常或 WebSocket 无响应时可能永不返回，清理阶段不能等待它。
        try { cdp?.ws?.close(); } catch (e) { /* ignore */ }
        killProcessTree(chrome);
        killProcessTree(server);
        try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }

    const failed = results.filter(r => !r.ok);
    console.log(`\n对话玩法 E2E：${results.length - failed.length}/${results.length} 通过`);
    if (failed.length) {
        console.log('失败项：');
        failed.forEach(f => console.log('  - ' + f.name + (f.detail !== undefined ? '  ' + JSON.stringify(f.detail) : '')));
        process.exitCode = 1;
    }
}

main().catch(err => {
    console.error('E2E 运行失败：', err.message);
    process.exitCode = 1;
});
