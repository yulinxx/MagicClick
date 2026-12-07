// ====== settings-schema.js — 设置项唯一描述 ======
// 纯数据 + 文案换算，不碰 DOM / state / audio。
// 主菜单设置面板与游戏内暂停面板都从这里渲染，避免两份 HTML 与两套绑定逻辑。

(function () {
    'use strict';

    App.register('settingsSchema', function (exports) {
        const RANGES = {
            itemCount: { min: 1, max: 20 },
            speedLevel: { min: 1, max: 5 },
            fontScaleValue: { min: 6, max: 14 },
            emojiScaleValue: { min: 8, max: 30 }
        };

        const SCALE_LABELS = ['极小', '小', '中', '大', '很大', '巨大'];
        const SPEED_LABELS = ['很慢', '慢', '中', '快', '很快'];

        /** 数值 → 统一档位文案；主面板与暂停面板共用，避免同一数值显示不同档位 */
        function getLabel(key, value) {
            const v = Number(value);
            if (!isFinite(v)) return String(value);
            if (key === 'speedLevel') {
                return SPEED_LABELS[Math.max(0, Math.min(4, Math.round(v) - 1))];
            }
            const range = RANGES[key];
            if (!range) return String(value);
            if (key === 'itemCount') return String(v);
            const idx = Math.max(0, Math.min(5,
                Math.round((v - range.min) / (range.max - range.min) * 5)));
            return SCALE_LABELS[idx];
        }

        const GROUPS = [
            {
                id: 'rhythm',
                title: '🎮 游戏节奏',
                gridClass: 'settings-sliders',
                fields: [
                    {
                        control: 'slider', key: 'itemCount', id: 'count-slider', valueId: 'count-value',
                        label: '飞行物数量', pinyin: 'Fēixíngwù Shùliàng'
                    },
                    {
                        control: 'slider', key: 'speedLevel', id: 'speed-slider', valueId: 'speed-value',
                        label: '飞行速度', pinyin: 'Fēixíng Sùdù'
                    },
                    {
                        control: 'slider', key: 'fontScaleValue', id: 'font-slider', valueId: 'font-value',
                        label: '文字大小', pinyin: 'Wénzì Dàxiǎo', applyScales: true
                    },
                    {
                        control: 'slider', key: 'emojiScaleValue', id: 'emoji-slider', valueId: 'emoji-value',
                        label: '飞行物大小', pinyin: 'Fēixíngwù Dàxiǎo', applyScales: true
                    }
                ]
            },
            {
                id: 'voice',
                title: '🔊 声音',
                gridClass: 'settings-voices',
                note: '英语单词、数字星期月份和日常口语优先播放本地发音；字母、中文及其它内容使用设备 / 浏览器语音。选项少时，可在系统设置中安装更多语音包后刷新。',
                fields: [
                    {
                        control: 'voice', key: 'voiceZhName', id: 'voice-select', testId: 'voice-test-btn',
                        label: '🔊 中文声音', pinyin: 'Zhōngwén Shēngyīn', lang: 'zh', previewLang: 'zh-CN'
                    },
                    {
                        control: 'voice', key: 'voiceEnName', id: 'voice-en-select', testId: 'voice-en-test-btn',
                        label: '🔊 英文声音', pinyin: 'Yīngwén Shēngyīn', lang: 'en', previewLang: 'en-US'
                    },
                    {
                        control: 'toggle', uiFlag: 'voiceShowAll', id: 'voice-show-all',
                        label: '显示全部系统音色', pinyin: 'Quánbù Yīnsè', full: true,
                        className: 'voice-all-row',
                        title: '默认只显示推荐音色；展开后可选择设备安装的全部音色'
                    }
                ]
            },
            {
                id: 'learning',
                title: '📚 学习辅助',
                gridClass: 'settings-learning',
                fields: [
                    {
                        control: 'toggle', key: 'showHintAlways', id: 'hint-toggle',
                        label: '📖 题面常显', pinyin: 'Tímiàn Chángxiǎn', after: 'refresh-target',
                        title: '开启后，高等级题目也会一直显示文字，方便看读学习或听障儿童'
                    },
                    {
                        control: 'select', key: 'playVariant', id: 'variant-select',
                        label: '🎲 玩法', pinyin: 'Wánfǎ',
                        title: '每局随机一种玩法；也可锁定为某一种。数学与拼句主题使用各自专用玩法',
                        options: [
                            { value: 'random', label: '🎲 每局随机' },
                            { value: 'find', label: '🔍 经典找一找' },
                            { value: 'memory', label: '🧠 记忆翻翻' },
                            { value: 'odd', label: '👀 火眼金睛' },
                            { value: 'rush', label: '⚡ 限时冲刺' },
                            { value: 'off', label: '🚫 仅经典玩法' }
                        ]
                    },
                    {
                        control: 'toggle', key: 'showWordZh', id: 'word-zh-toggle',
                        label: '🈯 单词显示中文', pinyin: 'Dāncí Xiǎnshì Zhōngwén', after: 'refresh-labels',
                        title: '学单词时，在泡泡里显示对应的中文释义'
                    },
                    {
                        control: 'toggle', key: 'showPinyin', id: 'pinyin-toggle',
                        label: '🔤 显示拼音', pinyin: 'Xiǎnshì Pīnyīn', after: 'refresh-labels',
                        title: '中文词条泡泡上是否显示拼音注音'
                    }
                ]
            }
        ];

        exports.RANGES = RANGES;
        exports.getLabel = getLabel;
        exports.GROUPS = GROUPS;
    });
})();
