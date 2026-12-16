"""Build a private source companion and replay it without the source checkout."""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CHROMIUM = '29eb03535d5f2f4f899b95f22a92413ffde5284e'
ELECTRON = '45d20ec03000aac41e73b2abdb707936b4f98ed0'
FFMPEG = '9db86ce5b5b454dfc96c435f9f0723012980c37f'
BASE = 'https://chromium.googlesource.com/chromium/src/'
# Gitiles recompresses archives. Pin every regular file by name and bytes.
TREES = {
    'ffmpeg-9db86ce5.tar.gz': ('ffmpeg', '53f895d48d1315ec238b89cef466cbb9ae32dd0198fee6e3817f469b87803bd9',
        f'https://chromium.googlesource.com/chromium/third_party/ffmpeg/+archive/{FFMPEG}.tar.gz'),
    'chromium-third_party-opus.tar.gz': ('opus', 'f99b0cd89d00dc6dd17a8538a8ebc7dbd9984bd10cccb8082f8c2d0dd8f572bc',
        f'{BASE}+archive/{CHROMIUM}/third_party/opus.tar.gz'),
}
# Direct Chromium GN inputs for comparing the upstream and standalone builds.
BUILD_FILES = {'buildflag_header.gni', 'write_buildflag_header.py', 'config/arm.gni',
               'config/cast.gni', 'config/chrome_build.gni', 'config/compiler/compiler.gni',
               'config/sanitizers/sanitizers.gni'}
FILES = {
    'test.gni': ('8a4ae62a3dc2a89408538bac31d90c1deb2318546f7f6dcb1baf5d6c3109ecff',
        f'{BASE}+/{CHROMIUM}/testing/test.gni?format=TEXT'),
    'nasm_assemble.gni': ('f19475e0317263e15b6c028732f2638d1e024046931fdb55434ec73f7e73992d',
        'https://chromium.googlesource.com/chromium/deps/nasm/+/525a09a813be0f75b646ee93fc2a31c27b87d722/nasm_assemble.gni?format=TEXT'),
    'electron-45d20ec0.tar.gz': ('023fec7887359eeff6981ba34485b7849e0bb258f2e4f7e97474023cd6f8e54d',
        f'https://github.com/electron/electron/archive/{ELECTRON}.tar.gz'),
    'generate_stubs.py': ('3429a7c58a9a4b4d6c540b33216f02b34064e54c53c130ec179a79c839ab0859',
        f'{BASE}+/{CHROMIUM}/tools/generate_stubs/generate_stubs.py?format=TEXT'),
    'CHROMIUM-LICENSE': ('368cca1106be99d39ecd32a38d8305585d802a475effb66380b91ffc9bcf709b',
        f'{BASE}+/{CHROMIUM}/LICENSE?format=TEXT'),
}
PATCH = 'link_with_loader_path.patch'
GN = {
    'darwin-arm64': ('mac-arm64', 'a6de52657f3d01a073b00aa91db512f85d3ae9d2b2c0ad46949cda4e8204f62a'),
    'darwin-x64': ('mac-amd64', 'dfa7d1aeba11768c96880c6603b5b13adbd6d620107d418f7bc72f15825955a6'),
    'win32-x64': ('windows-amd64', '174d11dc7bc18bf7cbcb1bc79571905afd2740ae9bc531b63818a9e89c59c9be'),
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def fetch(cache, name, url, sha=None):
    path = cache / name
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=cache) as stage:
            tmp = Path(stage) / name
            subprocess.run(['curl.exe' if os.name == 'nt' else 'curl', '-fsSL', '--proto', '=https',
                            '--max-time', '300', '--retry', '3', '-o', tmp, url], check=True)
            if url.endswith('?format=TEXT'):
                tmp.write_bytes(base64.b64decode(tmp.read_bytes().strip(), validate=True))
            tmp.rename(path)
    require(path.is_file() and not path.is_symlink(), name)
    require(not sha or digest(path) == sha, 'Digest mismatch: ' + name)
    return path


