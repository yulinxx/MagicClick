# MagicClick 当前实现架构

> 最后校正：2026-12-14。本文只描述**代码里已经落地**的结构；产品目标与后续演进见 [架构演进方案](架构.md)。

## 1. 运行形态

- 单页应用：`index.html` 只有一个 `<script type="module" src="/src/main.ts">`。
- `src/main.ts` 按依赖顺序 `import` 全部运行时模块（含 `dialogue`、`peek`、`peek-shapes`、`game-fonts`、`gameplay-facade`），最后 `App.init()`。
- `js/app.ts` 提供 `window.App`、`App.register(name, factory)`、`App.get(name)`、`App.init()`、`App.ready()`。
- 运行时仍是“注册中心 + 惰性单例”，尚未全部改为显式 `export`；`src/domain/gameplay` + `src/ports` 已开始承载纯 TS 领域规则，通过 `src/app/legacy/gameplay-facade.ts` 接入。
- 构建：Vite 5；开发 `npm run dev`，生产 `npm run build → dist/`。生产默认不输出 sourcemap（`SOURCEMAP=1` 可开启）；构建会复制 `data/`、`assets/twemoji/`、`assets/audio/`、字体许可证。
- 不能 `file://` 直接打开；`DataLoader` 在 `file://` 或 fetch 失败时回退到 `data.js` 种子。

## 2. 启动流程

```text
index.html
  └─ src/main.ts
       ├─ import js/app.ts            → window.App
       ├─ import data.js              → window.topicsByLanguage（种子）
       ├─ import data-loader / utils / events / skins / config / ...
       └─ boot()
            └─ App.init()
                 ├─ await content.repository.init()  // 读 data/manifest.json
                 ├─ 按 LOAD_ORDER 装配模块
                 ├─ state.init()                  // 恢复 localStorage
                 ├─ progress.init()
                 ├─ rebuildLevelsFromManifest()   // manifest → config.LEVELS
                 ├─ ui.init() / game.init()
                 └─ events.emit(events.EVENTS.APP_READY)
```

`rebuildLevelsFromManifest()` 用 manifest 的真实级数与数量重建关卡；每级目标数按 `base + 2 × (level - 1)` 递增，并受该级词库规模限制。

## 3. 数据链路

```text
scripts/sources/*          原始语料；部分扩展语料缺失，完整重建限制见 RESOURCES.md
        │ npm run data
        ▼
data/manifest.json         唯一索引：topic / levels / file / count
data/zh|en/*_L*.json       按级内容
js/trad-map.js             构建期简繁映射
        │
        ▼
js/data-loader.js
  ├─ init(): fetch data/manifest.json
  ├─ listTopics(lang)
  ├─ loadLevel(lang, key, n): fetch 当前级并缓存
  └─ loadRange(lang, key, 1, total): 合并全部级（随机级）
        │  ← 全仓唯一允许直连 window.DataLoader 的地方
        ▼
js/content.js  content.repository
  ├─ init() / manifestTopics(lang) / topicMeta(lang, key)
  ├─ topics(lang) / level(lang, key, n) / range(lang, key, from, to)
  └─ menuTopics(lang)
        │  ← 业务模块统一从 repository 取数据
        ▼
game.enterTopic() → state.currentTopic / config.LEVELS
```

- `window.DataLoader` 是底层实现，只有 `js/content.js` 的 repository 适配层和 `js/data-loader.js` 自身可以直连；其余模块（`ui` / `levels` / `game` / `math` / `math-gen` 等）一律走 `App.get('content').repository.*`。
- `manifestTopics()` 在 manifest 不可用时返回 `null`，与「清单为空」严格区分，保证 `topics()` 的种子回退语义不变。
- `data-loader` 对等级文件做缓存；多个年级 level 共用同一个词池文件时（`sliceTo` 累计前缀模式），只下载/解析一次并复用。
- `data.js` 只保留种子数据，供 `file://` 或网络失败时兜底。
- `scripts/check-data.cjs` 校验拼音、繁体、重复、数量、空填充等。
- Vite 构建时把 `data/` 拷入 `dist/data/`，运行时通过 `data/manifest.json` 访问。

