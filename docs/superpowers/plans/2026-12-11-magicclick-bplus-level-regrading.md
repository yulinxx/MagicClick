# MagicClick B+ Per-Level Content Regrading Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> 状态说明（2026-12-14）：这是历史实施计划，不根据复选框推断全部验收已完成；当前题库与分级以已跟踪 JSON、`data/manifest.json` 和校验脚本为准。

**Goal:** Re-grade every non-exempt Chinese + English topic per level to satisfy B+ simplicity, progression, per-level volume, source, no-shrink, and highest-level “探索” requirements, while leaving exemptions untouched.

**Architecture:** Build a targeted safe regrading pipeline on top of current generated JSON, not a blind `npm run data` / `npm run grades`. Snapshot current baselines; transform curated verified content per topic; validate no shrink, B+ minima where source permits, type-specific correctness, source/license, difficulty progression, L1, highest-level, duplicates, and exemptions; regenerate only allowed `zh` + `en` outputs; emit complete diff + `source_shortfall` + `unverified_keep`; run full checks.

**Tech Stack:** Node.js 18+ CommonJS `scripts/`, JSON data, `node:test`, Vite + TypeScript existing app, no new dependencies; current `pinyin-pro` / `opencc-js` only for verification where already available.

**Spec:** `docs/superpowers/specs/2026-12-11-magicclick-bplus-level-regrading-design.md`

## Global Constraints

- Scope only `zh` + `en`; **no math**; no changes at all for `zh-pinyin`, `en-alphabet`, `zh-numbers`, `zh-math`, `zh-math-mul`, `zh-math-daily`, `zh-math-review`, number / digit / letter / multiplication-table levels, 九九乘法表, all numeric / alphabetic level schemes; exemptions byte-identical.
- Non-exempt `zh`: `zh-chars`, `zh-words`, `zh-antonyms`, `zh-synonyms`, `zh-idioms`, `zh-phrases`, `zh-poems`, `zh-word-pairs`.
- Non-exempt `en`: `en-words`, `en-sentences`, `en-word-pairs`, `en-dialogues`, `en-common`.
- L1 = kindergarten / pre-first-grade (`一年级以下`); simplest real version; concrete high-frequency; no too-hard; no canceling L1.
- Progression per topic: no too-hard early; no easy stuck high; no shrunken per-level vocabulary; verified difficulty + concrete→abstract + length + grammar + reading progression where applicable; no simple hard replacement trade-offs.
- `finalCount[level] >= currentBaseline[level]`; `finalTotal >= currentTotal`; **no shrinking any topic any level**; no empty / invalid / duplicate / synthetic filler.
- B+ per-level **minima accepted verbatim**; `finalCount[level] >= minRequired[level]` only for `source_sufficient` cells; accepted targets not reduced; source insufficiency → `source_shortfall`, `partial_progress`, verified no-shrink improvements, not failure conversion; `all_cells_meet_B+` only if every applicable cell passes. `minRequired` for `source_insufficient` cells remains recorded.
- B+ table:
  - `zh-idioms`: current `4,11,15,19,25,30,38,47,57,68`; min `50,90,120,150,180,210,240,270,290,320`.
  - `zh-synonyms`: current `22,29,37,46,55,65,73,83,92,102`; min `50,90,120,150,180,210,240,270,290,320`.
  - `zh-antonyms`: current `25,30,37,48,59,68,81,94,106,118`; min `50,90,120,150,180,210,240,270,290,320`.
  - `zh-phrases`: current `22,43,59,73,86,99,112,125,138,151`; min `50,90,120,150,180,210,240,270,290,320`.
  - `zh-poems`: current `8,10,12,13,14,15,16,17,18,18`; min `12,18,24,30,36,42,48,54,60,72`.
  - `zh-word-pairs`: current `48,48,48,48,37,48,48,48,47,47`; min `60,60,60,60,60,60,60,60,60,60`.
  - `en-sentences`: current `16,16,16,12,32,32,32,32,32,32`; min `24,24,24,24,32,32,32,32,32,32`.
  - `en-word-pairs`: current `14,14,14,14,14,14,14,14,14,12`; min `24,24,24,24,24,24,24,24,24,24`.
  - `en-dialogues`: current `20,20,10,10,7,7,6,5,5,5,4`; min `24,24,24,24,24,24,24,24,24,24,24`.
  - `zh-chars`: current `154,554,954,1154,1354,1554,1754,2200,3000,3488`; preserve + top add.
  - `zh-words`: current `204,408,580,744,925,1102,1256,1399,1514,1605`; preserve + top add.
  - `en-words`: current `36,36,36,36,91,88,89,84,94,131`; preserve + top add.
  - `en-common`: current `36,64,93,123,153,183,208,229,251,275`; preserve + check.
