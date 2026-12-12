# 遮遮看（Peek）玩法设计

## 背景
- 目标：给学习类主题增加一个与“认字/认词”直接相关的新玩法，并与线条几何皮肤搭配。
- 替换原因：此前实现的 `connect`（连线成形）只是在连几何顶点，和要学的字词没有学习关系，体验不合适。

## 方案（已确认）
- 玩法名：`遮遮看`（variant id: `peek`），替换原 `connect` 变体。
- 机制：多选一。每题显示 4–6 张候选卡，卡内是目标候选字/词本身；每张卡被随机线条几何图形（线段、三角形、圆、矩形框）部分遮挡、部分露出。孩子点击自己认为是目标的卡。
- 反馈：点对 = 揭开该卡 + 沿用现有正确得分/连击/进度/换题；点错 = 沿用现有错误计数/抖动/失败音效，卡片保持遮挡可继续猜。
- 遮挡：每题随机生成，每张卡遮挡不同；覆盖适中，保证“靠露出部分认字”而非完全看不见。
- 适用范围：文字/识别类找认主题（汉字、词语、英语、拼音、数字等）。配对、对话、数学算式等特殊题型不套用。
- 视觉：线条几何皮肤（方格纸）作为推荐搭配；玩法本身不绑定单一皮肤。
- 计分：完全复用现有 `utilsGame.awardCorrect/awardWrong`、`game.noteWrongClick/lockCurrentTarget/pickNewTarget`。

## 非目标
- 不做笔顺/字形轮廓数据生成。
- 不做“是/不是”二选一模式。
- 不引入新的计分规则。

## 实现要点
- 新增 `js/peek.js`（渲染遮挡卡、命中判定、揭开动画）。
- `js/modes.js` / `src/domain/gameplay/resolve.ts` / `js/state.js`：用 `peek` 替换 `connect` 变体接线。
- `js/static-layout.js`：静态模式渲染分支支持 `peek`。
- `style-skins.css`：新增 `.peek-board/.peek-card/.peek-mask` 样式；保留线条几何皮肤。
- 删除不再使用的 `js/connect.js`、`js/line-figures.js` 与 connect 专属测试，新增 peek 测试。
