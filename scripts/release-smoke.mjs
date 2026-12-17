// 对构建目录或已发布站点做静态冒烟：页面资源、全部关卡数据、发布物音频索引、音频清单与抽样录音。
// 用法：node scripts/release-smoke.mjs --root dist
//       node scripts/release-smoke.mjs --url https://example.com/MagicClick/
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { auditAudioDirectory } from './check-audio.mjs';
import { collectAudioReferences, parseAudioIndex } from './lib/audio-inventory.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REQUEST_TIMEOUT_MS = 20_000;

function parseArgs(argv) {
    const options = { root: null, url: null };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--root') options.root = argv[++i];
        else if (arg === '--url') options.url = argv[++i];
        else throw new Error(`Unknown argument: ${arg}`);
    }
    if (!options.root && !options.url) options.root = 'dist';
    if (options.root && options.url) throw new Error('Use either --root or --url, not both');
    return options;
}

async function createHttpClient(baseUrl) {
    const parsed = new URL(baseUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
    }
    const normalizedBase = parsed.toString().endsWith('/') ? parsed.toString() : `${parsed.toString()}/`;
    return {
        name: normalizedBase,
        async fetch(relativePath) {
            const target = new URL(relativePath.split('/').map(encodeURIComponent).join('/'), normalizedBase);
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
            try {
                const response = await fetch(target, {
                    signal: controller.signal,
                    redirect: 'follow',
                    headers: { 'User-Agent': 'MagicClick-Release-Smoke/1.0' }
                });
                const body = await response.arrayBuffer();
                return { ok: response.ok, status: response.status, body: Buffer.from(body) };
            } finally {
                clearTimeout(timer);
            }
        },
        async close() {}
    };
}

