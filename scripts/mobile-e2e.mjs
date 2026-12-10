/**
 * 手机竖屏动态玩法 E2E：连续答题，验证限流后答案始终可点、同屏不超上限、不卡死。
 * 用法：node scripts/mobile-e2e.mjs [width height]
 */
import { spawn } from 'node:child_process';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9341;
const W = Number(process.argv[2] || 390);
const H = Number(process.argv[3] || 844);
const BASE = 'http://127.0.0.1:5199/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdp() {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' });
    const target = await res.json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.id && pending.has(msg.id)) {
            const { resolve, reject } = pending.get(msg.id);
            pending.delete(msg.id);
            msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
        }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        const mid = ++id;
        pending.set(mid, { resolve, reject });
        ws.send(JSON.stringify({ id: mid, method, params }));
    });
    return { send, close: () => ws.close() };
}

const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/chrome-mobilee2e-${Date.now()}`,
    'about:blank'
], { stdio: 'ignore' });

try {
    for (let i = 0; i < 40; i++) {
        try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(250); }
    }
    const { send, close } = await cdp();
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
    await send('Page.navigate', { url: BASE });
    await sleep(1600);

    // 进学英文字母
    await send('Runtime.evaluate', {
        expression: "App.get('ui').showLanguageMenu('en'); setTimeout(()=>document.querySelector('#topic-grid .topic-card').click(),600)"
    });
    await sleep(3200);

    const evalJs = async (expression) => {
        const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description || ''));
        return r.result.value;
    };

    const stateProbe = `(() => {
        const App = window.App;
        const st = App.get('state');
        const probe = App.get('screenProbe');
        const modes = App.get('modes');
        const target = st.get('currentTarget');
        const items = probe.visibleItems();
        const texts = items.map(el => el.dataset.itemText);
        const targetText = target && (target.displayText || target.text);
        const judge = modes.judgeText || ((x) => String(x));
        const key = targetText ? judge(targetText).toLowerCase() : null;
        const onScreen = key ? texts.some(t => judge(t).toLowerCase() === key) : null;
        return {
            score: st.get('correctOnce'),
            total: st.get('targetTotal'),
            visibleCount: items.length,
            targetText,
            targetOnScreen: onScreen,
            texts
        };
    })()`;

    let peakVisible = 0;
    let misses = 0;
    const rounds = 8;
    for (let i = 0; i < rounds; i++) {
        // 等答案出现（最多 4s）
        let s = null;
        for (let t = 0; t < 20; t++) {
            s = await evalJs(stateProbe);
            if (s.targetOnScreen) break;
            await sleep(200);
        }
        if (!s.targetOnScreen) { misses++; console.log(`round ${i + 1}: 答案 4s 未出现`, JSON.stringify(s)); }
        peakVisible = Math.max(peakVisible, s.visibleCount);
        // 点答案
        const click = `(() => {
            const st = App.get('state'), probe = App.get('screenProbe'), modes = App.get('modes');
            const target = st.get('currentTarget');
            const tt = target && (target.displayText || target.text);
            const judge = modes.judgeText || ((x) => String(x));
            const key = judge(tt).toLowerCase();
            const el = probe.visibleItems().find(e => judge(e.dataset.itemText).toLowerCase() === key);
            if (!el) return 'no-el';
            el.click();
            return 'clicked';
        })()`;
        const clicked = await evalJs(click);
        console.log(`round ${i + 1}: score=${s.score}/${s.total} visible=${s.visibleCount} targetOn=${s.targetOnScreen} click=${clicked}`);
        await sleep(950);
    }

    const final = await evalJs(stateProbe);
    const verdict = {
        rounds, peakVisible, misses,
        finalScore: final.score,
        capOk: peakVisible <= 5,
        noDeadlock: misses === 0 && final.score >= 5,
        verdict: (peakVisible <= 5 && misses === 0 && final.score >= 5) ? 'PASS' : 'FAIL'
    };
    console.log('RESULT ' + JSON.stringify(verdict));
    close();
} finally {
    chrome.kill();
}
