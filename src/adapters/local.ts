// 默认（静态站）平台适配器：全部为本地/空实现。
// 动态化接入时只需在组合根替换这些对象，业务模块无需改动。
import type { AdsPort, AdPlacement, AuthPort, AuthSession, EntitlementSnapshot, StoragePort, TelemetryPort, TelemetryEvent } from '../ports/platform';
import type { ProgressEvent, ProgressPort, ProgressSnapshot } from '../ports/progress';

export function createLocalStorageAdapter(): StoragePort {
  const store = globalThis.localStorage;
  return {
    get: key => { try { return store ? store.getItem(key) : null; } catch { return null; } },
    set: (key, value) => { try { store?.setItem(key, value); } catch { /* 隐私模式下静默 */ } },
    remove: key => { try { store?.removeItem(key); } catch { /* noop */ } }
  };
}

export function createAnonymousAuthPort(): AuthPort {
  const free: EntitlementSnapshot = { tier: 'free', version: 1 };
  return {
    currentSession: () => null,
    entitlements: () => free,
    signInWithEmail: async () => { throw new Error('静态版本未接入账号服务'); },
    signOut: async () => {},
    isPremium: () => false
  };
}

export function createDisabledAdsPort(): AdsPort {
  return {
    enabled: () => false,
    show: async () => false,
    hide: () => {},
    setConsent: () => {}
  };
}

export function createConsoleTelemetryPort(): TelemetryPort {
  let consent = false;
  return {
    setConsent: granted => { consent = granted; },
    track: (event: TelemetryEvent, props) => { if (consent) console.debug('[telemetry]', event, props || {}); },
    error: (error, context) => console.error('[telemetry:error]', error, context || {})
  };
}

/**
 * 离线缓存进度端口：仅用于未接入服务端的静态站。
 * 它不是权威账本；联网环境必须换成 createHttpProgressAdapter()，并由服务端快照覆盖本地缓存。
 */
export function createOfflineProgressCache(storage: StoragePort): ProgressPort {
  const key = 'funnytype_progress_cache_v1';
  const empty = (): ProgressSnapshot => ({ version: 0, coins: 0, stars: {}, updatedAt: 0 });
  const read = (): ProgressSnapshot => {
    const raw = storage.get(key);
    if (!raw) return empty();
    try { return { ...empty(), ...JSON.parse(raw) }; } catch { return empty(); }
  };
  return {
    async load() { return read(); },
    async commit(_profileId: string, event: ProgressEvent) {
      const next = read();
      if (event.type === 'level_complete' && event.payload.levelId) {
        const stars = Math.max(0, Math.min(3, Math.floor(event.payload.stars || 0)));
        next.stars[event.payload.levelId] = Math.max(next.stars[event.payload.levelId] || 0, stars);
      }
      next.coins += Math.max(0, Math.min(10, Math.floor(event.payload.coins || 0)));
      next.version += 1;
      next.updatedAt = Date.now();
      storage.set(key, JSON.stringify(next));
      return next;
    }
  };
}

export interface PlatformServices {
  storage: StoragePort;
  auth: AuthPort;
  ads: AdsPort;
  telemetry: TelemetryPort;
}

export function createLocalServices(): PlatformServices {
  return {
    storage: createLocalStorageAdapter(),
    auth: createAnonymousAuthPort(),
    ads: createDisabledAdsPort(),
    telemetry: createConsoleTelemetryPort()
  };
}
