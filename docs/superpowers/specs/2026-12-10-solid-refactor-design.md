# MagicClick SOLID 重构设计（路线 A：领域核心 + 端口/适配器）

> 日期：2026-12-10
> 状态：待评审
> 范围：领域核心、玩法扩展契约、平台端口；不改视觉、动画、语音、题库和现有玩法手感。

## 1. 意图与为什么

目标有两个，本质是同一件事：

1. **为账号、后端、多端做准备**：今天跑在浏览器里，之后能接 API、小程序、App。
2. **未来大量新增玩法而不混乱**：新增玩法只加文件，不改中央分发逻辑。

因此真正要做的不是“把 JS 改成 TS”或“换框架”，而是三件事：

- 一个**不依赖浏览器**的领域核心：判题、出题、回合、星级、数学。
- 一个**稳定的玩法扩展契约**：新增玩法 = 新文件 + 注册。
- 一组**窄端口 + 可替换适配器**：今天 `localStorage` / `fetch`，明天 HTTP API / 小程序 / App。

### 1.1 现状证据（为什么现在做）

| 问题 | 证据 |
|---|---|
| 上帝模块 | `js/game.js` 1943 行、`js/spawn.js` 1742 行、`js/static-layout.js` 1993 行 |
| 上帝状态 | `js/state.js` 的 `STATE_STRUCTURE` 有 65 个字段，偏好 / 运行时 / 进度 / 数学掌握度混在一起 |
| 依赖定位器 | 36 个运行时模块中，除 `app.ts` 和 `skin-packages.js` 外，30+ 个没有 `import/export`，全部依赖 `window.App` |
| 中央分支 | `modes.js` 的 `resolveMode` 按 `topic.type/generator` 字符串分支；`game.js` 多处 `generator === 'math'`；`state.js` 的 `currentMode` 枚举硬编码玩法 id |
| 隐式契约 | 玩法对象靠鸭子类型；`handleClick` 有的返回 verdict、有的直接产生副作用；调用方大量 `?.` 和“回退 find” |
| 测试成本 | 现有测试用 `vm` 手搓 `App` / DOM；判题无法脱离浏览器直接单测 |

已经做对、必须保留的部分：

- `content.repository` 是唯一的取数入口（DIP 的雏形）。
- `modes.VERDICT` 把判定结果对象化（OCP/LSP 的方向）。
- `settings-schema` 是设置项唯一描述（SRP）。
- 皮肤自注册（OCP 的好例子）。
- `events.EVENTS` 是事件名唯一来源。
- `math-gen.js`、`modes-static.js` 已经基本没有 DOM 依赖，说明领域层是可行的。

## 2. 目标 / 非目标 / 反目标

### 目标

- **G1 扩展性**：新增玩法只需新建一个领域文件并注册；不改 `game.js`、`modes.js`、`state.js` 的玩法枚举。
- **G2 可测试**：判题、出题、回合、星级、数学可在 Node 无 DOM 环境单测。
- **G3 可替换**：内容、进度、设置、音频、随机、可见性通过端口访问；Web 适配器、内存适配器、API 适配器可互换。
- **G4 不回归**：现有 UI、动画、语音、题库、玩法手感保持不变；每个阶段可独立发布、可回滚。
- **G5 依赖方向明确**：`adapters → domain`；`domain` 不反向依赖 `adapters`、DOM、网络、存储。

### 非目标

- 不在本项目中实现 NestJS / PostgreSQL / 登录 / 支付。
- 不切换到 React / Vue，不改视觉与交互动效。
- 不重写题库、不改变 `data/manifest.json` 结构。
- 不一次性删除 `App.get`；它作为过渡兼容层保留到阶段 5。
- 不新增玩法内容。

### 反目标

- 大爆炸式全量 ESM 重写。
- `src/domain` 中出现 `window`、`document`、`fetch`、`localStorage`。
- 每个玩法复制一套计分、特效、朗读逻辑。
- 新旧两套玩法实现长期并存；每个阶段必须有明确的退出条件。

## 3. 约束

- 当前工作区有未提交改动，**阶段 0 必须先提交或开分支**。
- CI 使用 Node 20；Vite 5；现有 `node:test` 147 个测试通过；`npm run typecheck` 通过。
- 生产是静态托管，不能 `file://` 直接打开。
- 移动端性能、音频播放、动画手感是产品资产。
- 数据规模：中文学汉字 3488 条、学词语 1459 条等，领域层不能引入全量常驻内存的新副本。

