# 按需 TTS 合成 + 缓存 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> 状态说明（2026-12-14）：TTS 缓存服务已落地，但本计划中“停止跟踪并删除本地音频”的方案未被当前发布策略采用。本地录音继续随 Git 管理；当前行为以 `docs/RESOURCES.md` 和 `js/audio.js` 为准。

**Goal:** 用在线 TTS 按需合成 + 内容哈希缓存补充 `assets/audio/` 预生成库存,使音频随题库文本自动派生、跨平台音色一致。

**Architecture:** 新建 `services/tts-cache/` Node 服务暴露 `GET /speak`,归一化文本后按内容哈希查本地磁盘缓存,未命中则调讯飞 WebSocket 合成并缓存;客户端 `js/audio.js` 远程优先、首字节超时回退浏览器 `speechSynthesis`。git 停止跟踪音频二进制。

**Tech Stack:** Node 20+ (内置 `node:test`、`crypto`、`http`),`ws` 包(讯飞 WebSocket);前端沿用现有 Vite + 原生 JS;缓存用本地磁盘 2 级分片目录。

**Spec:** [docs/superpowers/specs/2026-12-11-audio-on-demand-tts-design.md](../specs/2026-12-11-audio-on-demand-tts-design.md)

## Global Constraints

- 讯飞凭证(`XFYUN_APP_ID` / `XFYUN_API_KEY` / `XFYUN_API_SECRET`)只从环境变量读,**绝不写入仓库任何文件**。
- 客户端首字节超时阈值 = 800ms;远程失败一律回退浏览器 `speechSynthesis`,且 `onDone` 必须正常触发(不破坏玩法节奏)。
- 服务端单文本长度上限 200 字;空/纯空白文本不合成、不扣费。
- 缓存 key = `sha256(lang + '|' + voice + '|' + spokenText)`,2 级分片目录(`ab/cd/<hash>.mp3`)。
- HTTP 响应头 `Cache-Control: public, max-age=31536000, immutable`;`Content-Type: audio/mpeg`。
- 归一化**不折叠空格/连字符**;override(`icecream→ice cream`、裸拼音→同音汉字)在送合成前应用。
- 现有 `speak` / `speakTwice` / `speakIdiom` 对外签名与行为不变。
- 提交策略:本仓库遵循"未明确要求不主动 commit",计划中的 commit 步骤仅作记录,执行时跳过实际提交(除非用户要求)。

## Review Focus

> 这 5 类输入/失败模式最可能在使用中出问题,各自的测试已钉到对应任务。

1. **空文本 / 纯空白** → 服务端返回 400 不合成;客户端不发起请求、直接走兜底并触发 onDone。(Task 5 服务端、Task 6 客户端)
2. **超长文本(>200 字)** → 服务端返回 413 拒绝,不调讯飞不扣费;客户端回退系统合成。(Task 5)
3. **远程返回非 `audio/*` 响应**(如错误页 HTML)→ 客户端校验 Content-Type 与体积后回退,不抛未捕获异常、不卡住节奏。(Task 6)
4. **改文本后缓存失效** → 同一文本改一个字,cacheKey 必须不同,触发重新合成;归一化正确性由单测钉死(`apple juice` 不折叠、`b`→`波`、`icecream`→`ice cream`)。(Task 2、Task 3)
5. **网络断开 / 服务挂** → 客户端 `fetch` reject 或超时 → 回退浏览器 TTS,onDone 正常触发;二次请求缓存命中时 <100ms。(Task 6)

---

## File Structure

