/**
 * 诊断脚本：在指定视口打开某个页面，输出若干元素的盒模型。
 * 用法：node scripts/probe.mjs <width> <height> <js-to-run>
 */
import { spawn } from 'node:child_process';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9335;
const [w, h, js] = [Number(process.argv[2] || 390), Number(process.argv[3] || 844), process.argv[4] || ''];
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
    '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/chrome-probe-${Date.now()}`,
    'about:blank'
], { stdio: 'ignore' });

try {
    for (let i = 0; i < 40; i++) {
        try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(250); }
    }
    const { send, close } = await cdp();
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: true });
    await send('Page.navigate', { url: BASE });
    await sleep(1500);
    if (js) { await send('Runtime.evaluate', { expression: js }); await sleep(2600); }
    const probe = `(() => {
        const out = [];
        const sel = ${JSON.stringify(process.argv[5] || '.pause-content--settings, .pause-content--settings > h2, .pause-content--settings .pause-settings, .pause-content--settings > .big-btn')};
        document.querySelectorAll(sel).forEach(el => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            out.push({
                sel: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').join('.') : ''),
                top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height), w: Math.round(r.width),
                display: cs.display, overflowY: cs.overflowY, minHeight: cs.minHeight, flex: cs.flex, gridRow: cs.gridRowStart + '/' + cs.gridRowEnd
            });
        });
        return JSON.stringify({ vw: innerWidth, vh: innerHeight, out }, null, 2);
    })()`;
    const r = await send('Runtime.evaluate', { expression: probe, returnByValue: true });
    console.log(r.result.value);
    close();
} finally {
    chrome.kill();
}