- **Accumulative `sliceTo` topics:** `zh-chars`, `zh-words`, `zh-antonyms`, `zh-synonyms`, `zh-idioms`, `zh-phrases`, `zh-poems`, `en-common`. `sliceTo` + `count` only increase; `sliceTo` monotonic; `sliceTo[n]-sliceTo[n-1]` = actual added; `sliceTo` highest `=totalItems`; original→proposed map; insertion remaps accumulative prefix without dropping; per-level counts `count=sliceTo`.
- **Independent per-level topics:** `zh-word-pairs`, `en-words`, `en-sentences`, `en-word-pairs`, `en-dialogues`. Per-level `count` only increases; no cross-level repeat; correct per-level file; highest independent need not contain lower; hidden-in-menu included.
- `zh-poems` actual poems per level + rename only if no expansion; no invented poems; `en-dialogues` currently `11 + random`, highest L11 `grade='高中'`, other topics 10 + random; no added levels.
- Highest non-exempt `anchor=name='探索'`; **not** `name/anchor='高中'`; `grade` unchanged; `gradeCeiling='高中'`; `level`, `file`, `levelId`, `random`, `totalLevels`, `playMode`, `mode`, `pairMode`, `caseMode` unchanged; `render` uses `anchor`; `levels.js` uses `anchor || name`. 
- Highest content: retain + verified additions; high-school-common `longer`, `abstract`, reading/writing; highest grade content can be `初三→高中`, not require every item `高中`; no unverified high-school claims; `en-dialogues` L11 renamed; exempt highest not renamed. 
- No invention; no invented words, meanings, pinyin, examples, idioms, poems, dialogues, synonyms/antonyms, sentences, sources, licenses, grade placements; no source-less additions; verify accuracy + rendering + speech fallback + source.
- No internet this phase; source order: repo-existing verified → `scripts/sources` → verified reliable licensed grade/common/idiom/synonym/antonym/phrase/poem/dialogue lists → `source_shortfall`. 
- Source `Xinhua`: not categorical exclusion; `scripts/sources/xinhua_idiom.json` local **30,895** entries; use only after verifying upstream provenance + reuse permission + license + attribution + share-alike/noncommercial/commercial + accuracy + pinyin + kid meaning + simplicity + grade + dedup + rendering; currently unverified; inspection allowed read-only; no auto-import. 
- Other rejected sources absent separate approval + compliance: Oxford, Cambridge, CET-4/6, CET-4 + CET-6, Commercial Press, PEP-unpermitted, MOE scan unpermitted, Official curriculum unpermitted, printed-only, permission-required, commercial-only, license-unknown, share-alike, noncommercial, third-party conversion without upstream + converter verification; no real-exam questions.
- License acceptable: repo-existing verified + provenance + reuse rights; Public Domain; CC0; explicit verified relicensable permission; CC-BY-4.0 only if attribution implemented; repo README MIT doesn’t relicense incoming; don’t claim root `LICENSE` exists; preserve `assets/twemoji` separate.
- Attribution when new incoming source needs it: `NOTICE`, `docs/CONTENT_SOURCES.md`, per-source source/version/URL/license/attribution/changes/conditions; preserve notices.
- `unverified_keep`: existing unverified accuracy/provenance/license/grade/source items stay unchanged + flagged; no shrink; no delete/remove/reorder/replace/move just because unverified; confirmed in-repo disproof + verified replacement + no-duplicate + no-shrink can fix; no claim verification. 
- Removal `delete-net`: only independently proven invalid / duplicate / clearly unsuitable + no-duplicate + replacement-or-source + no-shrink checks; `duplicate` includes exact + reverse + semantic + harmful duplicate per type; no deleting valid British/American variants; `mom`,`dad`,`mother`,`father`,`grandma`,`grandpa`,`grandmother`,`grandfather`, `favorite`/`favourite`, `traveling`/`travelling`, `color`/`colour`, `center`/`centre`, `realize`/`realise`, `program`/`programme`, `criticise`/`criticize`, `theatre`/`theater`, `neighbourhood`/`neighborhood`, `aeroplane`/`airplane`, `fireman`/`firefighter`, `firetruck`/`fire engine`, `earphone`/`headphone`, `windscreen`/`windshield`, `hotdog`/`hot dog`, `icecream`/`ice cream`, `sunlight`/`sunshine`, `moonlight`/`moonbeam`, `telephone`, `television`, `microscope`, `smartphone`, `water fountain`, `ice cream`, `hot dog`, `fire engine`, `windshield`, `aeroplane`, `neighborhood`, `center`, `color`, `realize`, `program`, `criticize`, `theater` checks individually.
- Spelling policy **C + D**: new additions American English; preserve verified British variants if separately taught / meaningful / non-duplicate; no mass rename; clear `misspelling` / harmful duplicate fixes only if verified + no-duplicate + no-shrink + rendering + speech; verified `hotdog`→`hot dog`, `icecream`→`ice cream`, `traveling` vs `travelling`, `favorite` vs `favourite`; `criticise` + `criticize`, `neighbourhood` + `neighborhood`, `theatre` + `theater`, `windscreen` + `windshield`, `aeroplane` + `airplane`, `color` + `colour`, `center` + `centre`, `realize` + `realise`, `program` + `programme`, `fireman` + `firefighter`, `firetruck` + `fire engine`, `earphone` + `headphone`, `mom`, `dad`, `sunlight`, `sunshine`, `moonlight`, `moonbeam`, `telephone`, `television`, `microscope`, `smartphone`, `water fountain`, `hotdog`, `hot dog`, `icecream`, `ice cream`, `favorite`, `favourite`, `traveling`, `travelling`, `windscreen`, `windshield`, `aeroplane`, `airplane`, `theatre`, `theater`, `neighbourhood`, `neighborhood`, `criticise`, `criticize`, `color`, `colour`, `center`, `centre`, `realize`, `realise`, `program`, `programme` individually tested where touched. 
- Content-type preservation: `zh-chars` `trad`,`pinyin`,`meaning`,`emoji`,`words`; `zh-words` `pinyin`,`meaning`,`emoji`; `zh-idioms` `pinyin`,`meaning`,`emoji`; `zh-antonyms` + `zh-synonyms` `left`,`right`,`leftPinyin`,`rightPinyin`,`emoji`,`mode`,`pairMode`; `zh-phrases` `pinyin`,`meaning`,`emoji`; `zh-poems` `title`,`author`,`emoji`,`text`,`trad`,`lines`,`pinyins`; `zh-word-pairs` `text`,`pinyin`,`left`,`right`,`leftPinyin`,`rightPinyin`,`parts`,`partPinyins`,`mid`,`midPinyin`,`meaning`,`blockedLeft`,`blockedRight`,`emoji`, plus `blockedParts` if present; `en-words` `zh`,`emoji`; `en-sentences` `zh`,`emoji`; `en-word-pairs` `left`,`right`,`zh`,`emoji`,`difficulty`,`blockedLeft`,`blockedRight`; `en-dialogues` `id`,`text`,`scene`,`emoji`,`level`,`turns`, A/B `speaker`,`text`,`zh`, `scene==text`, `text` title separate from English turns; `en-common` `zh`,`emoji`. No punctuation schema change for `en-sentences`. `render` `speakTextFor`, `displayTextFor`, `announceCharWord`, `announceRelatedWord`, `modes`, speech keys preserved. 
- **Full report** per topic per level + per renamed highest + exemptions + source shortfall + no-shrink + factual findings; fields `topic`,`level`,`oldCount`,`newCount`,`minRequired`,`currentBaseline`,`finalCount`,`totalBefore`,`totalAfter`,`addedItems`,`removedNet`,`replaced`,`movedUp`,`movedDown`,`kept`,`sourceShortfall`,`unverifiedKeep`,`l1Findings`,`progressionFindings`,`highestFindings`,`factualFindings`,`sourceLicenseFindings`,`status`. `status=partial_progress` if any applicable source-shortfall / unverified / B+ unmet; `status=all_cells_meet_B+` only if all checks + all cells meet accepted minima. 
- Existing user workspace changes preserved; inspect `git status`, `git diff`, `git diff --cached`; no reset / checkout / overwrite / reformat / generated noise; repo currently has pre-existing modifications; snapshot `HEAD`? No, snapshot working tree baseline, not `git checkout`. 
- Regeneration safe: temp copy baseline; only allowed outputs; restore exempt; diff verify; don’t run full `npm run data`, `npm run grades`, `cleanLevels`, `cleanOldLevelFiles`, `readMerged` re-ingesting regraded output; don’t touch `zh-pinyin`, `en-alphabet`, `zh-numbers`, `zh-math`, `zh-math-mul`, `zh-math-daily`, `zh-math-review`, `dist`, assets, audio; don’t regenerate speech unless separately requested. `zh-numbers` grade-levels `tagNatural` expects 5 but shipped 7; irrelevant no-touch; `zh-pinyin`, `en-alphabet`; `zh-math`. 
- Tests cannot weaken; no test-only filler; no generated data crafted to match test; no vacuous checks; no `assert x==x`; tests must prove actual behavior; test fixtures are not shipped content; no silently marking `source_sufficient`; no lowering B+ table; no `hiddenInMenu` skipping. 
- Verification commands: `npm run check`, `npm test`, `npm run typecheck`, `npm run test:requirements`, `npm run e2e`, `npm run verify` if practical; `node --test tests/regrade-levels.test.mjs`. 
- Planned docs `NOTICE`, `docs/CONTENT_SOURCES.md` only if new licensed incoming content; no claim added otherwise.

## Review Focus

1. **Source insufficiency:** a verified-source-short cell must ship verified no-shrink partial progress but remain `source_shortfall`, `partial_progress`, `minRequired`, `currentlyFound`; no padding/invention/shrinking; unrelated verified cells continue; test both `source_sufficient` + `source_insufficient`.
2. **Unverified existing content:** `unverified_keep` preserves item + level + fields; no invalid/duplicate removal unless proven; test accuracy/provenance/license/grade/source failure while still proving no shrink.
3. **Duplicate + accumulative remap:** exact + reverse + semantic + harmful type-specific duplicates; poems `title+author+lines+content`, dialogue `id+scene+scene intent+turns+correct reply`, pair `left/right/mid/parts`, `en-word-pairs` `left/right`, `synonyms/antonyms` `left/right`, phrases; accumulative insertion preserves all originals + `sliceTo` + `totalItems`; independent per-level no cross-level repeat; random union no shrink.
4. **L1 + progression + highest + exemptions:** known L1 hard `七上八下`, `一心一意`, `三心二意`, `五颜六色`, `大→巨`, `小→微`, `美↔丑`, `生↔死`, `聪明↔愚蠢`, `登鹳雀楼`, `悯农`, `池上`, `登鹳雀楼`, `咏鹅`, `hotdog`, `anthill`, `sunset`, `popcorn`, `firefly`, `ladybug`, `sea lion`, `sunset`, `L1 too hard`; known inversions `的`,`了`,`地`,`得`,`着`,`过`,`吗`,`个`,`国`,`短`,`矮`,`胖`,`瘦`,`聪明`, idioms, poems, `en-*`; hard items `move-up`, not deleted; easy items `move-down`, not stranded; no shrink; highest `anchor=name='探索'`, `grade` unchanged, `gradeCeiling='高中'`, no `name/anchor='高中'`; exempt topic + level byte-identical; highest-level actual verified sample only.
5. **Source/license + field preservation + workspace safety:** reject `source-less`, `invented`, `unlicensed`, `printed-only`, `license-unknown`, `noncommercial`, `share-alike`, `commercial`, `permission-required`, `Xinhua unverified`, `Oxford`, `Cambridge`, `CET`, `MOE scan`, `Official scan`, `real-exam`, `British/American variant filler`; verify attribution; preserve `pinyin`,`trad`,`meaning`,`zh`,`emoji`,`words`,`parts`,`partPinyins`,`mid`,`midPinyin`,`blockedLeft`,`blockedRight`,`blockedParts`,`scene`,`turns`,`lines`,`pinyins`,`render`,`audio`; no unrelated `git diff`; user changes preserved; `git status` checked.

---

## File Structure

### Create

