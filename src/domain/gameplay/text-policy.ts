import type { Item, Topic } from '../model';

const TRAD_CHARS: Record<string, string> = {
  '万': '萬', '丑': '醜', '丽': '麗', '举': '舉', '乐': '樂', '习': '習', '乡': '鄉',
  '书': '書', '买': '買', '们': '們', '伞': '傘', '儿': '兒', '兴': '興', '净': '淨',
  '剑': '劍', '卖': '賣', '叶': '葉', '后': '後', '园': '園', '圆': '圓', '坏': '壞',
  '声': '聲', '处': '處', '头': '頭', '奋': '奮', '妈': '媽', '学': '學', '宁': '寧',
  '宽': '寬', '对': '對', '师': '師', '帮': '幫', '旧': '舊', '机': '機', '欢': '歡',
  '湿': '濕', '爱': '愛', '爷': '爺', '狭': '狹', '猫': '貓', '画': '畫', '盗': '盜',
  '笔': '筆', '红': '紅', '练': '練', '绿': '綠', '聪': '聰', '肮': '骯', '胆': '膽',
  '脏': '髒', '苹': '蘋', '补': '補', '觉': '覺', '讲': '講', '说': '說', '购': '購',
  '贵': '貴', '赠': '贈', '车': '車', '软': '軟', '轻': '輕', '过': '過', '选': '選',
  '里': '裡', '铃': '鈴', '铅': '鉛', '长': '長', '闹': '鬧', '闻': '聞', '阔': '闊',
  '阳': '陽', '难': '難', '静': '靜', '项': '項', '顺': '順', '颜': '顏', '风': '風',
  '飞': '飛', '饮': '飲', '马': '馬', '鱼': '魚', '鸟': '鳥', '鸣': '鳴', '鹅': '鵝',
  '龙': '龍', '干': '乾', '开': '開', '门': '門', '见': '見', '读': '讀', '写': '寫',
  '听': '聽', '义': '義', '词': '詞'
};

const TRAD_WORDS: Record<string, string> = {
  '干净': '乾淨',
  '面包': '麵包',
  '面条': '麵條'
};

const TRAD_TOPIC_WORDS: Record<string, Record<string, string>> = {
  'zh-antonyms': { '干': '乾' },
  'zh-synonyms': { '干': '幹' }
};

export interface TradOptions {
  topicId?: string;
  tradMap?: Record<string, string>;
}

export function toTraditional(text: unknown, item?: Item | null, opts: TradOptions = {}): string {
  const src = String(text == null ? '' : text);
  if (item && typeof item.trad === 'string' && item.trad !== src) return item.trad;
  if (TRAD_WORDS[src]) return TRAD_WORDS[src];
  const perTopic = opts.topicId ? TRAD_TOPIC_WORDS[opts.topicId] : undefined;
  if (perTopic && perTopic[src]) return perTopic[src];
  const map = opts.tradMap ? { ...TRAD_CHARS, ...opts.tradMap } : TRAD_CHARS;
  return Array.from(src).map(ch => map[ch] || ch).join('');
}

export function judgeText(text: unknown, item?: Item | null, opts: TradOptions = {}): string {
  return toTraditional(text, item, opts);
}

export function normalizeFindKey(text: unknown, item?: Item | null, opts: TradOptions = {}): string {
  return judgeText(text, item, opts).toLowerCase();
}

export function displayTextForFind(item: Item | null | undefined, opts: {
  lang?: string;
  tradMode?: boolean;
  topic?: Topic | null;
  seq?: number;
  alphabetPolicy?: 'lowercase' | 'uppercase' | 'random';
  randomCase?: (text: string) => string;
} = {}): string {
  if (!item) return '';
  const text = String(item.text || '');
  const lang = opts.lang || opts.topic?.lang || 'zh';
  if (lang === 'zh') {
    if (!opts.tradMode) return text;
    return toTraditional(text, item, { topicId: opts.topic?.id, tradMap: undefined });
  }
  if (lang !== 'en') return text;
  const topic = opts.topic || null;
  const isAlphabet = topic?.id === 'en-alphabet' || (topic?.type === 'single' && text.length === 1);
  if (topic?.id === 'en-words') return text.toLowerCase();
  if (!isAlphabet) return text;
  const policy = opts.alphabetPolicy || 'random';
  if (policy === 'lowercase') return text.toLowerCase();
  if (policy === 'uppercase') return text.toUpperCase();
  return opts.randomCase ? opts.randomCase(text) : text;
}
