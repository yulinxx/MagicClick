# 测试与自动化

> 最后同步：2026-12-12（以 `package.json` scripts、`.github/workflows/ci.yml`、`vitest.config.ts` 与 `tests/` 实际内容为准）

## 一键完整验证

```bash
npm install
npm run verify
```

Windows PowerShell 可把 `npm` 换成 `npm.cmd`。`npm run verify` 按顺序以 `&&` 串联执行，任一步失败即中止：

1. `npm run check`：题库、拼音、繁体、重复、数量与空填充校验；
2. `npm run check:domain`：领域层边界检查（`src/domain/**`、`src/ports/**` 不得引用 DOM / 存储 / 网络等平台 API）；
3. `npm test`：全部 Node 测试（`scripts/run-tests.mjs` 递归收集 `tests/**/*.test.mjs`，包括 `tests/requirements-regression.test.mjs` 需求回归套件）；
4. `npm run typecheck`：TypeScript strict 类型检查；
5. `npm run typecheck:domain`：领域层类型检查（`tsconfig.domain.json`）；
6. `npm run test:domain`：领域层 vitest 单测与一致性测试；
7. `npm run e2e`：先 `vite build`，再启动本地静态服务与无头 Chrome，运行 `tests/static-modes-e2e.mjs` 的真实点击 / 拖拽 / 音频请求 / 布局 E2E。

`npm run e2e` 已包含构建，因此 `verify` 不单独执行 `npm run build`；需要只检查构建时可单独运行 `npm run build`。

## 已知失败项

以下记录如实反映 2026-12-12 本地运行结果，修复前请保留，修复后再删除对应条目并更新日期。

- **`npm test` 当前有 1 个失败用例**（200 个用例：199 通过，1 失败）：
  - 失败用例：`tests/unit.test.mjs:433`「题面弹窗不压缩飞行轨道：横竖屏泡泡按车道分散落点」。
  - 原因：该用例用正则匹配 `js/spawn.js` 的源码文本（`const cap = isPersistentHint() ? Infinity … Math.min(r.bottom, cap)`），未匹配即失败；`js/spawn.js` 相对 HEAD 有未提交改动。
- **需求回归套件 REQ6、REQ7、REQ9（发音调用断言）本次运行全部通过**。此前有记录称这三项因发音调用断言失败；若再次出现，按同样方式补充到本节。
- 因 `npm run verify` 串联执行，上述失败会使它在 `npm test` 步骤中止，后面的 `typecheck`、`typecheck:domain`、`test:domain`、`e2e` 不会执行。
- 处理方式：不要为了通过而删除或放宽断言；如需修改失败用例，应单独评审。

## 常用拆分

```bash
npm test                         # Node 单测（含 tests/unit.test.mjs，不含 vitest 文件）
npm run test:requirements        # 当前用户需求专项回归
npm run test:domain              # 领域层 vitest（tests/unit/domain、tests/parity）
npm run check:domain             # 领域边界检查
npm run typecheck:domain         # 领域层类型检查
npm run e2e                      # 完整浏览器 E2E（含 vite build）
npm run build && npm run e2e:dialogue   # 英语「对话」玩法 E2E，需要先有 dist/
npm run typecheck
npm run check
npm run build
```

## 测试分层

| 层 | 命令 | 范围 |
|---|---|---|
| Node 单测 / 集成测试 | `npm test` | `tests/**/*.test.mjs`，共 25 个文件，由 `scripts/run-tests.mjs` 调用 `node --test` 执行 |
| 需求回归 | `npm run test:requirements` | `tests/requirements-regression.test.mjs` |
| 领域层单测 | `npm run test:domain` | `vitest run`，配置见 `vitest.config.ts`：`tests/unit/**/*.test.ts`、`tests/parity/**/*.test.ts`，环境 node；共 8 个文件、26 个用例 |
| 浏览器 E2E | `npm run e2e` | `tests/static-modes-e2e.mjs`，需要本机 Chrome |
| 英语对话 E2E | `npm run e2e:dialogue` | `tests/dialogue-e2e.mjs`，需要 `dist/`；不在 `verify` 与 CI 中 |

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

`E2E_SERVE_ROOT` 可指定 `tests/static-modes-e2e.mjs` 要托管的构建目录，默认 `dist/`；`tests/dialogue-e2e.mjs` 对应的变量是 `DIALOGUE_E2E_ROOT`。E2E 固定使用本机端口 8777（静态服务）与 9333（CDP），这两个端口被占用时需先释放。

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

现有 `tests/static-modes-e2e.mjs` 覆盖静态点选 / 排序 / 触屏拖拽、动态玩法回归、九九乘法表、学数字与学字母、拼句、级数、简繁、设置、多视口（320×568、390×844、667×375、844×390 等）与控制台零错误。`tests/pair-word-audio.test.mjs`、`tests/pinyin-speech.test.mjs`、`tests/audio-calibration.test.mjs`、`tests/audio-gender.test.mjs` 分别保护音频细节；`tests/peek-game.test.mjs`（遮遮看）、`tests/dialogue-mode.test.mjs`（英语对话解析为 dialogue 玩法）、`tests/hover-no-pause.test.mjs`（悬停只减速、不暂停）分别保护对应玩法。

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

生成需要 `edge-tts`（`pip install edge-tts`）与网络；运行时资产已随仓库提供。**只跑 `npm test` 不会重新生成语音。**

## CI/CD

`.github/workflows/ci.yml`（名称 `CI/CD`）在 push 到 `main` / `master`、pull request 与手动触发（`workflow_dispatch`）时运行，包含三个 job：

- `verify` job（校验 + 单测 + 构建）：`check` → `check:domain` → `typecheck` → `typecheck:domain` → `test` → `test:domain` → `build`；
- `e2e` job（无头 Chrome）：自动定位 `google-chrome` / `google-chrome-stable` / `chromium` / `chromium-browser` / `microsoft-edge`，写入 `CHROME_PATH` 后，以 `CI=1` 运行完整 `npm run e2e`；
- `deploy` job（发布到 GitHub Pages）：仅在 push 或手动触发且分支为 `main` 时执行，依赖 `verify` 与 `e2e` 两个 job，均通过后以 `GITHUB_PAGES=1` 构建并发布 `dist/`。任一前置 job 失败则不会发布。

本地 / PR 可直接用 `npm run verify` 一键复现主要门禁；CI 中的 `verify` job 不含 E2E，E2E 由 `e2e` job 单独执行。需要完全对齐 CI 时，请确认 `npm run check`、`check:domain`、`typecheck`、`typecheck:domain`、`test`、`test:domain`、`build` 与 `e2e` 均已运行。避免只改代码不跑 `check + test + typecheck + e2e`，从而把局部修复变成其它模式 / 级数 / 静态 / 动态的回归。
