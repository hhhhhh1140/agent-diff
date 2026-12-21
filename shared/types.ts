export type RiskLevel = 'low' | 'medium' | 'high';

export type OperationKind =
  | 'file_create'
  | 'file_edit'
  | 'file_delete'
  | 'multi_file'
  | 'shell_command'
  | 'external_change'
  | 'rollback';

export type OperationStatus = 'pending' | 'applied' | 'rejected' | 'reverted';

export type FileChangeType = 'added' | 'modified' | 'deleted' | 'unchanged';

export interface InlineSegment {
  text: string;
  highlight: boolean;
}

export interface DiffLine {
  type: 'context' | 'add' | 'remove';
  oldLineNumber: number | null;
  newLineNumber: number | null;
  content: string;
  segments?: InlineSegment[];
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  header: string;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  changeType: FileChangeType;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
  isBinary?: boolean;
  beforeContent: string | null;
  afterContent: string | null;
  reverted?: boolean;
}

export interface RiskAssessment {
  level: RiskLevel;
  score: number;
  reasons: string[];
}

export interface ShellExecutionResult {
  command: string;
  cwd: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

export interface ProposedFileMutation {
  path: string;
  action: 'create' | 'edit' | 'delete';
  content?: string;
}

export interface AgentOperation {
  id: string;
  seq: number;
  workspaceId: string;
  kind: OperationKind;
  status: OperationStatus;
  title: string;
  agentName: string;
  rationale: string;
  createdAt: string;
  resolvedAt?: string;
  risk: RiskAssessment;
  proposedFiles?: ProposedFileMutation[];
  command?: string;
  shellResult?: ShellExecutionResult;
  files: FileDiff[];
  stats: {
    filesChanged: number;
    additions: number;
    deletions: number;
  };
  beforeSnapshotId?: string;
  afterSnapshotId?: string;
  revertedAt?: string;
  revertedFiles?: string[];
  rolledBackTargetOpId?: string;
}

export interface WorkspaceFileNode {
  name: string;
  path: string;
  type: 'file' | 'directory';
  status: 'clean' | 'modified' | 'added' | 'deleted' | 'pending';
  additions?: number;
  deletions?: number;
  lastOpId?: string;
  pendingOpId?: string;
  children?: WorkspaceFileNode[];
}

export interface WorkspaceInfo {
  id: string;
  name: string;
  rootPath: string;
  isDemo: boolean;
  watching: boolean;
  createdAt: string;
  baselineSnapshotId: string;
  stats: {
    pending: number;
    applied: number;
    reverted: number;
    rejected: number;
    totalFiles: number;
  };
}

export interface WorkspaceStatePayload {
  workspace: WorkspaceInfo;
  operations: AgentOperation[];
  fileTree: WorkspaceFileNode[];
  baselineDiffs: FileDiff[];
}

export interface CreateProposalInput {
  title: string;
  agentName?: string;
  rationale?: string;
  files?: ProposedFileMutation[];
  command?: string;
  autoApply?: boolean;
}
