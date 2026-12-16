export type TopicRequestTrace = {
  id: number;
  topicId: string | null;
  phase: 'loading' | 'starting' | 'started' | 'cancelled' | 'start-exited';
  reason: string | null;
  startedAt: number;
  finishedAt: number | null;
};

export function createTopicSession() {
  let topicRequestId = 0;
  let latestTopicRequest: TopicRequestTrace | null = null;

  function cancelTopicRequest(requestTrace: TopicRequestTrace | null, reason: string) {
    if (!requestTrace) return;
    if (requestTrace.phase !== 'loading' && requestTrace.phase !== 'starting') return;
    requestTrace.phase = 'cancelled';
    requestTrace.reason = reason || 'invalidated';
    requestTrace.finishedAt = Date.now();
  }

  function invalidateTopicRequests(reason?: string) {
    topicRequestId++;
    cancelTopicRequest(latestTopicRequest, reason || 'invalidated');
  }

  function getTopicRequestDiagnostics(): TopicRequestTrace | null {
    return latestTopicRequest ? { ...latestTopicRequest } : null;
  }

  function beginTopicRequest(topicId: string | null): { requestId: number; trace: TopicRequestTrace } {
    const requestId = ++topicRequestId;
    cancelTopicRequest(latestTopicRequest, 'superseded-by-new-entry');
    const trace: TopicRequestTrace = {
      id: requestId,
      topicId: topicId || null,
      phase: 'loading',
      reason: null,
      startedAt: Date.now(),
      finishedAt: null
    };
    latestTopicRequest = trace;
    return { requestId, trace };
  }

  function isCurrentRequest(requestId: number) {
    return requestId === topicRequestId;
  }

  return {
    invalidateTopicRequests,
    getTopicRequestDiagnostics,
    beginTopicRequest,
    isCurrentRequest,
    markPhase(trace: TopicRequestTrace | null, phase: TopicRequestTrace['phase'], reason?: string | null) {
      if (!trace) return;
      trace.phase = phase;
      if (reason) trace.reason = reason;
      if (phase === 'started' || phase === 'cancelled' || phase === 'start-exited') {
        trace.finishedAt = Date.now();
      }
    }
  };
}

export type TopicSession = ReturnType<typeof createTopicSession>;
