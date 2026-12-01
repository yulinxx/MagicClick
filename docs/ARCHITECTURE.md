# 🎮 FunnyType 动态学习网站 — 架构设计文档

> **版本**：v2.7（玩法重构 · 已实现并通过 E2E）
> **状态**：三种玩法（找一找 / 拼一拼 / 配一配）已落地；提示词 2 秒淡出、重听常驻、目标进度、答错不归零、拼一拼槽位与重听按钮均已验证；无页面错误。
> **作者**：用户 / AI 助手

---

## 1. 设计目标

1. **多学科**：先做语言（英文 / 中文），后续扩展数学、物理、化学等。
2. **学科 → 类别 → 难度**：每门学科细分类别（字母 / 单词 / 句子 / 跟读…），
   每个类别再分难度等级（不同难度 = 不同词汇量 / 速度 / 目标）。
3. **游戏化学习**：像游戏一样玩（关卡、星级、金币、连击、皮肤、音效）。
4. **未来演进**：会员 / 支付 / 用户系统 / 动态内容，最终成为庞大的网站。
5. **稳定框架**：模块低耦合，逻辑不依赖 UI，可平滑过渡到动态部署。

---

## 2. 领域模型（Domain Model）

### 2.1 核心概念层次

```
┌─────────────────────────────────────────────────┐
│ Subject（学科聚合根）                             │
│   ├── id: 'language'                             │
│   │     ├── name: '语言'                          │
│   │     └── categories[]                         │
│   │           ├── { id: 'en-alphabet', name: '字母' }
│   │           ├── { id: 'en-word',     name: '单词' }
│   │           ├── { id: 'en-sentence', name: '句子' }
│   │           ├── { id: 'en-listening',name: '跟读' }
│   │           └── { id: 'zh-...', ... }          │
│   ├── id: 'math'                                  │
│   ├── id: 'physics'                              │
│   └── ...                                         │
└─────────────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────────────┐
│ Category（类别聚合根）                            │
│   ├── subjectId, id, name, icon                 │
│   └── levels[]                                  │
│        └── Level（关卡）                         │
│             ├── vocabSize / targetTotal / ...   │
└─────────────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────────────┐
│ Level（关卡）— 难度 + 玩法 + 美术 + 音效的组合 │
│   ├── id: 'en-word-lv3'                         │
│   ├── difficulty: 3                             │
│   ├── vocabSize: 150                            │
│   ├── mode: 'basic' | 'phrase' | ...          │
│   ├── targetTotal: 10                          │
│   ├── passRate: 0.9                            │
│   ├── speedLevel: 2                            │
│   ├── skinId: 'nebula'                         │
│   └── soundPackId: 'space'                     │
└─────────────────────────────────────────────────┘
        │
        ▼
┌─────────────────────────────────────────────────┐
│ UserProgress（用户进度）                         │
│   ├── uid                                       │
│   ├── stars: { [levelId]: number }             │
│   ├── bestScore: { [levelId]: number }        │
│   ├── clearedLevels: string[]                  │
│   ├── easyWords: string[]                      │
│   └── coins / streak ...                       │
└─────────────────────────────────────────────────┘
```

### 2.2 Level 设计原则

**难度 = f(玩法参数)，而非单一数字。**

```js
LevelDef = {
    levelId:   string,   // 'en-word-lv3'
    subjectId: string,   // 'language'
    categoryId: string,  // 'en-word'
    difficulty: number,  // 1..N，用于排序/解锁展示
    vocabSize:  number, // 核心难度语义：词汇量
    mode:      string,  // 'basic' | 'phrase' | 'pair' | 'listening' | 'fighter'
    targetTotal: number, // 每关目标答对数
    passRate:  number,   // 通过阈值
    speedLevel: number, // 飞行速度（引用 config.SPEED_MAP）
    timeLimitSec: number, // 可选：单关时间限制（付费/冲击关卡用）
    skinId:    string,  // 美术皮肤
    soundPackId: string, // 音效包
};
```

> ✅ 已有基础：`modes.js` 的 MODES 已是数据驱动；`config.SPEED_MAP` 已存速度；
> 缺口在于 vocabSize/targetTotal/passRate 尚未结构化到关卡维度。

### 2.3 领域类型修订（v2.6：成语纯语音 + 汉字拼音）

```js
// 汉字类 token — v2.6 新增 pinyin（必填，含声调）
interface HanziToken {
    char: string;      // "一"
    pinyin: string;    // "yī"  ← 新增，必填
}

// Prompt — v2.6 新增 audioSrc；成语模式 hintText 不渲染
interface Prompt {
    type: 'letter' | 'hanzi' | 'word' | 'sentence' | 'idiom';
    tokens: Token[];
    audioSrc?: string; // ← 新增：成语/单词的语音资源
    hintText?: string; // 成语模式下不渲染
}
```

---

## 3. 模块架构演进设计

### 3.1 当前模块（已完成）与职责

| # | 模块 | 职责 |
|---|------|------|
| 1 | `app` | 注册中心 / IoC 容器 |
| 2 | `state` | 状态 + 校验 + localStorage |
| 3 | `config` | 静态配置（SKINS / SOUND_PACKS / LEVELS / VOICE_PROFILES） |
| 4 | `content` | ✅ **内容注册表已实现**：学科/类别/关卡/话题（config.SOUND_PACKS/LEVELS/SKINS + data TOPICS） |
| 5 | `events` | 事件总线 |
| 6 | `utils` | 工具函数（DOM/随机/storage…） |
| 7 | `utils-game` | 游戏共享逻辑（计分/奖励/奖励弹窗） |
| 8 | `modes` | 游戏模式注册表（find/build/match；fighter 为可选视觉层） |
| 9 | `progress` | ✅ **进度模块已实现**：星级 / 最高分 / 通关 / 易错词（`js/progress.js` + state 字段） |
| 10 | `user` | 🆕 **用户**：账号 / 会员 / 注销（未来） |
| 11 | `fighter` | 战斗机模式（视觉层） |
| 12 | `game` | 游戏状态机（协调者） |
| 13 | `audio` | 语音合成 + 音效（按 SoundPack 参数合成） |
| 14 | `effects` | 视觉特效 |
| 15 | `render` | 渲染 |
| 16 | `spawn` | 飞行物生成 |

### 3.2 依赖规则（核心稳定性约束）

```
content ──▶ config
state   ──▶ events, utils
modes   ──▶ state, utils, utilsGame, effects, audio, events
game    ──▶ state, utils, spawn, effects, audio, ui, modes, utilsGame, fighter
progress ──▶ state, content, events
user    ──▶ state, events            （未来）
audio   ──▶ config, state
effects ──▶ utils, audio, state
```

**规则**：
- 单向依赖，允许 A → B，禁止 B → A（跨模块调用统一走 events 事件）。
- 新增模块必须通过 `App.register`，不允许直接 `new`。
- DOM 访问统一收敛到 `utils.$` / `utils.qsa`。

### 3.3 模块对外接口（设计稿）

```js
// content
Content.getSubjects()
Content.getCategories(subjectId)
Content.getLevels(subjectId, categoryId)
Content.getLevel(levelId)
Content.getContentForLevel(levelId) // → { levelDef, topicPool }

// progress
Progress.getLevelState(levelId)     // { cleared, stars, bestScore, attempts }
Progress.unlockLevels(subjectId, categoryId, difficulty)
Progress.recordResult(levelId, result)
Progress.addEasyWord(word)

// user（未来）
User.getAccount()
User.login(), User.logout(), User.cancel()
User.getTiers()
```

### 3.4 模式模块接口（v2.7）

```js
// modes — 三种模式统一接口
modes.initForTarget(target, topic)  // 自动解析 find/build/match，并初始化本模式状态
modes.pickSpawnItem()               // 按模式返回下一个飞行物
modes.handleClick(...)              // → 'correct' | 'wrong' | 'build-correct' | 'build-wrong' | 'match-correct' | 'match-wrong'
modes.handleMissed(...)             // 飞走未点击的容错处理
modes.getDisplayText(item)          // 飞行物显示文字
modes.applyItemMetadata(...)        // 汉字类 token 带 pinyin

// game — 顶部题面
game.updateTargetDisplay()          // find/match 显示目标；build 隐藏目标框，交给槽位面板
game.updatePhraseHints()            // build → 槽位显示 "char + pinyin"

// audio — 语音
audio.speakIdiom(text, lang)        // 拼一拼整句 TTS 播放（auto-play）
audio.replayIdiom()                 // 重听
audio.speak(text, lang)             // 通用单句 TTS
```

