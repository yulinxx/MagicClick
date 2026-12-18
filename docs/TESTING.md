# 测试与自动化

> 最后同步：2026-12-17（以 `package.json` scripts、`.github/workflows/ci.yml`、`vitest.config.ts` 与 `tests/` 实际内容为准）

## 一键完整验证

```bash
npm install
npm run verify
```

Windows PowerShell 可把 `npm` 换成 `npm.cmd`。`npm run verify` 按顺序以 `&&` 串联执行，任一步失败即中止：

1. `npm run check`：题库、拼音、繁体、重复、数量与空填充校验；
2. `npm run check:audio`：按 `assets/audio/index.json` 校验 12 个音频目录的清单引用存在且非空；
3. `npm run check:audio:tracked`：用 Git 跟踪清单确认预期目录、manifest 和全部引用录音都已入库；
4. `npm run check:domain`：领域层边界检查（`src/domain/**`、`src/ports/**` 不得引用 DOM / 存储 / 网络等平台 API）；
5. `npm run check:css`：CSS 护栏检查（`scripts/check-css-guardrails.mjs`）；
6. `npm run check-deps`：以 `--strict` 检查未注册模块依赖和全部模块环，并阻止已治理的反向依赖回潮；当前要求零环，出现任意环即失败；
7. `npm run lint`：ESLint 基础检查（架构边界为 error）；`--max-warnings 0` 锁定 warning 基线为 0，不允许新增；
8. `npm test`：全部 Node 测试（`scripts/run-tests.mjs` 递归收集 `tests/**/*.test.mjs`，包括需求回归与发布工具反例）；
9. `npm run typecheck`：TypeScript strict 类型检查；
10. `npm run typecheck:domain`：领域层类型检查（`tsconfig.domain.json`）；
11. `npm run typecheck:api`：API 服务类型检查（`services/api/tsconfig.json`）；
12. `npm run test:domain`：领域层 vitest 单测与一致性测试；
13. `npm run test:tts`：通过 `npm --prefix services/tts-cache ci` 安装并运行 TTS 缓存服务测试；
14. `npm run e2e`：先 `vite build`，再运行 `tests/static-modes-e2e.mjs` 的真实点击 / 拖拽 / 音频请求 / 布局 E2E；
15. `npm run e2e:dialogue`：复用已有 `dist/`，运行英语对话专项 E2E；
16. `npm run smoke:release`：检查 `dist/` 入口资源、全部关卡 JSON、发布物音频索引、预期目录清单与样本。

`npm run e2e` 已包含构建；`verify` 最后仍会执行 `smoke:release`，因此检查的是最近一次 E2E 构建产物。需要单独重新构建时运行 `npm run build`。

## 当前状态

- 2026-12-18 同步实测（含 P3-2/P3-5 小切片与 lint warning 清零）：Node 测试 **272/272** 通过，领域测试 **27 个文件 / 116/116** 通过，TTS 服务测试 **43/43** 通过，主 E2E **120/120** 通过，对话 E2E **43/43** 通过；`lint`（0 error / 0 warning）、`typecheck` 三组、数据/音频/音频入库/领域/依赖检查均通过。模块依赖图为 **0 组环**。发布冒烟覆盖 **72 个关卡数据文件、12 份音频清单 / 12,752 个目录内唯一录音路径**（同一拼音文件被多个汉字复用时只检查一次），线上每个音频目录抽样首/中/末最多 3 条录音。
- 本机版本为 Node 24.21.0；CI 的 `verify` job 使用 Node 20 / 22 矩阵，`e2e` 与 `deploy` job 使用 Node 22；实际结果以 Actions 记录为准，不能把本机结果表述为某个 CI Node 版本已验证。
- 2026-12-17 整改前对线上站点执行过只读冒烟：线上缺少 `zh-numbers` manifest 与录音（404），验证了本次新增的预期音频目录与实际发布物校验会拦截该缺口；是否已修复以重新部署后的线上冒烟为准，不代表当前分支已经部署。
- 历史上 `tests/unit.test.mjs` 的飞行轨道源码匹配失败与 REQ6、REQ7、REQ9 发音断言失败均已过时，不再列为当前失败项。
- 如再次出现失败，不要为了通过而删除或放宽断言；应记录失败用例、实际结果与最小复现，并单独评审修复。

## 常用拆分

