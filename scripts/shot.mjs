/**
 * 截图工具：用 CDP 驱动 headless Chrome，批量拍不同页面 × 不同视口。
 * 用法：node scripts/shot.mjs <outDir> [--base http://127.0.0.1:5199/]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;
const outDir = process.argv[2] || '.screenshots/after';
const baseArg = process.argv.indexOf('--base');
const BASE = baseArg > -1 ? process.argv[baseArg + 1] : 'http://127.0.0.1:5199/';

const VIEWPORTS = [
    { name: 'phone', width: 390, height: 844, dpr: 2, mobile: true },
    { name: 'phone-se', width: 360, height: 640, dpr: 2, mobile: true },
    { name: 'tablet', width: 820, height: 1180, dpr: 1.5, mobile: true },
    { name: 'desktop', width: 1440, height: 900, dpr: 1, mobile: false }
];

const SCREENS = [
    { name: '01-welcome', js: '' },
    { name: '02-menu-en', js: "document.getElementById('btn-en').click()" },
    { name: '03-menu-zh', js: "document.getElementById('btn-zh').click()" },
    { name: '04-menu-math', js: "document.getElementById('btn-math').click()" },
    { name: '05-settings', js: "document.getElementById('btn-settings-from-welcome').click()" }
];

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
    `--remote-debugging-port=${PORT}`, '--user-data-dir=/tmp/chrome-shot-profile',
    'about:blank'
], { stdio: 'ignore' });

try {
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    // 等 chrome 起来
    for (let i = 0; i < 40; i++) {
        try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(250); }
    }
    const { send, close } = await cdp();
    await send('Page.enable');
    await send('Runtime.enable');

    for (const vp of VIEWPORTS) {
        for (const sc of SCREENS) {
            await send('Emulation.setDeviceMetricsOverride', {
                width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: vp.mobile
            });
            await send('Page.navigate', { url: BASE });
            await sleep(1400);
            if (sc.js) {
                await send('Runtime.evaluate', { expression: sc.js });
                await sleep(900);
            }
            const shot = await send('Page.captureScreenshot', { format: 'png' });
            writeFileSync(path.join(outDir, `${vp.name}__${sc.name}.png`), Buffer.from(shot.data, 'base64'));
            process.stdout.write(`✓ ${vp.name} ${sc.name}\n`);
        }
    }
    close();
} finally {
    chrome.kill();
}