---

## 4. 音效系统设计（低耦合）

### 4.1 SoundPack

```js
SoundPack = {
    id: 'classic',
    name: '经典',
    masterVolume: 0.8,
    unlocked: true, // 会员解锁的音效包
    sounds: {
        shoot:   { type: 'osc', wave: 'sawtooth', f0: 800, f1: 200, dur: 0.15, vol: 0.15 },
        hit:     { type: 'osc', wave: 'triangle', notes: [523, 659, 784], step: 0.09, dur: 0.28, vol: 0.3 },
        miss:    { type: 'osc', wave: 'square',  f: 110, dur: 0.3, vol: 0.18 },
        combo:   { type: 'arpeggio', notes: [660, 880, 1320, 1760], step: 0.07, dur: 0.35, vol: 0.25 },
        ui:      { type: 'click', dur: 0.06, vol: 0.2 },
        levelUp:{ type: 'arpeggio', notes: [523, 659, 784, 1047], step: 0.12, dur: 0.6, vol: 0.3 },
        phrase:  { type: 'tone', wave: 'sine', f: 600, dur: 0.2, vol: 0.25 },
    }
};
```

### 4.2 audio.js 接口变化

```js
// 旧（兼容）
playSound('success' | 'fail' | 'shoot')

// 新
playSound(packId, soundKey)        // 按包名+音效播放
playSoundByKey(soundKey, params)   // 按 key 用默认包播放（兼容旧调用）
setSoundPack(packId)                // 切换当前音效包（关卡切换时调用）
```

### 4.3 音效包解锁

- 默认：`classic` 可用。
- 会员解锁：`space`, `ocean`, `candy` 等皮肤主题音效包。
- 音效包通过 `config.SOUND_PACKS[]` + `user.tier` 控制解锁状态。

### 4.4 语音合成（v2.6：成语 TTS）

- **开发期方案**：浏览器 `speechSynthesis` TTS 实时合成（零素材，音色机械，可接受）。
- **上线方案**：预录音频文件（音质好，需准备素材）。
- 成语出题时自动播放整条成语（如"一心一意"），可重复（重听按钮 / replay）。
- TTS 参数复用 `config.VOICE_PROFILES`（pitch/rate）。

---

## 5. 皮肤系统设计（低耦合）

已有 `SKINS[]`（`id`, `name`, `flying[]`, `motion`, `ground`），
fighter 有 `FIGHTER_SKIN`。演进：

```js
Skin = {
    id: 'nebula',
    name: '星云',
    emoji: '🌌',
    flying: ['🛸', '🌠', '⭐', '🚀'],
    motion: 'creature-fly',
    ground: '🌌',
};
```

- 关卡定义引用 `skinId` → progress / content 解析实际 Skin。
- 皮肤切换通过 `applySkin(skin)`（game.js），已是模块化入口，可复用。

---

## 6. 用户 / 会员系统设计（未来）

### 6.1 会员等级

```
Tier = 'free' | 'monthly' | 'premium' | 'ultimate'
```

| 能力 | free | monthly | premium | ultimate |
|------|------|---------|---------|----------|
| 基础关卡 | ✅ | ✅ | ✅ | ✅ |
| 高级关卡 | ❌ | ✅ | ✅ | ✅ |
| 金币/星级 | 限制 | 更多 | 无限 | 无限+专属 |
| 专属音效/皮肤 | ❌ | ✅ | ✅ | ✅ |
| 单关时间限制 | ❌ | ✅ | ✅ | ✅ |
| 跟读模式 | ❌ | ✅ | ✅ | ✅ |

### 6.2 用户状态

```js
UserAccount = {
    uid: string,
    tier: Tier,
    tierStartedAt: number,
    tierExpireAt: number | null,  // null = 永久/试用
    status: 'active' | 'cancelled', // cancelled = 已注销
    lastLoginAt: number,
    loginCount: number,             // 登录次数限制（新用户/试用期）
    timeLimitSec: number | null,   // 付费用户单次/单日时长限制（秒）
};
```

### 6.3 前后端接口（设计稿）

```
POST   /api/auth/register
POST   /api/auth/login
POST   /api/auth/logout        // 注销账号
POST   /api/auth/cancel        // 注销会员
GET    /api/user/me
POST   /api/payment/checkout
POST   /api/payment/verify
GET    /api/progress?uid=...
PUT    /api/progress?uid=...
```

前端实现策略：
- **现在**：localStorage 模拟（key：`funnytype_user_tier`, `funnytype_user_*`）。
- **未来**：token 管理 + fetch 替换 localStorage。

---

## 7. 数据库设计（SQLite / PostgreSQL）

### 7.1 选型结论

**推荐 SQLite（当前阶段）**：

- ✅ 本地开发零配置，无需安装/启动数据库服务（用户已确认本地无 PostgreSQL）
- ✅ 单文件持久化，备份、迁移、调试都极其简单
- ✅ 完全满足学习游戏当前规模（用户数以千/万计）的读写需求
- ✅ Serverless 友好：Vercel Serverless + **Turso (libSQL)** / Cloudflare **D1** 均为 SQLite 兼容层，可直接部署到静态托管平台
- ✅ SQL 方言与 PostgreSQL 高度兼容，未来迁移成本低

**何时才需要 PostgreSQL**：

- 用户规模达到百万级并发
- 高并发写入 + 复杂事务
- 已有正式运维团队和数据库体系

### 7.2 核心表设计（草案）

```sql
CREATE TABLE users (
    uid        TEXT PRIMARY KEY,
    username  TEXT NOT NULL,
    email     TEXT UNIQUE,
    password_hash TEXT NOT NULL,
    status    TEXT DEFAULT 'active',   -- active | cancelled
    created_at INTEGER NOT NULL,
    last_login_at INTEGER,
    login_count INTEGER DEFAULT 0
);

CREATE TABLE tiers (
    id           TEXT PRIMARY KEY,   -- 'free' | 'monthly' | 'premium' | 'ultimate'
    name         TEXT NOT NULL,
    price_cents INTEGER DEFAULT 0,
    duration_days INTEGER,            -- NULL = 永久；付费为天数
    features     JSON
);

CREATE TABLE user_tiers (
    uid         TEXT REFERENCES users(uid),
    tier_id     TEXT REFERENCES tiers(id),
    started_at  INTEGER NOT NULL,
    expire_at   INTEGER,              -- NULL = 永久
    PRIMARY KEY (uid)
);

CREATE TABLE user_level_progress (
    uid         TEXT REFERENCES users(uid),
    level_id   TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    stars      INTEGER DEFAULT 0,
    best_score INTEGER DEFAULT 0,
    attempts   INTEGER DEFAULT 0,
    cleared     INTEGER DEFAULT 0,  -- 0/1
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (uid, level_id)
);

CREATE TABLE user_easy_words (
    uid        TEXT REFERENCES users(uid),
    subject_id TEXT NOT NULL,
    word       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (uid, word)
);

CREATE TABLE user_settings (
    uid            TEXT PRIMARY KEY REFERENCES users(uid),
    item_count    INTEGER DEFAULT 5,
    speed_level   INTEGER DEFAULT 3,
    font_scale    REAL DEFAULT 1,
    emoji_scale   REAL DEFAULT 2,
    voice_profile TEXT DEFAULT 'teacher_female',
    trad_mode     INTEGER DEFAULT 0,
    language      TEXT,
    ...
);
```

### 7.3 实现策略

- **当前**：前端 localStorage 模拟（key 前缀 `funnytype_`）。
- **P3 起**：SQLite 后端成为事实源（单机 / 单机托管 / Serverless+Turso）。
- **P4 起**：会员/进度/错题云端同步。

### 7.4 本地后端技术选型（草案）

- Node.js + Express + `better-sqlite3`（同步、简单）
- 或 Python + FastAPI + `sqlite3`

---

## 8. 学习内容模型（动态化）

### 8.1 话题（Topic）结构

```js
Topic = {
    id: string,
    subjectId: string,   // 'language'
    categoryId: string,  // 'en-word'
    levelId: string,      // 'en-word-lv3'
    type: 'alphabet' | 'word' | 'sentence' | 'listening' | ...,
    items: [{ text, pinyin?, trad?, left?, right?, ... }],
};
```

### 7.2 内容获取策略

```js
Content.getTopicPool(levelId) 
// → 返回 items 数组；未配置时用 LEVELS[i].vocabSize 生成默认词库
```

未来可接 CMS API：`/api/content?levelId=...`。

---

## 9. 演进路线图

