# MagicClick SOLID 重构实施计划（阶段 0–5）

> 依据：`docs/superpowers/specs/2026-12-10-solid-refactor-design.md`（已批准）
> 日期：2026-12-10
> 原则：每阶段独立可发布、可回滚；先建安全网，再迁移。
> 状态说明（2026-12-14）：这是历史实施计划，复选框和阶段标签未完整回填；实际落地范围以 Git 历史和 `docs/MagicClick 当前实现架构.md` 为准，不能仅凭未勾选框判断任务未做。

## 0. 执行约定

- 每个阶段一个分支或一组独立 commit；阶段结束打 tag：`refactor-stage-N`。
- 每阶段完成前必须跑：`npm run check && npm test && npm run typecheck && npm run e2e`。
- 不改变现有视觉、动画、语音、题库、静态托管形态。
- 领域层（`src/domain/**`）不得出现 `window`、`document`、`fetch`、`localStorage`、`navigator`、`requestAnimationFrame`、`HTMLElement`。
- 旧 `App.get` 只在 `src/app/legacy/**` 与新旧兼容层出现；阶段 5 后新代码禁止使用。

## 1. 阶段 0：基线

### 1.1 目标

- 当前工作区形成可回滚基线。
- 建立领域测试运行器与边界检查脚本。
- 固定 fixtures，供后续 parity 测试使用。

### 1.2 任务

- [ ] 提交当前改动（设计稿、静态布局修复、测试稳定性修复）。
- [ ] 打 tag：`git tag refactor-baseline`。
- [ ] 新增 `tsconfig.domain.json`：
  - `strict: true`、`noEmit: true`、`moduleResolution: bundler`、`lib: ["ES2022"]`（不含 DOM）。
  - `include: ["src/domain/**/*.ts", "src/ports/**/*.ts"]`。
- [ ] 新增 Vitest（与 Vite 5 一致）：
  - `npm i -D vitest`
  - `vitest.config.ts`：`environment: 'node'`，`include: ['tests/unit/**/*.test.ts']`。
  - `package.json` 增加 `"test:domain": "vitest run"`。
- [ ] 新增 `scripts/check-domain-boundaries.mjs`：
  - 扫描 `src/domain/**/*.ts`、`src/ports/**/*.ts` 的禁用标识符与 import 路径。
  - 失败时打印文件、行号、命中词，退出码 1。
  - `package.json` 增加 `"check:domain": "node scripts/check-domain-boundaries.mjs"`。
- [ ] 新增 `tests/fixtures/`：
  - `topics.json`：每个玩法一份最小主题（find/build/match/pair-word/odd/rush/dialogue/math/static-find/static-order）。
  - `levels.json`：每个主题 1–2 个关卡档位。
  - `resolution-contexts.json`：默认设置、静态/动态、tier、fighterMode 组合。
  - 从现有 `data/manifest.json` 与 `data/*/` 抽样生成，不复制全量数据。
- [ ] 记录基线：
  - `npm run verify` 输出保存到 `docs/superpowers/baseline-verify.log`（可选，若仓库不存日志则写进 commit message）。
  - 确认 100/100 E2E 通过。

### 1.3 退出条件

- `npm run verify` 全绿。
- `npm run test:domain` 可运行（即使只有 1 个占位测试）。
- `npm run check:domain` 可运行且当前 `src/domain` 为空时通过。
- `refactor-baseline` tag 存在。

## 2. 阶段 1：契约 + find

### 2.1 目标

- 建立 `Gameplay` 契约、注册表、解析上下文。
- `find` 玩法迁入领域，旧 `modes.js` 通过 facade 路由。
- 新增测试玩法只需注册一行。

### 2.2 任务

- [ ] 新建 `src/domain/model.ts`：`Item`、`Topic`、`Level`、`LevelMeta`、`GameplaySettings`、`Lang`。
- [ ] 新建 `src/ports/random.ts`：`RandomPort`（`next`、`pick`、`shuffle`）。
- [ ] 新建 `src/domain/gameplay/contract.ts`：
  - `Gameplay`、`ResolutionContext`、`RoundInput`、`RoundShared`、`GameplayRound`、`Presentation`、`PresentedItem`、`AnswerInput`、`Verdict`、`Effect`、`PromptView`。
  - `interaction: 'tap' | 'slot' | 'panel'` 与可选方法 `place` / `orderView` / `panelView` / `panelAction`。
- [ ] 新建 `src/domain/gameplay/registry.ts`：
  - `register` / `resolve(topic, ctx)` / `has` / `all` / `byId`。
  - 注册时校验 `interaction` 所需方法齐全，重复 id 抛错。
- [ ] 新建 `src/domain/text/text-policy.ts`：
  - 从 `modes.js` 提取显示文本、简繁、大小写、切词、朗读文本。
  - 纯函数，不读全局。
- [ ] 新建 `src/domain/gameplay/find.ts`：
  - 以现有 `resolveMode['find']` / `pickSpawn` / `handleClick` 行为为基准。
  - 用 `RandomPort`；不直接 `Math.random`。
- [ ] 新建 `src/domain/gameplay/index.ts`：`register(find)`。
- [ ] 新建 `src/app/legacy/gameplay-facade.ts`：
  - 把旧 `modes` API（`resolveMode`、`pickSpawn`、`handleClick`、`getDisplayText`）映射到契约。
  - `App.provide('modes', facade)` 在启动时注入。
