# 图形素材许可证与来源记录

本目录只存放 `art/` 下的调研素材，不参与线上站点构建。以下内容基于 2026-11-30 拉取的官方仓库、npm 包与许可证原文；**不构成法律意见**。本项目下载的 Noto 静态 SVG 按其目录内 Apache-2.0 使用；仓库根 OFL 仅针对字体文件，二者不要混用。

## 结论速览

| 集合 | 条目数 | 画布 / 风格 | 单图体积（本项目 10 个样本） | 许可证 | 商用 | 必须署名 | Share-alike |
|---|---:|---|---|---:|---|---|---|
| Twemoji | 3,720 个 SVG | 36×36，扁平彩色，无渐变 | 417 B – 2.9 KB，中位 775 B | 图形 CC BY 4.0；代码 MIT | 允许 | 是 | 否 |
| OpenMoji | 4,495 个彩色 SVG | 72×72，手绘描边感 | 1.7 KB – 4.4 KB，中位 2.4 KB | CC BY-SA 4.0 | 允许 | 是 | **是** |
| Noto Emoji | 3,750 个 SVG（2D/svg） | 128×128，细节/渐变多 | 2.0 KB – 60.8 KB，中位 3.6 KB | **Apache-2.0（2D/svg/LICENSE）**；仓库根另有 OFL-1.1（字体） | 允许 | 是（版权+许可） | 否 |
| Tabler Icons | 6,581 个 SVG（5,525 outline + 1,056 filled） | 24×24，单色线性/填充 | 数百字节 – 2 KB 量级 | MIT | 允许 | 否（保留版权声明） | 否 |
| Iconoir | 1,671 个 SVG（1,383 regular + 288 solid） | 24×24，单色线性/填充 | 数百字节 – 2 KB 量级 | MIT | 允许 | 否（保留版权声明） | 否 |
| Phosphor Icons | 9,072 个 SVG（1,512 图标 × 6 字重） | 24×24，单色，多字重 | 数百字节 – 2 KB 量级 | MIT | 允许 | 否（保留版权声明） | 否 |
| SVG Repo | 500,000+ 矢量/图标，6,000+ 集合 | 风格、画布、颜色不统一 | 差异极大 | **逐图标不同**：CC0 / MIT / Apache / CC BY / CC BY-NC 等 | 部分允许，部分禁止 | 视具体图标 | 视具体图标 |
| Streamline | 免费库 109,582 个图标，34 个家族 | 统一线性/彩色系统 | 数百字节 – 数 KB | 专有免费许可（Free tier） | 允许，但受限 | **是** | 否 |

> 体积统计只针对本项目下载的 10 个样本（`twemoji/`、`openmoji/`、`noto/`），不代表全集分布。

## 逐集合记录

### 1. Twemoji（推荐主集合）

- 官方仓库：<https://github.com/jdecked/twemoji>
- npm 包：<https://www.npmjs.com/package/@twemoji/svg>（本项目使用 `@twemoji/svg@15.0.0`）
- 许可证：
  - 图形：CC BY 4.0，原文见 [TWEMOJI-GRAPHICS-CC-BY-4.0.txt](licenses/TWEMOJI-GRAPHICS-CC-BY-4.0.txt)
  - 代码：MIT，原文见 [TWEMOJI-CODE-MIT.txt](licenses/TWEMOJI-CODE-MIT.txt)
- 原文要点（CC BY 4.0）：允许复制、分发、修改，甚至商业使用；条件是**适当署名、附许可证链接、注明是否修改**；不得追加限制。
- 商用必须随附：
  1. 署名，例如：`Twemoji graphics © Twitter, Inc. and other contributors, licensed under CC BY 4.0. Source: https://github.com/jdecked/twemoji`
  2. CC BY 4.0 许可证链接：<https://creativecommons.org/licenses/by/4.0/>
  3. 若改色、改形、裁切，需注明“已修改”。
- 备注：MIT 只覆盖代码/构建脚本；图形不要按 MIT 使用。CC BY 4.0 无 share-alike，适合闭源商业产品。

**线上站点实际使用（2026-11-30 落地）**