## 4. 方案选择

### 4.1 考虑过的路线

| 路线 | 做法 | 优点 | 代价 | 结论 |
|---|---|---|---|---|
| **A（选定）** | 抽纯领域核心 + 端口/适配器，现有渲染层保留 | 直接服务后端/多端；新增玩法有契约；风险可控；每阶段可发布 | 多一层接口；迁移期新旧并存 | **采用** |
| B | 全量 ESM + 依赖注入容器 | 依赖关系最清晰 | 每文件都要动；不直接解决玩法扩展和 DOM 耦合；回归面最大 | 作为阶段 5 的收尾，不作第一步 |
| C | 按玩法垂直重写，甚至引入 React | 隔离最彻底 | 动画/语音/手感重做；多端真正需要的是纯领域层 | 不采用 |

### 4.2 选定理由

用户明确选择 A，分阶段做。A 与两个目标直接对应：

- 后端：`ProgressRepository` 从 localStorage 换成 HTTP 实现，领域不改。
- 多端：复用 `src/domain`，只重写 `adapters`。
- 玩法：`Gameplay` 契约 + 注册表保证 OCP / LSP。

## 5. 目标架构

```text
index.html
  └─ src/main.ts
       └─ src/app/composition.ts        组装根：选择适配器 → 构造领域 → 注入兼容层
            ├─ src/adapters/web/*       fetch / localStorage / WebAudio / DOM 可见性
            ├─ src/adapters/api/*       以后的 HTTP 适配器（本阶段只留骨架 + 内存假实现）
            └─ src/domain/*             纯 TS：玩法、回合、文本、关卡、进度、数学
                 ├─ gameplay/           每种玩法一个文件，实现同一契约
                 ├─ round/              一局的纯状态机
                 ├─ text/               显示形态、简繁、切词、朗读文本
                 ├─ levels/             关卡档位推导
                 ├─ progress/           星级、易错词、数学掌握度规则
                 └─ settings/           设置默认值、校验、迁移
```

### 5.1 依赖规则

1. `src/domain/**` 只能 import：同目录领域代码、`src/ports/**` 的接口、纯数据模块。
2. `src/domain/**` 禁止出现：`window`、`document`、`localStorage`、`fetch`、`navigator`、`requestAnimationFrame`、`HTMLElement`。
3. `src/adapters/**` 实现 `src/ports/**`，可以碰浏览器/网络。
4. `src/app/composition.ts` 是唯一知道“用哪个适配器”的地方。
5. 旧 `js/**` 通过兼容层调用新领域；迁移完成后逐步删除旧路径。

用脚本 `scripts/check-domain-boundaries.mjs` 在 CI 中强制规则 1、2：扫描 `src/domain/**/*.ts` 的 import 与禁用标识符，发现即失败。

### 5.2 目录

```text
src/
  domain/
    model.ts                  Topic / Item / Level / Settings / RoundConfig
    gameplay/
      contract.ts             Gameplay / GameplayRound / Verdict / Effect / Presentation
      registry.ts             注册、按 supports + priority 解析
      find.ts
      build.ts
      match.ts
      pair-word.ts
      odd.ts
      rush.ts
      dialogue.ts
      math.ts
      static-find.ts
      static-order.ts
    round/
      round-state.ts          目标池、去重窗口、连击、计数
      session.ts              一局的生命周期（纯逻辑）
    text/
      text-policy.ts          显示形态 / 简繁 / 切词 / 朗读文本
      traditional.ts          构建期映射的纯查询
    levels/
      levels.ts               档位推导
      stars.ts                星级阈值
    progress/
      level-progress.ts       星级 / 最高分 / 通关
      mistakes.ts             易错词
      math-progress.ts        技能掌握度 / 错题队列 / 每日挑战
    settings/
      settings.ts             默认值、校验、持久化键、迁移
    math/
      generator.ts            由 math-gen 迁移
      session.ts              数学回合
  ports/
    content.ts                 ContentRepository
    progress.ts                LevelProgressRepository / MistakeRepository / MathProgressRepository
    settings.ts                SettingsStore
    wallet.ts                  WalletStore（金币）
    audio.ts                   AudioPort
    visibility.ts              VisibilityPort
    random.ts                  RandomPort
    clock.ts                   ClockPort
    storage.ts                 StoragePort（给本地适配器用）
  adapters/
    web/
      content-fetch.ts
      progress-local.ts
      settings-local.ts
      wallet-local.ts
      audio-web.ts
      visibility-dom.ts
      random-web.ts
      clock-web.ts
      storage-local.ts
    memory/
      *.ts                     测试与假 API
    api/
      content-http.ts          骨架，本阶段不实现真实后端
      progress-http.ts
      settings-http.ts
      auth-http.ts             以后接账号
  app/
    composition.ts
    legacy/
      app-registry.ts          App.provide / App.get 兼容
      modes-facade.ts          旧 modes API → 领域 registry
      state-facade.ts          旧 state API → 设置 / 回合 / 进度 / UI
  main.ts
```

