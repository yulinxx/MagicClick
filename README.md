# MagicClick / 趣味学习乐园 FunnyType

> 面向 8 岁以下儿童的识字 / 识词网页游戏：听发音，点中正确的字母、汉字或词语，累计金币并通关。

当前仓库是 **Vite + TypeScript + 原生 DOM** 的纯前端项目，无需后端即可运行。内容由 `scripts/generate-data.cjs` 离线生成，存放在 `data/manifest.json` 与按级拆分的 JSON 中；`vite build` 只负责拷贝，不重新生成题库。

> 在线地址：当前未提供固定公网地址；`npm run build` 生成的 `dist/` 可部署到任意静态托管。不要把仓库源码目录直接当作静态站点发布。

---

## 快速开始

需要 Node.js 18+。

### Windows PowerShell 用户

PowerShell 默认的脚本执行策略会拦截 `npm.ps1`，推荐统一使用 `npm.cmd`：

```powershell
npm.cmd install     # 首次安装依赖（之后不需要重复执行）
npm.cmd run dev     # 开发服务器，默认 http://127.0.0.1:5173
npm.cmd run build   # 构建生产版本到 dist/
npm.cmd run preview # 本地预览 dist/
```

### macOS / Linux / Git Bash 用户

```bash
npm install        # 首次安装依赖
npm run dev        # http://127.0.0.1:5173
npm run build      # 输出 dist/
npm run preview    # 预览 dist/
```

> 入口是 `index.html` 里的 `<script type="module" src="/src/main.ts">`，**不能双击 `index.html` 用 `file://` 打开**；请使用 `npm run dev` 或构建后的 HTTP 服务。

### 端口被占用

Vite 会自动探测并切换端口（如 5174、5175），终端会显示实际访问地址。如需固定端口，可在 `vite.config.ts` 中设置 `server.port`。

### 常用命令

| 命令 | 作用 |
|------|------|
| `npm run dev` | Vite 开发服务器 |
| `npm run build` | 生产构建到 `dist/` |
| `npm run preview` | 预览 `dist/` |
| `npm run data` | 重新生成 `data/*.json`、`data/manifest.json`、`js/trad-map.js` |
| `npm run check` | 校验数据（拼音、繁体、重复、数量、空填充） |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Node 内置测试（领域/数据单测） |
| `npm run e2e` | 先 `vite build`，再用无头 Chrome + CDP 跑真实点击 E2E |

E2E 需要本机安装 Chrome；可用 `CHROME_PATH` 指定路径。CI 配置见 `.github/workflows/ci.yml`。

---

## 技术栈

- **Vite 5**：开发服务器、生产构建、静态资源与 `data/` 拷贝。
- **TypeScript（strict）**：`src/main.ts` 启动入口、`js/app.ts` 根命名空间；运行时仍保留 `window.App` / `App.register` 兼容层，便于逐步收敛为显式 `export`。
- **原生 DOM / CSS**：无 React/Vue 等运行时框架。
- **Web Speech API**：`speechSynthesis` 语音朗读；**Web Audio API**：答对/答错音效。
- **数据生成依赖**：`pinyin-pro`（拼音）、`opencc-js`（简繁）；只在 `npm run data` 时使用，不进入浏览器运行时。
- **localStorage**：金币、设置、关卡进度、错词本等本地数据。
- **GitHub Actions**：单测 + 数据校验 + 类型检查 + 构建，以及独立 E2E job。

---

## 目录结构