- `scripts/lib/level-regrade.cjs` — pure helpers: `readJson`, `writeJson`, `snapshot`, `restoreSnapshot`, `itemKey`, `itemText`, `levelName`, `moveItem`, `replaceItem`, `addVerified`, `removeNet`, `classifyKeep`, `applyMoveUp`, `applyMoveDown`, `applyReplace`, `applyAdd`, `applyRemoveNet`, `validateNoShrink`, `validateBPlus`, `validateProgression`, `validateSource`, `validateAttribution`, `validateExemptions`, `makeSourceShortfall`, `makeUnverifiedKeep`, `makeDiffReport`. No mechanic changes.
- `scripts/lib/level-regrade-data.cjs` — constants: `ZH_NON_EXEMPT`, `EN_NON_EXEMPT`, `NON_EXEMPT_TOPICS`, `EXEMPT_TOPICS`, `BPLUS_MINIMA`, `CURRENT_BASELINE`, `TOPIC_TYPE`, `HIGHEST_NAME='探索'`, `GRADE_CEILING='高中'`, `ACCUMULATIVE_TOPICS`, `INDEPENDENT_TOPICS`, `SOURCE_LICENSES_ACCEPTABLE`, `SPELLING_POLICY`, `DIFFICULTY_PROFILE`. 
- `scripts/regrade-levels.cjs` — safe orchestrator: `regradeTopic(topicId)`, `regradeAll(options)`, `createBaseline`, `runInTemp`, `restoreExempt`, `assertOnlyAllowedDiffs`, `writeReport`. CLI `node scripts/regrade-levels.cjs [--topic id] [--dry-run] [--report path]`.
- `scripts/regrade-topics/*.cjs` — per-topic regraders **created only as needed**, one per non-exempt topic; each consumes verified curated items + current baseline + rules; returns `items`, `counts`, `replacements`, `moves`, `additions`, `removedNet`, `sourceShortfall`, `unverifiedKeep`, `factualFindings`. No regrader for exempt topic. 
- `scripts/sources/regrade/<topic-key>.json` — verified curated additions / corrections / placements; `schema='regrade-source-v1'`; `source`, `sourceVersion`, `sourceUrl`, `license`, `attribution`, `changes`, `conditions`, `provenance`, `grade`, `difficulty`, `language`, `meaning`, `pinyin`, `simplicity`, `dedupChecked`, `accuracyChecked`, `renderingChecked`, `items`. Create only when actual verified source exists; otherwise don’t create; `source_shortfall`. 
- `tests/regrade-levels.test.mjs` — pure helper + orchestration tests.
- `tests/regrade-content/*.test.mjs` — per-topic output + source-shortfall + L1 + progression + highest + factual tests.
- `docs/superpowers/reports/2026-12-11-magicclick-bplus-level-regrading-report.md` — generated complete per-level diff + `source_shortfall` + `unverified_keep` + exemptions + no-shrink; no claim B+ passed unless `all_cells_meet_B+`.
- `NOTICE`, `docs/CONTENT_SOURCES.md` — only if new incoming licensed content is actually added; required attribution + license + share-alike / noncommercial / commercial + changes. 

### Modify

- `scripts/check-data.cjs` — add no-shrink baseline check (where available), B+ report hook, accurate duplicate key per type, source-shortfall checks; don’t silently weaken existing checks.
- `scripts/grade-levels.cjs` — **optional only after targeted pipeline proves safe**; replace `zh-idioms baseCounts`, `zh-synonyms` / `zh-antonyms` counts, `zh-phrases`, `zh-poems`, `zh-word-pairs`, `en-*` `baseCounts`, `kid-keep`, `demote`, etc.; don’t run blindly; don’t touch exempt `zh-pinyin`, `zh-numbers`, `en-alphabet`, `zh-math`; fix `zh-numbers` mismatch only in separate exemption-preserving safeguard, not regrading. 
- `scripts/generate-data.cjs` — **only if source pools need new verified additions**; don’t rewrite raw exempt outputs; preserve current generated `zh-chars` `words`; preserve `render` fields. 
- `scripts/kid-idioms.cjs` — correct verified idiom pinyin / meaning; add verified child-friendly idioms; no invented idioms. 
- `js/levels.js`, `js/render*.js`, `js/modes.js`, `js/game.js`, `js/content.js`, `js/data-loader.js` — **no product changes unless failing test proves need**; highest `anchor` + `name` sufficient; don’t rename `grade`, `levelId`, file; don’t change mechanic. 
- `tests/unit.test.mjs` — update highest `anchor` / `name` checks from old grade name to `探索`; `grade` unchanged; `gradeCeiling='高中'`; per-topic level counts; no global `all 10` assumption for `en-dialogues`; exempt assertions. 
- `tests/static-modes-e2e.mjs` — update rendered highest label `探索`; random; ordered; pair; dialogue; poem; phrase; idiom; pinyin; word-pair smoke; exempt snapshot checks. 
- `tests/requirements-regression.test.mjs`, `tests/*` relevant word-pairs / dialogue / idiom / poem / pinyin / render / audio tests — adjust only old highest-name assertions; add regression tests; don’t weaken. 
- `data/zh/idioms_grade-pool.json`, `data/zh/synonyms_grade-pool.json`, `data/zh/antonyms_grade-pool.json`, `data/zh/phrases_grade-pool.json`, `data/zh/poems_grade-pool.json`, `data/zh/word-pairs_L01.json`…`word-pairs_L10.json`, `data/zh/chars_grade-pool.json`, `data/zh/words_grade-pool.json` — verified regenerated outputs. 
- `data/zh/idioms_L*.json`, `data/zh/words_L*.json`, `data/zh/chars_L*.json`, `data/zh/*_L*.json` raw source outputs — only touch if safe pipeline requires; not exempt outputs. 
- `data/en/words_L01.json`…`words_L10.json`, `data/en/sentences_L01.json`…`sentences_L10.json`, `data/en/word-pairs_L01.json`…`word-pairs_L10.json`, `data/en/dialogues_L01.json`…`dialogues_L11.json`, `data/en/common_grade-pool.json` — verified regenerated outputs. 
- `data/manifest.json` — only per-level `anchor`,`name`,`gradeCeiling`, `count`,`sliceTo`,`totalItems`,`generatedAt`, highest `探索`, `gradeCeiling='高中'`; no `grade` rename; no scheme change; no exempt; counts change only verified no-shrink + B+ progress; no unrelated noise. 

---

## Task 1: Baseline snapshot + policy constants + no-shrink test scaffolding

**Files:**
- Create: `scripts/lib/level-regrade-data.cjs`
- Create: `scripts/lib/level-regrade.cjs`
- Create: `tests/regrade-levels.test.mjs`
- Modify: `package.json` only if test glob doesn’t pick `tests/regrade-levels.test.mjs`; currently `npm test` custom runner must verify; don’t add dependency.

**Interfaces:**
- Consumes: shipped `data/manifest.json`, `data/zh`, `data/en`, current per-level `count`, `sliceTo`, `totalItems`, item shapes.
- Produces: `EXEMPT_TOPICS`, `NON_EXEMPT_TOPICS`, `BPLUS_MINIMA`, `CURRENT_BASELINE`, `HIGHEST_NAME`, `GRADE_CEILING`, `ACCUMULATIVE_TOPICS`, `INDEPENDENT_TOPICS`, `createBaseline(repoRoot)`, `snapshot(repoRoot)`, `validateNoShrink(before, after)`, `validateExemptions(before, after, exemptIds)`, `validateCounts(manifest, minima?)`. 

- [ ] **Step 1: Write failing test**  
  Test `createBaseline` reads actual shipped 16 zh/en topics + per-level `count`; `BPLUS_MINIMA['zh-idioms'] = [50,90,120,150,180,210,240,270,290,320]`; `BPLUS_MINIMA['en-dialogues']` has 11 entries all 24; `HIGHEST_NAME='探索'`; `GRADE_CEILING='高中'`; `EXEMPT_TOPICS` contains `zh-pinyin`,`en-alphabet`,`zh-numbers`,`zh-math`,`zh-math-mul`,`zh-math-daily`,`zh-math-review`; `NON_EXEMPT_TOPICS` excludes `zh-pinyin`,`en-alphabet`,`zh-numbers`, any `zh-math*`, any `en-math*`, includes hidden `zh-synonyms`,`en-common`. `validateNoShrink` fails any per-level `count` or `sliceTo` or `totalItems` decrease; `validateExemptions` compares recursive JSON bytes/value + files for exempt.
- [ ] **Step 2: Run test to verify it fails**  
  Run: `node --test tests/regrade-levels.test.mjs`  
  Expected: FAIL `Cannot find module` / `function not defined`.
- [ ] **Step 3: Implement baseline + constants + no-shrink validator**  
  Exact `BPLUS_MINIMA` values from Global Constraints. `CURRENT_BASELINE` loaded from manifest; `createBaseline` returns `{manifest, files, counts, totals, slices, snapshotDir?}`; `snapshot(repoRoot)` copies repo `data`, `docs`, `scripts`? Copy only `data` + track `git status`; no reset. 
- [ ] **Step 4: Run test to verify it passes**  
  Run: `node --test tests/regrade-levels.test.mjs`  
  Expected: PASS.
- [ ] **Step 5: Commit**  
  `git add scripts/lib/level-regrade-data.cjs scripts/lib/level-regrade.cjs tests/regrade-levels.test.mjs package.json`  
  `git commit -m "test: add B+ level regrading baseline guards"`

## Task 2: Item identity + safe transformations + per-topic diff report

**Files:**
- Modify: `scripts/lib/level-regrade.cjs`
- Modify: `tests/regrade-levels.test.mjs`

**Interfaces:**
- Consumes Task 1; `itemKey(topicId,item)`, `moveItem`, `replaceItem`, `addVerified`, `removeNet`, `makeDiffReport`.
- Produces: `original→proposed` map; `added`, `removedNet`, `replaced`, `movedUp`, `movedDown`, `kept`, `sourceShortfall`, `unverifiedKeep`, `factualFindings`, `sourceLicenseFindings`. 

