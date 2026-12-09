#!/usr/bin/env node
// 生成英语「对话」分级数据：data/en/dialogues_L01.json ~ L11.json
// 并更新 data/manifest.json 中的 en/dialogues 主题。
// 用法：node scripts/gen-dialogues.cjs

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'data');
const MANIFEST = path.join(DATA, 'manifest.json');
const source = require('./sources/en-dialogues.cjs');

const SPEAKERS = ['A', 'B'];

function buildScene(scene, level) {
    const turns = (scene.turns || []).map((turn, index) => {
        if (!Array.isArray(turn) || turn.length < 3) {
            throw new Error(`${scene.id}: 第 ${index + 1} 句格式应为 [speaker, text, zh]`);
        }
        const [speaker, text, zh] = turn;
        if (!SPEAKERS.includes(speaker)) {
            throw new Error(`${scene.id}: 说话人必须是 A 或 B，收到 ${speaker}`);
        }
        const expected = index % 2 === 0 ? 'A' : 'B';
        if (speaker !== expected) {
            throw new Error(`${scene.id}: 第 ${index + 1} 句应为 ${expected}，收到 ${speaker}`);
        }
        if (!String(text || '').trim() || !String(zh || '').trim()) {
            throw new Error(`${scene.id}: 第 ${index + 1} 句缺少英文或中文`);
        }
        return { speaker, text: String(text).trim(), zh: String(zh).trim() };
    });
    if (!turns.length || turns.length % 2 !== 0) {
        throw new Error(`${scene.id}: 对话必须是 A/B 成对出现，当前 ${turns.length} 句`);
    }
    return {
        id: scene.id,
        text: scene.title,
        scene: scene.title,
        emoji: scene.emoji || '💬',
        level,
        turns
    };
}

function main() {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    const en = manifest.languages && manifest.languages.en;
    if (!en || !en.topics) throw new Error('data/manifest.json 缺少 languages.en.topics');

    const levels = [];
    let totalItems = 0;

    source.levels.forEach((level, index) => {
        const n = Number(level.level) || index + 1;
        const items = (level.scenes || []).map(scene => buildScene(scene, n));
        const titleSet = new Set();
        items.forEach(item => {
            if (titleSet.has(item.text)) {
                throw new Error(`L${n} 场景标题重复：${item.text}`);
            }
            titleSet.add(item.text);
        });

        const file = `en/dialogues_L${String(n).padStart(2, '0')}.json`;
        const payload = {
            schema: 'dialogue-v1',
            language: 'en',
            topic: 'dialogues',
            level: n,
            label: level.label || `英语对话 · L${n}`,
            playType: 'dialogue',
            playMode: 'dialogue',
            items
        };
        const full = path.join(DATA, file);
        fs.writeFileSync(full, JSON.stringify(payload, null, 2) + '\n', 'utf8');
        totalItems += items.length;
        levels.push({
            level: n,
            file,
            count: items.length,
            anchor: level.anchor || `L${n}`,
            name: level.anchor || `L${n}`,
            grade: level.anchor || `L${n}`
        });
        console.log(`  en/dialogues L${n}: ${items.length} 幕 / ${items.reduce((a, b) => a + b.turns.length, 0)} 句`);
    });

    en.topics.dialogues = {
        id: 'en-dialogues',
        label: source.topic.label,
        icon: source.topic.icon,
        emoji: source.topic.emoji,
        playType: 'dialogue',
        playMode: 'dialogue',
        totalItems,
        totalLevels: levels.length,
        levels
    };
    manifest.generatedAt = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    console.log(`\n✅ en/dialogues: ${totalItems} 幕，${levels.length} 个级数`);
}

main();
