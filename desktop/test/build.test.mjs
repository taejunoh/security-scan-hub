import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, realpath, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const build = await import('../build.mjs').catch(() => ({}));
const hostTarget = process.platform + '-' + process.arch;
const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
async function fixture(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'sec-hub-build-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function file(root, name, body = name) {
  const p = path.join(root, name); await mkdir(path.dirname(p), { recursive: true }); await writeFile(p, body);
}

test('a cached archive with the wrong digest is rejected before extraction', async t => {
  assert.equal(typeof build.verifyArchive, 'function', 'archive verification is required');
  const dir = await fixture(t); const archive = path.join(dir, 'runtime.zip'); await writeFile(archive, 'modified');
  await assert.rejects(build.verifyArchive(archive, { sha256: '0'.repeat(64), size: 8 }), /SHA-256/i);
  const actual = createHash('sha256').update('modified').digest('hex');
  await assert.rejects(build.verifyArchive(archive, { sha256: actual, size: 99 }), /size/i);
});

test('packaging requires absolute output and cache paths outside the real source tree', async t => {
  assert.equal(typeof build.validatePaths, 'function', 'path confinement is required');
  const dir = await fixture(t);
  await assert.rejects(build.validatePaths({ repository, out: 'relative', cache: dir }), /absolute/i);
  await assert.rejects(build.validatePaths({ repository, out: path.join(repository, 'dist'), cache: dir }), /outside/i);
  await assert.rejects(build.validatePaths({ repository, out: dir, cache: repository }), /outside/i);
  if (process.platform !== 'win32') {
    await symlink(repository, path.join(dir, 'repo-link'));
    await assert.rejects(build.validatePaths({ repository, out: path.join(dir, 'repo-link', 'dist'), cache: dir }), /outside/i);
  }
});

test('staging includes only app entrypoints, synthetic JSON and the explicit core payload', async t => {
  assert.equal(typeof build.stagePayload, 'function', 'allowlisted staging is required');
  const dir = await fixture(t); const repo = path.join(dir, 'repo'); const resources = path.join(dir, 'resources');
  for (const name of ['desktop/app/main.cjs', 'desktop/app/controller.mjs', 'desktop/app/policy.mjs', 'desktop/app/smoke.mjs', 'desktop/app/package.json', 'desktop/app/sample/run.json', 'desktop/app/demo/package-lock.json', 'src/dashboard/server.mjs', 'package.json']) await file(repo, name, name.endsWith('package.json') ? '{"version":"0.1.0"}' : name);
  for (const name of ['desktop/app/test/private.json', 'desktop/app/sample/secret.txt', 'desktop/app/demo/private.json', 'desktop/app/dev-scratch.mjs', 'verification/private.json', 'results/private.json', '.env', 'bin/sec-hub.mjs', 'examples/private.json']) await file(repo, name, 'PRIVATE');
  const payload = await build.stagePayload({ repository: repo, resources });
  assert.deepEqual(payload.files.map(f => f.path).sort(), ['app/controller.mjs', 'app/demo/package-lock.json', 'app/main.cjs', 'app/package.json', 'app/policy.mjs', 'app/sample/run.json', 'app/smoke.mjs', 'core/package.json', 'core/src/dashboard/server.mjs']);
  assert.equal(await readFile(path.join(resources, 'core/src/dashboard/server.mjs'), 'utf8'), 'src/dashboard/server.mjs');
  assert.deepEqual((await readdir(resources)).sort(), ['app', 'core']);
});

test('staging rejects symbolic source files rather than copying private targets', async t => {
  assert.equal(typeof build.stagePayload, 'function', 'safe staging is required');
  if (process.platform === 'win32') return t.skip('symlink privilege is not assumed on Windows');
  const dir = await fixture(t); const repo = path.join(dir, 'repo');
  await file(repo, 'desktop/app/package.json', '{}'); await file(repo, 'desktop/app/main.cjs'); await file(repo, 'package.json', '{}');
  await mkdir(path.join(repo, 'src')); await file(dir, 'private', 'SECRET'); await symlink(path.join(dir, 'private'), path.join(repo, 'src/leak.mjs'));
  await assert.rejects(build.stagePayload({ repository: repo, resources: path.join(dir, 'resources') }), /symbolic/i);
});

