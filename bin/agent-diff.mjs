#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const cmd = args[0] || 'help';

function getFlag(name, fallback = undefined) {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return fallback;
  return args[idx + 1];
}

function hasFlag(name) {
  return args.includes(name);
}

const API_BASE = process.env.AGENT_DIFF_URL || 'http://127.0.0.1:4318';

async function main() {
  if (cmd === 'start' || cmd === 'watch') {
    const targetDir = path.resolve(getFlag('--dir', args[1] && !args[1].startsWith('--') ? args[1] : process.cwd()));
    const port = getFlag('--port', '4318');
    console.log(`Starting Agent Diff on http://127.0.0.1:${port}`);
    console.log(`Watching workspace: ${targetDir}`);

    const entry = fs.existsSync(path.join(ROOT, 'dist-server/server/index.js'))
      ? ['node', [path.join(ROOT, 'dist-server/server/index.js')]]
      : ['npx', ['tsx', path.join(ROOT, 'server/index.ts')]];

    const child = spawn(entry[0], entry[1], {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        AGENT_DIFF_PORT: port,
        AGENT_DIFF_WORKSPACE: targetDir,
      },
    });
    child.on('exit', (code) => process.exit(code ?? 0));
    return;
  }

  if (cmd === 'propose') {
    const workspaceId = getFlag('--workspace', 'ws_demo');
    const title = getFlag('--title', 'CLI Proposed Change');
    const filePath = getFlag('--file');
    const contentFile = getFlag('--content-file');
    const action = getFlag('--action', 'edit');
    const agentName = getFlag('--agent', 'CLI Agent');
    const rationale = getFlag('--rationale', 'Submitted via agent-diff CLI');

    if (!filePath) {
      console.error('Missing --file <relative-path>');
      process.exit(1);
    }

    let content = undefined;
    if (action !== 'delete') {
      if (contentFile) {
        content = fs.readFileSync(path.resolve(contentFile), 'utf8');
      } else {
        content = fs.readFileSync(0, 'utf8');
      }
    }

    const res = await fetch(`${API_BASE}/api/workspaces/${workspaceId}/proposals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        agentName,
        rationale,
        autoApply: hasFlag('--auto-apply'),
        files: [{ path: filePath, action, content }],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      console.error('Error:', data.error);
      process.exit(1);
    }
    console.log(JSON.stringify({ id: data.operation.id, status: data.operation.status, risk: data.operation.risk }, null, 2));
    return;
  }

  if (cmd === 'run') {
    const workspaceId = getFlag('--workspace', 'ws_demo');
    const title = getFlag('--title', 'Shell Command Proposal');
    const dashIdx = args.indexOf('--');
    const command = dashIdx >= 0 ? args.slice(dashIdx + 1).join(' ') : getFlag('--cmd');
    if (!command) {
      console.error('Usage: agent-diff run --workspace ws_demo --title "Run tests" -- npm test');
      process.exit(1);
    }
    const res = await fetch(`${API_BASE}/api/workspaces/${workspaceId}/proposals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title,
        agentName: getFlag('--agent', 'CLI Shell Wrapper'),
        rationale: `Command proposed via CLI: ${command}`,
        command,
        autoApply: hasFlag('--auto-apply'),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      console.error('Error:', data.error);
      process.exit(1);
    }
    console.log(JSON.stringify({ id: data.operation.id, status: data.operation.status, risk: data.operation.risk }, null, 2));
    return;
  }

  console.log(`Agent Diff CLI

Usage:
  agent-diff watch [dir] [--port 4318]
      Start Agent Diff workbench and watch a local directory in real time.

  agent-diff propose --workspace <id> --title "..." --file <relPath> [--content-file <path>] [--action edit|create|delete]
      Submit a file change proposal into Agent Diff for visual diff & approval.

  agent-diff run --workspace <id> --title "..." -- <shell command>
      Submit a shell command proposal for preview, risk check, and side-effect diffing.
`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
