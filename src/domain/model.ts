export type Lang = 'zh' | 'en' | 'math' | (string & {});

export interface Item {
  text: string;
  pinyin?: string;
  word?: string;
  pair?: string;
  pairPinyin?: string;
  trad?: string;
  category?: string;
  [key: string]: unknown;
}

export interface Topic {
  id: string;
  name?: string;
  icon?: string;
  lang?: Lang;
  type?: string;
  mode?: string;
  playType?: string;
  playMode?: string;
  generator?: string;
  items?: Item[];
  [key: string]: unknown;
}

export interface Level {
  level: number;
  speedMin?: number;
  speedMax?: number;
  spawnInterval?: number;
  maxOnScreen?: number;
  targetChangeInterval?: number;
  [key: string]: unknown;
}

export interface GameplaySettings {
  playVariant?: string;
  playStyle?: string;
  orderedStyle?: string;
  tradMode?: boolean;
  showHintAlways?: boolean;
  [key: string]: unknown;
}

export interface SessionMeta {
  topicId?: string;
  levelId?: string;
  level?: number;
  [key: string]: unknown;
}
