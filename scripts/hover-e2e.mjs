/**
 * 悬停行为 E2E：验证鼠标放在气泡上时——
 *  1) 气泡继续移动（不停住）
 *  2) 不旋转
 *  3) 速度明显低于常态（临近减速仍生效）
 * 用法：node scripts/hover-e2e.mjs [width height]
 */
import { spawn } from 'node:child_process';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9343;
const W = Number(process.argv[2] || 1440);
const H = Number(process.argv[3] || 900);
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
    `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/chrome-hover-${Date.now()}`,
    'about:blank'
], { stdio: 'ignore' });

try {
    for (let i = 0; i < 40; i++) {
        try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(250); }
    }
    const { send, close } = await cdp();
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: BASE });
    await sleep(1600);

    const ev = async (expression) => {
        const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
    };

    // 进游戏，找一个飞行物
    await ev("App.get('ui').showLanguageMenu('en');");
    await sleep(700);
    await ev("document.querySelector('#topic-grid .topic-card').click()");
    await sleep(4000);

    // 选一个稳定可见的泡泡，锁住它
    const picked = await ev(`(() => {
        const el = App.get('screenProbe').visibleItems()[0];
        if (!el) return null;
        window.__probeEl = el;
        const r = el.getBoundingClientRect();
        return { text: el.dataset.itemText, x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) };
    })()`);
    if (!picked) throw new Error('no flying item');
    console.log('picked', JSON.stringify(picked));

    const probe = `(() => {
        const el = window.__probeEl;
        if (!el || !el.isConnected) return null;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const anim = el._flyAnimation || (el.getAnimations ? el.getAnimations()[0] : null);
        return {
            x: r.left, y: r.top, w: r.width,
            scale: cs.scale, rotate: cs.rotate,
            playState: anim ? anim.playState : 'none',
            playbackRate: anim ? anim.playbackRate : null,
            proxRate: el._proxRate == null ? null : el._proxRate
        };
    })()`;

    // 基准：不悬停，采样位移
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 5, y: 5 });
    await sleep(500);
    const a0 = await ev(probe);
    await sleep(700);
    const a1 = await ev(probe);
    const freeSpeed = a0 && a1 ? Math.abs(a1.x - a0.x) + Math.abs(a1.y - a0.y) : 0;

    // 悬停：泡泡在动，必须持续跟随它的实时位置，指针才能真正待在泡泡内部。
    // 每 50ms 读一次位置并把鼠标移过去，连续 1.4s 后再采样。
    const follow = async (durationMs) => {
        const end = Date.now() + durationMs;
        while (Date.now() < end) {
            const pos = await ev(`(() => {
                const el = window.__probeEl;
                if (!el || !el.isConnected) return null;
                const r = el.getBoundingClientRect();
                return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
            })()`);
            if (pos) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pos.x, y: pos.y });
            await sleep(40);
        }
    };
    await follow(800);
    const h0 = await ev(probe);
    await follow(700);
    const h1 = await ev(probe);
    const hoverSpeed = h0 && h1 ? Math.abs(h1.x - h0.x) + Math.abs(h1.y - h0.y) : 0;

    console.log('free ', JSON.stringify(a0), '->', JSON.stringify(a1), 'delta', freeSpeed.toFixed(1));
    console.log('hover', JSON.stringify(h0), '->', JSON.stringify(h1), 'delta', hoverSpeed.toFixed(1));

    const checks = {
        movedWhileHovering: hoverSpeed > 3,
        noRotation: h1 && (h1.rotate === 'none' || h1.rotate === '0deg' || !h1.rotate),
        noCssPause: h1 && h1.playState !== 'paused',
        slowedDown: hoverSpeed < freeSpeed * 0.85,
        stillScaling: h1 && h1.scale && h1.scale !== 'none'
    };
    const verdict = Object.values(checks).every(Boolean) ? 'PASS' : 'FAIL';
    console.log('CHECKS ' + JSON.stringify(checks));
    console.log('RESULT ' + verdict + ' free=' + freeSpeed.toFixed(1) + ' hover=' + hoverSpeed.toFixed(1));
    close();
} finally {
    chrome.kill();
}
