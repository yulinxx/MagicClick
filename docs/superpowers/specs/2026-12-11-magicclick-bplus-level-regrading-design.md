# MagicClick B+ per-level content regrading design

Date: 2026-12-11  
Repo: `/Users/ms/Documents/MagicClick`  
Status: approved design; no product/data changes; no implementation; user selected **B+**, accepted **Round 4 per-level minima**, and accepted builder-check recommendations **Q1–Q5**.

## 1. Intent & why

Re-review every non-exempt Chinese + English MagicClick topic per level.

Requirements:
- L1 targets kindergarten / pre-first-grade (一年级以下); simplest real version; not too complex; concrete, high-frequency, visible/speakable, short; no L1 cancellation.
- Progression: difficulty, vocabulary, concrete→abstract, length, grammar/reading load increase grade by grade; no too-hard early items; no easy items stuck high; no shrunken per-level vocabulary; per-level minima; no total shrinking.
- Preserve all existing valid content; hard items move up / simpler replacements / recovered from higher levels; replace inappropriate; only net-delete invalid, duplicate, clearly unsuitable items after no-shrink replacement/source verification.
- Highest level renamed **探索**, not **高中**. `anchor + name='探索'`; `level`, `file`, `levelId`, `random`, `grade` unchanged; `gradeCeiling='高中'`; retain existing + add verified high-school-common longer abstract reading/writing words and expressions; highest content may be junior-high-3 through high-school; not require every item high-school.
- B+ numeric minima are **MagicClick internal targets**, not claims of official curriculum quotas.

## 2. Scope

Only `zh` + `en`; not math.

Include hiddenInMenu. Include random-preservation checks but don't change random invariants.

Non-exempt Chinese:
- `zh-chars`
- `zh-words`
- `zh-antonyms`
- `zh-synonyms`
- `zh-idioms`
- `zh-phrases`
- `zh-poems`
- `zh-word-pairs`

Non-exempt English:
- `en-words`
- `en-sentences`
- `en-word-pairs`
- `en-dialogues`
- `en-common`

Levels:
- Keep actual per-topic levels; don't force all 10.
- `en-dialogues`: **11 + random**; highest = L11; already `grade='高中'`; rename `anchor + name` only.
- All other 10-level topics: highest = L10.
- Keep random `🎲`; random `id-lv0-random`.
- Keep `zh-pinyin`, `en-alphabet`, `zh-numbers`; don't change content / counts / order / metadata / generation.
- Don't change anything for `zh-math`, `zh-math-mul`, `zh-math-daily`, `zh-math-review`, or any other math.
- **No changes at all** for `zh-pinyin`; `en-alphabet`; `zh-numbers`; number / digit / letter / multiplication-table levels; 九九乘法表; all numeric / alphabetic level schemes; no repairs, even independently observed label or content issues.
- No changes at all for exempt topics in diffs/tests/regeneration; verify byte-identical.

## 3. Non-goals / anti-goals

- No mechanic / UI / scoring / animation / speech / rendering / grading changes; no level additions/removals; no rename `grade`; no `name` only rename if `anchor` also matters; no `levelId` rename.
- No inventing words, meanings, pinyin, examples, idioms, poems, dialogues, synonyms/antonyms, sentences, sources, licenses, grade placements; no unsupported “official” claims.
- No shrinking any topic any level; no empty filler; no duplicate filler; no padding; no unsupported internet; no real-exam questions; no unverified external commercial lists; no CET-4/6 / Oxford / Cambridge / MOE-scan additions; no **unverified** Xinhua additions; no audio regeneration.
- No source-insufficient shortcuts; output **source shortfall** rather than silently failing or inventing. Source insufficiency permits **partial verified progress**, not shrinking, padding, or a claim that B+ was achieved.
- No unrequested docs/report changes to repo; temporary diff report okay.
- No broad `npm run data` + `npm run grades` on dirty repo; no clobber existing user changes; no rewriting unrelated generated files; no format entire repo.

## 4. Current repo facts & constraints

### 4.1 Actual architecture

- Vite + TypeScript + native DOM.
- `data/manifest.json`: `manifest-v1`, v2; 16 zh/en topics; shipped 144 topic-levels pre-review; no math in manifest; no `frequency` fields.
- Data generated offline by `scripts/generate-data.cjs`; `scripts/grade-levels.cjs`; `gen-word-pairs.cjs`; `gen-dialogues.cjs`; `gen-pinyin-words.cjs`; `generate-char-words.cjs`. Vite build only copies.
- Shared grades K→初三 + random; per-topic natural schemes.
- `normalOptions` uses `anchor || name`, not `grade`, for user-facing picker; `render` prints `anchor`. Both `anchor` + `name` change; `grade` preserved.
- `rebuildFromManifest` includes zh + en only; math separate.
- `render` `modes`: ordered `zh-words`, `zh-idioms`, `zh-phrases`, `zh-poems`, `en-sentences`, `zh-chars`, `zh-pinyin`, `zh-numbers`, `en-alphabet`, `en-words`, `en-common`, etc. Content validity must respect actual play modes, including `match`, `pair-word`, `dialogue`, `static-order`, `build`, `find`.

### 4.2 Cumulative vs independent

**Cumulative `sliceTo` topics** (`zh` + `en`):
- `zh-chars`, `zh-words`, `zh-antonyms`, `zh-synonyms`, `zh-idioms`, `zh-phrases`, `zh-poems`
- `en-common`
- Shared `*_grade-pool.json`; `count=sliceTo`; `sliceTo` monotonic; `sliceTo` L10/L11 `=totalItems` for highest accumulative; added slice `[prevSliceTo:sliceTo]`; runtime returns `items.slice(0,sliceTo)`.
- Per-level `count` / `sliceTo` cannot shrink; total cannot shrink.
- Reordering `items` affects which items are added at which level; preserve original→proposed map.

