"""Check Git objects before transfer, including files deleted in a later commit."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

PINS = json.loads(Path(__file__).with_name('source-only-pins.json').read_text())
BLOCKED = re.compile(r'\.(msix(bundle)?|appx(bundle)?|msi|exe|dll|dylib|so|pkg|dmg|zip|tar|gz|tgz|7z|rar|asar|pfx|p12|cer|pem|deb|rpm|appimage)$|\.app(/|$)', re.I)


def git(*args):
    return subprocess.check_output(['git', *args])


def inspect_file(name, data, pins):
    if name in pins:
        if hashlib.sha256(data).hexdigest() != pins[name]:
            raise ValueError(f'Review required for changed asset or workflow: {name}')
        return
    if (BLOCKED.search(name) or name.casefold().startswith('.github/workflows/')
            or Path(name).name.casefold() in ('custody.json', 'receipt.json', 'msix-identity.json')
            or b'\0' in data or data.startswith((b'MZ', b'PK\x03\x04', b'version https://git-lfs.github.com/spec/'))):
        raise ValueError(f'Unexpected workflow, private record or binary: {name}')
    data.decode('utf-8')


def check_tree(tree):
    found = set()
    with subprocess.Popen(['git', 'cat-file', '--batch'], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        try:
            for line in git('ls-tree', '-rz', tree).split(b'\0'):
                if not line:
                    continue
                meta, path = line.split(b'\t', 1)
                mode, kind, oid = meta.split()
                name = path.decode()
                if kind != b'blob' or mode not in (b'100644', b'100755'):
                    raise ValueError(f'Unexpected linked entry: {name}')
                proc.stdin.write(oid + b'\n')
                proc.stdin.flush()
                _, _, count = proc.stdout.readline().split()
                if int(count) > 16 * 1024 * 1024:
                    raise ValueError(f'Oversized file: {name}')
                data = proc.stdout.read(int(count))
                if len(data) != int(count) or proc.stdout.read(1) != b'\n':
                    raise ValueError('Incomplete Git object')
                inspect_file(name, data, PINS)
                found.add(name)
        finally:
            proc.stdin.close()
            proc.stdout.close()
    if proc.returncode or PINS.keys() - found:
        raise ValueError('Missing reviewed assets or workflows, or Git read failed')


def outgoing(lines):
    for line in lines:
        _, local, ref, remote = line.split()
        if not local.strip('0'):
            continue
        if not ref.startswith('refs/heads/'):
            raise ValueError('Only source branches may be pushed during the hold')
        base = remote if remote.strip('0') else 'refs/remotes/origin/main'
        yield local
        yield from git('rev-list', local, '^' + base).decode().splitlines()


if __name__ == '__main__':
    try:
        if sys.argv[1:] == ['--pre-push']:
            trees = set(outgoing(sys.stdin))
        elif not sys.argv[1:]:
            trees = {'HEAD'}
        else:
            raise ValueError('Usage: python3 scripts/source-only.py [--pre-push]')
        for commit in trees:
            check_tree(commit)
        print(f'Source-only checks passed for {len(trees)} Git tree(s). Desktop distribution remains paused.')
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        sys.exit(f'Source-only check failed: {exc}')
