import type {
  FileDiff,
  ProposedFileMutation,
  RiskAssessment,
  RiskLevel,
} from '../../shared/types.js';

const SENSITIVE_FILE_PATTERNS: Array<{ pattern: RegExp; reason: string; score: number }> = [
  { pattern: /(^|\/)\.env(\.|$)/i, reason: '涉及环境变量/密钥文件 (.env)', score: 45 },
  { pattern: /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml)$/i, reason: '修改依赖或项目脚本配置', score: 25 },
  { pattern: /(^|\/)(Dockerfile|docker-compose\.ya?ml)$/i, reason: '修改容器部署配置', score: 30 },
  { pattern: /(^|\/)\.github\/workflows\//i, reason: '修改 CI/CD 自动化流水线', score: 35 },
  { pattern: /(auth|security|secret|token|permission|password)/i, reason: '涉及认证/权限/安全核心路径', score: 25 },
  { pattern: /\.(sql|migration)/i, reason: '涉及数据库 Schema 或迁移脚本', score: 35 },
];

const RISKY_COMMAND_PATTERNS: Array<{ pattern: RegExp; reason: string; score: number }> = [
  { pattern: /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*|-[a-zA-Z]*f[a-zA-Z]*|--force|--recursive)/i, reason: '包含破坏性文件删除命令 (rm -rf / -f)', score: 75 },
  { pattern: /\brm\s+/i, reason: '命令将删除磁盘文件 (rm)', score: 45 },
  { pattern: /\bgit\s+(reset\s+--hard|clean\s+-fd|push\s+--force|push\s+-f)/i, reason: '包含不可逆 Git 强制操作', score: 70 },
  { pattern: /\b(sudo|chmod\s+777|chown|kill\s+-9)\b/i, reason: '涉及系统权限或进程强杀', score: 65 },
  { pattern: /\b(curl|wget)\b.*\|\s*(sh|bash|zsh)/i, reason: '包含远程脚本管道执行风险', score: 85 },
  { pattern: /\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM)\b/i, reason: '包含高危数据库变更语句', score: 75 },
];

export function assessOperationRisk(params: {
  proposedFiles?: ProposedFileMutation[];
  diffs?: FileDiff[];
  command?: string;
}): RiskAssessment {
  let score = 5;
  const reasons: string[] = [];
  const addReason = (reason: string, delta: number) => {
    if (!reasons.includes(reason)) {
      reasons.push(reason);
      score += delta;
    }
  };

  const filePaths = new Set<string>();

  if (params.proposedFiles) {
    for (const f of params.proposedFiles) {
      filePaths.add(f.path);
      if (f.action === 'delete') {
        addReason(`将删除文件: ${f.path}`, 40);
      }
    }
  }

  if (params.diffs) {
    let totalDeletions = 0;
    for (const d of params.diffs) {
      filePaths.add(d.path);
      totalDeletions += d.deletions;
      if (d.changeType === 'deleted') {
        addReason(`将删除文件: ${d.path}`, 40);
      }
    }
    if (totalDeletions >= 50) {
      addReason(`单次删除行数较多 (-${totalDeletions} 行)`, 25);
    }
    if (params.diffs.length >= 4) {
      addReason(`同时影响多个文件 (${params.diffs.length} 个)`, 15);
    }
  }

  for (const filePath of filePaths) {
    for (const rule of SENSITIVE_FILE_PATTERNS) {
      if (rule.pattern.test(filePath)) {
        addReason(rule.reason, rule.score);
      }
    }
  }

  if (params.command) {
    addReason('执行本地 Shell 命令（可能产生外部副作用）', 20);
    for (const rule of RISKY_COMMAND_PATTERNS) {
      if (rule.pattern.test(params.command)) {
        addReason(rule.reason, rule.score);
      }
    }
  }

  const clampedScore = Math.min(100, score);
  let level: RiskLevel = 'low';
  if (clampedScore >= 60) {
    level = 'high';
  } else if (clampedScore >= 30) {
    level = 'medium';
  }

  if (reasons.length === 0) {
    reasons.push('常规源码变更，可随时一键撤销');
  }

  return {
    level,
    score: clampedScore,
    reasons,
  };
}