## 4. 模块与职责

| 模块 | 职责 |
|---|---|
| `app` | 注册中心、依赖装配、启动 |
| `config` | 皮肤、声音、速度、音效包、星级阈值、种子 LEVELS |
| `data-loader` | manifest/分级加载、缓存、年级词池去重、fallback（底层实现） |
| `content` | 内容仓库 `repository`：主题/元信息/关卡/菜单查询与 manifest 初始化 |
| `state` | 状态定义、校验、localStorage、设置范围 |
| `progress` | 星级、最高分、通关、易错词 |
| `modes` | 动态内核注册表与模式解析（find/build/match/pair-word/dialogue 等） |
| `modes-static` | 静态内核：static-find / static-order 的判定与出题 |
| `static-layout` | 静态网格、槽位、拖拽、点选布局 |
| `peek` / `peek-shapes` | “遮遮看”玩法与形状生成 |
| `spawn` | 动态飞行物生成、回收、可见性修正、临近减速 |
| `screen-probe` | 视口可见性探测：可见飞行元素 / 可见文本集合（`modes` 与 `spawn` 共用） |
| `game` | 游戏状态机、答题分发、暂停/重开/结算/清理 |
| `fighter` | 战斗机跟随、导弹、碰撞检测 |
| `ui` | 屏幕切换、菜单、设置、暂停、级数选择器 |
| `dialogue` | 英语对话播放/交互 |
| `audio` | 本地预生成录音、TTS/音频播放、音效包、forceStop |
| `effects` / `render` / `visuals` | 爆炸/庆祝/粒子、DOM 渲染、视觉辅助 |
| `game-fonts` | 每局随机字体（Andika + 系统中英文字体），按需加载字体资源 |
| `skins/*` / `skin-packages` | 场景皮肤（含线条几何等）与皮肤包注册 |
| `events` | EventBus + `EVENTS` 事件常量表（事件名的唯一来源） |
| `src/domain/gameplay/*` | 纯 TS 领域规则（contract/descriptors/find/odd/resolve/registry/text-policy/variants） |
| `src/app/legacy/gameplay-facade.ts` | 领域规则与现有 `window.App` 运行时的桥接 |
| `src/ports/*` | 端口接口（如随机数） |

事件约定：

- 所有 `emit` / `on` / `off` 的事件名一律引用 `events.EVENTS.*`，不写字面量；
- 判定结果类事件（`CORRECT` / `WRONG`）与玩法内核的判定结果对象 `modes.VERDICT` 对应。

## 5. 游戏流程

```text
welcome-screen
   └─ 选择英语/中文 → language-menu
                        ├─ 动态/静态开关
                        ├─ 主题卡 → enterTopic(topic, level, forceFighter)
                        └─ 设置 / 首页
                               │
                               ▼
game-screen
   ├─ pickNewTarget()
   │    ├─ modes.initForTarget(target, topic) → 解析内核
   │    ├─ 动态：spawn 持续生成
   │    └─ 静态：staticLayout.renderBatch()
   ├─ 点击/拖拽/导弹 → handleFlyingClick / 静态内核判定
   ├─ 答对 → awardCorrect → 延迟 pickNewTarget
   ├─ 答错 → 计失误、重听，不清进度
   ├─ Space / 暂停按钮 → pause-screen
   └─ correctOnce >= targetTotal → end-screen
```

## 6. 模式解析

`modes.resolveMode(topic)` 的优先级：

1. `staticModes.resolve(topic)`：
   - `fighterMode=true` → 返回 `null`，强制走动态；
   - 有序主题（古诗/日常口语/成语/词语）→ 按 `orderedStyle`：
     - `tap` → `static-order`（点击）
     - `drag` → `static-order`（拖拽）
     - `dynamic` → `null`（交给 `build`）
   - 非有序主题且 `playStyle=static` → `static-find`；
   - 配对型（反义词/同义词）→ `null`，保留 `match`。