- [ ] **Step 1: Write failing test**  
  Realistic samples: `zh-chars` `{text,trad,pinyin,meaning,emoji,words}`; `zh-idioms` `{text,pinyin,meaning,emoji}`; `zh-antonyms` `{left,right,leftPinyin,rightPinyin,emoji}`; `zh-synonyms`; `zh-phrases`; `zh-poems` `{title,author,lines,pinyins,text,trad}`; `zh-word-pairs` `{text,left,right,mid,parts,partPinyins,blockedLeft,blockedRight}`; `en-word-pairs` `{text,left,right,blockedLeft,blockedRight,difficulty,zh}`; `en-dialogues` `{id,scene,text,turns}`; `en-sentences`. `itemKey` normalized per type; `reverseKey` for `synonyms` / `antonyms`; `poemKey`; `dialogueKey`. `moveItem` preserves object reference/value + all fields; `replaceItem` requires `replacementChecked`; `addVerified` requires `sourceVerified`,`licenseVerified`,`accuracyVerified`,`noDuplicate`,`noShrink`,`gradeVerified`; `removeNet` requires `reason invalid|duplicate|clearly_unsuitable`, `proven`,`replacementOrSourceChecked`,`noShrink`. Failed gate returns `source_shortfall` / `unverified_keep`, not silent change. `makeDiffReport` contains every required field. 
- [ ] **Step 2: Run test to verify it fails**  
  Run: `node --test tests/regrade-levels.test.mjs -t "item identity"`  
  Expected: FAIL.
- [ ] **Step 3: Implement pure transformations**  
  No random fill; no mutation of caller input; no `shift` without no-shrink; no source-less additions. `replaceItem(old,new)` maps `old→new`; `applyMoveUp` / `applyMoveDown`; `applyReplace`; `applyAdd`; `applyRemoveNet`. 
- [ ] **Step 4: Run test to verify it passes**  
  Run: `node --test tests/regrade-levels.test.mjs -t "item identity"`  
  Expected: PASS.
- [ ] **Step 5: Commit**  
  `git add scripts/lib/level-regrade.cjs tests/regrade-levels.test.mjs && git commit -m "feat: add safe per-level regrading transformations"`

## Task 3: Curated source loader + provenance/license gate + Q1-Q5 policy encoding

**Files:**
- Create: `scripts/lib/level-regrade-source.cjs`
- Create: `tests/regrade-levels.test.mjs` additions / `tests/regrade-source.test.mjs`
- Conditionally create `NOTICE`, `docs/CONTENT_SOURCES.md` only when verified source metadata requires it.

**Interfaces:**
- Consumes Task 2; `scripts/sources/regrade/*.json`.
- Produces: `loadVerifiedAdditions(topicId)`, `validateSource(source)`, `validateAttribution(source)`, `SOURCE_ACCEPTABLE`, `REJECTED_SOURCE`, `SPELLING_POLICY`, `Q1_SOURCE_INSUFFICIENT`, `Q4_UNVERIFIED_KEEP`, `Q5_SPELLING`.

- [ ] **Step 1: Write failing test**  
  Reject missing `source`,`sourceVersion`,`sourceUrl`,`license`,`provenance`,`attribution`,`changes`,`conditions`,`accuracyChecked`,`noDuplicate`,`gradeVerified`,`simplicityChecked`,`renderingChecked`, `licenseVerified`, `reusePermission`. Accept `public_domain`,`cc0`,`verified_repo`,`explicit_relicensable`,`cc_by_4_0_with_attribution`. Reject `unknown`,`printed_only`,`license_unknown`,`noncommercial`,`share_alike`,`commercial`,`permission_required`,`moe_scan`,`official_scan`,`cambridge`,`oxford`,`cet`,`invented`,`real_exam`, `xinhua_unverified`. Accept Xinhua **only** `xinhuaVerified=true` + all Q3 checks. Accept British variants only `separatelyTaught|meaningful|nonDuplicate|sourceVerified`; reject variant filler. Test Q1 `source_insufficient` + `source_sufficient`, Q4 `unverified_keep`, Q5 policy C+D.
- [ ] **Step 2: Run test to verify it fails**  
  Run: `node --test tests/regrade-source.test.mjs`  
  Expected: FAIL `Cannot find module`.
- [ ] **Step 3: Implement loader + validators**  
  No network. `loadVerifiedAdditions` returns `[]` + `source_shortfall` if no verified source; doesn’t invent. If source `cc_by`, require `NOTICE` + `docs/CONTENT_SOURCES.md` plan + attribution. If source `share_alike` or `noncommercial`, reject unless separate explicit approval + compliance recorded. 
- [ ] **Step 4: Run test to verify it passes**  
  Run: `node --test tests/regrade-source.test.mjs`  
  Expected: PASS.
- [ ] **Step 5: Commit**  
  `git add scripts/lib/level-regrade-source.cjs tests/regrade-source.test.mjs && git commit -m "feat: gate verified content sources and licensing"`

## Task 4: Regrade `zh-idioms`

**Files:**
- Create: `scripts/regrade-topics/zh-idioms.cjs`
- Create if verified source exists: `scripts/sources/regrade/zh-idioms.json`
- Modify if proven confirmed: `scripts/kid-idioms.cjs`
- Output: `data/zh/idioms_grade-pool.json`
- Manifest: `languages.zh.topics.idioms` only allowed fields.
- Test: `tests/regrade-content/zh-idioms.test.mjs`

**Interfaces:** Consumes current `idioms_grade-pool`, Task 1-3; Produces accumulative `items`, `sliceTo` per-level counts `[50,90,120,150,180,210,240,270,290,320]` **or** higher current-preserving source-insufficient counts + `source_shortfall`; `minRequired` accepted table. 

- [ ] **Step 1: Write failing test**  
  Baseline counts `[4,11,15,19,25,30,38,47,57,68]`; test L1 `七上八下`,`一心一意`,`三心二意`,`五颜六色` not in L1 unless simplicity proven; test hard not lost; test `丢三落四`,`粗心大意`,`小心翼翼`,`兴高采烈`,`专心致志`,`聚精会神`,`持之以恒`,`熟能生巧`,`勤学苦练`,`循序渐进`,`举一反三`,`画龙点睛`,`见义勇为`,`乐于助人`,`团结友爱`,`大惊小怪`,`迫不及待`,`一帆风顺`,`一丝不苟`,`团结友爱` correctly placed; test `粗心大意 pinyin=cū xīn dà yì` if corrected; test `望梅止渴` accurate short meaning; test `背水一战` accurate short meaning; test `七上八下`,`三心二意`,`五颜六色`,`一心一意` not filler; no duplicate + semantic; no invention; no shrink; progression; highest `探索`. 
- [ ] **Step 2: Run test to verify it fails**  
  Run: `node --test tests/regrade-content/zh-idioms.test.mjs`  
  Expected: FAIL B+ counts / L1 / factual assertions. 
- [ ] **Step 3: Implement verified regrade**  
  Only use verified idioms. Current repo `kid-idioms`, `zh_idioms_extra`, `xinhua_idiom` allowed only after Q3 checks; no source → keep verified current ordering improvements + output `source_shortfall` `neededCount=320`, `currentlyFound=<actual>`. Correct `粗心大意`, `望梅止渴`, `背水一战` only with proof. 
- [ ] **Step 4: Run test to verify it passes**  
  Run: `node --test tests/regrade-content/zh-idioms.test.mjs`  
  Expected: PASS if sources sufficient; if not PASS only when test accepts `partial_progress` + `source_shortfall`, **not** by removing hard test. 
- [ ] **Step 5: Commit**  
  `git add scripts/regrade-topics/zh-idioms.cjs tests/regrade-content/zh-idioms.test.mjs data/zh/idioms_grade-pool.json data/manifest.json scripts/kid-idioms.cjs scripts/sources/regrade/zh-idioms.json NOTICE docs/CONTENT_SOURCES.md`  
  `git commit -m "feat: regrade kid idioms by level"`

## Task 5: Regrade `zh-synonyms`

**Files:** Create `scripts/regrade-topics/zh-synonyms.cjs`; conditional verified `scripts/sources/regrade/zh-synonyms.json`; output `data/zh/synonyms_grade-pool.json`; test `tests/regrade-content/zh-synonyms.test.mjs`.  
**Interfaces:** baseline `[22,29,37,46,55,65,73,83,92,102]`; min `[50,90,120,150,180,210,240,270,290,320]`. 

