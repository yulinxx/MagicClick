#!/usr/bin/env node
// 为 E2E 准备构建产物：跳过 461MB 全量音频复制，改为精确复制 manifest 引用的最小音频集。
// 跨平台：用 Node 设置环境变量，避免 Windows 下 `SKIP_AUDIO_COPY=1 vite build` 语法失效。
//
// 流程：
//   1) SKIP_AUDIO_COPY=1 执行 vite build（数据 / 皮肤 / 脚本等正常打包）
//   2) 执行 prepare-e2e-audio.mjs 生成 dist/assets/audio（约 143MB，E2E + smoke 够用）

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function run(cmd, args, env) {
    const res = spawnSync(cmd, args, {
        cwd: ROOT,
        stdio: 'inherit',
        env: { ...process.env, ...env }
    });
    if (res.error) throw res.error;
    if (res.status !== 0) process.exit(res.status || 1);
}

// 构建前端产物。默认让 Vite 正常清空 dist；本地受限沙箱若对批量删除有守卫，
// 可设 E2E_NO_EMPTY=1 让 Vite 覆盖写而不清空（旧文件由 prepare 脚本按需覆盖，无副作用）。
console.log('[build:e2e] 1/2 构建前端产物（跳过全量音频复制）…');
run(npm, ['run', 'build'], {
    SKIP_AUDIO_COPY: '1',
    ...(process.env.E2E_NO_EMPTY === '1' ? { E2E_NO_EMPTY: '1' } : {})
});

console.log('[build:e2e] 2/2 准备 E2E 最小音频集…');
run(process.execPath, [path.join(ROOT, 'scripts', 'prepare-e2e-audio.mjs')], {});

console.log('[build:e2e] 完成。产物已就绪：dist/');