### 5.3 核心契约

```ts
// src/domain/model.ts
export type Lang = 'zh' | 'en';
export type Outcome = 'correct' | 'wrong' | 'partial' | 'ignore';

export interface Item {
  id?: string;
  text: string;
  pinyin?: string;
  trad?: string;
  word?: string;
  words?: Array<{ text: string } | string>;
  lines?: string[];
  pinyins?: string[];
  left?: string; right?: string; mid?: string;
  leftPinyin?: string; rightPinyin?: string; midPinyin?: string;
  parts?: Array<string | { text: string; pinyin?: string }>;
  partPinyins?: string[];
  blockedParts?: string[];
  [extra: string]: unknown;
}

export interface Topic {
  id: string;
  key: string;
  lang: Lang;
  label?: string;
  name?: string;
  type?: string;
  playType?: string;
  playMode?: string;
  pairMode?: string;
  generator?: string;
  items: Item[];
  levels?: LevelMeta[];
  totalLevels?: number;
  mathLevels?: LevelMeta[];
  [extra: string]: unknown;
}
```

```ts
// src/domain/gameplay/contract.ts
export interface Gameplay {
  readonly id: string;
  readonly label: string;
  /** 数值越大优先级越高；用于多个玩法都 supports 时消歧 */
  readonly priority?: number;
  /** 纯函数：不得读写全局状态、不得抛错（未知主题返回 false） */
  supports(topic: Topic): boolean;
  createRound(input: RoundInput): GameplayRound;
  /** 可选的“拓展玩法”元信息，用于设置面板和随机池 */
  readonly variant?: {
    name: string;
    hint: string;
    access?: { minTier?: string };
  };
}

export interface RoundInput {
  target: Item;
  topic: Topic;
  level: Level;
  settings: GameplaySettings;
  random: RandomPort;
}

export interface GameplayRound {
  readonly gameplayId: string;
  /**
   * 下一次要呈现什么。
   * visible 是当前屏幕可见文本的归一化集合（由 Web 适配器计算后传入）。
   * 返回 null 表示本拍不需要新增。
   */
  nextPresentation(visible: ReadonlySet<string>): Presentation | null;
  /** 判定一次点击/拖拽/提交。允许更新回合内部进度。 */
  judge(input: AnswerInput): Verdict;
  /** 目标/关键项飞走。返回 null 表示不处理。 */
  onMiss(item: PresentedItem): Verdict | null;
  /** 顶部题面与模式说明的视图模型。 */
  promptView(): PromptView;
  /** 本回合是否已经完成（例如整句拼完、整组对话答完）。 */
  isComplete(): boolean;
  /** 静态布局需要的只读快照；动态玩法可省略。 */
  viewState?(): unknown;
}

export interface PresentedItem {
  item: Item;
  role: 'target' | 'answer' | 'decoy' | 'token' | 'prompt';
  displayText: string;
  meta?: Record<string, string | boolean>;
}

export interface Presentation {
  kind: 'single' | 'batch';
  items: PresentedItem[];
}

export interface AnswerInput {
  presented: PresentedItem;
  /** 用户看到的文本（可能被大小写 / 简繁归一前的形态） */
  displayText: string;
  /** 静态排序的槽位下标（可选） */
  slotIndex?: number;
}

export interface Verdict {
  outcome: Outcome;
  /** 是否计入“主动点错”统计 */
  countWrong: boolean;
  /** 领域只描述“发生了什么”，由 Web 层决定动画、音效、时长 */
  effects: Effect[];
  /** 下一步：换题 / 留在本题 / 本回合完成 */
  transition: 'next' | 'stay' | 'complete';
}

export type Effect =
  | { type: 'consume'; presented?: PresentedItem }
  | { type: 'clear-board' }
  | { type: 'refill' }
  | { type: 'promote-need' }
  | { type: 'speak'; text: string; lang: 'zh-CN' | 'en-US'; kind?: 'word' | 'sentence' }
  | { type: 'celebrate' }
  | { type: 'fail' }
  | { type: 'render-batch' }
  | { type: 'end-round' };

export interface PromptView {
  /** 顶部题面标签；空字符串表示不显示 */
  label: string;
  /** 模式说明 */
  hint: string;
  /** 需要朗读的文本 */
  speakText: string;
  speakLang: 'zh-CN' | 'en-US';
  /** 题面渲染类型，Web 层据此选样式 */
  displayKind: 'normal' | 'alphabet' | 'sentence' | 'word' | 'math';
  /** 是否显示题面 */
  showTarget: boolean;
  /** 领域附加信息，例如数学算式、中文释义 */
  extra?: Record<string, unknown>;
}
```