```
services/tts-cache/
  package.json            # 服务端依赖(ws)+ 启动脚本
  src/
    config.mjs            # 从环境变量读凭证 + 音色映射 + 限流/白名单配置
    normalize.mjs         # 纯函数:文本→spokenText(迁移 PINYIN_TEXT / SPEECH_TEXT_OVERRIDE)
    cache.mjs             # DiskCache(get/put,2 级分片)+ SingleFlight(并发去重)
    providers/xfyun.mjs   # 讯飞 WebSocket 适配器:synthesize() → mp3 Buffer
    auth.mjs              # 讯飞 HMAC-SHA256 签名 + URL 组装(纯函数,可测)
    server.mjs            # HTTP 入口:GET /speak,整合各模块 + 防滥用 + 缓存头
  scripts/
    verify-xfyun.mjs      # 一次性冒烟验证脚本(读环境变量,合成一句话存 mp3),不进 git 密钥
  *.test.mjs              # node:test 单测,与源码同目录
js/audio.js               # 修改:加 speakRemote 远程分支、首字节超时、远程优先
js/config.js              # 修改:加 SPEECH_ENDPOINT / USE_LOCAL_AUDIO,支持 window.__MC_CONFIG__ 覆盖
index.html                # 修改:内联脚本注入点(默认留空注释,部署时填)
.gitignore                # 已有 assets/audio/(无需改);补 services/tts-cache/.env
```

---

### Task 1: 讯飞凭证冒烟验证(spike)

**Files:**
- Create: `services/tts-cache/scripts/verify-xfyun.mjs`
- Create: `services/tts-cache/.env.example`(占位变量名,无真实值)

**Interfaces:**
- Produces: 确认凭证有效、默认音色(`x_xiaoyan`/`x_yifeng`/`x_Catherine`/`x_John`)听感可接受。后续 Task 4 复用同一份鉴权逻辑。

- [ ] **Step 1: 写验证脚本**

`services/tts-cache/scripts/verify-xfyun.mjs`:从 `process.env.XFYUN_APP_ID` 等读凭证,对文本 `"你好,世界"`(zh, x_xiaoyan)和 `"apple juice"`(en, x_John)各合成一次,分别存为 `/tmp/verify-zh.mp3` 和 `/tmp/verify-en.mp3`,打印每帧状态与最终文件大小。密钥缺失时报清晰错误退出。

- [ ] **Step 2: 本地运行验证(用户操作)**

Run(用户在本地注入密钥后执行):
```bash
cd services/tts-cache
XFYUN_APP_ID=*** XFYUN_API_KEY=*** XFYUN_API_SECRET=*** node scripts/verify-xfyun.mjs
```
Expected: 生成 2 个 mp3,播放有清晰人声;无鉴权 401/403 错误。若失败,先排查凭证/服务开通再继续。

- [ ] **Step 3: 用户试听确认音色**

听 2 个 mp3,确认默认音色可用(或指定替换音色)。确认后进入 Task 2。

---

### Task 2: 服务端归一化模块 `normalize.mjs`

**Files:**
- Create: `services/tts-cache/src/normalize.mjs`
- Create: `services/tts-cache/src/normalize.test.mjs`
- Reference for data: `scripts/gen-speech.py`(迁移 `PINYIN_TEXT`、`SPEECH_TEXT_OVERRIDE`)

**Interfaces:**
- Produces: `normalizeText(text: string, lang: 'zh'|'en') => string`(返回 spokenText)

- [ ] **Step 1: 写失败测试** `normalize.test.mjs`

断言(用 `node:test` + `assert`):
- `normalizeText('b', 'zh') === '波'`(裸拼音→同音汉字)
- `normalizeText('icecream', 'en') === 'ice cream'`(override)
- `normalizeText('apple juice', 'en') === 'apple juice'`(**不折叠空格**)
- `normalizeText('Hello!', 'en') === 'hello'`(去尾标点 + 小写)
- `normalizeText('  你好  ', 'zh') === '你好'`(trim,中文原样)
- `normalizeText('A', 'en') === 'a'`(单字母小写)

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test services/tts-cache/src/normalize.test.mjs`
Expected: FAIL(模块不存在)

- [ ] **Step 3: 实现 `normalizeText`**

从 `scripts/gen-speech.py` 迁移 `PINYIN_TEXT`(裸拼音→同音汉字 map)与 `SPEECH_TEXT_OVERRIDE`(`icecream`→`ice cream`)。规则顺序:trim → 单英文字母转小写 → 去尾部标点 → 应用 override map → 裸拉丁拼音查表换同音汉字(仅当整体是纯拉丁字母且在拼音表中)→ 返回。**不得折叠空格或连字符。**

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test services/tts-cache/src/normalize.test.mjs`
Expected: PASS(全部断言)

