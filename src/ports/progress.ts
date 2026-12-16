/** 服务端权威进度的客户端端口。客户端只上传事件，不能自行裁决金币/星级。 */
export interface ProgressSnapshot {
  version: number;
  coins: number;
  stars: Record<string, number>;
  updatedAt: number;
}

export interface ProgressEvent {
  id: string;
  type: 'answer' | 'level_complete';
  payload: {
    levelId?: string;
    coins?: number;
    stars?: number;
    correct?: boolean;
  };
}

export interface ProgressPort {
  load(profileId: string): Promise<ProgressSnapshot>;
  commit(profileId: string, event: ProgressEvent): Promise<ProgressSnapshot>;
}
