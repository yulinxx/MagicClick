/** 持久化端口：当前实现基于浏览器存储，未来可换成「本地缓存 + 服务端同步」。 */
export interface StoragePort {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface EntitlementSnapshot {
  tier: 'free' | 'supporter' | 'premium';
  /** 服务端签发的权益版本，客户端缓存只用于展示与预校验。 */
  version: number;
  expiresAt?: number;
}

export interface AuthUser {
  id: string;
  displayName?: string;
  locale?: string;
}

export interface AuthSession {
  user: AuthUser;
  accessToken?: string;
  expiresAt?: number;
}

/** 认证与权益端口：客户端永远不自行决定付费权益，只缓存服务端裁决。 */
export interface AuthPort {
  currentSession(): AuthSession | null;
  entitlements(): EntitlementSnapshot;
  signInWithEmail(email: string, password: string): Promise<AuthSession>;
  signOut(): Promise<void>;
  isPremium(): boolean;
}

export type AdPlacement = 'menu-banner' | 'end-screen' | 'pause-screen';

/** 广告端口：默认关闭；上线前必须接入隐私同意与未成年人保护策略。 */
export interface AdsPort {
  enabled(placement: AdPlacement): boolean;
  /** container 由平台适配器解释；领域端口不依赖 DOM 类型。 */
  show(placement: AdPlacement, container: unknown): Promise<boolean>;
  hide(placement: AdPlacement): void;
  setConsent(granted: boolean): void;
}

export type TelemetryEvent = 'app_ready' | 'game_start' | 'game_end' | 'purchase' | 'ad_impression';

/** 埋点与错误上报端口：默认只写 console，未取得同意前不得上报。 */
export interface TelemetryPort {
  setConsent(granted: boolean): void;
  track(event: TelemetryEvent, props?: Record<string, unknown>): void;
  error(error: unknown, context?: Record<string, unknown>): void;
}
