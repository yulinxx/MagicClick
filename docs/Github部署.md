# GitHub Pages 发布指南（从零开始）

> 最后校正：2026-12-12。本文记录 MagicClick 项目使用 GitHub Pages 发布静态网站的完整流程，从零开始逐步操作，包括踩过的坑和解决方案。
>
> 本文中的 CI 配置、Vite 配置等以仓库实际文件为准（`.github/workflows/ci.yml`、`vite.config.ts`、`package.json`、`public/`）。GitHub 网页上的按钮和菜单位置可能随界面改版变化，以 GitHub 当前界面为准。

---

## 一、先搞清楚概念

### 什么是 GitHub Pages？

GitHub Pages 是 GitHub 提供的**免费静态网站托管服务**。你把代码推送到 GitHub 仓库，它自动帮你构建并发布成一个可以通过网址访问的网站。

### 为什么适合 MagicClick？

MagicClick 是一个**纯前端单页应用（SPA）**，没有后端服务器，也不需要数据库。所有页面、逻辑、数据都在浏览器里跑，构建后就是一堆 HTML/CSS/JS 文件。这种项目天然适合静态托管。

### 需要花钱吗？

| 项目 | 是否需要花钱 | 说明 |
|------|------------|------|
| GitHub 账号 | ❌ 免费 | github.com 注册 |
| GitHub 仓库 | ❌ 免费 | public 仓库免费，private 也免费 |
| GitHub Pages 托管 | ❌ 免费 | 永久免费，自带 HTTPS，全球 CDN |
| 自定义域名 | 💰 可选 | 不用也行，GitHub 送你一个免费二级域名 |

### 你的网站最终地址是什么？

```
https://你的用户名.github.io/仓库名/
```

对 MagicClick 来说就是：

```
https://yulinxx.github.io/MagicClick/
```

---

## 二、前置准备

### 2.1 安装 Git（如果你还没装）

下载地址：https://git-scm.com/download/win

安装时一路默认即可。装完在 PowerShell 里验证：

```powershell
git --version
# 应该输出 git version 2.x.x
```

### 2.2 注册 GitHub 账号

打开 https://github.com/signup 注册一个账号。注册完**一定要去邮箱点验证链接**，不然很多功能用不了。

### 2.3 创建 GitHub 仓库

1. 登录 GitHub 后，右上角点 **+** → **New repository**
2. Repository name 填 `MagicClick`（跟你本地文件夹同名，方便管理）
3. 选 **Public**（公开仓库，这样 GitHub Pages 免费）
4. **不要**勾选 "Add a README file"、".gitignore" 等（因为你本地已有完整项目）
5. 点 **Create repository**

创建完后 GitHub 会显示一个空仓库页面，记下那个 HTTPS 地址，类似：

```
https://github.com/yulinxx/MagicClick.git
```

### 2.4 把本地项目推到 GitHub

在项目根目录打开 PowerShell，依次执行：

```powershell
# 初始化 Git（如果还没 init）
git init

# 添加所有文件
git add -A

# 第一次提交
git commit -m "feat: 初始提交"

# 关联远程仓库（把 yulinxx 换成你的用户名）
git remote add origin https://github.com/yulinxx/MagicClick.git

# 推送到 GitHub
git branch -M main
git push -u origin main
```

第一次 push 会让你输入 GitHub 账号密码。注意：**GitHub 已经不允许用密码了**，需要用 Personal Access Token（PAT）。

#### 生成 Personal Access Token：

以下菜单路径以 GitHub 当前界面为准：

1. GitHub 右上角头像 → **Settings**
2. 左边栏拉到底 → **Developer settings**
3. **Personal access tokens** → **Tokens (classic)**
4. **Generate new token** → **Generate new token (classic)**
5. Note 随便填，比如 `magicclick-push`
6. Expiration 选 `No expiration`（或者你喜欢的期限）
7. 勾上 `repo`（完整的仓库控制权限）
8. 点最下面的 **Generate token**
9. **立即复制这个 token**（只显示一次！）
10. push 时密码那栏**粘贴这个 token**

推上去后刷新 GitHub 仓库页面，应该能看到你所有的文件了。

