# 🎈 趣味学习乐园 FunnyType

> **一款为 8 岁以下儿童设计的网页互动识字/识词游戏。**
> 飞机/船/小动物等从屏幕右边飞向左边，小朋友听到发音后，点击对应的字母/汉字就能获得金币奖励！

🔗 **在线访问**：https://37m0kzfbmsowocgmgxk.traesite.cn

---

## ✨ 功能特色

### 🎮 核心玩法
- **持续飞行**：选好主题后，字母/汉字/词语从右边源源不断飞向左边，永不清屏
- **随机位置，永不重叠**：飞行物 Y 轴分散，14% 最小垂直间距
- **答错不换目标**：点错只触发💥爆炸+屏幕震动+自动重听，目标不变，小朋友继续练
- **答对换目标**：答对后 900ms 自动换下一个字母，累计答完 10 个不同目标即通关
- **90% 通过率**：默认 passRate=0.9，答对 90% 以上算过关
- **顺序点击模式**：学词语/单词时，词语被拆成单个字/字母，要按顺序依次点击

### 🗣️ 语音系统（Web Speech API）
- **两次朗读**：第一次稍快（rate×1.2），第二次慢速（rate×0.65），间隔 250ms
- **8 种声音角色可选**：

  | 角色 | pitch | rate | 风格 |
  |------|-------|------|------|
  | 👩‍🏫 老师·女声（默认） | 1.10 | 1.05 | 温柔教学 |
  | 👨‍🏫 老师·男声 | 0.90 | 1.05 | 稳重教学 |
  | 👩 妈妈 | 1.00 | 1.00 | 亲切自然 |
  | 👨 爸爸 | 0.90 | 0.95 | 沉稳磁性 |
  | 👧 小女孩 | 1.55 | 1.18 | 尖细奶声奶气 |
  | 👦 小男孩 | 1.45 | 1.18 | 清脆活泼 |
  | 👴 老爷爷 | 0.65 | 0.82 | 低沉缓慢 |
  | 👵 老奶奶 | 1.15 | 0.90 | 慈祥温暖 |

- **智能 voice 匹配**：按语言（zh/en）+ 名字关键词（Tingting/Meijia/Yunxi/Daniel…）推断性别
- **forceStopSpeaking 安全停止**：统一封装，避免浏览器吞 utterance
- **👆 修复了 cancel 后 speak 丢失、_speaking 标志卡死、voiceschanged 异步加载** 等常见问题

### 🎨 7 种场景皮肤（每关随机）
| 皮肤 | 飞行物 | 动画 |
|------|--------|------|
| ✈️ 天空 | 飞机、直升机 | 平稳左飞 |
| 🚢 海洋 | 轮船、鱼、海豚 | 鱼游 / 船摇晃 |
| 🐰 森林 | 兔子、熊、鹿、松鼠 | 蹦跳 / 走路摇摆 |
| 🚀 太空 | 火箭、飞碟、星球 | 起伏飞行 + 喷射✨ |
| 🍬 糖果 | 棒棒糖、甜甜圈、蛋糕 | 蹦跳 |
| 🐫 沙漠 | 骆驼、仙人掌、蜥蜴 | 走路摇摆 |
| ❄️ 雪地 | 雪人、企鹅、驯鹿 | 蹦跳 |

### 📱 响应式 + 触屏优化
- `touch-action: manipulation` 消除 300ms 延迟
- `-webkit-tap-highlight-color: transparent` 去除点击高亮
- `touchmove preventDefault` 防止手指滑动时页面乱滚
- 所有字号/clamp 函数自适应（手机/平板/桌面均可用）

### ⚙️ 可调节参数（实时生效 + 持久化）
| 参数 | 范围 | 默认 | 存储 key |
|------|------|------|----------|
| 🎯 飞行物数量 | 1 ~ 8 | 3 | `funnytype_count` |
| ⚡ 飞行速度 | 很慢/慢/中/快/很快 | 中 | `funnytype_speed` |
| 📏 文字大小 | 小 ~ 巨大 | 巨大 | `funnytype_font` |
| 🐰 飞行物大小 | 小 ~ 巨大 | 巨大 | `funnytype_emoji` |
| 🔊 声音角色 | 8 种 | 👩‍🏫 老师女声 | `funnytype_voice` |
| 🪙 金币 | 累积 | 本地 | `funnytype_coins` |

### 🎵 音效（Web Audio API）
- ✅ 答对：C5 → E5 → G5 上行三连音
- ❌ 答错：方波下行低音

### ⌨️ 键盘快捷键
| 键 | 功能 |
|----|------|
| `Space` | 暂停/继续 |
| `R` | 重听当前目标 |

