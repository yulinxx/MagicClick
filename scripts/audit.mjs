/**
 * 全页面体检截图：用 CDP 驱动 headless Chrome，拍「所有页面 × 所有设备」。
 * 用法：node scripts/audit.mjs <outDir> [--base http://127.0.0.1:5199/] [--only phone,tablet]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9334;
const outDir = process.argv[2] || '.screenshots/audit';
const baseArg = process.argv.indexOf('--base');
const BASE = baseArg > -1 ? process.argv[baseArg + 1] : 'http://127.0.0.1:5199/';
const onlyArg = process.argv.indexOf('--only');
const ONLY = onlyArg > -1 ? process.argv[onlyArg + 1].split(',') : null;

const VIEWPORTS = [
    { name: 'phone', width: 390, height: 844, dpr: 2, mobile: true },
    { name: 'phone-se', width: 360, height: 640, dpr: 2, mobile: true },
    { name: 'phone-land', width: 844, height: 390, dpr: 2, mobile: true },
    { name: 'tablet', width: 820, height: 1180, dpr: 1.5, mobile: true },
    { name: 'tablet-land', width: 1180, height: 820, dpr: 1.5, mobile: true },
    { name: 'desktop', width: 1440, height: 900, dpr: 1, mobile: false }
];

// 每个页面：name + 触发脚本（可 async）+ 额外等待
const SCREENS = [
    { name: '01-welcome', js: '' },
    { name: '02-menu-en', js: "document.getElementById('btn-en').click()" },
    { name: '03-menu-zh', js: "document.getElementById('btn-zh').click()" },
    { name: '04-menu-math', js: "document.getElementById('btn-math').click()" },
    { name: '05-settings', js: "document.getElementById('btn-settings-from-welcome').click()" },
    { name: '06-game-en', js: "__startFirstTopic('en')", wait: 2600 },
    { name: '07-game-zh', js: "__startFirstTopic('zh')", wait: 2600 },
    { name: '08-game-math', js: "__startFirstTopic('math')", wait: 2600 },
    { name: '09-pause', js: "__startFirstTopic('en'); setTimeout(()=>document.getElementById('btn-toggle-pause').click(), 1600)", wait: 2800 },
    { name: '10-end', js: "__startFirstTopic('en'); setTimeout(()=>App.get('game').endGame(), 1600)", wait: 2800 },
    { name: '11-level-picker', js: "__startFirstTopic('zh'); setTimeout(()=>{const b=document.querySelector('#level-switch .level-trigger'); if(b) b.click();}, 1800)", wait: 2900 }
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
    '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=/tmp/chrome-audit-${Date.now()}`,
    'about:blank'
], { stdio: 'ignore' });

const BOOTSTRAP = `
window.__startFirstTopic = function (lang) {
    const ui = App.get('ui');
    ui.showLanguageMenu(lang);
    setTimeout(() => {
        const card = document.querySelector('#topic-grid .topic-card');
        if (card) card.click();
    }, 500);
};
`;

try {
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    for (let i = 0; i < 40; i++) {
        try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break; } catch { await sleep(250); }
    }
    const { send, close } = await cdp();
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.addScriptToEvaluateOnNewDocument', { source: BOOTSTRAP });

    for (const vp of VIEWPORTS) {
        if (ONLY && !ONLY.includes(vp.name)) continue;
        for (const sc of SCREENS) {
            await send('Emulation.setDeviceMetricsOverride', {
                width: vp.width, height: vp.height, deviceScaleFactor: vp.dpr, mobile: vp.mobile
            });
            await send('Page.navigate', { url: BASE });
            await sleep(1500);
            if (sc.js) {
                await send('Runtime.evaluate', { expression: sc.js, awaitPromise: false });
                await sleep(sc.wait || 900);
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
