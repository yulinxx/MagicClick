export type SkinSpawnPolicy = {
  motion: string;
  downFlow: boolean;
  scatter: boolean;
  decor: {
    rain: { type: string; count: number } | null;
    floor: { items: unknown[]; motion: string } | null;
  };
};

function asObj(v: unknown): Record<string, unknown> | null {
  return (v && typeof v === 'object' && !Array.isArray(v)) ? (v as Record<string, unknown>) : null;
}

/** Normalize a skin definition into the spawn behavior policy consumed by the engine. Pure. */
export function resolveSkinPolicy(skin: unknown): SkinSpawnPolicy {
  const src = asObj(skin) || {};
  const policy = asObj(src.spawnPolicy) || {};
  const decor = asObj(src.decor) || {};
  const motion = String(src.motion || '');
  const flow = String(policy.flow || '');
  const scatter = policy.scatter === true;
  const downFlow = flow === 'down';
  const rain = asObj(decor.rain);
  const floor = asObj(decor.floor);
  const floorItems = Array.isArray(floor?.items) ? (floor!.items as unknown[]) : null;
  return {
    motion,
    downFlow,
    scatter,
    decor: {
      rain: rain ? { type: String(rain.type || 'snow'), count: Number(rain.count) || 14 } : null,
      floor: (floorItems && floorItems.length)
        ? { items: floorItems, motion: String(floor!.motion || 'sway') }
        : null
    }
  };
}