def unpack_tree(path, target, expected, selection=None):
    entries = {}
    total = 0
    with tarfile.open(path, 'r:gz') as archive:
        for member in archive:
            if member.isdir():
                continue
            total += member.size
            name = member.name
            require(member.isfile() and total <= 400_000_000 and len(entries) < 30000
                    and name not in entries and not set(name.split('/')) & {'', '.', '..'}
                    and not any(c in name for c in '\\:\r\n'), 'Invalid source entry')
            # Do not apply tar metadata or links. Only write after authentication.
            entries[name] = archive.extractfile(member).read()
    listing = ''.join(f'{hashlib.sha256(data).hexdigest()}  {name}\n'
                      for name, data in sorted(entries.items()))
    require(hashlib.sha256(listing.encode()).hexdigest() == expected, 'Source tree differs: ' + path.name)
    if selection:
        require(selection <= entries.keys(), 'Missing build file')
    for name, data in entries.items():
        if selection and name not in selection:
            continue
        dest = target / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.open('xb') as output:
            output.write(data)


def prepare(cache, sources):
    sources.mkdir()
    build = fetch(cache, 'chromium-build.tar.gz', f'{BASE}+archive/{CHROMIUM}/build.tar.gz')
    unpack_tree(build, sources / 'build', 'abd5d6f299fddc16233b00e50dfddf831d3b589420c9eda6e0369b06346353ef',
                BUILD_FILES)
    for name, (folder, sha, url) in TREES.items():
        unpack_tree(fetch(cache, name, url), sources / folder, sha)
    for name, (sha, url) in FILES.items():
        shutil.copyfile(fetch(cache, name, url, sha), sources / name)
    with tarfile.open(sources / 'electron-45d20ec0.tar.gz') as archive:
        patch = archive.extractfile(f'electron-{ELECTRON}/patches/ffmpeg/{PATCH}').read()
    require(hashlib.sha256(patch).hexdigest() == 'e2f63a2036ffa803db9a50dfec74c4f5628abc476cb44a5ede9d7e775bc7b238', 'Incorrect patch')
    (sources / PATCH).write_bytes(patch)


def assemble(manifest, output, cache, test_msix=None):
    subprocess.run(['node', 'scripts/check-release-compliance.mjs', '--manifest', manifest], cwd=ROOT, check=True)
    meta = json.loads(manifest.read_bytes())
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    require(not meta['source']['dirty'] and meta['source']['commit'] == commit and
            not subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT), 'Clean matching checkout required')
    require(meta['runtime']['electron'] == '45.1.0', 'Review new runtime')
    subprocess.run([sys.executable, 'scripts/source-only.py'], cwd=ROOT, check=True)
    with tempfile.TemporaryDirectory(dir=output.parent) as stage:
        kit = Path(stage)
        prepare(cache, kit / 'sources')
        with (kit / 'project.tar').open('wb') as project:
            subprocess.run(['git', 'archive', '--format=tar', commit], cwd=ROOT, stdout=project, check=True)
        # Never copy local signing metadata, account names, receipts or build logs.
        record = {'target': meta['target'], 'commit': commit, 'version': meta['appVersion'],
                  'archiveSha256': meta['archive']['sha256'], 'librarySha256': meta['packagedFFmpeg']['sha256'],
                  'electron': meta['runtime']['electron'], 'releaseApproved': False}
        if test_msix:
            record['testMsixSha256'] = digest(test_msix)
        (kit / 'binding.json').write_text(json.dumps(record, indent=2) + '\n', encoding='utf8')
        for name in ['docs/FFMPEG-SOURCE.md', 'docs/LGPL-RECIPIENT-RIGHTS.md']:
            shutil.copyfile(ROOT / name, kit / Path(name).name)
        app = manifest.parent / 'package'
        resources = (app / 'Sec Hub/resources' if meta['target'] == 'win32-x64'
                     else app / 'Security Scan Hub.app/Contents/Resources')
        notices = ['electron/LICENSE', 'electron/LICENSES.chromium.html',
                   'ffmpeg/COPYING.LGPLv2.1.txt', 'ffmpeg/FFmpeg.txt']
        if meta['target'] == 'win32-x64':
            notices.extend('windows/' + name for name in
                           ['LLVM-MinGW.txt', 'DXC-LICENSE.txt', 'DXC-REGEX.txt', 'DXC-ThirdPartyNotices.txt', 'DXC-HLSL-LICENSE.txt'])
        for name in notices:
            dest = kit / 'licenses' / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(resources / 'licenses' / name, dest)
        for name in ['recipient-kit.py', 'verify-recipient.py']:
            shutil.copyfile(ROOT / 'scripts' / name, kit / name)
        with zipfile.ZipFile(output, 'x', compression=zipfile.ZIP_DEFLATED) as archive:
            for item in sorted(kit.rglob('*')):
                if item.is_file():
                    archive.write(item, item.relative_to(kit).as_posix())
    print('Private review kit SHA-256', digest(output), flush=True)


