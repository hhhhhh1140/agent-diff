import chokidar, { type FSWatcher } from 'chokidar';
import type { AgentDiffEngine } from './snapshotStore.js';

export class WorkspaceWatcherManager {
  private watchers = new Map<string, FSWatcher>();
  private debounceTimers = new Map<string, NodeJS.Timeout>();

  constructor(private engine: AgentDiffEngine) {}

  startWatching(workspaceId: string): boolean {
    if (this.watchers.has(workspaceId)) {
      return true;
    }

    const rootPath = this.engine.getWorkspaceRoot(workspaceId);
    const watcher = chokidar.watch(rootPath, {
      ignored: [
        /(^|[/\\])\.(git|agent-diff|DS_Store)/,
        /node_modules/,
        /dist(-server)?/,
      ],
      ignoreInitial: true,
      persistent: true,
      awaitWriteFinish: {
        stabilityThreshold: 120,
        pollInterval: 50,
      },
    });

    const scheduleCapture = () => {
      if (this.engine.isInternalWriting(workspaceId)) {
        return;
      }
      const existing = this.debounceTimers.get(workspaceId);
      if (existing) clearTimeout(existing);

      const timer = setTimeout(() => {
        this.debounceTimers.delete(workspaceId);
        this.engine.recordExternalChanges(workspaceId);
      }, 350);

      this.debounceTimers.set(workspaceId, timer);
    };

    watcher
      .on('add', scheduleCapture)
      .on('change', scheduleCapture)
      .on('unlink', scheduleCapture);

    this.watchers.set(workspaceId, watcher);
    this.engine.setWatchingStatus(workspaceId, true);
    return true;
  }

  async stopWatching(workspaceId: string): Promise<void> {
    const timer = this.debounceTimers.get(workspaceId);
    if (timer) {
      clearTimeout(timer);
      this.debounceTimers.delete(workspaceId);
    }

    const watcher = this.watchers.get(workspaceId);
    if (watcher) {
      await watcher.close();
      this.watchers.delete(workspaceId);
    }
    this.engine.setWatchingStatus(workspaceId, false);
  }

  async stopAll(): Promise<void> {
    for (const id of [...this.watchers.keys()]) {
      await this.stopWatching(id);
    }
  }
}
