import { useState } from 'react';
import {
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  FileCode2,
  FileDiff as FileDiffIcon,
  FileMinus2,
  FilePlus2,
  Folder,
  FolderOpen,
  History,
  Layers,
  RotateCcw,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import type {
  AgentOperation,
  FileDiff,
  WorkspaceFileNode,
} from '../../shared/types';

export type SidebarTab = 'timeline' | 'files';

interface TimelineSidebarProps {
  operations: AgentOperation[];
  fileTree: WorkspaceFileNode[];
  baselineDiffs: FileDiff[];
  selectedOpId: string | null;
  selectedView: 'operation' | 'baseline';
  selectedFileFilter: string | null;
  onSelectOperation: (opId: string) => void;
  onSelectBaseline: (filePath?: string | null) => void;
  onApproveAll: () => void;
  onRollbackToBaseline: () => void;
  busy: boolean;
}

function OperationIcon({ kind }: { kind: AgentOperation['kind'] }) {
  switch (kind) {
    case 'file_create':
      return <FilePlus2 className="h-3.5 w-3.5 text-emerald-400" />;
    case 'file_delete':
      return <FileMinus2 className="h-3.5 w-3.5 text-rose-400" />;
    case 'multi_file':
      return <Layers className="h-3.5 w-3.5 text-indigo-400" />;
    case 'shell_command':
      return <Terminal className="h-3.5 w-3.5 text-amber-400" />;
    case 'external_change':
      return <Eye className="h-3.5 w-3.5 text-cyan-400" />;
    case 'rollback':
      return <History className="h-3.5 w-3.5 text-violet-400" />;
    default:
      return <FileCode2 className="h-3.5 w-3.5 text-sky-400" />;
  }
}

function RiskPill({ level }: { level: AgentOperation['risk']['level'] }) {
  if (level === 'high') {
    return (
      <span className="inline-flex items-center gap-0.5 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300 ring-1 ring-inset ring-rose-500/30">
        <ShieldAlert className="h-2.5 w-2.5" />
        高风险
      </span>
    );
  }
  if (level === 'medium') {
    return (
      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300 ring-1 ring-inset ring-amber-500/30">
        中风险
      </span>
    );
  }
  return (
    <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300/90 ring-1 ring-inset ring-emerald-500/20">
      低风险
    </span>
  );
}

function StatusTag({ status }: { status: AgentOperation['status'] }) {
  if (status === 'applied') {
    return (
      <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
        已生效
      </span>
    );
  }
  if (status === 'reverted') {
    return (
      <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300">
        已撤销
      </span>
    );
  }
  if (status === 'rejected') {
    return (
      <span className="rounded bg-slate-700/60 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
        已拒绝
      </span>
    );
  }
  return null;
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

export function TimelineSidebar({
  operations,
  fileTree,
  baselineDiffs,
  selectedOpId,
  selectedView,
  selectedFileFilter,
  onSelectOperation,
  onSelectBaseline,
  onApproveAll,
  onRollbackToBaseline,
  busy,
}: TimelineSidebarProps) {
  const [tab, setTab] = useState<SidebarTab>('timeline');

  const pendingOps = operations.filter((op) => op.status === 'pending');
  const historyOps = operations.filter((op) => op.status !== 'pending');

  return (
    <aside className="flex w-[340px] shrink-0 flex-col border-r border-slate-800/90 bg-[#0e121b]">
      {/* Tab Switcher */}
      <div className="flex border-b border-slate-800/90 p-2">
        <div className="grid w-full grid-cols-2 gap-1 rounded-lg bg-[#0a0d14] p-1">
          <button
            type="button"
            onClick={() => setTab('timeline')}
            className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
              tab === 'timeline'
                ? 'bg-[#171f2e] text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Clock className="h-3.5 w-3.5" />
            操作时间线
            {pendingOps.length > 0 && (
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-amber-300">
                {pendingOps.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('files')}
            className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
              tab === 'files'
                ? 'bg-[#171f2e] text-white shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileDiffIcon className="h-3.5 w-3.5" />
            目录树变更
            {baselineDiffs.length > 0 && (
              <span className="rounded-full bg-indigo-500/20 px-1.5 py-0.2 text-[10px] font-semibold text-indigo-300">
                {baselineDiffs.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3">
        {tab === 'timeline' ? (
          <div className="space-y-5">
            {/* Pending Approval Section */}
            <section>
              <div className="mb-2 flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]" />
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-amber-300/90">
                    待审批预览 ({pendingOps.length})
                  </h2>
                </div>
                {pendingOps.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onApproveAll}
                    className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-emerald-300 transition hover:bg-emerald-500/15 disabled:opacity-50"
                  >
                    <CheckCheck className="h-3 w-3" />
                    全部批准
                  </button>
                )}
              </div>

              {pendingOps.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800/90 bg-[#0b0f17] px-3 py-4 text-center text-xs text-slate-500">
                  暂无待审批的 AI 操作提议
                </div>
              ) : (
                <div className="space-y-2">
                  {pendingOps.map((op) => {
                    const active =
                      selectedView === 'operation' && selectedOpId === op.id;
                    return (
                      <button
                        key={op.id}
                        type="button"
                        onClick={() => onSelectOperation(op.id)}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          active
                            ? 'border-amber-500/70 bg-amber-500/[0.09] shadow-sm shadow-amber-500/10'
                            : 'border-amber-500/25 bg-[#121723] hover:border-amber-500/50 hover:bg-[#161d2c]'
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <OperationIcon kind={op.kind} />
                            <span className="font-mono text-[11px] text-slate-400">
                              #{op.seq}
                            </span>
                            <RiskPill level={op.risk.level} />
                          </div>
                          <div className="flex items-center gap-1 font-mono text-[11px]">
                            {op.stats.additions > 0 && (
                              <span className="text-emerald-400">
                                +{op.stats.additions}
                              </span>
                            )}
                            {op.stats.deletions > 0 && (
                              <span className="text-rose-400">
                                -{op.stats.deletions}
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="line-clamp-2 text-xs font-medium leading-snug text-slate-100">
                          {op.title}
                        </p>

                        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                          <span className="truncate">{op.agentName}</span>
                          <span className="shrink-0 font-mono text-[10px] text-slate-500">
                            {op.command
                              ? 'Shell'
                              : `${op.files.length} 个文件`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Executed Timeline Section */}
            <section>
              <div className="mb-2 flex items-center justify-between px-1">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  已执行时间线 ({historyOps.length})
                </h2>
                {baselineDiffs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSelectBaseline(null)}
                    className={`text-[11px] font-medium transition ${
                      selectedView === 'baseline'
                        ? 'text-indigo-300 underline'
                        : 'text-indigo-400/90 hover:text-indigo-300'
                    }`}
                  >
                    总计 Diff
                  </button>
                )}
              </div>

              {historyOps.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-800/90 bg-[#0b0f17] px-3 py-5 text-center text-xs text-slate-500">
                  批准任意提议或修改本地文件后，将在此记录操作快照
                </div>
              ) : (
                <div className="relative space-y-2 pl-4 before:absolute before:bottom-3 before:left-[7px] before:top-3 before:w-px before:bg-slate-800">
                  {historyOps.map((op) => {
                    const active =
                      selectedView === 'operation' && selectedOpId === op.id;
                    const dotColor =
                      op.status === 'applied'
                        ? op.kind === 'rollback'
                          ? 'bg-violet-400'
                          : 'bg-emerald-400'
                        : op.status === 'reverted'
                          ? 'bg-violet-400/60'
                          : 'bg-slate-600';

                    return (
                      <div key={op.id} className="relative">
                        <span
                          className={`absolute -left-[13px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-[#0e121b] ${dotColor}`}
                        />
                        <button
                          type="button"
                          onClick={() => onSelectOperation(op.id)}
                          className={`w-full rounded-xl border p-2.5 text-left transition ${
                            active
                              ? 'border-indigo-500/70 bg-indigo-500/10'
                              : 'border-slate-800/80 bg-[#121723]/80 hover:border-slate-700 hover:bg-[#161c2a]'
                          } ${op.status === 'rejected' ? 'opacity-60' : ''}`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              <OperationIcon kind={op.kind} />
                              <span className="font-mono text-[11px] text-slate-400">
                                #{op.seq}
                              </span>
                              <StatusTag status={op.status} />
                            </div>
                            <span className="font-mono text-[10px] text-slate-500">
                              {formatTime(op.resolvedAt || op.createdAt)}
                            </span>
                          </div>

                          <p
                            className={`line-clamp-2 text-xs font-medium leading-snug ${
                              op.status === 'reverted' || op.status === 'rejected'
                                ? 'text-slate-400 line-through'
                                : 'text-slate-100'
                            }`}
                          >
                            {op.title}
                          </p>

                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                            <span className="truncate">{op.agentName}</span>
                            <div className="flex items-center gap-1 font-mono text-[11px]">
                              {op.stats.additions > 0 && (
                                <span className="text-emerald-400">
                                  +{op.stats.additions}
                                </span>
                              )}
                              {op.stats.deletions > 0 && (
                                <span className="text-rose-400">
                                  -{op.stats.deletions}
                                </span>
                              )}
                            </div>
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : (
          /* Directory Tree Tab */
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => onSelectBaseline(null)}
              className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                selectedView === 'baseline' && !selectedFileFilter
                  ? 'border-indigo-500/70 bg-indigo-500/15 text-indigo-100'
                  : 'border-slate-800 bg-[#121723] text-slate-200 hover:border-slate-700'
              }`}
            >
              <div>
                <div className="text-xs font-medium">总计变更 Diff (相对基线)</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  {baselineDiffs.length > 0
                    ? `共 ${baselineDiffs.length} 个文件与初始基线不同`
                    : '工作区与初始基线完全一致'}
                </div>
              </div>
              <FileDiffIcon className="h-4 w-4 text-indigo-400" />
            </button>

            <div className="rounded-xl border border-slate-800/80 bg-[#0b0f17] p-2">
              {fileTree.length === 0 ? (
                <div className="px-2 py-4 text-center text-xs text-slate-500">
                  工作区暂无文件
                </div>
              ) : (
                <FileTreeNodes
                  nodes={fileTree}
                  depth={0}
                  selectedFileFilter={
                    selectedView === 'baseline' ? selectedFileFilter : null
                  }
                  onSelectFile={(node) => {
                    if (node.pendingOpId) {
                      onSelectOperation(node.pendingOpId);
                    } else {
                      onSelectBaseline(node.path);
                    }
                  }}
                />
              )}
            </div>
          </div>
        )}
      </div>

      {/* Footer: Time-Travel to Baseline */}
      <div className="border-t border-slate-800/90 bg-[#0b0e16] p-3">
        <button
          type="button"
          disabled={busy || baselineDiffs.length === 0}
          onClick={onRollbackToBaseline}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-700/80 bg-[#141a27] px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-violet-500/60 hover:bg-violet-500/15 hover:text-violet-200 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          时光机：一键还原至初始基线
        </button>
      </div>
    </aside>
  );
}

function FileTreeNodes({
  nodes,
  depth,
  selectedFileFilter,
  onSelectFile,
}: {
  nodes: WorkspaceFileNode[];
  depth: number;
  selectedFileFilter: string | null;
  onSelectFile: (node: WorkspaceFileNode) => void;
}) {
  const [closedDirs, setClosedDirs] = useState<Record<string, boolean>>({});

  return (
    <div className="space-y-0.5">
      {nodes.map((node) => {
        if (node.type === 'directory') {
          const isOpen = !closedDirs[node.path];
          return (
            <div key={node.path}>
              <button
                type="button"
                onClick={() =>
                  setClosedDirs((prev) => ({ ...prev, [node.path]: isOpen }))
                }
                style={{ paddingLeft: `${depth * 14 + 6}px` }}
                className="flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs text-slate-300 hover:bg-slate-800/60"
              >
                {isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                )}
                {isOpen ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-indigo-400/80" />
                ) : (
                  <Folder className="h-3.5 w-3.5 shrink-0 text-indigo-400/80" />
                )}
                <span className="truncate font-mono text-[12px]">{node.name}</span>
                {node.status === 'pending' && (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-amber-400" />
                )}
                {node.status !== 'clean' && node.status !== 'pending' && (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-indigo-400" />
                )}
              </button>
              {isOpen && node.children && (
                <FileTreeNodes
                  nodes={node.children}
                  depth={depth + 1}
                  selectedFileFilter={selectedFileFilter}
                  onSelectFile={onSelectFile}
                />
              )}
            </div>
          );
        }

        const isSelected = selectedFileFilter === node.path;
        const badge =
          node.status === 'pending'
            ? { label: '待审', cls: 'text-amber-300 bg-amber-500/15' }
            : node.status === 'added'
              ? { label: 'A', cls: 'text-emerald-300 bg-emerald-500/15' }
              : node.status === 'deleted'
                ? { label: 'D', cls: 'text-rose-300 bg-rose-500/15' }
                : node.status === 'modified'
                  ? { label: 'M', cls: 'text-sky-300 bg-sky-500/15' }
                  : null;

        return (
          <button
            key={node.path}
            type="button"
            onClick={() => onSelectFile(node)}
            style={{ paddingLeft: `${depth * 14 + 22}px` }}
            className={`flex w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-xs transition ${
              isSelected
                ? 'bg-indigo-500/20 text-white'
                : 'text-slate-300 hover:bg-slate-800/60'
            }`}
          >
            <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            <span
              className={`truncate font-mono text-[12px] ${
                node.status === 'deleted' ? 'text-rose-300/80 line-through' : ''
              }`}
            >
              {node.name}
            </span>
            {badge && (
              <span
                className={`ml-auto shrink-0 rounded px-1 py-0.2 font-mono text-[10px] font-semibold ${badge.cls}`}
              >
                {badge.label}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
