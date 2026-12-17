# 版本、PR 与发布流程

> 适用于当前 1–3 人维护的静态站点。目标是让每个线上版本都能对应提交、验证记录、变更说明和回滚点，不引入重型项目管理系统。

## 1. 分支与 PR

- `main`：始终保持可构建、可发布；不要直接推送未经本地验证的大批量改动。
- `feat/<主题>`：新功能。
- `fix/<主题>`：缺陷修复。
- `refactor/<主题>`：重构，必须先保留行为测试基线。
- `chore/<主题>`：依赖、脚本、文档和发布流程。

每个 PR 对应一个明确问题或验收目标。PR 描述使用仓库模板，至少写清：

1. 背景或关联 Issue；
2. 验收标准与实际改动范围；
3. 执行过的命令和量化结果；
4. 截图/录屏或真实设备验证（涉及 UI 时）；
5. 风险、是否涉及存档/题库/音频，以及回滚方式。

单人维护时不强制第二人审批，但应保留 PR 自检和 CI 记录。多人协作时至少需要一名评审者批准。

### 建议的 main 保护设置

在 GitHub 仓库 **Settings → Branches → Add branch rule** 中对 `main` 配置：

- Require a pull request before merging；多人时设置至少 1 个 approving review。
- Require status checks to pass before merging。
- 必需检查选择 `校验 + 单测 + 构建` 和 `E2E（无头 Chrome）`。
- 不允许 force push 和删除分支。
- 如需保持线性历史，可开启 Require linear history；合并方式统一为 squash 或 merge commit 之一。

这些是仓库设置，不会随代码自动生效；需要仓库管理员在 GitHub 上确认。

## 2. 完成定义

一个任务只有同时满足以下条件才算完成：

- 验收标准已逐项核对；
- 相关回归测试已补齐或有明确人工验收步骤；
- `npm run verify` 通过，或明确记录未执行项及原因；
- UI 改动检查相关视口，语音改动说明浏览器/设备验证情况；
- 未放宽断言、跳过失败用例或删除豁免来制造通过；
- 没有夹带无关修改，没有覆盖他人在途工作；
- 文档、命令、设置项和实测数字已同步；
- 新增资源有来源与许可记录。

## 3. 版本号与 CHANGELOG

`package.json`、`package-lock.json` 和 Git 标签使用同一版本。当前基线为 `v1.0.0`。

按语义化版本判断：

- **PATCH**：兼容的缺陷修复、文档和构建流程修复，例如 `1.0.1`。
- **MINOR**：向后兼容的新玩法、新主题或新能力，例如 `1.1.0`。
- **MAJOR**：不兼容的存档结构、部署方式、数据契约或重大产品重构，例如 `2.0.0`。

修改版本时：

```powershell
npm version patch --no-git-tag-version
# 或 npm version minor --no-git-tag-version
```

然后把 `CHANGELOG.md` 的 `Unreleased` 改为对应版本和日期，补充实际变更与验证记录。`--no-git-tag-version` 是为了把版本修改和其他发布文件一起审查，避免命令自动打标签。

## 4. 日常合并与自动发布

1. 从最新 `main` 创建小批次分支。
2. 完成改动并运行 `npm run verify`。
3. 提交中文信息，例如 `fix: 修复静态拼句重复计分`。
4. 推送分支并创建 PR，填写模板和实测数字。
5. 等待 CI 的 verify、e2e 全部通过；有失败先定位，不重跑掩盖稳定复现的问题。
6. 评审/自检后合并到 `main`。
7. `CI/CD` 的 deploy job 在 verify、e2e 通过后自动构建并发布 Pages。
8. deploy 末尾会对 `https://yulinxx.github.io/MagicClick/` 执行线上冒烟，最多尝试 6 次，每次间隔 10 秒。
9. 发布后仍需按改动范围做一次真实浏览器/设备抽查；脚本不能证明发音、手感和视觉效果完全正常。

线上冒烟覆盖入口与构建资源、manifest 引用的全部关卡 JSON，以及发布物 `assets/audio/index.json` 声明的每个预期音频目录的 manifest 与首/中/末最多 3 条样本；它不读取本机工作区音频目录，也不替代完整 E2E。