### 📖 中文简繁体切换
- 语言菜单底部有开关按钮（仅中文主题显示）
- 切换后飞行物下方标签和目标大字自动切换

---

## 📚 学习内容一览

### 🇬🇧 English（2 个主题）

| 主题 | 数量 | 说明 |
|------|------|------|
| 🔤 学字母 | 26 个 | A–Z，每个字母配一个示例单词和 emoji（Apple🍎, Bear🐻…） |
| 📝 学单词 | 28 个 | 动物/水果/颜色/学校用品等简单词（Cat🐱, Apple🍎…） |

### 🇨🇳 中文（7 个主题）

| 主题 | 数量 | 说明 |
|------|------|------|
| 🔡 学拼音 | 27 个 | a o e i u ü + b p m f d t n l + zh ch sh r z c s |
| 🀄 学汉字 | 50 个 | 常用象形/会意字，含简体/繁体/拼音/英文释义（水💧, 火🔥, 爱❤️…） |
| 📖 学词语 | 40 个 | 叠词/家庭/动物/自然等（爸爸👨, 学校🏫, 月亮🌙…） |
| ↔️ 学反义词 | 20 对 | 大↔小, 上↔下, 冷↔热… |
| ✨ 学同义词 | 20 对 | 大↔巨, 好↔佳, 看↔望… |
| 🎋 学成语 | 24 个 | 画蛇添足, 守株待兔, 心想事成… |
| 💝 词句组合 | 24 条 | 太阳出来了☀️, 我爱妈妈❤️, 好好学习📚… |

---

## 🗂️ 项目文件结构

```
FunnyType/
├── index.html       # 页面结构（欢迎屏/语言菜单/游戏舞台/暂停/结束 overlay）
├── style.css        # 全部样式（全局变量/主题皮肤/动画/响应式）
├── data.js          # 学习数据（9 个主题 × 20–50 个 item）
├── game.js          # 游戏核心引擎（约 1270 行）
└── README.md        # 本文件
```

### 文件职责

| 文件 | 职责 |
|------|------|
| `index.html` | DOM 结构：4 个 `.screen`（welcome / language-menu / game-screen / settings-panel）+ 3 个 `.overlay`（pause-screen / end-screen / settings-panel） |
| `style.css` | 1099 行：`:root { --font-scale, --emoji-scale }` 统一缩放入口；7 个皮肤主题（`.skin-xxx`）；8 种运动动画（hop/walk/swim/fly/rocket/ship）；响应式 `@media (max-width: 600px)` |
| `data.js` | 367 行：9 个主题对象（`englishAlphabet`, `chineseChars`…）+ `topicsByLanguage = { en: [...], zh: [...] }` 分组 |
| `game.js` | 1276 行：游戏引擎，详见下方 |

---

## 🏗️ 核心引擎架构

### 状态机
```
welcome-screen → language-menu → game-screen ⇄ pause-screen
                                      ↓
                                 end-screen → startGame() 再次进入
```

### 持续飞行引擎（startContinuousSpawn）
```js
// setInterval 循环：
//   1. pickNonOverlappingY() → 在 10%~82% 范围随机找一个不重叠的 Y
//   2. 40% 概率 spawn 当前目标字母，60% 概率 spawn 干扰字母
//   3. spawnFlyingOneOnLane() 创建 .flying-item，left:100% 起点
//   4. animation: flyLeft linear forwards → translateX(0) → translateX(calc(-100vw-200px))
//   5. animationend 自动回收 DOM 元素
```

### 点对/点错处理
```
handleFlyingClick(element, item, displayText)
  ├─ displayText === targetText → handleCorrectContinuous()
  │     ├─ correctOnce++
  │     ├─ coins += 2 + Math.floor(streak/3)
  │     ├─ createCoinBurst() + showRewardPopup()
  │     └─ setTimeout(pickNewTarget, 900)
  └─ else → handleWrongContinuous()
        ├─ createExplosion() + shakeScreen()
        ├─ wrongAttempts++, streak = 0
        ├─ 目标提示面板 .shake 动画
        └─ setTimeout(replayTarget, 600)  // 自动重听！
```

### Voice 选择管线
```js
speakTwice(text, lang)
  ├─ VOICE_PROFILES[gameState.voiceProfile] → { id, label, pitch, rate, gender }
  ├─ pickVoice(lang, gender)
  │     ├─ loadVoices() → speechSynthesis.getVoices()
  │     ├─ 按 lang 前缀过滤 (zh-* / en-*)
  │     ├─ 名字关键词推断性别 (tingting→女, yunxi→男, david→男…)
  │     └─ 兜底：池内第一个
  ├─ u1(pitch×profile.pitch, rate×profile.rate×1.20) // 第一次稍快
  ├─ u2(pitch×profile.pitch, rate×profile.rate×0.65) // 第二次慢速
  └─ u1.onend → speak u2 (250ms 间隔) → u2.onend → _speaking=false
```

