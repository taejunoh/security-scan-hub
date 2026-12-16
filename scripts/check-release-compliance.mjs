import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { verifyWindowsPayload, windowsNotices, codecPath, codecPin, ffmpegNotices, inventory, platformLayout, verifyArchive, verifyPackagedNotices } from '../desktop/build.mjs';

const repository = fileURLToPath(new URL('../', import.meta.url));
const baseline = JSON.parse(await readFile(new URL('release-license-baseline.json', import.meta.url)));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const dependencyKeys = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies',
  'bundledDependencies', 'bundleDependencies', 'workspaces', 'overrides'];

export async function checkSource(root = repository) {
  for (const prefix of ['', 'desktop/app']) {
    const file = join(root, prefix, 'package.json');
    const metadata = await json(file);
    if (metadata.license !== 'Apache-2.0' || metadata.private !== true) throw Error('Unexpected package licensing or privacy in ' + file);
    for (const key of dependencyKeys) {
      if (Object.hasOwn(metadata, key)) throw Error('Review new dependency declaration in ' + file + ' (' + key + ')');
    }
    for (const name of ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb']) {
      const path = join(root, prefix, name);
      const entry = await lstat(path).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (entry) throw Error('Review new lockfile ' + path);
    }
  }
  for (const [relative, digest] of Object.entries(baseline.source)) {
    const file = join(root, relative);
    if (!(await lstat(file)).isFile()) throw Error('Expected regular file ' + relative);
    const bytes = await readFile(file);
    const contents = /\.(woff2|zip)$/.test(relative) ? bytes : bytes.toString('utf8').replaceAll('\r\n', '\n');
    if (sha256(contents) !== digest) throw Error('License baseline changed, review ' + relative);
  }
}

export async function checkManifest(file) {
  const manifest = await json(file);
  const runtime = await json(join(repository, 'desktop/runtime-lock.json'));
  const osv = await json(join(repository, 'desktop/app/osv-lock.json'));
  const { target, finalFiles, archiveVerification, archive } = manifest;
  const layout = platformLayout(join(dirname(file), 'package'), target);
  const tool = manifest.bundledTools?.osv;
  if (manifest.schemaVersion !== 1 || manifest.runtime?.electron !== runtime.electron ||
      manifest.runtime.node !== runtime.node || !isDeepStrictEqual(manifest.runtime.officialArchive, runtime.targets[target]) ||
      tool?.version !== osv.version || !isDeepStrictEqual(tool.binary, osv.targets[target]) ||
      !isDeepStrictEqual(tool.license, osv.license) || Object.keys(manifest.bundledTools).length !== 1) {
    throw Error('Unreviewed runtime or bundled tool');
  }
  if (archiveVerification?.status !== 'passed' || archiveVerification.nativeTemporaryExtraction !== true ||
      !Array.isArray(finalFiles) || archiveVerification.inventoryFiles !== finalFiles.length ||
      manifest.finalFilesSha256 !== sha256(JSON.stringify(finalFiles, null, 2) + '\n') ||
      manifest.finalFilesSha256 !== archiveVerification.inventorySha256 ||
      !/^[\w.-]+\.zip$/.test(archive.filename)) throw Error('Invalid desktop archive inventory');
  const pin = codecPin(runtime, target);
  const codec = finalFiles.find(entry => entry.path === codecPath(target));
  if (!isDeepStrictEqual(manifest.runtime.ffmpeg, pin) || codec?.type !== 'file' ||
      !isDeepStrictEqual(manifest.packagedFFmpeg, codec)) throw Error('Unverified FFmpeg provenance');
  // Developer ID signing changes Mach-O bytes. The pre-signing input was
  // checked in staging. Bind the signed result to the extracted inventory.
  if (target === 'win32-x64' || manifest.signing?.kind !== 'developer-id') {
    await verifyArchive(join(layout.application, codec.path), pin.library);
  }
  await verifyArchive(join(dirname(file), archive.filename), archive);
  if (!isDeepStrictEqual(await inventory(layout.application), finalFiles)) {
    throw Error('Extracted package differs from the build inventory');
  }
  await verifyPackagedNotices({ resources: layout.resources });
  const prefix = target.startsWith('darwin-') ? 'Contents/Resources/' : 'resources/';
  const required = {
    'licenses/electron/LICENSE': baseline.electronLicense,
    'licenses/electron/LICENSES.chromium.html': baseline.chromiumCredits[target],
    'tools/osv/LICENSE': osv.license.sha256,
    'core/src/web/fonts/PretendardVariable.woff2': baseline.source['src/web/fonts/PretendardVariable.woff2'],
  };
  if (target === 'win32-x64') {
    await verifyWindowsPayload(finalFiles, layout.resources);
    for (const name of windowsNotices) {
      required['licenses/windows/' + name] = sha256(await readFile(join(repository, 'desktop/licenses', name)));
    }
    required['core/src/native/windows-safe-io.exe'] = manifest.windowsSafeIO?.sha256;
  }
  for (const path of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'src/web/fonts/OFL.txt', 'src/agents/third-party/Cloudflare-MIT.txt']) {
    required[(path.startsWith('src/') ? 'core/' : 'licenses/security-scan-hub/') + path] = sha256(await readFile(join(repository, path)));
  }
  for (const name of ffmpegNotices) {
    required['licenses/ffmpeg/' + name] = sha256(await readFile(join(repository, 'desktop/licenses', name)));
  }
  for (const [name, digest] of Object.entries(required)) {
    const matches = finalFiles.filter(entry => entry.path === prefix + name);
    if (matches.length !== 1 || matches[0].type !== 'file' || matches[0].sha256 !== digest) throw Error('Missing or changed inventory item ' + name);
    await verifyArchive(join(layout.resources, name), matches[0]);
  }
}

async function main(args) {
  let manifest;
  let release = false;
  while (args.length) {
    const option = args.shift();
    if (option === '--manifest' && !manifest && args[0] && !args[0].startsWith('-')) manifest = args.shift();
    else if (option === '--release') release = true;
    else throw Error('Usage: node scripts/check-release-compliance.mjs [--manifest FILE] [--release]');
  }
  await checkSource();
  if (manifest) await checkManifest(resolve(manifest));
  console.log('Reviewed input hashes match' + (manifest ? ' and desktop evidence matches' : ' (source only)') + '. Desktop distribution remains paused.');
  if (release) throw Error('Release blocked pending LGPL source and recipient rights, codecs, Microsoft redistribution, Anthropic terms, platform validation and owner approval.');
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
