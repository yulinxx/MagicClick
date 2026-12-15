# 静态拼句候选词补全与中文释义行 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 静态拼句（点击/拖拽）按可用空间补齐候选词，并把答对后的中文释义移到槽位面板下方整行显示。

**Architecture:** 候选数量由一个纯函数按“短句补到 6、长句至少 2 个干扰项、总数封顶 12”计算，点击与拖拽共用；布局层继续在放不下时裁剪干扰项。中文释义由 `showChineseMeaning` 写入 `ctx.panel` 的 `.order-meaning` 行，不再改写左上角题面。

**Tech Stack:** 原生 JS（IIFE + App 注册表）、CSS、node:test、无头 Chrome CDP E2E。

**Spec:** `docs/superpowers/specs/2026-12-15-static-order-candidates-meaning-design.md`

## Global Constraints

- 只改静态拼句：`static-order` 的点击（tap）与拖拽（drag）。
- 覆盖古诗 / 成语 / 词语 / 日常口语；不改静态点选、动态玩法。
- 中文释义行只在内容自带 `zh` / `meaning` 时出现，不编造释义。
- 不加新依赖；保持现有 ESLint / 测试约定。
- 屏幕放不下时只能裁剪干扰项，不能裁剪答案 token。

## Review Focus

- 六词以上长句在 320px 宽屏幕：补出的干扰项被裁掉，但答案 token 全部保留。
- 很长的中文释义：在面板内换行，不把 token 顶出可视区。
- 点击与拖拽：释义只出现一次，不重复追加。
- 古诗 / 成语 / 词语等没有中文释义数据：面板高度与布局不变，不出现空行。
- 释义在完成后才追加：重新布局不能让已入槽的 token 错位。

---

### Task 1: 候选词自适应补全

**Files:**
- Modify: `js/modes-static.js`（`prepareLine` 附近，约 100–125 行）
- Test: `tests/ordered-round.test.mjs`

**Interfaces:**
- Produces: `staticModes.distractorCount(tokenCount: number, available: number, room?: number) => number`
- Constants: `MIN_DISTRACTORS = 2`, `SHORT_FILL_TOTAL = 6`, `MAX_ORDER_TOKENS = 12`

- [ ] **Step 1: Write the failing test**

在 `tests/ordered-round.test.mjs` 末尾追加：

```js
test('static-order candidates adapt to short and long lines without losing interference', () => {
    const harness = createHarness('tap');
    const count = (tokens, available = 20) => harness.staticModes.distractorCount(tokens, available);

    assert.equal(count(2), 4, '两词句补到 6 个');
    assert.equal(count(4), 2, '四词句补到 6 个');
    assert.equal(count(6), 2, '六词句仍保留 2 个干扰项');
    assert.equal(count(10), 2, '十词句保留 2 个干扰项');
    assert.equal(count(11), 1, '总数封顶 12');
    assert.equal(count(12), 0, '答案已满 12 个时不补');
    assert.equal(count(2, 1), 1, '候选不足时按实际数量补');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/ordered-round.test.mjs`
Expected: FAIL，`distractorCount` 不是函数。

- [ ] **Step 3: Implement the helper and use it in `prepareLine`**

在 `js/modes-static.js` 顶部模块常量区加入：

```js
const MIN_DISTRACTORS = 2;
const SHORT_FILL_TOTAL = 6;
const MAX_ORDER_TOKENS = 12;

/** 静态拼句候选数：短句补到 6，长句至少 2 个干扰项，总数最多 12。 */
function distractorCount(tokenCount, available, room = Math.max(0, MAX_ORDER_TOKENS - tokenCount)) {
    const wanted = Math.max(MIN_DISTRACTORS, SHORT_FILL_TOTAL - tokenCount);
    return Math.min(wanted, room, available);
}
```

`prepareLine` 改为：

```js
function prepareLine(session) {
    utils.shuffle(session.candidates);
    const tokenCount = session.expected.length;
    session.distractors = session.candidates.slice(
        0,
        distractorCount(tokenCount, session.candidates.length)
    );
}
```

并在导出区加入 `exports.distractorCount = distractorCount;`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/ordered-round.test.mjs`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add js/modes-static.js tests/ordered-round.test.mjs
git commit -m "feat: 静态拼句候选词按屏幕容量自适应补全"
```

---

### Task 2: 中文释义行渲染

**Files:**
- Modify: `js/static-layout.js`（`showChineseMeaning`，约 2020–2080 行）
- Modify: `style.css`（`.static-order-panel` 规则附近，约 2978–3090 行）
- Test: `tests/static-modes-e2e.mjs`

**Interfaces:**
- Consumes: `ctx.panel`（tap 与 drag 都已存在）、`ctx.tap`（tap 上下文为 `true`）。
- Produces: 面板内 `.order-meaning` 元素，文本为目标中文释义。

- [ ] **Step 1: Add the failing E2E helper and check**

在 `tests/static-modes-e2e.mjs` 的 `PAGE_HELPERS` 中加入：

