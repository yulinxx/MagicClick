# MagicClick / 趣味学习乐园 FunnyType

> 面向 3–8 岁儿童的识字 / 识词 / 口算网页游戏：听发音，点中正确的字母、汉字、词语或得数，累计金币并通关。

当前仓库是 **Vite + TypeScript + 原生 DOM** 的纯前端项目，无需后端即可运行。内容由 `scripts/generate-data.cjs` 离线生成，存放在 `data/manifest.json` 与按级拆分的 JSON 中；`vite build` 只负责拷贝，不重新生成题库。

> 在线地址：仓库开启 GitHub Pages 后，`main` 分支会自动发布到 `https://yulinxx.github.io/MagicClick/`；`npm run build` 生成的 `dist/` 也可部署到任意静态托管。不要把仓库源码目录直接当作静态站点发布。

---

## 快速开始

需要 Node.js 22+（与 CI、`.nvmrc` 保持一致）。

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
| `npm run grades` | 生成「幼儿园 → 初三」10 个年级：累计词池用 `sliceTo`；英语单词/句子/复合词、拼词语等用逐年级独立文件 |
| `npm run check` | 校验数据（拼音、繁体、重复、数量、空填充） |
| `npm run check:audio` | 按 `assets/audio/index.json` 校验全部录音清单引用存在且非空 |
| `npm run check:audio:tracked` | 用 Git 跟踪清单确认录音清单和引用文件都已入库 |
| `npm run test:tts` | 安装并测试 `services/tts-cache` 子服务 |
| `npm run smoke:release` | 检查 `dist/` 的页面资源、全部关卡数据和录音完整性 |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Node 内置测试（领域 / 数据 / 需求回归） |
| `npm run test:requirements` | 当前功能 / 音频需求专项回归 |
| `npm run e2e` | 先 `vite build`，再用无头 Chrome + CDP 跑真实点击 E2E |
| `npm run verify` | **一键完整验证**：数据 + 音频 + 依赖边界 + 单测 + 类型 + 领域/TTS 测试 + 主 E2E + 对话 E2E + 构建冒烟 |
| `npm run speech:missing` | 增量生成缺失语音（不覆盖已有录音） |
| `npm run kid-scan` | 儿童可用性扫描（字号、热区、遮挡） |

E2E 需要本机安装 Chrome；会自动查找 Chrome / Chromium / Edge，也可用 `CHROME_PATH` 指定路径，`E2E_SERVE_ROOT` 可指定要托管的构建目录。`verify` 会通过 `npm --prefix services/tts-cache ci` 安装 TTS 子服务依赖；只想跑主站测试时可使用 `npm test`、`npm run test:domain` 或 `npm run e2e`。CI 配置见 `.github/workflows/ci.yml`；完整说明见 [`docs/TESTING.md`](docs/TESTING.md)。

---

## 技术栈

- **Vite 5**：开发服务器、生产构建、静态资源与 `data/` 拷贝。
- **TypeScript（strict）**：`src/main.ts` 启动入口、`js/app.ts` 根命名空间；运行时仍保留 `window.App` / `App.register` 兼容层，便于逐步收敛为显式 `export`。
- **原生 DOM / CSS**：无 React/Vue 等运行时框架。
- **语音**：本地预生成录音（`assets/audio/`，manifest + mp3，随 Git 管理并由构建复制）；未配置远程端点时优先查本地录音，缺失或播放失败回退浏览器 `speechSynthesis`。可选配置远程 `/speak` TTS 缓存服务（`services/tts-cache`，按需合成、命中不重复计费、支持上线前批量预生成），配置端点后远程优先。详见 [`docs/TTS语音方案.md`](docs/TTS语音方案.md) 与 [`docs/RESOURCES.md`](docs/RESOURCES.md)。**Web Audio API**：答对/答错音效（振荡器现场合成，无音频文件）。
- **数据生成依赖**：`pinyin-pro`（拼音）、`opencc-js`（简繁）；只在 `npm run data` 时使用，不进入浏览器运行时。
- **localStorage**：金币、设置、关卡进度、错词本等本地数据。
- **GitHub Actions（CI/CD）**：push / PR 推送时运行数据校验、领域检查、类型检查、单测、构建与浏览器 E2E；`main` 分支全部通过后自动发布到 GitHub Pages。

