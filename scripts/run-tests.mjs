// 跨平台测试运行器
// Node 20 的 node --test 不支持 glob，需要手动收集文件列表
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const testsDir = join(root, 'tests');

// 递归收集 .test.mjs 文件
function collect(dir, files = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) collect(full, files);
        else if (entry.name.endsWith('.test.mjs')) files.push(full);
    }
    return files;
}

const files = collect(testsDir).sort();
console.log(`Running ${files.length} test files...`);

const result = spawnSync(process.execPath, ['--test', ...files], {
    cwd: root,
    stdio: 'inherit'
});

process.exit(result.status ?? 1);
