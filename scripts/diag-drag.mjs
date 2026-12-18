/** 诊断：drag 模式 token 越界。用法 node scripts/diag-drag.mjs <zh|en> <w> <h> */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const HTTP_PORT = 8791, CDP_PORT = 9391;
const SERVE = path.join(ROOT, 'dist');
const [kind = 'zh', W = '320', H = '568'] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const server = spawn(process.execPath, ['-e', `
  const http=require('http'),fs=require('fs'),path=require('path');const R=${JSON.stringify(SERVE)};
  http.createServer((q,s)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p==='/')p='/index.html';const f=path.join(R,p);
  fs.readFile(f,(e,d)=>{if(e){s.writeHead(404);s.end('nf');return;}const x=path.extname(f);s.writeHead(200,{'Content-Type':x==='.html'?'text/html':x==='.js'?'application/javascript':x==='.json'?'application/json':x==='.css'?'text/css':x==='.svg'?'image/svg+xml':'application/octet-stream'});s.end(d);});}).listen(${HTTP_PORT},'127.0.0.1');
`], { stdio: 'ignore' });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-drag-'));
const chrome = spawn(CHROME, ['--headless=new','--disable-gpu','--no-sandbox','--disable-dev-shm-usage','--mute-audio','--no-first-run',`--remote-debugging-port=${CDP_PORT}`,`--user-data-dir=${profile}`,'about:blank'], { stdio:'ignore' });

async function connect() {
  for (let i=0;i<60;i++){ try{const r=await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);if(r.ok)break;}catch{ /* ignore */ } await sleep(200); }
  const t = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?about:blank`,{method:'PUT'})).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise(r=>ws.onopen=r);
  let id=0; const pending=new Map();
  ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result);}};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const mid=++id;pending.set(mid,{resolve,reject});ws.send(JSON.stringify({id:mid,method,params}));});
  return { send, eval: async expression => { const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true}); if(r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text); return r.result.value; } };
}

const setupExpr = kind === 'zh' ? `(async () => {
    const s=App.get('state'),g=App.get('game');
    s.savePref('playStyle','static'); s.savePref('orderedStyle','drag');
    s.savePref('itemCount',4); s.savePref('playVariant','off');
    App.get('ui').showLanguageMenu('zh');
    let topic=window.topicsByLanguage.zh.find(t=>t.id==='zh-words');
    if (topic && !topic.items) { const d=await DataLoader.loadLevel('zh','words',1); topic=Object.assign({},topic,{items:d.items}); }
    await g.enterTopic(topic);
    await new Promise(r=>setTimeout(r,900));
  })()` : `(async () => {
    const s=App.get('state'),g=App.get('game');
    s.savePref('orderedStyle','drag'); s.savePref('showHintAlways',true);
    App.get('ui').showLanguageMenu('en');
    const all=await DataLoader.loadRange('en','sentences',1,10);
    const items=['Where is the bathroom'].map(t=>all.find(x=>x.text===t)).filter(Boolean);
    const base=window.topicsByLanguage.en.find(t=>t.id==='en-sentences');
    await g.enterTopic(Object.assign({},base,{items}));
    await new Promise(r=>setTimeout(r,900));
  })()`;

try {
  const cdp = await connect();
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride',{width:Number(W),height:Number(H),deviceScaleFactor:2,mobile:true});
  await cdp.send('Page.navigate',{url:`http://127.0.0.1:${HTTP_PORT}/index.html`});
  await sleep(1600);
  await cdp.eval(setupExpr);
  const out = await cdp.eval(`(() => {
    const sr=document.getElementById('stage').getBoundingClientRect();
    const ids=['mode-speed-bar','level-switch','static-order-panel','target-display','target-text','skip-target-btn','game-header'];
    const els={}; ids.forEach(id=>{const e=document.getElementById(id);if(e){const r=e.getBoundingClientRect();els[id]={top:+r.top.toFixed(1),bottom:+r.bottom.toFixed(1),h:+r.height.toFixed(1),display:getComputedStyle(e).display};}});
    const toks=[...document.querySelectorAll('.static-token:not(.in-slot)')].map(e=>{const r=e.getBoundingClientRect();return{t:e.dataset.text,answer:e.dataset.answer,top:+r.top.toFixed(1),bottom:+r.bottom.toFixed(1),left:+r.left.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1),cssTop:e.style.top,cssLeft:e.style.left};});
    return { vh:innerHeight, vw:innerWidth, stage:{top:+sr.top.toFixed(1),bottom:+sr.bottom.toFixed(1),h:+sr.height.toFixed(1)}, els, toks, mode:App.get('state').get('currentMode') };
  })()`);
  console.log(JSON.stringify(out, null, 2));
} catch(e) { console.error('ERR', e.message); }
finally { server.kill('SIGKILL'); chrome.kill('SIGKILL'); }
