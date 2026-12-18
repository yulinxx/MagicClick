export type TopicEntryPlan = {
  isMath: boolean;
  lang: string;
  key: string;
  id: string;
  isPairRelationTopic: boolean;
  pairRelation: 'synonym' | 'antonym';
  sourceKey: string;
  metaLang: string;
  metaKey: string;
  levelNum: number;
  random: boolean;
  totalLevels: number;
  playMode: any;
  mode: any;
  pairMode: any;
};

/**
 * 计算主题进入所需的纯元信息：主题身份、题库 key、级数与玩法覆盖。
 * 题库加载、请求取消和开局仍由 game.js 负责；这里不读写 DOM、存储或网络。
 */
export function planTopicEntry(opts: {
  topic: any;
  level: any;
  language?: string;
  pairRelation?: string;
  utils: any;
  repo: any;
}): TopicEntryPlan {
  const { topic, level, utils, repo } = opts;
  const isMath = !!(topic && (topic.generator === 'math' || topic.type === 'math' || topic.playType === 'math'));
  const lang = topic.lang || utils.langFromId(topic.id) || opts.language || 'zh';
  const key = topic.key || utils.keyFromId(topic.id, lang);
  const id = topic.id || `${lang}-${key}`;
  // 学近反义词：一个入口，按 pairRelation 切换两套题库；级数仍沿用 zh-antonyms。
  const isPairRelationTopic = !isMath && lang === 'zh' && (id === 'zh-antonyms' || key === 'antonyms');
  const pairRelation: 'synonym' | 'antonym' = opts.pairRelation === 'synonym' ? 'synonym' : 'antonym';
  const sourceKey = isPairRelationTopic
    ? (pairRelation === 'synonym' ? 'synonyms' : 'antonyms')
    : key;
  // 数学题只是借用「学数字」的级数范围，元信息仍从 zh/numbers 读取
  const metaLang = isMath ? 'zh' : lang;
  const metaKey = isMath ? (topic.key || 'numbers') : sourceKey;

  // 解析级数：Random 跨级；否则用 level.manifestLevel / difficulty / level
  let levelNum = 1;
  const random = !!(level && level.random);
  let totalLevels = (level && level.totalLevels) || 1;
  try {
    const meta = repo.topicMeta(metaLang, metaKey);
    if (meta && meta.totalLevels) totalLevels = meta.totalLevels;
  } catch (_e) { /* ignore */ }
  // 乘法闯关：乘法 3 档 + 除法 3 档（共 6 档，随机档追加）
  if (isMath) {
    if (topic.mulTableMode) {
      totalLevels = (Array.isArray(topic.mathLevels) && topic.mathLevels.length)
        ? topic.mathLevels.length : 6;
    } else {
      totalLevels = (topic.reviewMode || topic.dailyMode) ? 1 : Math.min(5, totalLevels || 5);
    }
  }
  if (random) {
    levelNum = 0; // 标记随机
  } else if (level) {
    levelNum = Number(level.manifestLevel || level.difficulty || level.level || 1) || 1;
    if (isMath) levelNum = Math.max(1, Math.min(totalLevels, levelNum));
  }

  // 主题级玩法（poems 古诗、pair 反义词等）来自分片元信息
  let playMode = topic.playMode;
  let mode = topic.mode;
  let pairMode = topic.pairMode;
  if (!isMath) {
    try {
      const meta = repo.topicMeta(lang, sourceKey);
      if (meta) {
        if (!playMode && meta.playMode) playMode = meta.playMode;
        if (!mode && meta.mode) mode = meta.mode;
        if (!pairMode && meta.pairMode) pairMode = meta.pairMode;
      }
    } catch (_e) { /* ignore */ }
  }
  if (isPairRelationTopic) {
    mode = pairRelation;
    pairMode = pairRelation;
  }

  return {
    isMath, lang, key, id, isPairRelationTopic, pairRelation, sourceKey,
    metaLang, metaKey, levelNum, random, totalLevels, playMode, mode, pairMode
  };
}

export function buildNextTopic(topic: any, plan: TopicEntryPlan, items: any[]): any {
  return Object.assign({}, topic, {
    id: plan.id,
    key: plan.key,
    lang: plan.isMath ? 'math' : plan.lang,
    items,
    level: plan.levelNum,
    manifestLevel: plan.levelNum,
    totalLevels: plan.totalLevels,
    random: plan.random,
    ...(plan.isMath ? { generator: 'math', type: 'math', playType: 'math' } : {}),
    ...(plan.playMode ? { playMode: plan.playMode } : {}),
    ...(plan.mode ? { mode: plan.mode } : {}),
    ...(plan.pairMode ? { pairMode: plan.pairMode } : {})
  });
}

export function computeSelectionId(plan: TopicEntryPlan, level: any): string {
  return plan.random
    ? `${plan.id}-lv0-random`
    : ((level && level.levelId) || `${plan.id}-lv${plan.levelNum}`);
}
