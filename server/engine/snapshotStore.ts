import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type {
  AgentOperation,
  CreateProposalInput,
  FileDiff,
  OperationKind,
  ProposedFileMutation,
  ShellExecutionResult,
  WorkspaceFileNode,
  WorkspaceInfo,
  WorkspaceStatePayload,
} from '../../shared/types.js';
import { computeFileDiff, summarizeDiffs } from './diffEngine.js';
import { assessOperationRisk } from './riskAnalyzer.js';

export interface WorkspaceSnapshot {
  id: string;
  createdAt: string;
  label: string;
  files: Record<string, string>;
}

interface InternalWorkspace {
  id: string;
  name: string;
  rootPath: string;
  isDemo: boolean;
  watching: boolean;
  createdAt: string;
  baselineSnapshotId: string;
  lastKnownSnapshotId: string;
  seqCounter: number;
  operations: AgentOperation[];
  snapshots: Record<string, WorkspaceSnapshot>;
}

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-server',
  'build',
  '.next',
  '.nuxt',
  '.cache',
  '.agent-diff',
  '__pycache__',
  '.venv',
  'venv',
  '.idea',
]);

const IGNORED_FILES = new Set(['.DS_Store', 'Thumbs.db']);
const MAX_FILE_BYTES = 512 * 1024;

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(5).toString('hex')}`;
}

function toPosixPath(relPath: string): string {
  return relPath.split(path.sep).join('/').replace(/^\/+/, '');
}

export function resolveSafePath(rootPath: string, relPath: string): string {
  const cleaned = relPath.replace(/^\/+/, '');
  const resolvedRoot = path.resolve(rootPath);
  const resolvedTarget = path.resolve(resolvedRoot, cleaned);
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(resolvedRoot + path.sep)
  ) {
    throw new Error(`路径越界，禁止访问工作区外的文件: ${relPath}`);
  }
  return resolvedTarget;
}

function scanWorkspaceFiles(rootPath: string): Record<string, string> {
  const files: Record<string, string> = {};
  const resolvedRoot = path.resolve(rootPath);

  if (!fs.existsSync(resolvedRoot)) {
    return files;
  }

  function walk(dir: string) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        if (IGNORED_FILES.has(entry.name)) continue;
        const fullPath = path.join(dir, entry.name);
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size > MAX_FILE_BYTES) continue;
          const buf = fs.readFileSync(fullPath);
          // Skip binary files containing null bytes
          if (buf.includes(0)) continue;
          const rel = toPosixPath(path.relative(resolvedRoot, fullPath));
          files[rel] = buf.toString('utf8');
        } catch {
          // Ignore unreadable files
        }
      }
    }
  }

  walk(resolvedRoot);
  return files;
}

function writeFileSafe(rootPath: string, relPath: string, content: string): void {
  const abs = resolveSafePath(rootPath, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, 'utf8');
}

function deleteFileSafe(rootPath: string, relPath: string): void {
  const abs = resolveSafePath(rootPath, relPath);
  if (fs.existsSync(abs)) {
    fs.unlinkSync(abs);
    // Prune empty parent directories up to rootPath
    const resolvedRoot = path.resolve(rootPath);
    let current = path.dirname(abs);
    while (current !== resolvedRoot && current.startsWith(resolvedRoot + path.sep)) {
      try {
        const remaining = fs.readdirSync(current);
        if (remaining.length === 0) {
          fs.rmdirSync(current);
          current = path.dirname(current);
        } else {
          break;
        }
      } catch {
        break;
      }
    }
  }
}

function runShellCommand(command: string, cwd: string): Promise<ShellExecutionResult> {
  return new Promise((resolve) => {
    const start = Date.now();
    exec(
      command,
      {
        cwd,
        timeout: 15000,
        maxBuffer: 1024 * 1024,
        shell: '/bin/zsh',
      },
      (error, stdout, stderr) => {
        const durationMs = Date.now() - start;
        let exitCode: number | null = 0;
        if (error) {
          exitCode = typeof error.code === 'number' ? error.code : 1;
        }
        resolve({
          command,
          cwd,
          exitCode,
          stdout: stdout ?? '',
          stderr: stderr || (error && !stderr ? error.message : ''),
          durationMs,
        });
      },
    );
  });
}

function computeSnapshotDiffs(
  beforeFiles: Record<string, string>,
  afterFiles: Record<string, string>,
): FileDiff[] {
  const allPaths = new Set([...Object.keys(beforeFiles), ...Object.keys(afterFiles)]);
  const diffs: FileDiff[] = [];

  for (const filePath of [...allPaths].sort()) {
    const before = filePath in beforeFiles ? beforeFiles[filePath] : null;
    const after = filePath in afterFiles ? afterFiles[filePath] : null;
    if (before === after) continue;
    diffs.push(computeFileDiff(filePath, before, after));
  }

  return diffs;
}

function computeProposedPreviewDiffs(
  currentFiles: Record<string, string>,
  proposedFiles: ProposedFileMutation[],
): FileDiff[] {
  const sorted = [...proposedFiles].sort((a, b) =>
    toPosixPath(a.path).localeCompare(toPosixPath(b.path)),
  );
  const diffs: FileDiff[] = [];
  for (const mutation of sorted) {
    const rel = toPosixPath(mutation.path);
    const before = rel in currentFiles ? currentFiles[rel] : null;
    const after = mutation.action === 'delete' ? null : (mutation.content ?? '');
    diffs.push(computeFileDiff(rel, before, after));
  }
  return diffs;
}

function inferOperationKind(
  proposedFiles?: ProposedFileMutation[],
  command?: string,
): OperationKind {
  if (command && (!proposedFiles || proposedFiles.length === 0)) {
    return 'shell_command';
  }
  if (!proposedFiles || proposedFiles.length === 0) {
    return 'file_edit';
  }
  if (proposedFiles.length > 1) {
    return 'multi_file';
  }
  const single = proposedFiles[0];
  if (single.action === 'create') return 'file_create';
  if (single.action === 'delete') return 'file_delete';
  return 'file_edit';
}

export class AgentDiffEngine extends EventEmitter {
  private workspaces = new Map<string, InternalWorkspace>();
  private internalWriteDepth = new Map<string, number>();

  isInternalWriting(workspaceId: string): boolean {
    return (this.internalWriteDepth.get(workspaceId) ?? 0) > 0;
  }

  private async withInternalWrite<T>(workspaceId: string, fn: () => Promise<T> | T): Promise<T> {
    const depth = this.internalWriteDepth.get(workspaceId) ?? 0;
    this.internalWriteDepth.set(workspaceId, depth + 1);
    try {
      return await fn();
    } finally {
      // Short grace delay so OS fs watcher events settle before re-enabling external capture
      setTimeout(() => {
        const cur = this.internalWriteDepth.get(workspaceId) ?? 1;
        this.internalWriteDepth.set(workspaceId, Math.max(0, cur - 1));
      }, 250);
    }
  }

  private emitWorkspaceUpdate(workspaceId: string) {
    this.emit('update', workspaceId);
  }

  private createSnapshot(
    ws: InternalWorkspace,
    label: string,
    overrideFiles?: Record<string, string>,
  ): WorkspaceSnapshot {
    const files = overrideFiles ?? scanWorkspaceFiles(ws.rootPath);
    const snap: WorkspaceSnapshot = {
      id: makeId('snap'),
      createdAt: new Date().toISOString(),
      label,
      files,
    };
    ws.snapshots[snap.id] = snap;
    ws.lastKnownSnapshotId = snap.id;
    return snap;
  }

  private getInternalWorkspace(workspaceId: string): InternalWorkspace {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) {
      throw new Error(`工作区不存在: ${workspaceId}`);
    }
    return ws;
  }

  attachWorkspace(params: {
    rootPath: string;
    name?: string;
    isDemo?: boolean;
    id?: string;
  }): WorkspaceInfo {
    const resolved = path.resolve(params.rootPath);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
      throw new Error(`目录不存在或不是文件夹: ${resolved}`);
    }

    // Reuse if already attached with same path
    for (const existing of this.workspaces.values()) {
      if (existing.rootPath === resolved) {
        return this.toWorkspaceInfo(existing);
      }
    }

    const id = params.id ?? makeId('ws');
    const baselineFiles = scanWorkspaceFiles(resolved);
    const baselineSnapId = makeId('snap');
    const now = new Date().toISOString();

    const ws: InternalWorkspace = {
      id,
      name: params.name || path.basename(resolved),
      rootPath: resolved,
      isDemo: Boolean(params.isDemo),
      watching: false,
      createdAt: now,
      baselineSnapshotId: baselineSnapId,
      lastKnownSnapshotId: baselineSnapId,
      seqCounter: 0,
      operations: [],
      snapshots: {
        [baselineSnapId]: {
          id: baselineSnapId,
          createdAt: now,
          label: 'Initial Baseline',
          files: baselineFiles,
        },
      },
    };

    this.workspaces.set(id, ws);
    this.emitWorkspaceUpdate(id);
    return this.toWorkspaceInfo(ws);
  }

  setWatchingStatus(workspaceId: string, watching: boolean): void {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) return;
    ws.watching = watching;
    this.emitWorkspaceUpdate(workspaceId);
  }

  listWorkspaces(): WorkspaceInfo[] {
    return [...this.workspaces.values()].map((ws) => this.toWorkspaceInfo(ws));
  }

  getWorkspaceRoot(workspaceId: string): string {
    return this.getInternalWorkspace(workspaceId).rootPath;
  }

  resetWorkspaceHistory(workspaceId: string): WorkspaceStatePayload {
    const ws = this.getInternalWorkspace(workspaceId);
    const baselineFiles = scanWorkspaceFiles(ws.rootPath);
    const baselineSnapId = makeId('snap');
    const now = new Date().toISOString();
    ws.baselineSnapshotId = baselineSnapId;
    ws.lastKnownSnapshotId = baselineSnapId;
    ws.seqCounter = 0;
    ws.operations = [];
    ws.snapshots = {
      [baselineSnapId]: {
        id: baselineSnapId,
        createdAt: now,
        label: 'Reset Baseline',
        files: baselineFiles,
      },
    };
    this.emitWorkspaceUpdate(workspaceId);
    return this.getWorkspaceState(workspaceId);
  }

  async createProposal(
    workspaceId: string,
    input: CreateProposalInput,
  ): Promise<AgentOperation> {
    const ws = this.getInternalWorkspace(workspaceId);
    const proposedFiles = (input.files ?? []).map((f) => ({
      ...f,
      path: toPosixPath(f.path),
    }));

    // Validate paths up front
    for (const f of proposedFiles) {
      resolveSafePath(ws.rootPath, f.path);
    }

    const currentFiles = scanWorkspaceFiles(ws.rootPath);
    const previewDiffs = computeProposedPreviewDiffs(currentFiles, proposedFiles);
    const risk = assessOperationRisk({
      proposedFiles,
      diffs: previewDiffs,
      command: input.command,
    });

    const op: AgentOperation = {
      id: makeId('op'),
      seq: ++ws.seqCounter,
      workspaceId,
      kind: inferOperationKind(proposedFiles, input.command),
      status: 'pending',
      title: input.title,
      agentName: input.agentName || 'Coding Agent',
      rationale: input.rationale || 'AI Agent 提议执行该变更操作',
      createdAt: new Date().toISOString(),
      risk,
      proposedFiles,
      command: input.command,
      files: previewDiffs,
      stats: summarizeDiffs(previewDiffs),
    };

    ws.operations.push(op);

    if (input.autoApply) {
      return this.approveOperation(workspaceId, op.id);
    }

    this.emitWorkspaceUpdate(workspaceId);
    return op;
  }

  private refreshPendingPreviews(ws: InternalWorkspace): void {
    const currentFiles = scanWorkspaceFiles(ws.rootPath);
    for (const op of ws.operations) {
      if (op.status === 'pending' && op.proposedFiles) {
        op.files = computeProposedPreviewDiffs(currentFiles, op.proposedFiles);
        op.stats = summarizeDiffs(op.files);
        op.risk = assessOperationRisk({
          proposedFiles: op.proposedFiles,
          diffs: op.files,
          command: op.command,
        });
      }
    }
  }

  async approveOperation(
    workspaceId: string,
    opId: string,
    options?: { selectedFiles?: string[] },
  ): Promise<AgentOperation> {
    const ws = this.getInternalWorkspace(workspaceId);
    const op = ws.operations.find((o) => o.id === opId);
    if (!op) throw new Error(`操作不存在: ${opId}`);
    if (op.status !== 'pending') {
      throw new Error(`操作当前状态为 ${op.status}，无法审批执行`);
    }

    const selectedSet = options?.selectedFiles ? new Set(options.selectedFiles.map(toPosixPath)) : null;

    await this.withInternalWrite(workspaceId, async () => {
      const beforeSnap = this.createSnapshot(ws, `Before #${op.seq} ${op.title}`);
      op.beforeSnapshotId = beforeSnap.id;

      // Apply file mutations
      if (op.proposedFiles && op.proposedFiles.length > 0) {
        for (const mutation of op.proposedFiles) {
          if (selectedSet && !selectedSet.has(mutation.path)) continue;
          if (mutation.action === 'delete') {
            deleteFileSafe(ws.rootPath, mutation.path);
          } else {
            writeFileSafe(ws.rootPath, mutation.path, mutation.content ?? '');
          }
        }
      }

      // Execute shell command if present
      if (op.command) {
        op.shellResult = await runShellCommand(op.command, ws.rootPath);
      }

      const afterSnap = this.createSnapshot(ws, `After #${op.seq} ${op.title}`);
      op.afterSnapshotId = afterSnap.id;

      const actualDiffs = computeSnapshotDiffs(beforeSnap.files, afterSnap.files);
      op.files = actualDiffs;
      op.stats = summarizeDiffs(actualDiffs);
      op.status = 'applied';
      op.resolvedAt = new Date().toISOString();
    });

    this.refreshPendingPreviews(ws);
    this.emitWorkspaceUpdate(workspaceId);
    return op;
  }

  async approveAllPending(workspaceId: string): Promise<AgentOperation[]> {
    const ws = this.getInternalWorkspace(workspaceId);
    const pendingIds = ws.operations
      .filter((o) => o.status === 'pending')
      .map((o) => o.id);
    const results: AgentOperation[] = [];
    for (const id of pendingIds) {
      results.push(await this.approveOperation(workspaceId, id));
    }
    return results;
  }

  rejectOperation(workspaceId: string, opId: string): AgentOperation {
    const ws = this.getInternalWorkspace(workspaceId);
    const op = ws.operations.find((o) => o.id === opId);
    if (!op) throw new Error(`操作不存在: ${opId}`);
    if (op.status !== 'pending') {
      throw new Error(`仅待审批操作可以拒绝`);
    }
    op.status = 'rejected';
    op.resolvedAt = new Date().toISOString();
    this.emitWorkspaceUpdate(workspaceId);
    return op;
  }

  async undoOperation(workspaceId: string, opId: string): Promise<AgentOperation> {
    const ws = this.getInternalWorkspace(workspaceId);
    const op = ws.operations.find((o) => o.id === opId);
    if (!op) throw new Error(`操作不存在: ${opId}`);
    if (op.status !== 'applied') {
      throw new Error(`仅已执行的操作可以撤销`);
    }
    if (!op.beforeSnapshotId || !ws.snapshots[op.beforeSnapshotId]) {
      throw new Error(`缺少前置快照，无法撤销`);
    }

    const beforeFiles = ws.snapshots[op.beforeSnapshotId].files;

    await this.withInternalWrite(workspaceId, () => {
      for (const fileDiff of op.files) {
        if (fileDiff.path in beforeFiles) {
          writeFileSafe(ws.rootPath, fileDiff.path, beforeFiles[fileDiff.path]);
        } else {
          deleteFileSafe(ws.rootPath, fileDiff.path);
        }
        fileDiff.reverted = true;
      }

      op.status = 'reverted';
      op.revertedAt = new Date().toISOString();
      op.revertedFiles = op.files.map((f) => f.path);
      this.createSnapshot(ws, `Undo #${op.seq} ${op.title}`);
    });

    this.refreshPendingPreviews(ws);
    this.emitWorkspaceUpdate(workspaceId);
    return op;
  }

  async redoOperation(workspaceId: string, opId: string): Promise<AgentOperation> {
    const ws = this.getInternalWorkspace(workspaceId);
    const op = ws.operations.find((o) => o.id === opId);
    if (!op) throw new Error(`操作不存在: ${opId}`);
    if (op.status !== 'reverted') {
      throw new Error(`仅已撤销的操作可以重做`);
    }
    if (!op.afterSnapshotId || !ws.snapshots[op.afterSnapshotId]) {
      throw new Error(`缺少后置快照，无法重做`);
    }

    const afterFiles = ws.snapshots[op.afterSnapshotId].files;

    await this.withInternalWrite(workspaceId, () => {
      for (const fileDiff of op.files) {
        if (fileDiff.path in afterFiles) {
          writeFileSafe(ws.rootPath, fileDiff.path, afterFiles[fileDiff.path]);
        } else {
          deleteFileSafe(ws.rootPath, fileDiff.path);
        }
        fileDiff.reverted = false;
      }

      op.status = 'applied';
      op.revertedAt = undefined;
      op.revertedFiles = [];
      this.createSnapshot(ws, `Redo #${op.seq} ${op.title}`);
    });

    this.refreshPendingPreviews(ws);
    this.emitWorkspaceUpdate(workspaceId);
    return op;
  }

  async undoSingleFile(
    workspaceId: string,
    opId: string,
    filePath: string,
  ): Promise<AgentOperation> {
    const ws = this.getInternalWorkspace(workspaceId);
    const op = ws.operations.find((o) => o.id === opId);
    if (!op) throw new Error(`操作不存在: ${opId}`);
    if (op.status !== 'applied') {
      throw new Error(`仅已执行的操作支持按文件撤销`);
    }

    const rel = toPosixPath(filePath);
    const fileDiff = op.files.find((f) => f.path === rel);
    if (!fileDiff) throw new Error(`该操作未修改文件: ${rel}`);
    if (!op.beforeSnapshotId || !ws.snapshots[op.beforeSnapshotId]) {
      throw new Error(`缺少前置快照`);
    }

    const beforeFiles = ws.snapshots[op.beforeSnapshotId].files;

    await this.withInternalWrite(workspaceId, () => {
      if (rel in beforeFiles) {
        writeFileSafe(ws.rootPath, rel, beforeFiles[rel]);
      } else {
        deleteFileSafe(ws.rootPath, rel);
      }

      fileDiff.reverted = true;
      const revertedSet = new Set(op.revertedFiles ?? []);
      revertedSet.add(rel);
      op.revertedFiles = [...revertedSet];

      if (op.files.every((f) => f.reverted)) {
        op.status = 'reverted';
        op.revertedAt = new Date().toISOString();
      }
      this.createSnapshot(ws, `Undo file ${rel} from #${op.seq}`);
    });

    this.refreshPendingPreviews(ws);
    this.emitWorkspaceUpdate(workspaceId);
    return op;
  }

  async rollbackToCheckpoint(
    workspaceId: string,
    targetOpId: string | 'baseline',
  ): Promise<AgentOperation> {
    const ws = this.getInternalWorkspace(workspaceId);
    let targetSnapshotId: string;
    let label: string;

    if (targetOpId === 'baseline') {
      targetSnapshotId = ws.baselineSnapshotId;
      label = '初始基线 (Baseline)';
    } else {
      const targetOp = ws.operations.find((o) => o.id === targetOpId);
      if (!targetOp || !targetOp.afterSnapshotId) {
        throw new Error(`目标节点不存在或未执行: ${targetOpId}`);
      }
      targetSnapshotId = targetOp.afterSnapshotId;
      label = `步骤 #${targetOp.seq}「${targetOp.title}」之后的状态`;
    }

    const targetSnapshot = ws.snapshots[targetSnapshotId];
    if (!targetSnapshot) {
      throw new Error(`目标快照丢失: ${targetSnapshotId}`);
    }

    let rollbackOp!: AgentOperation;

    await this.withInternalWrite(workspaceId, () => {
      const beforeSnap = this.createSnapshot(ws, `Before Time-Travel to ${label}`);
      const currentPaths = new Set(Object.keys(beforeSnap.files));
      const targetPaths = new Set(Object.keys(targetSnapshot.files));

      // Delete files that didn't exist at target checkpoint
      for (const p of currentPaths) {
        if (!targetPaths.has(p)) {
          deleteFileSafe(ws.rootPath, p);
        }
      }

      // Restore or create files from target checkpoint
      for (const [p, content] of Object.entries(targetSnapshot.files)) {
        if (beforeSnap.files[p] !== content) {
          writeFileSafe(ws.rootPath, p, content);
        }
      }

      const afterSnap = this.createSnapshot(ws, `After Time-Travel to ${label}`);
      const diffs = computeSnapshotDiffs(beforeSnap.files, afterSnap.files);

      rollbackOp = {
        id: makeId('op'),
        seq: ++ws.seqCounter,
        workspaceId,
        kind: 'rollback',
        status: 'applied',
        title: `时光机回滚 → ${label}`,
        agentName: 'Time-Travel Engine',
        rationale: `将整个工作区文件状态精确还原至 ${label}，本次回滚本身也被快照记录，支持再次撤销。`,
        createdAt: new Date().toISOString(),
        resolvedAt: new Date().toISOString(),
        risk: {
          level: 'low',
          score: 10,
          reasons: ['受保护的快照回滚操作，可随时撤销还原'],
        },
        files: diffs,
        stats: summarizeDiffs(diffs),
        beforeSnapshotId: beforeSnap.id,
        afterSnapshotId: afterSnap.id,
        rolledBackTargetOpId: targetOpId,
      };

      ws.operations.push(rollbackOp);
    });

    this.refreshPendingPreviews(ws);
    this.emitWorkspaceUpdate(workspaceId);
    return rollbackOp;
  }

  recordExternalChanges(workspaceId: string, hintLabel?: string): AgentOperation | null {
    const ws = this.workspaces.get(workspaceId);
    if (!ws || this.isInternalWriting(workspaceId)) {
      return null;
    }

    const lastSnap = ws.snapshots[ws.lastKnownSnapshotId];
    if (!lastSnap) return null;

    const currentFiles = scanWorkspaceFiles(ws.rootPath);
    const diffs = computeSnapshotDiffs(lastSnap.files, currentFiles);
    if (diffs.length === 0) {
      return null;
    }

    const afterSnap = this.createSnapshot(ws, 'External File Change', currentFiles);
    const title =
      hintLabel ||
      (diffs.length === 1
        ? `外部文件变更: ${diffs[0].path}`
        : `外部批量变更 (${diffs.length} 个文件)`);

    const op: AgentOperation = {
      id: makeId('op'),
      seq: ++ws.seqCounter,
      workspaceId,
      kind: 'external_change',
      status: 'applied',
      title,
      agentName: 'FS Watcher (外部 Agent / 编辑器)',
      rationale: '实时文件监听器捕获到工作区磁盘变更，已自动保存前置快照以便查看 Diff 与一键撤销。',
      createdAt: new Date().toISOString(),
      resolvedAt: new Date().toISOString(),
      risk: assessOperationRisk({ diffs }),
      files: diffs,
      stats: summarizeDiffs(diffs),
      beforeSnapshotId: lastSnap.id,
      afterSnapshotId: afterSnap.id,
    };

    ws.operations.push(op);
    this.refreshPendingPreviews(ws);
    this.emitWorkspaceUpdate(workspaceId);
    return op;
  }

  private toWorkspaceInfo(ws: InternalWorkspace): WorkspaceInfo {
    const currentFiles = scanWorkspaceFiles(ws.rootPath);
    let pending = 0;
    let applied = 0;
    let reverted = 0;
    let rejected = 0;

    for (const op of ws.operations) {
      if (op.status === 'pending') pending++;
      else if (op.status === 'applied') applied++;
      else if (op.status === 'reverted') reverted++;
      else if (op.status === 'rejected') rejected++;
    }

    return {
      id: ws.id,
      name: ws.name,
      rootPath: ws.rootPath,
      isDemo: ws.isDemo,
      watching: ws.watching,
      createdAt: ws.createdAt,
      baselineSnapshotId: ws.baselineSnapshotId,
      stats: {
        pending,
        applied,
        reverted,
        rejected,
        totalFiles: Object.keys(currentFiles).length,
      },
    };
  }

  getWorkspaceState(workspaceId: string): WorkspaceStatePayload {
    const ws = this.getInternalWorkspace(workspaceId);
    const currentFiles = scanWorkspaceFiles(ws.rootPath);
    const baselineFiles = ws.snapshots[ws.baselineSnapshotId]?.files ?? {};
    const baselineDiffs = computeSnapshotDiffs(baselineFiles, currentFiles);

    // Ensure pending previews are fresh
    this.refreshPendingPreviews(ws);

    const fileTree = buildWorkspaceFileTree(currentFiles, baselineDiffs, ws.operations);

    return {
      workspace: this.toWorkspaceInfo(ws),
      operations: [...ws.operations].reverse(), // Newest first for UI timeline
      fileTree,
      baselineDiffs,
    };
  }
}