| Phase | 名称 | 内容 | 涉及模块 |
|-------|------|------|----------|
| **P0** | 内容结构化 | SKINS / SOUND_PACKS / LEVELS / TOPICS 迁移到 config/content | config, content |
| **P1** | 本地关卡系统 | progress 模块 + state 进度字段 + localStorage | progress, state | ✅ **已启动/实现** |
| **P2** | 本地用户/会员模拟 | user 模块 + 前端模拟 + 接口预留 | user, state |
| **P3** | 动态内容接入 | content module 从 API 加载（本地 JSON 起步） | content |
| **P4** | 后端 + 支付上线 | auth / payment / progress 云端同步 | server |

---

## 10. 风险与约束

1. **状态膨胀**：未来状态字段增多 → 必须走 `STATE_STRUCTURE` 集中管理 + 校验。
2. **事件命名**：新增事件需在 events 集中定义常量，避免魔法字符串。
3. **音效参数**：Web Audio 参数化后，音效包即可无代码新增音效。
4. **视觉**：皮肤化后每个关卡独立美术 → `applySkin` 复用。
5. **框架选择**：当前 vanilla JS + App.register 已足够稳定；UI 复杂化时
   只在 UI 层引入框架（React/Vue）而不动游戏内核。

---

## 12. v2.6 功能设计：成语纯语音 + 汉字拼音渲染

### 12.1 需求变更（v2.5 → v2.6）

| 变更点 | v2.5（被推翻） | v2.6（已确认） |
|--------|----------------|----------------|
| 成语玩法 | 出题提示顶部显示拼音 / 释义 | 不显示任何文字提示，改为语音朗读整条成语 |
| 重听 | 无 / 提供 | [重听] + 进度（i/4） |
| 显示文字 | — | 所有显示文字（汉字/成语单字）必须带拼音 |

### 12.2 成语模式流程（v2.6 修订）

1. 出题 → 语音播放整条成语（如"一心一意"）
2. 顶部只显示 [重听] [进度 0/4]，不显示文字
3. 流水线漂出多个带拼音的单字（含目标字 + 形近干扰字）
4. 孩子听音 → 按序点击 一→心→一→意
5. 每点对一个，飞入答案槽（答案槽里也显示"字+拼音"）
6. 四字集齐 → 命中完成动画 + 计分 → 下一条

### 12.3 全局汉字拼音渲染规则

- **内容类型是否带拼音**：汉字（单字模式）必须字下方标拼音；成语单字必须每个
  漂出的单字带拼音字母 / 声调；单词本身就是拼音，不适用。

### 12.4 渲染规格（v2.6）

- 新增 `renderHanziWithPinyin(char, pinyin)` 统一渲染函数，汉字类载体都走它。
- 载体（泡泡/小船/动物牌）高度改为 auto，容纳两行（上=汉字，下=拼音）。
- 命中盒同步扩大（仍保证 ≥44px）。
- 拼音字体：建议用专门的拼音字体或带声调符号的 Unicode（ǎ/ē/ì 等），确保声调正确显示。

### 12.5 语音资源

- 方案 A：预录音频文件（音质好，需准备素材）。
- 方案 B：浏览器 TTS（speechSynthesis，零素材，音色机械）。建议：开发期用 TTS 兜底，上线前换预录音频。
- 待定：成语预录音频是否由用户方提供。

### 12.6 待确认项（已基本拍板）

- 语音来源：浏览器 TTS 跑通流程（已定方向）。
- 拼音范围：汉字 + 成语单字带拼音，字母/单词不需要。

---

## 13. v2.7 玩法重构：三种清晰模式

### 13.1 模式划分

| 模式 | id | 适用内容 | 孩子要做什么 |
|------|----|----------|--------------|
| 找一找 | `find` | 字母 / 英文单词 / 拼音 / 单个汉字 | 听目标发音，点出屏上相同的飞行物 |
| 拼一拼 | `build` | 成语 / 中文词语 / 短句 | 听整句发音，按顺序点出每个字 |
| 配一配 | `match` | 反义词 / 同义词 | 看/听提示字，点出与它配对的字 |

模式由 `modes.resolveMode(topic)` 根据内容自动决定，不需要在关卡里手写判断。

### 13.2 统一游戏循环

1. 选目标 → 自动播报（拼一拼读整句，找一找/配一配读目标）。
2. 左上角提示词出现，2 秒后淡出；点「再听一次」或下一次播报时重新出现。
3. 飞行物从右向左漂；点击命中/答错都有即时音效与粒子反馈。
4. 答对 → 目标进度 +1；答错 → 只重置连击，不清空已拼进度。
5. 达到本局目标数 → 结算（过关线来自关卡配置）。

### 13.3 交互细节

- **答对锁定**：答对后立即锁定当前题，并暂停刷新，防止切换窗口内重复计分；锁定期间飞走不再记失误。
- **目标保刷**：找一找/配一配连续 2 次没刷出答案、拼一拼连续 1 次没刷出当前字，下一次强制刷出；答错也优先补刷正确答案。
- **拼一拼**：只刷"当前需要的字"+干扰字，不刷本句已出现但暂时不该点的字；干扰字排除本句已有字；槽位面板始终显示「字 + 拼音」，已完成绿色、当前黄色、未到白色；面板自带 🔊 重听；答错不归零进度。
- **配一配**：提示字以「字 + 拼音」显示，2 秒后淡出，只保留重听；顶部明确标注"找反义词（意思相反）"还是"找同义词（意思相同）"；干扰字不含提示字/答案字。
- **换一个**：跳过当前题，不计分也不扣分，且把被跳过的目标放回题库末尾；答对切换窗口内不可点；手机端与槽位面板并排，避免遮挡。
- **横向卡片**：找一找的飞行物改成「emoji + 单词」横向卡片，文字不再跟随 emoji 放大，5 个同屏也不叠字。

### 13.4 视觉与响应式

- 飞行物文字只跟随 `--font-scale`，emoji 只跟随 `--emoji-scale`，两者解耦。
- 皮肤 `currentSkin` 存 id，飞行物 emoji 与背景皮肤一致。
- 拼一拼/配一配在手机上槽位面板下移到 header 之下，飞行物顶部安全区同步下移。
- 手机端隐藏装饰性皮肤徽章，底部模式提示与「换一个」不重叠。
- **暂停层级**：暂停只显示暂停界面内联设置，不再通过 `setting:change` 打开通用 `settings-panel`；暂停中的数量/速度/字号/emoji/声音角色实时同步；继续/重开/结算都隐藏 `settings-panel`。

---

## 14. 玩法总览（按代码核对）

> 本节是玩法的唯一权威描述；`README.md` 只保留产品简介，不再重复维护规则表。
> 叙述骨架沿用「一套流水线引擎 + N 种内容包装」，但判定内核、共用机制以实际代码为准。

### 14.1 总体模型

```
内容包装（data.js 的 9 个主题）
        │ 自动解析
        ▼
判定内核（find / build / match）── 决定"怎样算一次命中"
        │
        ▼
流水线引擎（spawn.js）── 持续生成、单向漂移、出屏回收
        │
        ▼
共用层（计分 / 金币 / 语音 / 动作反馈 / 皮肤 / 提示 / 临近减速 / 暂停）
```

内容类型与内核之间不是手写映射：`modes.resolveMode(topic)` 按 `topic.type` 与小语种自动选择（`js/modes.js:256-260`）。因此新增一个主题只要提供正确的 `type` 字段，就会自动落入某个内核。

### 14.2 判定内核：实际是三类

| 内核 | 代码入口 | 判定规则 | 目标形态 |
|------|----------|----------|----------|
| 单选命中 `find` | `js/modes.js:41-90` | 被点对象的显示文本与目标文本相等（英文忽略大小写） | 一个对象 |
| 序列拼合 `build` | `js/modes.js:93-178` | 被点文本等于 `phraseChars[phraseNextIdx]`，命中则指针 +1，全部点齐才算一次命中 | 一串有序 token |
| 配对命中 `match` | `js/modes.js:181-252` | 被点文本等于 `pairAnswerChar`，答案由当前题对随机决定左右哪端作题面 | 一个对象（答案由配对关系推导） |

`match` 不是 `find` 的换皮：它的题面不是直接朗读目标，而是显示提示字并声明「反义词 / 同义词」，再据此推导答案字（`js/modes.js:185-199`），干扰字也来自其它词对（`js/modes.js:218-230`）。把它并入单选型会丢失这层语义，因此单列。

序列拼合型的 token 粒度是**单字**，不是词：`Array.from(target.text)` 后逐字推进（`js/modes.js:105-107`）。所谓「句子里的单词 token」在实现中并不存在；中文词语、词句、成语三种包装共用同一套拆字逻辑，区别只在于原文长度。