### 过关判定
```js
gameState.targetTotal = 10;   // 答完 10 个不同目标
gameState.passRate = 0.9;     // 90% 通过率
percent = round(done / total * 100)
pass = done / total >= 0.9
```

### 退出/返回（彻底清理）
```js
function startGame() {
    stopContinuousSpawn();   // 清 setInterval
    forceStopSpeaking();     // 清语音队列 + 重置 _speaking
    _currentTarget = null;
    ['pause-screen','end-screen','settings-panel'].forEach(id =>
        document.getElementById(id)?.classList.add('hidden'));  // 隐藏所有 overlay
    gameState.targetPool = [...items];  // 每次新建，不会因上次 shift 空掉
}
```

---

## 🚀 本地运行

### 方法 1：直接打开（最简单）
双击 `index.html` 即可。所有内容是纯静态 HTML/CSS/JS，无需任何服务器。

### 方法 2：本地 HTTP Server（推荐）
某些浏览器（Chrome）对 `file://` 协议下的语音合成有限制，建议起一个本地服务器：
```bash
# Python 3
cd FunnyType
python3 -m http.server 8080
# 浏览器打开 http://localhost:8080
```

### 方法 3：部署到静态托管
所有静态托管平台都支持：
- GitHub Pages
- Netlify / Vercel / Cloudflare Pages（拖入文件夹即可）
- Trae Site（已部署：https://37m0kzfbmsowocgmgxk.traesite.cn）

---

## 🧩 可扩展点（如果要继续开发）

| 想做什么 | 改哪里 |
|---------|--------|
| **加新内容主题** | 在 `data.js` 里加新对象，然后 `topicsByLanguage` 里 push 进去 |
| **加声音角色** | `VOICE_PROFILES` 对象里加一项 `{ id, label, pitch, rate, gender }` |
| **加快照皮肤** | `SKINS` 数组加一项（id / 动物 emoji / motion class），然后 CSS 里写 `.skin-xxx` |
| **调过关标准** | `gameState.targetTotal`（默认 10）/ `gameState.passRate`（默认 0.9） |
| **改飞行速度曲线** | `gameState.speedMap: {1:20, 2:15, 3:10, 4:7, 5:5}`（key=1 很慢，duration=秒） |
| **调不重叠间距** | `pickNonOverlappingY()` 里 `MIN_GAP_PCT = 14` |
| **换默认声音** | `gameState.voiceProfile` 默认值（当前 `teacher_female`） |

---

## 🔧 技术栈

- **纯原生** HTML5 + CSS3 + JavaScript ES6+
- **Web Speech API**：`speechSynthesis` + `SpeechSynthesisUtterance`（语音合成）
- **Web Audio API**：`AudioContext` + `OscillatorNode`（答对/答错音效）
- **CSS Keyframes**：8 种运动动画（flyLeft / hopLeft / swimLeft / walkLeft / sailLeft / creature-fly / vehicle-rocket…）
- **localStorage**：持久化金币/设置/声音角色
- **无任何第三方依赖**

---

## 📜 版本历史

| 版本 | 日期 | 主要改动 |
|------|------|----------|
| **V1** | 2026-11-26 | 初始版本：英语 2 主题 + 中文 7 主题，基础单题清屏模式 |
| **V2** | 2026-11-26 | 7 种场景皮肤随机 + 词语顺序点击模式 + 百分制评分 |
| **V3** | 2026-11-26 | 字号/emoji/速度实时调节 + 默认巨大 + 设置变为可选入口 |
| **V4** | 2026-11-26 | 飞行起点修复（`left:100%`）+ 选主题直接进游戏 |
| **V5** | 2026-11-26 | 语音系统完整重写 + 8 种声音角色 + 试听按钮 |
| **V6** | 2026-11-26 | **架构重写**：持续飞行引擎 + 5 条轨道 + 答错不换目标 + 90% 过关 |
| **V7** | 2026-11-26 | **三大 Bug 修复**：随机 Y 不重叠 + forceStopSpeaking 统一 + 彻底重置 targetPool |
| **V8** | 2026-11-26 | **overlay 遮挡修复**：startGame 开头强制隐藏 pause-screen / end-screen / settings-panel |

---

## 📄 许可证

**MIT License** — 自由使用、修改、分发，版权 © 2026 Trae。

---

> 祝小朋友玩得开心，学得快乐！🎈🚀🐰📚
