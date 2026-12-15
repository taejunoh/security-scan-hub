import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkSource, checkManifest } from '../../scripts/check-release-compliance.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = async name => JSON.parse(await readFile(join(root, name)));
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'license-check-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const baseline = await read('scripts/release-license-baseline.json');
  for (const file of [...Object.keys(baseline.source), 'package.json', 'desktop/app/package.json']) {
    const destination = join(directory, file);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(root, file), destination);
  }
  return directory;
}

test('offline source verification passes but cannot approve distribution', async () => {
  await checkSource();
  const run = (...args) => spawnSync(process.execPath, ['scripts/check-release-compliance.mjs', ...args], { cwd: root, encoding: 'utf8' });
  assert.equal(run().status, 0);
  const release = run('--release');
  assert.equal(release.status, 1);
  assert.match(release.stderr, /LGPL.*codecs.*Microsoft.*Anthropic.*owner approval/);
  assert.equal(run('--manifest', '--release').status, 1);
  assert.equal(run('--approve').status, 1);
});

test('new dependency metadata, lockfiles and changed licenses require review', async t => {
  const dir = await fixture(t);
  await checkSource(dir);
  for (const file of ['package.json', 'desktop/app/package.json']) {
    const original = await read(file);
    for (const change of [{ dependencies: { demo: '1' } }, { license: 'MIT' }, { private: false }]) {
      await writeFile(join(dir, file), JSON.stringify({ ...original, ...change }));
      await assert.rejects(checkSource(dir), /declaration|licensing/);
    }
    await writeFile(join(dir, file), JSON.stringify(original));
  }
  await writeFile(join(dir, 'package-lock.json'), '{}');
  await assert.rejects(checkSource(dir), /lockfile/);
});

test('changed runtime, bundled component, notices or missing text fail', async t => {
  const dir = await fixture(t);
  for (const file of ['desktop/runtime-lock.json', 'desktop/app/osv-lock.json', 'NOTICE',
    'src/web/fonts/PretendardVariable.woff2', 'docs/notices/security-scan-hub-interim-desktop-notices.zip']) {
    await writeFile(join(dir, file), 'changed');
    await assert.rejects(checkSource(dir), /baseline changed/);
    await copyFile(join(root, file), join(dir, file));
  }
  await rm(join(dir, 'src/web/fonts/OFL.txt'));
  await assert.rejects(checkSource(dir), /OFL.txt/);
});

test('rejects drifted runtime and incomplete desktop inventory even with valid lockfile references', async t => {
  const dir = await fixture(t);
  const file = join(dir, 'build.manifest.json');
  const target = 'win32-x64';
  const runtime = await read('desktop/runtime-lock.json');
  const osv = await read('desktop/app/osv-lock.json');
  const manifest = { schemaVersion: 1, target,
    runtime: { electron: runtime.electron, node: runtime.node, officialArchive: runtime.targets[target] },
    bundledTools: { osv: { binary: osv.targets[target], version: osv.version, license: osv.license } } };
  await writeFile(file, JSON.stringify(manifest));
  await assert.rejects(checkManifest(file), /inventory/);
  manifest.runtime.officialArchive.sha256 = '0'.repeat(64);
  await writeFile(file, JSON.stringify(manifest));
  await assert.rejects(checkManifest(file), /Unreviewed runtime/);
});
