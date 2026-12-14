import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { auditAudioDirectory } from '../scripts/check-audio.cjs';

function createAudioFixture() {
    return mkdtempSync(path.join(tmpdir(), 'magicclick-audio-check-'));
}

function writeManifest(audioDir, entry) {
    const directory = path.join(audioDir, 'sample');
    mkdirSync(path.join(directory, 'female'), { recursive: true });
    writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({
        words: { cat: { female: `female/${entry}` } }
    }));
    return path.join(directory, 'female', entry);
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