#### 序列拼合型的显式规则：进度只随目标更换而重置

拼句子 / 拼成语一旦开始某条内容，已按序点中的进度（`phraseNextIdx`）必须一直保留：点错、乱序、停留过久、空闲都不回退；唯一允许重置的时机是当前目标被替换（新题、换一个、重开关卡）。

核对结论：**符合**。指针只在两处被清零——`build.init` 初始化新目标（`js/modes.js:104-107`，由 `js/modes.js:267-272` 在换题时调用）和「换一个」主动跳题（`js/game.js:261-275`）。点错只重置连击并记录失误（`js/utils-game.js:159-177`），当前需要的字飞走也只记录失误并强制补刷（`js/modes.js:167-177`）；全仓不存在按时间、超时、空闲重置该指针的定时器。

### 14.3 九种内容包装（横向对比）

| 主题（id） | `type` | 内核 | 场上单位 | 题面呈现 | 玩家动作 | 算一次命中的条件 | 干扰项来源 |
|------------|--------|------|----------|----------|----------|------------------|------------|
| 学字母 `en-alphabet` | single | find | 单字母卡片（emoji + 字母） | 顶部显示字母并朗读两遍，2 秒后淡出 | 点中该字母 | 文本相等（忽略大小写） | 同主题其它字母随机 |
| 学单词 `en-words` | word | find | 整词卡片（emoji + 英文词） | 顶部显示英文词（随机大小写）并朗读 | 点中该单词 | 同上 | 同主题其它单词随机 |
| 学拼音 `zh-pinyin` | single | find | 拉丁字母卡片（emoji + 字母） | 顶部显示拉丁字母作视觉提示，朗读注音汉字 `item.word`（如 b→播），2 秒后淡出 | 点中该字母 | 文本相等 | 同主题其它拼音字母随机（非形近规则） |
| 认汉字 `zh-chars` | single | find | 汉字卡片（字 + 拼音两行） | 顶部显示「汉字 + 拼音」并朗读，2 秒后淡出 | 点中该汉字 | 文本相等（繁体开关影响显示） | 同主题其它汉字随机 |
| 学词语 `zh-words` | word | build | 单字卡（当前所需字 + 干扰字） | 顶部不放答案；槽位面板列出整词各字 + 拼音；朗读整词 | 按字序点击 | 全词各字按序点齐 | 其它词语中的字（排除本词已含字） |
| 拼句子 `zh-phrases` | phrase | build | 单字卡 | 同上，槽位为整句 | 按字序点击 | 全句各字按序点齐 | 同上 |
| 拼成语 `zh-idioms` | word（四字） | build | 单字卡 | 同上，槽位为整条成语 | 按字序点击 | 四字按序点齐 | 同上 |
| 学反义词 `zh-antonyms` | pair / antonym | match | 答案字 + 干扰字 | 顶部显示提示字 + 拼音；文案声明「找反义词」 | 点出反义字 | 文本等于答案字 | 其它词对中的字（排除提示字与答案字） |
| 学同义词 `zh-synonyms` | pair / synonym | match | 答案字 + 干扰字 | 同上，文案为「找同义词」 | 点出同义字 | 同上 | 同上 |

需要澄清的三点：

- 「干扰项」不是按形近 / 同音规则构造的，而是从同主题词库随机抽取并排除答案本身；「形近字母 b/d、同音字」目前只是词库偶然重合，不是引擎规则。
- 认汉字、学单词的题面**会显示目标文字**（2 秒后淡出），并非纯语音；成语/词句/词语的顶部目标框确实不放答案，但槽位面板从一开始就列出全部字与拼音（`js/utils-game.js:63-103`），所以「不显示任何文字」只对顶部目标框成立。
- 学词语的「自动切换」没有独立机制：整词点齐后走 `awardCorrect → 1000ms → pickNewTarget`（`js/utils-game.js:131-152`），与其它内容换下一题是同一条路径。

语言与词库组织：欢迎页先选英语 / 中文，语言菜单按 `topicsByLanguage.en` / `.zh` 分组（`data.js:502-510`，`js/content.js` 只负责读取）；英语主题是字母与单词，中文主题覆盖拼音、汉字、词语、句子、成语、反义词、同义词。简繁体开关只改中文显示与朗读文本；UI 文案仍是少量中英硬编码，没有独立的 i18n 资源层。

#### 学拼音（`zh-pinyin`）— find 内核

- **场上单位**：拉丁字母卡片（emoji + 字母，如 `b`、`zh`、`ü`），数据来自 `data.js:219-254`，归入 `topicsByLanguage.zh`（`data.js:503-505`）。
- **题面呈现**：顶部显示拉丁字母本身；语音朗读的是该字母的注音汉字 `item.word`（`b → 播`、`zh → 知`），不是拉丁字母读音。该判定条件写在 `js/game.js:498-502`：仅当 `item.text` 全为拉丁字母且存在 `item.word` 时替换朗读文本；`item.text` 仍作为视觉提示显示。顶部文字 2 秒后淡出（`js/game.js:66-76`），重听读 `dataset.speakText`（`js/game.js:578-589`）。
- **玩家动作与命中**：从多个字母中点中目标字母；判定为显示文本与目标文本相等（`js/modes.js:76-82`）。
- **干扰项来源**：同主题其它拼音字母随机抽取，并非按形近字母规则构造；55% 概率优先出目标，连续 2 次未出后强制补刷（`js/modes.js:48-62`）。
- **可达性**：已接线。欢迎页「中文」→ 语言菜单卡片（`js/ui.js:46-61`）→ `game.enterTopic`（`js/game.js:111-114`）→ `startGame(false)`。`LEVELS` 没有 `zh-pinyin` 条目，`targetTotal` 回退到默认 10、过关线 0.9，`currentLevelId` 为合成的 `zh-pinyin-lv1`（`js/game.js:158-166`）；不影响进入与结算，但无法配置独立难度档。已用无头浏览器完整跑完 10/10，正常进入结算页。

#### 学词语（`zh-words`）— build 内核

- **场上单位**：当前词所需的单字卡与干扰字卡（字 + 拼音两行）。数据来自 `data.js:318-365`，词的整串拼音按空格拆成逐字拼音（`js/modes.js:104-108`）。
- **题面呈现**：顶部目标框留空，不放答案；槽位面板列出整词各字与拼音，语音朗读整词（`js/game.js:475-480`、`js/utils-game.js:63-103`）。
- **玩家动作与命中**：按原词字序逐字点击；点中当前所需字则指针 +1，整词所有字按序点齐才算一次命中（`js/modes.js:124-166`）。
- **干扰项来源**：从同主题其它词语里收集单字与拼音，排除当前词已包含的字，避免出现“本词的字却点不了”；目标字 55% 概率优先、连续 1 次未出后强制补刷（`js/modes.js:109-151`）。
- **自动推进**：没有独立机制。整词点齐后走 `awardCorrect → 1000ms → pickNewTarget`（`js/utils-game.js:131-152`），与其它内容换下一题完全同一条路径。
- **可达性**：已接线。语言菜单同一入口；`LEVELS` 有 `zh-word-lv1`（`targetTotal: 8`，`js/config.js:127`）。已用无头浏览器完整跑完 8/8，正常进入结算页。

#### 反义词 / 同义词（`zh-antonyms` / `zh-synonyms`）— match 内核

- **数据来源**：成对词表 `data.js:368-398`（反义）与 `data.js:400-430`（同义），`type: 'pair'`，分别带 `mode: 'antonym' / 'synonym'`；归入 `topicsByLanguage.zh`。
- **场上单位**：答案字卡与干扰字卡（字 + 拼音），不带 emoji，视觉上以字为主（`js/modes.js:202-235`）。
- **题面呈现**：每题随机决定用词对的左端还是右端作提示（`js/modes.js:185-200`）；顶部显示「提示字 + 拼音」，并明确标注「↔️ 反义词 · 点出意思相反的字」或「✨ 同义词 · 点出意思相同的字」；语音读「反义词：大」/「同义词：讲」（`js/game.js:450-472`）。
- **玩家动作与命中**：点出与提示字构成反义/同义关系的那个字；判定为显示文本等于 `pairAnswerChar`（`js/modes.js:242-244`）。这是第三类内核，不属于「场上多对象里点中当前朗读目标」的单选命中型：答案不在题面中直接出现，而由配对关系推导。
- **干扰项来源**：遍历同主题所有词对的左右字，排除当前提示字与答案字后随机抽取；答案 55% 概率优先、连续 2 次未出后强制补刷（`js/modes.js:202-233`）。
- **可达性**：已接线。语言菜单同一入口；`LEVELS` 分别有 `zh-antonym-lv1` / `zh-synonym-lv1`，`targetTotal: 8`（`js/config.js:129-130`）。已用无头浏览器各完整跑完 8/8，正常进入结算页。

