import { defineConfig, type Plugin } from 'vite';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    collectAudioReferences,
    listManifestDirectories,
    readAudioIndex
} from './scripts/lib/audio-inventory.mjs';

const DATA_DIR = fileURLToPath(new URL('./data', import.meta.url));
const TWEMOJI_DIR = fileURLToPath(new URL('./assets/twemoji', import.meta.url));
const AUDIO_DIR = fileURLToPath(new URL('./assets/audio', import.meta.url));
const FONTS_DIR = fileURLToPath(new URL('./assets/fonts', import.meta.url));

/** 只复制 index.json 声明的音频目录、manifest 与清单引用文件；缺任何预期资源直接构建失败。 */
function copyAudioByManifests(srcDir: string, destDir: string): void {
    if (!existsSync(srcDir)) {
        throw new Error(`[build] 音频源目录不存在: ${srcDir}`);
    }
    const expectedDirs = readAudioIndex(srcDir);
    const declared = new Set(expectedDirs);
    const errors: string[] = [];
    for (const directory of listManifestDirectories(srcDir)) {
        if (!declared.has(directory)) {
            errors.push(`未在 index.json 声明的音频目录: ${directory}/manifest.json`);
        }
    }

    rmSync(destDir, { recursive: true, force: true });
    mkdirSync(destDir, { recursive: true });
    copyFileSync(path.join(srcDir, 'index.json'), path.join(destDir, 'index.json'));

    let copied = 0;
    for (const directory of expectedDirs) {
        const manifestPath = path.join(srcDir, directory, 'manifest.json');
        if (!existsSync(manifestPath)) {
            errors.push(`缺少预期音频清单: ${directory}/manifest.json`);
            continue;
        }
        let manifest: unknown;
        try {
            manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
        } catch (error) {
            errors.push(`${directory}/manifest.json: 无效 JSON (${(error as Error).message})`);
            continue;
        }
        const manifestOut = path.join(destDir, directory, 'manifest.json');
        mkdirSync(path.dirname(manifestOut), { recursive: true });
        copyFileSync(manifestPath, manifestOut);
        copied += 1;

        for (const reference of collectAudioReferences(manifest)) {
            const clean = String(reference).split(/[?#]/)[0];
            const from = path.resolve(srcDir, directory, clean);
            if (!from.startsWith(`${path.resolve(srcDir)}${path.sep}`)) {
                errors.push(`${directory}/${reference}: 路径越出音频目录`);
                continue;
            }
            if (!existsSync(from)) {
                errors.push(`${directory}/${reference}: 引用的录音文件不存在`);
                continue;
            }
            const to = path.join(destDir, directory, clean);
            mkdirSync(path.dirname(to), { recursive: true });
            copyFileSync(from, to);
            copied += 1;
        }
    }

    if (errors.length > 0) {
        throw new Error(`[build] 音频资源不完整（${errors.length} 项）:\n${errors.slice(0, 20).join('\n')}`);
    }
    console.log(`[build] 已按清单复制音频目录 ${expectedDirs.length} 个，文件 ${copied} 个`);
}

/**
 * data/ 是运行时按需加载的内容目录；twemoji 与 audio 的路径由运行时拼接，
 * 不会被 Vite 当作模块依赖打包。三者都要复制到构建目录，避免发布版题库、图标或发音 404。
 *
 * 目标目录在 configResolved 里读取，`vite build --outDir <dir>` 也能正确拷贝；
 * 早期版本把 dist/ 写死，换 outDir 时静态资源会漏拷（E2E 里表现为 Twemoji 全 404）。
 */
function copyRuntimeAssetsPlugin(): Plugin {
    const withoutDsStore = (src: string) => !src.endsWith('.DS_Store');
    let outDir = fileURLToPath(new URL('./dist', import.meta.url));

    return {
        name: 'magicclick-copy-runtime-assets',
        apply: 'build',
        configResolved(config) {
            outDir = path.resolve(config.root, config.build.outDir);
        },
        closeBundle() {
            const copyIfExists = (src: string, dest: string, label: string) => {
                if (!existsSync(src)) {
                    console.warn(`[build] 跳过复制 ${label}：源目录不存在 (${src})`);
                    return;
                }
                cpSync(src, dest, { recursive: true, filter: withoutDsStore });
            };
            copyIfExists(DATA_DIR, path.join(outDir, 'data'), 'data/');
            copyIfExists(TWEMOJI_DIR, path.join(outDir, 'assets', 'twemoji'), 'assets/twemoji/');
            // 完整构建按 index.json + manifest 引用复制音频；E2E 最小音频构建显式跳过，由 prepare-e2e-audio 接管。
            if (process.env.SKIP_AUDIO_COPY === '1') {
                console.warn('[build] SKIP_AUDIO_COPY=1：跳过复制 assets/audio/（仅供本地验证）');
            } else {
                copyAudioByManifests(AUDIO_DIR, path.join(outDir, 'assets', 'audio'));
            }
            // 字体本体由 Vite 输出到 dist/assets/（平铺，无 fonts 子目录），
            // 因此许可证的目标目录需要显式创建，否则 cpSync 单文件拷贝会 ENOENT。
            const fontsOut = path.join(outDir, 'assets', 'fonts');
            mkdirSync(fontsOut, { recursive: true });
            cpSync(path.join(FONTS_DIR, 'OFL.txt'), path.join(fontsOut, 'OFL.txt'));
            const licensesDir = path.join(FONTS_DIR, 'licenses');
            if (existsSync(licensesDir)) {
                cpSync(licensesDir, path.join(fontsOut, 'licenses'), {
                    recursive: true,
                    filter: withoutDsStore
                });
            }
        }
    };
}

export default defineConfig({
    // P2：Vite + TypeScript + ES Modules
    root: '.',
    publicDir: 'public',
    appType: 'spa',
    // GitHub Pages Project Pages: https://yulinxx.github.io/MagicClick/
    // 本地 vite dev 不受 base 影响，dev server 自动处理根路径
    base: process.env.GITHUB_PAGES ? '/MagicClick/' : '/',
    server: { port: 5173, host: '127.0.0.1' },
    plugins: [copyRuntimeAssetsPlugin()],
    build: {
        outDir: 'dist',
        // 默认清空 dist；本地受限沙箱若对批量删除有守卫，设 E2E_NO_EMPTY=1 覆盖写不清空。
        // CI / 发布构建不要设置该变量。
        emptyOutDir: process.env.E2E_NO_EMPTY !== '1',
        // 生产构建默认不输出 sourcemap（减小部署体积）；需要排查线上问题时 SOURCEMAP=1 npm run build
        sourcemap: process.env.SOURCEMAP === '1',
        rollupOptions: { input: 'index.html' }
    },
    // 当前运行时仍以 window.App 兼容；TS 不强制逐文件 strict
    esbuild: { target: 'es2020' }
});
