import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import { AgentDiffEngine } from './engine/snapshotStore.js';
import { WorkspaceWatcherManager } from './engine/workspaceWatcher.js';
import {
  initDemoSandboxDirectory,
  seedDemoAgentSession,
  triggerNextSimulatedProposal,
} from './engine/demoScenarios.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Handle both tsx (server/index.ts) and compiled (dist-server/server/index.js)
const PROJECT_ROOT = fs.existsSync(path.resolve(__dirname, '../package.json'))
  ? path.resolve(__dirname, '..')
  : path.resolve(__dirname, '../..');

const PORT = Number(process.env.AGENT_DIFF_PORT || process.env.PORT || 4318);
const DEMO_DIR = path.join(PROJECT_ROOT, '.demo-workspace');

const engine = new AgentDiffEngine();
const watcherManager = new WorkspaceWatcherManager(engine);

async function bootstrap() {
  // 1. Always prepare the real sandboxed demo workspace so users can try immediately
  initDemoSandboxDirectory(DEMO_DIR);
  const demoWs = engine.attachWorkspace({
    id: 'ws_demo',
    rootPath: DEMO_DIR,
    name: 'acme-billing-api (沙盒演示)',
    isDemo: true,
  });
  await seedDemoAgentSession(engine, demoWs.id);
  watcherManager.startWatching(demoWs.id);

  // 2. If launched with AGENT_DIFF_WORKSPACE, also attach & watch that real directory
  const initialDir = process.env.AGENT_DIFF_WORKSPACE;
  if (initialDir && fs.existsSync(initialDir)) {
    const userWs = engine.attachWorkspace({
      rootPath: path.resolve(initialDir),
      name: path.basename(path.resolve(initialDir)),
      isDemo: false,
    });
    watcherManager.startWatching(userWs.id);
    console.log(`[agent-diff] 已接入本地目录: ${userWs.rootPath} (id=${userWs.id})`);
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  // SSE clients per workspace
  const sseClients = new Map<string, Set<Response>>();

  engine.on('update', (workspaceId: string) => {
    const clients = sseClients.get(workspaceId);
    if (!clients || clients.size === 0) return;
    try {
      const payload = JSON.stringify(engine.getWorkspaceState(workspaceId));
      for (const res of clients) {
        res.write(`data: ${payload}\n\n`);
      }
    } catch {
      // Ignore serialization failures during teardown
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, port: PORT, workspaces: engine.listWorkspaces().length });
  });

  app.get('/api/workspaces', (_req: Request, res: Response) => {
    res.json({ workspaces: engine.listWorkspaces() });
  });

  app.post('/api/workspaces', (req: Request, res: Response) => {
    try {
      const { rootPath, name, watch = true } = req.body ?? {};
      if (!rootPath || typeof rootPath !== 'string') {
        res.status(400).json({ error: '请提供有效的本地文件夹绝对路径 (rootPath)' });
        return;
      }
      const ws = engine.attachWorkspace({ rootPath: rootPath.trim(), name });
      if (watch) {
        watcherManager.startWatching(ws.id);
      }
      res.status(201).json(engine.getWorkspaceState(ws.id));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/demo-reset', async (_req: Request, res: Response) => {
    try {
      await watcherManager.stopWatching('ws_demo');
      initDemoSandboxDirectory(DEMO_DIR);
      engine.resetWorkspaceHistory('ws_demo');
      await seedDemoAgentSession(engine, 'ws_demo');
      watcherManager.startWatching('ws_demo');
      res.json(engine.getWorkspaceState('ws_demo'));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get('/api/workspaces/:id/state', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      res.json(engine.getWorkspaceState(id));
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.get('/api/workspaces/:id/events', (req: Request, res: Response) => {
    const id = String(req.params.id);
    try {
      const initial = engine.getWorkspaceState(id);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders();

      res.write(`data: ${JSON.stringify(initial)}\n\n`);

      let set = sseClients.get(id);
      if (!set) {
        set = new Set();
        sseClients.set(id, set);
      }
      set.add(res);

      const keepAlive = setInterval(() => {
        res.write(': ping\n\n');
      }, 25000);

      req.on('close', () => {
        clearInterval(keepAlive);
        set?.delete(res);
      });
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/watch', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const { enabled } = req.body ?? {};
      if (enabled) {
        watcherManager.startWatching(id);
      } else {
        await watcherManager.stopWatching(id);
      }
      res.json(engine.getWorkspaceState(id));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/proposals', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const op = await engine.createProposal(id, req.body);
      res.status(201).json({ operation: op, state: engine.getWorkspaceState(id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/simulate', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const op = await triggerNextSimulatedProposal(engine, id);
      res.status(201).json({ operation: op, state: engine.getWorkspaceState(id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/operations/approve-all', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const ops = await engine.approveAllPending(id);
      res.json({ operations: ops, state: engine.getWorkspaceState(id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/operations/:opId/approve', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const opId = String(req.params.opId);
      const selectedFiles = Array.isArray(req.body?.selectedFiles)
        ? (req.body.selectedFiles as string[])
        : undefined;
      const op = await engine.approveOperation(id, opId, { selectedFiles });
      res.json({ operation: op, state: engine.getWorkspaceState(id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/operations/:opId/reject', (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const opId = String(req.params.opId);
      const op = engine.rejectOperation(id, opId);
      res.json({ operation: op, state: engine.getWorkspaceState(id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/operations/:opId/undo', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const opId = String(req.params.opId);
      const op = await engine.undoOperation(id, opId);
      res.json({ operation: op, state: engine.getWorkspaceState(id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/operations/:opId/redo', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const opId = String(req.params.opId);
      const op = await engine.redoOperation(id, opId);
      res.json({ operation: op, state: engine.getWorkspaceState(id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/operations/:opId/undo-file', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const opId = String(req.params.opId);
      const filePath = req.body?.path;
      if (!filePath || typeof filePath !== 'string') {
        res.status(400).json({ error: '请指定要撤销的文件路径 (path)' });
        return;
      }
      const op = await engine.undoSingleFile(id, opId, filePath);
      res.json({ operation: op, state: engine.getWorkspaceState(id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/workspaces/:id/rollback', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);
      const targetOpId = req.body?.targetOpId;
      if (!targetOpId || typeof targetOpId !== 'string') {
        res.status(400).json({ error: '请提供目标回滚节点 targetOpId 或 "baseline"' });
        return;
      }
      const op = await engine.rollbackToCheckpoint(id, targetOpId);
      res.json({ operation: op, state: engine.getWorkspaceState(id) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Serve built frontend if dist/ exists
  const distDir = path.join(PROJECT_ROOT, 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '127.0.0.1', () => {
    console.log(`[agent-diff] API 服务已启动: http://127.0.0.1:${PORT}`);
    console.log(`[agent-diff] 沙盒演示工作区: ${DEMO_DIR}`);
  });

  const shutdown = async () => {
    await watcherManager.stopAll();
    server.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[agent-diff] 启动失败:', err);
  process.exit(1);
});
