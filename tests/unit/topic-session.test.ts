import { describe, expect, it } from 'vitest';
import { createTopicSession } from '../../src/app/game/topic-session';

describe('topic-session', () => {
  it('tracks request lifecycle and invalidates previous', () => {
    const ts = createTopicSession();
    const r1 = ts.beginTopicRequest('t1');
    expect(r1.trace.phase).toBe('loading');
    expect(ts.getTopicRequestDiagnostics()?.id).toBe(r1.requestId);

    const r2 = ts.beginTopicRequest('t2');
    expect(r2.requestId).toBeGreaterThan(r1.requestId);
    // previous should be cancelled/superseded
    const diag = ts.getTopicRequestDiagnostics();
    expect(diag?.topicId).toBe('t2');
    expect(diag?.phase).toBe('loading');
  });

  it('markPhase sets finishedAt for terminal states', () => {
    const ts = createTopicSession();
    const r = ts.beginTopicRequest('t1');
    ts.markPhase(r.trace, 'started');
    expect(r.trace.phase).toBe('started');
    expect(r.trace.finishedAt).not.toBeNull();
  });

  it('invalidateTopicRequests cancels loading request', () => {
    const ts = createTopicSession();
    const r = ts.beginTopicRequest('t1');
    ts.invalidateTopicRequests('exit');
    const diag = ts.getTopicRequestDiagnostics();
    expect(diag?.phase).toBe('cancelled');
    expect(diag?.reason).toBe('exit');
  });
});