---

### Task 3: 服务端缓存模块 `cache.mjs`

**Files:**
- Create: `services/tts-cache/src/cache.mjs`
- Create: `services/tts-cache/src/cache.test.mjs`

**Interfaces:**
- Consumes: `normalizeText`(Task 2,仅用于在测试中断言 key 差异;cache 本身接收已算好的 key)
- Produces:
  - `cacheKey(lang, voice, spokenText) => string`(sha256 hex)
  - `class DiskCache { constructor(dir); async get(key): Promise<Buffer|null>; async put(key, buf): Promise<void> }`
  - `class SingleFlight { run(key, fn): Promise<Buffer> }`(同 key 并发只执行一次 fn)

- [ ] **Step 1: 写失败测试** `cache.test.mjs`

断言:
- `cacheKey('zh','female','你好') !== cacheKey('zh','female','你好啊')`(改文本→key 变)
- `cacheKey('zh','female','你好') === cacheKey('zh','female','你好')`(稳定)
- `cacheKey('zh','female','你好') !== cacheKey('en','female','你好')`(lang 域隔离)
- DiskCache: put 后 get 返回相同 Buffer;不存在的 key 返回 null(用临时目录 `os.tmpdir()`)
- SingleFlight:并发对同 key 调 `run`,fn 只被调用 1 次(用计数器断言)

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test services/tts-cache/src/cache.test.mjs`
Expected: FAIL

- [ ] **Step 3: 实现**

`cacheKey`: `crypto.createHash('sha256').update(`${lang}|${voice}|${spokenText}`).digest('hex')`。
`DiskCache`:路径 `${dir}/${key[0]}${key[1]}/${key[2]}${key[3]}/${key}.mp3`(2 级分片);get 读文件不存在返回 null;put 先写临时文件再 rename 原子化,自动建目录。
`SingleFlight`:内部 `Map<key, Promise<Buffer>>`;run 时若已有 promise 则返回它,否则执行 fn、存入 map、finally 删除。

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test services/tts-cache/src/cache.test.mjs`
Expected: PASS

---

### Task 4: 讯飞 provider `xfyun.mjs` + 鉴权 `auth.mjs`

**Files:**
- Create: `services/tts-cache/src/auth.mjs`
- Create: `services/tts-cache/src/auth.test.mjs`
- Create: `services/tts-cache/src/providers/xfyun.mjs`
- Create: `services/tts-cache/package.json`(依赖 `ws`)

**Interfaces:**
- Consumes: 环境变量凭证
- Produces:
  - `buildAuthUrl({ apiKey, apiSecret, host, path, date }) => string`(纯函数,返回带 query 的完整 wss URL)
  - `synthesize(text, { lang, voice, appId, apiKey, apiSecret }) => Promise<Buffer>`(返回 mp3 Buffer)
  - 音色映射常量 `VOICE_MAP = { zh: { female: 'x_xiaoyan', male: 'x_yifeng' }, en: { female: 'x_Catherine', male: 'x_John' } }`

- [ ] **Step 1: 写鉴权失败测试** `auth.test.mjs`

用固定的 `apiKey='k'`, `apiSecret='s'`, `date='Mon, 01 Jan 2024 00:00:00 GMT'`,断言 `buildAuthUrl` 返回的 URL:
- 包含 `host=tts-api.xfyun.cn`
- 包含 `date=` 与传入一致
- `authorization` 参数存在且是 base64 可解码
- 同输入两次调用结果相同(确定性)

(不断言签名具体值——避免把 HMAC 实现抄进测试;只验结构与确定性。)

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test services/tts-cache/src/auth.test.mjs`
Expected: FAIL

- [ ] **Step 3: 实现 `auth.mjs`**

签名算法(讯飞在线合成规范):
1. `signatureOrigin = `host: ${host}\ndate: ${date}\nGET ${path} HTTP/1.1``(path 为 `/v2/tts`)
2. `signature = base64(hmac-sha256(apiSecret, signatureOrigin))`
3. `authorizationOrigin = `api_key="${apiKey}", algorithm="hmac-sha256", headers="host date request-line", signature="${signature}"``
4. `authorization = base64(authorizationOrigin)`
5. URL = `wss://${host}${path}?authorization=${encodeURIComponent(authorization)}&date=${encodeURIComponent(date)}&host=${host}`
`date` 用 `new Date().toUTCString()`(RFC1123)。

