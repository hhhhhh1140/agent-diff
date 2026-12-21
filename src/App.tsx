import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import type { WorkspaceInfo, WorkspaceStatePayload } from '../shared/types';
import { api } from './api/client';
import { TopBar } from './components/TopBar';
import { TimelineSidebar } from './components/TimelineSidebar';
import { OperationDetail } from './components/OperationDetail';
import type { DiffViewMode } from './components/DiffViewer';
import { WorkspaceModal } from './components/WorkspaceModal';
import { IntegrationModal } from './components/IntegrationModal';

interface ToastMessage {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

export default function App() {
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('ws_demo');
  const [state, setState] = useState<WorkspaceStatePayload | null>(null);
  const [selectedOpId, setSelectedOpId] = useState<string | null>(null);
  const [selectedView, setSelectedView] = useState<'operation' | 'baseline'>('operation');
  const [selectedFileFilter, setSelectedFileFilter] = useState<string | null>(null);
  const [diffViewMode, setDiffViewMode] = useState<DiffViewMode>('split');
  const [busy, setBusy] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [integrationOpen, setIntegrationOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    const id = Date.now();
    setToast({ id, kind, text });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3200);
  }, []);

  const refreshWorkspaces = useCallback(async () => {
    const res = await api.listWorkspaces();
    setWorkspaces(res.workspaces);
    return res.workspaces;
  }, []);

  // Load workspace list on mount
  useEffect(() => {
    refreshWorkspaces()
      .then((list) => {
        if (list.length > 0 && !list.some((w) => w.id === activeWorkspaceId)) {
          setActiveWorkspaceId(list[0].id);
        }
      })
      .catch((err) => showToast('error', (err as Error).message));
  }, [refreshWorkspaces, showToast]);

  // Subscribe to SSE stream for active workspace
  useEffect(() => {
    if (!activeWorkspaceId) return;

    let cancelled = false;
    api
      .getState(activeWorkspaceId)
      .then((payload) => {
        if (cancelled) return;
        setState(payload);
        // Auto-select first pending op or latest op
        const firstPending = payload.operations.find((o) => o.status === 'pending');
        const initialOp = firstPending ?? payload.operations[0] ?? null;
        setSelectedOpId(initialOp?.id ?? null);
        setSelectedView('operation');
      })
      .catch((err) => {
        if (!cancelled) showToast('error', (err as Error).message);
      });

    const unsubscribe = api.subscribeWorkspace(activeWorkspaceId, (payload) => {
      if (cancelled) return;
      setState(payload);
      setWorkspaces((prev) =>
        prev.map((w) => (w.id === payload.workspace.id ? payload.workspace : w)),
      );
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [activeWorkspaceId, showToast]);

  const selectedOperation = useMemo(() => {
    if (!state || !selectedOpId) return null;
    return state.operations.find((op) => op.id === selectedOpId) ?? null;
  }, [state, selectedOpId]);

  // Keyboard shortcuts: j/k navigate operations, s/u switch split/unified
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 's' || e.key === 'S') {
        setDiffViewMode('split');
      } else if (e.key === 'u' || e.key === 'U') {
        setDiffViewMode('unified');
      } else if ((e.key === 'j' || e.key === 'k') && state && state.operations.length > 0) {
        const ordered = [
          ...state.operations.filter((o) => o.status === 'pending'),
          ...state.operations.filter((o) => o.status !== 'pending'),
        ];
        const idx = ordered.findIndex((o) => o.id === selectedOpId);
        const nextIdx =
          e.key === 'j'
            ? Math.min(ordered.length - 1, idx + 1)
            : Math.max(0, idx <= 0 ? 0 : idx - 1);
        setSelectedView('operation');
        setSelectedOpId(ordered[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state, selectedOpId]);

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      showToast('error', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAttachWorkspace = async (rootPath: string, name?: string) => {
    const payload = await api.attachWorkspace(rootPath, name);
    await refreshWorkspaces();
    setActiveWorkspaceId(payload.workspace.id);
    setState(payload);
    setSelectedView('baseline');
    setSelectedFileFilter(null);
    showToast('success', `已接入目录并开启实时监听: ${payload.workspace.name}`);
  };

  const handleToggleWatch = () =>
    runAction(async () => {
      if (!state) return;
      const next = !state.workspace.watching;
      const updated = await api.setWatching(state.workspace.id, next);
      setState(updated);
      showToast('success', next ? '已开启实时文件变更监听' : '已暂停实时文件监听');
    });

  const handleSimulateProposal = () =>
    runAction(async () => {
      if (!state) return;
      const res = await api.simulateProposal(state.workspace.id);
      setState(res.state);
      setSelectedView('operation');
      setSelectedOpId(res.operation.id);
      showToast('success', `收到新提议 #${res.operation.seq}: ${res.operation.title}`);
    });

  const handleResetDemo = () =>
    runAction(async () => {
      const updated = await api.resetDemo();
      setState(updated);
      const firstPending = updated.operations.find((o) => o.status === 'pending');
      setSelectedOpId(firstPending?.id ?? updated.operations[0]?.id ?? null);
      setSelectedView('operation');
      showToast('success', '沙盒演示工作区已恢复至初始状态');
    });

  const handleApprove = (opId: string, selectedFiles?: string[]) =>
    runAction(async () => {
      if (!state) return;
      const res = await api.approveOperation(state.workspace.id, opId, selectedFiles);
      setState(res.state);
      setSelectedOpId(res.operation.id);
      showToast('success', `已批准并执行 #${res.operation.seq}，前置快照已保存`);
    });

  const handleApproveAll = () =>
    runAction(async () => {
      if (!state) return;
      const res = await api.approveAll(state.workspace.id);
      setState(res.state);
      showToast('success', `已全部批准并执行 ${res.operations.length} 项提议`);
    });

  const handleReject = (opId: string) =>
    runAction(async () => {
      if (!state) return;
      const res = await api.rejectOperation(state.workspace.id, opId);
      setState(res.state);
      showToast('success', `已拒绝提议 #${res.operation.seq}，磁盘文件未受影响`);
    });

  const handleUndo = (opId: string) =>
    runAction(async () => {
      if (!state) return;
      const res = await api.undoOperation(state.workspace.id, opId);
      setState(res.state);
      showToast('success', `已撤销步骤 #${res.operation.seq}，本地文件已恢复`);
    });

  const handleRedo = (opId: string) =>
    runAction(async () => {
      if (!state) return;
      const res = await api.redoOperation(state.workspace.id, opId);
      setState(res.state);
      showToast('success', `已重做步骤 #${res.operation.seq}`);
    });

  const handleUndoFile = (opId: string, path: string) =>
    runAction(async () => {
      if (!state) return;
      const res = await api.undoSingleFile(state.workspace.id, opId, path);
      setState(res.state);
      showToast('success', `已单独撤销文件 ${path}`);
    });

  const handleRollback = (targetOpId: string | 'baseline') =>
    runAction(async () => {
      if (!state) return;
      const res = await api.rollbackToCheckpoint(state.workspace.id, targetOpId);
      setState(res.state);
      setSelectedView('operation');
      setSelectedOpId(res.operation.id);
      showToast('success', `${res.operation.title} 完成`);
    });

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#0b0e14] text-slate-100">
      <TopBar
        workspaces={workspaces}
        activeWorkspace={state?.workspace ?? null}
        onSelectWorkspace={setActiveWorkspaceId}
        onOpenAttachModal={() => setAttachOpen(true)}
        onOpenIntegrationModal={() => setIntegrationOpen(true)}
        onToggleWatch={handleToggleWatch}
        onSimulateProposal={handleSimulateProposal}
        onResetDemo={handleResetDemo}
        busy={busy}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <TimelineSidebar
          operations={state?.operations ?? []}
          fileTree={state?.fileTree ?? []}
          baselineDiffs={state?.baselineDiffs ?? []}
          selectedOpId={selectedOpId}
          selectedView={selectedView}
          selectedFileFilter={selectedFileFilter}
          onSelectOperation={(opId) => {
            setSelectedView('operation');
            setSelectedOpId(opId);
          }}
          onSelectBaseline={(filePath) => {
            setSelectedView('baseline');
            setSelectedFileFilter(filePath ?? null);
          }}
          onApproveAll={handleApproveAll}
          onRollbackToBaseline={() => handleRollback('baseline')}
          busy={busy}
        />

        {state ? (
          <OperationDetail
            workspace={state.workspace}
            operation={selectedOperation}
            viewMode={selectedView}
            baselineDiffs={state.baselineDiffs}
            selectedFileFilter={selectedFileFilter}
            diffViewMode={diffViewMode}
            onDiffViewModeChange={setDiffViewMode}
            onApprove={handleApprove}
            onReject={handleReject}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onUndoFile={handleUndoFile}
            onRollbackToOp={handleRollback}
            onClearFileFilter={() => setSelectedFileFilter(null)}
            busy={busy}
          />
        ) : (
          <main className="flex flex-1 items-center justify-center text-xs text-slate-400">
            正在连接本地 Agent Diff 引擎...
          </main>
        )}
      </div>

      {/* Bottom Status Bar */}
      <footer className="flex h-7 shrink-0 items-center justify-between gap-4 border-t border-slate-800/90 bg-[#0a0d14] px-4 text-[11px] whitespace-nowrap text-slate-500">
        <div className="flex min-w-0 items-center gap-4">
          {state && (
            <>
              <span className="truncate font-mono text-slate-400">
                {state.workspace.rootPath}
              </span>
              <span className="shrink-0">文件数: {state.workspace.stats.totalFiles}</span>
              <span className="shrink-0 text-amber-400/90">
                待审: {state.workspace.stats.pending}
              </span>
              <span className="shrink-0 text-emerald-400/90">
                已执行: {state.workspace.stats.applied}
              </span>
              <span className="shrink-0 text-violet-400/90">
                已撤销: {state.workspace.stats.reverted}
              </span>
            </>
          )}
        </div>
        <div className="hidden shrink-0 items-center gap-2 lg:flex">
          <span>快捷键:</span>
          <kbd className="rounded border border-slate-700 bg-slate-800/80 px-1 font-mono text-[10px] text-slate-300">
            J / K
          </kbd>
          <span>切换步骤</span>
          <kbd className="rounded border border-slate-700 bg-slate-800/80 px-1 font-mono text-[10px] text-slate-300">
            S / U
          </kbd>
          <span>双栏 / 单栏对比</span>
        </div>
      </footer>

      <WorkspaceModal
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        onAttach={handleAttachWorkspace}
      />

      <IntegrationModal
        open={integrationOpen}
        workspace={state?.workspace ?? null}
        onClose={() => setIntegrationOpen(false)}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-10 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur-md ${
            toast.kind === 'success'
              ? 'border-emerald-500/40 bg-[#101c1c]/95 text-emerald-200'
              : 'border-rose-500/40 bg-[#1e1218]/95 text-rose-200'
          }`}
        >
          {toast.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-400" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
