/**
 * 服务端权威进度骨架（内存实现）。
 * 真实部署时由 NestJS + Prisma 提供同语义的仓库：
 * - 客户端只提交事件，不提交最终金币/星级/版本；
 * - 服务端按幂等键去重、自行计算奖励并递增版本；
 * - 客户端缓存仅用于离线展示，联网后必须以服务端快照覆盖。
 */

export interface ProgressSnapshot {
  version: number;
  coins: number;
  stars: Record<string, number>;
  updatedAt: number;
}

export interface ProgressEvent {
  /** 客户端生成的幂等键；重复提交同一事件不得重复发奖。 */
  id: string;
  type: 'answer' | 'level_complete';
  payload: {
    levelId?: string;
    coins?: number;
    stars?: number;
    correct?: boolean;
  };
}

const EMPTY = (): ProgressSnapshot => ({ version: 0, coins: 0, stars: {}, updatedAt: 0 });

export class ProgressAuthority {
  private readonly records = new Map<string, { snapshot: ProgressSnapshot; seen: Set<string> }>();

  load(profileId: string): ProgressSnapshot {
    const record = this.records.get(profileId);
    return record ? { ...record.snapshot, stars: { ...record.snapshot.stars } } : EMPTY();
  }

  commit(profileId: string, event: ProgressEvent): ProgressSnapshot {
    const record = this.records.get(profileId) || { snapshot: EMPTY(), seen: new Set<string>() };
    if (record.seen.has(event.id)) return this.clone(record.snapshot);
    record.seen.add(event.id);

    const next = this.clone(record.snapshot);
    // 奖励上限由服务端决定；客户端传来的数值只能作为提示，不能作为最终账本。
    const coinHint = Math.max(0, Math.min(10, Math.floor(event.payload.coins || 0)));
    if (event.payload.correct === true || event.type === 'level_complete') next.coins += coinHint || 1;
    if (event.type === 'level_complete' && event.payload.levelId) {
      const stars = Math.max(0, Math.min(3, Math.floor(event.payload.stars || 0)));
      next.stars[event.payload.levelId] = Math.max(next.stars[event.payload.levelId] || 0, stars);
    }
    next.version += 1;
    next.updatedAt = Date.now();

    record.snapshot = next;
    this.records.set(profileId, record);
    return this.clone(next);
  }

  private clone(snapshot: ProgressSnapshot): ProgressSnapshot {
    return { ...snapshot, stars: { ...snapshot.stars } };
  }
}

export function createMemoryProgressAuthority(): ProgressAuthority {
  return new ProgressAuthority();
}