test('runtime validation requires both vendor notices and the executable', async t => {
  assert.equal(typeof build.validateRuntime, 'function', 'complete runtime validation is required');
  const dir = await fixture(t);
  await file(dir, 'electron.exe'); await file(dir, 'LICENSE');
  await assert.rejects(build.validateRuntime(dir, 'win32-x64'), /LICENSES.chromium.html/);
  await file(dir, 'LICENSES.chromium.html'); await build.validateRuntime(dir, 'win32-x64');
  await rm(path.join(dir, 'electron.exe'));
  await assert.rejects(build.validateRuntime(dir, 'win32-x64'), /electron.exe/);
});

test('macOS runtime validation rejects a Mach-O built for the other architecture', { skip: process.platform !== 'darwin' }, async t => {
  const { execFileSync } = await import('node:child_process');
  const dir = await fixture(t);
  await file(dir, 'LICENSE'); await file(dir, 'LICENSES.chromium.html');
  await mkdir(path.join(dir, 'Electron.app/Contents/MacOS'), { recursive: true });
  const executable = path.join(dir, 'Electron.app/Contents/MacOS/Electron');
  execFileSync('/usr/bin/lipo', [path.join(repository, 'src/native/darwin-acl-reader'), '-thin', 'x86_64', '-output', executable]);
  await build.validateRuntime(dir, 'darwin-x64');
  await assert.rejects(build.validateRuntime(dir, 'darwin-arm64'), /architecture/i);
});

test('platform layout returns the actual named executable and resources directory', () => {
  assert.equal(typeof build.platformLayout, 'function', 'native platform layout is required');
  const base = path.resolve('/package');
  for (const target of ['darwin-arm64', 'darwin-x64']) assert.deepEqual(build.platformLayout(base, target), { application: path.join(base, 'Security Scan Hub.app'), executable: path.join(base, 'Security Scan Hub.app/Contents/MacOS/SecHub'), resources: path.join(base, 'Security Scan Hub.app/Contents/Resources') });
  assert.deepEqual(build.platformLayout(base, 'win32-x64'), { application: path.join(base, 'Sec Hub'), executable: path.join(base, 'Sec Hub/Sec Hub.exe'), resources: path.join(base, 'Sec Hub/resources') });
  assert.throws(() => build.platformLayout(base, 'linux-x64'), /unsupported/i);
});

const smoke = await import('../smoke.mjs').catch(() => ({}));
test('packaged smoke rejects missing renderer evidence and mismatched embedded runtime', () => {
  assert.equal(typeof smoke.validateSummary, 'function', 'runtime smoke validation is required');
  const summary = { status: 'passed', runtime: { electron: '45.1.0', node: '24.22.1', platform: 'darwin', arch: 'arm64' }, checks: { rendererLoad: true, catalog: true, securityPreferences: true, folderSwitch: true, singleInstance: true, closedPort: true, executionUnavailable: true, nativeScan: true, firstUse: true, demoScan: true }, urls: ['http://127.0.0.1:12345/', 'http://127.0.0.1:12346/'], secondary: { exitCode: 0, signal: null } };
  assert.doesNotThrow(() => smoke.validateSummary(summary, { electron: '45.1.0', node: '24.22.1' }, 'darwin-arm64'));
  assert.throws(() => smoke.validateSummary({ ...summary, checks: { ...summary.checks, rendererLoad: false } }, { electron: '45.1.0', node: '24.22.1' }, 'darwin-arm64'), /rendererLoad/);
  assert.throws(() => smoke.validateSummary({ ...summary, checks: { ...summary.checks, demoScan: false } }, { electron: '45.1.0', node: '24.22.1' }, 'darwin-arm64'), /demoScan/);
  assert.throws(() => smoke.validateSummary({ ...summary, runtime: { ...summary.runtime, node: '22.0.0' } }, { electron: '45.1.0', node: '24.22.1' }, 'darwin-arm64'), /runtime/i);
  assert.throws(() => smoke.validateSummary({ ...summary, urls: ['https://example.com/', 'http://127.0.0.1:12346/'] }, { electron: '45.1.0', node: '24.22.1' }, 'darwin-arm64'), /loopback/i);
});

