import { defineConfig, type Plugin } from 'vite';
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DATA_DIR = fileURLToPath(new URL('./data', import.meta.url));
const DIST_DATA_DIR = fileURLToPath(new URL('./dist/data', import.meta.url));
const TWEMOJI_DIR = fileURLToPath(new URL('./assets/twemoji', import.meta.url));
const DIST_TWEMOJI_DIR = fileURLToPath(new URL('./dist/assets/twemoji', import.meta.url));
const WORD_AUDIO_DIR = fileURLToPath(new URL('./assets/audio/en-words', import.meta.url));
const DIST_WORD_AUDIO_DIR = fileURLToPath(new URL('./dist/assets/audio/en-words', import.meta.url));
const SENTENCE_AUDIO_DIR = fileURLToPath(new URL('./assets/audio/en-sentences', import.meta.url));
const DIST_SENTENCE_AUDIO_DIR = fileURLToPath(new URL('./dist/assets/audio/en-sentences', import.meta.url));
const PINYIN_AUDIO_DIR = fileURLToPath(new URL('./assets/audio/zh-pinyin', import.meta.url));
const DIST_PINYIN_AUDIO_DIR = fileURLToPath(new URL('./dist/assets/audio/zh-pinyin', import.meta.url));
const ALPHABET_AUDIO_DIR = fileURLToPath(new URL('./assets/audio/en-alphabet', import.meta.url));
const DIST_ALPHABET_AUDIO_DIR = fileURLToPath(new URL('./dist/assets/audio/en-alphabet', import.meta.url));

/**
 * data/ 是运行时按需加载的内容目录；twemoji 路径由 visuals.js 在运行时拼接，
 * 不会被 Vite 当作模块依赖打包。两者都要复制到 dist，避免发布版题库或图标 404。
 * public/data 在本地可能是符号链接，但不应依赖仓库外的链接。
 */
function copyRuntimeAssetsPlugin(): Plugin {
    const withoutDsStore = (src: string) => !src.endsWith('.DS_Store');
    return {
        name: 'magicclick-copy-runtime-assets',
        apply: 'build',
        closeBundle() {
            cpSync(DATA_DIR, DIST_DATA_DIR, { recursive: true, filter: withoutDsStore });
            cpSync(TWEMOJI_DIR, DIST_TWEMOJI_DIR, { recursive: true, filter: withoutDsStore });
            cpSync(WORD_AUDIO_DIR, DIST_WORD_AUDIO_DIR, { recursive: true, filter: withoutDsStore });
            cpSync(SENTENCE_AUDIO_DIR, DIST_SENTENCE_AUDIO_DIR, { recursive: true, filter: withoutDsStore });
            cpSync(PINYIN_AUDIO_DIR, DIST_PINYIN_AUDIO_DIR, { recursive: true, filter: withoutDsStore });
            cpSync(ALPHABET_AUDIO_DIR, DIST_ALPHABET_AUDIO_DIR, { recursive: true, filter: withoutDsStore });
        }
    };
}

export default defineConfig({
    // P2：Vite + TypeScript + ES Modules
    root: '.',
    publicDir: 'public',
    appType: 'spa',
    server: { port: 5173, host: '127.0.0.1' },
    plugins: [copyRuntimeAssetsPlugin()],
    build: {
        outDir: 'dist',
        emptyOutDir: true,
        sourcemap: true,
        rollupOptions: { input: 'index.html' }
    },
    // 当前运行时仍以 window.App 兼容；TS 不强制逐文件 strict
    esbuild: { target: 'es2020' }
});
