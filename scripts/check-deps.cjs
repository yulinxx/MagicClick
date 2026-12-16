#!/usr/bin/env node
/**
 * check-deps.cjs — 基于 TypeScript AST 的真实依赖图检查。
 *
 * 不再用正则猜 `App.get(...)`：ts.createSourceFile 解析 js/ 与 src/ 下所有运行时文件，
 * 从 CallExpression 提取静态注册/依赖边，并同步给出架构边界违规的精确行号。
 *
 * 报告：
 * 1. App.get('x') 但没有任何 App.register('x')
 * 2. 经 App.get 边形成的模块环
 * 3. 已治理的依赖方向回潮
 * 4. app.ts LOAD_ORDER / src/main.ts import 覆盖
 * 5. 动态 App.get、__gameplayCore 扩散、window.gameState、Web Storage 直连、@ts-check 债务
 *
 * 用法：node scripts/check-deps.cjs [--strict]
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const ROOT = path.resolve(__dirname, '..');
const JS_DIR = path.join(ROOT, 'js');
const SRC_MAIN = path.join(ROOT, 'src', 'main.ts');
const APP_TS = path.join(JS_DIR, 'app.ts');
const STRICT = process.argv.includes('--strict');
const FORBIDDEN_EDGES = [
    { from: 'spawn', to: 'game', reason: 'spawn reports input through callbacks instead of depending on the game flow' },
    { from: 'staticLayout', to: 'staticModes', reason: 'layout reads orderedRound directly; static modes only build rounds and judge answers' }
];

function listFiles(dir, exts) {
    const out = [];
    for (const name of fs.readdirSync(dir)) {
        const full = path.join(dir, name);
        const stat = fs.statSync(full);
        if (stat.isDirectory()) out.push(...listFiles(full, exts));
        else if (exts.some(ext => name.endsWith(ext))) out.push(full);
    }
    return out;
}

const jsFiles = listFiles(JS_DIR, ['.js', '.mjs']);
const tsFiles = listFiles(path.join(ROOT, 'src'), ['.ts']);
const runtimeFiles = [...jsFiles, ...tsFiles];
const rel = file => path.relative(ROOT, file).replace(/\\/g, '/');

function parse(file) {
    const text = fs.readFileSync(file, 'utf8');
    return {
        file,
        rel: rel(file),
        text,
        sf: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
            file.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS)
    };
}

function walk(node, visit) {
    visit(node);
    ts.forEachChild(node, child => walk(child, visit));
}

function callName(node) {
    const expr = node.expression;
    if (!ts.isPropertyAccessExpression(expr)) return null;
    const owner = expr.expression;
    if (!ts.isIdentifier(owner) || owner.text !== 'App') return null;
    return expr.name.text;
}

function literal(node) {
    if (!node) return null;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    return null;
}

function lineOf(unit, node) {
    return unit.sf.getLineAndCharacterOfPosition(node.getStart(unit.sf)).line + 1;
}

const registered = new Map();
const deps = new Map();
const imports = new Set();
const guardrailViolations = [];
const moduleFactories = new Map();

const GAMEPLAY_CORE_ALLOW = new Set([
    // 组合根负责装配核心，legacy 适配层负责读取；其余模块禁止直连。
    'src/main.ts',
    'src/app/legacy/gameplay-facade.ts',
    'js/modes.js',
    'js/modes-static.js'
]);
const STORAGE_ALLOW = new Set(['js/utils.js', 'src/adapters/local.ts']);
const LEGACY_UNCHECKED = new Set([
    'js/access.js', 'js/audio.js', 'js/bubble-metrics.js', 'js/config.js', 'js/content.js',
    'js/data-loader.js', 'js/dialogue.js', 'js/effects.js', 'js/fighter.js', 'js/game-fonts.js',
    'js/game.js', 'js/hints.js', 'js/layout.js', 'js/levels.js', 'js/math-gen.js', 'js/math.js',
    'js/modes-static.js', 'js/modes.js', 'js/ordered-round.js', 'js/peek-shapes.js', 'js/peek.js',
    'js/progress.js', 'js/render.js', 'js/rush-timer.js', 'js/screen-probe.js',
    'js/settings-schema.js', 'js/settings-ui.js', 'js/skin-packages.js', 'js/spawn.js', 'js/state.js',
    'js/static-layout.js', 'js/teardown.js', 'js/trad-map.js', 'js/ui.js', 'js/utils-game.js',
    'js/utils.js', 'js/visuals.js',
    'js/skins/candy.js', 'js/skins/desert.js', 'js/skins/fireworks.js', 'js/skins/forest.js',
    'js/skins/gloom-forest.js', 'js/skins/ink.js', 'js/skins/jungle.js', 'js/skins/line-art.fx.js',
    'js/skins/line-art.js', 'js/skins/magic.js', 'js/skins/neon.js', 'js/skins/ocean.js',
    'js/skins/origami.js', 'js/skins/pixel.js', 'js/skins/sky.js', 'js/skins/snow.js',
    'js/skins/snowfall.js', 'js/skins/space.js', 'js/skins/underwater.js'
]);

let tsCheckedCount = 0;
for (const file of jsFiles) {
    const head = fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(0, 5).join('\n');
    if (head.includes('@ts-check')) tsCheckedCount++;
    else if (!LEGACY_UNCHECKED.has(rel(file))) {
        guardrailViolations.push(`${rel(file)} 未启用 // @ts-check（新增 JS 文件必须类型检查，或直接写成 .ts）`);
    }
}

for (const file of runtimeFiles) {
    const unit = parse(file);
    const local = [];
    const got = [];

    walk(unit.sf, node => {
        if (ts.isCallExpression(node)) {
            const name = callName(node);
            const arg = node.arguments[0];
            if (name === 'register') {
                const moduleName = literal(arg);
                if (moduleName) {
                    local.push(moduleName);
                    if (!registered.has(moduleName)) registered.set(moduleName, unit.rel);
                    if (!moduleFactories.has(moduleName)) moduleFactories.set(moduleName, unit.rel);
                }
            } else if (name === 'get') {
                if (arg && literal(arg)) got.push(literal(arg));
                else guardrailViolations.push(`${unit.rel}:${lineOf(unit, node)} 动态 App.get() 无法静态分析依赖`);
            }
        }
        if (ts.isImportDeclaration(node)) {
            const spec = literal(node.moduleSpecifier);
            if (spec) imports.add(spec);
        }
        // 动态 import() 也算显式依赖：懒加载 chunk 不应被误报为未导入。
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
            const spec = literal(node.arguments[0]);
            if (spec) imports.add(spec);
        }
        if (ts.isIdentifier(node) && node.text === '__gameplayCore'
            && !GAMEPLAY_CORE_ALLOW.has(unit.rel)) {
            guardrailViolations.push(`${unit.rel}:${lineOf(unit, node)} 直连 __gameplayCore（只允许 gameplay-facade 与 modes* 适配层）`);
        }
        if (ts.isPropertyAccessExpression(node)
            && node.name.text === 'gameState'
            && ts.isIdentifier(node.expression) && node.expression.text === 'window') {
            guardrailViolations.push(`${unit.rel}:${lineOf(unit, node)} 使用 window.gameState 后门`);
        }
        if (ts.isIdentifier(node) && (node.text === 'localStorage' || node.text === 'sessionStorage')
            && !STORAGE_ALLOW.has(unit.rel)) {
            guardrailViolations.push(`${unit.rel}:${lineOf(unit, node)} 直连 Web Storage（只允许 js/utils.js 封装）`);
        }
    });

    for (const name of local) {
        const set = deps.get(name) || new Set();
        got.forEach(g => set.add(g));
        deps.set(name, set);
    }
    if (!local.length && got.length) deps.set(`${unit.rel}::(file)`, new Set(got));
}

const EXTERNAL = new Set([
    'App', 'DataLoader', 'events', 'utilsGame',
    'progress', 'fighter', 'staticLayout', 'staticModes'
]);
const allNames = new Set(registered.keys());
const unknownReal = [];
for (const [from, set] of deps) {
    for (const to of set) {
        if (!allNames.has(to) && !EXTERNAL.has(to)) unknownReal.push({ from, to });
    }
}

const cycles = [];
const WHITE = 0, GRAY = 1, BLACK = 2;
const color = new Map([...allNames].map(n => [n, WHITE]));
const stack = [];
function dfs(n) {
    color.set(n, GRAY);
    stack.push(n);
    for (const to of [...(deps.get(n) || [])].filter(t => allNames.has(t))) {
        if (color.get(to) === GRAY) {
            const i = stack.indexOf(to);
            cycles.push(stack.slice(i).concat(to));
        } else if (color.get(to) === WHITE) dfs(to);
    }
    stack.pop();
    color.set(n, BLACK);
}
for (const n of allNames) if (color.get(n) === WHITE) dfs(n);
const cycleKeys = new Set();
const uniqCycles = [];
for (const c of cycles) {
    const key = [...c.slice(0, -1)].sort().join('|');
    if (cycleKeys.has(key)) continue;
    cycleKeys.add(key);
    uniqCycles.push(c);
}

const forbiddenViolations = FORBIDDEN_EDGES.filter(edge =>
    (deps.get(edge.from) || new Set()).has(edge.to));

const appUnit = fs.existsSync(APP_TS) ? parse(APP_TS) : null;
let loadOrder = [];
if (appUnit) {
    walk(appUnit.sf, node => {
        if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || node.name.text !== 'LOAD_ORDER') return;
        const init = node.initializer;
        if (init && ts.isArrayLiteralExpression(init)) {
            loadOrder = init.elements.map(item => literal(item)).filter(Boolean);
        }
    });
}
const importedNames = new Set([...imports].map(p => path.basename(p).replace(/\.(js|ts|mjs)$/, '')));
const notInLoadOrder = [...allNames].filter(n => !loadOrder.includes(n));

console.log('\n== Forbidden dependency regressions ==');
if (!forbiddenViolations.length) console.log('  (none)');
forbiddenViolations.forEach(edge => console.log(`  ${edge.from} -> ${edge.to}: ${edge.reason}`));

console.log(`\nscanned ${runtimeFiles.length} files (AST); registered modules: ${allNames.size}`);
console.log('\n== Unknown App.get targets ==');
if (!unknownReal.length) console.log('  (none)');
unknownReal.forEach(u => console.log(`  ${u.from} -> ${u.to}`));

console.log('\n== Cycles (via App.get) ==');
if (!uniqCycles.length) console.log('  (none)');
uniqCycles.forEach(c => console.log('  ' + c.join(' → ')));

console.log('\n== Registered but not in app.ts LOAD_ORDER (lazily loaded OK) ==');
if (!notInLoadOrder.length) console.log('  (none)');
notInLoadOrder.forEach(n => console.log(`  ${n}  (${registered.get(n)})`));

console.log(`\n== src/main.ts imports: ${importedNames.size}; LOAD_ORDER: ${loadOrder.length} ==`);
const notImported = [...allNames].filter(n => {
    const file = registered.get(n) || '';
    if (file === 'src/main.ts') return false;   // 组合根内注册的端口由 main.ts 自己装配
    return !importedNames.has(path.basename(file).replace(/\.js$/, ''));
});
if (notImported.length) notImported.forEach(n => console.log(`  NOT IMPORTED: ${n} (${registered.get(n)})`));
else console.log('  (all registered modules appear imported)');

console.log('\n== Architecture guardrails (AST: dynamic App.get / gameplayCore / storage / @ts-check) ==');
console.log(`  @ts-check enabled in js/: ${tsCheckedCount} file(s); legacy unchecked allowlist: ${LEGACY_UNCHECKED.size}`);
if (!guardrailViolations.length) console.log('  (none)');
guardrailViolations.forEach(v => console.log(`  ${v}`));

const failed = forbiddenViolations.length || unknownReal.length || guardrailViolations.length || (STRICT && uniqCycles.length);
if (failed) process.exitCode = 1;