---

## 目录结构

```text
MagicClick/
├── index.html              # 单页 DOM：欢迎屏 / 语言菜单 / 游戏 / 暂停 / 结算 / 设置
├── tokens.css              # 设计令牌单一来源 + @layer 层叠顺序
├── pnpm-workspace.yaml     # pnpm workspace：根包 + packages/* + services/*
├── src/main.ts             # 唯一组合根：装配端口、懒加载边界与 App.init()
├── js/
│   ├── app.ts              # window.App 注册中心 / 依赖装配 / manifest → LEVELS
│   ├── config.js           # 皮肤、声音、速度、音效包、星级阈值、种子关卡配置
│   ├── data-loader.js      # manifest + 按级 JSON 加载；file:// 时回退 data.js 种子
│   ├── content.js          # 内容仓库 repository：主题 / 元信息 / 关卡 / 菜单查询
│   ├── events.js           # EventBus + EVENTS 事件常量表（事件名唯一来源）
│   ├── state.js            # 统一状态、校验、localStorage 持久化
│   ├── progress.js         # 星级 / 最高分 / 通关 / 易错词
│   ├── modes.js            # 动态内核：find / build / match / pair-word + 拓展变体
│   ├── modes-static.js     # 静态内核：static-find / static-order
│   ├── static-layout.js    # 静态网格、槽位、题面渲染与判定（指针交互已拆出）
│   ├── order-interactions.mjs # 静态拼句的选中 / 拖拽 / 吸附 / 回放控制器
│   ├── screen-probe.js     # 视口可见性探测：可见飞行元素 / 可见文本集合
│   ├── spawn.js            # 动态飞行物生成、轨道与生命周期
│   ├── proximity-assist.mjs # 悬停减速：只改 playbackRate，不改时长或几何
│   ├── game.js             # 游戏状态机与答题分发
│   ├── math.js             # 数学会话：学习报告、数学菜单
│   ├── math-gen.js         # 数学题生成：口算 / 九九乘法表 / 错题池 / 每日挑战
│   ├── fighter.js          # 战斗机输入 / 导弹碰撞（当前无入口，保留实现）
│   ├── ui.js               # 屏幕切换、菜单、设置、级数选择器
│   ├── ui-screens.mjs      # 屏幕 mount(el, props) / unmount() 契约与内置屏幕定义
│   ├── audio.js / effects.js / render.js / visuals.js / utils*.js
│   └── skins/              # 12 个场景皮肤（每局随机）
├── data/
│   ├── manifest.json       # 唯一内容索引：主题、级数、文件、数量
│   ├── zh|en/*_L*.json     # 按级拆分的内容
│   └── zh|en/*_grade-pool.json  # 累计年级词池（10 级用 sliceTo 取累计前缀；独立分级主题用 *_L01…L10）
├── assets/
│   ├── audio/              # 本地发音：en-alphabet / en-words / en-sentences / zh-pinyin（每条含 female/ male/）
│   ├── twemoji/            # 泡泡图形素材（CC BY 4.0）
│   └── fonts/              # Andika
├── scripts/
│   ├── generate-data.cjs   # 从 scripts/sources/ 生成数据与 trad-map
│   ├── grade-levels.cjs    # 生成「幼儿园 → 初三」10 个年级词表 / 句单
│   ├── gen-word-pairs.cjs / gen-pinyin-words.cjs / generate-char-words.cjs
│   ├── check-data.cjs      # 数据校验
│   ├── kid-scan.cjs        # 儿童可用性扫描
│   └── sources/            # 原始语料；缺失项与恢复限制见 docs/RESOURCES.md
├── tests/
│   ├── unit.test.mjs       # node --test 单测
│   ├── release-tools.test.mjs # 音频完整性检查的反例测试
│   └── static-modes-e2e.mjs
├── public/                 # favicon 等公共静态资源；data/、assets/twemoji、assets/audio 由构建插件拷入 dist/
├── services/
│   ├── tts-cache/          # 可选远程 TTS 缓存服务
│   └── api/                # 服务端权威进度骨架（后续 NestJS + Prisma 落点）
├── vite.config.ts / vitest.config.ts / tsconfig.json / package.json
└── docs/                   # 当前架构、演进方案、测试、资源与发布文档
```

