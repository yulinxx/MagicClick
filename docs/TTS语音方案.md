# TTS 语音方案（现阶段 / 后期自建）

> 最后更新：2026-12-17。本文记录 MagicClick 的语音播放策略、现阶段 GitHub Pages 部署方式，以及后期自建服务器时的按需 TTS + 缓存 + 预生成方案，避免后续遗忘。

## 1. 当前播放链路（代码实际行为）

前端入口：`js/audio.js` 的 `speakText()`。

优先级：

1. **远程 TTS（可选）**：当 `config.audio.SPEECH_ENDPOINT` 非空时，调用 `GET <SPEECH_ENDPOINT>?text=...&lang=zh|en&voice=female|male`（见 `js/audio-url.mjs`）。
   - 成功拿到 `audio/mpeg` 后播放。
   - 超时（默认 800ms）会先回退浏览器 TTS 保证出声，但请求不强制中断，服务端可继续合成并写缓存（下次命中秒播）。
   - 远程失败/非音频响应时回退；若 `USE_LOCAL_AUDIO=true` 可先尝试本地录音。
2. **本地录音（可选）**：按 `assets/audio/<dir>/manifest.json` 查找本地 mp3/m4a（字母/拼音/单词/句子/词语等目录）。本地文件存在时可直接播放。
3. **浏览器 TTS 兜底**：`window.speechSynthesis`（`speechSynthesisUtterance`）。用于无本地录音、无远程服务或远程失败的场景，保证页面可用。

相关配置：`js/config.js`

```js
audio: {
  SPEECH_ENDPOINT: window.__MC_CONFIG__?.speechEndpoint || '',
  USE_LOCAL_AUDIO: !!window.__MC_CONFIG__?.useLocalAudio,
  REMOTE_TIMEOUT_MS: Number(window.__MC_CONFIG__?.remoteTimeoutMs) || 800
}
```

部署时可通过 `index.html` 注入 `window.__MC_CONFIG__`，不要把真实端点/密钥写死进仓库。

## 2. 现阶段（GitHub Pages 静态部署）

GitHub Pages 只能托管静态文件，**不能运行** `services/tts-cache` 这个 Node 服务。

现阶段策略：

- `SPEECH_ENDPOINT` 保持空串（默认）。
- 本地预生成录音随 Git 管理并随 Pages 发布：`assets/audio/index.json` 声明 12 个预期目录（含 `zh-numbers`），构建只复制各目录 manifest 及其引用文件。
- 页面语音优先播放本地录音；缺少录音或播放失败时走**浏览器 `speechSynthesis` 兜底**，保证静态站可用、0 成本。
- 若某设备浏览器 TTS 不可用/需手势解锁（iOS 常见），属于已知限制；代码已有首次手势解锁逻辑。

## 3. 后期自建服务器方案（推荐）

目标：**速度快、费用低、少调 TTS 接口**。

推荐沿用现有链路（前端基本不改）：

```text
前端 speakText()
  -> SPEECH_ENDPOINT (/speak?text&lang&voice)
  -> services/tts-cache
       -> normalizeText + cacheKey(sha256)
       -> 命中缓存：直接返回 audio/mpeg
       -> 未命中：调用在线 TTS 合成 -> 写入缓存 -> 返回 audio/mpeg
  -> 前端播放
```

### 为什么能省钱

- 缓存键：`sha256(lang|voice|spokenText)`（`services/tts-cache/src/cache.mjs`）。
- 文本先做 `normalizeText`（`services/tts-cache/src/normalize.mjs`），保证 key 稳定。
- 同一文本+语言+音色命中缓存后**不再调用 TTS**。
- 并发同 key 有 single-flight 合并，避免重复合成。

### 存储（后期按速度/费用选型）

当前默认：本地磁盘缓存（`DiskCache`，2 级分片目录）。

- 代码已预留可替换存储接口：`get/put/has` + `createCacheFromEnv()`。
- 现在支持：`disk`（`CACHE_DIR` / `TTS_CACHE_DIR`）。
- 后续可扩展 OSS/S3/挂载盘等 adapter；**不改前端、不改缓存键规则**。

选择建议（待实际流量/费用再定）：

- 小流量/单机：租用服务器本地磁盘（最简单，延迟低）。
- 多机/大流量：对象存储（OSS/S3）+ CDN（静态分发快，但要评估回源/写入/费用）。

## 4. 上线前批量预生成（推荐）

为避免新词首次播放触发实时 TTS（有延迟且计费），上线前对项目真实内容做预生成。

脚本：`services/tts-cache/scripts/pre-generate.mjs`

```bash
cd services/tts-cache
npm run pre-generate:dry   # 只统计，不调用 TTS
npm run pre-generate       # 实际生成缺失项
```

常用参数：

```bash
node scripts/pre-generate.mjs --dry-run
node scripts/pre-generate.mjs --lang zh --voice female
node scripts/pre-generate.mjs --limit 100 --concurrency 2
node scripts/pre-generate.mjs --data-root ../../data
```

行为说明：

- 扫描 `data/`（跳过 `manifest.json`）提取真实可朗读文本。
- 默认生成 `zh/en` × `female/male`。
- **已存在缓存文件会跳过**（`cache.has`），只生成缺失项；重复跑不会重复扣费。
- `--force` 才会强制重生成（一般不用）。
- 需要配置 TTS 凭据（`services/tts-cache/.env`，参考 `.env.example`）；dry-run 不需要凭据。

## 5. 自建服务启动（后期）

```bash
cd services/tts-cache
cp .env.example .env   # 填入真实凭据，不提交
npm install
npm test
npm run pre-generate   # 上线前预热
npm start              # 默认 http://localhost:8787
```

前端接入（部署时注入）：

```html
<script>
  window.__MC_CONFIG__ = {
    speechEndpoint: 'https://your-domain.example.com/speak'
  };
</script>
```

注意：

- `ALLOWED_ORIGINS` 是必填的精确来源白名单（逗号分隔，如 `https://yulinxx.github.io`）；留空时服务启动和 `/speak` 请求都会拒绝，只有显式写 `*` 才放开。来源按完整 origin 精确匹配，不再做后缀匹配。
- 默认拒绝既无 `Origin` 也无允许 `Referer` 的请求；同源反向代理若确实不带 `Origin`，才显式设置 `ALLOW_MISSING_ORIGIN=1`。
- 默认不信任 `X-Forwarded-For`；确认部署在可信代理后才设置 `TRUST_PROXY=1`，避免伪造 IP 绕过限流。
- 不要提交 `.env`。
- `assets/audio/` 当前随 Git 管理并由构建按 manifest 引用复制；新增录音必须同时提交清单与文件，完整性用 `npm run check:audio` 和 `npm run check:audio:tracked` 校验。后续若迁移对象存储或 CDN，应先修改资源恢复与发布流程，再调整资源清单规则。

## 6. 两套“音频”不要混淆

| 方案 | 位置 | 命名/键 | 用途 |
|---|---|---|---|
| 本地预生成录音 | `assets/audio/<dir>/...` + manifest | 按目录/文件名（manifest） | 本地/静态资源直接播放 |
| 远程 TTS 缓存 | `services/tts-cache` 缓存目录（或未来 OSS） | `sha256(lang|voice|spokenText).mp3` | `/speak` 按需命中/合成 |

两者可以并存，但**不是同一套命名体系**。预生成脚本面向的是 `/speak` 缓存（第二套）。
