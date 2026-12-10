/**
 * 手机竖屏专项诊断：游戏进行中连续拍多帧 + 输出关键元素盒模型 / 热区尺寸。
 * 用法：node scripts/mobile.mjs <outDir> [width height]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9340;
const outDir = process.argv[2] || '.screenshots/mobile';
const W = Number(process.argv[3] || 390);
const H = Number(process.argv[4] || 844);
const BASE = 'http://127.0.0.1:5199/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DPR = 2;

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
    `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/chrome-mobile-${Date.now()}`,
    'about:blank'
], { stdio: 'ignore' });

try {
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    for (let i = 0; i < 40; i++) {
        try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(250); }
    }
    const { send, close } = await cdp();
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', {
        width: W, height: H, deviceScaleFactor: DPR, mobile: true
    });
    await send('Page.navigate', { url: BASE });
    await sleep(1600);

    // 进游戏
    await send('Runtime.evaluate', {
        expression: "App.get('ui').showLanguageMenu('en'); setTimeout(()=>document.querySelector('#topic-grid .topic-card').click(),600)"
    });
    await sleep(3600);

    // 逐帧拍飞行物位置 + 量热区
    const probe = `(() => {
        const items = [...document.querySelectorAll('.flying-item, .static-bubble')];
        return JSON.stringify({
            vw: innerWidth, vh: innerHeight,
            items: items.slice(0, 10).map(el => {
                const r = el.getBoundingClientRect();
                const label = el.querySelector('.flying-label');
                const lr = label ? label.getBoundingClientRect() : null;
                return {
                    text: (el.textContent || '').trim().slice(0, 14),
                    x: Math.round(r.left), y: Math.round(r.top),
                    w: Math.round(r.width), h: Math.round(r.height),
                    labelW: lr ? Math.round(lr.width) : null,
                    labelH: lr ? Math.round(lr.height) : null,
                    fontSize: label ? getComputedStyle(label).fontSize : null
                };
            }),
            target: (() => { const r = document.querySelector('.target-box')?.getBoundingClientRect(); return r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null; })(),
            controls: [...document.querySelectorAll('.mode-speed-bar .btn, #level-switch .level-trigger, #skip-target-btn, #replay-btn')].map(el => {
                const r = el.getBoundingClientRect();
                return { cls: el.className || el.id, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
            })
        });
    })()`;

    for (const t of [0, 900, 1200, 1800, 1800]) {
        if (t) await sleep(t);
        const shot = await send('Page.captureScreenshot', { format: 'png' });
        const name = `game-${String(Date.now()).slice(-6)}.png`;
        writeFileSync(path.join(outDir, name), Buffer.from(shot.data, 'base64'));
        const r = await send('Runtime.evaluate', { expression: probe, returnByValue: true });
        console.log(name, r.result.value);
    }
    close();
} finally {
    chrome.kill();
}
