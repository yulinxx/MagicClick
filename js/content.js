// ====== content.js — v2.0/P0 内容注册表 ======
// 集中管理学科 / 类别 / 关卡 / 话题的内容，为后续动态化（CMS API / JSON）做准备
// P0：硬编码 Subjects + LEVELS（config）+ TOPICS（data.js）
// P3：可切换为从后端 /api/content 动态加载

(function () {
    'use strict';

    App.register('content', function (exports, App) {
        const config = App.get('config');

        /** 学科列表（P0 硬编码；未来可从后端加载） */
        function getSubjects() {
            return [
                {
                    id: 'language',
                    name: '语言',
                    icon: '🗣️',
                    categories: [
                        { id: 'en-alphabet', name: '字母', icon: '🔤', kind: 'alphabet' },
                        { id: 'en-words',   name: '单词', icon: '📖', kind: 'word' },
                        { id: 'zh-idioms',  name: '成语', icon: '🎋', kind: 'idiom' },
                        { id: 'zh-phrases', name: '词句', icon: '💝', kind: 'phrase' }
                    ]
                },
                {
                    id: 'math',
                    name: '数学',
                    icon: '🔢',
                    categories: [
                        { id: 'zh-math', name: '数学闯关', icon: '🧮', kind: 'math' }
                    ]
                },
                { id: 'physics',  name: '物理', icon: '⚛️', categories: [] },
                { id: 'chemistry', name: '化学', icon: '🧪', categories: [] }
            ];
        }

        /** 某学科下的类别列表 */
        function getCategories(subjectId) {
            const subs = getSubjects();
            const sub = subs.find(s => s.id === subjectId);
            return sub ? sub.categories : [];
        }

        /** 按 subjectId + categoryId 取关卡 */
        function getLevels(subjectId, categoryId) {
            const all = config.LEVELS || [];
            return all.filter(l => l.subjectId === subjectId && l.categoryId === categoryId);
        }

        /** 按 levelId 取关卡 */
        function getLevel(levelId) {
            const all = config.LEVELS || [];
            return all.find(l => l.levelId === levelId) || null;
        }

        // ====== 内容仓库：window.DataLoader 的唯一入口 ======
        // 其它模块一律通过这里取数据，不再直接触碰全局 DataLoader（依赖倒置）。
        // DataLoader 只在 data-loader.js 内实现；此处是唯一的适配层。
        const repository = {
            /** 初始化 manifest（幂等） */
            init() {
                const dl = window.DataLoader;
                if (!dl || typeof dl.init !== 'function') return Promise.resolve(null);
                return Promise.resolve(dl.init()).catch((e) => {
                    console.warn('[content] manifest 加载失败', e);
                    return null;
                });
            },
            /** manifest 主题清单；manifest 不可用时返回 null（与“清单为空”区分） */
            manifestTopics(lang) {
                const dl = window.DataLoader;
                if (!dl || typeof dl.listTopics !== 'function') return null;
                try { return dl.listTopics(lang) || []; } catch (e) { return null; }
            },
            /** 主题清单：manifest 优先，manifest 不可用时回退种子 data.js */
            topics(lang) {
                const list = repository.manifestTopics(lang);
                if (list) return list;
                return ((window.topicsByLanguage || {})[lang] || []).slice();
            },
            /** manifest 主题元信息（级数、玩法标记等） */
            topicMeta(lang, key) {
                const dl = window.DataLoader;
                if (!dl || typeof dl.getTopicMeta !== 'function') return null;
                try { return dl.getTopicMeta(lang, key); } catch (e) { return null; }
            },
            /** 加载某一级内容 */
            level(lang, key, n) {
                const dl = window.DataLoader;
                if (!dl || typeof dl.loadLevel !== 'function') return Promise.resolve(null);
                return dl.loadLevel(lang, key, n);
            },
            /** 合并 1~N 级（随机档） */
            range(lang, key, from, to) {
                const dl = window.DataLoader;
                if (!dl || typeof dl.loadRange !== 'function') return Promise.resolve([]);
                return dl.loadRange(lang, key, from, to);
            },
            /**
             * 菜单主题：manifest 为准，种子 data.js 补 items。
             * manifest 缺失时整份回退到种子。
             */
            menuTopics(lang) {
                const seed = ((window.topicsByLanguage || {})[lang] || []).slice();
                const list = repository.manifestTopics(lang);
                if (!list || !list.length) return seed;
                return list.map((t) => {
                    const s = seed.find((x) => x.id === (t.id || `${lang}-${t.key}`)) || {};
                    return {
                        ...s, ...t,
                        id: t.id || s.id || `${lang}-${t.key}`,
                        key: t.key,
                        lang: t.lang || lang,
                        name: t.label || s.name || t.key,
                        icon: t.icon || s.icon || '',
                        emoji: t.emoji || s.emoji || '',
                        type: t.playType || s.type,
                        items: s.items || []
                    };
                });
            },
            /** 旧 config 关卡表 */
            levels(categoryId) { return (config.LEVELS || []).filter(l => l.categoryId === categoryId); }
        };
        exports.repository = repository;
        exports.getTopics = (lang) => repository.topics(lang);
        exports.getLevelsFor = (categoryId) => repository.levels(categoryId);
        exports.loadLevel = (lang, key, n) => repository.level(lang, key, n);

        /** 话题池：走 repository；P3 换成 API */
        function getTopicPool(levelId) {
            const topicsByLang = {};
            for (const lang of ['zh','en']) topicsByLang[lang] = repository.topics(lang);
            if (!Object.keys(topicsByLang).length) { const t=window.topicsByLanguage||{}; for(const k of Object.keys(t)) topicsByLang[k]=t[k]; }
            const out = [];
            Object.keys(topicsByLang).forEach(lang => {
                (topicsByLang[lang] || []).forEach(t => {
                    const catId = t.id; // 'en-alphabet' | 'zh-idioms' | ...
                    if (levelId && typeof levelId === 'string') {
                        // levelId 形如 'en-alphabet-lv1' → 前缀 'en-alphabet'
                        const prefix = levelId.split('-lv')[0];
                        if (catId === prefix) out.push(t);
                    } else {
                        out.push(t);
                    }
                });
            });
            return out;
        }

        /** 一次性取齐一个关卡的内容 */
        function getContentForLevel(levelId) {
            return {
                level: getLevel(levelId),
                topics: getTopicPool(levelId)
            };
        }

        exports.getSubjects = getSubjects;
        exports.getCategories = getCategories;
        exports.getLevels = getLevels;
        exports.getLevel = getLevel;
        exports.getTopicPool = getTopicPool;
        exports.getContentForLevel = getContentForLevel;

        // 兼容旧全局
        window.content = exports;

    });
})();
