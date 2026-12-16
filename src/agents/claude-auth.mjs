import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from '../processes.mjs';

export function claudeEnvironment(stage, host = process.env) {
  return {
    PATH: host.PATH, HOME: host.HOME, TMPDIR: stage, LANG: 'en_US.UTF-8',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '0',
    ...(host.USER ? { USER: host.USER } : {}),
  };
}

// Only after explicit AI consent. Keep account identifiers out of logs, jobs and IPC.
export async function checkClaudeLogin({ command, args = [] }, signal) {
  const stage = await mkdtemp(join(tmpdir(), 'hub-auth-'));
  try {
    const result = await runProcess({
      command, cwd: stage, args: [...args, '--setting-sources', 'project', '--restricted', 'auth', 'status', '--json'],
    }, { env: claudeEnvironment(stage), timeoutMs: 10000, maxOutputBytes: 65536, signal });
    if (result.cleanupUnconfirmed || signal?.aborted) return 'unknown';
    const { loggedIn } = JSON.parse(result.stdout);
    if (loggedIn === true && result.status === 'completed') return 'authenticated';
    if (loggedIn === false && (result.exitCode === 1 || result.exitCode === 0)) return 'signed_out';
    return 'unknown';
  } catch {
    return 'unknown';
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
