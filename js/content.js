// ====== content.js — v2.0/P0 内容注册表 ======
// 集中管理学科 / 类别 / 关卡 / 话题的内容，为后续动态化（CMS API / JSON）做准备
// P0：硬编码 Subjects + LEVELS（config）+ TOPICS（data.js）
// P3：可切换为从后端 /api/content 动态加载

(function () {
    'use strict';

    App.register('content', function (exports, _App) {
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
                try { return dl.listTopics(lang) || []; } catch (_e) { return null; }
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
                try { return dl.getTopicMeta(lang, key); } catch (_e) { return null; }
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
            }
        };
        exports.repository = repository;

    });
})();
