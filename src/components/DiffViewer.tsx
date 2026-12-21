import { useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Columns2,
  FileCode2,
  FileMinus2,
  FilePlus2,
  RotateCcw,
  Rows3,
  Square,
} from 'lucide-react';
import type { DiffLine, FileDiff } from '../../shared/types';

export type DiffViewMode = 'split' | 'unified';

interface DiffViewerProps {
  files: FileDiff[];
  viewMode: DiffViewMode;
  onViewModeChange: (mode: DiffViewMode) => void;
  selectable?: boolean;
  selectedFiles?: Set<string>;
  onToggleSelectFile?: (path: string) => void;
  canUndoFile?: boolean;
  onUndoFile?: (path: string) => void;
  busy?: boolean;
  emptyMessage?: string;
}

interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

function pairHunkLinesForSplit(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.type === 'context') {
      rows.push({ left: line, right: line });
      i++;
      continue;
    }

    const removes: DiffLine[] = [];
    const adds: DiffLine[] = [];
    while (i < lines.length && lines[i].type === 'remove') {
      removes.push(lines[i++]);
    }
    while (i < lines.length && lines[i].type === 'add') {
      adds.push(lines[i++]);
    }

    const count = Math.max(removes.length, adds.length);
    for (let k = 0; k < count; k++) {
      rows.push({
        left: removes[k] ?? null,
        right: adds[k] ?? null,
      });
    }
  }

  return rows;
}