- 渲染目录：`assets/twemoji/`，共 **252 个 SVG**（按当时 `data.js` 的 `emoji` 字段与 `js/skins/*.js` 的 `flying` 去重；仅下载用到的字符，未全量入库）。
- 版本与来源：`@twemoji/svg@15.0.0`，逐文件取自 `https://cdn.jsdelivr.net/npm/@twemoji/svg@15.0.0/<码点>.svg`（与上方样本同一版本）。
- 体积：合计 **346,384 B**（约 338 KB），单文件中位 1,133 B，最小 113 B，最大 6,172 B。
- 文件名规则（实测）：独立字符去掉末尾 `fe0f`（`☂️` → `2602.svg`，`❤️` → `2764.svg`）；ZWJ 组合保留 `fe0f`（`🐻‍❄️` → `1f43b-200d-2744-fe0f.svg`）。
- 许可与署名落地：`assets/twemoji/LICENSE`（CC BY 4.0 全文 + 署名 + 来源），页面「设置」面板内有一行用户可见署名；未修改图形。
- 兜底：素材缺失或加载失败时回退为 emoji 字符渲染（`js/visuals.js` 捕获 error 事件）。

### 2. OpenMoji（不推荐作主集合）

- 官方仓库：<https://github.com/hfg-gmuend/openmoji>
- 官网：<https://openmoji.org/>
- npm 包：<https://www.npmjs.com/package/openmoji>（本项目使用 `openmoji@17.0.0`）
- 许可证：CC BY-SA 4.0，原文见 [OPENMOJI-CC-BY-SA-4.0.txt](licenses/OPENMOJI-CC-BY-SA-4.0.txt)
- 原文要点：允许商业使用与修改；条件是**适当署名、附许可证链接、注明修改**，并且**修改后的图形/衍生作品必须以 CC BY-SA 4.0 或兼容许可证发布**。
- 商用必须随附：
  1. 署名，例如：`OpenMoji by HfG Schwäbisch Gmünd, Benedikt Groß, Daniel Utz and contributors, licensed under CC BY-SA 4.0.`
  2. 许可证链接：<https://creativecommons.org/licenses/by-sa/4.0/>
  3. 若修改图形，衍生图形需按 CC BY-SA 4.0 共享。
- 风险：share-alike 是“传染性”义务。若产品需要闭源、或法务不接受“改过的图标必须同许可开放”，则不应作为主集合。

### 3. Noto Emoji（不推荐作主集合）

- 官方仓库：<https://github.com/googlefonts/noto-emoji>
- 本项目素材目录：仓库 `2D/svg/`，共 3,750 个 SVG
- 许可证（本项目实际下载的静态 SVG）：**Apache License 2.0**。`2D/svg/` 目录自带 LICENSE，原文见 [NOTO-2D-SVG-APACHE-2.0.txt](licenses/NOTO-2D-SVG-APACHE-2.0.txt)。
- 仓库根目录另有一份 OFL-1.1，针对 Font Software（字体），不是本目录静态 SVG 的许可；仅作背景记录：[NOTO-REPO-ROOT-OFL-1.1.txt](licenses/NOTO-REPO-ROOT-OFL-1.1.txt)。
- Apache-2.0 原文要点：
  - 允许商业使用、修改、再分发；
  - 必须保留版权、许可与 NOTICE（如有）；
  - 修改文件需注明修改；
  - 不含商标授权；
  - 提供专利授权（含专利诉讼终止条款）。
- 商用必须随附：`Copyright 2013 Google, Inc. All Rights Reserved. Licensed under the Apache License, Version 2.0.` 以及完整 Apache-2.0 文本（项目内已存）。
- 备注：Google Fonts 的 **animated** Noto Emoji 另标 CC BY 4.0，不适用于本目录下载的静态 SVG；不要把仓库根 OFL 套到 `2D/svg` 上。

### 4. Tabler Icons

- 官方仓库：<https://github.com/tabler/tabler-icons>
- 许可证：MIT，原文见 [TABLER-MIT.txt](licenses/TABLER-MIT.txt)
- 商用：允许；需在任何副本或实质性部分中保留版权声明与许可声明。
- 局限：单色 24×24 线性/填充图标，无法承担彩色卡通词义；只适合 UI 控件、功能符号。

### 5. Iconoir

- 官方仓库：<https://github.com/iconoir-icons/iconoir>
- 许可证：MIT，原文见 [ICONOIR-MIT.txt](licenses/ICONOIR-MIT.txt)
- 商用：允许；保留版权与许可声明。
- 局限：同上，单色线性图标；动物、食物、人物覆盖明显不足。