---

## 内容与数据链路

1. `scripts/sources/` 保存已入库的原始语料；三个缺失的扩展输入及完整重建限制见 [资源说明](docs/RESOURCES.md)。
2. `npm run data` 生成：
   - `data/manifest.json`：主题 canonical id、级数、文件、数量；
   - `data/zh/*.json`、`data/en/*.json`：按级拆分的内容；
   - `js/trad-map.js`：数据生成时同步生成的简繁映射。
3. 运行时 `content.repository` 先读 manifest，再按需 `fetch` 当前级；随机级用 `range` 合并全部级。
   业务模块统一从 `App.get('content').repository` 取数据，`window.DataLoader` 仅作为底层实现存在。
4. `data.js` 只作 **file:// / 网络失败时的种子兜底**，不再承载完整题库。
5. `npm run grades` 为汉字 / 成语 / 反义词 / 同义词 / 词句 / 古诗 / 学词语 / 常用词 / 英语单词 / 日常口语 / 中英文拼词语 / 复合词等主题生成「幼儿园 → 初三」10 个等级。累计词池用 `sliceTo` 取累计前缀；英语单词、日常口语、复合词、中英文拼词语等独立分级主题每级一个文件，不重复灌水。字母、拼音、数字等技能阶梯保留天然分段并补充年级标签。
6. 启动时 `rebuildLevelsFromManifest()` 用 manifest 重建 `config.LEVELS`，关卡目标数按级递增并受词库规模限制。

### 当前内容规模（以 `data/manifest.json` 为准）

| 语言 | 主题 | 条目数 | 级数 |
|------|------|-------:|-----:|
| 中文 | 学汉字 | 3487 | 10 |
| 中文 | 学词语 | 1605 | 10 |
| 中文 | 拼词语 | 466 | 10 |
| 中文 | 学数字（数学菜单入口，不在语言菜单显示） | 1538 | 7 |
| 中文 | 学近反义词 | 118 | 10 |
| 中文 | 学拼音 | 61 | 3 |
| 中文 | 学同义词 | 102 | 10 |
| 中文 | 学成语 | 68 | 10 |
| 中文 | 词句组合 | 151 | 10 |
| 中文 | 学古诗 | 18 | 10 |
| 英语 | 学字母（小写 / 大写 / 随机；幼儿园→二年级） | 78 | 3 |
| 英语 | 学单词 | 721 | 10 |
| 英语 | Word Combining（拼词语） | 138 | 10 |
| 英语 | 日常口语 | 252 | 10 |
| 英语 | 数字·时间·常用词 | 275 | 10 |
| 英语 | 对话 | 99 | 11 |

合计 **9,177 条**（按上表各主题 `totalItems` 相加）；数字会随题库内容变化，准确值以 `data/manifest.json` 为准。

> **「10 级」的含义**：主词汇 / 句子主题从幼儿园到初三（初一=G7 / 初二=G8 / 初三=G9）。累计词池（汉字、成语、反义词、同义词、词句、古诗、学词语、常用词等）的 10 个级指向同一份数据，靠 `sliceTo` 取累计前缀；独立分级（英语单词、日常口语、复合词、中英文拼词语等）每级一个文件。所有分级都有 `grade` / `anchor` 标签；幼儿园最简单，初三最难，不循环填充；英语句子每级独立且平均句长逐级提升。
>
> **学数字**：`hiddenInMenu`，入口已移到数学菜单；题库仍是 `zh/numbers` 的 7 级。
>
> **统计口径**：上表按 `manifest.json` 的 `totalItems` 和 `levels.length` 整理；同一词池的不同分级通过 `sliceTo` 取前缀，不能把各级 `count` 相加当作主题总量。
>
> **学成语**：按 `scripts/kid-idioms.cjs` 的「儿童启蒙白名单」起步（47 条），现另有 21 条常见、好懂的四字成语，合计 68 条，不是全量成语库。

---

## 玩法