- [ ] **Step 1: Write failing test**  
  Reject `大→巨`,`小→微`,`美→丽`,`吃→食`,`喝→饮`,`看→望`,`走→行`,`学→习`,`疑问→问题`,`学校→校园`,`道路→马路`,`方法→办法`,`资源→资料`,`影响→作用`,`目标→目的`,`沉重→繁重`,`方便→便捷`,`困难→艰难`,`有效→奏效`,`精彩→出色`,`黑暗→漆黑`,`聪明→机智`,`害怕→恐惧`,`讨厌→厌恶`,`快→疾`,`怕→惧`,`喜→爱`,`叫→喊`,`看→瞧`,`看→望`,`爱→喜` + `喜→爱`, `美丽→漂亮` + `漂亮→美丽`. Require matching POS + nuance + accuracy + no reverse + no semantic duplicate. Known hard L1 `巨`,`微`,`佳`,`丽`,`疾`,`惧`,`厌恶`,`恐惧`,`漆黑`,`机智`,`爱好`,`协助`,`庞大`,`迅速`,`精确`,`便捷` not in L1. L1 simplest. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/zh-synonyms.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified synonym expansion + regrading**  
  Move inaccurate pairs higher only if can correct + no shrink; replace inaccurate pairs only with verified synonyms; add verified; if insufficient output `source_shortfall`. 
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/zh-synonyms.test.mjs`; Expected PASS `all_cells_meet_B+` or honest `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/zh-synonyms.cjs data/zh/synonyms_grade-pool.json tests/regrade-content/zh-synonyms.test.mjs data/manifest.json && git commit -m "feat: expand graded synonyms"`

## Task 6: Regrade `zh-antonyms`

**Files:** Create `scripts/regrade-topics/zh-antonyms.cjs`; conditional verified `scripts/sources/regrade/zh-antonyms.json`; output `data/zh/antonyms_grade-pool.json`; test `tests/regrade-content/zh-antonyms.test.mjs`.  
**Interfaces:** baseline `[25,30,37,48,59,68,81,94,106,118]`; min `[50,90,120,150,180,210,240,270,290,320]`. 

- [ ] **Step 1: Write failing test**  
  Require true opposites, matching grade + concrete simplicity; reject `红↔绿`,`原因↔结果`,`酸↔辣`,`圆↔方`,`生↔死`,`美↔丑`,`恶`,`恶毒`,`丑`,`愚蠢`,`胆小`,`长↔短`,`短`,`矮`,`胖`,`瘦`,`高↔矮`,`高↔低`,`高↔矮`,`胖↔瘦`,`亮↔暗`,`长↔短`,`厚↔薄`,`硬↔软`,`硬`,`软`,`深↔浅`,`宽↔窄`,`宽阔↔狭窄`,`绝对↔相对`,`复杂↔简明`,`必要↔多余`,`宝贵↔普通`,`独立↔依赖`,`明显↔隐晦`,`昂贵↔便宜`,`赚↔赔`,`输↔赢`,`重↔轻`,`轻↔重`,`简单↔复杂`,`容易↔困难`,`善↔恶`,`善良↔恶毒`,`勇敢↔胆小`,`聪明↔愚蠢`,`爱↔恨`,`笑↔哭`,`来↔去`,`开↔关`,`始↔终`,`增↔减`,`加↔减`,`买↔卖`,`胜↔败`,`进↔出`,`优点↔缺点`,`支持↔反对`,`鼓励↔打击`,`采纳↔拒绝`,`确认↔否认`,`贡献↔索取`. Check reverse repeat `简单↔复杂` + `复杂↔简单`, `容易↔困难` + `困难↔容易`, `轻↔重` + `重↔轻`, `加↔减` + `减↔加`, `买↔卖` + `卖↔买`, `增加↔减少` + `减少↔增加`, `增加↔降低` + `降低↔增加`, `爱↔恨` + `恨↔爱`, `笑↔哭` + `哭↔笑`, `来↔去` + `去↔来`, `前↔后` + `后↔前`, `左↔右` + `右↔左`, `东↔西` + `西↔东`, `南↔北` + `北↔南`, `内↔外` + `外↔内`, `里↔外` + `外↔里`, `早↔晚` + `晚↔早`, `先↔后` + `后↔先`, `始↔终` + `终↔始`, `开↔关` + `关↔开`, `明↔暗` + `暗↔明`, `亮↔暗` + `暗↔亮`, `干↔湿` + `湿↔干`, `新↔旧` + `旧↔新`, `硬↔软` + `软↔硬`, `甜↔苦` + `苦↔甜`, `香↔臭` + `臭↔香`, `酸↔辣`, `圆↔方`, `红↔绿`, `黑↔白` + `白↔黑`, `红↔绿`, `高↔低` + `低↔高`, `高↔矮` + `矮↔高`, `长↔短` + `短↔长`, `胖↔瘦` + `瘦↔胖`, `温暖↔寒冷` + `寒冷↔温暖`, `深↔浅` + `浅↔深`, `宽↔窄` + `窄↔宽`, `厚↔薄` + `薄↔厚`, `强↔弱` + `弱↔强`, `勤奋↔懒惰`, `美丽↔丑陋`, `简单↔复杂`, `容易↔困难`, `轻↔重`, `成功↔失败`, `进步↔退步`, `提高↔降低`, `增加↔减少`, `扩大↔缩小`, `安全↔危险`, `保护↔破坏`, `节约↔浪费`, `快↔慢`, `上升↔下降`, `开始↔结束`, `希望↔失望`, `相信↔怀疑`, `收集↔分散`, `污染↔净化`, `城市↔乡村`, `古代↔现代`, `干↔湿`, `明亮↔黑暗`, `乐观↔悲观`, `优点↔缺点`, `优势↔劣势`, `支持↔反对`, `鼓励↔打击`, `创造↔模仿`, `采纳↔拒绝`, `确认↔否认`, `贡献↔索取`, `绝对↔相对`, `熟悉↔陌生`, `独立↔依赖`, `明显↔隐晦`. No need test impossible extras but test reverse helper. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/zh-antonyms.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified antonym expansion + relation checks + reverse/semantic dedup**  
  Harsh L1 move down; weaker L10 replace / move only if source; preserve + verified. 
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/zh-antonyms.test.mjs`; Expected PASS or `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/zh-antonyms.cjs data/zh/antonyms_grade-pool.json tests/regrade-content/zh-antonyms.test.mjs data/manifest.json && git commit -m "feat: expand graded antonyms"`

## Task 7: Regrade `zh-phrases`

**Files:** Create `scripts/regrade-topics/zh-phrases.cjs`; conditional verified `scripts/sources/regrade/zh-phrases.json`; output `data/zh/phrases_grade-pool.json`; test `tests/regrade-content/zh-phrases.test.mjs`.  
**Interfaces:** baseline `[22,43,59,73,86,99,112,125,138,151]`; min `[50,90,120,150,180,210,240,270,290,320]`. 

- [ ] **Step 1: Write failing test**  
  Fix verified `读书让我们看到更大的世界` + `读书让我们认识更大的世界` harmful duplicate only with no-shrink replacement; L1 simple; syntax + punctuation + scene + vocab + sentence + length progression; per-level `added`; no source invention; verified phrase not lost; repeated `读书`,`困难`,`失败`,`成功`,`环境`,`科技`,`教育`,`学习`,`朋友`,`梦想`,`图书馆`,`珍惜时间`,`失败`,`科技`,`教育`,`朋友`,`梦想` checked harmful only. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/zh-phrases.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified phrase expansion + progression + semantic dedup**  
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/zh-phrases.test.mjs`; Expected PASS or `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/zh-phrases.cjs data/zh/phrases_grade-pool.json tests/regrade-content/zh-phrases.test.mjs data/manifest.json && git commit -m "feat: expand graded phrases"`

## Task 8: Regrade `zh-poems`

**Files:** Create `scripts/regrade-topics/zh-poems.cjs`; conditional verified `scripts/sources/regrade/zh-poems.json`; output `data/zh/poems_grade-pool.json`; test `tests/regrade-content/zh-poems.test.mjs`.  
**Interfaces:** baseline `[8,10,12,13,14,15,16,17,18,18]`; min `[12,18,24,30,36,42,48,54,60,72]`; existing poems list `咏鹅`,`静夜思`,`春晓`,`登鹳雀楼`,`悯农`,`池上`,`画`,`风`,`赠汪伦`,`回乡偶书`,`望天门山`,`枫桥夜泊`,`望庐山瀑布`,`早发白帝城`,`江雪`,`所见`,`古朗月行（节选）`,`村居`. 

- [ ] **Step 1: Write failing test**  
  Require actual poems + author + lines + pinyin + punctuation + trad + title + no duplicate + no invention; reorder L1 so simplest actual poems first **only if** simplicity evaluated; don’t delete `咏鹅`,`静夜思`,`春晓`,`登鹳雀楼`,`悯农`,`池上`,`画`,`风`,`村居`,`所见`,`江雪`,`古朗月行（节选）`,`早发白帝城`,`望庐山瀑布`,`枫桥夜泊`,`望天门山`,`回乡偶书`,`赠汪伦`; currently L1 not proven simplified; L4/L5 L6-L8 non-monotonic checked; **currently `L10 addedCount=0`; B+72 requires verified additions; output `source_shortfall` if no verified sourced poems.** Don’t invent simple poems. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/zh-poems.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified poem reorder + conditional expansion + source-shortfall**  
  Partial no-shrink reorder + corrections allowed; B+72 only if verified sources. 
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/zh-poems.test.mjs`; Expected `partial_progress` + `source_shortfall` accepted. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/zh-poems.cjs data/zh/poems_grade-pool.json tests/regrade-content/zh-poems.test.mjs data/manifest.json && git commit -m "feat: regrade poems and report source shortfall"`

## Task 9: Regrade `zh-word-pairs`

**Files:** `scripts/regrade-topics/zh-word-pairs.cjs`; output `data/zh/word-pairs_L01.json`…`L10`; test `tests/regrade-content/zh-word-pairs.test.mjs`.  
**Interfaces:** per-level baseline `[48,48,48,48,37,48,48,48,47,47]`; min `[60,60,60,60,60,60,60,60,60,60]`. 

- [ ] **Step 1: Write failing test**  
  Per-level min; no shrink; fill **L1 +12; L2 +12; L3 +12; L4 +12; L5 +23; L6 +12; L7 +12; L8 +12; L9 +13; L10 +13**; L1 simplest; move known misplaced easy/hard (`我们`,`他们`,`没有`,`中国`,`可以`,`问题`,`工作`,`这个`,`生活`,`这样`,`已经`,`这些`,`一些`,`起来`,`什么`,`社会`,`关系`,`第一`,`因为`,`开始`,`许多`,`时间`,`人们`,`国家`,`思想`,`一定`,`如果`,`同时`,`需要`,`重要`,`为了`,`就是`,`人民`,`认为`,`成为`,`北京`,`方面`,`情况`,`而且`,`这里`,`但是`,`可能`,`发生`, `自行车`,`公交车`,`出租车`,`披萨`,`热狗`,`炸鸡`,`寿司`,`拉面`,`精灵`,`仙女`,`科幻`,`历史`,`哲学`,`文学`,`艺术`,`音乐`,`舞蹈`,`美术`,`戏剧`,`电影`,`电视`,`广播`,`报纸`,`杂志`,`图书`,`信件`,`包裹`,`快递`,`邮局`,`银行`,`医院`,`药店`,`超市`,`商店`,`饭店`,`酒店`,`宾馆`,`公园`,`学校`,`博物馆`,`图书馆`,`体育馆`,`动物园`,`火车站`,`飞机场`,`车站`,`地铁`,`出租车`,`自行车`,`摩托车`,`卡车`,`空间站`,`计算机`,`联合国`,`国务院`,`大学生`,`老百姓`,`负责人`,`生产力`,`委员会`,`现代化`,`共产党`,`办公室`,`进一步`,`为什么`,`实际上`,`西红柿`,`萤火虫`,`摄影师`,`舞蹈家`,`服务员`,`变色龙`,`猫头鹰`,`长颈鹿`,`啄木鸟`,`奶制品`,`豆制品`,`调味品`,`巧克力`,`冰淇淋`,`三明治`,`寿喜烧`); don’t require invented. 
  Verify `parts`,`partPinyins`,`mid`,`midPinyin`,`left`,`right`,`leftPinyin`,`rightPinyin`,`blockedLeft`,`blockedRight`,`blockedParts`,`meaning`,`pinyin`,`emoji`,`text`; no ambiguous; no duplicate; blocked recompute. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/zh-word-pairs.test.mjs`; Expected FAIL counts / placement. 
