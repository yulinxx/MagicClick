import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { auditAudioDirectory } from '../scripts/check-audio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function createAudioFixture() {
    return mkdtempSync(path.join(tmpdir(), 'magicclick-audio-check-'));
}

function writeManifest(audioDir, entry, directoryName = 'sample') {
    const directory = path.join(audioDir, directoryName);
    mkdirSync(path.join(directory, 'female'), { recursive: true });
    writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({
        words: { cat: { female: `female/${entry}` } }
    }));
    return path.join(directory, 'female', entry);
}

function writeAudioIndex(audioDir, directories) {
    writeFileSync(path.join(audioDir, 'index.json'), JSON.stringify({ schema: 1, directories }));
}

test('audio audit accepts a non-empty referenced recording', (t) => {
    const audioDir = createAudioFixture();
    t.after(() => rmSync(audioDir, { recursive: true, force: true }));
    const recording = writeManifest(audioDir, 'cat.mp3');
    writeFileSync(recording, Buffer.from('id3-audio-fixture'));

    const result = auditAudioDirectory(audioDir);
    assert.deepEqual(result.errors, []);
    assert.equal(result.summary.manifests, 1);
    assert.equal(result.summary.references, 1);
});

test('audio audit fails when a referenced recording is missing', (t) => {
    const audioDir = createAudioFixture();
    t.after(() => rmSync(audioDir, { recursive: true, force: true }));
    writeManifest(audioDir, 'missing.mp3');

    const result = auditAudioDirectory(audioDir);
    assert.equal(result.summary.missing, 1);
    assert.match(result.errors[0], /missing/);
});

test('audio audit fails on an empty recording', (t) => {
    const audioDir = createAudioFixture();
    t.after(() => rmSync(audioDir, { recursive: true, force: true }));
    const recording = writeManifest(audioDir, 'empty.mp3');
    writeFileSync(recording, Buffer.alloc(0));

    const result = auditAudioDirectory(audioDir);
    assert.equal(result.summary.empty, 1);
    assert.match(result.errors[0], /empty/);
});

test('audio audit fails when an expected manifest directory is missing', (t) => {
    const audioDir = createAudioFixture();
    t.after(() => rmSync(audioDir, { recursive: true, force: true }));
    const recording = writeManifest(audioDir, 'cat.mp3');
    writeFileSync(recording, Buffer.from('id3-audio-fixture'));
    writeAudioIndex(audioDir, ['sample', 'missing-dir']);

    const result = auditAudioDirectory(audioDir, {
        expectedDirectories: ['sample', 'missing-dir']
    });
    assert.ok(result.errors.some((error) => error.includes('missing-dir/manifest.json')));
});

test('audio audit fails on an undeclared manifest directory', (t) => {
    const audioDir = createAudioFixture();
    t.after(() => rmSync(audioDir, { recursive: true, force: true }));
    const recording = writeManifest(audioDir, 'cat.mp3');
    writeFileSync(recording, Buffer.from('id3-audio-fixture'));
    writeAudioIndex(audioDir, ['sample']);

    const result = auditAudioDirectory(audioDir, {
        expectedDirectories: ['sample']
    });
    writeManifest(audioDir, 'extra.mp3', 'extra');
    const resultWithExtra = auditAudioDirectory(audioDir, {
        expectedDirectories: ['sample']
    });
    assert.deepEqual(result.errors, []);
    assert.ok(resultWithExtra.errors.some((error) => error.includes('undeclared audio manifest: extra/manifest.json')));
});

test('audio audit tracked mode reports recordings not present in git index', (t) => {
    const audioDir = createAudioFixture();
    t.after(() => rmSync(audioDir, { recursive: true, force: true }));
    const recording = writeManifest(audioDir, 'cat.mp3');
    writeFileSync(recording, Buffer.from('id3-audio-fixture'));
    writeAudioIndex(audioDir, ['sample']);

    const trackedSet = new Set([
        'assets/audio/index.json',
        'assets/audio/sample/manifest.json'
    ]);
    const result = auditAudioDirectory(audioDir, {
        expectedDirectories: ['sample'],
        trackedSet
    });
    assert.equal(result.summary.untracked, 1);
    assert.ok(result.errors.some((error) => error.includes('not tracked by git')));
});

function writeSmokeFixture(root, entries = ['cat.mp3']) {
    mkdirSync(path.join(root, 'data', 'zh'), { recursive: true });
    mkdirSync(path.join(root, 'assets', 'audio', 'sample', 'female'), { recursive: true });
    writeFileSync(path.join(root, 'index.html'), '<!doctype html><div id="welcome-screen"></div>');
    writeFileSync(path.join(root, 'data', 'manifest.json'), JSON.stringify({
        languages: { zh: { topics: { t: { levels: [{ file: 'zh/t.json' }] } } } }
    }));
    writeFileSync(path.join(root, 'data', 'zh', 't.json'), JSON.stringify({ items: [] }));
    writeFileSync(path.join(root, 'assets', 'audio', 'index.json'), JSON.stringify({
        schema: 1,
        directories: ['sample']
    }));
    const words = {};
    for (const [index, entry] of entries.entries()) {
        words[`word-${index}`] = { female: `female/${entry}` };
        writeFileSync(path.join(root, 'assets', 'audio', 'sample', 'female', entry), Buffer.from('id3-audio-fixture'));
    }
    writeFileSync(path.join(root, 'assets', 'audio', 'sample', 'manifest.json'), JSON.stringify({ words }));
}