```bash
npm test                         # Node 单测（含 tests/unit.test.mjs，不含 vitest 文件）
npm run test:requirements        # 当前用户需求专项回归
npm run test:domain              # 领域层 vitest（tests/unit/domain、tests/parity）
npm run check:domain             # 领域边界检查
npm run typecheck:domain         # 领域层类型检查
npm run e2e                      # 完整浏览器 E2E（含 vite build）
npm run build && npm run e2e:dialogue   # 英语「对话」玩法 E2E，需要先有 dist/
npm run test:tts                 # 安装并运行 TTS 缓存服务测试
npm run check:audio              # 全部录音清单完整性
npm run check:audio:tracked      # 确认录音清单与引用文件已随 Git 入库
npm run build && npm run smoke:release # 构建产物静态冒烟
npm run typecheck
npm run check
npm run build
```

## 测试分层

| 层 | 命令 | 范围 |
|---|---|---|
| Node 单测 / 集成测试 | `npm test` | `tests/**/*.test.mjs`，由 `scripts/run-tests.mjs` 递归收集并调用 `node --test`；文件数与通过数以当次输出为准 |
| 需求回归 | `npm run test:requirements` | `tests/requirements-regression.test.mjs` |
| 领域层单测 | `npm run test:domain` | `vitest run`，配置见 `vitest.config.ts`：`tests/unit/**/*.test.ts`、`tests/parity/**/*.test.ts`，环境 node；当前 27 个文件、116 个用例，以当次输出为准 |
| 浏览器 E2E | `npm run e2e` | `tests/static-modes-e2e.mjs`，需要本机 Chrome |
| 英语对话 E2E | `npm run e2e:dialogue` | `tests/dialogue-e2e.mjs`，需要 `dist/`；已纳入 `verify` 和 CI 的 `e2e` job |
| TTS 服务测试 | `npm run test:tts` | `services/tts-cache/src/*.test.mjs`，每次通过 `npm ci` 安装子服务依赖 |
| 发布物冒烟 | `npm run smoke:release` | `dist/` 页面资源、全部关卡 JSON、发布物内音频索引、预期目录 manifest 与抽样录音；线上每个音频目录抽样首/中/末最多 3 条。线上可用 `node scripts/release-smoke.mjs --url <地址>`，不会读取本机音频目录 |

注意：`npm test` 只收集 `.test.mjs`，不会执行 `.test.ts`；领域层 vitest 文件只能由 `npm run test:domain` 运行。`tests/fixtures/*.json`（`levels.json`、`resolution-contexts.json`、`topics.json`）为领域层测试的固定样例数据，其中 `tests/unit/domain/placeholder.test.ts` 读取 `topics.json`。

## Chrome 自动发现

E2E 不要求固定安装在 macOS `/Applications`。`tests/static-modes-e2e.mjs` 按以下顺序查找：

1. 环境变量：`CHROME_PATH` 优先，其次 `CHROME_BIN` / `CHROMIUM_PATH` / `CHROME`；
2. Windows：`Program Files`、`Program Files (x86)`、`%LOCALAPPDATA%` 下的 Google Chrome，以及 Microsoft Edge 常见安装路径；
3. macOS：`/Applications` 下的 Google Chrome、Chromium、Microsoft Edge，以及 `~/Applications` 下的 Google Chrome；
4. Linux：`/usr/bin` 下的 `google-chrome`、`google-chrome-stable`、`chromium`、`chromium-browser`、`microsoft-edge`，以及 `/snap/bin/chromium`、`/opt/google/chrome/chrome`；
5. 以上路径都不存在时，用 `where`（Windows）或 `which`（其它平台）在 `PATH` 中查找 `chrome.exe` / `msedge.exe` / `chromium.exe`，或 `google-chrome`、`google-chrome-stable`、`chromium`、`chromium-browser`、`microsoft-edge`、`chrome`。

仍找不到时脚本报「未找到 Google Chrome」并退出。`tests/dialogue-e2e.mjs` 同样优先读取 `CHROME_PATH`。

找不到浏览器时，指定绝对路径：

```bash
CHROME_PATH=/usr/bin/google-chrome npm run e2e
```

```powershell
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm.cmd run e2e
```

`E2E_SERVE_ROOT` 可指定 `tests/static-modes-e2e.mjs` 要托管的构建目录，默认 `dist/`；`tests/dialogue-e2e.mjs` 对应的变量是 `DIALOGUE_E2E_ROOT`。`static-modes-e2e.mjs` 每轮通过系统分配空闲端口启动静态服务与 CDP，避免误连遗留浏览器；结束时按进程树清理 Chrome 和静态服务。等待超时会输出当前玩法、题池、节点状态，以及 `spawn.getDiagnostics()` 的启动/停止/tick/出生计数、定时器与补发队列状态、最后一次 tick 原因和 `document.visibilityState`，便于定位，但不会自动放宽断言。