### 14.4 共用机制核对

| # | 机制 | 结论 | 实现事实与证据 |
|---|------|------|----------------|
| 1 | 流水线（持续生成、永不清屏） | 部分一致 | 持续生成、右→左匀速、`animationend` 回收成立（`js/spawn.js:49-112`、`387-392`）；但「选中后不清屏」不成立：命中会清除同答案副本（`js/game.js:583-610`），「换一个」清空全部飞行物（`js/game.js:272`），答对锁定期暂停生成（`js/spawn.js:60`） |
| 2 | 必含目标 | 部分一致 | 目标不是每次注入，而是 55% 概率优先 + 连续未刷出后强制：find/match 连续 2 次、build 连续 1 次（`js/modes.js:53-61`、`138-141`、`213-216`） |
| 3 | 方向接口（6 向可配置） | 与实现不符 | 只有右→左一个方向（`js/spawn.js:303`，动画见 `style.css:591`、`1073-1123`）；不存在 `DirectionRule` 数据结构，皮肤只替换动画 class，不改变方向 |
| 4 | 命中 / 失败 / 漏点反馈 | 部分一致 | 命中有随机粒子 + 淡出，没有飘分字与连击飘字；失败是随机样式，包含 💥 爆炸、⚡❌ 叉号、😢 眼泪且触发全屏震动（`js/effects.js:56-66`），与「不弹红叉、不全屏闪」相反；漏点没有任何提示 |
| 5 | 语音 + 拼音 | 部分一致 | TTS 连读两遍（×1.25 与 ×0.60，`js/audio.js:80-112`），汉字用 ruby 标拼音（`js/render.js:12-21`），语音不参与判定；但题面文字会显示（见 14.3 澄清） |
| 6 | 皮肤系统 | 部分一致 | 每局从 7 个场景皮肤随机（`js/game.js:193`）；皮肤 = 飞行 emoji 列表 + CSS class + 动作动画 + 地面装饰，渲染器是共用的（`js/spawn.js:309-328`），没有可插拔载体渲染器，也没有对比度校验；皮肤不影响判定这一点成立 |
| 7 | 计分 | 与实现不符 | 没有「命中 +100」「连击 +5% 封顶」；每次命中只发金币 `2 + floor(streak / 3)`（`js/utils-game.js:20-39`）；点错只把连击归零，不扣分（`js/utils-game.js:42-45`）；星级阈值写在 `js/progress.js:61`，但当前结算只在答满目标数时触发，准确率恒为 100%，实际恒得 3 星 |
| 8 | 临近减速（选择性辅助） | 已实现（辅助层） | 光标/触点在半径内时，只降低该飞行物的动画 `playbackRate`，距离越近越慢、移开平滑恢复；阈值与强度集中在 `js/config.js:28-42`，距离测量按 20Hz 节流（`js/spawn.js:162-248`）。只作用于飞行物，不作用于战斗机/导弹，也不参与命中判定 |
| 9 | 暂停 / 进入设置自动暂停 | 已实现（会话控制） | 暂停冻结飞行物、特效与装饰动画，停止生成与语音，题面不切换；进入设置面板会自动暂停，关闭后按来源恢复；切后台（`visibilitychange`）同样暂停。所有延迟任务走 `game.runWhenActive`，暂停时积压、换局/退出时失效（`js/game.js:25-62`、`533-566`） |
| 10 | 退出完整清理 | 已实现 | 退出时递增会话令牌、清空生成定时器与朗读代次、移除飞行物/导弹/烟花节点，并隐藏全部临时浮层（`js/game.js:278-311`、`js/audio.js:33-58`） |

### 14.5 会改变判定输入的特殊模式：战斗机

战斗机不是皮肤，也不属于场景皮肤体系。它替换的是**输入与命中检测通道**：

- 进入方式：`startGame(true)`（`js/game.js:122`、`187-194`），并强制套用天空皮肤。当前菜单入口只调用 `startGame(false)`（`js/game.js:111-115`），因此该模式只能从代码或控制台进入，没有可见 UI 入口。
- 输入：鼠标/触摸移动只驱动底部战机横向跟随（`js/fighter.js:40-64`）；点击屏幕任意位置都从战机发射导弹，而不是点中飞行物才算数（`js/fighter.js:79-161`）。
- 判定：导弹弹头逐帧与飞行物矩形做碰撞（±16px 余量），若碰撞集合中存在当前目标文本，则优先命中目标、干扰物不挡弹（`js/fighter.js:119-149`）；命中后仍复用 `game.handleFlyingClick`，因此计分、动画、换题与点击模式一致。
- 点击容错被关闭：普通模式的 72px 邻近点击容错在战斗机模式下直接返回（`js/spawn.js:261`），飞行物的 `onclick` 也改为发射导弹（`js/spawn.js:343-352`）。

结论：战斗机模式单列为「特殊输入/判定通道」，不能归入「皮肤不影响判定」那一类。

### 14.6 与内容类型解耦的配置层

以下参数对所有内容类型生效，且不改变判定规则本身：

| 配置 | 位置 | 实际作用 |
|------|------|----------|
| 飞行物数量 1–20 | `index.html:75`、`143`；`js/spawn.js:29-41` | 换算生成频率；拼一拼/配一配屏上上限压到 4 |
| 飞行速度 1–5 | `js/config.js:25-26` | 单次穿越时长 20/15/10/7/5 秒；战斗机导弹时长随档位联动（`js/fighter.js:99-102`） |
| 字号 6–14 / 飞行物大小 8–30 | `index.html:83`、`87` | 写入 CSS 变量 `--font-scale` / `--emoji-scale`（`js/state.js:228-234`） |
| 声音角色 8 种 | `js/config.js:14-23` | 只改 pitch / rate / voice 匹配，不改判定 |
| 场景皮肤 7 种 | `js/skins/*.js` | 每局随机，只改外观与动作 |
| 音效包 4 套 | `js/config.js:54-107` | 关卡 `soundPackId` 生效（`js/game.js:166`）；当前仅 classic 解锁 |
| 每局目标数 / 过关线 | `js/config.js:113-131` | 按 `categoryId` 命中第一档；仅 7 个类别有配置，学拼音与学汉字回退到默认 10 题 / 90% |
| 简繁体 | `js/state.js:21`、`js/ui.js:115-121` | 仅影响中文显示与朗读文本 |

已声明但**未接线**的关卡字段：`vocabSize`、`mode`、`speedLevel`、`skinId`。模式由 `resolveMode` 解析，速度取全局设置，皮肤每局随机；`LEVELS` 中 en-words 的 lv2–lv5 也没有入口可达（`js/game.js:160-163` 只按类别取第一条）。

关卡内（暂停面板）与主菜单设置面板共用同一套设置项：数量、速度、字号、飞行物大小、声音角色。调整后立即生效——数量影响下一拍生成间隔，速度按「生成时长 / 新时长」换算在飞对象的基准播放速率，不重开本局、不清屏；持久化键只由 `STATE_STRUCTURE` 提供，未声明字段或写入失败会抛出错误。**难度不是独立运行参数**：它只存在于 `LEVELS` 的离线配置中（`difficulty` / `vocabSize` / `speedLevel` 均未接线），运行时实际可调维度只有数量与速度，以及表现层的字号、飞行物大小、声音角色。

### 14.7 失败容忍与结算

- 没有漏点上限、单题超时、生命值或「停留过久」判负；一局只在答满 `targetTotal` 时结束（`js/game.js:209-213`）。
- 漏点：目标飞走只增加 `wrongAttempts` 并触发下一轮强制补刷；拼一拼/配一配会同时把连击归零，单选型不会（`js/modes.js:83-89`、`167-177`、`245-251`）。
- 「换一个」：不计分、不扣分，把当前目标放回题库末尾并清屏重发（`js/game.js:261-275`）。
- 结算：分数是 `correctOnce / targetTotal` 的百分比，不是积分制；金币与最高连击单独展示（`js/game.js:328-356`）。星级阈值虽然存在，但当前流程下恒为 3 星。
- 金币只产出不消费：每次命中写入 `localStorage` 并立即累计展示（`js/state.js` 的 `addCoins`），当前没有商店或任何消费入口；退出关卡不会清空金币。
- `easyWords` 易错词接口已实现（`js/progress.js:88-108`），但没有任何玩法代码调用 `addEasyWord`，易错词本实际为空。

