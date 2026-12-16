import type { ProgressEvent, ProgressPort, ProgressSnapshot } from '../ports/progress';

export interface HttpProgressOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  getToken?: () => string | undefined;
}

/** 服务端权威适配器：所有写入都以服务端返回的快照为准。 */
export function createHttpProgressAdapter(options: HttpProgressOptions): ProgressPort {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const base = options.baseUrl.replace(/\/$/, '');
  const headers = () => {
    const token = options.getToken?.();
    return {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {})
    };
  };

  return {
    async load(profileId: string) {
      const res = await fetchImpl(`${base}/progress/${encodeURIComponent(profileId)}`, { headers: headers() });
      if (!res.ok) throw new Error(`[progress] load failed: ${res.status}`);
      return await res.json() as ProgressSnapshot;
    },
    async commit(profileId: string, event: ProgressEvent) {
      const res = await fetchImpl(`${base}/progress/${encodeURIComponent(profileId)}/events`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify(event)
      });
      if (!res.ok) throw new Error(`[progress] commit failed: ${res.status}`);
      return await res.json() as ProgressSnapshot;
    }
  };
}