pair-word 首次生成后 `nodes=0` 的历史空场已取得直接移除轨迹：候选生成并成功挂载，随后外层泡泡在出生后数毫秒收到 `animationend`，被统一结束回调移除，期间没有 stop 或清场。`style-kids.css` 的 `prefers-reduced-motion: reduce` 规则会把动画时长强制为 `0.01ms !important`；通过 CDP 强制该偏好可确定性复现 `computedDuration=1e-05s`、`elapsedTime=0.00001` 和节点秒删。现在飞行轨道以内联 `animation-duration: ... !important` 保留实际寿命，装饰性子动画仍遵循减少动态效果设置；E2E 已增加 reduce 下的节点存活与秒级时长回归。

上述证据确认了“短动画自然结束并触发回收”这一直接机制，但最初自然失败轮没有记录媒体查询状态，因此其**自然触发来源**仍为 **INCONCLUSIVE**；不能宣称已证明当时由系统 reduced-motion 触发。另有独立缺陷：`state.freshState()` 曾让多局共享默认数组/对象，已改为逐局复制并增加回归；这不能单独作为 DOM 空场的已证实根因。

## 需求回归矩阵

`tests/requirements-regression.test.mjs` 对齐本次用户问题与长期规则，共 12 个用例（REQ1–REQ10，其中 REQ4B、REQ9B 为子项）。断言以发布版「女声（female）单音色」为准：套件校验 female 样本文件存在且大于 800 字节，不对 male 目录做断言。

| 编号 | 需求 | 自动化检查 |
|---|---|---|
| REQ1 | 英语学词语：en-words 恢复 L01 女声单音色，题库保留且不崩溃 | `cat` / `dog` / `bird` 女声样本；L1–L10 题库不少于 700 条 |
| REQ2 | 英语日常口语：en-words + en-sentences 恢复 L01 女声，题库保留 | `cat`、`hello`、`good morning` 等女声样本；`common_grade-pool` 非空 |
| REQ3 | 英语拼词语：答对显示中文；左上角提示常驻；支持静态/动态 | 138 条英文拼词都有中文释义；`render.chineseMeaning`；答对后中文释义渲染；`hints.js` 的 pair-word 提示常驻；静态批次渲染 |
| REQ4 | 学汉字：L01 单字录音完整，原字朗读，防止 ended/error 竞态 | `zh-chars` 覆盖 L01 全部单字且有女声文件；题库不少于 3000 字；`speakTextFor` 与 `audio.js` 的 `ended` / `error` / play rejection 防竞态分支 |
| REQ4B | 学词语：zh-words / zh-word-pairs 恢复 L01 女声，按词长路由逻辑保留 | `爸爸`、`妈妈`、`阿姨`、`朋友` 女声样本；题库不少于 1500 词；`audio.js` 按 2–3 字与 4 字的路由 |
| REQ5 | 学近反义词 / 学同义词：题库保留，词对恢复 L01 女声发音 | 近义词、反义词题库各不少于 50 条；`zh-word-pairs` / `zh-words` 女声样本 |
| REQ6 | 学成语 / 词句组合：动态与静态完成后整条只播一次 | 成语、词句题库全部有录音；动态完成调用一次 `speakIdiom`、不调用 `speakTwice`；静态 `finishSequence` 同理 |
| REQ7 | 学古诗：全诗本地录音，完成后整首朗读 | 古诗题库不少于 18 首，全部有录音；`showFullPoem` 与静态整首 `speakIdiom` |
| REQ8 | 学拼音：标准拼音发音、首页首位、静态对称美观 | 前 3 级拼音全部有录音；`speakTextFor` 用标准拼音；首页主题排序；静态网格 `neatGrid` 末行居中 |
| REQ9 | 拼词语：完整词发音、静态/动态、每批无重复歧义 | `zh-word-pairs` / `en-word-pairs` 女声样本；同一批不出现「小鱼 / 小熊」式歧义干扰项；重听读完整词 |
| REQ9B | 日常口语答对后：static-order 题面不重复英文整句，只留中文释义 | `showChineseMeaning` 在 static-order 下不追加英文原文 |
| REQ10 | English 语音生成：英语各主题音频 + 可重复脚本 + 中文释义来源 | `gen-missing-speech.py` 覆盖 en 目录与 `EN_VOICES` / `ZH_VOICES` / `GENDERS`；`en_compound_zh.tsv` 含 `hotdog 热狗`、`waterfall 瀑布` |