> 完整的页面地图、一局时间线、设置项与一致性规范见 [docs/玩法总览与体验一致性规范.md](docs/玩法总览与体验一致性规范.md)。该文档含历史评审意见，当前行为以本 README、当前实现架构和代码为准。本节只保留开发需要的规则要点。

### 四个动态内核

| 内核 | 适用内容 | 规则 |
|------|----------|------|
| `find` | 字母、拼音、汉字、数字、英文单词 | 点中与当前目标文本相同的飞行物 |
| `build` | 词语、成语、词句 | 按顺序点出每个字/词，全部正确才算一次命中 |
| `match` | 反义词、同义词 | 题面给提示字，点出与之配对的答案字 |
| `pair-word` | 拼词语（中文两字词/三字词 / 英文复合词） | **只提示一个字/词**，从多个选项中选出另外能正确组合成完整词语的**一个或两个字/词**：两字词提示1选1；三字词提示1**按顺序选2**。随机提示位置；干扰项绝不与已选凑成别的词。选中中间一个→判定 `PARTIAL`，选齐→判定 `CORRECT`，点错→判定 `WRONG`；**拼写正确后念出当前拼写正确的完整词语**（`announcePairWord`，中英 zh-CN/en-US，把换题顺延到念完） |

`modes.resolveMode(topic)` 按 `type` / `playMode` 自动选择内核，主题数据不需要手写模式映射。

内核的 `handleClick` 统一返回**判定结果对象**，不再返回魔法字符串：

```js
modes.VERDICT = { CORRECT: 'correct', WRONG: 'wrong', PARTIAL: 'partial', IGNORE: 'ignore' };
modes.verdict(outcome, patch) // => { outcome, countWrong, handler }
```

- `outcome`：判定分类，取值来自 `modes.VERDICT`；
- `countWrong`：是否计入「主动点错」统计（默认 `WRONG` 为 `true`，内核自行计数时置 `false`）；
- `handler`：玩法专属反应函数 `(element, item, verdict) => void`，存在时完全接管默认反馈流程。

消费端（`game` / `static-layout`）按 `result.outcome` 统一分派。

### 拓展变体（仅「找一找」型主题）

设置里的「🎲 玩法」可选「每局随机 / 锁定某一种 / 仅经典」：

| 变体 | 规则 |
|------|------|
| `odd` 火眼金睛 | 干扰项全部相同，找出不一样的那个 |
| `rush` 限时冲刺 | 每题 6 秒倒计时，超时算跳过 |

字母、单词、拼音、数字、数学**禁用变体**：认读需要一直看得见字、干扰要多样、不该竞速。变体在开局时确定，同一局内不变。

### 拼词语（`pair-word`）

`zh-word-pairs` / `en-word-pairs` 主题（playType `word-pair`）固定走 `pair-word` 内核，**不被静态点选 / 随机玩法接管**，并支持**级数选择 + 静态 / 动态切换**。每条题目形如：

```json
{ "text": "太阳", "pinyin": "tài yáng", "left": "太", "right": "阳",
  "leftPinyin": "tài", "rightPinyin": "yáng", "blockedLeft": [], "blockedRight": [] }
```

- 中文：从已生成的两字词（`data/zh/words_L*.json`）拆成两个字；去掉两字相同（爸爸/妈妈…）与缺拼音的词；
- 英文：`scripts/sources/en_compounds.tsv` 手工维护的儿童常见复合词（sun+flower=sunflower、hot+dog=hotdog…）；`scripts/sources/en_compound_zh.tsv` 提供中文释义；
- `blockedLeft` / `blockedRight`：与本半还能凑成别的词的“另一半”，出题时不能当干扰项；
- 干扰项过滤 + 每题清屏确保不会同时出现两个能组成不同正确词的选择（例如 `小鱼` / `小熊` 场景中 `鱼` / `熊` 不会同批出现）；
- 答对后整个词发音一次；英语答对后显示 `zh` 中文意思；题面提示一直显示；
- 数据由 `scripts/gen-word-pairs.cjs` 生成（`node scripts/gen-word-pairs.cjs`，或 `npm run data`）。

### 学汉字：答对后报组词

