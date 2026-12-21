import fs from 'node:fs';
import path from 'node:path';
import type { CreateProposalInput } from '../../shared/types.js';
import type { AgentDiffEngine } from './snapshotStore.js';

const DEMO_INITIAL_FILES: Record<string, string> = {
  'README.md': `# Acme Billing API

内部账单与用户认证服务（由 Agent Diff 沙盒工作区托管，所有改动均写入真实本地文件）。

## 模块结构
- \`src/db.ts\` — 数据库查询客户端
- \`src/auth.ts\` — JWT 签发与校验
- \`src/routes/users.ts\` — 用户管理路由
- \`config/app.json\` — 服务运行配置
`,
  'package.json': `{
  "name": "acme-billing-api",
  "version": "1.4.2",
  "type": "module",
  "scripts": {
    "dev": "tsx src/routes/users.ts",
    "test": "node --test tests/*.test.ts"
  },
  "dependencies": {
    "jsonwebtoken": "^9.0.2",
    "pg": "^8.13.0"
  }
}
`,
  'config/app.json': `{
  "serviceName": "acme-billing-api",
  "port": 8080,
  "jwtSecret": "hardcoded-dev-secret-12345",
  "tokenTTL": "7d",
  "enableDebugLogs": true,
  "rateLimit": {
    "enabled": false,
    "maxRequestsPerMinute": 60
  }
}
`,
  'config/legacy.json': `{
  "deprecatedV1Endpoint": "/api/v1/legacy-charge",
  "keepUntil": "2026-06-01",
  "fallbackOwner": "billing-team@acme.dev"
}
`,
  'src/db.ts': `export interface UserRecord {
  id: string;
  email: string;
  role: 'admin' | 'member';
  active: boolean;
}

export class DatabaseClient {
  private connectionUrl: string;

  constructor(url: string) {
    this.connectionUrl = url;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    // WARNING: legacy string interpolation query
    const sql = \`SELECT id, email, role, active FROM users WHERE email = '\${email}'\`;
    console.log('[db] executing:', sql);
    return null;
  }

  async listActiveUsers(): Promise<UserRecord[]> {
    const sql = 'SELECT id, email, role, active FROM users WHERE active = true';
    console.log('[db] executing:', sql);
    return [];
  }
}
`,
  'src/auth.ts': `import config from '../config/app.json' with { type: 'json' };

export interface AuthPayload {
  userId: string;
  role: 'admin' | 'member';
}

export function signToken(payload: AuthPayload): string {
  const secret = config.jwtSecret;
  const raw = JSON.stringify({ ...payload, secret, iat: Date.now() });
  return Buffer.from(raw).toString('base64url');
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    const decoded = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
    if (decoded.secret !== config.jwtSecret) {
      return null;
    }
    return { userId: decoded.userId, role: decoded.role };
  } catch {
    return null;
  }
}
`,
  'src/routes/users.ts': `import { DatabaseClient } from '../db.js';
import { verifyToken } from '../auth.js';

const db = new DatabaseClient(process.env.DATABASE_URL || 'postgres://localhost/acme');

export async function handleGetUser(req: { email: string; authHeader?: string }) {
  const token = req.authHeader?.replace(/^Bearer\\s+/i, '');
  if (!token) {
    return { status: 401, error: 'Missing Authorization header' };
  }

  const session = verifyToken(token);
  if (!session) {
    return { status: 403, error: 'Invalid token' };
  }

  const user = await db.findUserByEmail(req.email);
  if (!user) {
    return { status: 404, error: 'User not found' };
  }

  return { status: 200, data: user };
}
`,
};