```text
MagicClick/
├── index.html              # 单页 DOM：欢迎屏 / 语言菜单 / 游戏 / 暂停 / 结算 / 设置
├── src/main.ts             # 唯一启动入口：按顺序 import 全部运行时模块并 App.init()
├── js/
│   ├── app.ts              # window.App 注册中心 / 依赖装配 / manifest → LEVELS
│   ├── config.js           # 皮肤、声音、速度、音效包、星级阈值、种子关卡配置
│   ├── data-loader.js      # manifest + 按级 JSON 加载；file:// 时回退 data.js 种子
│   ├── content.js          # 学科 / 类别 / 关卡 / 主题查询
│   ├── state.js            # 统一状态、校验、localStorage 持久化
│   ├── progress.js         # 星级 / 最高分 / 通关 / 易错词
│   ├── modes.js            # 动态内核：find / build / match / pair-word
│   ├── modes-static.js     # 静态内核：static-find / static-order
│   ├── static-layout.js    # 静态网格、槽位、拖拽、点选布局
│   ├── spawn.js            # 动态飞行物生成、回收、临近减速
│   ├── game.js             # 游戏状态机与答题分发
│   ├── fighter.js          # 战斗机输入 / 导弹碰撞
│   ├── ui.js               # 屏幕切换、菜单、设置、暂停、级数选择器
│   ├── audio.js / effects.js / render.js / visuals.js / utils*.js
│   └── skins/              # 7 个场景皮肤
├── data/
│   ├── manifest.json       # 唯一内容索引：主题、级数、文件、数量
│   └── zh|en/*_L*.json     # 按级拆分的内容
├── scripts/
│   ├── generate-data.cjs   # 从 scripts/sources/ 生成数据与 trad-map
│   ├── check-data.cjs      # 数据校验
│   └── sources/            # 原始语料（大文件按 .gitignore 不上传）
├── tests/
│   ├── unit.test.mjs       # node --test 单测
│   └── static-modes-e2e.mjs
├── public/                 # favicon 等公共静态资源；data/ 由构建插件拷入 dist/data/
├── vite.config.ts / tsconfig.json / package.json
└── docs/ARCHITECTURE.md    # 当前实现架构；架构.md 为产品/演进方案
```

---

## 内容与数据链路

1. `scripts/sources/` 保存原始语料（常用字表、词表、成语、字典等，大文件不上传）。
2. `npm run data` 生成：
   - `data/manifest.json`：主题 canonical id、级数、文件、数量；
   - `data/zh/*.json`、`data/en/*.json`：按级拆分的内容；
   - `js/trad-map.js`：数据生成时同步生成的简繁映射。
3. 运行时 `DataLoader` 先读 manifest，再按需 `fetch` 当前级；随机级用 `loadRange` 合并全部级。
4. `data.js` 只作 **file:// / 网络失败时的种子兜底**，不再承载完整题库。
5. 启动时 `rebuildLevelsFromManifest()` 用 manifest 重建 `config.LEVELS`，关卡目标数按级递增并受词库规模限制。

### 当前内容规模（以 `data/manifest.json` 为准）

| 语言 | 主题 | 条目数 | 级数 |
|------|------|-------:|-----:|
| 中文 | 学汉字 | 3488 | 18 |
| 中文 | 学词语 | 1459 | 8 |
| 中文 | 学反义词 | 64 | 2 |
| 中文 | 学同义词 | 50 | 1 |
| 中文 | 学成语 | 465 | 5 |
| 中文 | 词句组合 | 24 | 1 |
| 中文 | 学古诗 | 19 | 1 |
| 中文 | 学拼音 | 81 | 3 |
| 中文 | 学数字（初级 0–9 / 一百以内 / 一千以内 / 正负数与小数 / 分数百分数） | 1499 | 5 |
| 英语 | 学字母 | 26 | 1 |
| 英语 | 学单词 | 144 | 1 |
| 英语 | 数字·星期·月份 | 36 | 1 |
| 英语 | 日常口语 | 44 | 1 |

合计约 7.4k 条；数字会随数据生成脚本变化，请以 manifest 为准。

---

## 玩法

### 四种动态内核

| 内核 | 适用内容 | 规则 |
|------|----------|------|
| `find` | 字母、拼音、汉字、数字、英文单词 | 点中与当前目标文本相同的飞行物 |
| `build` | 词语、成语、词句 | 按顺序点出每个字/词，全部正确才算一次命中 |
| `match` | 反义词、同义词 | 题面给提示字，点出与之配对的答案字 |
| `pair-word` | 拼词语（中文两字词/三字词 / 英文复合词） | **只提示一个字/词**，从多个选项中选出另外能正确组合成完整词语的**一个或两个字/词**：两字词提示1选1；三字词提示1**按顺序选2**。随机提示位置；干扰项绝不与已选凑成别的词。选中中间一个→`pair-word-step`，选齐→`match-correct`，点错→`match-wrong`；**拼写正确后念出当前拼写正确的完整词语**（`announcePairWord`，中英 zh-CN/en-US，把换题顺延到念完） |

`modes.resolveMode(topic)` 按 `type` / `playMode` 自动选择内核，主题数据不需要手写模式映射。

### 拼词语（`pair-word`）