「学汉字」的单个字答对后，会从该字预留的 **2–5 个组词**里随机选一个朗读，帮助孩子理解这个字能用在哪些词里（例如「时」→ 时间 / 时候 / 时代…）。组词读音与该字在题库中的拼音严格对应，多音字不会串音：如「乐[lè]」只会报 快乐 / 乐趣 / 乐园，不会报「音乐[yuè]」。

组词数据在生成阶段由 `scripts/generate-char-words.cjs` 产出（`node scripts/generate-char-words.cjs`），写入 `data/zh/chars_L*.json` 每个条目的 `words` 字段；运行时的报词逻辑在 `js/game.js` 的答对分支（`announceCharWord`）。动态 / 静态点选玩法都生效。

### 学拼音：按标准拼音来拼读 + 答对后报相关词语

- **语音播放按标准拼音来拼读**：题面朗读 `dataset.speakText` = 拼音本身（标准音节/声母/韵母，如 `en`、`ang`、`zhi`），**不读示例汉字**；不会回退成示例汉字（例如 pinyin「en」不会读成「mén」，pinyin「g」不会读成「gē」）。中文本地拼音音频 `assets/audio/zh-pinyin/` 按音节键查找、每音节有男女两套，由 `scripts/gen-speech.py` 的标准拼音呼读音生成；缺失时不再使用浏览器系统语音，可用 `npm run speech:missing` 或重新运行 speech pipeline 补齐。见 `modes.speakTextFor` + `game.updateTargetDisplay`（`standardPinyin`）。 **学拼音位于中文首页首位；静态页面采用对称网格、末行居中、无随机错位。**
- **答对后再报一个相关词语**：拼音答对后，从该拼音的 `words` 里**随机播放一个**，让小朋友知道这个拼音用于什么用途；每个拼音提供**多个**相关词（`scripts/gen-pinyin-words.cjs`，`node scripts/gen-pinyin-words.cjs`），报词在 success 音效后播放、换题顺延，不被下一题朗读打断。与学汉字报组词共用 `announceCharWord`。

### 静态玩法

动态 / 静态的切换放在**游戏内**（底部「动态 / 静态」按钮，或右下「呈现方式」浮钮），菜单不再提供全局开关：

- **静态点选 `static-find`**：固定网格泡泡，必含目标；点对整屏清空换下一批，点错只反馈不换批。
- **静态排序 `static-order`**：用于有序内容（古诗、日常口语、成语、词语）。游戏内「呈现方式」可选：
  - `点击`：按顺序点 token 入槽；
  - `拖拽`：把 token 拖入槽位；
  - `动态`：回到持续生成的 `build` 流水线。
- 有序主题的呈现方式持久化在 `orderedStyle`；静态点选由全局 `playStyle=static` 控制。
- 点错、等待、暂停都不会回退已完成进度；只有换题或「换一个」会重置。

### 数学闯关

- 数学菜单提供「数学闯关」「九九乘法表」「每日挑战」「错题星球」四个入口；「学数字」也从这里进入（语言菜单不再显示）。
- 「九九乘法表」从 1–9 的 45 条口诀抽题，分初 / 中 / 高三档 + 随机；初级会语音报出答案（口诀），中/高只读算式。每局题量与其他关卡一致，最低 20 题。
- 计算范围按小学/初中口算设置：大数乘法最多两位数×一位数，小数最多一位，分数以同分母或简单异分母为主。
- 数学题面常驻显示算式，语音只朗读当前算式；答错会记入错题星球，10 分钟后到期可复习。
- 数学题池按「热身 → 主战 → Boss」生成；每日挑战与错题复习沿用同一套答题/计分流程。
- **学习报告**：结算页额外插入技能正确率、主要错因、本局新增错题数、当前段位。
- **段位**：数学新星 → 数学学徒 → 心算达人 → 计算大师，按累计答题量与正确率计算，只升不降。

### 战斗机模式（已下线）

菜单里已经没有「战斗机模式」开关，`startGame` 每次都会把 `fighterMode` 重置为 `false`。`js/fighter.js` 与 `js/skins/sky.js` 仍保留实现与外观，但当前没有入口，属于遗留代码；如需恢复，要先补回菜单开关并让 `startGame` 不再强制关闭。