### 6. Phosphor Icons

- 官方仓库：<https://github.com/phosphor-icons/core>
- 许可证：MIT，原文见 [PHOSPHOR-MIT.txt](licenses/PHOSPHOR-MIT.txt)
- 商用：允许；保留版权与许可声明。
- 局限：6 个字重都是单色，不是彩色插画；适合 UI，不适合作为儿童词义主图形。

### 7. SVG Repo

- 站点：<https://www.svgrepo.com/>
- 许可说明：<https://www.svgrepo.com/page/licensing/>
- 规模：官网标注 500,000+ 矢量/图标、6,000+ 集合。
- 许可证：**不是单一许可**。站点按图标/集合标注 CC0、MIT、Apache、CC BY、CC BY-NC 等；其中 CC BY-NC **禁止商业使用**。
- 商用必须随附：逐个图标查看其详情页的许可与作者要求；CC0 可无署名，CC BY 需署名，CC BY-NC 不可商用。
- 结论：不适合作为统一主集合。素材来源、画风、画布、许可都不可控；只能作为“单个缺口”的候选，且必须逐图留证。

### 8. Streamline

- 站点：<https://www.streamlinehq.com/>
- 定价/免费许可：<https://www.streamlinehq.com/pricing>、<https://www.streamlinehq.com/license-free>
- 规模：官网标注免费库 109,582 个图标、34 个家族。
- 许可证：专有免费许可（Free tier），**强制署名**；免费档对单个项目有数量限制（官方定价页写明最多 100 个图标 / 50 个插画或元素），超出需 Pro 或扩展许可。
- 商用必须随附：Streamline 署名与官网链接；遵守免费档项目数量限制；不得把素材作为素材库再分发。
- 结论：257+ 个词条已超过免费档单项目 100 图标限制；且风格是统一线性/彩色系统，不是儿童插画。不选。

## 本项目实际下载的素材

- 目录：`art/vendor/twemoji/`、`art/vendor/openmoji/`、`art/vendor/noto/`
- 数量：每套 10 个，共 30 个 SVG；覆盖苹果、猫、大象、房子、汽车、书、铅笔、雨伞、熊、蛋糕。
- 原始文件名全部保留：
  - Twemoji：小写码位，如 `1f34e.svg`
  - OpenMoji：大写码位，如 `1F34E.svg`
  - Noto：`emoji_u` + 小写码位，如 `emoji_u1f34e.svg`
- 逐文件来源 URL、许可证标识、SHA-256：[MANIFEST.csv](MANIFEST.csv)
- 下载方式：
  - Twemoji / OpenMoji：npm 包 tarball（`@twemoji/svg@15.0.0`、`openmoji@17.0.0`），解包后复制原始文件；
  - Noto：jsDelivr GitHub CDN（`googlefonts/noto-emoji@main/2D/svg/`）。
- 网络说明：`raw.githubusercontent.com` 在本机直连超时；npm registry、`api.github.com`、`cdn.jsdelivr.net` 可达。未使用任何登录态或私有资源。

## 商用随附清单（建议直接放进 About / 法律页）

采用 Twemoji 时，最少随附：

```text
Emoji graphics: Twemoji (https://github.com/jdecked/twemoji)
Copyright © Twitter, Inc. and other contributors.
Licensed under CC BY 4.0: https://creativecommons.org/licenses/by/4.0/
Changes: resized / recolored / cropped (if applicable).
```

若同时保留 OpenMoji 或 Noto 的少量素材，需分别追加对应署名与许可证；不要用一份“MIT”声明覆盖所有素材。

## 未选集合的原因（摘要）

- **OpenMoji**：覆盖和画风都合适，但 CC BY-SA 4.0 的 share-alike 对闭源商业产品是长期约束。
- **Noto**：覆盖全、细节好、`2D/svg` 为 Apache-2.0（许可干净）；但单图最大 60 KB，全集体积和请求成本高，画风也比 Twemoji 更写实。
- **图标系（Tabler / Iconoir / Phosphor）**：MIT 很干净，但单色线性、语义覆盖不足，无法满足“卡通、鲜艳、可爱”。
- **SVG Repo**：许可与画风不可统一，CC BY-NC 图标存在商用雷区。
- **Streamline**：免费档强制署名且有 100 图标/项目限制，257+ 词条不适合。
