import { defineConfig, type Plugin } from 'vite';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA_DIR = fileURLToPath(new URL('./data', import.meta.url));
const TWEMOJI_DIR = fileURLToPath(new URL('./assets/twemoji', import.meta.url));
const AUDIO_DIR = fileURLToPath(new URL('./assets/audio', import.meta.url));
const FONTS_DIR = fileURLToPath(new URL('./assets/fonts', import.meta.url));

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
            // 源目录可能不存在（如 assets/audio 已从仓库移除、仅本地保留）——缺失时跳过并 warn，
            // 不能让 cpSync 抛 ENOENT 中断整个构建（CI 上没有本地 audio 也必须能 build）。
            const copyIfExists = (src: string, dest: string, label: string) => {
                if (!existsSync(src)) {
                    console.warn(`[build] 跳过复制 ${label}：源目录不存在 (${src})`);
                    return;
                }
                cpSync(src, dest, { recursive: true, filter: withoutDsStore });
            };
            copyIfExists(DATA_DIR, path.join(outDir, 'data'), 'data/');
            copyIfExists(TWEMOJI_DIR, path.join(outDir, 'assets', 'twemoji'), 'assets/twemoji/');
            // 本地只想快速验证打包产物时可设 SKIP_AUDIO_COPY=1（audio 约 460MB，CI/发布不可跳过）。
            if (process.env.SKIP_AUDIO_COPY === '1') {
                console.warn('[build] SKIP_AUDIO_COPY=1：跳过复制 assets/audio/（仅供本地验证）');
            } else {
                copyIfExists(AUDIO_DIR, path.join(outDir, 'assets', 'audio'), 'assets/audio/');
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