---

## 三、配置 GitHub Pages（关键步骤）

### 3.1 打开 Pages 设置页

```
https://github.com/你的用户名/仓库名/settings/pages
```

比如 MagicClick 就是：
```
https://github.com/yulinxx/MagicClick/settings/pages
```

### 3.2 设置 Source

在 **Build and deployment** → **Source** 下拉框里，选 **GitHub Actions**（界面位置以 GitHub 当前界面为准）。

⚠️ **不要**选 "Deploy from a branch"！我们用的是 Actions 自动构建流程，不是手动上传 dist 目录。

> 注意：当前 `ci.yml` 的 deploy job 使用 `actions/upload-pages-artifact` + `actions/deploy-pages`，需要 Source 为 GitHub Actions 才会生效。

### 3.3 Custom domain 留空

Custom domain 那个输入框**什么都不要填**，留空就行。这样 GitHub 会给你分配免费的二级域名。

如果你以后买了自己的域名（比如 `magicclick.com`），再来这里填。

### 3.4 保存

滚到页面最下面，点 **Save** 按钮。或者 Build and deployment 区域右下角有 Save 按钮。（以 GitHub 当前界面为准；如果界面没有 Save 按钮，以页面的保存提示为准。）

---

## 四、项目配置（Vite + CI）

这部分代码已经帮你改好了，放在这里让你理解原理。

### 4.1 Vite 的 base 路径问题

GitHub Pages 上网站的访问路径是 `https://yulinxx.github.io/MagicClick/`，不是根路径 `/`。

所以 Vite 构建时必须设置正确的 `base`，不然 JS/CSS 资源会 404。

[vite.config.ts](../vite.config.ts) 里做了条件化处理：

```typescript
base: process.env.GITHUB_PAGES ? '/MagicClick/' : '/',
```

- **本地开发**：`npm run dev` 时没有 `GITHUB_PAGES` 环境变量，base = `/`，正常跑
- **GitHub Pages 构建**：deploy job 中设置了 `GITHUB_PAGES: '1'`，base = `/MagicClick/`，资源路径正确

> 注意：`vite.config.ts` 只判断 `GITHUB_PAGES` 是否有值，`'1'` 和 `'true'` 都会生效。

### 4.2 CI 工作流

[.github/workflows/ci.yml](../.github/workflows/ci.yml)（workflow 名称 `CI/CD`）里定义了自动流程：

```text
触发条件：push 到 main / master 分支、pull_request、手动 workflow_dispatch
  │
  ├─ verify job（校验 + 单测 + 构建，超时 30 分钟）
  │   ├─ actions/checkout@v4        ← 拉代码
  │   ├─ actions/setup-node@v4      ← 装 Node.js（版本见 env.NODE_VERSION，当前为 20），开启 npm 缓存
  │   ├─ npm ci                     ← 装依赖（package-lock.json 精确复现）
  │   ├─ npm run check              ← 数据真实性校验
  │   ├─ npm run check:domain       ← 领域边界检查
  │   ├─ npm run typecheck          ← TypeScript 类型检查
  │   ├─ npm run typecheck:domain   ← 领域类型检查
  │   ├─ npm test                   ← 跑单元测试（含需求回归）
  │   ├─ npm run test:domain        ← 领域单元测试（vitest）
  │   └─ npm run build              ← 生产构建（输出到 dist/）
  │
  ├─ e2e job（E2E，无头 Chrome，超时 30 分钟）
  │   ├─ actions/checkout@v4 / actions/setup-node@v4 / npm ci
  │   ├─ 定位 Chrome               ← 在 PATH 里查找 google-chrome / chromium 等，找到后写入 CHROME_PATH
  │   └─ npm run e2e               ← 内部会先执行 vite build，再跑浏览器 E2E（CI=1）
  │
  └─ deploy job（只在 push / workflow_dispatch 到 main 时运行；依赖 verify 和 e2e 都通过）
      ├─ actions/checkout@v4 / actions/setup-node@v4 / npm ci
      ├─ npm run build（环境变量 GITHUB_PAGES=1）  ← 生成 base 为 /MagicClick/ 的 dist/
      ├─ actions/configure-pages@v5
      ├─ actions/upload-pages-artifact@v3（path: dist）
      └─ actions/deploy-pages@v4               ← 部署到 GitHub Pages
```

