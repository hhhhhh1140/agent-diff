import {
  Eye,
  EyeOff,
  FolderPlus,
  GitCompareArrows,
  PlugZap,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { WorkspaceInfo } from '../../shared/types';

interface TopBarProps {
  workspaces: WorkspaceInfo[];
  activeWorkspace: WorkspaceInfo | null;
  onSelectWorkspace: (id: string) => void;
  onOpenAttachModal: () => void;
  onOpenIntegrationModal: () => void;
  onToggleWatch: () => void;
  onSimulateProposal: () => void;
  onResetDemo: () => void;
  busy: boolean;
}

export function TopBar({
  workspaces,
  activeWorkspace,
  onSelectWorkspace,
  onOpenAttachModal,
  onOpenIntegrationModal,
  onToggleWatch,
  onSimulateProposal,
  onResetDemo,
  busy,
}: TopBarProps) {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#0e121b] px-4 py-2">
      {/* Left: Brand & Workspace Selector */}
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 shadow-md shadow-indigo-500/20">
            <GitCompareArrows className="h-4.5 w-4.5 text-white" />
          </div>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className="text-sm font-semibold tracking-tight text-white">
                Agent Diff
              </span>
              <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-indigo-300 ring-1 ring-inset ring-indigo-500/30">
                LOCAL
              </span>
            </div>
            <p className="hidden text-[11px] whitespace-nowrap text-slate-400 xl:block">
              AI 操作预览 · 可视化 Diff · 时光机撤销
            </p>
          </div>
        </div>

        <div className="mx-1 hidden h-6 w-px bg-slate-800 sm:block" />

        {/* Workspace Switcher */}
        <div className="flex items-center gap-2">
          <select
            value={activeWorkspace?.id ?? ''}
            onChange={(e) => onSelectWorkspace(e.target.value)}
            aria-label="切换工作区"
            className="max-w-[210px] truncate rounded-lg border border-slate-700/80 bg-[#151b28] px-2.5 py-1.5 text-xs font-medium text-slate-100 outline-none transition hover:border-slate-600 focus:border-indigo-500"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenAttachModal}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700/80 bg-[#151b28] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-indigo-500/60 hover:bg-indigo-500/10 hover:text-indigo-200"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            接入本地目录
          </button>
        </div>
      </div>

      {/* Right: Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {activeWorkspace && (
          <button
            type="button"
            disabled={busy}
            onClick={onToggleWatch}
            title="开启后可自动捕获外部编辑器或其他 AI Agent 直接对工作区磁盘做的修改并记录快照"
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              activeWorkspace.watching
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15'
                : 'border-slate-700/80 bg-[#151b28] text-slate-400 hover:text-slate-200'
            }`}
          >
            {activeWorkspace.watching ? (
              <>
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                <Eye className="h-3.5 w-3.5" />
                实时监听中
              </>
            ) : (
              <>
                <EyeOff className="h-3.5 w-3.5" />
                监听已暂停
              </>
            )}
          </button>
        )}

        <button
          type="button"
          disabled={busy || !activeWorkspace}
          onClick={onSimulateProposal}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-sm shadow-indigo-600/30 transition hover:bg-indigo-500 disabled:opacity-50"
        >
          <Sparkles className="h-3.5 w-3.5" />
          模拟 Agent 新提议
        </button>

        {activeWorkspace?.isDemo && (
          <button
            type="button"
            disabled={busy}
            onClick={onResetDemo}
            title="将沙盒演示目录恢复到初始状态并重新生成演示队列"
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700/80 bg-[#151b28] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-600 hover:text-white disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重置演示
          </button>
        )}

        <button
          type="button"
          onClick={onOpenIntegrationModal}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700/80 bg-[#151b28] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-violet-500/60 hover:bg-violet-500/10 hover:text-violet-200"
        >
          <PlugZap className="h-3.5 w-3.5" />
          API / CLI 接入
        </button>
      </div>
    </header>
  );
}