test('external smoke port probe fails while an owned server still listens', async t => {
  assert.equal(typeof smoke.assertClosedPort, 'function', 'external port verification is required');
  const { createServer } = await import('node:net'); const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/`;
  await assert.rejects(smoke.assertClosedPort(url), /still listening/i);
  await new Promise(resolve => server.close(resolve));
  await assert.doesNotReject(smoke.assertClosedPort(url));
});

test('macOS helper paths match the app bundle name and declare the renamed executable', { skip: process.platform !== 'darwin' }, async t => {
  const dir = await fixture(t); const app = path.join(dir, 'Security Scan Hub.app');
  const plist = keys => `<?xml version="1.0"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>${Object.entries(keys).map(([k,v]) => `<key>${k}</key><string>${v}</string>`).join('')}</dict></plist>`;
  await file(app, 'Contents/Info.plist', plist({ CFBundleExecutable: 'Electron', CFBundleIdentifier: 'com.github.Electron', CFBundleName: 'Electron', CFBundleDisplayName: 'Electron', CFBundleShortVersionString: '45.1.0', CFBundleVersion: '45.1.0', CFBundleIconFile: 'defaultElectron.icns', ElectronAsarIntegrity: 'removed' }));
  await file(app, 'Contents/MacOS/Electron');
  await file(app, 'Contents/Resources/defaultElectron.icns');
  await file(app, 'Contents/Frameworks/Electron Helper.app/Contents/Info.plist', plist({ CFBundleIdentifier: 'com.github.Electron.helper', CFBundleName: 'Electron Helper' }));
  await file(app, 'Contents/Frameworks/Electron Helper.app/Contents/MacOS/Electron Helper');
  await build.rebrandMac(app, '0.1.0');
  const { execFileSync } = await import('node:child_process');
  const plistValue = key => execFileSync('/usr/libexec/PlistBuddy', ['-c', `Print :${key}`, path.join(app, 'Contents/Info.plist')], { encoding: 'utf8' }).trim();
  assert.equal(plistValue('CFBundleName'), 'Security Scan Hub');
  assert.equal(plistValue('CFBundleDisplayName'), 'Security Scan Hub');
  assert.equal(plistValue('CFBundleIdentifier'), 'org.sechub.desktop');
  const icon = await readFile(path.join(app, 'Contents/Resources', plistValue('CFBundleIconFile')));
  assert.equal(icon.toString('ascii', 0, 4), 'icns');
  assert.equal(icon.readUInt32BE(4), icon.length);
  assert.deepEqual(await readdir(path.join(app, 'Contents/Resources')), ['SecurityScanHub.icns']);
  const helper = `${plistValue('CFBundleName')} Helper`;
  const helperContents = path.join(app, 'Contents', 'Frameworks', `${helper}.app`, 'Contents');
  await assert.doesNotReject(readFile(path.join(helperContents, 'MacOS', helper)));
  const helperPlistValue = key => execFileSync('/usr/libexec/PlistBuddy', ['-c', `Print :${key}`, path.join(helperContents, 'Info.plist')], { encoding: 'utf8' }).trim();
  assert.equal(helperPlistValue('CFBundleExecutable'), helper);
  assert.equal(helperPlistValue('CFBundleIdentifier'), 'org.sechub.desktop.helper');
});

test('staging rejects an app directory symlink before following its entrypoints', { skip: process.platform === 'win32' }, async t => {
  const dir = await fixture(t); const repo = path.join(dir, 'repo'); const external = path.join(dir, 'external');
  for (const name of ['package.json', 'main.cjs', 'controller.mjs', 'policy.mjs', 'smoke.mjs', 'sample/run.json']) await file(external, name, '{}');
  await mkdir(path.join(repo, 'desktop'), { recursive: true }); await symlink(external, path.join(repo, 'desktop/app'));
  await file(repo, 'package.json', '{}'); await file(repo, 'src/dashboard/server.mjs');
  await assert.rejects(build.stagePayload({ repository: repo, resources: path.join(dir, 'resources') }), /symbolic/i);
});

test('signing preparation removes Finder metadata only from the assembled output', { skip: process.platform !== 'darwin' }, async t => {
  assert.equal(typeof build.prepareMacSigning, 'function', 'normal signing metadata preparation is required');
  const { execFileSync } = await import('node:child_process'); const dir = await fixture(t);
  execFileSync('/usr/bin/xattr', ['-wx', 'com.apple.FinderInfo', '00'.repeat(32), dir]);
  execFileSync('/usr/bin/xattr', ['-w', 'org.sechub.test-preserved', 'preserved', dir]);
  await build.prepareMacSigning(dir);
  const names = execFileSync('/usr/bin/xattr', [dir], { encoding: 'utf8' });
  assert.equal(names.includes('com.apple.FinderInfo'), false);
  assert.equal(execFileSync('/usr/bin/xattr', ['-p', 'org.sechub.test-preserved', dir], { encoding: 'utf8' }).trim(), 'preserved');
});

test('smoke refuses a nonempty evidence directory before validating or launching an executable', async t => {
  const dir = await fixture(t); await file(dir, 'application-stderr.log', 'previous evidence');
  await assert.rejects(smoke.smoke({ executable: path.join(dir, 'missing-executable'), out: dir }), /empty/i);
  assert.equal(await readFile(path.join(dir, 'application-stderr.log'), 'utf8'), 'previous evidence');
});

async function signedMacFixture(t) {
  const { execFileSync } = await import('node:child_process');
  const { copyFile, chmod } = await import('node:fs/promises');
  const dir = await fixture(t); const application = path.join(dir, 'Security Scan Hub.app');
  await file(application, 'Contents/Info.plist', '<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>Fixture</string><key>CFBundleIdentifier</key><string>org.sechub.archive-fixture</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>');
  await mkdir(path.join(application, 'Contents/MacOS'), { recursive: true });
  await copyFile('/usr/bin/true', path.join(application, 'Contents/MacOS/Fixture')); await chmod(path.join(application, 'Contents/MacOS/Fixture'), 0o755);
  await file(application, 'Contents/Resources/preserved.txt', 'fixture metadata');
  execFileSync('/usr/bin/xattr', ['-w', 'org.sechub.test-preserved', 'preserved', path.join(application, 'Contents/Resources/preserved.txt')]);
  execFileSync('/usr/bin/xattr', ['-w', 'com.apple.quarantine', '0081;6ae30000;SecHubMetadataFixture;', path.join(application, 'Contents/Resources/preserved.txt')]);
  execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', application], { stdio: 'pipe' });
  return { dir, application };
}
async function fixtureInventory(root, prefix = '') {
  const { lstat } = await import('node:fs/promises'); const files = [];
  for (const name of (await readdir(path.join(root, prefix))).sort()) {
    const relative = path.join(prefix, name); const info = await lstat(path.join(root, relative));
    if (info.isDirectory()) files.push(...await fixtureInventory(root, relative));
    else files.push({ path: relative.split(path.sep).join('/'), type: 'file', size: info.size, mode: (info.mode & 0o777).toString(8), sha256: createHash('sha256').update(await readFile(path.join(root, relative))).digest('hex') });
  }
  return files;
}

test('Mac archive preserves a current app creation and modification date without invalidating the signature', { skip: process.platform !== 'darwin' }, async t => {
  const { execFileSync } = await import('node:child_process');
  const { stat } = await import('node:fs/promises');
  const { dir, application } = await signedMacFixture(t);
  execFileSync('/usr/bin/xcrun', ['SetFile', '-d', '01/01/1980 00:00:00', application]);
  const now = new Date();
  await build.setMacBundleDate(application, now);
  const result = await build.packAndVerify({ application, archive: path.join(dir, 'date.zip'), target: hostTarget, expectedFiles: await fixtureInventory(application) });
  t.after(() => rm(result.directory, { recursive: true, force: true }));
  const actual = await stat(result.application);
  assert.ok(Math.abs(actual.birthtimeMs - now.getTime()) < 5000, `birthtime: ${actual.birthtime}`);
  assert.ok(Math.abs(actual.mtimeMs - now.getTime()) < 5000, `mtime: ${actual.mtime}`);
});

test('Finder metadata on the app root does not hide the scanner, but tampering remains rejected', { skip: process.platform !== 'darwin' }, async t => {
  const { execFileSync } = await import('node:child_process');
  const { verifyMacApplication } = await import('../app/tools.mjs');
  const { application } = await signedMacFixture(t);
  const requirement = '=identifier "org.sechub.archive-fixture"';
  execFileSync('/usr/bin/xattr', ['-wx', 'com.apple.FinderInfo', '0000000000000000200000000000000000000000000000000000000000000000', application]);
  await verifyMacApplication(application, requirement);
  assert.match(execFileSync('/usr/bin/xattr', [application], { encoding: 'utf8' }), /com.apple.FinderInfo/);
  const inner = path.join(application, 'Contents/Resources/preserved.txt');
  execFileSync('/usr/bin/xattr', ['-wx', 'com.apple.FinderInfo', '0000000000000000200000000000000000000000000000000000000000000000', inner]);
  const old = process.env.DITTONORSRC; process.env.DITTONORSRC = '1';
  try { await assert.rejects(verifyMacApplication(application, requirement)); }
  finally { if (old === undefined) delete process.env.DITTONORSRC; else process.env.DITTONORSRC = old; }
  execFileSync('/usr/bin/xattr', ['-d', 'com.apple.FinderInfo', inner]);
  await writeFile(path.join(application, 'Contents/Resources/preserved.txt'), 'tampered');
  await assert.rejects(verifyMacApplication(application, requirement));
});

test('the actual packing and fresh extraction gate preserves quarantine and unrelated metadata', { skip: process.platform !== 'darwin' }, async t => {
  assert.equal(typeof build.packAndVerify, 'function', 'the distributable archive must be roundtrip verified');
  const { execFileSync } = await import('node:child_process');
  const { dir, application } = await signedMacFixture(t); const expectedFiles = await fixtureInventory(application);
  const previous = process.env.DITTONORSRC; process.env.DITTONORSRC = '1';
  let result;
  try { result = await build.packAndVerify({ application, archive: path.join(dir, 'fixture.zip'), target: hostTarget, expectedFiles }); }
  finally { if (previous === undefined) delete process.env.DITTONORSRC; else process.env.DITTONORSRC = previous; }
  t.after(() => rm(result.directory, { recursive: true, force: true }));
  assert.deepEqual(result.files, expectedFiles);
  assert.equal(result.verification.macStrictSignature, true);
  const preserved = path.join(result.application, 'Contents/Resources/preserved.txt');
  assert.equal(execFileSync('/usr/bin/xattr', ['-p', 'org.sechub.test-preserved', preserved], { encoding: 'utf8' }).trim(), 'preserved');
  assert.match(execFileSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', preserved], { encoding: 'utf8' }).trim(), /^0081;/);
  assert.equal(execFileSync('/usr/bin/xattr', [result.application], { encoding: 'utf8' }).includes('com.apple.FinderInfo'), false);
});

test('the distributable gate rejects an archive whose extracted bytes differ from the signed inventory', { skip: process.platform !== 'darwin' }, async t => {
  assert.equal(typeof build.packAndVerify, 'function', 'roundtrip inventory comparison is required');
  const { dir, application } = await signedMacFixture(t); const expectedFiles = await fixtureInventory(application); expectedFiles[0].sha256 = '0'.repeat(64);
  await assert.rejects(build.packAndVerify({ application, archive: path.join(dir, 'fixture.zip'), target: hostTarget, expectedFiles }), /inventory/i);
});

test('the distributable gate rejects invalid attached Finder metadata after extraction without repairing it', { skip: process.platform !== 'darwin' }, async t => {
  assert.equal(typeof build.packAndVerify, 'function', 'post-extraction signature verification is required');
  const { execFileSync } = await import('node:child_process'); const { dir, application } = await signedMacFixture(t);
  execFileSync('/usr/bin/xattr', ['-wx', 'com.apple.FinderInfo', '0000000000000000200000000000000000000000000000000000000000000000', path.join(application, 'Contents/Resources/preserved.txt')]);
  await assert.rejects(build.packAndVerify({ application, archive: path.join(dir, 'fixture.zip'), target: hostTarget, expectedFiles: await fixtureInventory(application) }), /codesign|Finder|attached/i);
});

test('Developer ID options cannot affect Windows and notarization requires Developer ID', async () => {
  const invalid = [
    { target: 'win32-x64', macSignIdentity: 'Developer ID Application: Example (AAAAAAAAAA)' },
    { target: 'darwin-arm64', notaryProfile: 'example' },
    { target: 'darwin-arm64', macSignIdentity: '-' },
  ];
  for (const options of invalid) await assert.rejects(build.build(options), /Developer ID|macOS/i);
});

test('the Apple silicon host requires an explicit opt-in to build an Intel package', { skip: hostTarget !== 'darwin-arm64' }, async () => {
  const options = { target: 'darwin-x64', macSignIdentity: 'Developer ID Application: Example (AAAAAAAAAA)', notaryProfile: 'example' };
  await assert.rejects(build.build(options), /native target/i);
  await assert.rejects(build.build({ ...options, allowMacCrossArch: true }), /absolute paths/i);
});

test('the Intel packaging opt-in cannot bypass Windows host validation', async () => {
  await assert.rejects(build.build({ target: 'win32-x64', allowMacCrossArch: true }), /Intel macOS.*Apple silicon/i);
});

test('macOS rejects a matching scanner hash in an unsealed Developer ID receipt', { skip: process.platform !== 'darwin' }, async t => {
  const { verifiedOSV } = await import('../app/tools.mjs');
  const { copyFile } = await import('node:fs/promises');
  const dir = await fixture(t);
  const contents = path.join(await realpath(dir), 'Contents');
  const resources = path.join(contents, 'Resources');
  const binary = JSON.parse(await readFile(path.join(repository, 'desktop/app/osv-lock.json'), 'utf8')).targets[hostTarget];
  const contentsPath = path.join('MacOS', binary.filename);
  const scanner = path.join(contents, contentsPath);
  await mkdir(path.dirname(scanner), { recursive: true });
  await copyFile('/usr/bin/true', scanner);
  const replacement = await readFile(scanner);
  const packagedBinary = { path: 'Contents/' + contentsPath, size: replacement.length, sha256: createHash('sha256').update(replacement).digest('hex') };
  const metadata = { target: hostTarget, signing: { kind: 'developer-id' }, bundledTools: { osv: { binary, packagedBinary } } };
  await file(resources, 'desktop-build.json', JSON.stringify(metadata));
  assert.equal(await verifiedOSV(resources), null);
});

test('the macOS build rejects an output symlink even if its destination is empty', { skip: process.platform !== 'darwin' }, async t => {
  const dir = await fixture(t);
  const destination = path.join(dir, 'destination');
  const out = path.join(dir, 'output');
  const cache = path.join(dir, 'cache');
  await mkdir(destination);
  await symlink(destination, out);
  const lock = JSON.parse(await readFile(path.join(repository, 'desktop/runtime-lock.json'), 'utf8'));
  await file(cache, lock.targets[hostTarget].filename, 'invalid offline cache fixture');
  await assert.rejects(build.build({ target: hostTarget, out, cache, allowDirty: true }), /empty real directory/i);
  assert.deepEqual(await readdir(destination), []);
});

test('failed macOS packaging keeps its partial archive in the private checkpoint', async t => {
  const dir = await fixture(t);
  const out = path.join(dir, 'output');
  await mkdir(out);
  const failure = new Error('Could not write SHA256SUMS.txt');
  let checkpoint;
  await assert.rejects(build.withMacBuildOutput(out, async stage => {
    checkpoint = stage;
    await file(stage, 'archive.zip', 'partial package');
    throw failure;
  }), error => error.cause === failure && error.message.includes(checkpoint));
  assert.equal(path.isAbsolute(checkpoint), true);
  assert.deepEqual(await readdir(out), []);
  assert.equal(await readFile(path.join(checkpoint, 'archive.zip'), 'utf8'), 'partial package');
});

test('macOS output is published to the canonical parent even if its alias is retargeted', { skip: process.platform === 'win32' }, async t => {
  const { unlink } = await import('node:fs/promises');
  const dir = await fixture(t);
  const first = path.join(dir, 'first');
  const second = path.join(dir, 'second');
  const alias = path.join(dir, 'alias');
  await mkdir(first);
  await mkdir(second);
  await symlink(first, alias);
  const { destination } = await build.withMacBuildOutput(path.join(alias, 'output'), async stage => {
    await file(stage, 'archive.zip', 'completed package');
    await unlink(alias);
    await symlink(second, alias);
  });
  assert.equal(destination, path.join(await realpath(first), 'output'));
  assert.equal(await readFile(path.join(destination, 'archive.zip'), 'utf8'), 'completed package');
  assert.deepEqual(await readdir(second), []);
});

test('the macOS output transaction rejects a parent alias into source', { skip: process.platform === 'win32' }, async t => {
  const dir = await fixture(t);
  const alias = path.join(dir, 'source-alias');
  await symlink(repository, alias);
  await assert.rejects(build.withMacBuildOutput(path.join(alias, 'forbidden-mac-output'), () => {
    assert.fail('Must not stage outputs inside source');
  }), /outside the source repository/i);
});

test('packaged notice verification rejects missing and altered final files', async t => {
  const dir = await fixture(t);
  const root = path.join(dir, 'repo');
  const resources = path.join(dir, 'resources');
  const electronLicenses = path.join(dir, 'electron');
  for (const name of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) {
    await file(root, name);
    await file(resources, `licenses/security-scan-hub/${name}`, name);
  }
  for (const name of ['src/web/fonts/OFL.txt', 'src/agents/third-party/Cloudflare-MIT.txt']) {
    await file(root, name);
    await file(resources, `core/${name}`, name);
  }
  for (const name of ['LICENSE', 'LICENSES.chromium.html']) {
    await file(electronLicenses, name);
    await file(resources, `licenses/electron/${name}`, name);
  }
  await file(resources, 'tools/osv/LICENSE', 'osv');
  const license = { filename: 'LICENSE', size: 3, sha256: createHash('sha256').update('osv').digest('hex') };
  await file(root, 'desktop/app/osv-lock.json', JSON.stringify({ license }));
  for (const name of build.ffmpegNotices) {
    await file(root, `desktop/licenses/${name}`, name);
    await file(resources, `licenses/ffmpeg/${name}`, name);
  }
  const options = { root, resources, electronLicenses };

  await build.verifyPackagedNotices(options);
  for (const name of build.ffmpegNotices) {
    await file(resources, `licenses/ffmpeg/${name}`, 'altered');
    await assert.rejects(build.verifyPackagedNotices(options), /Packaged notice differs/);
    await file(resources, `licenses/ffmpeg/${name}`, name);
  }
  await file(resources, 'licenses/electron/LICENSES.chromium.html', 'different credits');
  await assert.rejects(build.verifyPackagedNotices(options), /Packaged Electron notice differs/);
  await rm(path.join(resources, 'licenses/security-scan-hub/NOTICE'));
  await assert.rejects(build.verifyPackagedNotices(options), /ENOENT/);
});

test('FFmpeg pins cannot be reused for another platform or Electron version', async () => {
  const lock = JSON.parse(await readFile(path.join(repository, 'desktop/runtime-lock.json')));
  for (const target of ['darwin-arm64', 'darwin-x64', 'win32-x64']) {
    const pin = build.codecPin(lock, target);
    assert.equal(pin.library.filename, path.basename(build.codecPath(target)));
    assert.throws(() => build.codecPin({ ...lock, electron: '0' }, target), /FFmpeg pin/);
    assert.throws(() => build.codecPin({ ...lock, ffmpeg: {} }, target), /FFmpeg pin/);
  }
  lock.ffmpeg['darwin-x64'] = lock.ffmpeg['darwin-arm64'];
  assert.throws(() => build.codecPin(lock, 'darwin-x64'), /FFmpeg pin/);
});

test('Windows inventory excludes legacy shader compilers while retaining DXC', () => {
  build.checkWindowsFiles([{ path: 'dxcompiler.dll' }]);
  for (const path of ['d3dcompiler_47.dll', 'resources/D3DCompiler_43.DLL', 'nested\\D3DCompiler.dll']) {
    assert.throws(() => build.checkWindowsFiles([{ path }]), /App-local D3DCompiler/);
  }
});

test('native helper requires system UCRT and rejects additional runtime DLLs', async () => {
  const { checkImports } = await import('../../scripts/windows-helper.mjs');
  const base = 'DLL Name: ADVAPI32.dll\nDLL Name: KERNEL32.dll\n';
  const good = base + 'DLL Name: api-ms-win-crt-runtime-l1-1-0.dll\n';
  assert.equal(checkImports(good).length, 3);
  assert.throws(() => checkImports(base), /imports/);
  assert.throws(() => checkImports(good + 'DLL Name: VCRUNTIME140.dll'), /imports/);
});

test('COFF map identifies MinGW startup and archive members', async () => {
  const { checkLinkMap } = await import('../../scripts/windows-helper.mjs');
  const map = 'lib/crt2u.o:(.text)\nlib64_libmingw32_a-xthdloc.o:(.text)';
  checkLinkMap(map);
  assert.throws(() => checkLinkMap(map + '\nlibvcruntime.lib'), /CRT link map/);
  assert.throws(() => checkLinkMap('lib/crt2u.o:(.text)'), /CRT link map/);
});

test('Windows DXC is tied to one reviewed root DLL and complete notices', async t => {
  const resources = await fixture(t);
  const dir = path.join(resources, 'licenses/windows');
  await mkdir(dir, { recursive: true });
  const dxc = { path: 'dxcompiler.dll', sha256: build.dxcSha256 };
  const verify = files => build.verifyWindowsPayload(files, resources);
  for (const name of ['LLVM-MinGW.txt', 'DXC-LICENSE.txt', 'DXC-REGEX.txt', 'DXC-HLSL-LICENSE.txt', 'DXC-ThirdPartyNotices.txt']) {
    await writeFile(path.join(dir, name), await readFile(path.join(repository, 'desktop/licenses', name)));
  }
  await verify([dxc]);
  for (const files of [[], [{ ...dxc, sha256: '0'.repeat(64) }], [dxc, { ...dxc, path: 'nested/DXCompiler.dll' }]]) {
    await assert.rejects(verify(files), /Windows DXC runtime/);
  }
  const notice = path.join(dir, 'DXC-ThirdPartyNotices.txt');
  await writeFile(notice, 'incomplete');
  await assert.rejects(verify([dxc]), /Windows notice differs/);
  await rm(notice);
  await assert.rejects(verify([dxc]), /ENOENT/);
});
