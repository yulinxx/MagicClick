// @ts-check
// ====== settings-schema.js — 设置项唯一描述 ======
// 纯数据 + 文案换算，不碰 DOM / state / audio。
// 主菜单设置面板与游戏内暂停面板都从这里渲染，避免两份 HTML 与两套绑定逻辑。

(function () {
    'use strict';

    App.register('settingsSchema', /** @param {any} exports */ function (exports) {
        const RANGES = /** @type {Record<string, {min:number,max:number}>} */ ({
            itemCount: { min: 1, max: 20 },
            speedLevel: { min: 1, max: 5 },
            fontScaleValue: { min: 6, max: 14 }
        });

        const SCALE_LABELS = ['极小', '小', '中', '大', '很大', '巨大'];
        const SPEED_LABELS = ['很慢', '慢', '中', '快', '很快'];

        /**
         * 数值 → 统一档位文案；主面板与暂停面板共用，避免同一数值显示不同档位
         * @param {string} key
         * @param {unknown} value
         */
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

        // 设置页保留 8 项：3 个滑块 + 5 个开关（含英语对话中文开关）。
        // 提示淡化 / 玩法 / 场景皮肤 / 泡泡大小不再露给用户，底层仍按默认值运行。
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
                        control: 'toggle', key: 'showWordZh', id: 'word-zh-toggle',
                        label: '🈯 单词显示中文', pinyin: 'Dāncí Xiǎnshì Zhōngwén', after: 'refresh-labels',
                        title: '学单词时，在泡泡里显示对应的中文释义'
                    },
                    {
                        control: 'toggle', key: 'showDialogueZh', id: 'dialogue-zh-toggle',
                        label: '💬 对话显示中文', pinyin: 'Duìhuà Xiǎnshì Zhōngwén', after: 'refresh-dialogue',
                        title: '英语小剧场里，在气泡和回应卡上显示中文释义；关闭后纯英文，鼓励先听懂'
                    },
                    {
                        control: 'toggle', key: 'showPinyin', id: 'pinyin-toggle',
                        label: '🔤 显示拼音', pinyin: 'Xiǎnshì Pīnyīn', after: 'refresh-labels',
                        title: '中文词条泡泡上是否显示拼音注音'
                    },
                    {
                        // 原「中文菜单底部」浮条迁入设置页，主面板与暂停面板共用同一项
                        control: 'toggle', key: 'tradMode', id: 'trad-toggle',
                        label: '✍️ 中文简繁', pinyin: 'Zhōngwén Jiǎn Fán',
                        stateLabels: { on: '繁体', off: '简体' },
                        title: '中文题目显示简体还是繁体；切换后从下一题开始生效'
                    }
                ]
            }
        ];

        exports.RANGES = RANGES;
        exports.getLabel = getLabel;
        exports.GROUPS = GROUPS;
    });
})();