`zh-word-pairs` / `en-word-pairs` 主题（playType `word-pair`）固定走 `pair-word` 内核，**不被静态点选 / 随机玩法接管**，并支持**级数选择**。每条题目形如：

```json
{ "text": "太阳", "pinyin": "tài yáng", "left": "太", "right": "阳",
  "leftPinyin": "tài", "rightPinyin": "yáng", "blockedLeft": [], "blockedRight": [] }
```

- 中文：从已生成的两字词（`data/zh/words_L*.json`）拆成两个字；去掉两字相同（爸爸/妈妈…）与缺拼音的词；
- 英文：`scripts/sources/en_compounds.tsv` 手工维护的儿童常见复合词（sun+flower=sunflower、hot+dog=hotdog…）；
- `blockedLeft` / `blockedRight`：与本半还能凑成别的词的“另一半”，出题时不能当干扰项；
- 数据由 `scripts/gen-word-pairs.cjs` 生成（`node scripts/gen-word-pairs.cjs`，或 `npm run data`）。

### 学汉字：答对后报组词

「学汉字」的单个字答对后，会从该字预留的 **2–5 个组词**里随机选一个朗读，帮助孩子理解这个字能用在哪些词里（例如「时」→ 时间 / 时候 / 时代…）。组词读音与该字在题库中的拼音严格对应，多音字不会串音：如「乐[lè]」只会报 快乐 / 乐趣 / 乐园，不会报「音乐[yuè]」。

组词数据在生成阶段由 `scripts/generate-char-words.cjs` 产出（`node scripts/generate-char-words.cjs`），写入 `data/zh/chars_L*.json` 每个条目的 `words` 字段；运行时的报词逻辑在 `js/game.js` 的答对分支（`announceCharWord`）。动态 / 静态点选玩法都生效。

### 学拼音：按标准拼音来拼读 + 答对后报相关词语

- **语音播放按标准拼音来拼读**：题面朗读 `dataset.speakText` = 拼音本身（标准音节/声母/韵母，如 `en`、`ang`、`zhi`），**不读示例汉字**；音频缺失时的 TTS 回退（`audioFallback`）也只回退到“标准拼音文本”，不会回退成示例汉字（例如 pinyin「en」不会读成「mén」，pinyin「g」不会读成「gē」）。中文本地拼音音频 `assets/audio/zh-pinyin/` 按音节键查找，缺失则用系统语音读标准拼音。见 `modes.speakTextFor` + `game.updateTargetDisplay`（`standardPinyin`）。
- **答对后再报一个相关词语**：拼音答对后，从该拼音的 `words` 里**随机播放一个**，让小朋友知道这个拼音用于什么用途；每个拼音提供**多个**相关词（`scripts/gen-pinyin-words.cjs`，`node scripts/gen-pinyin-words.cjs`），报词在 success 音效后播放、换题顺延，不被下一题朗读打断。与学汉字报组词共用 `announceCharWord`。

### 静态玩法

语言菜单可切换「动态 / 静态」：

- **静态点选 `static-find`**：固定网格泡泡，必含目标；点对整屏清空换下一批，点错只反馈不换批。
- **静态排序 `static-order`**：用于有序内容（古诗、日常口语、成语、词语）。游戏内「呈现方式」可选：
  - `点击`：按顺序点 token 入槽；
  - `拖拽`：把 token 拖入槽位；
  - `动态`：回到持续生成的 `build` 流水线。
- 有序主题的呈现方式持久化在 `orderedStyle`；静态点选由全局 `playStyle=static` 控制。
- 点错、等待、暂停都不会回退已完成进度；只有换题或「换一个」会重置。

### 数学闯关

- 数学菜单提供「数学闯关」「九九乘法表」「每日挑战」「错题星球」入口。
- 「九九乘法表」从 1–9 的 45 条乘法口诀中随机抽题，每局至少 15 题，点出正确的得数。
- 计算范围按小学/初中口算设置：大数乘法最多两位数×一位数，小数最多一位，分数以同分母或简单异分母为主。
- 数学题面常驻显示算式，语音只朗读当前算式；答错会记入错题星球。
- 数学题池按“热身 → 主战 → Boss”生成；每日挑战与错题复习沿用同一套答题/计分流程。

### 战斗机模式

