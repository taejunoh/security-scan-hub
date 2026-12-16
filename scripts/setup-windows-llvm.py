"""Install the reviewed native toolchain into a fresh hosted runner directory."""
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

name = 'llvm-mingw-20261215-ucrt-x86_64'
sha = '3a8a99a53ba23f48e8f9c41214e3170a97aeb1b0b7d9dd2eb4e2c514669a2797'
url = f'https://github.com/mstorsjo/llvm-mingw/releases/download/20261215/{name}.zip'
root = Path(tempfile.mkdtemp(dir=os.environ['RUNNER_TEMP']))
archive = root / 'compiler.zip'
subprocess.run(['curl.exe', '-fsSL', '--retry', '3', '-o', archive, url], check=True)
with archive.open('rb') as stream:
    if hashlib.file_digest(stream, 'sha256').hexdigest() != sha:
        raise ValueError('Unexpected LLVM-MinGW archive')
with zipfile.ZipFile(archive) as package:
    package.extractall(root)
tools = root / name / 'bin'
subprocess.run([tools / 'x86_64-w64-mingw32-clang.exe', '--version'], check=True)
with open(os.environ['GITHUB_PATH'], 'a', encoding='utf8') as stream:
    print(tools, file=stream)
print(name, sha)