**关键约束**：`Verdict` 不包含毫秒、DOM 节点、CSS 类名。换题延迟、动画时长、音效选择属于 Web 层产品表现。

### 5.4 注册与解析（OCP）

```ts
// src/domain/gameplay/registry.ts
const gameplays: Gameplay[] = [];

export function register(g: Gameplay): void {
  if (gameplays.some(x => x.id === g.id)) throw new Error(`duplicate gameplay: ${g.id}`);
  gameplays.push(g);
}

export function resolve(topic: Topic): Gameplay {
  const candidates = gameplays
    .filter(g => {
      try { return g.supports(topic); } catch { return false; }
    })
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  return candidates[0] ?? gameplays.find(g => g.id === 'find')!;
}
```

- 新增玩法：新建 `src/domain/gameplay/odd-v2.ts`，实现 `Gameplay`，在 `gameplay/index.ts` 加一行 `register(oddV2)`。**不改 registry、不改 game.js、不改 state 枚举。**
- `state.currentMode` 不再维护硬编码枚举；改为 `string`，由 registry 的 `has(id)` 校验，非法值回退 `find`。
- 设置面板的玩法选项、随机池、`PLAY_VARIANTS` 从 registry 的 `variant` 元信息生成。
- 旧 `modes.js` 的 `resolveMode` 字符串 if 链删除，改为调用 registry。

### 5.5 端口（ISP / DIP）

端口按**消费方**拆分，不做一个胖接口。

| 端口 | 方法（最小集合） | 消费方 |
|---|---|---|
| `ContentRepository` | `init()`、`topics(lang)`、`topicMeta(lang,key)`、`loadLevel(lang,key,n)`、`loadRange(...)`、`menuTopics(lang)` | 关卡、UI 菜单、回合 |
| `LevelProgressRepository` | `init()`、`getLevelState(levelId)`、`recordResult(levelId,result)` | 结算、菜单星级 |
| `MistakeRepository` | `init()`、`add(word)`、`remove(word)`、`list()` | 易错词 |
| `MathProgressRepository` | `init()`、`recordAnswer(...)`、`addReview(...)`、`resolveReview(...)`、`skills()`、`reviewQueue()`、`daily(date)`、`saveDaily(...)`、`recordDailyResult(...)` | 数学回合、报告 |
| `SettingsStore` | `init()`、`get(key)`、`set(key,value)`、`all()`、`subscribe(fn)` | 设置、玩法、UI |
| `WalletStore` | `init()`、`balance()`、`add(delta)` | 计分、结算 |
| `AudioPort` | `speak(text,lang,opts)`、`playSound(key)`、`forceStop()`、`setPack(id)` | 题面、反馈 |
| `VisibilityPort` | `visibleTexts(normalize): ReadonlySet<string>` | 出题去重 |
| `RandomPort` | `next()`、`pick(xs)`、`shuffle(xs)` | 玩法 |
| `ClockPort` | `now()`、`todayKey()` | 数学计时、每日挑战 |
| `StoragePort` | `get/set/remove` | 本地适配器内部使用 |
| `AuthPort` | `session()`、`login()`、`logout()` | 以后的账号；本阶段只留接口 |