> 历史变化：早期版本的 job 名为 `unit`，deploy 只依赖 `unit`。当前 ci.yml 中 job 名已改为 `verify`，deploy 依赖 `verify` 与 `e2e`，并在 deploy 内自行构建后上传 `dist/`（不再下载上游产物）。
>
> 注意：`pull_request` 只跑 verify 和 e2e，不会部署；deploy 只在 `main` 分支的 push 或手动触发时运行。

### 4.3 关键配置项说明

**permissions（权限）**：

workflow 顶层只声明了只读权限，部署所需的写权限只在 deploy job 中声明：

```yaml
permissions:
  contents: read      # 顶层：读代码就行

# deploy job 内：
permissions:
  contents: read
  pages: write        # 必须有，部署 Pages 需要写权限
  id-token: write     # 必须有，actions/deploy-pages 需要身份令牌
```

**concurrency（并发控制）**：

- 顶层：同一分支/ref 的新 CI 会取消旧的未完成运行（`cancel-in-progress: true`）
- deploy job：使用 `pages-deploy` 分组，`cancel-in-progress: false`，正在发布的部署不会被中途取消

**environment 要不要加？**

网上很多教程说要加：

```yaml
environment:
  name: github-pages
  url: ${{ steps.deployment.outputs.page_url }}
```

但我们**没加**，因为 GitHub 自动创建的 `github-pages` environment 默认有保护规则（限制允许部署的分支），会导致 main 分支被拒。如果你以后想加保护（比如只有 main 能部署），可以在 Settings → Environments 里手动改规则（界面位置以 GitHub 当前界面为准）。

截至 2026-12-12，`ci.yml` 中仍没有 `environment` 配置（移除记录见 commit `307056a8`）。

### 4.4 构建产物与响应头

**生产构建配置**（见 [vite.config.ts](../vite.config.ts)）：

- `build.outDir`：`dist`，构建前会清空（`emptyOutDir: true`）
- `build.sourcemap`：默认**关闭**，减小部署体积。需要排查线上问题时，本地执行 `SOURCEMAP=1 npm run build` 再开启。CI 不设置该变量，线上部署版本不含 sourcemap
- 自定义插件 `magicclick-copy-runtime-assets` 会在构建结束后把 `data/`、`assets/twemoji/`、`assets/audio/` 以及字体许可证复制到输出目录。它读取的是实际 `outDir`，换输出目录也不会漏拷

**静态资源**：

- `public/` 下的文件会原样复制到 `dist/` 根目录。
- 当前 `public/` 包含 `_headers`（响应头规则）和 `voice-diag.html`。
- 字体：`style.css` 中的 `@font-face` 声明了 Andika 的 4 个 woff2 文件（位于 `assets/fonts/`，随 `dist/` 发布）。每局随机字体池由 `js/game-fonts.js` 管理：Andika 在选中时通过 `document.fonts.load` 按需加载，中文黑体 / 楷体为系统字体栈。ZCOOL 系列字体已从仓库移除（见 `tests/game-fonts.test.mjs` 的断言），当前代码中没有 ZCOOL 的动态加载逻辑。

**`public/_headers` 不会在 GitHub Pages 上生效**：

- `_headers` 文件里写了缓存策略（如 `/index.html` 为 `no-cache`、`/assets/index-*` 为长期缓存）和安全响应头（`X-Content-Type-Options`、`Referrer-Policy`）。
- 这种格式只被 **Netlify / Cloudflare Pages** 识别。GitHub Pages **不支持自定义响应头**，所以部署到 GitHub Pages 后，这些规则全部不生效，文件只是被原样发布。
- 如果需要这些响应头，只能迁移到 Netlify / Cloudflare Pages，或在其它服务器（如 nginx）上按同样规则配置。
- 因此不要以为 `_headers` 能控制 GitHub Pages 的缓存行为。

