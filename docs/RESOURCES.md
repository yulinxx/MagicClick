# 数据、语音与第三方资源

> 最后校正：2026-12-17。本文只描述仓库中实际存在的资源与可执行的恢复方式。

## 1. 日常运行与发布

以下资源均由 Git 跟踪，克隆仓库后不需要运行数据生成器或 Python：

| 资源 | 位置 | 用途 |
|---|---|---|
| 已生成题库 | `data/manifest.json`、`data/zh/`、`data/en/` | 站点运行与 `check` 的内容基线 |
| 本地录音及清单 | `assets/audio/<kind>/` | 本地播放、构建复制与完整性检查 |
| 字体与许可证 | `assets/fonts/` | 页面字体及 OFL 许可 |
| Twemoji 与许可 | `assets/twemoji/` | 题目和界面图形 |
| 原始语料 | `scripts/sources/` | 数据生成脚本的输入；缺失项见第 3 节 |

标准流程：

```powershell
npm.cmd ci
npm.cmd run dev
npm.cmd run verify
npm.cmd run build
npm.cmd run smoke:release
```

`npm run build` 只构建和复制现有 `data/`、音频、Twemoji 与字体，不会自动执行 `npm run data`。因此**修改题库后必须提交生成后的 JSON**，仅修改生成脚本不会改变线上内容。

## 2. 音频入库与校验

当前选择是继续随 Git 管理录音。`.gitignore` 不再忽略整个 `assets/audio/`，新增、删除或重命名录音时必须同时提交对应清单和资源变更。预期目录统一记录在 `assets/audio/index.json`；新增或删除音频目录必须同步修改它，否则校验、构建和发布冒烟都会失败。

```powershell
npm.cmd run check:audio
npm.cmd run check:audio:tracked
```

`check:audio` 检查 `index.json` 声明的 12 个音频目录（含 `zh-numbers`），要求每个目录的 `manifest.json` 和所有被引用的本地 `.mp3` / `.m4a` 都存在、位于对应音频目录内且非空；同一路径被多个词条复用时只检查一次。`check:audio:tracked` 还会通过 `git ls-files` 核对预期目录、清单和全部引用文件确实已被 Git 跟踪，防止出现“本机检查通过、线上缺资源”。它不判断发音内容是否正确，也不删除或审计未被清单引用的历史文件。例如 `zh-chars` 中存在旧的按汉字命名的录音和拼音复用录音，未引用文件需要单独确认后再清理。

构建只复制 `index.json` 声明目录的 `manifest.json` 及其引用文件，与 E2E 最小音频集使用同一规则；缺少任何预期清单或引用都会直接失败。

运行时顺序以 `js/audio.js` 为准：

1. 配置 `SPEECH_ENDPOINT` 时优先请求远程 TTS；超时或失败后按配置回退本地录音或浏览器语音。
2. 未配置远程端点时，按文本和 `kind` 查找本地录音清单。
3. 缺少本地录音或播放失败时回退浏览器 `speechSynthesis`。

因此“文件完整”只证明资源可访问，不等同于所有浏览器都能成功出声。iOS 等设备仍需真实设备验证首次手势解锁和语音降级。

### 补生成录音

```powershell
python -m pip install -r scripts/requirements-speech.txt
python scripts/gen-missing-speech.py --dry-run
python scripts/gen-missing-speech.py
npm.cmd run check:audio
```

`edge-tts` 只用于项目已有录音流水线。其服务条款、商用授权和声音使用权限需要在正式商业发布前单独确认；不能把代码的 MIT 许可证视为语音或语料的授权。

`scripts/gen-speech.py` 会全量重建字母和拼音等资源，不要把它当作日常补齐命令。生成后应检查变更范围，避免无关录音被重新合成。

## 3. 从原始语料重建题库：当前限制

**当前可恢复的发布基线是已跟踪的 `data/*.json`，不是完整的原始语料生成链。**

以下输入在 2026-12-14 核查时既未被 Git 跟踪，也不在当前工作区：

| 缺失文件 | 使用位置 | 缺失影响 |
|---|---|---|
| `scripts/sources/common3500.txt` | `generate-data.cjs` 的 `loadCommonChars()` | 全量生成汉字时不会加入常用字扩展，无法重现当前 3,487 字 |
| `scripts/sources/mmah_dictionary.txt` | `generate-data.cjs` 的 `mmah()` | 缺少 makemeahanzi 释义等扩展信息；脚本按空字典继续 |
| `scripts/sources/chinese_words.txt` | `generate-data.cjs` 的 `genWords()` | 全量生成词语时不会加入约 1,200 条扩展词，无法重现当前 1,605 词 |

这不是说当前题库缺失：`data/` 中的发布 JSON 完整存在，并由 `npm run check` 校验。问题是**在新环境执行 `npm run data` 可能得到更小、不同的题库**。

在上述语料的来源、许可证和获取方式补齐前：

- 不要把 `npm run data` 当作无副作用的一键恢复命令。
- 不要在干净分支直接执行全量 `npm run data` 或 `npm run grades` 后覆盖现有分级成果。
- 小范围内容修正优先直接修改对应已跟踪 JSON，或先备份并审查生成器的全部 diff。
- 如必须重生成，先创建独立分支和备份，执行后比较每个主题的条目数、`sliceTo`、字段与人工校正，不能只看 `check` 是否通过。

### 待补齐的来源记录

每个外部语料至少记录：

```text
文件 / 上游名称 / 下载地址 / 版本或提交 / 获取日期 /
许可证与商用权限 / 是否修改 / 署名要求 / 校验值
```

若语料允许入库，应移除对应逐项忽略规则并提交；若不允许入库，应提供受控的下载/恢复脚本和校验值，而不是仅写“自行准备”。

## 4. 第三方资源许可证

- 代码许可证：MIT，根目录 `LICENSE`。
- Twemoji：`assets/twemoji/LICENSE`，图形版权为 Twemoji 贡献者，CC BY 4.0。
- Andika：SIL Open Font License，许可证见 `assets/fonts/OFL.txt`。
- 原始语料、语音和新增第三方素材不因放入本仓库而自动采用 MIT；必须保留各自许可与署名。
- 远程 TTS 服务的密钥只放在 `services/tts-cache/.env` 或部署平台密钥管理中，不得提交。

## 5. 发布物检查

```powershell
npm.cmd run build
npm.cmd run smoke:release
node scripts/release-smoke.mjs --url https://yulinxx.github.io/MagicClick/
```

本地模式会读取构建产物内的 `assets/audio/index.json`，审计 `dist/assets/audio` 中全部预期目录的清单引用，并检查 `data/manifest.json` 引用的全部关卡文件。线上模式同样从目标站点读取音频索引，检查入口、构建资源、全部关卡 JSON、每个预期目录的 manifest 和第一条样本；它不再读取本机 `assets/audio` 工作区来决定样本，也不请求全部上万条录音。

该脚本不执行浏览器点击，也不验证发音内容；完整交互由 `npm run e2e` 和 `npm run e2e:dialogue` 覆盖。