export function initDemoSandboxDirectory(demoRoot: string): string {
  fs.rmSync(demoRoot, { recursive: true, force: true });
  fs.mkdirSync(demoRoot, { recursive: true });

  for (const [relPath, content] of Object.entries(DEMO_INITIAL_FILES)) {
    const abs = path.join(demoRoot, relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }

  return demoRoot;
}

export async function seedDemoAgentSession(
  engine: AgentDiffEngine,
  workspaceId: string,
): Promise<void> {
  // Step 1 (Auto-applied): Fix SQL injection in src/db.ts
  await engine.createProposal(workspaceId, {
    title: '修复 SQL 注入风险并改用参数化查询',
    agentName: 'Claude Code · Security',
    rationale:
      '检测到 src/db.ts 中 findUserByEmail 直接拼接 email 字符串存在 SQL 注入漏洞，已改为参数化占位符 ($1) 并补充超时配置。',
    autoApply: true,
    files: [
      {
        path: 'src/db.ts',
        action: 'edit',
        content: `export interface UserRecord {
  id: string;
  email: string;
  role: 'admin' | 'member';
  active: boolean;
}

export interface QueryOptions {
  timeoutMs?: number;
}

export class DatabaseClient {
  private connectionUrl: string;
  private defaultTimeoutMs = 5000;

  constructor(url: string) {
    this.connectionUrl = url;
  }

  async findUserByEmail(
    email: string,
    options: QueryOptions = {},
  ): Promise<UserRecord | null> {
    const normalizedEmail = email.trim().toLowerCase();
    const sql = 'SELECT id, email, role, active FROM users WHERE email = $1 LIMIT 1';
    const params = [normalizedEmail];
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    console.log('[db] executing parameterized query:', { sql, params, timeoutMs });
    return null;
  }

  async listActiveUsers(): Promise<UserRecord[]> {
    const sql = 'SELECT id, email, role, active FROM users WHERE active = true ORDER BY id ASC';
    console.log('[db] executing:', sql);
    return [];
  }
}
`,
      },
    ],
  });

  // Step 2 (Auto-applied): Add rate limit middleware + integrate in users route
  await engine.createProposal(workspaceId, {
    title: '新增接口限流中间件并接入用户查询路由',
    agentName: 'Claude Code · Security',
    rationale:
      '为防止恶意枚举用户邮箱，新建滑动窗口限流器 src/middleware/rateLimit.ts，并在 handleGetUser 中增加限流拦截。',
    autoApply: true,
    files: [
      {
        path: 'src/middleware/rateLimit.ts',
        action: 'create',
        content: `const hits = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(
  key: string,
  maxRequests = 60,
  windowMs = 60_000,
): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const current = hits.get(key);

  if (!current || now > current.resetAt) {
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: maxRequests - 1 };
  }

  if (current.count >= maxRequests) {
    return { allowed: false, remaining: 0 };
  }

  current.count += 1;
  return { allowed: true, remaining: maxRequests - current.count };
}
`,
      },
      {
        path: 'src/routes/users.ts',
        action: 'edit',
        content: `import { DatabaseClient } from '../db.js';
import { verifyToken } from '../auth.js';
import { checkRateLimit } from '../middleware/rateLimit.js';

const db = new DatabaseClient(process.env.DATABASE_URL || 'postgres://localhost/acme');

export async function handleGetUser(req: {
  email: string;
  clientIp?: string;
  authHeader?: string;
}) {
  const rate = checkRateLimit(req.clientIp || 'anonymous', 60);
  if (!rate.allowed) {
    return { status: 429, error: 'Too many requests, please retry later' };
  }

  const token = req.authHeader?.replace(/^Bearer\\s+/i, '');
  if (!token) {
    return { status: 401, error: 'Missing Authorization header' };
  }

  const session = verifyToken(token);
  if (!session) {
    return { status: 403, error: 'Invalid token' };
  }

  const user = await db.findUserByEmail(req.email);
  if (!user) {
    return { status: 404, error: 'User not found' };
  }

  return { status: 200, data: user };
}
`,
      },
    ],
  });

  // Step 3 (Pending Approval - Medium Risk): Refactor JWT secret out of config
  await engine.createProposal(workspaceId, {
    title: '重构 JWT 认证模块，移除硬编码密钥并启用 HMAC 签名',
    agentName: 'Claude Code · Security',
    rationale:
      '当前 config/app.json 中存在硬编码 jwtSecret，且 auth.ts 仅做了 Base64 编码未做真实 HMAC 签名校验。建议改用环境变量 + HMAC-SHA256，并同步开启配置中的限流开关。',
    autoApply: false,
    files: [
      {
        path: 'src/auth.ts',
        action: 'edit',
        content: `import crypto from 'node:crypto';

export interface AuthPayload {
  userId: string;
  role: 'admin' | 'member';
  exp?: number;
}

function getSigningSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('JWT_SECRET environment variable must be set (min 16 chars)');
  }
  return secret;
}

export function signToken(payload: AuthPayload, ttlSeconds = 3600): string {
  const body = Buffer.from(
    JSON.stringify({
      userId: payload.userId,
      role: payload.role,
      exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    }),
  ).toString('base64url');

  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');

  return \`\${body}.\${sig}\`;
}

export function verifyToken(token: string): AuthPayload | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;

  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');

  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }

  const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AuthPayload;
  if (decoded.exp && decoded.exp < Math.floor(Date.now() / 1000)) {
    return null;
  }
  return decoded;
}
`,
      },
      {
        path: 'config/app.json',
        action: 'edit',
        content: `{
  "serviceName": "acme-billing-api",
  "port": 8080,
  "tokenTTL": "1h",
  "enableDebugLogs": false,
  "rateLimit": {
    "enabled": true,
    "maxRequestsPerMinute": 60
  }
}
`,
      },
    ],
  });

  // Step 4 (Pending Approval - Low Risk): Add unit test
  await engine.createProposal(workspaceId, {
    title: '补充认证签名与限流中间件单元测试',
    agentName: 'Claude Code · QA',
    rationale:
      '为新的 HMAC Token 校验与 checkRateLimit 补充自动化测试用例，确保篡改 Token 或超过限流阈值时正确拦截。',
    autoApply: false,
    files: [
      {
        path: 'tests/auth.test.ts',
        action: 'create',
        content: `import assert from 'node:assert/strict';
import test from 'node:test';
import { checkRateLimit } from '../src/middleware/rateLimit.js';

test('checkRateLimit blocks requests after threshold', () => {
  const key = 'ip-10.0.0.1';
  assert.equal(checkRateLimit(key, 2, 10_000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 10_000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 10_000).allowed, false);
});
`,
      },
    ],
  });

  // Step 5 (Pending Approval - High Risk): Delete legacy config + shell command
  await engine.createProposal(workspaceId, {
    title: '删除废弃配置文件 config/legacy.json 并执行清理命令',
    agentName: 'Claude Code · Cleanup',
    rationale:
      'config/legacy.json 指向已下线的 v1 接口，建议移除该文件并在工作区生成审计日志报告。',
    autoApply: false,
    files: [
      {
        path: 'config/legacy.json',
        action: 'delete',
      },
    ],
    command: 'rm -rf .tmp-legacy-cache && echo "Legacy cleanup completed at $(date)"',
  });
}

const EXTRA_SCENARIOS: CreateProposalInput[] = [
  {
    title: '新增结构化审计日志工具 src/logger.ts',
    agentName: 'Cursor Agent',
    rationale: '统一服务日志输出为 JSON 格式，方便后续接入 OpenTelemetry 与告警检索。',
    files: [
      {
        path: 'src/logger.ts',
        action: 'create',
        content: `export type LogLevel = 'info' | 'warn' | 'error';

export function logEvent(
  level: LogLevel,
  message: string,
  meta: Record<string, unknown> = {},
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...meta,
  };
  console.log(JSON.stringify(entry));
}
`,
      },
    ],
  },
  {
    title: '更新 README.md 补充安全加固与环境变量说明',
    agentName: 'Antigravity Agent',
    rationale: '同步文档，说明 JWT_SECRET 环境变量与新增的限流策略，避免新成员启动报错。',
    files: [
      {
        path: 'README.md',
        action: 'edit',
        content: `# Acme Billing API

内部账单与用户认证服务（由 Agent Diff 沙盒工作区托管，所有改动均写入真实本地文件）。

## 环境变量
- \`JWT_SECRET\` — 必填，至少 16 位随机密钥（用于 HMAC-SHA256 签名）
- \`DATABASE_URL\` — PostgreSQL 连接串

## 安全特性
- 参数化 SQL 查询防注入 (\`src/db.ts\`)
- 滑动窗口接口限流 (\`src/middleware/rateLimit.ts\`)
- HMAC-SHA256 签名认证 (\`src/auth.ts\`)
`,
      },
    ],
  },
  {
    title: '运行工作区文件统计脚本 (Shell 操作副作用追踪)',
    agentName: 'Shell Automation Agent',
    rationale: '统计项目源码文件并写入 AUDIT_SUMMARY.txt，演示 Agent Diff 捕获命令标准输出与磁盘副作用的能力。',
    command:
      'echo "Audit Report ($(date +%Y-%m-%d))" > AUDIT_SUMMARY.txt && ls -la src >> AUDIT_SUMMARY.txt && cat AUDIT_SUMMARY.txt',
  },
];

let extraCursor = 0;

export async function triggerNextSimulatedProposal(
  engine: AgentDiffEngine,
  workspaceId: string,
) {
  const template = EXTRA_SCENARIOS[extraCursor % EXTRA_SCENARIOS.length];
  extraCursor++;
  return engine.createProposal(workspaceId, {
    ...template,
    autoApply: false,
  });
}