- [ ] **Step 4: 运行鉴权测试确认通过**

Run: `node --test services/tts-cache/src/auth.test.mjs`
Expected: PASS

- [ ] **Step 5: 实现 `xfyun.mjs` 的 `synthesize`**

协议要点(由计划固定,测试不覆盖实际网络):
- `voice` 入参是 `female|male`,`vcn` 从 `VOICE_MAP[lang][voice]` 取。
- 用 `buildAuthUrl` 建连,`new WebSocket(url)`(`ws` 包)。
- `open` 后发送业务 JSON:`header` 含 `app_id` 与 `status:2`(一次性合成);`parameter.tts` 含 `vcn`、`speed:42`(对应基础 -15% 语速,50 为默认;42≈-16%,可微调)、`volume:50`、`audio.encoding:'mp3'`、`audio.sample_rate:16000`、`audio.status:3`;`payload.text.text` = 文本的 base64,`status:0`、`encoding:'utf8'`、`compress:'raw'`、`format:'plain'`。
- 监听 `message`:解析 JSON,若 `header.code !== 0` reject(带 message);否则累积 `payload.audio.audio`(base64)帧;当 `payload.audio.status === 2`(最后一帧)时,聚合所有帧 base64 decode 成 mp3 Buffer resolve。
- 超时 10s reject;`error`/`close` 异常 reject。

- [ ] **Step 6: 集成验证(用户注入密钥)**

Run:
```bash
cd services/tts-cache && npm install
XFYUN_APP_ID=*** XFYUN_API_KEY=*** XFYUN_API_SECRET=*** node --input-type=module -e "import('./src/providers/xfyun.mjs').then(m=>m.synthesize('你好',{lang:'zh',voice:'female',appId:process.env.XFYUN_APP_ID,apiKey:process.env.XFYUN_API_KEY,apiSecret:process.env.XFYUN_API_SECRET}).then(b=>{require('fs').writeFileSync('/tmp/tt.mp3',b);console.log('bytes',b.length)}))"
```
Expected: `/tmp/tt.mp3` 可播放有人声。(复用 Task 1 已确认的凭证。)

---

### Task 5: 服务端 HTTP 入口 `server.mjs`

**Files:**
- Create: `services/tts-cache/src/server.mjs`
- Create: `services/tts-cache/src/server.test.mjs`(或用 `node --test` 起本地端口做黑盒)
- Modify: `services/tts-cache/package.json`(加 `start` 脚本)

**Interfaces:**
- Consumes: `normalizeText`(Task 2)、`DiskCache`/`SingleFlight`/`cacheKey`(Task 3)、`synthesize` + `VOICE_MAP`(Task 4)
- Produces: 可启动的 HTTP 服务,`GET /speak?text=&lang=zh|en&voice=female|male`

- [ ] **Step 1: 写失败测试** `server.test.mjs`

用 `node:http` 在随机端口起服务,断言:
- `GET /speak?text=&lang=zh`(空文本)→ 400,且不产生缓存文件
- `GET /speak?text=<201字>&lang=zh` → 413
- `GET /speak` 缺 `text` 或非法 `voice` → 400
- (缓存命中行为用 mock provider:注入一个假的 synthesize,断言第二次请求不再次调用 provider)

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test services/tts-cache/src/server.test.mjs`
Expected: FAIL

- [ ] **Step 3: 实现 `server.mjs`**

用 `node:http` 建服务:
- 解析 query;校验 `text` 非空、trim 后非空、长度 ≤ 200;`lang ∈ {zh,en}`;`voice ∈ {female,male}`。非法 → 对应 4xx,不调 provider。
- 防滥用:Referer/Origin 白名单(环境变量 `ALLOWED_ORIGINS`,逗号分隔,缺省允许全部用于测试);单 IP 60 次/分(内存 Map 计数,超限 429)。
- 流程:`spokenText = normalizeText(text, lang)`;`key = cacheKey(lang, voice, spokenText)`;`cache.get(key)` 命中 → 直接返回(设 `Content-Type: audio/mpeg`、`Cache-Control: ... immutable`);未命中 → `singleFlight.run(key, () => synthesize(spokenText, {lang, voice, ...creds}))` → 成功则 `cache.put` 后返回,失败 → 502。
- 缓存目录取环境变量 `CACHE_DIR`(默认 `./cache`)。

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test services/tts-cache/src/server.test.mjs`
Expected: PASS

