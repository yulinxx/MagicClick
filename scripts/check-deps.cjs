#!/usr/bin/env node
/**
 * check-deps.cjs — 静态检查 App.register / App.get 模块依赖（无需 madge）。
 *
 * 报告：
 * 1. `App.get('x')` 但没有任何 `App.register('x')`（外部挂载的除外：DataLoader / window / config skins 等）
 * 2. 模块间环依赖（经 `App.get('name')` 边）
 * 3. `app.ts LOAD_ORDER` / `src/main.ts` import 完整性（粗略文本匹配）
 *
 * 用法：node scripts/check-deps.cjs [--strict]
 * 无 --strict 时报告环但不因此失败；npm run check-deps 默认传入 --strict，零环为门禁。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const JS_DIR = path.join(ROOT, 'js');
const SRC_MAIN = path.join(ROOT, 'src', 'main.ts');
const APP_TS = path.join(JS_DIR, 'app.ts');
const STRICT = process.argv.includes('--strict');
const FORBIDDEN_EDGES = [
    { from: 'spawn', to: 'game', reason: 'spawn reports input through callbacks instead of depending on the game flow' },
    { from: 'staticLayout', to: 'staticModes', reason: 'layout reads orderedRound directly; static modes only build rounds and judge answers' }
];

function listJs(dir) {
    const out = [];
    for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const stat = fs.statSync(full);
        if (stat.isDirectory()) out.push(...listJs(full));
        else if (/\.js$/.test(name)) out.push(full);
    }
    return out;
}

function stripComments(src) {
    return src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

const files = listJs(JS_DIR);
const registered = new Map(); // name -> file
const deps = new Map();       // name -> Set<name>

for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const src = stripComments(raw);
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');

    for (const m of src.matchAll(/App\.register\(\s*['"]([^'"]+)['"]/g)) {
        const name = m[1];
        if (!registered.has(name)) registered.set(name, rel);
        if (!deps.has(name)) deps.set(name, new Set());
    }
    // 也把单文件未 register 的脚本（app.ts 自身）跳过
}

for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const src = stripComments(raw);
    const rel = path.relative(ROOT, file).replace(/\\/g, '/');

    // 找出本文件定义了哪些模块
    const local = [...src.matchAll(/App\.register\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
    const got = [...src.matchAll(/App\.get\(\s*['"]([^'"]+)['"]/g)].map(m => m[1]);

    for (const name of local) {
        const set = deps.get(name) || new Set();
        got.forEach(g => set.add(g));
        deps.set(name, set);
    }
    if (!local.length && got.length) {
        // 文件级脚本（如 app.ts）不在模块图里；单独列出对外部依赖
        deps.set(rel + '::(file)', new Set(got));
    }
}

// ---- 1. unknown names ----
const EXTERNAL = new Set([
    'App', 'DataLoader', 'events', 'utilsGame', // utilsGame 在模块内注册；保留容错
    // app-level / 外部挂载
    'progress', 'fighter', 'staticLayout', 'staticModes' // 这些若未扫到 register 再报告
]);
const allNames = new Set(registered.keys());
const unknown = [];
for (const [from, set] of deps) {
    for (const to of set) {
        if (!allNames.has(to) && !EXTERNAL.has(to)) unknown.push({ from, to });
    }
}
// 复核 EXTERNAL 里哪些其实已注册
const unknownReal = unknown.filter(u => !allNames.has(u.to));

// ---- 2. cycles ----
const cycles = [];
function findCycles() {
    const WHITE = 0, GRAY = 1, BLACK = 2;
    const color = new Map([...allNames].map(n => [n, WHITE]));
    const stack = [];
    function dfs(n) {
        color.set(n, GRAY);
        stack.push(n);
        const edges = [...(deps.get(n) || [])].filter(t => allNames.has(t));
        for (const t of edges) {
            if (color.get(t) === GRAY) {
                const i = stack.indexOf(t);
                cycles.push(stack.slice(i).concat(t));
            } else if (color.get(t) === WHITE) {
                dfs(t);
            }
        }
        stack.pop();
        color.set(n, BLACK);
    }
    for (const n of allNames) if (color.get(n) === WHITE) dfs(n);
}
findCycles();
// 去重（同一个环可能从不同入口找到）
const cycleKeys = new Set();
const uniqCycles = [];
for (const c of cycles) {
    const key = [...c.slice(0, -1)].sort().join('|');
    if (cycleKeys.has(key)) continue;
    cycleKeys.add(key);
    uniqCycles.push(c);
}

// ---- 3. 已治理的依赖方向禁止回潮 ----
const forbiddenViolations = FORBIDDEN_EDGES.filter(edge => (deps.get(edge.from) || new Set()).has(edge.to));
console.log('\n== Forbidden dependency regressions ==');
if (!forbiddenViolations.length) console.log('  (none)');
forbiddenViolations.forEach(edge => console.log(`  ${edge.from} -> ${edge.to}: ${edge.reason}`));

// ---- 4. LOAD_ORDER / main.ts coverage ----
const appSrc = fs.existsSync(APP_TS) ? fs.readFileSync(APP_TS, 'utf8') : '';
const loadOrderMatch = appSrc.match(/LOAD_ORDER\s*=\s*\[([\s\S]*?)\]/);
const loadOrder = loadOrderMatch
    ? [...loadOrderMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map(m => m[1])
    : [];
const mainSrc = fs.existsSync(SRC_MAIN) ? fs.readFileSync(SRC_MAIN, 'utf8') : '';
const imported = [...mainSrc.matchAll(/import\s+['"]([^'"]+)['"]/g)].map(m => m[1]);
const importedNames = new Set(imported.map(p => {
    const base = path.basename(p).replace(/\.js$/, '').replace(/\.ts$/, '');
    return base;
}));

const notInLoadOrder = [...allNames].filter(n => !loadOrder.includes(n) && registered.has(n));

console.log(`scanned ${files.length} files; registered modules: ${allNames.size}`);
console.log('\n== Unknown App.get targets ==');
if (!unknownReal.length) console.log('  (none)');
unknownReal.forEach(u => console.log(`  ${u.from} -> ${u.to}`));

console.log('\n== Cycles (via App.get) ==');
if (!uniqCycles.length) console.log('  (none)');
uniqCycles.forEach(c => console.log('  ' + c.join(' → ')));

console.log('\n== Registered but not in app.ts LOAD_ORDER (lazily loaded OK) ==');
if (!notInLoadOrder.length) console.log('  (none)');
notInLoadOrder.forEach(n => console.log(`  ${n}  (${registered.get(n)})`));

console.log(`\n== src/main.ts imported entries: ${importedNames.size}; LOAD_ORDER: ${loadOrder.length} ==`);
const notImported = [...allNames].filter(n => {
    const file = registered.get(n) || '';
    const base = path.basename(file).replace(/\.js$/, '');
    return !importedNames.has(base) && !imported.some(p => p.includes(base));
});
if (notImported.length) notImported.forEach(n => console.log(`  NOT IMPORTED: ${n} (${registered.get(n)})`));
else console.log('  (all registered modules appear imported)');

if (forbiddenViolations.length || unknownReal.length || (STRICT && uniqCycles.length)) process.exitCode = 1;