function buildWorkspaceFileTree(
  currentFiles: Record<string, string>,
  baselineDiffs: FileDiff[],
  operations: AgentOperation[],
): WorkspaceFileNode[] {
  const diffMap = new Map<string, FileDiff>();
  for (const d of baselineDiffs) {
    diffMap.set(d.path, d);
  }

  const pendingMap = new Map<string, string>();
  const lastOpMap = new Map<string, string>();

  for (const op of operations) {
    if (op.status === 'pending') {
      for (const f of op.files) {
        pendingMap.set(f.path, op.id);
      }
    } else if (op.status === 'applied') {
      for (const f of op.files) {
        lastOpMap.set(f.path, op.id);
      }
    }
  }

  const allPaths = new Set([
    ...Object.keys(currentFiles),
    ...baselineDiffs.map((d) => d.path),
    ...pendingMap.keys(),
  ]);

  const rootChildren: WorkspaceFileNode[] = [];

  for (const filePath of [...allPaths].sort()) {
    const parts = filePath.split('/');
    let level = rootChildren;
    let currentPath = '';

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const isFile = i === parts.length - 1;

      if (isFile) {
        const diff = diffMap.get(filePath);
        const pendingOpId = pendingMap.get(filePath);
        let status: WorkspaceFileNode['status'] = 'clean';
        if (pendingOpId) {
          status = 'pending';
        } else if (diff) {
          status = diff.changeType === 'unchanged' ? 'clean' : diff.changeType;
        }

        level.push({
          name: part,
          path: filePath,
          type: 'file',
          status,
          additions: diff?.additions,
          deletions: diff?.deletions,
          lastOpId: lastOpMap.get(filePath),
          pendingOpId,
        });
      } else {
        let dirNode = level.find((n) => n.type === 'directory' && n.name === part);
        if (!dirNode) {
          dirNode = {
            name: part,
            path: currentPath,
            type: 'directory',
            status: 'clean',
            children: [],
          };
          level.push(dirNode);
        }
        level = dirNode.children!;
      }
    }
  }

  // Sort directories first, then files alphabetically, and bubble up modified/pending status
  function sortAndPropagate(nodes: WorkspaceFileNode[]): WorkspaceFileNode['status'] {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

    let highest: WorkspaceFileNode['status'] = 'clean';
    for (const node of nodes) {
      if (node.type === 'directory' && node.children) {
        node.status = sortAndPropagate(node.children);
      }
      if (node.status === 'pending') highest = 'pending';
      else if (node.status !== 'clean' && highest === 'clean') highest = 'modified';
    }
    return highest;
  }

  sortAndPropagate(rootChildren);
  return rootChildren;
}
