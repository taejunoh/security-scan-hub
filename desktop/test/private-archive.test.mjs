import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../msix/archive.py', import.meta.url));
const python = (...args) => spawnSync('python3', args, { encoding: 'utf8' });
const skip = process.platform === 'win32' || python('-c', 'import sys; assert sys.version_info >= (3,11)').status !== 0;
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
function run(success, ...args) {
  const result = python(script, ...args);
  assert.equal(result.status, success ? 0 : 1, result.stderr);
  return result;
}
function setup(t) {
  const base = mkdtempSync(join(tmpdir(), 'private-archive-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const archive = join(base, 'archive'), restore = join(base, 'restore');
  for (const dir of [archive, restore]) mkdirSync(dir, { mode: 0o700 });
  const evidence = join(base, 'submission.txt');
  writeFileSync(evidence, 'synthetic receipt');
  const common = ['--archive-root', archive, '--run-url', 'https://example.org/run', '--record', evidence];
  return { base, archive, restore, evidence, common };
}
for (const type of ['zip', 'signed', 'unsigned']) {
  test('private round trip and tamper checks for ' + type, { skip }, t => {
    const { base, restore, common, evidence } = setup(t);
    const name = type === 'zip' ? 'Example App.zip' : 'Example.App_1.2.3.0_x64.msix';
    const file = join(base, name);
    const create = python('-c', `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as z:
    z.writestr('AppxManifest.xml', '<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"><Identity Name="Example.App" Publisher="CN=Example" Version="1.2.3.0" ProcessorArchitecture="x64"/></Package>')
    if sys.argv[2] == 'signed': z.writestr('AppxSignature.p7x', 'fixture')
`, file, type);
    assert.equal(create.status, 0, create.stderr);
    const original = hash(file);
    const build = join(base, 'build.json');
    writeFileSync(build, JSON.stringify({ schemaVersion: 1, signing: {status: 'unsigned-store-submission'},
      archiveVerification: {status: 'passed'}, identity: {name: 'Example.App', publisher: 'CN=Example', version: '1.2.3.0'},
      package: {filename: name, size: readFileSync(file).length, sha256: original} }));
    const unsigned = ['--msix', file, '--build-record', build];
    if (type === 'signed') run(false, ...common, ...unsigned);
    const args = type === 'unsigned' ? unsigned : ['--artifact', file, '--sha256', original];
    const result = run(true, ...common, ...args);
    const stored = result.stdout.trim(), folder = dirname(stored);
    const receipt = join(folder, 'receipt.json');
    assert.equal(result.stderr.trim(), 'Receipt SHA-256: ' + hash(receipt));
    const recover = ['--restore', folder, '--restore-root', restore, '--receipt-sha256', hash(receipt)];
    run(false, ...common, ...args);
    const output = run(true, ...recover).stdout.trim();
    assert.equal(hash(output), original);
    assert.equal(hash(join(dirname(output), basename(evidence))), hash(evidence));
    run(false, ...recover);
    rmSync(dirname(output), {recursive: true});
    writeFileSync(stored, 'altered');
    run(false, ...recover);
    assert.equal(existsSync(dirname(output)), false);
    writeFileSync(stored, readFileSync(file));
    writeFileSync(join(folder, basename(evidence)), 'altered');
    run(false, ...recover);
    writeFileSync(receipt, '{}');
    assert.match(run(false, ...recover).stderr, /independent record/);
    assert.equal(hash(file), original);
  });
}
test('reject wrong digest, linked inputs, broad permissions and Git worktrees', {skip}, t => {
  const { base, archive, common } = setup(t);
  const file = join(base, 'a.zip'), link = join(base, 'link.zip');
  writeFileSync(file, 'fixture');
  symlinkSync(file, link);
  const preserve = (path, digest = hash(file)) => run(false, ...common, '--artifact', path, '--sha256', digest);
  assert.match(preserve(file, '0'.repeat(64)).stderr, /SHA-256/);
  assert.match(preserve(link).stderr, /regular file/);
  chmodSync(archive, 0o755);
  assert.match(preserve(file).stderr, /0700/);
  chmodSync(archive, 0o700);
  writeFileSync(join(base, '.git'), 'gitdir: fixture');
  assert.match(preserve(file).stderr, /Git worktree/);
});
