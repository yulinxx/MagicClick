import { buildNextTopic, computeSelectionId } from './topic-plan';
import type { TopicEntryPlan } from './topic-plan';
import type { TopicSession } from './topic-session';

export function finalizeTopicEntry(ctx: {
  topicSession: Pick<TopicSession, 'isCurrentRequest' | 'markPhase'>;
  requestId: number;
  requestTrace: any;
  topic: any;
  level: any;
  plan: TopicEntryPlan;
  items: any[];
  state: { set: (key: string, value: any) => void; applyScales: () => void };
  levelSelection: { set?: (id: string) => void } | null;
  startGame: () => any;
}): boolean {
  const { topicSession, requestId, requestTrace, topic, level, plan, items, state, levelSelection, startGame } = ctx;
  if (!topicSession.isCurrentRequest(requestId)) {
    topicSession.markPhase(requestTrace, 'cancelled', 'superseded-before-start');
    return false;
  }
  const nextTopic = buildNextTopic(topic, plan, items);
  state.set('currentTopic', nextTopic);
  state.set('language', nextTopic.lang);
  const selId = computeSelectionId(plan, level);
  if (levelSelection && levelSelection.set) levelSelection.set(selId);
  state.applyScales();
  topicSession.markPhase(requestTrace, 'starting');
  const started = startGame() !== false;
  topicSession.markPhase(requestTrace, started ? 'started' : 'start-exited', started ? null : 'start-rejected');
  return started;
}
