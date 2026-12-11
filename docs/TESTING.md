# 测试与自动化

## 一键完整验证

```bash
npm install
npm run verify
```

Windows PowerShell 可把 `npm` 换成 `npm.cmd`。`npm run verify` 依次执行：

1. `npm run check`：题库、拼音、繁体、重复、数量与空填充校验；
2. `npm test`：全部 Node 单测 / 集成测试，包括 `tests/requirements-regression.test.mjs` 的需求回归套件；
3. `npm run typecheck`：TypeScript strict 类型检查；
4. `npm run e2e`：重新 `vite build`，启动本地静态服务与无头 Chrome，运行真实点击 / 拖拽 / 音频请求 / 布局 E2E；
5. `npm run build`：E2E 已构建；完整 `verify` 以 E2E 为收尾，需要只检查构建时可单独运行 `npm run build`。

常用拆分：

```bash
npm test                         # 单测
npm run test:requirements        # 当前用户需求专项回归
npm run e2e                      # 完整浏览器 E2E
npm run typecheck
npm run check
npm run build
```

## Chrome 自动发现

E2E 不要求固定安装在 macOS `/Applications`；会依次查找：

- `CHROME_PATH`（也支持 `CHROME_BIN` / `CHROMIUM_PATH` / `CHROME`）；
- Windows Google Chrome / Edge 常见安装目录与 `PATH`；
- macOS Chrome / Chromium / Edge；
- Linux `google-chrome` / `google-chrome-stable` / `chromium` / `chromium-browser` / `microsoft-edge`。

找不到浏览器时，指定绝对路径：

```bash
CHROME_PATH=/usr/bin/google-chrome npm run e2e
```

```powershell
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm.cmd run e2e
```

`E2E_SERVE_ROOT` 可指定要托管的构建目录，默认 `dist/`。

## 需求回归矩阵

`tests/requirements-regression.test.mjs` 对齐本次用户问题与长期规则：

| 需求 | 自动化检查 |
|---|---|
| 英语学词语 L1–L10 | 每级词条、双音色 MP3、manifest、文件存在且非空 |
| 英语日常口语 | `common_grade-pool`、`en-sentences`、词汇语音全部可查；双音色 |
| 英语拼词语 | 全部中文释义、`render.chineseMeaning`、答对提示、题面常驻、静态/动态、唯一选择 |
| 学汉字 | 全汉字池、单字本地录音、原字朗读、`ended` / `error` / `play rejection` 防竞态 |
| 近义词 / 反义词 | 完整题池、单字 / 词语录音、独立数据入口 |
| 成语 / 词句组合 | 全部音频；动态与静态完成后 `speakIdiom` 一次；不再 `speakTwice` |
| 古诗 | 全诗录音、逐句 + 整首流程、整首 `speakIdiom` |
| 学拼音 | 标准拼音 `speakTextFor`、全量音节、男女声、首页首位、静态网格对称 |
| 拼词语 | 中英完整词发音、中文复合词、静态/动态、清旧选项、禁止 `小鱼 / 小熊` 类型歧义 |
| 英语语音生成 | `scripts/gen-missing-speech.py`、英语各主题、双音色、可重复增量脚本 |

现有 `tests/static-modes-e2e.mjs` 还覆盖静态/动态、拼句、排序、级数、简繁、设置、多视口与控制台零错误；`tests/pair-word-audio.test.mjs`、`tests/pinyin-speech.test.mjs`、`tests/audio-calibration.test.mjs`、`tests/audio-gender.test.mjs` 分别保护音频细节。

## 语音资产重新生成

只生成缺失资产（不会覆盖已有录音；只写入新 key，并把两种音色补齐）：

```bash
python3 scripts/gen-missing-speech.py --dry-run
python3 scripts/gen-missing-speech.py
```

或 `npm run speech:missing`。脚本覆盖：

- `en-words`：L1–L10；
- `en-common`：完整 grade-pool，共用 `en-words`；
- `en-sentences`；
- `en-word-pairs`；
- 近/反义词、同义词中尚未覆盖的中文词；
- `female` / `male` 双音色 MP3。

生成需要 `edge-tts`（`pip install edge-tts`）与网络；所有提交的运行时资产已在 `assets/audio/`。**只跑 `npm test` 不会重新生成语音。**

## CI/CD

`.github/workflows/ci.yml` 在 push、pull request 和手动触发时运行：

- `verify` job：`check` → `check:domain` → `typecheck` → `typecheck:domain` → `test` → `test:domain` → `build`；
- `e2e` job：使用 GitHub Runner 自带 Chrome，自动写入 `CHROME_PATH` 后运行完整 `npm run e2e`；
- `deploy` job：仅 `main` 分支且前两个 job 全部通过时，以 `GITHUB_PAGES=1` 构建并发布到 GitHub Pages；Pages 未发布时 E2E 失败会阻断部署。

本地 / PR 可直接用 `npm run verify` 一键复现主要门禁；需要完全对齐 CI 时再补跑 `npm run check:domain`、`npm run typecheck:domain` 和 `npm run test:domain`。避免只改代码不跑 `check + test + typecheck + e2e`，从而把局部修复变成其它模式 / 级数 / 静态 / 动态的回归。
