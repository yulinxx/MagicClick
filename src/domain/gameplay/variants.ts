export interface PlayVariantMeta {
  id: string;
  name: string;
  hint: string;
  icon?: string;
  access: { minTier: 'free' | 'supporter' | 'premium' };
}

export const PLAY_VARIANTS: PlayVariantMeta[] = [
  { id: 'find', name: '找一找', hint: '听一听，点出目标', access: { minTier: 'free' } },
  { id: 'odd', name: '火眼金睛', hint: '找出和其他不一样的那个', access: { minTier: 'free' } },
  { id: 'rush', name: '限时冲刺', hint: '每题 6 秒，快！点出目标', access: { minTier: 'free' } }
];

export function getPlayVariantMeta(id: string): PlayVariantMeta | null {
  return PLAY_VARIANTS.find(v => v.id === id) || null;
}
