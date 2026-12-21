import { useState, type FormEvent } from 'react';
import { FolderOpen, X } from 'lucide-react';

interface WorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  onAttach: (rootPath: string, name?: string) => Promise<void>;
}

export function WorkspaceModal({ open, onClose, onAttach }: WorkspaceModalProps) {
  const [rootPath, setRootPath] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rootPath.trim()) {
      setError('请输入本地文件夹绝对路径');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onAttach(rootPath.trim(), name.trim() || undefined);
      setRootPath('');
      setName('');
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#111622] p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-300">
              <FolderOpen className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">接入真实本地目录</h2>
              <p className="text-[11px] text-slate-400">
                自动扫描基线快照并开启实时文件监听，不会污染目标目录的 Git 状态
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              本地目录绝对路径
            </label>
            <input
              type="text"
              value={rootPath}
              onChange={(e) => setRootPath(e.target.value)}
              placeholder="/Users/hhh/my-project"
              className="w-full rounded-lg border border-slate-700/80 bg-[#0b0e16] px-3 py-2 font-mono text-xs text-slate-100 placeholder-slate-600 outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              显示名称（可选）
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="默认使用文件夹名称"
              className="w-full rounded-lg border border-slate-700/80 bg-[#0b0e16] px-3 py-2 text-xs text-slate-100 placeholder-slate-600 outline-none focus:border-indigo-500"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              {submitting ? '正在扫描基线...' : '接入并开始监听'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