2. 动态内核：
   - `match`：配对型；
   - `build`：词语/成语/词句等有序内容；
   - `find`：字母/拼音/汉字/英文单词等单选型。

| 内核             | 判定                               |
| -------------- | -------------------------------- |
| `find`         | 被点显示文本 === 目标文本（英文忽略大小写）         |
| `build`        | 通过 `orderedRound.currentToken()` 取当前 token，按顺序完成全部内容算一次命中 |
| `match`        | 被点文本 === `pairAnswerChar`        |
| `static-find`  | 泡泡文本 === 目标文本；点对清批，点错不换批         |
| `static-order` | 全部槽位填满且文本序列正确才算过关                |

### 判定结果对象

内核的 `handleClick` 统一返回判定结果对象，不再返回魔法字符串：

```js
modes.VERDICT = { CORRECT: 'correct', WRONG: 'wrong', PARTIAL: 'partial', IGNORE: 'ignore' };
modes.verdict(outcome, patch) // => { outcome, countWrong, handler }
```

| 字段           | 含义                                                        |
| ------------ | --------------------------------------------------------- |
| `outcome`    | 判定分类，取值来自 `modes.VERDICT`                                 |
| `countWrong` | 是否计入「主动点错」统计；默认 `WRONG` 为 `true`，内核自行计数时置 `false`         |
| `handler`    | 玩法专属反应函数 `(element, item, verdict) => void`；存在时完全接管默认反馈流程 |

消费端（`game` / `static-layout`）统一按 `result.outcome` 分派，不再出现 `'correct'` / `'match-correct'` 等散落字符串。

## 7. 静态玩法

### static-find

- 每批按当前舞台大小，从 cols × rows 整矩阵（4–12 个）中选取最接近 `itemCount` 的数量，放得下才用；严格居中对称摆放（无随机抖动），必含目标。
- 不启动 `spawn`，无位移动画。
- 点对：复用 `game.handleFlyingClick` 计分，整批清空，850ms 后换题。
- 点错：累计错误、抖动/重听，不换目标、不清屏。

### static-order

- 数据来自 `orderedRound.current()`：答案 token + 1\~3 个干扰 token，答案 token 总数不超过 10；逐句推进与干扰项重置也由 `orderedRound` 统一维护。
- 中文按字拆，英文/含空格按词拆；拼音通过 `alignPinyins` 对齐。
- 拖拽：Pointer Events；`pointerdown` 记录偏移，移动超过 6px 才进入拖拽；按最近槽位 + 吸附半径落位。
- 点击：先点 token 选中，再点槽位放入；点已填槽位取回。
- 判定：全部槽位填满后比较序列；错序标红但不清空，可重排；正确才计分、朗读、换下一批。
- 进度只随换题/「换一个」重置，点错、等待、暂停都不回退。

### 战斗机皮肤能力

- 语言菜单没有独立的战斗机模式开关；是否启用由本局随机到的皮肤能力决定。
- 皮肤声明 `fighter` 能力时，开局设置 `fighterMode=true` 并启用战斗机；`enterTopic(..., forceFighter=true)` 仍保留为内部入口。
- `fighterMode=true` 时 `staticModes.resolve()` 返回 `null`，因此该能力只在动态玩法中生效。
- 退出/结算会关闭战斗机；静态/有序呈现偏好仍保留。

## 8. 状态与持久化

`js/state.js` 的 `STATE_STRUCTURE` 统一声明字段、类型、默认值和存储键。持久化字段包括金币、设置项（题量/速度/字号/提示/拼音/简繁/英语对话中文等）、关卡进度与易错词等（以 `STATE_STRUCTURE` 为准）。代表性字段：