def restore(kit, expected, work):
    require(digest(kit) == expected, 'External companion digest mismatch')
    work.mkdir()
    with zipfile.ZipFile(kit) as archive:
        for name in archive.namelist():
            require(not set(name.split('/')) & {'', '.', '..'} and not any(c in name for c in '\\:'), 'Unsafe path')
            dest = work / name
            dest.parent.mkdir(exist_ok=True, parents=True)
            with archive.open(name) as source, dest.open('xb') as output:
                shutil.copyfileobj(source, output)
    with tarfile.open(work / 'project.tar') as project:
        require(all(m.isfile() or m.isdir() for m in project), 'Unexpected project link')
        project.extractall(work / 'project', filter='data')
    return json.loads((work / 'binding.json').read_bytes())


def tools(cache, target, work):
    name, sha = GN[target]
    url = f'https://chrome-infra-packages.appspot.com/dl/gn/gn/{name}/+/git_revision:510ec7992c30f172205792f190e96111a896ba8f'
    with zipfile.ZipFile(fetch(cache, name + '.zip', url, sha)) as archive:
        gn = Path(archive.extract('gn.exe' if os.name == 'nt' else 'gn', work))
        gn.chmod(0o700)
    return gn


def x64_tools(cache, target, work, nasm, mingw):
    # Build tools are acquired separately and never included in a source companion.
    if target.endswith('x64') and not nasm:
        variant, binary, sha = (
            ('win64', 'nasm.exe', '3ee4782247bcb874378d02f7eab4e294a84d3d15f3f6ee2de2f47a46aa7226e6')
            if target == 'win32-x64' else
            ('macosx', 'nasm', '0d29bcd8a5fc617333f4549c7c1f93d1866a4a0915c40359e0a8585bb1a5aa75'))
        name = f'nasm-2.16.03-{variant}.zip'
        url = f'https://www.nasm.us/pub/nasm/releasebuilds/2.16.03/{variant}/{name}'
        with zipfile.ZipFile(fetch(cache, name, url, sha)) as archive:
            nasm = Path(archive.extract('nasm-2.16.03/' + binary, work))
            nasm.chmod(0o700)
    if target == 'win32-x64' and not mingw:
        name = 'llvm-mingw-20261215-ucrt-x86_64'
        url = f'https://github.com/mstorsjo/llvm-mingw/releases/download/20261215/{name}.zip'
        sha = '3a8a99a53ba23f48e8f9c41214e3170a97aeb1b0b7d9dd2eb4e2c514669a2797'
        with zipfile.ZipFile(fetch(cache, name + '.zip', url, sha)) as archive:
            archive.extractall(work)
        mingw = work / name
    return nasm, mingw


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(required=True, dest='action')
    pack = sub.add_parser('pack')
    pack.add_argument('manifest', type=Path)
    pack.add_argument('output', type=Path)
    pack.add_argument('--cache', type=Path, required=True)
    unpack = sub.add_parser('restore')
    unpack.add_argument('kit', type=Path)
    unpack.add_argument('digest')
    unpack.add_argument('work', type=Path)
    args = parser.parse_args()
    if args.action == 'pack':
        assemble(args.manifest.resolve(), args.output.resolve(), args.cache.resolve())
    else:
        print(restore(args.kit, args.digest, args.work))