**关于缓存**：`index.html` 已去掉原先的 `Cache-Control` / `Pragma` / `Expires` 的 `http-equiv` meta 标签（浏览器一般不把这类 meta 当作缓存控制手段）。GitHub Pages 上的缓存由 GitHub CDN 和浏览器决定，发版后如果浏览器仍显示旧页面，可以强制刷新（Windows 上 `Ctrl+F5`）。

---

## 五、日常推送流程

以后每次你改完代码，只需要：

```powershell
git add -A
git commit -m "这里写改了什么"
git push origin main
```

push 完 GitHub 自动跑 CI：verify（校验 + 类型检查 + 单测 + 构建）和 e2e 并行执行，两者都通过后 deploy 才会发布。大约 2 分钟后刷新网站就能看到最新效果（耗时以实际运行为准）。

### 查看 CI 状态

```
https://github.com/你的用户名/仓库名/actions
```

- ✅ 绿色方块 = 成功
- ❌ 红色方块 = 失败（点进去看日志，定位是哪一步挂了）
- ⚪ 灰色/白色 = 跳过了（比如 verify 或 e2e 失败，deploy 因为依赖未满足而没跑；或者是 pull_request 运行，本来就不会部署）

---

## 六、踩过的坑 & 解决方案

### 坑 1：CI 里 `node --test tests/**/*.test.mjs` 不工作（已解决）

**现象**：本地 Windows 能跑，GitHub CI（Ubuntu + Node 20）报 "No tests found"。

**原因**：`**/*.test.mjs` 是 glob 模式，Node 20 不支持（Node 22 才支持）。本地 Windows 碰巧能跑是因为 PowerShell 帮忙展开了 glob。

**解决**：新增 [scripts/run-tests.mjs](../scripts/run-tests.mjs)，递归扫描 `tests/` 目录收集所有 `.test.mjs` 文件，显式传给 `node --test`。跨平台兼容。`npm test` 已指向该脚本。修复 commit：`35966608`。

### 坑 2：`environment: github-pages` 导致部署被拒（已解决）

**现象**：CI 日志显示 `Branch "main" is not allowed to deploy to github-pages due to environment protection rules.`

**原因**：加了 `environment: name: github-pages` 后 GitHub 自动创建 environment，并默认限制了允许部署的分支。

**解决**：workflow 里**删掉** environment 配置块，`actions/deploy-pages@v4` 本身不需要它。移除 commit：`307056a8`。当前 `ci.yml` 中没有 environment 配置。

### 坑 3：CI 显示红叉但 deploy 其实绿了（已不再适用，但经验仍有用）

**现象**：整个 CI 标记为 failed，但点进去看 deploy job 是绿的。

**原因**：早期版本中 deploy 只依赖 unit、不依赖 e2e。有其他 job（比如 e2e）失败时，GitHub 会把整个 workflow 标红，但 deploy 已经部署成功。

**当前状态**：从 `69b1dbe1` 起，deploy 的 `needs` 改为 `[verify, e2e]`，任一前置 job 失败 deploy 都不会运行，所以"红叉但部署成功"的情况不会再出现。**如果 CI 红了，网站就没有更新。**

**经验**：遇到红叉时仍应进去看具体哪个 job 红、哪个绿，不要只看最外层状态。

### 坑 4：Custom domain 报错

**现象**：GitHub 提示 `The custom domain "xxx" is not properly formatted`。

**原因**：Custom domain 要填完整的域名，比如 `magicclick.com`，不能只填 `magicclick`。

**解决**：不用自定义域名的话**直接留空**，用 GitHub 送的免费二级域名就行。

### 坑 5：本地能跑但 CI 里报错

**现象**：本地 `npm test` 全绿，push 到 GitHub CI 却挂了。

**原因**：最常见的几个差异：
- Node 版本不同（本地 v26 vs CI v20）
- 操作系统不同（Windows vs Ubuntu）
- 网络环境不同

**解决**：把 CI 里的 Node 版本改成跟你本地一致，或者在本地模拟 Ubuntu 环境跑。最稳的做法是让 CI 用你本地一样的 Node 版本。当前 CI 的版本由 `ci.yml` 顶层 `env.NODE_VERSION` 统一控制（当前为 `'20'`），修改时只需改这一处。注意 `package.json` 的 `engines` 字段要求 `node >=18`，两边版本都要满足。

