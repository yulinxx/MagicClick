// E2E 启动前置检查：在拉起浏览器前确认构建产物与关键资源就绪，
// 失败时给出可执行的修复指引，而不是让测试在运行时报出 'nf is not valid JSON'
// 这类误导性错误。
import fs from 'node:fs';
import path from 'node:path';

/**
 * 校验 E2E 运行所需的关键文件存在且非空。
 * @param {string} serveRoot 静态服务根目录（通常是 dist）
 * @param {{ audioManifests?: string[] }} [options]
 * @throws {Error} 资源缺失时抛出带修复指引的错误
 */
export function assertE2eAssets(serveRoot, options = {}) {
    const missing = [];
    const indexHtml = path.join(serveRoot, 'index.html');
    if (!fs.existsSync(indexHtml) || fs.statSync(indexHtml).size === 0) {
        missing.push('index.html');
    }

    // E2E 音频检查直接 fetch 的 manifest（相对 serveRoot）
    const manifests = options.audioManifests || [
        'assets/audio/en-words/manifest.json',
        'assets/audio/en-sentences/manifest.json'
    ];
    for (const rel of manifests) {
        const abs = path.join(serveRoot, rel);
        if (!fs.existsSync(abs) || fs.statSync(abs).size === 0) missing.push(rel);
    }

    if (missing.length > 0) {
        const list = missing.map(m => `  - ${m}`).join('\n');
        throw new Error(
            `E2E 构建产物缺少关键资源：\n${list}\n` +
            '请先运行：npm run build:e2e\n' +
            '（该命令会跳过 461MB 全量音频复制，只准备 E2E 所需的最小音频集）'
        );
    }
}

/**
 * 生成「E2E 静态服务器」的内嵌脚本源。
 * 相比旧实现：JSON 请求缺失时返回合法 `{}`（避免 `.json()` 解析崩溃），
 * 并带 X-E2E-Missing 响应头与服务端 stderr 提示，便于定位缺哪个文件。
 * @param {string} serveRoot
 * @param {number} port
 * @returns {string}
 */
export function staticServerSource(serveRoot, port) {
    return `
        const http=require('http');const fs=require('fs');const path=require('path');const R=${JSON.stringify(serveRoot)};
        http.createServer((req,res)=>{
            let p=decodeURIComponent(req.url.split('?')[0]);if(p==='/')p='/index.html';
            const f=path.join(R,p);
            fs.readFile(f,(e,d)=>{
                if(e){
                    const isJson=/\\.json$/i.test(f);
                    res.writeHead(404,{'Content-Type':isJson?'application/json':'text/plain','X-E2E-Missing':path.relative(R,f)});
                    // JSON 缺失返回合法空对象：让断言以「字段不存在」失败，而非 JSON 解析崩溃
                    res.end(isJson?'{}':'not-found');
                    return;
                }
                const ext=path.extname(f);
                const ct=ext==='.html'?'text/html':ext==='.js'||ext==='.mjs'?'application/javascript':ext==='.json'?'application/json':ext==='.css'?'text/css':ext==='.svg'?'image/svg+xml':'application/octet-stream';
                res.writeHead(200,{'Content-Type':ct});res.end(d);
            });
        }).listen(${port},'127.0.0.1');
    `;
}
