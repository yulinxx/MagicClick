export type SkinLike = { id?: string; fighter?: boolean; [k: string]: unknown };

export function pickSkinForRound(opts: {
  skins: SkinLike[];
  levelSkinId?: string | null;
  skinChoice?: string | null;
  access?: { filterAllowed?: (skins: SkinLike[]) => SkinLike[]; canUse?: (s: SkinLike) => boolean } | null;
  kidUnsafeIds?: Set<string>;
  randPick?: (arr: SkinLike[]) => SkinLike;
}): SkinLike | null {
  const {
    skins = [],
    levelSkinId,
    skinChoice,
    access,
    kidUnsafeIds = new Set(['gloom-forest', 'ink']),
    randPick = (arr) => arr[Math.floor(Math.random() * arr.length)]
  } = opts;

  const allowedSkins = access && typeof access.filterAllowed === 'function' ? access.filterAllowed(skins) : skins;
  const skinPool = allowedSkins.length ? allowedSkins : skins;
  let skinToApply: SkinLike | null = null;

  if (levelSkinId && levelSkinId !== 'default') {
    skinToApply = skinPool.find(s => s && s.id === levelSkinId) || null;
  }
  if (!skinToApply && skinChoice && skinChoice !== 'random') {
    skinToApply = skinPool.find(s => s && s.id === skinChoice) || null;
  }
  if (!skinToApply && skinPool.length) {
    const kidPool = skinPool.filter(s => !kidUnsafeIds.has(String(s?.id || '')));
    skinToApply = randPick(kidPool.length ? kidPool : skinPool);
  }
  return skinToApply;
}
