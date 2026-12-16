import test from 'node:test';
import assert from 'node:assert/strict';
import { checkClaudeLogin, claudeEnvironment } from '../src/agents/claude-auth.mjs';

test('review login and execution use the same minimal native environment', () => {
  const env = claudeEnvironment('/stage', { HOME: '/home', USER: 'tester', PATH: '/bin',
    ANTHROPIC_API_KEY: 'secret', CLAUDE_CODE_OAUTH_TOKEN: 'secret', NODE_OPTIONS: 'no', OTHER: 'no' });
  assert.deepEqual(Object.keys(env).sort(), ['CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD', 'CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'HOME','LANG','PATH','TMPDIR','USER']);
  assert.equal(env.TMPDIR, '/stage');
});

test('auth preflight only returns a state and never accepts failed or ambiguous output', async () => {
  for (const [value, code, expected] of [[true,0,'authenticated'],[false,1,'signed_out'],[true,1,'unknown'],['yes',0,'unknown'],[null,0,'unknown']]) {
    const script = `
      const expected = ['--setting-sources','project','--restricted','auth','status','--json'];
      if (JSON.stringify(process.argv.slice(1)) !== JSON.stringify(expected)) process.exit(9);
      console.error('fake private diagnostic');
      console.log(${value === null ? "'bad input'" : JSON.stringify(JSON.stringify({ loggedIn: value, email: 'private@example.invalid' }))});
      process.exitCode = ${code};
    `;
    assert.equal(await checkClaudeLogin({command: process.execPath, args: ['-e',script,'--']}), expected);
  }
});