### 坑 6：资源 404（JS/CSS/图片加载不出来）

**现象**：网站打开了但一片空白，浏览器 F12 Console 里一堆 404 错误。

**原因**：Vite 的 `base` 配置不对。GitHub Pages 子路径项目必须设 `/仓库名/`。

**解决**：`vite.config.ts` 里正确设置 base。本项目已经配置好了。

### 坑 7：刷新子路由 404

**现象**：首页能打开，但刷新 `https://yulinxx.github.io/MagicClick/some-page` 就 404。

**原因**：纯静态服务器不知道你的 SPA 路由规则，找不到 `/some-page` 这个文件就直接 404 了。

**解决**：需要放一个 `404.html`，内容复制 `index.html`，让所有 404 都回退到 `index.html`，由前端路由接管。MagicClick 是无路由单页应用，不涉及这个问题。如果你以后加了多页面路由再处理。当前 `public/` 下没有 `404.html`（`vite.config.ts` 中 `appType: 'spa'` 只影响 dev/preview 服务器，不影响 GitHub Pages）。

### 坑 8：以为 `public/_headers` 能控制 GitHub Pages 的缓存（误区）

**现象**：在 `public/_headers` 里写了 `Cache-Control` 规则，部署到 GitHub Pages 后，响应头里看不到这些规则，发版后浏览器也可能仍用旧缓存。

**原因**：`_headers` 只被 Netlify / Cloudflare Pages 识别。GitHub Pages 不支持自定义响应头，文件会被当作普通静态文件发布，规则完全不生效。

**解决**：GitHub Pages 上无法通过仓库文件设置缓存头。文件名带哈希的资源（`assets/index-*.js`）本身就会因文件名变化而刷新；发版后刷新网站即可。详见 4.4 节。如果需要自定义响应头，只能迁移到 Netlify / Cloudflare Pages。

### 坑 9：绑定自定义域名后，资源 404（base 路径未调整）

**现象**：配置了自定义域名（如 `magicclick.com`）后，网站空白，Console 里 JS/CSS 404，请求路径形如 `https://magicclick.com/MagicClick/assets/...`。

**原因**：`vite.config.ts` 中 `base` 写死为 `/MagicClick/`（仅 `GITHUB_PAGES` 时）。使用根域名（或子域名根路径）时，站点已经不在 `/MagicClick/` 下，资源路径就错了。

**解决**：绑定自定义域名后，需要把 `vite.config.ts` 中 `base` 改为 `/`（或在 deploy 时不再设置 `GITHUB_PAGES`），然后重新部署。这属于代码修改，需要单独提交。

---

## 七、验证部署成功

### 7.1 CI 全绿后

```
https://github.com/yulinxx/MagicClick/actions
```

点进最新一次 CI run，确认 deploy job 是 ✅ 绿色。

### 7.2 访问网站

直接打开：

```
https://yulinxx.github.io/MagicClick/
```

如果能看到你的网站界面（不是 GitHub 的 404 页面），就成功了！

### 7.3 如果看到 404

- 等 2-3 分钟再试（GitHub Pages 首次部署可能有延迟）
- 检查 Settings → Pages → Source 是不是选了 "GitHub Actions"
- 检查 workflow 里的 deploy job 是不是绿的

### 7.4 如果能打开但样式错乱

- 按 F12 打开浏览器开发者工具
- 看 Console 有没有红色报错
- 看 Network 里的 JS/CSS 请求是不是 404
- 如果是 404，检查 `vite.config.ts` 里的 base 路径

---

## 八、进阶：自定义域名（可选）

如果你以后买了域名，按以下步骤配置。

### 8.1 买域名

推荐：阿里云、腾讯云。`.com` 首年大约 ¥50-70。

### 8.2 配置 DNS 解析

在域名服务商后台，添加 DNS 记录。

**如果用根域名（比如 `magicclick.com`）**：

| 类型 | 主机记录 | 记录值 |
|------|---------|--------|
| A | @ | 185.199.108.153 |
| A | @ | 185.199.109.153 |
| A | @ | 185.199.110.153 |
| A | @ | 185.199.111.153 |

