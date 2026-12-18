# 更新记录

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 的基本结构，并使用语义化版本号。版本号和 `package.json` 保持一致；Git 标签使用 `vX.Y.Z`。

## [Unreleased]

### 修复

- 音频发布一致性：将 `zh-numbers` 录音与清单纳入 Git，新增 `check:audio:tracked` 检查（CI 与 `verify` 均执行）；构建、E2E 准备和发布冒烟统一从发布物自身的 `assets/audio/index.json` 与清单推导预期目录和录音，避免本机与线上口径不一致。
- TTS 缓存服务默认 fail-closed：未配置 `ALLOWED_ORIGINS` 时启动失败/请求返回 503；`ALLOW_MISSING_ORIGIN` 与 `TRUST_PROXY` 默认关闭，并补全来源允许列表与代理头校验测试。
- CI 的 `verify` job 补齐 `check:css` 与 `typecheck:api`，与本地 `npm run verify` 的静态检查集合一致。
- Pages 发布在 `upload-pages-artifact` 与 `deploy-pages` 之间通过本地 node action 轮询 Actions Results 的 Twirp `ListArtifacts` 接口，确认 `github-pages` 在 `deploy-pages` 实际查询的服务中可见后再部署，规避 “No artifacts named github-pages” 误报。
- 将结算流程从 `js/game.js` 提取到 `src/app/game/end-flow.ts`，通过 `src/main.ts` 组合根显式注入依赖，并补充单元测试。
- 将换题流程从 `js/game.js` 提取到 `src/app/game/target-flow.ts`，复用 `target-pick` 纯选择逻辑，并补充静态/动态、暂停、结算和整句朗读分支测试。
- 将主题进入的纯元信息计算（身份、题库 key、级数、玩法覆盖与选择 id）提取到 `src/app/game/topic-plan.ts`，通过 `src/main.ts` 注册 `topicPlan`，并补充 8 个单元测试。
- 将主题题目解析（数学生成/每日题/错题复习池/普通题库加载与过期请求判断）提取到 `src/app/game/topic-items.ts`，通过 `src/main.ts` 注册 `topicItems`，并补充 8 个单元测试。
- 统一 `game.js` 主题请求会话适配：无 `topicSession` 模块时使用同接口本地兜底，消除 `enterTopic`/诊断接口重复分支。
- 将 `enterTopic` 尾段（过期请求检查、nextTopic 组装、状态/选关写入、starting/started 标记）提取到 `src/app/game/topic-entry.ts`（`finalizeTopicEntry`），并补充 3 个单元测试。
- `npm run lint` 增加 `--max-warnings` 基线（当前 363），防止新增 warning；后续清理 warning 时同步下调。
- 小批清理 `js/game.js` 安全 lint warning（unused catch/const），lint 基线从 403 下调到 391。
- 小批清理全仓 `prefer-const` warning（28 处，含 `js/audio.js` manifest 缓存声明等），lint 基线从 391 下调到 363。
- ESLint 为 `js/**/*.js` 声明 `App` 全局只读，消除 104 条 `App is not defined` 噪声 warning；lint 基线从 363 下调到 259。
- 清理剩余 lint warning（`no-unused-vars`/`no-empty`/`no-var`/`no-constant-binary-expression`/未使用 eslint-disable 指令等），并移除 `js/modes.js` 中未定义 `charPinyins` 的死分支；lint 基线下调到 0。
- 为 `js/access.js`、`js/rush-timer.js`、`js/teardown.js`、`js/bubble-metrics.js`、`js/screen-probe.js`、`js/settings-schema.js` 与 `js/config.js` 补 `// @ts-check` 和最小 JSDoc，并从 `check-deps` 未检查白名单移除（白名单 56 → 49）。
- 将 `js/static-layout.js` 的纯计算（`textFit` / `neatGrid` / `pickMatrixCount`）提取到 `src/app/game/static-layout-calc.ts`，通过 `src/main.ts` 注册 `staticLayoutCalc`；`static-layout.js` 保留 fallback 委托，并补充 5 个单元测试。
- 将 `js/spawn.js` 的皮肤策略归一化纯函数 `resolveSkinPolicy` 提取到 `src/app/game/spawn-policy.ts`，通过 `src/main.ts` 注册 `spawnPolicy`；`spawn.js` 保留 fallback 委托，并补充 4 个单元测试。
- 线上发布冒烟对每个音频目录抽样首/中/末最多 3 条录音，并增加“线上缺音频索引必须失败”的测试。

### 文档

- 同步 `docs/TESTING.md` 的验证清单、CI 步骤与 Node 版本说明；清理文档与脚本中过时的音频文件数量描述。

## [1.0.0] - 2026-12-14（当前 main 基线，尚未打标签）

### 新增

- 增加音频清单完整性检查，校验清单引用的录音存在且非空。
- 增加构建产物与线上站点冒烟检查，覆盖页面资源、全部关卡数据和每类录音样本。
- 增加 PR 模板、资源重建说明和发布/回滚流程。
- 增加标签触发的 GitHub Release 工作流。

### 变更

- `engines` 调整为 `>=20.0.0`；CI 的 `verify` job 使用 Node 20 / 22 矩阵，`e2e` 与 `deploy` job 使用 Node 22。
- 对话浏览器 E2E 与 TTS 缓存服务测试纳入主验证流程和 CI。
- 本地录音继续随 Git 管理，新增音频不再被 `.gitignore` 整体忽略。
- 原始语料默认纳入版本管理；受版权、体积或来源限制的文件必须逐项说明，不能继续使用整类忽略规则。
- 修正架构、测试、玩法与部署文档中和当前代码不一致的说明。

### 修复

- 收口当前在途的玩法判定、有序回合、选题竞态、过期节点、拼音发音、设置与静态布局问题，具体改动以对应提交为准。

### 验证基线

- Node 测试、领域测试、TTS 服务测试、浏览器主 E2E、对话 E2E 与发布冒烟的最终数量以 `docs/TESTING.md` 的最近一次记录为准。
- 本次验证未放宽断言，也未跳过已知失败用例。

[Unreleased]: https://github.com/yulinxx/MagicClick/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/yulinxx/MagicClick/tree/fd085fd0