| 字段 | 存储键 | 默认 |
|---|---|---|
| `coins` | `funnytype_coins` | 0 |
| `itemCount` | `funnytype_count` | 5（范围 1–20） |
| `speedLevel` | `funnytype_speed` | 3（1–5） |
| `fontScaleValue` | `funnytype_font` | 10（6–14） |
| `tradMode` | `funnytype_trad` | false |
| `playStyle` | `funnytype_play_style` | `dynamic` |
| `staticOrderStyle` | `funnytype_static_order_style` | `drag` |
| `orderedStyle` | `funnytype_ordered_style` | `tap` |

关卡进度 / 最高分 / 通关 / 易错词保存在 `progress` 模块对应字段；答错时 `awardWrong` 会写入当前易错词。

## 9. 计分与结算

- 每次答对：`correctOnce + 1`，连击 `+1`，金币 `2 + floor(streak / 3)`。
- 答错：连击归零、记录失误与易错词，不扣金币、不回退拼句进度。
- 结算准确率：

```text
attempts = 答对 + 主动点错
accuracy = 答对 / attempts
percent  = round(accuracy × 100)
```

漏点和跳过均不计入分母；跳过次数只在结算明细中展示。过关线来自关卡 `passRate`（默认 0.9）；星级阈值：

| 准确率   | 星级 |
| ----- | -- |
| ≥ 90% | 3  |
| ≥ 70% | 2  |
| ≥ 50% | 1  |
| < 50% | 0  |

## 10. 测试与构建

- `npm run verify`：一键完整验证（数据/音频/依赖检查 → 主站测试与类型检查 → 领域/TTS 测试 → 主 E2E → 对话 E2E → 构建冒烟；E2E 内部会先 build）。
- `npm test`：`node scripts/run-tests.mjs`（运行 `tests/**/*.test.mjs`）。
- `npm run test:domain`：vitest，运行 `tests/unit/domain/*.test.ts` 与 `tests/parity/*.test.ts`。
- `npm run check` / `check:audio` / `check:domain` / `check-deps`：数据、录音、领域边界和模块依赖/零环检查。
- `npm run typecheck` / `typecheck:domain`：TS 类型检查（主项目 / 领域 tsconfig）。
- `npm run e2e`：`vite build` 后用无头 Chrome + CDP 对 `dist` 跑真实浏览器流程；可用 `CHROME_PATH` 指定浏览器。
- `npm run speech:missing`：增量生成缺失英语 / 中文录音，不覆盖已有资产。
- `npm run smoke:release`：检查 `dist/` 的入口资源、全部关卡 JSON、音频清单和每类录音样本。
- CI：`.github/workflows/ci.yml` 三个 job：`verify`（校验+主站/领域/TTS 测试+构建冒烟）、`e2e`（主流程与对话 Chrome E2E）、`deploy`（main push / workflow_dispatch 且前两者通过后发布 GitHub Pages，并执行线上冒烟）。
- 资源恢复边界见 [RESOURCES.md](RESOURCES.md)，版本发布与回滚见 [RELEASE.md](RELEASE.md)。
- 详细命令、覆盖矩阵与已知失败项：[TESTING.md](TESTING.md)。

> 说明：`npm test` 的结果以当前代码为准。若存在已知失败用例，应在 TESTING.md 中记录，不要在文档里宣称“全绿”。

## 11. 后续收敛方向

1. 把 `App.register` / `window.*` 逐步改为显式 `export` + `import`（进行中，仍有兼容层）。
2. 将判题、出题、难度、奖励抽为无 DOM 的纯 TS 领域层（已开始：`src/domain/gameplay` + `src/ports` + facade；需继续迁移）。
3. 内容读取收敛到 repository，再接后端 API（repository 已落地）。
4. 账号、孩子档案、练习记录、错词和金币改为服务端权威数据。
5. 远程按需 TTS 缓存服务已落地，后续重点是完善部署、密钥管理、用量限制与成本监控；设计背景见 `docs/superpowers/specs/2026-12-11-audio-on-demand-tts-design.md`。
6. 具体路线与数据模型见 [架构演进方案](架构.md)。