### 关卡与进度

- 有级数的主题在游戏内显示「级数」糖葫芦：选择具体级或「随机」；单级主题不显示。
- 「随机」会合并该主题全部级并去重；切级会重新加载对应词库并重开本关。
- 每局目标数来自关卡配置（`targetTotal`），且**最低 20 题**（`config.MIN_TARGET_TOTAL`）；过关线默认 90%。
- 结算准确率 = `答对 / (答对 + 主动点错)`；「换一个」跳过和漏点都不进分母，避免孩子为刷准确率乱点。
- 星级阈值：≥90% 三星、≥70% 二星、≥50% 一星。
- 每次答对金币 `2 + floor(streak / 3)`；连击 ≥3 有额外音效；答错只清连击并记入错词本，不扣金币。
- 关卡星级 / 最高分 / 通关状态目前只写入 `localStorage`，界面上尚未展示。

### 暂停与设置

- 快捷键：`Space` 暂停/继续，`R` 重听当前目标，`1–9` 按屏幕从左到右点选泡泡，`Esc` 先关弹层/设置、再切换暂停；退出统一走暂停面板的「返回菜单」或顶部「← 返回」（有进度时二次确认）。
- 暂停面板（游戏内 ⏸️）：数量、速度、字号 3 个滑块 + 题面常显、单词显示中文、对话显示中文、显示拼音、中文简繁 5 个开关，以及继续 / 重开本关 / 返回菜单。
- 设置面板（欢迎页或菜单的 ⚙️）：与暂停面板共用同一份 8 项设置；提示淡化、玩法变体、场景皮肤、泡泡大小、发音音色不再提供设置项，按默认行为运行。
- 发音用**本地预生成音频**（`assets/audio/`：英文单词 / 字母 / 句子 / 复合词 + 中文汉字 / 词语 / 成语 / 词句 / 古诗 / 拼音 / 拼词语），本地录音优先；没有对应录音的外部新增内容会回退浏览器语音合成。运行 `npm run speech:missing` 可用 edge-tts 增量补齐。
- 设置范围与默认值：

| 设置 | 范围 | 默认 | 生效方式 |
|------|------|------|----------|
| 飞行物数量 | 1–20 | 5 | 即时 |
| 飞行速度 | 1–5 | 3（中） | 即时 |
| 文字大小 | 6–14 | 10 | 即时 |
| 题面常显 | 开/关 | 开 | 即时 |
| 单词显示中文 | 开/关 | 开 | 即时 |
| 显示拼音 | 开/关 | 开 | 即时 |
| 简繁体 | 简体 / 繁体 | 简体 | 下一题 |

设置与金币等写入 `localStorage`，键名统一由 `STATE_STRUCTURE` 管理。

---

## 测试与 CI

- `npm run verify`：一键运行数据/音频/依赖校验、全部主站与领域测试、TTS 服务测试、类型检查、主 E2E、对话 E2E、构建与发布冒烟。
- `npm test`：领域 / 数据 / 状态迁移 + **11 组当前需求专项回归**；每组会展开多个断言。
- `npm run e2e`：真实 Chrome 点击、拖拽、音频请求和布局断言，覆盖：
  - 首页 / 语言菜单 / 主题卡 / 级数选择器（含「幼儿园 → 初三」10 档 + 随机）；
  - 数学菜单与「九九乘法表」随机练习；
  - 动态点选、拼句、配对、拼词语；
  - 静态点选、静态拖拽、静态点击拼句；
  - 拓展变体（限时冲刺倒计时条不与按钮/题面重叠）；
  - 暂停 / 继续 / 重开 / 快捷键；
  - 设置页简繁切换（简体 / 繁体）、设置滑块、中文释义与拼音标签刷新；
  - 学字母三级（小写 / 大写 / 随机）与「只读字母名、不读例词」；
  - 学词语整词一行 + 拼音一行；
  - 随机级切换呈现方式后仍保持随机级；
  - 320×568 / 390×844 / 667×375 / 844×390 四个视口无越界、无遮挡；
  - 控制台零错误。