test('release smoke follows the built audio index instead of the local worktree', (t) => {
    const fixtureRoot = mkdtempSync(path.join(tmpdir(), 'magicclick-smoke-'));
    t.after(() => rmSync(fixtureRoot, { recursive: true, force: true }));
    writeSmokeFixture(fixtureRoot);

    const passed = spawnSync(process.execPath, ['scripts/release-smoke.mjs', '--root', fixtureRoot], {
        cwd: ROOT,
        encoding: 'utf8'
    });
    assert.equal(passed.status, 0, passed.stderr || passed.stdout);
    assert.match(passed.stdout, /Release smoke passed/);
    assert.match(passed.stdout, /"audioManifests": 1/);

    rmSync(path.join(fixtureRoot, 'assets', 'audio', 'sample', 'manifest.json'));
    const failed = spawnSync(process.execPath, ['scripts/release-smoke.mjs', '--root', fixtureRoot], {
        cwd: ROOT,
        encoding: 'utf8'
    });
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /audio manifest sample|audio sample sample/);
});

test('release smoke samples first, middle and last audio references', (t) => {
    const fixtureRoot = mkdtempSync(path.join(tmpdir(), 'magicclick-smoke-samples-'));
    t.after(() => rmSync(fixtureRoot, { recursive: true, force: true }));
    writeSmokeFixture(fixtureRoot, ['a.mp3', 'b.mp3', 'c.mp3']);

    const passed = spawnSync(process.execPath, ['scripts/release-smoke.mjs', '--root', fixtureRoot], {
        cwd: ROOT,
        encoding: 'utf8'
    });
    assert.equal(passed.status, 0, passed.stderr || passed.stdout);
    assert.match(passed.stdout, /"audioSamples": 3/);
});

test('release smoke online mode fails when the audio index is missing', async (t) => {
    const fixtureRoot = mkdtempSync(path.join(tmpdir(), 'magicclick-smoke-online-'));
    t.after(() => rmSync(fixtureRoot, { recursive: true, force: true }));
    writeSmokeFixture(fixtureRoot);
    rmSync(path.join(fixtureRoot, 'assets', 'audio', 'index.json'));

    const server = http.createServer((request, response) => {
        const relative = decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/^\/+/, '') || 'index.html';
        const filePath = path.resolve(fixtureRoot, relative);
        if (!filePath.startsWith(`${path.resolve(fixtureRoot)}${path.sep}`)) {
            response.writeHead(403).end('Forbidden');
            return;
        }
        try {
            const body = readFileSync(filePath);
            response.writeHead(200, { 'Content-Type': 'application/octet-stream' });
            response.end(body);
        } catch {
            response.writeHead(404).end('Not found');
        }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const { port } = server.address();

    const result = await new Promise((resolve) => {
        const child = spawn(process.execPath, ['scripts/release-smoke.mjs', '--url', `http://127.0.0.1:${port}/`], {
            cwd: ROOT,
            encoding: 'utf8'
        });
        let stderr = '';
        child.stderr.on('data', (chunk) => { stderr += chunk; });
        child.on('close', (code) => resolve({ code, stderr }));
    });

    assert.notEqual(result.code, 0);
    assert.match(result.stderr, /audio index: HTTP 404/);
});

test('prepare-e2e-audio copies manifest references and fails on missing expected manifests', (t) => {
    const fixtureRoot = mkdtempSync(path.join(tmpdir(), 'magicclick-prepare-'));
    t.after(() => rmSync(fixtureRoot, { recursive: true, force: true }));
    const src = path.join(fixtureRoot, 'src');
    const out = path.join(fixtureRoot, 'out');
    mkdirSync(path.join(src, 'sample', 'female'), { recursive: true });
    writeFileSync(path.join(src, 'index.json'), JSON.stringify({ schema: 1, directories: ['sample'] }));
    writeFileSync(path.join(src, 'sample', 'manifest.json'), JSON.stringify({
        words: { cat: { female: 'female/cat.mp3' } }
    }));
    writeFileSync(path.join(src, 'sample', 'female', 'cat.mp3'), Buffer.from('id3-audio-fixture'));

    const passed = spawnSync(process.execPath, [
        'scripts/prepare-e2e-audio.mjs', '--src', src, '--out', out
    ], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(passed.status, 0, passed.stderr || passed.stdout);
    assert.equal(existsSync(path.join(out, 'index.json')), true);
    assert.equal(existsSync(path.join(out, 'sample', 'manifest.json')), true);
    assert.equal(readFileSync(path.join(out, 'sample', 'female', 'cat.mp3'), 'utf8'), 'id3-audio-fixture');

    rmSync(path.join(src, 'sample', 'manifest.json'));
    const failed = spawnSync(process.execPath, [
        'scripts/prepare-e2e-audio.mjs', '--src', src, '--out', out
    ], { cwd: ROOT, encoding: 'utf8' });
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /缺少预期音频清单/);
});