- [ ] **Step 3: Implement curated relevel + verified fill + blocked regeneration + `mid` verification**  
  Re-run `gen-word-pairs.cjs` output in temp **only if** blocked recompute can preserve no shrink + no clobber curated per-level; otherwise update blocked in pure pipeline. 
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/zh-word-pairs.test.mjs`; Expected PASS or `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/zh-word-pairs.cjs data/zh/word-pairs_L*.json tests/regrade-content/zh-word-pairs.test.mjs data/manifest.json && git commit -m "feat: rebalance word-pair levels"`

## Task 10: Regrade `zh-chars`

**Files:** `scripts/regrade-topics/zh-chars.cjs`; output `data/zh/chars_grade-pool.json`; test `tests/regrade-content/zh-chars.test.mjs`.  
**Interfaces:** accumulative baseline `[154,554,954,1154,1354,1554,1754,2200,3000,3488]`; preserve total 3488 + verified additions. 

- [ ] **Step 1: Write failing test**  
  Snapshot every char + `trad`,`pinyin`,`meaning`,`emoji`,`words`; test no shrink; test known inversions `的`,`了`,`地`,`得`,`着`,`过`,`吗`,`呢`,`吧`,`啊`,`呀`,`个`,`从`,`什`,`么`,`国`,`金`,`银`,`铜`,`铁`,`请`,`让`,`短`,`矮`,`胖`,`瘦`,`颜`,`色`,`意`,`聪`,`明`,`漆`,`鳄`,`鹅`,`曲`,`项`,`毛`,`浮`,`掌`,`拨`,`清`,`波`,`禾`,`汗`,`粒`,`辛`,`苦`,`雀`,`穷`,`千`,`里`,`目`,`层`,`楼`,`锄`,`汗`,`土`,`盘`,`餐`,`辛`,`苦`,`鹳`,`锄`,`禾` correctly placed **where verified**; test components of L1 `咏鹅`,`五颜六色`,`登鹳雀楼`,`悯农`,`池上`,`画`,`风`,`静夜思`,`春晓`, etc; test `L1` no too-hard; test hard items `move-up`, simple items `move-down`; test `common3500` missing `俄 噩 恶 愕 扼 蛾 讹 遏 阿 额 饿 鳄 鹅` recovered **if verified**; test `鹅` perhaps added; test `漆`,`黑`,`恐惧`,`厌恶`,`机智`,`巨`,`微`,`疾`,`惧` references correct; test `render` + speech `words`. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/zh-chars.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified regrading + replacement + reordering + optional verified additions**  
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/zh-chars.test.mjs`; Expected PASS / `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/zh-chars.cjs data/zh/chars_grade-pool.json tests/regrade-content/zh-chars.test.mjs data/manifest.json && git commit -m "feat: regrade Chinese character levels"`

## Task 11: Regrade `zh-words`

**Files:** `scripts/regrade-topics/zh-words.cjs`; output `data/zh/words_grade-pool.json`; test `tests/regrade-content/zh-words.test.mjs`.  
**Interfaces:** accumulative baseline `[204,408,580,744,925,1102,1256,1399,1514,1605]`; preserve + verified. 

- [ ] **Step 1: Write failing test**  
  No shrink; preserve `text`,`pinyin`,`meaning`,`emoji`; verified corrections / filling only; L1 rejects known too-hard items from Task 12 audit unless simplicity proven; L1 accepts concrete high-frequency kindergarten words; reorder known misplaced items (`的`,`了`,`地`,`得`,`着`,`过`,`吗`,`个`,`国`,`聪明`,`长`,`短`,`矮`,`胖`,`瘦`,`金`,`银`,`铜`,`铁`,`请`,`让`, `社会`,`国家`,`经济`,`发展`,`教育`,`科技`,`文化`,`政治`,`历史`,`美国`,`北京`,`中国`, `图书馆`,`博物馆`,`动物园`,`大学生`,`老百姓`,`计算机`,`联合国`,`空间站`,`公交车`,`出租车`,`自行车`,`火车站`,`飞机场`,`摄影师`,`舞蹈家`,`服务员`) appropriately; test progression `maxCharLevel`, source rank, POS, scene, length, meaning; highest verified `伦理`,`审美`,`视角`,`维度`,`语境`,`修辞`,`论证`,`批判`,`反思`,`原理`,`假设`,`验证`,`证据`,`构建`,`审视`,`辨证`,`文体`,`严谨`,`勤奋`,`策略` **only if verified**; no invention. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/zh-words.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified regrade + replacement + pinyin / meaning check + high school additions**  
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/zh-words.test.mjs`; Expected PASS / `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/zh-words.cjs data/zh/words_grade-pool.json tests/regrade-content/zh-words.test.mjs data/manifest.json && git commit -m "feat: regrade Chinese words"`

## Task 12: Regrade `en-words`

**Files:** `scripts/regrade-topics/en-words.cjs`; output `data/en/words_L01.json`…`L10`; test `tests/regrade-content/en-words.test.mjs`.  
**Interfaces:** per-level baseline `[36,36,36,36,91,88,89,84,94,131]`. 

- [ ] **Step 1: Write failing test**  
  No shrink; per-level; preserve `zh`,`emoji`; **L1** replace known too-hard items (`banana`,`grape`,`peach`,`lemon`,`orange`,`pink`,`mom`,`dad`,`mouse`,`tiger`,`giraffe`,`panda`, …) only with verified simpler real words; fill known absent simple kindergarten words (`hello`,`please`,`thank`,`sorry`,`name`,`age`,`color`,`number`,`say`,`go`,`come`,`want`,`love`,`like`,`see`,`know`,`time`,`school`,`play`,`walk`,`read`,`write`,`eat`,`drink`,`sleep`,`family`,`friend`,`book`,`pen`,`room`,`window`,`door`,`table`,`chair`,`light`,`night`,`day`,`hot`,`cold`,`big`,`small`,`good`,`bad`,`happy`,`sad`,`kind`,`nice`,`safe`,`quiet`,`clean`,`open`,`close`,`start`,`stop`,`wait`,`ask`,`answer`,`draw`,`sing`,`dance`,`run`,`jump`,`swim`,`sit`,`stand`,`give`,`help`,`use`,`call`,`talk`,`listen`,`learn`,`teach`,`work`,`home`); grade relevel known **L8 six plurals** (`aspect/aspects`,`factor/factors`,`reason/reasons`,`result/results`,`standard/standards`,`value/values`), shrunken L8, **L4→L5 +55**, **L5→L6 -3**, **L7→L8 -5**, L9/L10 etc; progression + average checks. 
  Spelling policy C + D tested individually where touched; verified `hotdog`→`hot dog`, `icecream`→`ice cream`, `favorite/favourite`, `traveling/travelling`, `color/colour`, `center/centre`, `realize/realise`, `program/programme`, `criticise/criticize`, `theatre/theater`, `neighbourhood/neighborhood`, `aeroplane/airplane`, `windscreen/windshield`, `fireman/firefighter`, `firetruck/fire engine`, `earphone/headphone`, `mom/dad`, `mother/father`, `grandma/grandpa`, `grandmother/grandfather`, `sunlight/sunshine`, `moonlight/moonbeam`, `telephone`,`television`,`microscope`,`smartphone`,`water fountain`, `hot dog`,`ice cream`; preserve verified British. 
  **Highest:** verified `pragmatic`,`empirical`,`scrutinize`,`substantiate`,`disseminate`,`exacerbate`,`mitigate`,`nuance`,`intricate`,`salient`,`tacit`,`ubiquitous`,`ameliorate`,`obfuscate`,`epistemology`,`juxtaposition`,`sycophant`,`ostensible`,`conundrum`,`recalcitrant`,`albeit`,`hitherto`,`notwithstanding`,`predominantly`, plus long abstract reading/writing + high-school-common; currently audit says source highest `G9`, not `高中`; output `source_shortfall` if unverified. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/en-words.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified relevel + replacement + spelling-policy checks + top verified high-school content**  
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/en-words.test.mjs`; Expected PASS / `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/en-words.cjs data/en/words_L*.json tests/regrade-content/en-words.test.mjs data/manifest.json && git commit -m "feat: regrade English words"`