- `npm run check`：数据真实性校验（拼音、繁体、重复、数量、非填充）。
- `npm run kid-scan`：儿童可用性扫描（字号、热区、遮挡）。
- CI 在 push / PR 时执行数据与音频校验、领域/依赖检查、类型检查（含领域配置）、主站/领域/TTS 测试、构建和主/对话 E2E；工作流定义在 `.github/workflows/ci.yml`，从 `main` 推送时还会把通过门禁的构建发布到 GitHub Pages，并对发布网址执行冒烟检查。
- 版本发布、PR 与回滚步骤见 [`docs/RELEASE.md`](docs/RELEASE.md)；更新记录见 [`CHANGELOG.md`](CHANGELOG.md)。

---

## 部署

### GitHub Pages 自动发布（CI/CD）

`.github/workflows/ci.yml` 包含三个 job：

| job | 触发 | 内容 |
|-----|------|------|
| `verify` | push / PR / 手动触发 | 数据/音频/依赖校验 → 类型检查 → 主站/领域/TTS 测试 → 构建与产物冒烟 |
| `e2e` | push / PR / 手动触发 | 使用 Runner 自带 Chrome 跑主流程与对话 E2E，并检查构建产物 |
| `deploy` | `main` 分支 push / 手动触发，且前两个 job 全部通过 | 以 `GITHUB_PAGES=1` 构建，上传到 GitHub Pages，发布后执行线上冒烟 |

发布前需要在仓库 Settings → Pages 中将 Source 设为 **GitHub Actions**；发布地址为 `https://yulinxx.github.io/MagicClick/`。`vite.config.ts` 通过 `GITHUB_PAGES` 自动切换 `base` 为 `/MagicClick/`，本地构建仍使用 `/`。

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

> GitHub Pages 地址以仓库 Pages 设置和实际发布结果为准；其他平台按各自生成的地址访问。

---

## 扩展点

| 想做什么 | 改哪里 |
|----------|--------|
| 加内容主题 | `data/manifest.json` + `scripts/generate-data.cjs` 的数据映射；主题卡由 manifest 自动生成 |
| 加本地发音 | 把 mp3 放进 `assets/audio/<kind>/` 并更新该目录的 `manifest.json`（`npm run speech` 可批量生成字母 / 拼音的男女双音色）；缺失的条目回退浏览器合成 |
| 加皮肤 | `js/skins/` 新建并注册，`style.css` 补动画/配色（只改装饰层，不要改控件尺寸与字族）。皮肤只需给 `--accent` / `--accent2` / `--ink`：HUD 描边（`--hud-ring`）固定，题面框底色按色相自动压深，都不用逐个皮肤写 |
| 调过关标准 | 关卡 `targetTotal` / `passRate`；星级阈值在 `config.STAR_RULES` |
| 调飞行速度 | `config.SPEED_MAP`、`config.BUBBLE_SPEED` |
| 调不重叠 / 减速 | `js/spawn.js`、`config.PROXIMITY_ASSIST` |
| 加新玩法内核 | 在 `js/modes.js` 注册模式，并补齐 `init / pickSpawn / handleClick / handleMissed`；`handleClick` 返回 `modes.verdict(...)` 判定结果对象 |
| 加拓展变体 | `js/modes.js` 的 `PLAY_VARIANTS` + 对应内核实现，注意认读类主题的禁用名单 |
| 加主题数据 | 主题元信息 / 关卡 / 菜单查询走 `js/content.js` 的 `content.repository`；`window.DataLoader` 仅作为底层实现，业务模块不要直连 |

更完整的模块边界、数据模型和后续后端规划见 [当前实现架构](docs/MagicClick%20当前实现架构.md) 与 [架构演进方案](docs/架构.md)；
**玩法全貌、设置项、快捷键与页面一致性规范**见 [docs/玩法总览与体验一致性规范.md](docs/玩法总览与体验一致性规范.md)。
**题库、原始语料、录音与许可证的恢复边界**见 [docs/RESOURCES.md](docs/RESOURCES.md)。

---

## 许可证

代码采用 MIT License，详见 [LICENSE](LICENSE)。第三方字体、Twemoji、语料和语音资源保留各自许可，详见 [资源说明](docs/RESOURCES.md) 与 [隐私说明](PRIVACY.md)。