async function createLocalServerClient(rootDir) {
    const root = path.resolve(ROOT, rootDir);
    const mimeTypes = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'text/javascript; charset=utf-8',
        '.mjs': 'text/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.mp3': 'audio/mpeg',
        '.m4a': 'audio/mp4',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2'
    };
    const server = http.createServer(async (request, response) => {
        try {
            const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
            const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
            const filePath = path.resolve(root, relativePath);
            if (!filePath.startsWith(`${root}${path.sep}`)) {
                response.writeHead(403).end('Forbidden');
                return;
            }
            const body = await readFile(filePath);
            response.writeHead(200, { 'Content-Type': mimeTypes[path.extname(filePath)] || 'application/octet-stream' });
            response.end(body);
        } catch {
            response.writeHead(404).end('Not found');
        }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const client = await createHttpClient(`http://127.0.0.1:${port}/`);
    return {
        ...client,
        async close() {
            await client.close();
            await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
        }
    };
}

function parseIndexReferences(html) {
    const references = new Set();
    const pattern = /(?:src|href)=["']([^"']+)["']/gi;
    for (const match of html.matchAll(pattern)) {
        const value = match[1];
        if (!value || /^(?:data:|https?:|mailto:|#)/i.test(value)) continue;
        references.add(value);
    }
    return [...references];
}

async function readJson(client, relativePath) {
    const response = await client.fetch(relativePath);
    assert.equal(response.ok, true, `${relativePath} returned HTTP ${response.status}`);
    try {
        return JSON.parse(response.body.toString('utf8'));
    } catch (error) {
        throw new Error(`${relativePath} is not valid JSON: ${error.message}`);
    }
}

async function run() {
    const options = parseArgs(process.argv.slice(2));
    const isLocalRoot = Boolean(options.root);
    const client = options.url
        ? await createHttpClient(options.url)
        : await createLocalServerClient(options.root || 'dist');
    const stats = {
        pages: 0,
        assets: 0,
        dataFiles: 0,
        audioManifests: 0,
        audioSamples: 0
    };
    const failures = [];

    async function expectFile(relativePath, label) {
        const response = await client.fetch(relativePath);
        if (!response.ok || !response.body || response.body.length === 0) {
            failures.push(`${label || relativePath}: HTTP ${response.status}`);
            return null;
        }
        return response;
    }

    try {
        const indexResponse = await expectFile('', 'index.html');
        assert.ok(indexResponse, 'Release entry is unavailable');
        stats.pages += 1;
        const html = indexResponse.body.toString('utf8');
        assert.match(html, /id="welcome-screen"/, 'Welcome screen is missing from index.html');

        for (const reference of parseIndexReferences(html)) {
            const response = await expectFile(reference, `index asset ${reference}`);
            if (response) stats.assets += 1;
        }

        const manifest = await readJson(client, 'data/manifest.json');
        const topics = Object.values(manifest.languages || {}).flatMap((language) =>
            Object.values(language.topics || {})
        );
        assert.ok(topics.length > 0, 'Manifest contains no topics');

        const dataFiles = new Set();
        for (const topic of topics) {
            for (const level of topic.levels || []) {
                if (level.file) dataFiles.add(level.file);
            }
        }
        for (const file of [...dataFiles].sort()) {
            const data = await readJson(client, `data/${file}`);
            assert.ok(Array.isArray(data.items), `data/${file} has no items array`);
            stats.dataFiles += 1;
        }

        // 预期目录清单必须来自发布物本身，不能扫描本机 assets/audio 工作区。
        const audioIndexResponse = await expectFile('assets/audio/index.json', 'audio index');
        let expectedAudioDirs = [];
        if (audioIndexResponse) {
            try {
                const indexData = JSON.parse(audioIndexResponse.body.toString('utf8'));
                expectedAudioDirs = parseAudioIndex(indexData, 'assets/audio/index.json');
            } catch (error) {
                failures.push(`assets/audio/index.json is invalid: ${error.message}`);
            }
        }

        if (isLocalRoot && expectedAudioDirs.length > 0) {
            const buildAudioDir = path.resolve(ROOT, options.root, 'assets', 'audio');
            const audioAudit = auditAudioDirectory(buildAudioDir, {
                expectedDirectories: expectedAudioDirs
            });
            if (audioAudit.errors.length > 0) failures.push(...audioAudit.errors.slice(0, 30));
        }

        // 每个预期目录都请求 manifest，并抽样第一条录音；完整引用检查由构建目录审计与 CI 保证。
        for (const audioDirName of expectedAudioDirs) {
            const manifestResponse = await expectFile(
                `assets/audio/${audioDirName}/manifest.json`,
                `audio manifest ${audioDirName}`
            );
            if (!manifestResponse) continue;
            let manifest;
            try {
                manifest = JSON.parse(manifestResponse.body.toString('utf8'));
            } catch (error) {
                failures.push(`audio manifest ${audioDirName}: invalid JSON (${error.message})`);
                continue;
            }
            stats.audioManifests += 1;
            const references = [...collectAudioReferences(manifest)];
            if (references.length === 0) {
                failures.push(`audio manifest ${audioDirName}: references no audio files`);
                continue;
            }
            // 线上抽样首/中/末，避免只验证每条清单的第一条；完整引用检查仍由本地构建审计保证。
            const sampleIndexes = [...new Set([
                0,
                Math.floor((references.length - 1) / 2),
                references.length - 1
            ])];
            for (const index of sampleIndexes) {
                const reference = references[index];
                const response = await expectFile(
                    `assets/audio/${audioDirName}/${reference}`,
                    `audio sample ${audioDirName}[${index}]`
                );
                if (response) stats.audioSamples += 1;
            }
        }

        if (failures.length > 0) {
            for (const failure of failures) console.error(`SMOKE ERROR: ${failure}`);
            throw new Error(`${failures.length} release smoke checks failed`);
        }

        console.log(`Release smoke passed: ${client.name}`);
        console.log(JSON.stringify(stats, null, 2));
    } finally {
        await client.close();
    }
}

run().catch((error) => {
    console.error(`Release smoke failed: ${error.message}`);
    process.exitCode = 1;
});