## Task 13: Regrade `en-sentences`

**Files:** `scripts/regrade-topics/en-sentences.cjs`; output `data/en/sentences_L01.json`…`L10`; test `tests/regrade-content/en-sentences.test.mjs`.  
**Interfaces:** per-level baseline `[16,16,16,12,32,32,32,32,32,32]`; min `[24,24,24,24,32,32,32,32,32,32]`. 

- [ ] **Step 1: Write failing test**  
  Fill **L1-3 +8; L4 +12; L1-4 min24; L5+ min32**; no shrink; no exact / near duplicates; `L1 true simplest`; `L4 fill`; `L5 preserve + add`; test `favorite/favourite`, `traveling/travelling`, `mom/dad`, `hotdog`, `icecream`, `criticise`, `neighbourhood`, `theatre`, `windscreen`, `aeroplane`, `color`, `colour`, `center`, `centre`, `realize`, `realise`, `program`, `programme`, `fireman`, `firefighter`, `firetruck`, `fire engine`, `earphone`, `headphone`, `telephone`, `television`, `microscope`, `smartphone`, `water fountain`, `hotdog`, `hot dog`, `icecream`, `ice cream`, `sunlight`, `sunshine`, `moonlight`, `moonbeam`; test known currently used clusters `If it rains`, `She wants to be a doctor`, `I think`, `He was late`, `It is said`, `The more`, `If everyone`, `It was not until`, `Only`, `No matter`, `Whatever`, `As far as`, `What impressed`, `We ought`, `Had I known`, `Only then`, `Not until`, `Compared with`, `The scientist`, `The government`, `The film`, `The experience`, `The tradition`, `It is essential`, `It is widely believed`, `I am looking forward`, `I hope`, `I used`; test sentence length + complexity + grammar + vocabulary progression; test `zh` + `emoji` preserved; test highest source shortfall for high-school vocabulary if not verified. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/en-sentences.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified sentence expansion + reorder + spelling + near-duplicate checks + progression**  
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/en-sentences.test.mjs`; Expected PASS / `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/en-sentences.cjs data/en/sentences_L*.json tests/regrade-content/en-sentences.test.mjs data/manifest.json && git commit -m "feat: regrade English sentences"`

## Task 14: Regrade `en-word-pairs`

**Files:** `scripts/regrade-topics/en-word-pairs.cjs`; output `data/en/word-pairs_L01.json`…`L10`; test `tests/regrade-content/en-word-pairs.test.mjs`.  
**Interfaces:** per-level baseline `[14,14,14,14,14,14,14,14,14,12]`; min `[24,24,24,24,24,24,24,24,24,24]`. 

- [ ] **Step 1: Write failing test**  
  Fill **L1-9 +10; L10 +12**; no shrink; reorder `difficulty`; **L1** replace known too-complex `hotdog`,`sunset`,`anthill`,`bedroom`,`beehive`,`cupcake`,`pancake`,`popcorn`,`seafood`,`sea lion`,`seaweed`,`sunrise`,`firefly`,`ladybug`, …; test verified `hotdog`/`hot dog`,`icecream`/`ice cream`, `sunlight/sunshine`,`moonlight/moonbeam`,`earphone/headphone`,`firetruck`/`fire engine`,`fireman`/`firefighter`,`windscreen`/`windshield`,`aeroplane`/`airplane`,`color/colour`,`center/centre`,`realize/realise`,`program/programme`,`mom/dad`,`mother/father`,`telephone`,`television`,`microscope`,`smartphone`,`water fountain`, known audit pairs; verify `left`,`right`,`text`,`zh`,`emoji`,`blockedLeft`,`blockedRight`,`difficulty`; test `splitEnglishChunks`, `EN_COMPOUND_CUTS`, `Goodbye→Good|bye`; no ambiguous. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/en-word-pairs.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified compound expansion + reorder + blocked recompute + spelling checks + no duplicate**  
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/en-word-pairs.test.mjs`; Expected PASS / `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/en-word-pairs.cjs data/en/word-pairs_L*.json tests/regrade-content/en-word-pairs.test.mjs data/manifest.json && git commit -m "feat: rebalance English word pairs"`

## Task 15: Regrade `en-dialogues`

**Files:** `scripts/regrade-topics/en-dialogues.cjs`; output `data/en/dialogues_L01.json`…`L11`; test `tests/regrade-content/en-dialogues.test.mjs`.  
**Interfaces:** per-level baseline `[20,20,10,10,7,7,6,5,5,5,4]`; min `[24,24,24,24,24,24,24,24,24,24,24]`. 

- [ ] **Step 1: Write failing test**  
  Fill L1 +4; L2 +4; L3/L4 +14; L5/L6 +17; L7 +18; L8-L10 +19; L11 +20; no shrink; per-level `count` min; preserve `totalLevels=11`; no extra L12; L1 simple; progression `scene complexity`, `turns`, `total words`, `per-turn` safe; `turns` A/B alternating + even; `scene==text`; `id`,`scene`,`emoji`,`level`,`zh`,`speaker`,`text`,`turns`; correct B among generated 3/4/5; test `choiceDifficulty` uses `lv.level`; test known scene repeats `睡前道晚安`,`今天天气`,`看医生`,`问路去图书馆`,`问路去博物馆`,`讨论电影`,`周末运动`,`暑假计划`,`暑假经历`,`学校音乐会`,`周末安排`,`周末活动`,`生日聚会`,`打电话邀请`,`约定时间`,`约定去动物园`,`邀请看电影`,`讨论爱好`,`讨论手机`,`学习压力`,`学习建议`,`学习压力`,`职业规划`,`未来梦想`,`高中生活`,`城市与乡村`,`科技与学习`,`城市与乡村`,`科技与学习`,`职业规划`,`高中生活`,`科技与学习`,`城市与乡村`,`职业规划`; verified-scene repeat allowed only if separate scene intent + content + no duplicate. Test highest scene `高中生活`,`城市与乡村`,`科技与学习`,`职业规划` preserved + verified new scenes; test `gradeCeiling`. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/en-dialogues.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified scene expansion + progression + dialogue correctness + no duplicate + reorder**  
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/en-dialogues.test.mjs`; Expected PASS / `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/en-dialogues.cjs data/en/dialogues_L*.json tests/regrade-content/en-dialogues.test.mjs data/manifest.json && git commit -m "feat: expand English dialogue levels"`

## Task 16: Regrade `en-common`

**Files:** `scripts/regrade-topics/en-common.cjs`; output `data/en/common_grade-pool.json`; test `tests/regrade-content/en-common.test.mjs`.  
**Interfaces:** accumulative baseline `[36,64,93,123,153,183,208,229,251,275]`. 

- [ ] **Step 1: Write failing test**  
  No shrink; preserve all original `zero`,`one`,`two`,`three`,`four`,`five`,`six`,`seven`,`eight`,`nine`,`ten`,`eleven`,`twelve`, weekdays, months, `day`,`week`,`month`,`year`, colors, shapes, arithmetic, school, money, weather, ordinals, directions, measures, schedule items; verified additions; correct mislabels only with no-shrink; test `label='数字·星期·月份'` currently vs actual scope finding but no incidental rename unless approved; progression + per-level + highest + no duplicates. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-content/en-common.test.mjs`; Expected FAIL. 