```js
async completeEnglishSentence() {
  const st = App.get('state');
  const data = App.get('staticModes').getOrderData();
  const expected = data.expected.map(t => String(t));
  const tapStyle = st.get('orderedStyle') === 'tap';
  for (let i = 0; i < expected.length; i++) {
    const token = [...document.querySelectorAll('#static-layer .static-token')]
      .find(t => t.dataset.text === expected[i] && !t.classList.contains('in-slot'));
    const slot = document.querySelectorAll('#static-layer .static-slot')[i];
    if (!token || !slot) return null;
    if (tapStyle) token.click();
    else { this.tap(token); slot.click(); }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  }
  await new Promise(r => setTimeout(r, 120));
  const panel = document.querySelector('#static-layer .static-order-panel');
  const meaning = panel && panel.querySelector('.order-meaning');
  const td = document.getElementById('target-display');
  const mr = meaning && meaning.getBoundingClientRect();
  const tr = td && td.getBoundingClientRect();
  return {
    text: meaning && meaning.textContent,
    fontSize: meaning && parseFloat(getComputedStyle(meaning).fontSize),
    count: panel ? panel.querySelectorAll('.order-meaning').length : 0,
    inPanel: !!meaning && meaning.parentElement === panel,
    slotsCorrect: [...document.querySelectorAll('#static-layer .static-slot')]
      .every(s => s.classList.contains('correct')),
    targetWidth: tr && tr.width,
    targetHeight: tr && tr.height,
    targetHasChinese: !!(td && td.querySelector('.sentence-zh'))
  };
}
```

在 12.6 英文口语布局检查之后追加一段（先 tap 再 drag，390×844）：

```js
const meaningChecks = [];
for (const style of ['tap', 'drag']) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp.eval(`__ftest.enterEnglishSentences(${JSON.stringify(style)})`);
    await sleep(500);
    const before = await cdp.eval(`(() => {
        const r = document.getElementById('target-display').getBoundingClientRect();
        return { width: r.width, height: r.height };
    })()`);
    const meaning = await cdp.eval(`__ftest.completeEnglishSentence()`);
    meaningChecks.push({ style, before, meaning });
    check(`英文口语 ${style}：答对后中文释义整行显示在槽位下方`,
        !!meaning && meaning.inPanel && !!meaning.text
        && meaning.count === 1 && meaning.slotsCorrect
        && meaning.fontSize >= 15
        && !meaning.targetHasChinese
        && meaning.targetWidth <= before.width + 2
        && meaning.targetHeight <= before.height + 2,
        { style, before, meaning });
    await cdp.eval(`App.get('game').exitGame()`);
    await sleep(200);
}
```

- [ ] **Step 2: Run E2E to verify it fails**

Run: `npm run e2e`
Expected: FAIL，`.order-meaning` 不存在。

- [ ] **Step 3: Implement the meaning row and CSS**

`js/static-layout.js`：把 `showChineseMeaning(ctx)` 改为只向面板追加一行，不再改写 `target-text`：

```js
function showChineseMeaning(ctx) {
    // ...保留现有 zh 解析逻辑...
    if (!zh) return;
    const panel = ctx && ctx.panel;
    if (!panel) return;
    panel.querySelectorAll('.order-meaning').forEach(el => el.remove());
    const meaning = document.createElement('div');
    meaning.className = 'order-meaning';
    meaning.textContent = zh;
    panel.appendChild(meaning);
    // 面板变高后把 token 区重新下移，避免释义与候选重叠。
    if (ctx.tap) layoutTapBoard(ctx);
    else layoutOrderTokens(ctx);
    const td = utils.$('target-display');
    if (td) td.classList.remove('hint-hidden');
}
```

`style.css` 在 `.static-order-panel` 规则之后加入：

```css
.order-meaning {
    flex: 0 0 100%;
    width: 100%;
    margin-top: 2px;
    text-align: center;
    font-size: clamp(1rem, 3.2vw, 1.4rem);
    font-weight: 800;
    line-height: 1.3;
    color: var(--ink-on-light);
    overflow-wrap: anywhere;
    animation: order-meaning-in 0.25s ease-out;
}
.static-order-panel.short-screen .order-meaning {
    font-size: clamp(0.9rem, 3.6vw, 1.15rem);
}
@keyframes order-meaning-in {
    from { opacity: 0; transform: translateY(-3px); }
    to { opacity: 1; transform: none; }
}
```

- [ ] **Step 4: Run E2E to verify it passes**

Run: `npm run e2e`
Expected: PASS，新增两条检查通过。

- [ ] **Step 5: Commit**

```bash
git add js/static-layout.js style.css tests/static-modes-e2e.mjs
git commit -m "feat: 静态拼句答对后中文释义整行显示"
```

---

### Task 3: 全量验证

- [ ] **Step 1: Run unit tests**

Run: `npm test`
Expected: 全部 PASS。

- [ ] **Step 2: Run E2E**

Run: `npm run e2e`
Expected: 全部 PASS。

- [ ] **Step 3: Commit any test-only adjustments**

若上一步需要修正断言：

```bash
git add tests
git commit -m "test: 补齐静态拼句候选与释义回归"
```
