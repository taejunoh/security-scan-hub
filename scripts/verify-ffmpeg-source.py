"""Check reviewed private source inputs offline. Never extract or run the inputs."""
import argparse
import hashlib
from pathlib import Path
import stat
import sys
import tarfile
import zipfile


SOURCES = {
    'ffmpeg-9db86ce5.tar.gz': '0f2646f090f24e95fd4ef049e7ad2160a31e9b159b6036da992296e163645ef6',
    'electron-45d20ec0.tar.gz': '023fec7887359eeff6981ba34485b7849e0bb258f2e4f7e97474023cd6f8e54d',
    'chromium-third_party-opus.tar.gz': 'e00511620474a1f7ec7ada63f301d3ad13c455acb4216e0936eb6512dc4c7450',
}
PROOFS = {
    'runtime-recipient-proof.zip': (
        '4addb25e1d09d7b629b24573f7bc9f67eec3eba6193e7e5fa06bfbcf54e1a49f',
        ['prepare.sh', 'build-proof.py', 'harness/BUILD.gn', 'decode-direct.c']),
    'runtime-x64-proof.zip': (
        '3a9593e110201b0e70b632b9c79ae53b873cd87028eb49d991103fb40dc48174',
        ['build-nasm.py', 'build-x64.py', 'verify-targets.py']),
    'runtime-x64-source-delta.zip': (
        '164d9bec99a9d4a70bf1705e466e59e7a7527ef97465b0cfb3bbe59202a16884',
        ['chromium-nasm.tar.gz', 'generate_stubs.py', 'CHROMIUM-LICENSE']),
}
PATCH = 'electron-45d20ec03000aac41e73b2abdb707936b4f98ed0/patches/ffmpeg/link_with_loader_path.patch'
PATCH_HASH = 'e2f63a2036ffa803db9a50dfec74c4f5628abc476cb44a5ede9d7e775bc7b238'


def verify(path, expected):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode) or getattr(info, 'st_flags', 0) & 0x40000000:
        raise ValueError('Requires a local regular file')
    with path.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
            raise ValueError('SHA-256 mismatch')


def check(name, root):
    path = root / name
    if name in PROOFS:
        digest, members = PROOFS[name]
        verify(path, digest)
        with zipfile.ZipFile(path) as archive:
            for member in members:
                if not archive.getinfo(member).file_size:
                    raise ValueError('Empty recipe or input')
    else:
        verify(path, SOURCES[name])
        if name.startswith('electron-'):
            with tarfile.open(path, 'r:gz') as archive:
                member = archive.getmember(PATCH)
                if not member.isfile() or hashlib.sha256(archive.extractfile(member).read()).hexdigest() != PATCH_HASH:
                    raise ValueError('FFmpeg patch mismatch')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--materials', type=Path, required=True, help='Extracted source inputs')
    parser.add_argument('--proofs', type=Path, required=True, help='Private recipe and x64 input archives')
    args = parser.parse_args()
    failed = False
    for name in [*SOURCES, *PROOFS]:
        try:
            check(name, args.proofs if name in PROOFS else args.materials)
        except (OSError, ValueError, KeyError, tarfile.TarError, zipfile.BadZipFile) as error:
            print('Missing or invalid:', name, type(error).__name__, file=sys.stderr)
            failed = True
        else:
            print('Verified:', name)
    print('Input inventory only. Recipient rebuild, rights and delivery still require review.')
    return int(failed)


if __name__ == '__main__':
    sys.exit(main())
