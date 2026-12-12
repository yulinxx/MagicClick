// ============================================================
// DataLoader —— 主题 × 等级 数据加载器
//
// 设计原则：
//   1. manifest.json 是唯一索引，UI 渲染主题菜单时只读 manifest
//   2. 等级数据按需 fetch，避免首屏加载全部数据
//   3. file:// 协议下 fetch 可能失败，此时 fallback 到 data.js 内置种子数据
//   4. 加载后的数据结构与原 data.js 保持一致（items[] 直接喂游戏引擎）
//
// 用法：
//   await DataLoader.init();
//   const topics = DataLoader.listTopics('zh');
//   const levels = DataLoader.listLevels('zh', 'chars');
//   const lv3 = await DataLoader.loadLevel('zh', 'chars', 3);
// ============================================================

const DataLoader = (() => {
    let manifest = null;
    let initPromise = null;
    // 缓存已加载的等级数据，避免重复 fetch
    const cache = new Map(); // key: 'lang/topic/level' => data
    // 年级累计词池：同一个文件被多个 level 共用，只下载并解析一次（key: file）
    const fileCache = new Map();

    // 数据文件统一放在 data/ 下；manifest 里的 file 形如 zh/chars_L01.json
    const DATA_BASE = 'data/';

    function fetchDataFile(file) {
        if (!fileCache.has(file)) {
            const p = fetch(DATA_BASE + file, { cache: 'no-cache' })
                .then(res => {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.json();
                });
            p.catch(() => fileCache.delete(file));
            fileCache.set(file, p);
        }
        return fileCache.get(file);
    }

    const FALLBACK = window.topicsByLanguage || {};

    // 主题 key（manifest）→ canonical id（与 js/config.js categoryId / data.js id 一致）
    function canonicalId(lang, key) { return `${lang}-${key}`; }
    function keyAliases(lang, key) {
        const id = canonicalId(lang, key);
        return [key, id];
    }

    // file:// 协议检测（此时 fetch 本地文件会 CORS 失败）
    const isLocalFile = () => window.location.protocol === 'file:';

    async function init() {
        if (manifest) return manifest;
        if (initPromise) return initPromise;
        initPromise = (async () => {
            try {
                const res = await fetch('data/manifest.json', { cache: 'no-cache' });
                if (!res.ok) throw new Error('HTTP ' + res.status);
                manifest = await res.json();
            } catch (err) {
                // file:// 或网络失败：构造极简 manifest 从 data.js fallback
                console.warn('[DataLoader] manifest 加载失败，使用 fallback:', err.message);
                manifest = buildFallbackManifest();
            }
            return manifest;
        })();
        return initPromise;
    }

    function buildFallbackManifest() {
        // 从 data.js 已有常量反推 manifest（只有 L1，作为兜底）
        const topics = {};
        for (const [lang, arr] of Object.entries(FALLBACK)) {
            topics[lang] = {};
            for (const t of arr) {
                topics[lang][t.id] = {
                    label: t.name,
                    icon: t.icon,
                    emoji: t.emoji,
                    playType: t.type,
                    totalItems: t.items ? t.items.length : 0,
                    totalLevels: 1,
                    hiddenInMenu: !!t.hiddenInMenu,
                    levels: [{ level: 1, file: `fallback:${lang}/${t.id}`, count: t.items ? t.items.length : 0, anchor: 'fallback' }]
                };
            }
        }
        return { schema: 'manifest-v1', version: 0, languages: topics };
    }

    function listTopics(lang) {
        if (!manifest) throw new Error('DataLoader 未 init');
        const obj = manifest.languages[lang];
        if (!obj) return [];
        return Object.entries(obj.topics).map(([key, val]) => ({
            key,
            id: val.id || canonicalId(lang, key),
            lang,
            label: val.label,
            icon: val.icon,
            emoji: val.emoji,
            playType: val.playType,
            pairMode: val.pairMode,
            playMode: val.playMode,
            totalItems: val.totalItems,
            totalLevels: val.totalLevels,
            levels: val.levels || [],
            hiddenInMenu: !!val.hiddenInMenu
        }));
    }

    function resolveTopic(lang, topicKey) {
        const topics = manifest.languages[lang]?.topics || {};
        if (topics[topicKey]) return { key: topicKey, val: topics[topicKey] };
        const alias = keyAliases(lang, topicKey);
        for (const k of Object.keys(topics)) {
            if (alias.includes(k) || alias.includes(topics[k].id) || topics[k].id === topicKey) {
                return { key: k, val: topics[k] };
            }
        }
        return null;
    }
    function getTopicMeta(lang, topicKey) {
        if (!manifest) throw new Error('DataLoader 未 init');
        const r = resolveTopic(lang, topicKey);
        if (!r) return null;
        return { lang, key: r.key, id: r.val.id || canonicalId(lang, r.key), ...r.val };
    }

    async function loadLevel(lang, topicKey, level) {
        await init();
        const key = `${lang}/${topicKey}/${level}`;
        if (cache.has(key)) return cache.get(key);

        const resolved = resolveTopic(lang, topicKey);
        if (!resolved) return null;
        const topic = resolved.val;
        const realKey = resolved.key;
        const lvEntry = (topic.levels || []).find(l => l.level === level);

        // Fallback 模式（无该级 / 无 levels）
        if (!lvEntry) {
            return loadFromFallback(lang, realKey);
        }
        if (lvEntry.file && lvEntry.file.startsWith('fallback:')) {
            return loadFromFallback(lang, realKey);
        }

        try {
            const data = { ...(await fetchDataFile(lvEntry.file)) };   // data/ 前缀在 fetchDataFile 内拼接
            // 年级档位：同一份按难度排好序的词池，按 sliceTo 取「最简单累计到该年级」的前缀
            if (lvEntry.sliceTo && Array.isArray(data.items)) {
                if (data.items.length > lvEntry.sliceTo) data.items = data.items.slice(0, lvEntry.sliceTo);
                data.level = level;
                data.label = lvEntry.anchor || lvEntry.name || data.label;
            }
            cache.set(key, data);
            return data;
        } catch (err) {
            console.warn('[DataLoader] 等级加载失败，fallback:', lvEntry.file, err.message);
            const fb = loadFromFallback(lang, realKey);
            cache.set(key, fb);
            return fb;
        }
    }

    function loadFromFallback(lang, topicKey) {
        const arr = FALLBACK[lang] || [];
        const id = canonicalId(lang, topicKey);
        const found = arr.find(t =>
            t.id === topicKey || t.id === id ||
            (t.key && (t.key === topicKey || canonicalId(lang, t.key) === id))
        ) || arr.find(t => t.id && id && (t.id.includes(topicKey) || topicKey.includes(t.id)));
        if (!found) return null;
        return {
            schema: 'v1',
            language: lang,
            topic: topicKey,
            level: 1,
            label: `${found.name} · Fallback`,
            playType: found.type,
            ...(found.playMode ? { playMode: found.playMode } : {}),
            ...(found.mode ? { mode: found.mode } : {}),
            items: found.items || []
        };
    }

    // 加载 1~N 级合并（复习模式）
    async function loadRange(lang, topicKey, fromLevel, toLevel) {
        const chunks = [];
        const seen = new Set();
        for (let lv = fromLevel; lv <= toLevel; lv++) {
            const data = await loadLevel(lang, topicKey, lv);
            if (!data || !data.items) continue;
            // 年级档位是累计前缀，跨级合并会重复；按词条稳定键去重后再交给游戏
            for (const it of data.items) {
                const k = String(it.text || '') + '|' + String(it.left || '') + '|' + String(it.right || '');
                if (seen.has(k)) continue;
                seen.add(k);
                chunks.push(it);
            }
        }
        return chunks;
    }

    // 便捷：把某个语言下的所有主题全部 L1 合并（用于旧的 topicsByLanguage 接口兼容）
    async function loadAllL1(lang) {
        await init();
        const topics = listTopics(lang);
        const out = [];
        for (const t of topics) {
            const lv1 = await loadLevel(lang, t.key, 1);
            if (lv1) {
                out.push({
                    id: t.id || canonicalId(lang, t.key),
                    key: t.key,
                    lang,
                    name: t.label,
                    icon: t.icon,
                    emoji: t.emoji,
                    type: t.playType,
                    playMode: lv1.playMode,
                    mode: lv1.mode,
                    levelInfo: { totalLevels: t.totalLevels, currentLevel: 1 },
                    items: lv1.items
                });
            }
        }
        return out;
    }

    function clearCache() { cache.clear(); }

    return {
        init,
        listTopics,
        getTopicMeta,
        loadLevel,
        loadRange,
        loadAllL1,
        clearCache,
        _isLocalFile: isLocalFile,
        _manifest: () => manifest
    };
})();

window.DataLoader = DataLoader;

// 不再自动 init / 不再整体替换 window.topicsByLanguage。
// 启动由 js/main.js → App.init → DataLoader.init 完成；
// 菜单/关卡用 DataLoader.listTopics + manifest，内容用 loadLevel，种子 data.js 仅作 fallback。
