import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Clock,
  FolderGit2,
  History,
  Redo2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import type { AgentOperation, FileDiff, WorkspaceInfo } from '../../shared/types';
import { DiffViewer, type DiffViewMode } from './DiffViewer';

interface OperationDetailProps {
  workspace: WorkspaceInfo;
  operation: AgentOperation | null;
  viewMode: 'operation' | 'baseline';
  baselineDiffs: FileDiff[];
  selectedFileFilter: string | null;
  diffViewMode: DiffViewMode;
  onDiffViewModeChange: (mode: DiffViewMode) => void;
  onApprove: (opId: string, selectedFiles?: string[]) => void;
  onReject: (opId: string) => void;
  onUndo: (opId: string) => void;
  onRedo: (opId: string) => void;
  onUndoFile: (opId: string, path: string) => void;
  onRollbackToOp: (targetOpId: string | 'baseline') => void;
  onClearFileFilter: () => void;
  busy: boolean;
}

export function OperationDetail({
  workspace,
  operation,
  viewMode,
  baselineDiffs,
  selectedFileFilter,
  diffViewMode,
  onDiffViewModeChange,
  onApprove,
  onReject,
  onUndo,
  onRedo,
  onUndoFile,
  onRollbackToOp,
  onClearFileFilter,
  busy,
}: OperationDetailProps) {
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (operation && operation.status === 'pending') {
      setSelectedFiles(new Set(operation.files.map((f) => f.path)));
    }
  }, [operation?.id, operation?.status, operation?.files.length]);

  const toggleSelectFile = (path: string) => {
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  if (viewMode === 'baseline') {
    const filteredDiffs = selectedFileFilter
      ? baselineDiffs.filter((d) => d.path === selectedFileFilter)
      : baselineDiffs;

    return (
      <main className="flex-1 overflow-y-auto bg-[#0b0e14] p-6">
        <div className="mx-auto max-w-6xl space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-800/90 bg-[#101520] p-5">
            <div>
              <div className="flex items-center gap-2 text-xs text-indigo-300">
                <FolderGit2 className="h-4 w-4" />
                <span>工作区累计变更视图</span>
                {selectedFileFilter && (
                  <button
                    type="button"
                    onClick={onClearFileFilter}
                    className="ml-2 inline-flex items-center gap-1 rounded-full bg-indigo-500/20 px-2 py-0.5 text-[11px] text-indigo-200 hover:bg-indigo-500/30"
                  >
                    筛选: {selectedFileFilter}
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <h1 className="mt-1.5 text-lg font-semibold text-white">
                {workspace.name} — 相对初始基线的全部差异
              </h1>
              <p className="mt-1 font-mono text-xs text-slate-400">
                {workspace.rootPath}
              </p>
            </div>

            <button
              type="button"
              disabled={busy || baselineDiffs.length === 0}
              onClick={() => onRollbackToOp('baseline')}
              className="inline-flex items-center gap-2 rounded-lg border border-violet-500/40 bg-violet-500/15 px-3.5 py-2 text-xs font-medium text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              全部回滚至初始基线
            </button>
          </div>

          <DiffViewer
            files={filteredDiffs}
            viewMode={diffViewMode}
            onViewModeChange={onDiffViewModeChange}
            emptyMessage={
              selectedFileFilter
                ? `文件 ${selectedFileFilter} 相对初始基线暂无已落盘改动。`
                : '当前工作区与初始基线完全一致，没有任何文件差异。'
            }
          />
        </div>
      </main>
    );
  }

  if (!operation) {
    return (
      <main className="flex flex-1 items-center justify-center bg-[#0b0e14] p-8">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-[#121723] text-indigo-400">
            <History className="h-6 w-6" />
          </div>
          <h2 className="text-base font-semibold text-slate-100">
            选择左侧任意操作以查看可视化 Diff
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-400">
            你可以审批待执行的 AI 提议、对比任意一步的精确代码差异，或随时对单文件、单步骤乃至整个工作区执行时光机回滚。
          </p>
        </div>
      </main>
    );
  }

  const isPending = operation.status === 'pending';
  const isApplied = operation.status === 'applied';
  const isReverted = operation.status === 'reverted';
  const isMultiSelectable = isPending && operation.files.length > 1;
  const approveDisabled =
    busy ||
    (isPending &&
      operation.files.length > 0 &&
      !operation.command &&
      selectedFiles.size === 0);

  return (
    <main className="flex-1 overflow-y-auto bg-[#0b0e14] p-6">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header Card */}
        <section className="rounded-2xl border border-slate-800/90 bg-[#101520] p-5 shadow-lg shadow-black/20">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-slate-800/90 px-2 py-0.5 font-mono text-xs font-semibold text-slate-300">
                  STEP #{operation.seq}
                </span>

                {isPending && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300 ring-1 ring-inset ring-amber-500/30">
                    <Clock className="h-3 w-3" />
                    等待人工审批预览
                  </span>
                )}
                {isApplied && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300 ring-1 ring-inset ring-emerald-500/30">
                    <Check className="h-3 w-3" />
                    已写入磁盘并记录快照
                  </span>
                )}
                {isReverted && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-0.5 text-xs font-medium text-violet-300 ring-1 ring-inset ring-violet-500/30">
                    <RotateCcw className="h-3 w-3" />
                    已撤销（支持重做）
                  </span>
                )}
                {operation.status === 'rejected' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-700/60 px-2.5 py-0.5 text-xs font-medium text-slate-300">
                    <X className="h-3 w-3" />
                    已拒绝，未触碰本地文件
                  </span>
                )}
              </div>

              <h1 className="mt-2.5 text-lg font-semibold tracking-tight text-white">
                {operation.title}
              </h1>

              <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Bot className="h-3.5 w-3.5 text-indigo-400" />
                  {operation.agentName}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {new Date(operation.createdAt).toLocaleString('zh-CN')}
                </span>
                <span className="font-mono text-[11px]">
                  <span className="text-emerald-400">+{operation.stats.additions}</span>
                  {' / '}
                  <span className="text-rose-400">-{operation.stats.deletions}</span>
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {isPending && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onReject(operation.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-40"
                  >
                    <X className="h-3.5 w-3.5" />
                    拒绝提议
                  </button>
                  <button
                    type="button"
                    disabled={approveDisabled}
                    onClick={() =>
                      onApprove(
                        operation.id,
                        isMultiSelectable ? [...selectedFiles] : undefined,
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-emerald-600/25 transition hover:bg-emerald-500 disabled:opacity-40"
                  >
                    <Check className="h-4 w-4" />
                    {isMultiSelectable && selectedFiles.size < operation.files.length
                      ? `仅批准已选 (${selectedFiles.size}/${operation.files.length})`
                      : '批准并执行'}
                  </button>
                </>
              )}

              {isApplied && (
                <>
                  {operation.files.length > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onUndo(operation.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-medium text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      撤销此步操作
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRollbackToOp(operation.id)}
                    title="将整个工作区文件状态精确还原到执行完此步骤后的快照"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 px-3.5 py-2 text-xs font-medium text-violet-200 transition hover:bg-violet-500/25 disabled:opacity-40"
                  >
                    <History className="h-3.5 w-3.5" />
                    时光机回滚至此节点
                  </button>
                </>
              )}

              {isReverted && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRedo(operation.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/50 bg-indigo-500/20 px-4 py-2 text-xs font-medium text-indigo-100 transition hover:bg-indigo-500/30 disabled:opacity-40"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                  重做此步变更 (Redo)
                </button>
              )}
            </div>
          </div>

          {/* Rationale + Risk Grid */}
          <div className="mt-4 grid gap-3 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-800/80 bg-[#0b0f17] p-3.5 lg:col-span-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                AI 意图与变更说明
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                {operation.rationale}
              </p>
            </div>

            <RiskCard risk={operation.risk} />
          </div>
        </section>

        {/* Shell Command Inspector */}
        {operation.command && (
          <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0e131d]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-[#141a27] px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-amber-300">
                <Terminal className="h-4 w-4" />
                <span>Shell 命令{isPending ? '（待审批执行）' : '执行记录'}</span>
              </div>
              {operation.shellResult && (
                <div className="flex items-center gap-2 font-mono text-[11px]">
                  <span
                    className={`rounded px-1.5 py-0.5 font-semibold ${
                      operation.shellResult.exitCode === 0
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    Exit {operation.shellResult.exitCode ?? '?'}
                  </span>
                  <span className="text-slate-400">
                    {operation.shellResult.durationMs} ms
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-3 p-4 font-mono text-xs">
              <div className="rounded-lg border border-slate-800 bg-[#090c12] px-3.5 py-2.5 text-slate-100">
                <span className="mr-2 select-none text-emerald-400">$</span>
                {operation.command}
              </div>

              {operation.shellResult?.stdout && (
                <div>
                  <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">
                    STDOUT
                  </div>
                  <pre className="max-h-52 overflow-auto rounded-lg border border-slate-800/80 bg-[#090c12] p-3 text-[11px] leading-relaxed text-slate-300">
                    {operation.shellResult.stdout}
                  </pre>
                </div>
              )}

              {operation.shellResult?.stderr && (
                <div>
                  <div className="mb-1 text-[10px] uppercase tracking-wider text-rose-400">
                    STDERR
                  </div>
                  <pre className="max-h-40 overflow-auto rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 text-[11px] leading-relaxed text-rose-200">
                    {operation.shellResult.stderr}
                  </pre>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Diff Viewer */}
        <section>
          <DiffViewer
            files={operation.files}
            viewMode={diffViewMode}
            onViewModeChange={onDiffViewModeChange}
            selectable={isMultiSelectable}
            selectedFiles={selectedFiles}
            onToggleSelectFile={toggleSelectFile}
            canUndoFile={isApplied && operation.files.length > 0}
            onUndoFile={(path) => onUndoFile(operation.id, path)}
            busy={busy}
            emptyMessage={
              operation.command && isPending
                ? '该 Shell 命令尚未执行。批准执行后，Agent Diff 将自动对比执行前后的工作区快照并在此展示所有磁盘副作用 Diff。'
                : '该操作未产生文件内容变更。'
            }
          />
        </section>
      </div>
    </main>
  );
}

function RiskCard({ risk }: { risk: AgentOperation['risk'] }) {
  const styles =
    risk.level === 'high'
      ? {
          wrap: 'border-rose-500/40 bg-rose-500/[0.08]',
          title: 'text-rose-300',
          icon: <ShieldAlert className="h-4 w-4 text-rose-400" />,
          label: `高风险评估 (${risk.score}/100)`,
        }
      : risk.level === 'medium'
        ? {
            wrap: 'border-amber-500/35 bg-amber-500/[0.07]',
            title: 'text-amber-300',
            icon: <AlertTriangle className="h-4 w-4 text-amber-400" />,
            label: `中风险评估 (${risk.score}/100)`,
          }
        : {
            wrap: 'border-emerald-500/25 bg-emerald-500/[0.05]',
            title: 'text-emerald-300',
            icon: <ShieldCheck className="h-4 w-4 text-emerald-400" />,
            label: `低风险评估 (${risk.score}/100)`,
          };

  return (
    <div className={`rounded-xl border p-3.5 ${styles.wrap}`}>
      <div className={`flex items-center gap-1.5 text-xs font-semibold ${styles.title}`}>
        {styles.icon}
        <span>{styles.label}</span>
      </div>
      <ul className="mt-2 space-y-1 text-[11px] leading-snug text-slate-300">
        {risk.reasons.map((r, idx) => (
          <li key={idx} className="flex items-start gap-1.5">
            <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-current opacity-70" />
            <span>{r}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