**如果用子域名（比如 `www.magicclick.com`）**：

| 类型 | 主机记录 | 记录值 |
|------|---------|--------|
| CNAME | www | yulinxx.github.io |

### 8.3 在 GitHub Pages 里填域名

Settings → Pages → Custom domain 里填完整域名，比如 `magicclick.com`，保存（界面位置以 GitHub 当前界面为准）。

> ⚠️ 填了自定义域名后，还要把 `vite.config.ts` 里的 `base` 从 `/MagicClick/` 改回 `/`，否则资源路径会错（见坑 9）。

### 8.4 等生效

DNS 生效可能需要几小时到 48 小时。GitHub 会自动帮你配好 HTTPS 证书（勾选 "Enforce HTTPS"；该选项出现时以 GitHub 当前界面为准）。

---

## 九、常见问题快速查询

| 问题 | 直接看 |
|------|--------|
| CI 挂了不知道哪步错 | 第五节：日常推送流程 → 查看 CI 状态 |
| 部署后网站打不开 | 第七节：验证部署成功 |
| 资源 404 | 坑 6：资源 404 |
| 想换 Node 版本 | 同步修改 `.nvmrc`、`package.json` 的 `engines` 和 ci.yml 顶层 `env.NODE_VERSION`（当前为 `'22'`） |
| 想手动部署不上 CI | 把 `dist/` 丢到 `gh-pages` 分支，但需要把 Settings → Pages → Source 改为 "Deploy from a branch"，且此时 Actions 部署不再生效；推荐用 Actions |
| 以后不想用 GitHub Pages 了 | 同样配置到 Netlify/Vercel/Cloudflare Pages，静态项目迁哪都快。`public/_headers` 在 Netlify / Cloudflare Pages 上生效 |
| 想控制缓存 / 安全响应头 | GitHub Pages 不支持，见 4.4 节与坑 8 |
| 绑定了自定义域名后资源 404 | 坑 9：base 路径 |

---

## 十、当前项目的完整 CI 流程（参考）

```powershell
# 1. 本地改代码
# 2. 本地自检（可选但推荐；与 CI verify job 的步骤一致）
npm run check            # 数据真实性校验
npm run check:audio      # 录音清单完整性
npm run check:domain     # 领域边界检查
npm run check-deps       # 模块依赖与零环检查
npm run typecheck        # 类型检查
npm run typecheck:domain # 领域类型检查
npm test                 # 跑测试（含需求回归）
npm run test:domain      # 领域单元测试（vitest）
npm run test:tts         # TTS 缓存服务测试
npm run build            # 确认能构建
npm run smoke:release    # 构建产物冒烟
# 也可以一次跑完：npm run verify（还包含主/对话 E2E，需要本机 Chrome）

# 3. 按 RELEASE.md 创建分支、提交、推送和 PR；不要把无关改动一起 git add -A
# 4. 在 PR/Actions 查看 CI，合并 main 后等待 deploy 与线上冒烟
# 版本标签、Release、分支保护和回滚见 docs/RELEASE.md
# https://github.com/yulinxx/MagicClick/actions

# 5. 部署完成后刷新网站
# https://yulinxx.github.io/MagicClick/
```

## 十一、TTS 语音与静态部署说明

- **GitHub Pages 是纯静态托管**，不能运行 `services/tts-cache`（Node 服务）。
- 现阶段线上：`SPEECH_ENDPOINT` 留空（默认）→ 前端先查本地录音，缺失或播放失败时回退浏览器 `speechSynthesis`；`assets/audio/` 随 Git 管理并由 Vite 复制到 Pages 产物。
- 后期自有服务器：部署 `services/tts-cache`，前端注入 `window.__MC_CONFIG__.speechEndpoint` 指向 `/speak`；服务端按需合成并缓存（命中不再调 TTS），上线前可用 `services/tts-cache` 的 `npm run pre-generate` 预热缺失音频。
- 详细方案见 [`docs/TTS语音方案.md`](TTS语音方案.md)（含缓存键规则、预生成命令、存储可替换说明）。
