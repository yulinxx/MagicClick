import { describe, expect, it, vi } from 'vitest';
import { createHttpProgressAdapter } from '../../src/adapters/http-progress';

describe('HTTP 进度适配器', () => {
  it('提交事件时带 Bearer token，并以服务端返回快照为准', async () => {
    const serverSnapshot = { version: 7, coins: 42, stars: { 'lv-1': 2 }, updatedAt: 1 };
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: async () => serverSnapshot
    } as Response));
    const adapter = createHttpProgressAdapter({
      baseUrl: 'https://api.example.test/v1/',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      getToken: () => 'token-abc'
    });

    const result = await adapter.commit('child-1', { id: 'evt-1', type: 'answer', payload: { coins: 5 } });
    expect(result).toEqual(serverSnapshot);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.test/v1/progress/child-1/events');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer token-abc');
    expect(JSON.parse(String(init.body))).toMatchObject({ id: 'evt-1', type: 'answer' });
  });

  it('非 2xx 明确失败，不把本地值伪装成权威结果', async () => {
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) } as Response));
    const adapter = createHttpProgressAdapter({ baseUrl: 'https://api.example.test', fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(adapter.load('child-1')).rejects.toThrow(/load failed: 401/);
  });
});
