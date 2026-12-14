import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 在 VM 测试中执行真实的游戏动作注册表，避免各测试复制一套可能漂移的契约。 */
export function createGameActions() {
    let factory = null;
    const app = {
        register(name, value) {
            if (name === 'gameActions') factory = value;
        }
    };
    const source = fs.readFileSync(path.join(ROOT, 'js/game-actions.js'), 'utf8');
    vm.runInNewContext(source, { App: app });
    if (typeof factory !== 'function') throw new Error('Missing gameActions factory');
    const actions = {};
    factory(actions);
    return actions;
}

/** 将测试中的 game 替身按真实动作名接入注册表，保留 this 绑定与调用计数。 */
export function bindGameActions(actions, game, names) {
    const actionNames = names || Object.keys(game);
    for (const name of actionNames) {
        if (typeof game[name] === 'function') {
            actions.register(name, (...args) => game[name](...args));
        }
    }
    return actions;
}

/** 在 Node 测试中直接执行真实的领域解析模块，避免复制主题分类规则。 */
export function loadGameplayCore(readState) {
    const files = [
        'src/domain/model.ts',
        'src/domain/gameplay/variants.ts',
        'src/domain/gameplay/resolve.ts'
    ];
    const modules = new Map();
    for (const file of files) {
        const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
        const output = ts.transpileModule(source, {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2022,
                importsNotUsedAsValues: ts.ImportsNotUsedAsValues.Remove
            },
            fileName: file
        }).outputText;
        const module = { exports: {} };
        modules.set(file, module);
        const requireLocal = request => {
            if (request === '../model') return {};
            const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), request));
            const candidate = base.endsWith('.ts') ? base : `${base}.ts`;
            const target = modules.get(candidate);
            if (!target) throw new Error(`Missing test domain module: ${candidate}`);
            return target.exports;
        };
        const wrapped = vm.runInNewContext(
            `(function (exports, require, module) { ${output}\n})`,
            { console, Set, Map, Array, String, RegExp }
        );
        wrapped(module.exports, requireLocal, module);
    }
    const resolve = modules.get('src/domain/gameplay/resolve.ts').exports;
    return {
        isOrderedTopic: resolve.isOrderedTopic,
        isBuildTopic: resolve.isBuildTopic,
        resolveModeId: resolve.resolveGameplayId,
        normalizeVariantPref: resolve.normalizeVariantPref,
        variantAllowed: resolve.variantAllowed,
        isPlayVariant: resolve.isPlayVariant,
        getPlayVariantMeta: resolve.getPlayVariantMeta,
        listPlayVariants: resolve.listPlayVariants,
        buildResolutionContext() {
            const get = key => typeof readState === 'function' ? readState(key) : undefined;
            return {
                settings: {
                    playVariant: get('playVariant'),
                    playStyle: get('playStyle'),
                    orderedStyle: get('orderedStyle'),
                    language: get('language')
                },
                sessionVariantId: get('sessionVariantId') || null,
                fighterMode: !!get('fighterMode')
            };
        }
    };
}