function renderLineContent(line: DiffLine) {
  if (!line.segments || line.segments.length === 0) {
    return <span>{line.content || ' '}</span>;
  }

  const hlClass = line.type === 'add' ? 'diff-word-add' : 'diff-word-remove';
  return (
    <>
      {line.segments.map((seg, idx) =>
        seg.highlight ? (
          <span key={idx} className={hlClass}>
            {seg.text}
          </span>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}

function FileBadge({ changeType }: { changeType: FileDiff['changeType'] }) {
  if (changeType === 'added') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-inset ring-emerald-500/30">
        <FilePlus2 className="h-3 w-3" />
        新增
      </span>
    );
  }
  if (changeType === 'deleted') {
    return (
      <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-medium text-rose-300 ring-1 ring-inset ring-rose-500/30">
        <FileMinus2 className="h-3 w-3" />
        删除
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] font-medium text-amber-300 ring-1 ring-inset ring-amber-500/30">
      <FileCode2 className="h-3 w-3" />
      修改
    </span>
  );
}

export function DiffViewer({
  files,
  viewMode,
  onViewModeChange,
  selectable = false,
  selectedFiles,
  onToggleSelectFile,
  canUndoFile = false,
  onUndoFile,
  busy = false,
  emptyMessage = '该操作未产生文件内容变更。',
}: DiffViewerProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const toggleCollapse = (path: string) => {
    setCollapsed((prev) => ({ ...prev, [path]: !prev[path] }));
  };

  if (files.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 bg-[#0e131d] px-6 py-10 text-center text-sm text-slate-400">
        {emptyMessage}
      </div>
    );
  }

  const totalAdditions = files.reduce((acc, f) => acc + f.additions, 0);
  const totalDeletions = files.reduce((acc, f) => acc + f.deletions, 0);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span className="font-medium text-slate-200">
            变更文件 ({files.length})
          </span>
          <span className="font-mono text-emerald-400">+{totalAdditions}</span>
          <span className="font-mono text-rose-400">-{totalDeletions}</span>
          {selectable && selectedFiles && (
            <span className="rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] text-indigo-300 ring-1 ring-inset ring-indigo-500/30">
              已勾选 {selectedFiles.size} / {files.length} 个文件执行
            </span>
          )}
        </div>

        <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#0e131c] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => onViewModeChange('split')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
              viewMode === 'split'
                ? 'bg-indigo-500/20 text-indigo-200 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            双栏对比
          </button>
          <button
            type="button"
            onClick={() => onViewModeChange('unified')}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
              viewMode === 'unified'
                ? 'bg-indigo-500/20 text-indigo-200 shadow-sm'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Rows3 className="h-3.5 w-3.5" />
            单栏对比
          </button>
        </div>
      </div>

      {/* File Diff Cards */}
      {files.map((file) => {
        const isCollapsed = Boolean(collapsed[file.path]);
        const isSelected = !selectedFiles || selectedFiles.has(file.path);

        return (
          <div
            key={file.path}
            className={`overflow-hidden rounded-xl border transition ${
              file.reverted
                ? 'border-slate-800/70 bg-[#0f131c]/70 opacity-75'
                : isSelected
                  ? 'border-slate-800 bg-[#111622]'
                  : 'border-slate-800/60 bg-[#0d111a] opacity-60'
            }`}
          >
            {/* File Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-[#141a27] px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                {selectable && onToggleSelectFile && (
                  <button
                    type="button"
                    onClick={() => onToggleSelectFile(file.path)}
                    title="勾选或取消将此文件纳入本次批准"
                    className="text-indigo-400 hover:text-indigo-300"
                  >
                    {isSelected ? (
                      <CheckSquare className="h-4 w-4" />
                    ) : (
                      <Square className="h-4 w-4 text-slate-500" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => toggleCollapse(file.path)}
                  className="text-slate-400 hover:text-slate-200"
                >
                  {isCollapsed ? (
                    <ChevronRight className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>

                <FileBadge changeType={file.changeType} />

                <span
                  className={`truncate font-mono text-xs font-medium ${
                    file.reverted ? 'text-slate-400 line-through' : 'text-slate-100'
                  }`}
                >
                  {file.path}
                </span>

                {file.reverted && (
                  <span className="rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-300 ring-1 ring-inset ring-violet-500/30">
                    已单文件撤销
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5 font-mono text-xs">
                  {file.additions > 0 && (
                    <span className="text-emerald-400">+{file.additions}</span>
                  )}
                  {file.deletions > 0 && (
                    <span className="text-rose-400">-{file.deletions}</span>
                  )}
                </div>

                {canUndoFile && onUndoFile && !file.reverted && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onUndoFile(file.path)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-800/70 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-amber-500/50 hover:bg-amber-500/15 hover:text-amber-200 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    撤销此文件
                  </button>
                )}
              </div>
            </div>

            {/* File Hunks */}
            {!isCollapsed && (
              <div className="overflow-x-auto font-mono text-[12px] leading-[1.6]">
                {file.isBinary ? (
                  <div className="px-4 py-5 text-xs text-slate-400">
                    二进制文件，暂不支持文本行级对比。
                  </div>
                ) : file.hunks.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-slate-400">
                    文件内容无差异（可能为空文件或仅权限变更）。
                  </div>
                ) : viewMode === 'unified' ? (
                  <table className="w-full border-collapse">
                    <tbody>
                      {file.hunks.map((hunk, hIdx) => (
                        <FragmentHunkUnified key={hIdx} hunk={hunk} />
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full table-fixed border-collapse">
                    <colgroup>
                      <col className="w-11" />
                      <col className="w-5" />
                      <col className="w-[calc(50%-4rem)]" />
                      <col className="w-11" />
                      <col className="w-5" />
                      <col className="w-[calc(50%-4rem)]" />
                    </colgroup>
                    <tbody>
                      {file.hunks.map((hunk, hIdx) => (
                        <FragmentHunkSplit key={hIdx} hunk={hunk} />
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function FragmentHunkUnified({ hunk }: { hunk: FileDiff['hunks'][number] }) {
  return (
    <>
      <tr className="bg-indigo-500/[0.08] text-indigo-300/90">
        <td colSpan={4} className="border-y border-slate-800/70 px-3 py-1 text-[11px]">
          {hunk.header}
        </td>
      </tr>
      {hunk.lines.map((line, lIdx) => {
        const rowClass =
          line.type === 'add'
            ? 'diff-row-add'
            : line.type === 'remove'
              ? 'diff-row-remove'
              : '';
        const marker = line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ';
        const markerColor =
          line.type === 'add'
            ? 'text-emerald-400'
            : line.type === 'remove'
              ? 'text-rose-400'
              : 'text-slate-600';

        return (
          <tr key={lIdx} className={`${rowClass} hover:bg-white/[0.025]`}>
            <td className="w-11 select-none border-r border-slate-800/50 px-2 text-right text-[11px] text-slate-500">
              {line.oldLineNumber ?? ''}
            </td>
            <td className="w-11 select-none border-r border-slate-800/50 px-2 text-right text-[11px] text-slate-500">
              {line.newLineNumber ?? ''}
            </td>
            <td className={`w-5 select-none text-center font-semibold ${markerColor}`}>
              {marker}
            </td>
            <td className="whitespace-pre-wrap break-all pr-4 text-slate-200">
              {renderLineContent(line)}
            </td>
          </tr>
        );
      })}
    </>
  );
}

function FragmentHunkSplit({ hunk }: { hunk: FileDiff['hunks'][number] }) {
  const rows = pairHunkLinesForSplit(hunk.lines);

  return (
    <>
      <tr className="bg-indigo-500/[0.08] text-indigo-300/90">
        <td colSpan={6} className="border-y border-slate-800/70 px-3 py-1 text-[11px]">
          {hunk.header}
        </td>
      </tr>
      {rows.map((row, rIdx) => {
        const left = row.left;
        const right = row.right;
        const leftBg =
          left?.type === 'remove'
            ? 'diff-row-remove'
            : !left
              ? 'bg-[#0c1018]'
              : '';
        const rightBg =
          right?.type === 'add'
            ? 'diff-row-add'
            : !right
              ? 'bg-[#0c1018]'
              : '';

        return (
          <tr key={rIdx} className="border-b border-slate-900/40">
            {/* Left (Before) */}
            <td
              className={`select-none border-r border-slate-800/40 px-2 text-right text-[11px] text-slate-500 ${leftBg}`}
            >
              {left?.oldLineNumber ?? ''}
            </td>
            <td
              className={`select-none text-center font-semibold ${leftBg} ${
                left?.type === 'remove' ? 'text-rose-400' : 'text-slate-600'
              }`}
            >
              {left?.type === 'remove' ? '-' : ''}
            </td>
            <td
              className={`whitespace-pre-wrap break-all border-r border-slate-800/80 pr-3 text-slate-200 ${leftBg}`}
            >
              {left ? renderLineContent(left) : ''}
            </td>

            {/* Right (After) */}
            <td
              className={`select-none border-r border-slate-800/40 px-2 text-right text-[11px] text-slate-500 ${rightBg}`}
            >
              {right?.newLineNumber ?? ''}
            </td>
            <td
              className={`select-none text-center font-semibold ${rightBg} ${
                right?.type === 'add' ? 'text-emerald-400' : 'text-slate-600'
              }`}
            >
              {right?.type === 'add' ? '+' : ''}
            </td>
            <td
              className={`whitespace-pre-wrap break-all pr-3 text-slate-200 ${rightBg}`}
            >
              {right ? renderLineContent(right) : ''}
            </td>
          </tr>
        );
      })}
    </>
  );
}