## 5. 建立正式版本标签

不是每次合并都要打标签；建议在一批功能完成、需要固定线上里程碑时发布版本。

在 PR 合并、main 的 CI/CD 成功后：

```powershell
git switch main
git pull --ff-only
git log -1 --oneline
node -p "require('./package.json').version"
git tag -a v1.0.0 -m "MagicClick v1.0.0"
git push origin v1.0.0
```

标签推送后，`Release` workflow 会校验标签与 `package.json` 一致，并使用 GitHub 自动生成说明创建 Release。之后可在 Release 页面补充：

- 本版本主要功能与修复；
- 验证数字；
- 已知问题；
- 对应 Pages 发布 run；
- 回滚目标版本。

首个 `v1.0.0` 是流程基线，不代表之前提交都有独立 Release。

## 5.1 Pages 部署瞬时故障

2026-12-14 与 2026-12-17 的发布中，`upload-pages-artifact` 已成功上传（run 的 artifacts 列表随后可查到 `github-pages`），但 `deploy-pages` 紧接着查询 artifact 得到 `Found 0 artifact(s)`，随后报 `No artifacts named "github-pages" were found`；失败均发生在 upload 完成后的同一秒内。同一次运行的 verify 和 E2E 均成功，重跑失败 job 或等待后部署可通过。

`deploy-pages@v4` 内部使用 `@actions/artifact` 的 Twirp `ListArtifacts` 接口按名称查找产物，而不是 REST `/actions/runs/{id}/artifacts`；两者可见时机不一致，只轮询 REST 仍会复现误报（run #118 即如此）。现在 deploy job 在 upload 与 deploy 之间运行本地 node action `.github/actions/wait-pages-artifact`：解析 runner 注入的 `ACTIONS_RUNTIME_TOKEN`（`scp` 中的 `Actions.Results:<run>:<job>`）并向同一 Twirp 接口轮询，确认 `github-pages` 可见后再调用 `deploy-pages`。

若仍遇到相同日志，先核对 artifact 是否确实上传成功、测试是否全绿以及 GitHub Status；不要先改构建配置或放宽检查。确认是 artifact 查询/API 瞬时问题后，可只选择 **Re-run failed jobs**。若轮询也超时，再联系 GitHub 支持或检查 Pages 权限、环境与配额。

## 6. 回滚

### 6.1 仅页面/前端版本回滚

优先重新部署已知可用的提交，而不是直接删除标签：

1. 在 GitHub Actions 找到最后一次成功部署。
2. 记录其提交、Pages run 和 Release 标签。
3. 从已知可用提交创建紧急修复分支，确认没有必须同时回滚的数据/存档不兼容。
4. 用 `revert` 撤销问题 PR 或提交，走最小 PR 和 CI。
5. 合并到 `main` 触发重新部署，并观察线上冒烟。

紧急情况下，管理员也可在本地检出已知可用提交，执行 `GITHUB_PAGES=1 npm run build` 后通过受控方式重新发布；但这会绕过 main 的 CI 证据，只作为临时止血，事后必须补齐 PR 与记录。

### 6.2 题库/音频回滚

- 题库 JSON 和录音随 Git 管理，回滚前端提交时要同时检查数据和清单是否匹配。
- 不要只回滚 `manifest.json` 而保留不兼容的关卡结构。
- 浏览器可能缓存旧 JSON/音频；验证时使用新的无痕上下文，并确认实际请求状态。

### 6.3 本地存档兼容

`localStorage` 不会随静态站点一起回滚。若新版本迁移过存档结构，回滚前必须确认旧代码能读取新结构；不兼容时应提供向前兼容或明确的恢复方案，不能假设用户清空缓存。

## 7. 发布记录模板

每次正式 Release 至少记录：

```text
版本：vX.Y.Z
提交：<full commit>
发布 run：<Actions URL>
主要变更：
验证：Node x/x；领域 x/x；TTS x/x；主 E2E x/x；对话 E2E x/x；冒烟通过
已知问题：
回滚目标：vA.B.C / <commit>
```

实际数字以当次命令输出和 `docs/TESTING.md` 为准，不沿用历史数字。