### 14.8 移动端与视口约束（交互层，不属于判定）

这些约束保证「点得到、看得见」，不改变任何命中规则：

- 邻近点击容错半径 72px，按「点到矩形边框的最短距离」计算，并排除 UI 控件（`js/spawn.js:255-290`）。
- 生成与创建时双重可见性修正：顶部避开题面/槽位面板，底部按真实渲染高度回夹（`js/spawn.js:67-90`、`360-385`）。
- 触屏：`touch-action: manipulation`、禁用点击高亮、`touchmove` 阻止页面滚动（`style.css` 响应式段）。
- 手机端屏上飞行物数量进一步收敛，避免叠字（`js/spawn.js:34`）。
- 临近减速：桌面半径 120px、触屏 190px，最近处保留 35% 速度，约 140ms 平滑过渡；触屏只在按下/触摸移动期间生效，抬手立即恢复（`js/config.js` 的 `PROXIMITY_ASSIST`、`js/spawn.js` 的 `updatePointer` / `stepProximity`）。
- 触控目标：暂停按钮 54×54、设置关闭按钮 44×44；顶部「返回」在游戏中只进入暂停，退出必须走暂停面板的明确按钮，避免误触丢弃本局。

### 14.9 暂停与设置会话

- **单一状态源**：暂停状态只由 `state.paused` 表示；`pauseGame` / `resumeGame` 幂等，重复进入设置不会产生双重暂停。
- **真暂停范围**：生成循环、切题定时器、延迟朗读、飞行物与特效动画全部冻结；暂停期间不产生新飞行物、不切换目标、不发声。项目没有倒计时，因此不存在倒计时冻结问题。
- **恢复**：从暂停那一刻的场上对象继续，`startContinuousSpawn({ resupply: false })` 不补铺初始 2~3 个；连续暂停/继续不会增密。
- **延迟任务统一走会话令牌**：答对后的换题、答错后的重听、拼合完成后的换题都在暂停时积压、恢复后执行；换局或退出后直接丢弃，避免遮罩下换题或退出后仍朗读。
- **进入设置即暂停**：主菜单设置面板在游戏进行中打开会暂停，关闭后恢复；不在游戏中时打开不产生副作用。关卡内暂停面板本身就是可见的暂停态。
- **退出清理**：递增会话令牌、清除生成定时器与朗读定时器、移除飞行物/导弹/烟花节点并隐藏临时浮层；返回菜单后不会残留读音或临时 DOM 节点。

---

### 14.10 静态玩法（v2.8：静态点选 + 静态拖拽排序 + 静态点击拼句）

> 与第 14.1 节的「持续生成 + 单向漂移」流水线并列，不替换动态玩法。开关落在 `state.playStyle`（`dynamic | static`，持久化键 `funnytype_play_style`）；内容主题可用 `playMode: 'static-order'` 强制进入静态排序（古诗、日常口语），不受开关影响。

#### 14.10.1 两套静态模式的规则

**A. 静态点选（`static-find`）**

- **出题**：每批在舞台固定网格中摆放 `clamp(itemCount, 4, 12)` 个泡泡；这批**必含当前目标**，其余为同主题干扰项（排除与目标同文本的条目）。
- **不动**：泡泡使用绝对定位的网格中心点，没有任何位移/漂浮动画，也不启动 `spawn` 生成循环；视口内 2 秒前后 `getBoundingClientRect()` 完全一致。
- **点对**：复用 `game.handleFlyingClick` 的 `correct` 分支计分并播放命中特效，随后 `staticLayout.clear()` **整屏清空**；`game.pickNewTarget` 在 850ms 后按新目标重建下一批。
- **点错**：判定内核返回 `static-wrong`，`game` 只累计错误次数，不淡出、不清屏、不换目标；`staticLayout.showWrong` 播放抖动/音效并重播目标。舞台层 72px 邻近容错点击也走同一分支，不会出现「静默点错」。
- **覆盖范围**：字母（`en-alphabet`）、汉字（`zh-chars`）、英文单词（`en-words`）；配对型（反义/同义）保留动态 `match` 语义，不强行静态化。

**B. 静态拖拽排序（`static-order`）**

- **题面**：一条有序内容（成语 / 诗词句 / 英文日常句）。token 拆分规则：英文或含空格文本按单词拆，中文连续文本按单字拆；整句拼音经 `modes.alignPinyins` 对齐到 token（与拼一拼同源）。
- **干扰 token**：从同主题其它条目中取 1~3 个、且不在本条答案内的 token；答案 + 干扰总数不超过 10，保证小屏可摆下。
- **槽位**：顶部预设与答案 token 等量的方框槽位（顺序号淡显），槽位与 token 均满足可触面积；底部散落区按网格随机分配 token 位置。
- **拖拽**：Pointer Events 统一处理鼠标/触屏/触控笔；`pointerdown` 记录偏移，移动超过 6px 才进入拖拽；`setPointerCapture` + window 级 `pointerup` 保证松手事件不丢。落点不要求严格落在槽位内部，而是**最近槽位 + 吸附半径** `max(56px, 1.2×槽宽)`，拖动过程中高亮当前将落入的槽位（`.snap-target`）。拖动中的 token 提升为 `position: fixed; z-index: 300`，散落 token 层 `z-index: 13` 高于槽位面板 `12`，不会掉到面板背景之后；未命中任何槽位时返回散落区原位，任何已放置 token 都可再次抓起。
- **点按式替代**：点 token 选中（橙色描边），再点槽位放入；点已填槽位把 token 取回散落区；孩子手抖拖不准时可全程用点按完成。
- **判定**：只有当**全部槽位填满**时比较文本序列（英文忽略大小写）。顺序错误只标记红色抖动并播放失败音效，**不整批重置**，可继续拖出/换位重排；顺序完全一致才 `awardCorrect`、庆祝、朗读整句、锁定本批，并在 1200ms 后进入下一批。
- **触屏**：token 与槽位 `touch-action: none`，拖拽期间禁用指针事件避免自遮挡；CDP 触摸事件实测可完成入槽（见 14.10.5）。

**C. 静态点击拼句（`static-order` + `state.staticOrderStyle = 'tap'`）**

- **入口**：语言菜单在「🎬 动态 / 🧊 静态」下方新增「静态拼句：🧩 拖拽入框 / 👆 依次点泡泡」，持久化键 `funnytype_static_order_style`，默认 **drag**（保持已有玩家的操作习惯；点击方式在菜单里显式可选）。
- **题面与数据**：与拖拽排序完全同源——直接复用 `staticModes.getOrderData()`（同一套拆 token、拼音对齐、干扰 token），不另建题目数据。
- **操作**：屏幕上固定摆放全部答案 token + 少量干扰 token（flex 布局，不移动）。玩家按句子顺序点击，**点对**才把该 token 移入顶部进度槽并推进 `phraseNextIdx`；**点错**抖动弹回反馈并重播整句，但**进度不回退**。
- **泡泡不动**：token 移入槽位时在散落区原位插入**等尺寸占位**（`getBoundingClientRect()` 的浮点宽高），因此其余泡泡的 rect 完全不变。
- **完成**：全部 token 按序点齐 → 复用拖拽模式的 `finishSequence`：`utilsGame.awardCorrect`、`ui.updateGameDisplay`、`effects.celebratePhraseCompletion`、`audio.speakTwice`、锁定本批，1200ms 后 `game.pickNewTarget` 清屏换下一句。
- **进度规则（硬约束）**：点错、等待超时、暂停/恢复都**不会重置**已完成的进度；唯一重置时机是**换新题**（`pickNewTarget` 重建批次）或用户主动**跳过**（`#skip-target-btn`）。进度保存在批次上下文与 `state.phraseNextIdx`，没有定时清理逻辑。
- **触屏/无障碍**：token 只绑定 `click`（触屏点按即触发），同时支持 Enter / Space；token 最小触控目标 ≥ 44px（实测 390 宽 138×65、72×65）。

#### 14.10.2 与动态内核的差异