适配器：

- `adapters/web/*`：包装现有 `data-loader`、`localStorage`、`audio.js`、`screen-probe`。
- `adapters/memory/*`：测试与本地演示。
- `adapters/api/*`：HTTP 骨架；本阶段只实现内存假 API，证明端口可替换。

### 5.6 组合根与旧代码共存（Strangler）

阶段 1 起，`js/app.ts` 增加：

```ts
App.provide = function (name: string, value: unknown) { modules[name] = value; };
App.get = function (name: string) {
  if (modules[name]) return modules[name];
  if (moduleFactories[name]) { ... }
  return modules[name];
};
```

`src/app/composition.ts` 在 `App.init()` 之前运行：

```ts
export function compose() {
  const adapters = createWebAdapters();
  const domain = createDomain(adapters);
  App.provide('content', domain.contentLegacyFacade);
  App.provide('progress', domain.progressLegacyFacade);
  App.provide('state', domain.stateLegacyFacade);
  App.provide('modes', domain.modesFacade);
  return domain;
}
```

旧模块（`game.js`、`ui.js`、`static-layout.js`）继续调用 `App.get(...)`，拿到的已是新实现。这样每个阶段只替换一个模块，不需要同时改所有调用方。

**退出条件**：阶段 5 结束后，`App.get` 只允许出现在 `src/app/legacy/*`；新代码一律显式传依赖。

### 5.7 状态拆分（SRP / ISP）

| 旧 `state` 字段 | 新归属 |
|---|---|
| `itemCount`、`speedLevel`、字号、繁体、提示、玩法、皮肤、音色、`userTier`、`pairRelation` | `SettingsStore` |
| `coins` | `WalletStore` |
| `currentTarget`、`targetPool`、`gameItems`、`gameActive`、`paused`、`correctOnce`、`wrongAttempts`、`streak`、`maxStreak`、`skipCount`、`targetSpawnMiss`、`currentMode`、`currentSkin`、`fighterMode`、`build*`、`phrase*`、`pair*`、`dialogueStep*`、`mathQuestion*` | `RoundState` + 各玩法回合内部状态 |
| `levelStars`、`levelBest`、`levelCleared` | `LevelProgressRepository` |
| `easyWords` | `MistakeRepository` |
| `mathSkills`、`mathReview`、`mathDaily` | `MathProgressRepository` |
| `flyingElements`、当前屏幕、遮罩、级数选择器、toast | `UiState`（Web 层） |

`js/state.js` 在迁移期变成 `state-facade.ts`：`get/set/all` 按 key 路由到上述存储；`all()` 返回合并视图，供尚未迁移的代码读取。阶段 5 删除 facade。

### 5.8 游戏流程拆分（SRP）

`game.js` 最终拆成：

- `RoundController`：开始、换题、判题、跳过、结算；只依赖领域与端口。
- `TargetPresenter`：把 `PromptView` 渲染成题面/标签/提示/字体适配/朗读。
- `SkinPicker`：纯函数 `pickSkin({ skins, level, settings, tier, random, kidUnsafe })`。
- `SessionLifecycle`：会话令牌、定时器、teardown、遮罩清理。
- `game.js`：只做 UI 事件 → controller 的薄协调层（目标 ≤ 400 行）。

`static-layout.js` 最终拆成：

- 领域：`static-order.ts` 负责顺序数据、槽位判定、干扰项。
- Web：`static-layout` 只负责测量、摆放、拖拽、点击、渲染。

`spawn.js` 最终拆成：

- 领域：`nextPresentation` 决定出什么、何时补正确项。
- Web：`spawn` 只负责轨道、动画、生命周期、回收、临近减速。

### 5.9 渲染边界

领域返回视图模型，Web 负责标记与样式：

- `PromptView.extra.mathPrompt` 是结构化数学题面，`adapters/web` 生成 HTML。
- `Verdict.effects` 是语义动作，Web 映射到 `effects.celebrateHit`、`audio.playSound`、`spawn`、`staticLayout`。
- 领域不知道 `850ms`、`cubic-bezier`、CSS 类名。

## 6. 迁移阶段

> 这是一个项目级改造，不是补丁。按 5 个阶段推进，每阶段独立可发布、可回滚。单人估算整体约 4–6 周；阶段 1–2 完成即可获得“新增玩法只加文件”的主要收益。