- [ ] 修改 `js/modes.js`：
  - find 相关分支删除或改为调用 facade。
  - 保留 `VERDICT` 等旧导出到阶段 2。
- [ ] 新增测试：
  - `tests/unit/domain/registry.test.ts`：重复注册、优先级、异常 `supports`、未知主题回退 find。
  - `tests/unit/domain/find.test.ts`：出题角色、判题结果、显示文本。
  - `tests/unit/domain/conformance.test.ts`：所有已注册玩法的契约一致性。
  - `tests/parity/find.parity.test.ts`：固定 fixtures 同时跑旧实现与新实现，比较语义结果。

### 2.3 退出条件

- find 的 E2E 与 parity 通过。
- 在 `gameplay/index.ts` 注册一个临时测试玩法，`conformance` 自动覆盖；删除后无残留。
- `npm run check:domain` 通过。

## 3. 阶段 2：动态玩法

### 3.1 任务

- [ ] 迁入 `build`、`match`、`pair-word`、`odd`、`rush`。
- [ ] `dialogue` 先通过 facade 接入契约，保留 `dialogue.js` 表现层。
- [ ] 删除 `modes.js` 的 `resolveMode` 字符串 if 链，改为 `registry.resolve(topic, ctx)`。
- [ ] `PLAY_VARIANTS`、设置面板玩法选项、随机池由注册表 `variant` 元信息生成。
- [ ] `state.currentMode` 改为 `string`，由 `registry.has(id)` 校验，非法值回退 `find`。
- [ ] `noVariantTopics` 改为 `variantAllowed(topic)` 领域函数。
- [ ] 每个玩法补 parity 测试与 conformance 测试。

### 3.2 退出条件

- `modes.js` 不再包含玩法 id 分支。
- 动态玩法 E2E、parity 全绿。
- 新增一个玩法仍只需文件 + 注册行。

## 4. 阶段 3：端口 + 组合根

### 4.1 任务

- [ ] 新建 `src/ports/*`：content、progress、settings、wallet、audio、visibility、clock、storage、auth。
- [ ] 新建 `src/adapters/web/*`：包装现有 `data-loader`、`localStorage`、`audio.js`、`screen-probe`。
- [ ] 新建 `src/adapters/memory/*`：测试与本地演示。
- [ ] 新建 `src/adapters/api/*`：HTTP 骨架 + 内存假 API。
- [ ] `js/content.js`、`js/progress.js`、`js/state.js`、`js/config.js` 改为 facade。
- [ ] 新建 `src/app/composition.ts`：选择适配器、构造领域、注入旧 facade。
- [ ] `src/main.ts` 在 `App.init()` 前调用 `compose()`。
- [ ] 适配器契约测试：同一套测试跑 web / memory / api。

### 4.2 退出条件

- Web 行为不变；用内存假 API 替换内容/进度后测试通过。
- `npm run check:domain` 通过。
- `state.all()` 仍是活对象，`flyingElements` 引用不变。

## 5. 阶段 4：数学 + 静态

### 5.1 任务

- [ ] `math-gen.js` 迁入 `src/domain/math/generator.ts`，用 `RandomPort`。
- [ ] 数学回合、判题、掌握度、错题、每日挑战迁入领域。
- [ ] `math` 实现 `interaction: 'panel'`，`panelView` / `panelAction` 返回结构化视图。
- [ ] `static-find` / `static-order` 的顺序数据、槽位判定、干扰项迁入领域。
- [ ] `static-layout.js` 只保留测量、摆放、拖拽、点击、渲染。
- [ ] 数学与静态玩法 parity + 现有静态 E2E。

### 5.2 退出条件

- `static-layout.js` 不再构建题目数据。
- 数学/静态 E2E、parity 全绿。

## 6. 阶段 5：流程拆分 + ESM 收敛

### 6.1 任务

- [ ] 拆 `game.js` 为 `RoundController`、`TargetPresenter`、`SkinPicker`、`SessionLifecycle`。
- [ ] `SkinPicker` 抽成纯函数 `pickSkin({ skins, level, settings, tier, random, kidUnsafe })`。
- [ ] 旧模块逐个改为显式 import；`App.get` 只保留在 `src/app/legacy/**`。
- [ ] `state` facade 删除。
- [ ] `game.js` ≤ 400 行，`state` 兼容层 ≤ 120 行。
- [ ] `src` 严格类型：`tsc --noEmit` 无错误。

### 6.2 退出条件

- 新代码无全局 `window.*` / `App.get`。
- `npm run verify` 全绿。
- 新增玩法仍只需领域文件 + 注册行。

## 7. 每阶段验证清单

```bash
npm run check
npm test
npm run typecheck
npm run test:domain
npm run check:domain
npm run e2e
```

手工冒烟（每阶段一次）：

- 动态：找一找 / 拼一拼 / 配对 / 拼词语 / 找不同 / 冲刺 / 对话。
- 静态：点击拼句 / 拖拽拼句 / 静态找一找。
- 数学：数学闯关 / 九九乘法表 / 学数字 / 报告。
- 设置、皮肤、语音、金币、暂停/恢复、横竖屏切换。
