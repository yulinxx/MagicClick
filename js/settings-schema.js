// ====== settings-schema.js — 设置项唯一描述 ======
// 纯数据 + 文案换算，不碰 DOM / state / audio。
// 主菜单设置面板与游戏内暂停面板都从这里渲染，避免两份 HTML 与两套绑定逻辑。

(function () {
    'use strict';

    App.register('settingsSchema', function (exports, App) {
        const RANGES = {
            itemCount: { min: 1, max: 20 },
            speedLevel: { min: 1, max: 5 },
            fontScaleValue: { min: 6, max: 14 },
            emojiScaleValue: { min: 8, max: 30 },
            hintEffectDelayMs: { min: 500, max: 5000 }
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
            if (key === 'hintEffectDelayMs') return `${(v / 1000).toFixed(1)} 秒`;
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
                id: 'learning',
                title: '📚 学习辅助',
                gridClass: 'settings-learning',
                fields: [
                    {
                        control: 'toggle', key: 'showHintAlways', id: 'hint-toggle',
                        label: '📖 题面常显', pinyin: 'Tímiàn Chángxiǎn', after: 'refresh-target',
                        title: '开启后，高等级题目也会一直显示文字，方便看读学习或听障儿童；开启时不自动淡化'
                    },
                    {
                        control: 'select', key: 'hintEffect', id: 'hint-effect-select',
                        label: '🌫️ 提示淡化', pinyin: 'Tíshì Xiāoshī', after: 'refresh-hint',
                        title: '只淡化提示文字；提示框、槽位和重听按钮保留。每级可在级数里覆盖',
                        options: [
                            { value: 'off', label: '📌 不自动淡化' },
                            { value: 'hide-text', label: '✨ 1.5 秒只消失文字' },
                            { value: 'translucent', label: '🌫️ 1.5 秒变半透明' }
                        ]
                    },
                    {
                        control: 'slider', key: 'hintEffectDelayMs', id: 'hint-effect-delay',
                        valueId: 'hint-effect-delay-value', label: '淡化等待', pinyin: 'Xiāoshī Děngdài', after: 'refresh-hint',
                        title: '默认 1.5 秒；仅在选择自动淡化时生效'
                    },
                    {
                        control: 'select', key: 'playVariant', id: 'variant-select',
                        label: '🎲 玩法', pinyin: 'Wánfǎ',
                        title: '每局随机一种玩法；也可锁定为某一种。数学与拼句主题使用各自专用玩法',
                        options: [
                            { value: 'random', label: '🎲 每局随机' },
                            { value: 'find', label: '🔍 经典找一找' },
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
                    },
                    {
                        control: 'select', key: 'speakGender', id: 'gender-select',
                        label: '🔊 发音音色', pinyin: 'Fāyīn Yīnsè',
                        title: '学字母、学拼音用的是内置录音，分女声和男声两套；切换后下一次朗读即生效',
                        options: [
                            { value: 'female', label: '👩 女声' },
                            { value: 'male', label: '👨 男声' }
                        ]
                    },
                    {
                        control: 'select', key: 'skinChoice', id: 'skin-select',
                        label: '🎨 场景皮肤', pinyin: 'Chǎngjǐng Pífū',
                        title: '锁定一款场景，或每局随机。水墨 / 霓虹 / 折纸会连选项卡片和运动轨迹一起换掉',
                        // 选项来自 js/skins/*.js 的注册表，新增皮肤无需改这里
                        options: function () {
                            const skins = (App.get('config') && App.get('config').SKINS) || [];
                            const access = App.get('access');
                            const allowed = access ? access.filterAllowed(skins) : skins;
                            return [{ value: 'random', label: '🎲 每局随机' }]
                                .concat(allowed.map(s => ({ value: s.id, label: s.name || s.id })));
                        },
                        after: 'apply-skin', full: true
                    }
                ]
            }
        ];

        exports.RANGES = RANGES;
        exports.getLabel = getLabel;
        exports.GROUPS = GROUPS;
    });
})();