| 维度 | 动态流水线（find/build/match） | 静态玩法（static-find / static-order） |
| --- | --- | --- |
| 生成 | `spawn.startContinuousSpawn` 持续生成 | 每批一次性铺满，无生成循环 |
| 运动 | CSS 漂移动画 + 出屏回收 | 泡泡/槽位完全静止 |
| 点错 | 淡出错误飞行物并重播目标 | 点选：保留整批；排序：保留已放 token，可重排 |
| 清屏 | 只清除同答案副本，不整屏清空 | 点选点对后整屏清空再换批；排序过关后换批 |
| 计分入口 | `game.handleFlyingClick` | 点选复用同一入口；排序在全槽填满且顺序正确时调用 `utilsGame.awardCorrect`；点击拼句在按序点齐时调用同一 `finishSequence` |
| 操作方式 | 点飞行物 | 点选：直接点；排序：`staticOrderStyle` 决定拖拽入框或依次点泡泡 |
| 画面层 | `#flying-items` 内的 `.flying-item` | `#stage` 下独立的 `#static-layer`（避免被 `spawn.clearFlyingItems` 清掉） |

#### 14.10.3 数据格式（沿用现有 Topic / LEVELS）

- `data.js` 新增 `englishSentences`：`id: 'en-sentences'`、`type: 'sentence'`、`playMode: 'static-order'`，10 条日常口语句（`Good morning` / `I am happy` 等），按空格拆词。
- `data.js` 新增 `chinesePoems`：`id: 'zh-poems'`、`type: 'phrase'`、`playMode: 'static-order'`，12 句公有领域短诗（《静夜思》《春晓》《咏鹅》），每条含 `pinyin` 与 `meaning`，按单字拆 token。
- 两个主题直接追加进现有 `topicsByLanguage.en` / `.zh`，不另建数据体系；`LEVELS` 增加 `en-sentence-lv1`、`zh-poem-lv1`（`mode: 'static-order'`、`targetTotal: 4`），其余字段与现有语言关卡一致。
- 静态点选不新增主题，复用任意单选型主题；批次大小取全局 `itemCount` 并夹在 4~12。

#### 14.10.4 代码落点与共享文件钩子

- 新增 `js/modes-static.js`：静态判定内核。`resolve(topic)` 决定走 `static-find` / `static-order` / 交回动态内核；构建排序题（拆 token、拼音对齐、干扰项）；实现两个模式对象并注册进 `modes` 注册表。
- 新增 `js/static-layout.js`：静态布局与交互。负责网格摆放、整批清空、槽位面板、Pointer Events 拖拽、点选替代、错序反馈与过关回调。
- 共享文件只做最小插入：
  - `js/modes.js`：`resolveMode` 开头增加静态解析分支；新增 `registerMode`、`findDisplayText`、`alignPinyins` 导出（find 与静态点选共用显示/拼音规则）。
  - `js/game.js`：`startGame` / `resumeGame` 在静态模式下跳过持续生成；`pickNewTarget` 触发 `renderBatch` 并在静态下关闭战斗机通道；`handleFlyingClick` 返回判定结果并新增 `static-wrong` 分支；换一个/退出/结算清理静态层；题面与重听对 `static-order` 复用拼一拼逻辑。
  - `js/state.js`：`currentMode` 枚举加入 `static-find` / `static-order`；新增持久化字段 `playStyle` 与 `staticOrderStyle`（`drag | tap`，默认 `drag`）。
  - `index.html` / `js/ui.js`：语言菜单加入「🎬 动态 / 🧊 静态」切换条与「静态拼句：拖拽入框 / 依次点泡泡」切换条，并加载两个新脚本。
  - `style.css`：新增 `.play-style-bar` / `.static-order-style-bar`、`.static-layer`、`.static-bubble`、`.static-order-panel/slots/tokens`、`.tap-board` / `.tap-token` 及移动端适配。
- 自动化测试：`tests/static-modes-e2e.mjs`（Node 内置能力 + 无头 Chrome CDP，无需 npm 依赖）。

#### 14.10.5 文字倍率与自动降档（v2.8.1）

泡泡文字统一放大 2 倍，目标是 **x2**；空间不足时按**固定档位**自动降档，而不是让内容溢出或互相压住。

- **统一入口**：`style.css` 的 `:root { --bubble-text-scale: 2 }` 是全站基线；家长侧「文字大小」仍通过 `--font-scale` 在新基线上继续相乘，不被覆盖。
- **档位表集中一处**：`js/spawn.js` 导出 `BUBBLE_TEXT_TIERS = [2, 1.8, 1.6, 1.4]` 与 `MIN_TOUCH_TARGET = 44`，静态布局读取同一份表，布局代码里没有散落的魔法倍率。
- **动态模式**：`dynamicBubbleTier()` 按视口选档（`h ≤ 430 → 1.4`、`w ≤ 350 → 1.6`，其余 `2`），写入 `#game-screen` 的 `--bubble-text-scale`；`resize` 后重算。
- **静态点选**：逐档尝试 `2 → 1.8 → 1.6 → 1.4`，用主题中「最宽/最高」的条目做**确定性**评估（同一视口 + 同一主题结果一致），选第一个能让所有泡泡落在单元格内的档位。所有档位都放不下时：先继续缩小泡泡（不小于 44px 触控目标），仍放不下则**减少同屏泡泡数量**（目标必留，最少 4 个）。
- **静态拖拽**：同样逐档尝试；槽位尺寸跟随对应 token 的真实宽高。最低档仍放不下时**移除干扰 token**（答案 token 全部保留）并允许尺寸回落。
- **字体换行导致的高度变化**：Andika 使用 `font-display: swap`，首帧可能用回退字体测量。批次渲染后补跑幂等重排（`requestAnimationFrame` + 220ms 定时 + `document.fonts.ready` / `loadingdone`），保证长单词换行后不会压到提示栏。
- **可用高度**：`body` / `.screen` / `.stage` 同时声明 `height: 100vh; height: 100dvh;`，移动端浏览器工具栏可见时取真实可用高度；不支持 `dvh` 的浏览器回退 `100vh`。
- **顶部安全区动态测量**：静态布局的可用区 = 容器 rect − 实测顶部占用（`#game-header` / `#target-display` / `#skip-target-btn` 的最低实底 + 12px）− 底部占用（`.mode-hint` / `#skin-badge` 的最高实顶），窗口 `resize` 后重算，不使用硬编码边距。

#### 14.10.6 实测记录（2026-11-30，无头 Chrome）

`node tests/static-modes-e2e.mjs` 共 19 项断言全部通过。交互修复与缩放实测：

**拖拽交互（桌面 1280×800）**

| 场景 | 修复前 | 修复后 |
| --- | --- | --- |
| 槽位最小边长 | 54×62（手机 44×52） | 桌面 124~166×143；手机 68~86×76~93 |
| 第 1 个 token 拖到第 1 槽中心 | 严格包含，边缘常失败 | 成功入槽（吸附半径 `max(56, 1.2×槽宽)`） |
| 在槽位左缘外 20px 松手 | 失败 | 吸附进第 1 槽 |
| 从 token 左缘内 4px 抓起 | 易丢 | 成功入槽 |
| 拖到面板背景松手 | 留在面板下不可拖 | 回到散落区原位，`elementFromPoint` 返回面板背景 |
| 拖动中的层叠 | token 被面板遮挡 | token `z=300, fixed`；tokens 层 `13 > 面板 12` |
| 放入→拖出→再放入 ×3 | — | 三轮均成功，无卡死 |
| 返回 / 暂停按钮 rect | 点击返回进入设置 | 返回 `(15,14,83×46)` 与暂停 `(1211,10,54×54)` 不相交；返回只回菜单，暂停只开暂停面板 |

**三视口 × 三模式（x2 自动降档）**

| 视口 | 模式 | 生效档位 | 每行/布局 | 最小触控目标 | 溢出 | 与顶部栏重叠 |
| --- | --- | --- | --- | --- | --- | --- |
| 390×844 | 静态点选 | 1.6（6 个） | 2 列 × 3 行 | 120px | 无横向滚动 | 0 |
| 390×844 | 静态拖拽 | 2 | 槽位 5 个，token 8 个 | 槽位 68 / token 53.7 | 0 | 0 |
| 390×844 | 动态 find | 2 | 同屏 3~4 个 | 48px | 0 | — |
| 844×390 | 静态点选 | 1.4（6 个） | 6 列 × 1 行 | 69px | 0 | 0 |
| 844×390 | 静态拖拽 | 2 | 槽位 5 个 / token 8 个一行 | 槽位 78 / token 63.7 | 0 | 0 |
| 844×390 | 动态 find | 1.4 | 同屏约 7 个 | 75px | 0 | — |
| 820×1180 | 静态点选 | 2（6 个） | 2 列 × 3 行 | 140px | 0 | 0 |
| 820×1180 | 静态拖拽 | 2 | 槽位 5 个 / token 8 个 | 槽位 124 / token 110 | 0 | 0 |
| 820×1180 | 动态 find | 2 | 同屏约 11 个 | 73px | 0 | — |

