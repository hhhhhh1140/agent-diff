import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { AgentDiffEngine } from '../engine/snapshotStore.js';

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'agent-diff-test-'));
}

test('full lifecycle: propose -> preview -> selective approve -> undo file -> undo/redo -> time-travel rollback', async () => {
  const dir = createTempDir();
  try {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'line 1\nline 2\nline 3\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'hello world\n', 'utf8');

    const engine = new AgentDiffEngine();
    const ws = engine.attachWorkspace({ rootPath: dir, name: 'test-ws' });

    // 1. Propose multi-file change (pending, does NOT touch disk yet)
    const prop1 = await engine.createProposal(ws.id, {
      title: 'Update a.txt and create c.txt',
      agentName: 'Test Agent',
      rationale: 'Verify preview does not mutate disk before approval',
      files: [
        { path: 'a.txt', action: 'edit', content: 'line 1\nline TWO\nline 3\n' },
        { path: 'c.txt', action: 'create', content: 'brand new file\n' },
      ],
    });

    assert.equal(prop1.status, 'pending');
    assert.equal(prop1.stats.filesChanged, 2);
    assert.equal(prop1.stats.additions, 2);
    assert.equal(prop1.stats.deletions, 1);
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'line 1\nline 2\nline 3\n');
    assert.equal(fs.existsSync(path.join(dir, 'c.txt')), false);

    // 2. Approve step 1
    const applied1 = await engine.approveOperation(ws.id, prop1.id);
    assert.equal(applied1.status, 'applied');
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'line 1\nline TWO\nline 3\n');
    assert.equal(fs.readFileSync(path.join(dir, 'c.txt'), 'utf8'), 'brand new file\n');

    // 3. Undo single file (c.txt) -> c.txt deleted, a.txt stays modified
    await engine.undoSingleFile(ws.id, prop1.id, 'c.txt');
    assert.equal(fs.existsSync(path.join(dir, 'c.txt')), false);
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'line 1\nline TWO\nline 3\n');

    // 4. Undo full operation -> a.txt restored
    const undone = await engine.undoOperation(ws.id, prop1.id);
    assert.equal(undone.status, 'reverted');
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'line 1\nline 2\nline 3\n');

    // 5. Redo operation -> both a.txt and c.txt restored to afterSnapshot
    const redone = await engine.redoOperation(ws.id, prop1.id);
    assert.equal(redone.status, 'applied');
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'line 1\nline TWO\nline 3\n');
    assert.equal(fs.readFileSync(path.join(dir, 'c.txt'), 'utf8'), 'brand new file\n');

    // 6. Shell command with filesystem side-effect
    const shellProp = await engine.createProposal(ws.id, {
      title: 'Generate report via shell',
      command: 'echo "generated-by-shell" > report.txt',
    });
    assert.equal(shellProp.status, 'pending');
    const shellApplied = await engine.approveOperation(ws.id, shellProp.id);
    assert.equal(shellApplied.shellResult?.exitCode, 0);
    assert.equal(shellApplied.files.length, 1);
    assert.equal(shellApplied.files[0].path, 'report.txt');
    assert.equal(fs.existsSync(path.join(dir, 'report.txt')), true);

    // 7. Time-travel rollback to baseline -> workspace returns to exact original files
    const rollbackOp = await engine.rollbackToCheckpoint(ws.id, 'baseline');
    assert.equal(rollbackOp.kind, 'rollback');
    assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'line 1\nline 2\nline 3\n');
    assert.equal(fs.existsSync(path.join(dir, 'c.txt')), false);
    assert.equal(fs.existsSync(path.join(dir, 'report.txt')), false);

    // 8. Risk analyzer catches dangerous shell commands & path traversal guard blocks escaping
    const risky = await engine.createProposal(ws.id, {
      title: 'Dangerous command',
      command: 'rm -rf ./something',
    });
    assert.equal(risky.risk.level, 'high');

    await assert.rejects(
      () =>
        engine.createProposal(ws.id, {
          title: 'Path escape attempt',
          files: [{ path: '../outside.txt', action: 'create', content: 'nope' }],
        }),
      /路径越界/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