- 语言菜单顶部有「战斗机模式」开关；开启后点任意主题即进入战斗机模式。
- 战斗机模式**固定使用动态玩法**：即使菜单选了静态、或有序主题选了点击/拖拽，也会走动态内核，不会出现「选了战斗机却被静默关闭」。
- 战斗机模式下隐藏「呈现方式」切换；退出/结算后自动关闭战斗机，普通玩法恢复原有设置。

### 关卡与进度

- 有级数的主题在游戏内显示「级数」糖葫芦：选择具体级或「随机」。
- 「随机」会合并该主题全部级；切级会重新加载对应词库并重开本关。
- 每局目标数来自关卡配置（`targetTotal`），所有关卡最低 15 题，过关线默认 90%。
- 结算准确率 = `答对 / (答对 + 主动点错 + 跳过)`；漏点不计入分母。
- 星级阈值：≥90% 三星、≥70% 二星、≥50% 一星。
- 每次答对金币 `2 + floor(streak / 3)`；答错只清连击并记入错词本，不扣金币。

### 暂停与设置

- `Space` 暂停/继续，`R` 重听当前目标。
- 暂停面板可调数量、速度、字号、飞行物大小、声音角色，并支持继续 / 重开本关 / 退出。
- 设置范围与默认值：

| 设置 | 范围 | 默认 |
|------|------|------|
| 飞行物数量 | 1–20 | 5 |
| 飞行速度 | 1–5 | 3（中） |
| 文字大小 | 6–14 | 10 |
| 飞行物大小 | 8–30 | 20 |
| 声音角色 | 8 种 | 老师·女声 |

设置与金币等写入 `localStorage`，键名统一由 `STATE_STRUCTURE` 管理。

---

## 测试与 CI

- `npm test`：23 项单测。
- `npm run e2e`：真实浏览器点击 33 项断言，覆盖：
  - 首页 / 语言菜单 / 主题卡 / 级数选择器；
  - 数学菜单与「九九乘法表」随机练习；
  - 动态点选、拼句、配对；
  - 静态点选、静态拖拽、静态点击拼句；
  - 暂停 / 继续 / 重开 / 快捷键；
  - 简繁切换、设置滑块、战斗机模式；
  - 随机级切换呈现方式后仍保持随机级；
  - 静态玩法下开战斗机仍保持战斗机且走动态玩法；
  - 控制台零错误。
- `npm run check`：数据真实性校验（拼音、繁体、重复、数量、非填充）。
- CI 在 push / PR 时执行单测、数据校验、类型检查、构建和 E2E。

---

## 部署

### 构建

```powershell
# Windows PowerShell
npm.cmd run build
```

```bash
# macOS / Linux
npm run build
```

构建产物在 `dist/`，可部署到 GitHub Pages、Netlify、Vercel、Cloudflare Pages 或任意静态服务器。`data/` 会在构建时进入 `dist/data/`，运行时通过 `data/manifest.json` 按需加载。

### 本地用 Nginx / IIS 等静态服务器托管 dist/

以 Nginx 为例：

```nginx
server {
    listen 80;
    server_name localhost;
    root C:/path/to/MagicClick/dist;
    index index.html;
    location / { try_files $uri $uri/ /index.html; }
}
```

### 直接预览

```powershell
npm.cmd run preview   # 等价于启动 vite preview，默认 http://127.0.0.1:4173
```

> 当前仓库没有写入固定线上地址；部署后请以实际平台地址为准。

---

## 扩展点

| 想做什么 | 改哪里 |
|----------|--------|
| 加内容主题 | `data/manifest.json` + `scripts/generate-data.cjs` 的数据映射；主题卡由 manifest 自动生成 |
| 加声音角色 | `js/config.js` 的 `VOICE_PROFILES` |
| 加皮肤 | `js/skins/` 新建并注册，`style.css` 补动画/配色 |
| 调过关标准 | 关卡 `targetTotal` / `passRate`；星级阈值在 `config.STAR_RULES` |
| 调飞行速度 | `config.SPEED_MAP`、`config.BUBBLE_SPEED` |
| 调不重叠 / 减速 | `js/spawn.js`、`config.PROXIMITY_ASSIST` |
| 加新玩法内核 | 在 `js/modes.js` 注册模式，并补齐 `init / pickSpawn / handleClick / handleMissed` |

更完整的模块边界、数据模型和后续后端规划见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 与 [架构.md](架构.md)。

---

## 许可证

MIT License。
