import { useState } from 'react';
import { Check, Copy, PlugZap, X } from 'lucide-react';
import type { WorkspaceInfo } from '../../shared/types';

interface IntegrationModalProps {
  open: boolean;
  workspace: WorkspaceInfo | null;
  onClose: () => void;
}

export function IntegrationModal({
  open,
  workspace,
  onClose,
}: IntegrationModalProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!open) return null;

  const wsId = workspace?.id ?? 'ws_demo';
  const apiUrl = 'http://127.0.0.1:4318';

  const curlProposal = `curl -X POST ${apiUrl}/api/workspaces/${wsId}/proposals \\
  -H "Content-Type: application/json" \\
  -d '{
    "title": "重构日志模块",
    "agentName": "My Coding Agent",
    "rationale": "统一输出结构化 JSON 日志",
    "files": [
      {
        "path": "src/hello.ts",
        "action": "create",
        "content": "export const hello = () => \\"Hello Agent Diff\\";\\n"
      }
    ]
  }'`;

  const cliWatch = `node bin/agent-diff.mjs watch /path/to/your-project`;

  const cliRun = `node bin/agent-diff.mjs run --workspace ${wsId} --title "运行测试并生成报告" -- npm test`;

  const copy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-800 bg-[#111622] p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300">
              <PlugZap className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                将真实 AI Agent 接入 Agent Diff
              </h2>
              <p className="text-[11px] text-slate-400">
                当前工作区 ID: <code className="text-indigo-300">{wsId}</code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4 text-xs">
          <SnippetBlock
            id="watch"
            title="方式 1：无侵入实时监听（适用于 Claude Code / Cursor / 任意本地 Agent）"
            description="直接监听任意项目目录，外部 Agent 每修改一次文件都会自动进入时间线、生成行级 Diff 并支持一键撤销。"
            code={cliWatch}
            copied={copiedId === 'watch'}
            onCopy={() => copy('watch', cliWatch)}
          />

          <SnippetBlock
            id="curl"
            title="方式 2：事前预览审批 API（Agent 提交修改提案，人类审核后落盘）"
            description="任何自定义 Agent / MCP 工具只需 POST 一个提案 JSON，即可在左侧待审批队列中实时预览 Diff。"
            code={curlProposal}
            copied={copiedId === 'curl'}
            onCopy={() => copy('curl', curlProposal)}
          />

          <SnippetBlock
            id="cli-run"
            title="方式 3：通过 CLI 包装 Shell 命令（高危拦截 + 磁盘副作用 Diff）"
            description="提交 Shell 命令到待审批队列，批准执行后同时记录标准输出与命令产生的所有磁盘文件变更。"
            code={cliRun}
            copied={copiedId === 'cli-run'}
            onCopy={() => copy('cli-run', cliRun)}
          />
        </div>
      </div>
    </div>
  );
}

function SnippetBlock({
  title,
  description,
  code,
  copied,
  onCopy,
}: {
  id: string;
  title: string;
  description: string;
  code: string;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-[#0b0f17] p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-slate-100">{title}</h3>
          <p className="mt-0.5 text-[11px] text-slate-400">{description}</p>
        </div>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-700 bg-slate-800/70 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              已复制
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              复制
            </>
          )}
        </button>
      </div>
      <pre className="mt-3 overflow-x-auto rounded-lg border border-slate-800/80 bg-[#070a10] p-3 font-mono text-[11px] leading-relaxed text-indigo-200">
        {code}
      </pre>
    </div>
  );
}