**Independent per-level topics:**
- `zh-word-pairs`
- `en-words`, `en-sentences`, `en-word-pairs`, `en-dialogues`
- plus exempt `zh-pinyin`, `zh-numbers`, `en-alphabet`.
- Per-level `count` cannot shrink; cross-level no repeat (for dialogue compare scene + content; for poems compare title + lines; for pair-word compare full word / parts + relation keys; don't rely only `check-data` `text|left|right` key).
- Highest independent-level content need not contain lower-level content; accumulative highest does.

### 4.3 Current per-level baselines

Current counts must be snapshotted before editing. Round 4 baseline counts include:

| Topic | Current per-level `count` / `sliceTo` |
|---|---|
| `zh-idioms` | 4,11,15,19,25,30,38,47,57,68 |
| `zh-synonyms` | 22,29,37,46,55,65,73,83,92,102 |
| `zh-antonyms` | 25,30,37,48,59,68,81,94,106,118 |
| `zh-phrases` | 22,43,59,73,86,99,112,125,138,151 |
| `zh-poems` | 8,10,12,13,14,15,16,17,18,18 |
| `zh-word-pairs` | 48,48,48,48,37,48,48,48,47,47 |
| `zh-chars` | 154,554,954,1154,1354,1554,1754,2200,3000,3488 |
| `zh-words` | 204,408,580,744,925,1102,1256,1399,1514,1605 |
| `en-words` | 36,36,36,36,91,88,89,84,94,131 |
| `en-sentences` | 16,16,16,12,32,32,32,32,32,32 |
| `en-word-pairs` | 14,14,14,14,14,14,14,14,14,12 |
| `en-dialogues` | 20,20,10,10,7,7,6,5,5,5,4 |
| `en-common` | 36,64,93,123,153,183,208,229,251,275 |

### 4.4 Confirmed current problems (audit evidence)

**Global:** no per-item `frequency`; `check-data` checks counts / duplicates / `*` but not real pinyin accuracy, meaning accuracy, lexical simplicity, grade ordering, source license; existing generated pools need regrading not cosmetic checks. Level1 `幼儿园`, not literally `一年级以下`; current content mixed.

**`zh-chars`:** L1 has abstract / later / proper items and some not-simplest letters; source-frequency + stroke checks aren't pedagogical. Confirmed inversions: `的` L9; `了` L2; `地` L1 while `的` L9 / `得`; `着` L9; `过` L8; `吗`,`呢`,`吧`,`啊`,`呀` L3; `个`,`从`,`什` L2; `国` L4; `金`,`银`,`铜`,`铁` L8; `请`,`认`,`着`,`过`? `认` needs verify; verified `让` L9; `短`,`矮`,`胖`,`瘦` L9; `聪明` in `zh-words` L10; `颜`,`色`,`意` misplaced relative idioms. `鹅` absent emitted `zh-chars` though `咏鹅`. No guarantee each child knows an L1 item; placement inversions are concrete. Common3500 coverage: `3487/3500` + `萃`; `13` missing `俄 噩 恶 愕 扼 蛾 讹 遏 阿 额 饿 鳄 鹅`.  
**`zh-words`:** progression non-monotonic; added counts shrink `204,204,172,164,181,177,154,143,115,91` while accumulated counts rise; `meaning`,`emoji` incomplete; misplaced content; highest `G9`, not `高中`.  
**`zh-antonyms`:** harsh / advanced L1 `美↔丑 爱↔恨 生↔死 长↔短 聪明↔愚蠢 勇敢↔胆小 善↔恶 善良↔恶毒 高↔矮 胖↔瘦...`; hard components often later; reverse repeats `简单↔复杂`, `容易↔困难`, `轻↔重`; relation accuracy `红↔绿`, `原因↔结果`, `酸↔辣`, `圆↔方`, `生↔死`, `美↔丑`, etc. Total 118.  
**`zh-synonyms`:** hard / non-strict L1 `大→巨 小→微 美→丽 黑暗→漆黑 聪明→机智 观察→查看 害怕→恐惧 讨厌→厌恶 快→疾 吃→食 喝→饮...`; `爱→喜` + `喜→爱`; `美丽→漂亮` + `漂亮→美丽`; non-equivalent `疑问→问题`, `学校→校园`, `道路→马路`, `资源→资料`, `影响→作用`, `目标→目的`, `沉重→繁重`, `方便→便捷`, `困难→艰难`, `有效→奏效`, `精彩→出色`. Total 102.  
**`zh-idioms`:** L1 `一心一意 三心二意 五颜六色 七上八下`; `五颜六色` requires later `颜/色`; easier `持之以恒`,`专心致志`,`锲而不舍`,`熟能生巧`,`勤学苦练`,`坚定不移`,`精益求精`,`独具匠心`,`孜孜不倦`,`一丝不苟`,`循序渐进`,`温故知新` occur mid/high; semantic clusters; factual `粗心大意` pinyin `cū xīn dà yi` vs in-repo `cū xīn dà yì`; `望梅止渴` `未来鼓励现在` vs actual metaphor `愿望无法实现，用空想安慰自己`; `背水一战` `临危不惧去争取` vs `背向水`, no retreat, `与敌人决一死战`. Source currently `kid-idioms` + `zh_idioms_extra`, not `xinhua_idiom`; `xinhua_idiom.json` has 30,895 but isn't automatically permission-cleared / graded / simple / non-duplicate.  
**`zh-phrases`:** L1 advanced-ish but short; avg length rises; per-level `added` `22,21,16,14,13,13,13,13,13,13`; no shrink cumulative; verified `读书让我们看到更大的世界` + `读书让我们认识更大的世界` both L6; repeated `读书`, `困难`, `失败`, `成功`, `环境`, `科技`, `教育`, `学习`, `朋友`, `梦想`, `图书馆`.  
**`zh-poems`:** only 18; L1 `咏鹅 静夜思 春晓 登鹳雀楼 悯农 池上 画 风`, not simplified K poems; L1 length shorter than L2; L4/L5 then L6-L8 shorter; L9 28; **L10 addedCount=0; L10=L9 + rename only**; source ordering by length + title, not pedagogical; actual L1 `咏鹅` uses `鹅` absent `zh-chars`; many classical vocabulary.  
**`zh-word-pairs`:** `48,48,48,48,37,48,48,48,47,47`; L1-4 2-part; L4 common late; L5 short; L8 mixed easy high-frequency + `披萨 热狗 炸鸡 寿司 拉面 热狗...`; L8 high-frequency `我们 他们 没有 中国 可以 问题 工作 这个 生活 这样 已经 这些 一些 起来 什么 社会 关系 第一 因为 开始 许多 时间 人们 国家 思想 一定 如果 同时 需要 重要 为了 就是 人民 认为 成为 北京 方面 情况 而且 这里 但是 可能 发生`; L9 append `自行车 公交车 出租车`; L10 all 3-part; misplaced easy/hard; concrete `mid`; blocked lists.  
**`en-words`:** `36,36,36,36,91,88,89,84,94,131`; L1 `cat...family`; L1 not uniformly simplest `banana grape peach lemon orange pink mom dad mouse tiger giraffe panda...`; L4→L5 +55 then L5→L6 -3 then L7→L8 -5; L8 six plural inflections `aspect/aspects factor/factors reason/reasons result/results standard/standards value/values`; `icecream`, `hotdog` related `hot dog`,`ice cream`,`hotdog`,`icecream`,`ice cream`,`hot dog`; `mom/dad/mother/father/grandma/grandpa/grandmother/grandfather`; `criticise`,`neighbourhood`,`theatre`; `favorite/favourite` may be in sentences not en.words; highest `G9`, not `高中`.  
**`en-sentences`:** `16,16,16,12,32,32,32,32,32,32`; L1 telegraphic/greetings + simple `I love you I am happy I am hungry No I do not Please wait`; L4 count drop; L5 +32; avg words `2.44,3.75,4.31,5.83,6.31,7.56,8.22,9.06,10.59,11.72`; length monotonic; highest avg≥4x but lexical sophistication not proven; `favorite/favourite`; `Traveling` + `Travelling` L9; `traveling`,`travelling`; near duplicates `If it rains...`, `She wants to be a doctor...`, `I think...`, `He was late...`, `It is said...`, `The more...`, `If everyone...`, `It was not until...`, `Only...`; `I have two apples in my bag` `zh=我包里有俩苹果`.  
**`en-word-pairs`:** L1 `hotdog sunset anthill bedroom beehive cupcake pancake popcorn seafood sea lion seaweed sunrise firefly ladybug` too complex; all `difficulty=1` at L1 not external proof; `difficulty` per level monotonic; avg len `6.93,7.57,8.00,8.79,9.64,7.64,8.57,9.36,10.36,9.25`; L6 dip; L10 `12`; avg len dip; highest `sunburn daydream daylight bookcase sunscreen bookshelf newspaper rainwater nighttime nightlight groundwater water fountain`; `hotdog`,`hot dog`; `ice cream`; `sunlight/sunshine`,`moonlight/moonbeam`,`earphone/headphone`,`firetruck/fire engine`,`fireman`,`windscreen`,`windshield`.  
**`en-dialogues`:** `20,20,10,10,7,7,6,5,5,5,4`; 99; L11 `高中`; highest name change only; L1 simple but `What's your name`,`My name is Tom`, etc; titles Chinese; `scene==text`; `turns A/B`; correct B choices 3/4/5; scene title repeats `睡前道晚安`,`今天天气`,`看医生`,`问路...`, etc; count shrinks as turns per scene grows `2,2,4,4,6,6,6,8,8,8,10`; avg words/dialogue `6,8,14.9,15.9,22.71,23.57,28.67,33.8,40.8,43.6,53.75`; per-turn avg `3,4,3.73,3.98,3.79,3.93,4.78,4.22,5.10,5.45,5.38` not strictly monotonic; max words per turn `4,...,10`; L11 content `高中生活`,`城市与乡村`,`科技与学习`,`职业规划`, `fewer shops`,`distracting`,`self-control`,`medicine`,`science`, etc but no verified specialized high-school list.  
**`en-common`:** label `数字·星期·月份` vs `数字·时间·常用词`; actual scope expands colors, shapes, arithmetic, school, money, weather, ordinals, directions, measures, schedule; current `sliceTo` list.  
**Mislabeled metadata not in scope unless blocks validation:** `zh.pinyin` etc but exempt; `zh-poems playType=phrase`; `zh-idioms playType=word`; `zh-numbers` exempt; `zh.antonyms` `学近反义词` vs `学反义词`; `en.alphabet` exempt. 

### 4.5 Research source + licensing facts

- Kindergarten: no verified prescribed graded list.
- Chinese K–9 official 2022 curriculum: Appendix4 300 basic recognition/writing chars; Appendix5 3,500 commonly used chars; stage checkpoints ~1,600/800; ~2,500/1,600; ~3,000/2,500; ~3,500/2,500; **not per-level lists**; not kindergarten; `K–9` not senior high.
- Chinese words `义务教育常用词表（草案）`: K–9 four progressive levels (1–2,3–4,5–6,7–9); counts sound-sequence 15,114; semantic types 17,092 = 2,001+5,503+5,975+3,613; **draft**; no verified full download; permission unknown; not senior high.
- Chinese senior high: no verified independent per-grade / per-term vocabulary appendix; no invented numeric total.
- English K–9 official 2022: K–9 + grade9 checkpoint ~1,600 cumulative; `505 + 1,095`; Level3+ ~2,000; local optional +100–300; K–9 vs senior-high source discrepancy `1,500` vs `1,600`, don't silently merge; per-volume lists are publisher/textbook-specific; grades1–2 optional; grades3–4 Level1; grades5–6 Level2; grades7–9 Level3.
- English senior high official revised curriculum: Appendix2 total **3,000**, not automatically 3,500; K–9 1,500 + required 500 + selective 1,000–1,100 + optional 1,000 + local 200; appendix total conflict; don't double count.
- CEFR / CEFR-J / Cambridge / Oxford / CET-4/6 are separate frameworks, not Chinese K–12 official; CET-4/6 university; `CET-4` + `CET-6`; `Oxford 3000/5000`; `English Vocabulary Profile`; license checks required.
- Official scan + public download + repo file + printed list ≠ reuse permission. Source verification includes provenance, accuracy, license, attribution, share-alike, noncommercial, commercial restrictions, third-party exceptions. 
- **Repo-only B+ source rule:** currently shipped repo + `scripts/sources`, verified curriculum / common lists only if permission + provenance + grade + no-duplicate + L1 + simplicity + factual accuracy checked; no invention; no internet.

## 5. B+ per-level minimum numeric table (accepted by user)

Notation:
- `count` = per-level `count`; `sliceTo` = accumulative `sliceTo`; `count=sliceTo` for accumulative.
- `finalPerLevelCount >= currentBaseline`; `finalTotal >= currentTotal`.
- For accumulative `sliceTo`, `finalSliceTo[n] >= currentSliceTo[n]`; `finalSliceTo` monotonic; newly added `added[n]=sliceTo[n]-sliceTo[n-1]`; `added[0]=sliceTo[0]`; don't fabricate `added` numbers separate from `sliceTo`.
- `min` values are lower bounds, not exact targets; don't shrink if current higher.
- Conditional source insufficiency blocks achieving a target; doesn't permit shrinking / invention; output source-shortfall. It does not block unrelated verified improvements; partial verified progress can ship while unmet cells remain `source_shortfall`.
- No numeric target changes for exempt topics.

| Topic | Per-level current | B+ per-level minimum |
|---|---:|---:|
| `zh-idioms` | 4,11,15,19,25,30,38,47,57,68 | **50,90,120,150,180,210,240,270,290,320** |
| `zh-synonyms` | 22,29,37,46,55,65,73,83,92,102 | **50,90,120,150,180,210,240,270,290,320** |
| `zh-antonyms` | 25,30,37,48,59,68,81,94,106,118 | **50,90,120,150,180,210,240,270,290,320** |
| `zh-phrases` | 22,43,59,73,86,99,112,125,138,151 | **50,90,120,150,180,210,240,270,290,320** |
| `zh-poems` | 8,10,12,13,14,15,16,17,18,18 | **12,18,24,30,36,42,48,54,60,72** |
| `zh-word-pairs` | 48,48,48,48,37,48,48,48,47,47 | **60,60,60,60,60,60,60,60,60,60** |
| `en-sentences` | 16,16,16,12,32,32,32,32,32,32 | **24,24,24,24,32,32,32,32,32,32** |
| `en-word-pairs` | 14,14,14,14,14,14,14,14,14,12 | **24,24,24,24,24,24,24,24,24,24** |
| `en-dialogues` | 20,20,10,10,7,7,6,5,5,5,4 | **24,24,24,24,24,24,24,24,24,24,24** |
| `zh-chars` | 154,554,954,1154,1354,1554,1754,2200,3000,3488 | preserve; no shrink; top add |
| `zh-words` | 204,408,580,744,925,1102,1256,1399,1514,1605 | preserve; no shrink; top add |
| `en-words` | 36,36,36,36,91,88,89,84,94,131 | preserve; no shrink; top add |
| `en-common` | 36,64,93,123,153,183,208,229,251,275 | preserve; no shrink; check; no auto-exempt unless user says |

User accepted `B+`; no numeric changes requested beyond Round4. **Round4 `zh-poems` target must not silently water down.** Source insufficiency means target unmet, not target reduced. Same for other B+ cells.

## 6. Content acquisition + grading + placement

**Source pipeline priority:**
1. Existing shipped items; classify keep / move-up / move-down / replace / delete-net / add; preserve pinyin / trad / meaning / emoji / `zh` / blocked fields / speak fields / `parts` / `partPinyins` / `mid` / `midPinyin` / scene / turns / line pinyin etc. Preserve `words` per `zh-chars`.
2. Existing `scripts/sources`; current repo source pools; relevant generated raw per-level files; `chinese_words`, `common3500`, `kid-keep-words`, `kid-word-demote`, `zh_words_graded`, `kid-idioms`, `zh_idioms_extra`, `zh_pairs_extra`, `zh_phrases_*`, `xinhua_idiom` **only after verifying currently-unproven provenance / permission / accuracy / simplicity / grade / dedup**; `en_words_g4_g9`, `en_words_extra`, `en_sentences_graded`, `en_sentences_extra`, `en_compounds`, `en_compound_zh`, `en-dialogues`, `mmah_dictionary`, pinyin-pro/OpenCC for metadata verification.
3. Verified reliable + licensed grade-specific / curriculum / common-word / idiom / synonym-antonym / phrase / poem / dialogue lists; verify title, author, source, grade, simplicity, concrete, meaning, correctness, pinyin, POS, frequency, license, attribution, duplication, rendering, audio fallback; no internet in this phase.
4. If no source meets bar, don’t guess; produce `source_shortfall`, reason, which B+ cells can’t be met, proposed later verified acquisition. No silent failed checks.

**Curated selection + ordering per topic per level:**
- Sort by verified `grade`, concrete high-frequency simplicity at L1, lexical + grammatical + conceptual + reading-load progression, source ordering only as tiebreaker, not proof. Reorder accumulative pools carefully because placement changes.
- `zh-chars`: single char; preserve `trad`,`pinyin`,`meaning`,`emoji`,`words`; move basic function chars / components of L1 items to L1; hard rare later; don’t break per-char words.
- `zh-words`: real words; pinyin + simple meaning + emoji; multi-character; simplest L1; relocate grade-misplaced; high school L10. 
- `zh-antonyms`: true opposites, not `红↔绿`,`原因↔结果`,`酸↔辣`,`圆↔方`, harsh L1; both sides familiar; check reverse + semantic duplicates.
- `zh-synonyms`: true close synonyms, matching POS / nuance; not `大→巨`,`小→微`,`吃→食`,`疑问→问题`,`学校→校园`,`道路→马路`, etc unless context accuracy proven; check reverse + semantic duplicates.
- `zh-idioms`: four-character real idioms; kid-friendly accurate short meaning; concrete simple idioms L1; simpler `持之以恒`,`专心致志`,`熟能生巧`,`勤学苦练`,`坚定不移`,`循序渐进`,`举一反三`,`融会贯通`,`画龙点睛`,`一丝不苟`,`见义勇为`,`乐于助人`,`团结友爱`,`大惊小怪`,`迫不及待`,`丢三落四`,`粗心大意`,`小心翼翼`,`兴高采烈`,`一帆风顺`,`聚精会神`,`专心致志`; no `七上八下` L1; replace inaccurate; add common not obscure; highest + advanced verified.
- `zh-phrases`: real phrase/sentence; scene match; punctuation; syntax; no `认真地` type if actual; no duplicate; progression; top reading/writing.
- `zh-poems`: real poem; title / author / lines / pinyin; don’t invent; L1 simplest **actual** poems, e.g. verified simplified poems if sourced, but no replacement shipped poems deleted; currently L1 not proven simplified; order `咏鹅`,`静夜思`,`春晓`,`画`,`风`,`池上`,`悯农`,`登鹳雀楼` only if simplicity evaluated; preserve L9 `村居`; **B+ `72` requires verified additions; currently source shortfall**. 
- `zh-word-pairs`: real 2-part + 3-part Chinese words; `parts`,`partPinyins`,`left`,`right`,`mid`,`midPinyin`,`leftPinyin`,`rightPinyin`,`blockedLeft`,`blockedRight`,`blockedParts`; no ambiguous; blocked regeneration; move `我们`,`他们`,`没有`,`中国`,`可以`,`问题`,`工作`,`这个`,`生活`,`这样`,`已经`,`这些`,`一些`,`起来`,`什么`,`社会`,`关系`,`第一`,`因为`,`开始`,`许多`,`时间`,`人们`,`国家`,`思想`,`一定`,`如果`,`同时`,`需要`,`重要`,`为了`,`就是`,`人民`,`认为`,`成为`,`北京`,`方面`,`情况`,`而且`,`这里`,`但是`,`可能`,`发生` appropriately; verify L5/L9/L10 + per-level fill. 
- `en-words`: word, `zh`, emoji; lower-case source; simplest; relocate; `mom`,`dad`,`mother`,`father`,`grandma`,`grandpa`,`grandmother`,`grandfather`,`mouse`,`tiger`,`giraffe`,`panda`,`banana`,`grape`,`peach`,`lemon`,`orange`,`pink`,`icecream`,`hotdog`, etc check; don’t duplicate inflection unless separately taught; verify `icecream` spelling; `favorite/favourite` consistency; add high school without dropping `G9`.
- `en-sentences`: ordered sentence tokens; scene / meaning; L1 true simplest sentences / greetings appropriately; no punctuation unless schema changes; L4 fill; L5 32 preserve; progression not merely length; fix `favorite/favourite`, `traveling/travelling`; preserve existing + add.
- `en-word-pairs`: two-part `left`,`right`,`text`,`zh`,`emoji`,`difficulty`,`blockedLeft`,`blockedRight`; match real compound / phrase; chunk + `splitEnglishChunks`, `EN_COMPOUND_CUTS`, `Goodbye→Good|bye`; no ambiguous `blocked`; L1 replace complex; fill L10; verify `hotdog`,`hot dog`,`windscreen`,`windshield`,`fireman`,`firetruck`,`fire engine`,`earphone`,`headphone`,`telephone`,`television`,`microscope`,`smartphone`, `water fountain`, etc; no simple hotdog L1 unless L1 appropriate.
- `en-dialogues`: A/B alternating; correct B among generated 3/4/5; no wrong `_wrongTexts` issue; scene `text=scene`; Chinese title; English + `zh`; choose simplest real; preserve + add; level number `lv.level` for choice difficulty, not grade string; highest rename `anchor+name`, `grade` `高中`; fill each per-level min24 without reducing turns? No shrinking per level only `count`, but per-level turn progression can be checked; user asked per-level character/word volume; adding scenes not shrinking. B+ `minCount`, plus separate progression check not requiring per-turn monotonic unless safe; preserve `高中生活`,`城市与乡村`,`科技与学习`,`职业规划` + new verified scenes.
- `en-common`: preserve numbers/days/months etc; add only verified; don’t assume no-adjust; no invented.
- **Replacement map**: each changed `original→replacement/moved-level`, why; hard original retained at higher level; invalid duplicate target check; no net delete without no-shrink verification.

## 7. Required automated checks + full diff report

For each non-exempt zh + en topic + per-level:

**Integrity**
- referenced files exist; schema valid; counts match `manifest`; `count/sliceTo` baseline vs final no-shrink; total no-shrink; B+ `minPerLevel`; per-level `count` for independent; accumulative `sliceTo` monotonic + `prevSliceTo<=sliceTo`; accumulative prefix preserved + inserted items remapped; final `sliceTo=totalItems` at highest; independent per-level `files`; no empty; no synthetic; no source-less; no accidental delete; no unrelated `git diff`; exempt topic byte-identical. 
- **No duplicates:** exact normalized duplicates per type + semantic duplicates / reverse duplicates; `zh-chars` char; `zh-words` word; idioms idiom; `synonyms/antonyms` unordered + directional + relation + semantic pair; `phrases` normalized phrase + scene; `poems` title + author + lines + content; `zh-word-pairs` full word + parts + left/mid/right + pinyin; `en-words` casefold word; `en-sentences` normalized sentence + scene + intent; `en-word-pairs` casefold combined + left/right + phrase chunks + blocked correctness + `zh` + meaning collisions where harmful; `en-dialogues` id + scene + scene intent + turns + correct reply; `en-common`. `check-data` currently insufficient; add tests.
- pinyin accuracy where present, including `粗心大意`; `trad` accuracy; `meaning` accuracy; `zh`; emoji optional but not blocking; speech key preservation. 

**L1 checks** (kindergarten / pre-first-grade)
- no too-hard; no rare / abstract; no advanced idioms / synonym-antonym / poems / phrases; no too-long; no complex sentence; no high grade; no inappropriate scene; real simplest; visible/speakable; component chars / words where needed; concrete high-frequency; no too-hard `zh-idioms` `七上八下`,`三心二意`,`五颜六色`,`一心一意` unless simplicity proven; no `zh-synonyms` `巨`,`微`,`机智`,`憎`,`恐惧`,`厌恶`,`漆黑`,`疾`; no `zh-antonyms` `恶`,`死`,`丑`,`矮`,`瘦`,`胖`,`短`,`长↔短`,`生↔死`,`善良↔恶毒`; no `zh-poems` `登鹳雀楼`,`悯农`,`池上`,`摸鱼`; no `en-word-pairs` `anthill`,`hotdog`,`sunset`,`popcorn`,`firefly`,`ladybug`,`sea lion`; no too complex `en.words`. 
- Replacements must themselves satisfy L1, no-duplicate, source, grade, no-shrink, difficulty. 

**Progression checks**
- per-level `min`; `difficulty` score per item nondecreasing per topic; source `grade` match where available; no regressions in length as *supporting* check not substitute; `en-sentences` per-level sentence length + sentence complexity + grammar + vocabulary nondecreasing + length progression preserved; `en-dialogues` per-level scene complexity + turns content + total words + per-turn length *where safe*, no simply forcing per-turn monotonic while total progression shown; `zh-poems` poem simplicity + vocab + line + content + length + grade + poem selection; `en-word-pairs` `difficulty`, combined + part length, chunk complexity; `zh-word-pairs` word length + char level + meaning + parts + 2/3; `zh-chars` char-level + stroke + commonality + component + grade; `zh-words` char-level + source rank + meaning + length + POS + scene; `idioms` story simplicity + meaning + common + char-level; `synonyms/antonyms` relation clarity + familiarity + word complexity + synonym closeness + antonym clarity; `phrases` syntax + scene + sentence + vocab + length; L1→mid→top samples; no hard items in lower if can move; no easy items in top if they haven't appeared? Existing easy retained accumulative at top okay; no unnecessary replacements.

**Highest-level checks**
- `anchor=name='探索'`; not `anchor/name='高中'`; `grade` unchanged; `gradeCeiling='高中'`; `level` `totalLevels` unchanged; `file` `levelId` random unchanged. Highest-level `gradeCeiling`, not rename `grade`, not user-visible `高中`. 
- all original kept + valid replacements accounted; total `final>=baseline`; highest accumulative `sliceTo=totalItems`; independent highest per-level count + content + high-school sample; **don't require independent highest to contain lower**; add verified high-school common `longer`, `abstract`, reading/writing expressions; `zh-*` high school verified source shortfall; `en-*` not claim official `3500`; `en-dialogues` L11 renamed; `en-dialogues` not claim specialized HS vocabulary unless source. 
- random union no shrink no duplicates; random uses final all levels; `en-alphabet` no change.

**Full per-topic per-level diff output** generated read-only or to temp:
```
topic, level, oldCount,newCount,minRequired,currentBaseline,finalCount,totalBefore,totalAfter,
addedItems[{item,source,reason,difficulty,originalLevel?}],
removedNet[{item,reason,replacementOrSourceCheck}],
replaced[{old,new,reason}],
movedUp[{item,from,to,reason}],
movedDown[{item,from,to,reason}],
kept[{item,reason}],
sourceShortfall[{cell,neededCount,currentlyFound,reason,verifiedSourcesTried,nextSource}],
l1Findings, progressionFindings, highestFindings, factualFindings, sourceLicenseFindings
```
Include all `zh` + `en` non-exempt; exemption list verified untouched; no unreported changes; source-shortfall honest.

## 8. Implementation areas

**Source changes first**, regenerate only allowed outputs:
- `scripts/sources/*` new curated **verified** source files if needed; don’t invent; preserve provenance/license; don’t hand-edit generated output only.
- `scripts/kid-idioms.cjs`; `scripts/gen-word-pairs.cjs`; `scripts/gen-dialogues.cjs`; `scripts/generate-data.cjs`; `scripts/grade-levels.cjs`; `scripts/gen-pinyin-words.cjs` not unless exempt no; `scripts/generate-char-words.cjs` only preserve per-char words for `zh-chars`, no exempt rewrite; `scripts/check-data.cjs`.
- New explicit per-topic per-level grade metadata / min table; source `grade` if available; content `gradeCeiling`; highest `anchor/name`. 
- Curated regrading + replacement + dedup + no-shrink guard; per-level counts; difficulty scoring; source verification.
- `data/zh/*_grade-pool.json`, `data/zh/word-pairs_L*.json`, `data/zh/idioms...`, `data/zh/words...`, `data/zh/chars...`, etc. Only allowed topic outputs. `data/en/words_L*`, `data/en/sentences_L*`, `data/en/word-pairs_L*`, `data/en/dialogues_L*`, `data/en/common_grade-pool`, etc. 
- `data/manifest.json` only allowed level `anchor`,`name`,`gradeCeiling`, counts, `sliceTo`, `totalItems`, generatedAt; **count changes require verified no-shrink progress; full B+ passed requires all B+ cells met; source-insufficient cells stay at verified current-or-higher counts + `source_shortfall`; no scheme change; no exempt**. 
- `js/levels.js`, `js/content.js`, `js/data-loader.js`, `js/game.js`, `js/modes*.js` only if tests reveal label / rendering needs; highest `anchor` likely sufficient; don’t change mechanic.
- Tests `tests/unit.test.mjs`, `tests/requirements-regression.test.mjs`, `tests/static-modes-e2e.mjs`, `tests/*word-pairs*`, `tests/*dialogue*`, `tests/*idiom*`, `tests/*poem*`, `tests/*check-data*`, kid scan etc; update only tests asserting old highest name; preserve exempt assertions. 
- **Safe regeneration:** run targeted generation in temp sandbox on baseline + only allowed changes; diff; don’t run full `npm run data` / `npm run grades` blindly; avoid `cleanLevels`, `cleanOldLevelFiles`, `readMerged` re-ingesting regraded outputs causing drift; `zh-numbers` currently breaks `grade-levels` `tagNatural` (expects 5, shipped 7); `zh-pinyin` / `en-alphabet` separate; preserve exemptions by snapshot/restore + diff. `npm run grades` currently would overwrite generated data and cannot simply run on current shipped 7-level `zh-numbers`. `npm run data` would regenerate raw then need safe pipeline. 
- Existing `grade-levels` filters / sorting / `baseCounts` must be replaced / supplemented, not patch only `render`. `en-word-pairs` `grade-levels` re-slicing currently would clobber curated per-level files; `en-dialogues` not currently processed by `grade-levels` `writeSeparate`; `zh-word-pairs` `tagNatural` only renames; `zh-poems` current `baseCounts` insufficient; `zh-idioms` current `kid-idioms` insufficient. 
- `git diff` inspection; no generated noise.

## 9. Verification

Not run; design only. Implementation later must run:

```bash
npm run check
npm test
npm run typecheck
npm run test:requirements
npm run e2e
npm run verify   # if practical
```

Add tests proving:
- B+ numeric per-level minima for all cells;
- no shrink baseline vs final per level + total;
- no duplicates incl reverse + semantic;
- L1 no too-hard sample + real known formerly-hard items moved / replaced;
- progression per level incl known current inversions `的`,`了`,`地`,`得`,`着`,`过`,`吗`,`个`,`国`,`短`,`矮`,`胖`,`瘦`,`聪明`, idioms, poems, en words, en sentences, en word-pairs, en-dialogues;
- highest rename `anchor=name='探索'`, `grade` unchanged, `gradeCeiling='高中'`, no `name='高中'`, no scheme changes;
- high-school sample checks only if verified source, not vacuous `includes('高中')`; tests can't compare value to itself; no test weakening; no test-only filler; no generated data crafted to match test;
- exempt ids byte-identical incl `zh-pinyin`,`en-alphabet`,`zh-numbers`, all math; no generated diff outside scope.
- full per-level diff report + source-shortfall + `git status` preserves user changes.

## 10. User decisions already settled

- **B+ selected**; Round4 per-level minima accepted.
- `finalCount >= current`; no shrinking; B+ min; top name; gradeCeiling; no high school rename; scope; exemptions; no network; source restrictions; hard→move/replace/no invalid removal; L1; progression; highest; verification. 
- User corrections: Chinese + English + math considered, but math no changes; alphabet / pinyin / numbers / multiplication no changes; “字母 / 数字 / 乘法表不作调整”; “数学那一栏先全不要动”; `zh-pinyin` no; `en-alphabet` no; `zh-numbers` no; `zh-math-mul` no; current schemes `zh-pinyin=3`,`en-alphabet=3`,`zh-numbers=7`,`zh-math-mul=6+random`,`zh-math=5+random` as currently shipped.
- Not math; no official claims; `xinhua` only verified.

## 11. What is left to builder

Only details explicitly above. Builder chooses exact verified replacements, source metadata, difficulty score implementation, diff tooling, safe regeneration mechanics, exact simple kindergarten items if source-supported, insertion order, exact tests; cannot choose shrinking, invention, source/license assumptions, scope exemptions, level counts, numeric table reduction, highest name field mismatch, no-shrink violation, official-source falsehoods.

## 12. Builder-check Q1–Q5 resolution (accepted recommendations)

### Q1 — Precedence when verified sources cannot meet B+

**Partial verified progress ships; accepted B+ minima are not lowered.**

- Preserve every existing item that has not met Q4 removal standards; don’t shrink any level or topic.
- Ship all verified **non-shrinking** improvements, reordering, safe replacements, corrections, and verified additions that sources permit.
- Ship verified partial progress **below B+** in source-insufficient cells, while keeping `minRequired` at accepted Round4 value; mark each unmet cell `source_shortfall`, including `neededCount`, `currentlyFound`, `reason`, `verifiedSourcesTried`, `nextSource`; `sourceShortfall` is not silently converted to pass.
- Do not pad, invent, borrow unverified content, or block unrelated verified improvements. Do not claim `all_cells_meet_B+`. Output `partial_progress` + full shortfall; output `all_cells_meet_B+` only when every applicable B+ cell reaches its minimum with all integrity / L1 / progression / highest / no-shrink / source checks.
- For source-insufficient cells test `finalCount >= currentBaseline`, no shrink, L1, progression, highest, validity, source checks; `minPerLevel` applies to `source_sufficient` cells; overall `partial_progress` vs `all_cells_meet_B+` separate; hard test for B+ cannot be made vacuous. 
- No change means no verified safe change, not permission to fail no-shrink or shrink; `source_shortfall` doesn’t reduce accepted numeric table; user may separately reduce targets only by explicitly changing Q1.

### Q2 — Licensing / provenance / attribution / distribution

**Repo-only does not waive source rights; repo MIT does not relicense incoming content.**

- **Repo fact:** README declares `MIT License`; root independent `LICENSE` was not found; verify packaged license before claiming repo itself has one. `assets/twemoji/LICENSE` doesn’t cover words. `private=true` doesn’t answer content reuse.
- **Acceptable incoming source:**  
  1. content already in repo **and** provenance + reuse rights + accuracy + grade + no-duplicate + appropriate placement verified;  
  2. **Public Domain**;  
  3. **CC0**;  
  4. explicit verified permission / relicensing grant permitting commercial + noncommercial use, reproduction, modification, distribution, sublicensing as needed for MagicClick;  
  5. **CC-BY-4.0**, only if attribution requirements are implemented and preserved.  
- **Rejected absent separate explicit approval + compliance:** CC-BY-SA / share-alike, CC-BY-NC / noncommercial-only, commercial-only, permission-required-but-not-granted, printed-only, license-unknown, official scan + public download + repo presence + downloadability alone, Oxford, Cambridge, CET-4/6, Commercial Press, PEP-unpermitted, MOE-scan-unpermitted, Official Curriculum-unpermitted, third-party conversion without upstream + converter permission + accuracy verification. Don’t strip notices.
- **What counts verified:** source owner, exact version/URL/edition, source list name, publication/retrieval date where relevant, license URL + terms, attribution requirement, share-alike / noncommercial / commercial restrictions, third-party exceptions, changes made, upstream list + converter rights, permission scope (commercial / noncommercial / share-alike / adaptation / sublicensing / attribution), content accuracy + license provenance. No internet this phase doesn’t remove need for verification if source already shipped. 
- **Required attribution / compliance artifacts when new incoming content needs it:** `NOTICE`, `docs/CONTENT_SOURCES.md`, per-source metadata in source inventory; preserve copyright + license + attribution; document source + version + URL + license + attribution + changes; mark share-alike / noncommercial / commercial conditions. No attribution artifact needed if no new external source is added. 
- **No source-less additions**; `source_shortfall` rather than unlicensed filler.

### Q3 — Xinhua scope

**Xinhua is not categorically excluded; it must be fully verified before use. Resolve conflict in favor of conditional verified use; do not auto-import.**

- Local `scripts/sources/xinhua_idiom.json` contains **30,895** entries, but repo presence doesn’t prove permission, upstream provenance, printed/commercial restrictions, accuracy, grade, simplicity, or dedup. 
- Current `genIdioms()` doesn’t read Xinhua; existing idioms need separate accuracy checks; `粗心大意`, `望梅止渴`, `背水一战`, `七上八下` etc. illustrate accuracy / simplicity review, not permission.
- **Permitted `xinhua_idiom` use only if all checks pass:** original upstream provenance; reuse permission + license + attribution + share-alike / noncommercial / commercial conditions; verified accuracy + pinyin + child-friendly accurate short meaning + not obscure + not too hard + correct grade placement + L1 checks; dedup exact + reverse + semantic; rendering; speech fallback; source metadata + attribution artifacts; no invention; no internet in this phase unless separately approved. 
- **Local Xinhua inspection** is allowed read-only to verify accuracy of existing/repo items or source evidence; **new Xinhua additions** are not allowed merely because local file has candidates. 
- Failed verification → exclude + `source_shortfall`, not force inclusion. **Supersedes** earlier unconditional `no Xinhua additions`, `Xinhua only verified`, and `Xinhua excluded`. 
- Confirmed `粗心大意` pinyin in existing repo is `cū xīn dà yi`; local Xinhua source has `cū xīn dà yì`; if fixing, verify rendering + speech; confirmed `望梅止渴` gloss needs correction; `背水一战` gloss needs tightening.

### Q4 — Existing items whose correctness / provenance / license / grade / source cannot be independently verified

**Default `unverified_keep`, not `unverified_delete`; preserve unchanged + flag; don’t make unverified moves / replacements / additions from them.**

- Keep original item, level placement, fields, ordering, source fields, rendering, speech keys unchanged when accuracy / provenance / license / grade / source can’t be verified. Record `factual_finding`, `source_shortfall`, `unverified_keep`, `verifiedSourcesTried`, reason, next verification source. “Can’t verify” isn’t “disproven.” 
- No shrinking. No reformatting-only churn. No moving hard/unknown item merely because it looks hard; no moving unknown-grade item merely because ordering is imperfect; no removing duplicate unless actual duplicate is independently proven; no deleting invalid / unsuitable unless independently proven + replacement / no-shrink checks. 
- **Move `original→higher/lower` only if** reliable `grade` + difficulty evidence + no-duplicate + no-shrink + preservation checks; **replace `old→new` only if** verified replacement + accuracy + source + grade + L1 / progression + no-duplicate + no-shrink + rendering / speech; **net delete** only if invalid / duplicate / clearly unsuitable is independently proven + replacement or final no-shrink + source checks. 
- Confirmed in-repo diagnostics can be fixed separately when proof exists; e.g. pinyin `粗心大意`, inaccurate idiom gloss `望梅止渴`, `背水一战`, reverse duplicate etc. Uncertain findings remain findings, not changes. 
- Unknown provenance / license doesn’t itself justify deleting existing shipped content; it blocks **new reuse** and must be reported; no claim new content can be added from that source. 

### Q5 — English spelling / variant policy

**C + D: new additions use American English by default; preserve verified British English variants; no mass rename; only clear errors / harmful duplicates fixed with verification.**

- **Add:** new additions prefer American English; don’t choose British + American just to fill B+; don’t pad with variant spellings; don’t introduce unnecessary `favorite/favourite`, `traveling/travelling`, `color/colour`, `center/centre`, `realize/realise`, `program/programme`, `theatre/theater`, `neighbourhood/neighborhood`, `criticise/criticize`, `windscreen/windshield`, `aeroplane/airplane`, `fireman/firefighter`, etc. 
- **Keep:** verified British spellings / forms remain if separately taught, meaningful, level-appropriate, non-duplicate, source-verified; `criticise`, `neighbourhood`, `theatre`, `favourite`, `travelling`, `colour`, `centre`, `realise`, `programme`, `windscreen`, `aeroplane`, British `mom/dad` not assumed; `mom`, `dad`, `mother`, `father`, `grandma`, `grandpa`, `grandmother`, `grandfather`, `fireman`, `firetruck`, `telephone`, `television`, `microscope`, `smartphone`, `water fountain`, `sunlight`, `sunshine`, `moonlight`, `moonbeam`, `earphone`, `headphone`, `firetruck`, `fire engine`, `hotdog`, `hot dog`, `icecream`, `ice cream` are checked individually, not auto-renamed. 
- **Clear misspelling / consistency:** fix only confirmed error or harmful duplicate; e.g. verified `hotdog`→`hot dog`, `icecream`→`ice cream`, `traveling` vs `travelling`, `favorite` vs `favourite` one choice; not `criticise`→`criticize`, `neighbourhood`→`neighborhood`, `theatre`→`theater`, etc unless chosen. Check `mom/dad`, `hotdog`, `icecream`, `favorite/favourite`, `traveling/travelling`, `windscreen/windshield`, `color/colour`, `center/centre`, `realize/realise`, `program/programme`, `criticise/criticize`, `theatre/theater`, `neighbourhood/neighborhood`, `aeroplane/airplane`, `fireman/firefighter`, `firetruck`, `fire engine`, `earphone`, `headphone`, `hotdog`, `hot dog`, `icecream`, `ice cream`. 
- **Duplicate normalization:** casefold + whitespace + confirmed clear-spelling normalization. **Do not automatically** treat `mom`/`dad`, `favorite`/`favourite`, `traveling`/`travelling`, `windscreen`/`windshield`, `color`/`colour`, `center`/`centre`, `realize`/`realise`, `program`/`programme`, `criticise`/`criticize`, `theatre`/`theater`, `neighbourhood`/`neighborhood`, `aeroplane`/`airplane`, `fireman`/`firefighter`, `firetruck`/`fire engine`, `earphone`/`headphone`, `hotdog`/`hot dog`, `icecream`/`ice cream`, `sunlight`/`sunshine`, `moonlight`/`moonbeam`, `telephone`/`television`, `microscope`, `smartphone`, `water fountain` as duplicate. Only proven harmful duplicate at same scene / sense / grade / placement, or verified lexical + grammatical duplicate, is removable / consolidated under no-shrink + replacement rules. 
- Any spelling change checks no-duplicate + no-shrink + verified source + rendering + speech/audio fallback + `zh` / scene / meaning preservation. 
- **Supersedes** vague “check / choose / fix consistency” language; chosen policy is **C + D**, not mass British-only or American-only normalization.

### Consolidated acceptance

B+ + Q1–Q5 approved; source verification remains mandatory; no-shrink + no-invent + no-duplicate + L1 + progression + highest + source-shortfall + exemption byte-identical; partial verified progress allowed if B+ can’t source; accepted numeric table not reduced; no internet; no math; no `zh-pinyin` / `en-alphabet` / `zh-numbers`; no number / digit / letter / multiplication-table changes; highest `anchor=name='探索'`; `grade` unchanged; `gradeCeiling='高中'`; only verified `zh` + `en` content changes.