**降档原因**：390 宽按 x2 时 2 列单元格放不下「emoji + 长词/拼音」的完整高度，降到 1.6；844×390 高度极紧，6 个泡泡按 x2 会压到提示栏，降到 1.4；820×1180 与 390 的静态拖拽均能保持 x2。390 宽的最长英文词（`sandwich` / `icecream`，8 字符）在 1.4 档下按字符换行（`Sand/wich`），文字 rect 未超出泡泡、泡泡未越出舞台，属于「放不下就缩小/换行」的既定取舍。

**回归**：静态点选 2 秒内 rect 完全一致；点错不换批；点对后 120ms 内清空并在 1.4s 后换新批；排序错序可重排；点击返回只回菜单、不再进入设置；动态 `find` 仍持续生成与漂移；控制台错误 0。

#### 14.10.7 静态点击拼句实测（v2.8.2，无头 Chrome）

在 1280×800 下用《静夜思》「床前明月光」验证进度规则：

| 操作 | 期望 | 实测 |
| --- | --- | --- |
| 按序点对第 1 个「床」 | 进度 1、槽位 1 填入、其余泡泡不动 | index=1，槽位「床」，其余 7 个 token rect 变化 0px |
| 故意点错 | 进度仍 1、槽位保留 | index=1，槽位仍「床」，`wrongAttempts +1` |
| 停留 5 秒 | 进度仍 1 | index=1，槽位仍「床」 |
| 暂停 → 恢复 | 进度仍 1 | paused=true/index=1；恢复后 index=1、槽位保留 |
| 点「换一个」（跳过） | 新句子、进度归 0 | 目标「床前明月光」→「疑是地上霜」，index=0，槽位全空 |
| 按序点齐 5 个 | 过关、槽位全绿 | `correctOnce +1`，5 槽 `correct=true`，index=5 |
| 过关 1.7 秒后 | 清屏换下一句 | 目标换新，index=0，点击泡泡区重建 |
| CDP 触摸点击（390×844） | 推进进度 | 首次触摸点「I」→ index=1；token 72×65、138×65，均 ≥44px |

回归：静态拖拽仍可拖入槽位、动态 `find` 正常生成；`tests/static-modes-e2e.mjs` **19/19 PASS**；控制台错误 0。

已知限制：

- **横屏动态模式**：844×390 下动态 `find` 的卡片较大（x1.4 仍约 75px 高），可用 Y 轨道少，同车道瞬时重叠约 9~11 对。这是动态漂移本身的特性，静态模式不受影响。若需进一步改善，可在矮视口减少同屏生成数（`computeTiming` 的 `effectiveCount`）或将 `topSafe` 改为动态测量。
- 极窄屏（< 340px）时静态点名/排序可能触发「减少同屏数量」兜底，批次泡泡数会少于 `itemCount`，但保证目标仍在。
- 超长 token（> 12 字符）在手机竖屏仍会按字符换行；当前英语数据最长 8 字符，未触发该边界。
- 静态排序每批只出一道题，`targetTotal` 固定为 4；尚未按诗句长度分难度档。
- 静态模式下战斗机皮肤通道被主动关闭，避免两套点击/命中同时生效。
- 排序支持 Enter/Space 选中、点槽位放置；点击拼句支持 Enter/Space 直接点按；纯键盘拖拽路径仍未实现。

---

### 14.11 动态泡泡独立基准速度（v2.8.3）

与 14.10 的静态玩法无关，只作用于持续生成引擎（`js/spawn.js`）。

#### 14.11.1 速度系数

- **区间**：`[0.8771, 1.1402]`，`max / min = 1.3`（乘性对称：`max = √1.3`、`min = 1/√1.3`，整体平均速度仍为 1）。
- **为什么不是 `[0.85, 1.15]`**：用户口述该区间「最大/最小 = 1.3」，但 `1.15 / 0.85 ≈ 1.353`，会违反「任意两者速度比 ≤ 1.3」的硬约束，因此按 √1.3 收缩。
- **取值方式**：区间内**均匀分布**，不刻意避开贴边。区间本身只有 ±14%，截断反而会让快慢分布失真；极端值也正好受 1.3 上限保护。
- **常量位置**：`js/config.js` 的 `BUBBLE_SPEED`（`min` / `max` / `maxRatio`）。

#### 14.11.2 与既有机制的叠加关系（最容易出错的地方）

```
playbackRate = 基准速率 × 临近减速乘子
基准速率      = spawnDuration / 当前速度档时长 × 个体系数
个体系数      = [0.8771, 1.1402] 内均匀抽取（生成时固定，写入 dataset.speedFactor）
临近减速乘子  = [0.35, 1]（只作用于指针/触摸附近的泡泡，移开平滑回到 1）
```

- **30% 只管基准速度**：临近减速是独立的第二个乘子（`_proxRate`），只改变指针附近气泡的视觉速度，不参与「任意两个泡泡基准速度比 ≤ 1.3」的计算，也不影响 Y/命中判定。
- **速度档 / 关卡速度**：作为整体基准。改速度档时用 `spawnDur / newDur` 换算在飞对象，再乘各自的 `_speedFactor`；不会重新随机系数，也不会重置位置。
- **暂停**：沿用 `animation-play-state: paused`。`_speedFactor` 存在元素上，恢复后系数、基准速率、当前位置都不变。
- **静态模式**：`static-layout.js` 自建 `.static-bubble` / `.tap-token`，不经过 `spawn`，因此没有 `data-speed-factor`、没有飞行动画，也不会被随机速度影响（实测：静态层 `factors=[]`、`anims=[]`）。

#### 14.11.3 超车与 Y 避让

- **同车道超车防护 `laneSpeedCap`**（`js/spawn.js`）：生成新泡泡时，若同车道（生成 top 相差 < 0.8 × 视觉高度）已有泡泡，且按当前进度会在对方出屏前追上，则把新泡泡系数压到「刚好追不上」的上限：

  ```
  f_new ≤ f_old × (1 + W / D) / (1 - p_old)
  ```

  `W` 为对方渲染宽度，`D = 100vw + 200px`（与 CSS 关键帧总位移一致），`p_old` 为动画当前进度。该约束只作用于生成时刻，**不缩小 30% 区间**；临近减速不参与该公式。
- **Y 避让**：20 次随机候选中优先取与最近 8 个生成点都拉开 `gapPct` 的位置；若全部不满足（泡泡多、可用轨道少），取「最小间距最大」的候选，避免扎堆。
- **残余重叠**：同屏 20 个泡泡时，按 1280px 宽、10 秒穿越计算，平均间距只有约 74px，小于泡泡宽度（约 180~230px），重叠是密度本身决定的，不是速度差造成的。实测同车道重叠事件从优化前的 114 次/60 秒降到 **5 次/60 秒（常规 6 个）**；20 个压力场景 57 次/20 秒、最长 10.5 秒。处理策略是「允许短暂重叠，但命中判定取最近泡泡 + 72px 容错」，不通过压缩速度差来回避。

#### 14.11.4 修复：飞行物中途反向（用户 bug）

- **根因**：`style.css` 的 `@keyframes walkLeft` 把 `0%` 与 `100%` 都写成 `translateX(0)`，只有 `50%` 在 `-50vw - 100px`；`animation-fill-mode: forwards` 下，后半程等于原路返回。沙漠皮肤（`creature-walk`）触发，皮肤每局随机，所以表现为「有时」反向。与速度档、临近减速、暂停无关（动画从未重建，`playbackRate` 恒为正）。
- **修法**：`walkLeft` 改为 `0% → 50% → 100%` 单调向左（保留左右摇摆的 `rotate`），终点与其它动作一致为 `-100vw - 200px`。
- **实测**：以 100ms 采样 `getComputedStyle().transform` 的 `m41`，`x` 增大即记一次反向；沙漠皮肤自然飞行 60 秒，修复前 **1689 次**，修复后自然飞行 / 中途改速度档（3→5→2）/ 鼠标靠近触发临近减速 / 暂停再恢复各 60 秒均为 **0 次**。

---

## 15. 结论

- **是否要改成动态网站**：建议——但建议**分阶段**：先做"动态架构"（模块化内容/进度），
  再做"动态部署"（后端）。
- **现在最该做**：把 LEVELS / SOUND_PACKS / SKINS 等抽成 config/content，
  为 P1~P4 铺路。

---

*本文档后续随 Phase 实施更新。*