- [ ] **Step 5: 启动脚本**

`package.json` 加 `"start": "node src/server.mjs"`。默认监听 `PORT`(默认 8787)。

---

### Task 6: 客户端 `audio.js` 远程分支 + 配置

**Files:**
- Modify: `js/config.js`
- Modify: `js/audio.js`
- Modify: `index.html`(加内联配置注入点)
- Create: `tests/audio-remote.test.mjs`(纯函数可测部分)

**Interfaces:**
- Consumes: 服务端点 `GET /speak`(Task 5)
- Produces: `speak`/`speakTwice`/`speakIdiom` 远程优先、失败回退;不破坏现有调用方

- [ ] **Step 1: 改 `config.js`**

在 `config` 中加:
- `audio.SPEECH_ENDPOINT`:默认 `''`(空 = 不启用远程,直接走系统合成,保证部署前不破坏现状);运行时被 `window.__MC_CONFIG__?.speechEndpoint` 覆盖。
- `audio.USE_LOCAL_AUDIO`:默认 `false`(本地 manifest 分支仅在 true 时走,留作回滚)。
- `audio.REMOTE_TIMEOUT_MS`:默认 `800`。

- [ ] **Step 2: 改 `index.html`**

在 `<script src="/src/main.ts">` 之前加注释行:
```html
<!-- 部署时取消注释并填入端点: <script>window.__MC_CONFIG__={speechEndpoint:'https://your-cdn/speak'};</script> -->
```
(测试期本地验证时用户可临时改成实际地址,不提交真实生产地址。)

- [ ] **Step 3: 写 `tests/audio-remote.test.mjs` 失败测试**

抽取一个不依赖 DOM 的纯函数 `buildSpeakUrl(endpoint, text, lang, voice)` 到 `audio.js`(或 `audio-url.mjs`),断言:
- `buildSpeakUrl('https://x/speak', '你好', 'zh', 'female')` 含正确编码的 query
- 空 endpoint 返回 `''`

- [ ] **Step 4: 运行测试确认失败**

Run: `node --test tests/audio-remote.test.mjs`
Expected: FAIL

- [ ] **Step 5: 实现 `audio.js` 远程分支**

在 `speakText` 解析逻辑中:若 `SPEECH_ENDPOINT` 非空,优先走新增 `speakRemote(text, lang, o, gen)`:
- 用 `AbortController` + `setTimeout(800ms)`:超时触发 `speakWithTTS` 先出声,但 **不 abort fetch**(让后台继续合成写缓存),记录 `warmingCache=true` 避免重复回退。
- fetch 成功:校验 `response.ok` 且 `Content-Type` 以 `audio/` 开头、blob 体积 > 某阈值(如 200 字节);通过则转 blob URL,走现有 `speakRecordedFile`(传 blob URL 当 file),复用两遍/语速/看门狗/onDone。
- 任意失败(fetch reject、非音频、体积过小、play 拒绝、看门狗超时)→ `speakWithTTS`。
- 若 `USE_LOCAL_AUDIO` 为 true,在远程失败后额外尝试本地 manifest(保留过渡期回滚能力);默认 false 直接系统合成。
- `SPEECH_ENDPOINT` 为空时跳过远程,直接现有逻辑(系统合成),保证未配置时行为不变。

- [ ] **Step 6: 运行全部测试**

Run: `node scripts/run-tests.mjs && node --test services/tts-cache/src/*.test.mjs`
Expected: 全部 PASS

- [ ] **Step 7: 本地手测**