现有 `tests/static-modes-e2e.mjs` 覆盖静态点选 / 排序 / 触屏拖拽、动态玩法回归、九九乘法表、学数字与学字母、拼句、级数、简繁、设置、多视口（320×568、390×844、667×375、844×390 等）与控制台零错误。主题入口等待绑定到该次请求的 `started` 与静态泡泡就绪；`getTopicRequestDiagnostics()` 可区分 `loading`、`cancelled`（含 `menu:*` / `exit-game` 等来源）和 `start-exited`，并通过 700ms 延迟加载与加载中重开菜单的故障注入回归。取消后不会自动重试或让旧请求重开，仍遵循最后一次用户选择获胜。`tests/pair-word-audio.test.mjs`、`tests/pinyin-speech.test.mjs`、`tests/audio-calibration.test.mjs`、`tests/audio-gender.test.mjs` 分别保护音频细节；`tests/peek-game.test.mjs`（遮遮看）、`tests/dialogue-mode.test.mjs`（英语对话解析为 dialogue 玩法）、`tests/hover-no-pause.test.mjs`（悬停只减速、不暂停）分别保护对应玩法。

## 语音资产重新生成

运行时录音位于 `assets/audio/<目录>/`，每个目录含 `female/`、`male/` 与 `manifest.json`（schema v2）。

### 补齐缺失资产（推荐）

只生成缺失资产（不会覆盖已有录音；只写入新 key，并把两种音色补齐）：

```bash
python3 scripts/gen-missing-speech.py --dry-run
python3 scripts/gen-missing-speech.py
```

或 `npm run speech:missing`。可用 `--only en` / `--only zh` 限定范围。脚本覆盖：

- `en-words`：各级英语词条（L1–L10）；
- `en-common`：完整 `common_grade-pool`，共用 `en-words` 目录；
- `en-sentences`；
- `en-word-pairs`；
- 近/反义词、同义词中尚未覆盖的中文词（写入 `zh-word-pairs` 目录）；
- `female` / `male` 双音色 MP3。

### 全量重建学字母 / 学拼音（谨慎）

`npm run speech` 对应 `scripts/gen-speech.py`，是「学字母 / 学拼音」的全量重建，会重新合成 `en-alphabet` 与 `zh-pinyin` 的录音。仅在需要整体重做这两类资产时运行，不要作为日常补齐使用。

生成需要 `edge-tts`（版本固定在 `scripts/requirements-speech.txt`）与网络；运行时资产随 Git 提供，克隆后无需 Python。**只跑 `npm test` 不会重新生成语音。** 原始语料与完整题库重建限制见 [RESOURCES.md](RESOURCES.md)。

## CI/CD

`.github/workflows/ci.yml`（名称 `CI/CD`）在 push 到 `main` / `master`、pull request 与手动触发（`workflow_dispatch`）时运行，包含三个 job：

- `verify` job（校验 + 单测 + 构建，Node 20 / 22 矩阵）：`audit:high` → `lint` → `check` → `check:audio` → `check:audio:tracked` → `check:domain` → `check:css` → `check-deps` → `typecheck` → `typecheck:domain` → `typecheck:api` → `test` → `test:domain` → `test:tts` → `build` → `smoke:release`；
- `e2e` job（无头 Chrome，Node 22）：自动定位 Chrome/Chromium/Edge，以 `CI=1` 运行 `npm run build:e2e`、主站 E2E 和 `npm run e2e:dialogue`，随后执行 `smoke:release`；
- `deploy` job（发布到 GitHub Pages，Node 22）：仅在 push 或手动触发且分支为 `main` 时执行，依赖 `verify` 与 `e2e` 两个 job，均通过后以 `GITHUB_PAGES=1` 构建并发布 `dist/`。发布后对 `actions/deploy-pages` 输出的 URL 执行线上冒烟，最多尝试 6 次；任一前置 job 失败则不会发布。
- `.nvmrc` 为 Node 22，`package.json` 的 `engines` 为 `>=20.0.0`；`verify` 同时验证 20 / 22，`e2e` 与 `deploy` 使用 22。GitHub 上的实际运行结果以 PR/Actions 记录为准。

本地 / PR 可直接用 `npm run verify` 一键复现主要门禁；CI 中的 `verify` job 不含浏览器 E2E，E2E 由 `e2e` job 单独执行。版本标签、Release 和回滚步骤见 [RELEASE.md](RELEASE.md)。