- [ ] **Step 3: Implement verified `en-common` regrade + additions + no-shrink + checks**  
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-content/en-common.test.mjs`; Expected PASS / `partial_progress`. 
- [ ] **Step 5: Commit** `git add scripts/regrade-topics/en-common.cjs data/en/common_grade-pool.json tests/regrade-content/en-common.test.mjs data/manifest.json && git commit -m "feat: regrade common English words"`

## Task 17: Highest-level “探索” + `gradeCeiling` + rendered test + snapshot updates

**Files:** Modify `scripts/regrade-levels.cjs`, `data/manifest.json`, `tests/unit.test.mjs`, `tests/static-modes-e2e.mjs`, relevant `tests/*`.  

- [ ] **Step 1: Write failing test**  
  For every `NON_EXEMPT_TOPICS`, highest `anchor='探索'`; `name='探索'`; `anchor=name`; `name` + `anchor` both changed; `grade` equals baseline highest `grade`; `gradeCeiling='高中'`; `level`,`file`,`levelId`,`totalLevels`,`random`,`count`,`sliceTo`,`totalItems`,`playMode`,`mode`,`pairMode`,`caseMode` unchanged except counts increases permitted; rendered picker last non-random option `label='探索'`; highest `levelName='探索'`; random label `🎲 随机`; exempt last name unchanged; no `anchor/name='高中'`. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-levels.test.mjs -t "探索"`; Expected FAIL. 
- [ ] **Step 3: Rename highest + add `gradeCeiling` + update only obsolete assertions**  
  Apply `anchor`,`name`,`gradeCeiling`; don’t rename `grade`. Preserve `render` + `levels`; `highestLevelNumber = levels.length - (hasRandom? ...)` not relevant. 
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-levels.test.mjs -t "探索"` + `npm run e2e`; Expected PASS. 
- [ ] **Step 5: Commit** `git add scripts/regrade-levels.cjs data/manifest.json tests && git commit -m "feat: rename highest levels to Explore"`

## Task 18: Safe regeneration + exemption byte-identical + workspace diff + source-inventory

**Files:** `scripts/regrade-levels.cjs`, `tests/regrade-levels.test.mjs`, `docs/superpowers/reports/...`.  

- [ ] **Step 1: Write failing test**  
  `regradeAll({dryRun:true})` snapshots `data`, exempt files, `scripts/sources`, relevant user-changed files; runs; verifies exempt `zh-pinyin`,`en-alphabet`,`zh-numbers`,`zh-math*`,`math`,`zh-pinyin`,`en-alphabet`,`zh-numbers`,`zh-math-mul`,`zh-math`,`zh-math-daily`,`zh-math-review`, `data/zh/pinyin_L*`, `data/zh/numbers_L*`, `data/en/alphabet_L*`, `data/*/*word-pairs*` no accidental `en-word-pairs` exemption! Only exempt explicit ids; verifies no `dist`, assets, audio, exempt, unrelated generated diffs; verifies `git status`, `git diff`, `git diff --cached` initial user changes preserved; verifies no internet; verifies only allowed `zh` + `en` files. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-levels.test.mjs -t "safe regeneration"`; Expected FAIL. 
- [ ] **Step 3: Implement temp baseline + `restoreExempt` + `assertOnlyAllowedDiffs` + `git diff` guard**  
- [ ] **Step 4: Run test to verify it passes** Run `node --test tests/regrade-levels.test.mjs -t "safe regeneration"`; Expected PASS. 
- [ ] **Step 5: Commit** `git add scripts/regrade-levels.cjs tests/regrade-levels.test.mjs && git commit -m "test: guard exemptions and generated diff scope"`

## Task 19: Complete per-level report + source shortfall + verification + attribution

**Files:** `scripts/regrade-levels.cjs`, generated `docs/superpowers/reports/2026-12-11-magicclick-bplus-level-regrading-report.md`, conditional `NOTICE`, conditional `docs/CONTENT_SOURCES.md`, `docs/superpowers/specs/...`.  

- [ ] **Step 1: Write failing test**  
  Report contains every non-exempt topic every level; `oldCount`,`newCount`,`minRequired`,`currentBaseline`,`finalCount`,`totalBefore`,`totalAfter`; `addedItems`,`removedNet`,`replaced`,`movedUp`,`movedDown`,`kept`,`sourceShortfall`,`unverifiedKeep`,`l1Findings`,`progressionFindings`,`highestFindings`,`factualFindings`,`sourceLicenseFindings`,`status`; no `source_shortfall` hidden; no unreported shrink; no `all_cells_meet_B+` unless every check + cell passes; `partial_progress` otherwise. Known current findings `粗心大意`,`望梅止渴`,`背水一战`,`七上八下`,`五颜六色`,`一心一意`,`三心二意`,`大→巨`,`小→微`,`美↔丑`,`生↔死`,`聪明↔愚蠢`,`红↔绿`,`原因↔结果`,`酸↔辣`,`圆↔方`, `zh-poems L10 no add`, `zh-word-pairs L5`, `en-dialogues`, `en-word-pairs`, `en-sentences`, `en-words`, `en-common`, `zh-*`, `en-*`, `Xinhua`, `license`, `source`, `L1`, `progression`, `highest`. Exemptions verified. 
- [ ] **Step 2: Run test to verify it fails** Run `node --test tests/regrade-levels.test.mjs -t "report"`; Expected FAIL. 
- [ ] **Step 3: Implement report generation + attribution artifacts only for actual verified incoming source**  
- [ ] **Step 4: Run full verification**  
  Run: `npm run check && npm test && npm run typecheck && npm run test:requirements && npm run e2e && npm run verify`  
  Expected: PASS for `all_cells_meet_B+`; or PASS only repo invariants + honest `partial_progress` + `source_shortfall`, **not** B+ passed. 
- [ ] **Step 5: Commit** `git add docs/superpowers/reports NOTICE docs/CONTENT_SOURCES.md docs/superpowers/specs data scripts tests && git commit -m "docs: report B+ level regrading coverage"`

---

## Required test mapping for Review Focus

| Review Focus | Owning test | Required assertion |
|---|---|---|
| Source insufficiency | Tasks 1, 3, 4–16, 19 | `source_sufficient=false` ships verified no-shrink `partial_progress`, keeps `minRequired`, outputs `source_shortfall`; no pad; no shrink; unrelated cells proceed. |
| `unverified_keep` | Tasks 2, 3, 10–16, 19 | accuracy/provenance/license/grade/source verification failure preserves item + level + fields; no reorder/delete/replace; finding recorded; confirmed disproof + verified replacement + no-duplicate + no-shrink can change. |
| Duplicate + accumulative remap | Tasks 2, 4–16 | exact + reverse + semantic + harmful type-specific; accumulative `original→proposed`, `sliceTo`, `totalItems`, `added`, `removedNet`, `replaced`, `movedUp`, `movedDown`, `kept`; random union. |
| L1 + progression + highest + exemptions | Tasks 4–17 | known hard L1; known inversions; move-up/move-down; no hard loss; highest `探索`; `grade`; `gradeCeiling`; exempt byte-identical; highest verified-only sample. |
| Source/license + field preservation + workspace | Tasks 3, 10–16, 18, 19 | source/license rejection; attribution; pinyin/trad/meaning/zh/emoji/render/speech/parts/pinyin/turns/lines preservation; user changes; no unrelated diff. |

## Self-review checklist

- [x] Spec coverage: B+; no shrinking; per-level minima; L1; progression; highest `探索`; `gradeCeiling='高中'`; scope; exemptions; no math; `zh-pinyin` / `en-alphabet` / `zh-numbers`; number/alphabet/multiplication; `zh-math*`; safe repo regeneration; no invention; verified source; source shortfall; `unverified_keep`; Q1 partial; Q2 licensing; Q3 Xinhua; Q4 unverified existing; Q5 spelling; full diff report; verification; user changes. 
- [x] Concrete files, functions, types, test names, exact values, commands, outputs; no TBD / “add validation” / “handle edge cases”. 
- [x] Bite-sized checkable steps; per-topic independently testable outputs; shared infrastructure first. 
- [x] No implementation performed. 

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-11-magicclick-bplus-level-regrading.md`. Please review the plan. Does it capture what you want, and which approach should we use?

- **Subagent-driven** - A fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough; costs a fresh context per task and per review. **Recommended** because 19 tasks share strict no-shrink, source, type-specific, exemption, and generated-output constraints; a mistaken early identity / schema / source gate would otherwise contaminate every later topic. 
- **Native** - I implement every task myself in this session, then one fresh reviewer checks the whole branch. Cheapest and fastest; no independent review until the end. 

No execution method was already supplied. Choose **Subagent-driven** or **Native**; then implementation can begin.  
Before actual content changes, run `git status`, `git diff`, `git diff --cached`; preserve pre-existing workspace changes; don’t touch exempt or unrelated files; don’t claim B+ if `source_shortfall` / `unverified_keep` remains.