| 阶段 | 交付 | 退出条件 | 预估 |
|---|---|---|---|
| **0 基线** | 提交/分支；记录 `verify`；新增 `tsconfig.domain.json`、领域测试运行器、边界检查脚本、固定 fixtures | `npm run verify` 绿；边界脚本可运行；基线标签存在 | 0.5–1 天 |
| **1 契约 + find** | `contract.ts`、`registry.ts`、`text-policy`、 seeded RNG、一致性测试；`find` 迁入领域；`modes-facade` 路由 find | find 行为与旧实现逐项一致（parity + e2e）；新增一个测试玩法只需注册 | 2–4 天 |
| **2 动态玩法** | `build`、`match`、`pair-word`、`odd`、`rush` 迁入；`dialogue` 先接适配器；删除 `resolveMode` 字符串 if；`PLAY_VARIANTS` 由注册表生成；`currentMode` 枚举改为注册表校验 | `modes.js` 不再含玩法 id 分支；parity + e2e 绿 | 4–7 天 |
| **3 端口 + 组合根** | `ports/*`、`adapters/web/*`、`adapters/memory/*`、`adapters/api` 骨架；设置/进度/金币/内容/音频/可见性端口化；`state` / `progress` / `content` 旧 API 变 facade；组合根注入 | Web 行为不变；用内存假 API 替换内容/进度后测试通过；领域边界检查通过 | 4–7 天 |
| **4 数学 + 静态** | `math-gen` / 数学会话 / 掌握度迁入领域；`static-find` / `static-order` 顺序数据迁入领域；`static-layout` 只留渲染与交互 | 数学与静态玩法 parity + 现有静态 e2e 绿；`static-layout` 不再构建题目 | 5–8 天 |
| **5 流程拆分 + ESM 收敛** | 拆 `game.js` 为 RoundController / TargetPresenter / SkinPicker / SessionLifecycle；旧模块逐个显式 import；`App.get` 收敛到 legacy 层；`src` 严格类型 | `game.js` ≤ 400 行；新代码无全局；`npm run verify` 绿；无新增 `window.*` | 5–8 天 |

### 阶段依赖与顺序调整

- 阶段 1 是阶段 2–5 的前提。
- 如果后端接入更紧急，可在阶段 2 之后先做阶段 3，再回阶段 4。
- 阶段 4 的静态布局最复杂，放在端口稳定之后，避免同时改数据边界和 DOM 布局。

## 7. 测试与验收

### 7.1 测试层次

1. **领域单测**：`tests/unit/domain/**/*.test.ts`，Vitest，纯 Node，无 DOM。
2. **玩法一致性套件**：对注册表中每个 `Gameplay` 跑同一组契约测试。
3. **新旧 parity**：迁移期间，同一组 fixtures 同时喂旧实现与新实现，比较：
   - `displayText` / 简繁 / 大小写；
   - `pickSpawn` / `pickBatch` 的文本与角色；
   - `judge` 的 outcome；
   - `promptView` 的 label / hint / speakText。
   随机性用 seeded `RandomPort` 固定。
4. **适配器契约**：同一组测试跑 `adapters/web`、`adapters/memory`、`adapters/api`（假 HTTP）。
5. **架构边界**：`scripts/check-domain-boundaries.mjs` 扫描禁用 API 与反向 import。
6. **E2E**：现有 `tests/static-modes-e2e.mjs`、`hover-e2e.mjs`、`mobile-e2e.mjs` 每阶段跑一次。
7. **构建**：`npm run build` 每阶段跑一次。

### 7.2 玩法契约测试（LSP）

```ts
for (const g of allGameplays()) {
  test(`${g.id}: supports is safe`, () => {
    for (const topic of fixtures.topics) {
      assert.doesNotThrow(() => g.supports(topic));
      assert.equal(typeof g.supports(topic), 'boolean');
    }
  });
  test(`${g.id}: round returns valid verdicts`, () => {
    const round = g.createRound(fixtureFor(g));
    const p = round.nextPresentation(new Set());
    if (p) {
      const v = round.judge({ presented: p.items[0], displayText: p.items[0].displayText });
      assert.ok(['correct', 'wrong', 'partial', 'ignore'].includes(v.outcome));
      assert.equal(typeof v.countWrong, 'boolean');
      assert.ok(Array.isArray(v.effects));
      assert.ok(['next', 'stay', 'complete'].includes(v.transition));
    }
  });
}
```