启动服务端(Task 5)+ 把 `index.html` 端点临时指向 `http://localhost:8787/speak`,浏览器打开,点字词:首次播放有声音(可能先系统合成再命中),二次播放秒播;断网后点字仍能出声(系统合成兜底)。

---

### Task 7: git 停止跟踪音频二进制

**Files:**
- Modify: `.gitignore`(已含 `assets/audio/`,补 `services/tts-cache/.env` 与 `services/tts-cache/cache/`)
- 执行 git 操作(不提交,除非用户要求)

- [ ] **Step 1: 补 `.gitignore`**

追加:
```
services/tts-cache/.env
services/tts-cache/cache/
services/tts-cache/node_modules/
```

- [ ] **Step 2: 取消跟踪已入库的音频**

Run:
```bash
git rm -r --cached assets/audio
```
Expected: 音频从索引移除,但**本地文件保留**(供过渡期回滚)。`git status` 显示大量 deleted(仅索引),工作区文件仍在。

- [ ] **Step 3: 确认未跟踪的新音频不会被提交**

Run: `git status --short | grep 'assets/audio' | grep '^??' | head`
Expected: 无输出(已被 .gitignore 忽略)。

- [ ] **Step 4: 记录但不提交**

告知用户改动;若用户要求则提交 `chore: stop tracking audio binaries`。

---

### Task 8: 端到端验收 + 存量清理

**Files:**
- Modify: `js/audio.js`(删除本地 manifest 代码路径,若验收通过)
- Delete: `assets/audio/` 下全部 mp3/manifest(本地)
- Delete: 生成脚本 `scripts/gen-speech.py`、`gen-all-speech.py`、`gen-missing-speech.py`、`gen-critical-speech.py`(若确认不再用)
- 可选(需用户单独确认):`git filter-repo` 清历史

- [ ] **Step 1: 听感对齐抽样**

选 30 条覆盖字/词/成语/句/诗/拼音/字母的样本,对比旧 mp3 与新合成:有效时长差 < 10%、响度差 < 3dB、无明显首尾静音。不达标则调整 provider 的 `speed`/裁静音/响度归一化(若讯飞 API 不支持,在 `xfyun.mjs` 后加 PCM 处理管线,移植 `gen-speech.py` 的 pydub 逻辑到 Node)。

- [ ] **Step 2: 验收全链路**

按设计文档 §8 验收标准逐条核对:跨平台同音色、二次播放 <100ms、改词自动生效、断网兜底、git 无音频二进制。

- [ ] **Step 3: 清理本地存量(用户确认后)**

删除 `assets/audio/` 下 mp3 与 manifest;删除 `audio.js` 中本地 manifest/DIR_TABLE/`USE_LOCAL_AUDIO` 分支;删除已无用的生成脚本(确认归一化表已迁到服务端)。

- [ ] **Step 4: 历史瘦身(单独确认,破坏性)**

若用户要求回收 `.git` 的 254MB:备份后用 `git filter-repo --path assets/audio --invert-paths` 清历史,强推(需用户明确同意改写历史)。否则跳过,仅 `.git` 保持偏大。

---

## Self-Review(已完成)

1. **Spec 覆盖**:归一化(Task 2)、缓存+单飞(Task 3)、讯飞 provider+鉴权(Task 4)、HTTP+防滥用+缓存头(Task 5)、客户端远程+首字节超时+响应校验(Task 6)、git 停跟踪(Task 7)、验收清理(Task 8)、听感复刻(Task 8 Step 1)均有对应任务。凭证验证前置在 Task 1 降低风险。
2. **Step 扫描**:每步单一可执行动作;无"处理边缘情况"式空步;协议类(讯飞签名/WebSocket)由计划固定,因为测试不决定它。
3. **类型一致**:`cacheKey(lang,voice,spokenText)`、`normalizeText(text,lang)`、`synthesize(text,{lang,voice,...})` 在各任务接口块中命名一致。
4. **Review Focus**:5 类均有测试钉住(Task 2/3 归一化与 key、Task 5 空/超长、Task 6 非音频/断网)。
5. **篇幅**:计划略长于 spec,但因含讯飞协议细节与精确文件清单,属合理;无大段抄录的函数体。
