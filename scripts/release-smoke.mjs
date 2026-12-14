// 对构建目录或已发布站点做静态冒烟：页面资源、全部关卡数据、音频清单与抽样录音。
// 用法：node scripts/release-smoke.mjs --root dist
//       node scripts/release-smoke.mjs --url https://example.com/MagicClick/
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { auditAudioDirectory } from './check-audio.cjs';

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

function collectAudioReferences(manifest) {
    const references = new Set();
    const visit = (value) => {
        if (typeof value === 'string') {
            if (/\.(?:mp3|m4a)(?:[?#].*)?$/i.test(value)) references.add(value);
            return;
        }
        if (Array.isArray(value)) {
            value.forEach(visit);
            return;
        }
        if (value && typeof value === 'object') Object.values(value).forEach(visit);
    };
    visit(manifest);
    return [...references];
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

        const audioDir = path.join(ROOT, 'assets', 'audio');
        if (isLocalRoot) {
            const buildAudioDir = path.resolve(ROOT, options.root, 'assets', 'audio');
            const audioAudit = auditAudioDirectory(buildAudioDir);
            if (audioAudit.errors.length > 0) failures.push(...audioAudit.errors.slice(0, 30));
            stats.audioManifests = audioAudit.summary.manifests;
        }

        // 线上只抽样每个目录的第一条录音；完整存在性由本地 check:audio 与构建目录审计保证。
        const entries = await readdir(audioDir, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            const manifestPath = path.join(audioDir, entry.name, 'manifest.json');
            const manifestText = await readFile(manifestPath, 'utf8').catch(() => null);
            if (!manifestText) continue;
            const manifest = JSON.parse(manifestText);
            const firstReference = collectAudioReferences(manifest)[0];
            if (!firstReference) continue;
            if (!isLocalRoot) stats.audioManifests += 1;
            const response = await expectFile(
                `assets/audio/${entry.name}/${firstReference}`,
                `audio sample ${entry.name}`
            );
            if (response) stats.audioSamples += 1;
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