新增玩法时，这套测试自动覆盖，避免“写了个不符合契约的玩法”。

### 7.3 整体验收

- 新增玩法：新建一个领域文件 + 在 `gameplay/index.ts` 注册一行；不改 `game.js`、`modes.js`、`state.js` 的玩法枚举。用代码结构测试验证。
- `src/domain` 无 `window/document/fetch/localStorage`；CI 边界检查通过。
- 内容/进度/设置/音频端口可替换：内存假 API 与 Web 适配器跑同一套契约测试。
- 现有 147 个测试 + 新增领域测试 + parity + e2e 全绿。
- 每个阶段 `npm run verify` 通过，且没有未处理的控制台错误。
- 最终 `game.js` ≤ 400 行，`state.js` 兼容层 ≤ 120 行。

## 8. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| 玩法手感回归 | 高 | parity 测试 + 每阶段 E2E + 手工冒烟清单（动态/静态/数学/对话/拼词语） |
| 新旧结构长期并存 | 中 | 每阶段明确“删除哪条旧路径”；阶段 5 设硬退出条件 |
| 静态布局过复杂 | 高 | 放到阶段 4；先抽顺序数据与判定，布局只做渲染；快照对比 |
| 测试运行器变更 | 低 | 保留 `node:test`；领域测试独立脚本；CI 两个都跑 |
| 文本边界（简繁/英文词块/拼音） | 中 | 先抽纯函数 + golden tests，再迁玩法 |
| 性能 | 中 | 领域同步、无额外 DOM 读取；可见文本集合每拍只算一次 |
| 未提交改动冲突 | 高 | 阶段 0 强制提交或分支；每阶段独立 commit |
| 抽象过度 | 中 | 契约只保留真实消费的方法；端口按消费方拆；先迁移一个玩法验证 |

## 9. 留给构建者的决定

以下不改变“做什么”，由构建者按仓库习惯决定：

- 领域测试用 Vitest 还是 `tsx` + `node:test`（推荐 Vitest，与 Vite 一致）。
- 玩法用闭包工厂还是 class（推荐闭包工厂，贴近现有代码风格）。
- `Effect` 词汇表的最终命名与细分粒度。
- 端口方法的同步/异步签名细节。
- `js/*` 最终是留在 `js/` 还是迁到 `src/adapters/web/`。
- 阶段 2 与阶段 3 的先后（若后端接入提前）。

## 10. 已确认的决定

- 采用路线 A，分阶段做，不推倒现有 UI。
- 保持现有玩法、动画、语音、题库和静态托管形态。
- 先解决“玩法扩展混乱”，再解决“后端/多端替换”，两者共用同一套领域核心。
- 不引入 React/Vue，不做大爆炸 ESM 重写。

## 11. 附录：玩法迁移矩阵

| 玩法 id | 现状位置 | 目标文件 | 迁移阶段 | 备注 |
|---|---|---|---|---|
| `find` | `modes.js` | `gameplay/find.ts` | 1 | 作为契约样板 |
| `build` | `modes.js` | `gameplay/build.ts` | 2 | 含古诗分句、英文词块 |
| `match` | `modes.js` | `gameplay/match.ts` | 2 | 反义/同义配对 |
| `pair-word` | `modes.js` | `gameplay/pair-word.ts` | 2 | 拼词语，含干扰项规则 |
| `odd` | `modes.js` | `gameplay/odd.ts` | 2 | 找不同 |
| `rush` | `modes.js` + `rush-timer.js` | `gameplay/rush.ts` | 2 | 倒计时留在 Web |
| `dialogue` | `dialogue.js` | `gameplay/dialogue.ts` | 2 | 先接适配器，后纯化 |
| `math` | `math.js` + `math-gen.js` | `gameplay/math.ts` + `math/*` | 4 | 出题已较纯，主要是面板/报告 |
| `static-find` | `modes-static.js` | `gameplay/static-find.ts` | 4 | 布局仍在 Web |
| `static-order` | `modes-static.js` + `static-layout.js` | `gameplay/static-order.ts` | 4 | 顺序数据迁领域，布局留 Web |
| `fighter` | `fighter.js` | 不迁玩法 | — | 输入通道，保留 Web 适配器 |
