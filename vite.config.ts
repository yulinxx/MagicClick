import { defineConfig, type Plugin } from 'vite';
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DATA_DIR = fileURLToPath(new URL('./data', import.meta.url));
const DIST_DATA_DIR = fileURLToPath(new URL('./dist/data', import.meta.url));

/**
 * data/ 是运行时按需加载的内容目录。
 * public/data 在本地可能是符号链接，但不应依赖仓库外的链接；
 * 构建后统一把 data/ 复制进 dist/data，保证全新克隆也能直接构建运行。
 */
function copyDataPlugin(): Plugin {
    return {
        name: 'magicclick-copy-data',
        apply: 'build',
        closeBundle() {
            cpSync(DATA_DIR, DIST_DATA_DIR, {
                recursive: true,
                filter: (src) => !src.endsWith('.DS_Store')
            });
        }
    };
}

export default defineConfig({
    // P2：Vite + TypeScript + ES Modules
    root: '.',
    publicDir: 'public',
    appType: 'spa',
    server: { port: 5173, host: '127.0.0.1' },
    plugins: [copyDataPlugin()],
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        sourcemap: true,
        rollupOptions: { input: 'index.html' }
    },
    // 当前运行时仍以 window.App 兼容；TS 不强制逐文件 strict
    esbuild: { target: 'es2020' }
});
