import type {
  AgentOperation,
  CreateProposalInput,
  WorkspaceInfo,
  WorkspaceStatePayload,
} from '../../shared/types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export const api = {
  listWorkspaces: () => requestJson<{ workspaces: WorkspaceInfo[] }>('/api/workspaces'),

  attachWorkspace: (rootPath: string, name?: string) =>
    requestJson<WorkspaceStatePayload>('/api/workspaces', {
      method: 'POST',
      body: JSON.stringify({ rootPath, name, watch: true }),
    }),

  resetDemo: () =>
    requestJson<WorkspaceStatePayload>('/api/workspaces/demo-reset', {
      method: 'POST',
    }),

  getState: (workspaceId: string) =>
    requestJson<WorkspaceStatePayload>(`/api/workspaces/${workspaceId}/state`),

  setWatching: (workspaceId: string, enabled: boolean) =>
    requestJson<WorkspaceStatePayload>(`/api/workspaces/${workspaceId}/watch`, {
      method: 'POST',
      body: JSON.stringify({ enabled }),
    }),

  createProposal: (workspaceId: string, input: CreateProposalInput) =>
    requestJson<{ operation: AgentOperation; state: WorkspaceStatePayload }>(
      `/api/workspaces/${workspaceId}/proposals`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    ),

  simulateProposal: (workspaceId: string) =>
    requestJson<{ operation: AgentOperation; state: WorkspaceStatePayload }>(
      `/api/workspaces/${workspaceId}/simulate`,
      { method: 'POST' },
    ),

  approveOperation: (workspaceId: string, opId: string, selectedFiles?: string[]) =>
    requestJson<{ operation: AgentOperation; state: WorkspaceStatePayload }>(
      `/api/workspaces/${workspaceId}/operations/${opId}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ selectedFiles }),
      },
    ),

  approveAll: (workspaceId: string) =>
    requestJson<{ operations: AgentOperation[]; state: WorkspaceStatePayload }>(
      `/api/workspaces/${workspaceId}/operations/approve-all`,
      { method: 'POST' },
    ),

  rejectOperation: (workspaceId: string, opId: string) =>
    requestJson<{ operation: AgentOperation; state: WorkspaceStatePayload }>(
      `/api/workspaces/${workspaceId}/operations/${opId}/reject`,
      { method: 'POST' },
    ),

  undoOperation: (workspaceId: string, opId: string) =>
    requestJson<{ operation: AgentOperation; state: WorkspaceStatePayload }>(
      `/api/workspaces/${workspaceId}/operations/${opId}/undo`,
      { method: 'POST' },
    ),

  redoOperation: (workspaceId: string, opId: string) =>
    requestJson<{ operation: AgentOperation; state: WorkspaceStatePayload }>(
      `/api/workspaces/${workspaceId}/operations/${opId}/redo`,
      { method: 'POST' },
    ),

  undoSingleFile: (workspaceId: string, opId: string, path: string) =>
    requestJson<{ operation: AgentOperation; state: WorkspaceStatePayload }>(
      `/api/workspaces/${workspaceId}/operations/${opId}/undo-file`,
      {
        method: 'POST',
        body: JSON.stringify({ path }),
      },
    ),

  rollbackToCheckpoint: (workspaceId: string, targetOpId: string | 'baseline') =>
    requestJson<{ operation: AgentOperation; state: WorkspaceStatePayload }>(
      `/api/workspaces/${workspaceId}/rollback`,
      {
        method: 'POST',
        body: JSON.stringify({ targetOpId }),
      },
    ),

  subscribeWorkspace: (
    workspaceId: string,
    onState: (state: WorkspaceStatePayload) => void,
  ) => {
    const es = new EventSource(`/api/workspaces/${workspaceId}/events`);
    es.onmessage = (event) => {
      try {
        const parsed = JSON.parse(event.data) as WorkspaceStatePayload;
        onState(parsed);
      } catch {
        // ignore malformed heartbeat
      }
    };
    return () => es.close();
  },
};
