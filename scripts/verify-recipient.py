"""Use a restored companion to exercise a modified shared library in a new app copy."""
import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import platform
import re
import runpy
import shutil
import subprocess
import sys
import tempfile
import uuid
import zipfile

kit = runpy.run_path(str(Path(__file__).with_name('recipient-kit.py')))
digest, require = kit['digest'], kit['require']
MARKER = b'SECHUB_RECIPIENT_FFMPEG_LOADED\n'


@contextmanager
def smoke_directory():
    if os.name != 'nt':
        with tempfile.TemporaryDirectory(prefix='sec-hub-desktop-smoke-') as directory:
            yield Path(directory)
        return
    # Python's mode 0700 creates a special Windows OWNER RIGHTS ACE.
    # Use normal inherited profile ACLs as the app and .NET harness do.
    # The desktop's native ACL validation still runs without exceptions.
    directory = Path(os.environ['LOCALAPPDATA']) / 'Temp' / ('sec-hub-desktop-smoke-' + uuid.uuid4().hex)
    directory.mkdir()
    try:
        yield directory
    finally:
        shutil.rmtree(directory)


def native_target():
    arch = platform.machine().lower()
    return sys.platform + '-' + {'amd64': 'x64', 'x86_64': 'x64'}.get(arch, arch)


def binding(meta):
    return {'target': meta['target'], 'commit': meta['source']['commit'], 'version': meta['appVersion'],
            'archiveSha256': meta['archive']['sha256'], 'librarySha256': meta['packagedFFmpeg']['sha256'],
            'electron': meta['runtime']['electron'], 'releaseApproved': False}


def check_smoke(smoke, marker, module_verified=False):
    require(module_verified or (marker.is_file() and marker.read_bytes() == MARKER), 'Modified library did not load')
    summary = smoke['summary']
    require(summary.get('recipientAudio') is True, 'Missing PCM decoding evidence')
    require(smoke['status'] == summary['status'] == 'passed' and
            summary['demoScan']['reportsReady'] is True and summary['nativeScan']['reportsReady'] is True
            and summary['nativeScan']['recommendationVisible'] is True
            and summary['nativeScan']['storeReportOnDisk'] is True, 'Incomplete recipient scan')


def copy_installed(reference, installed, dest):
    # Copy only the verified desktop payload. Never write into WindowsApps,
    # transfer package registration files or copy publisher credentials.
    dest.mkdir()
    for item in reference.rglob('*'):
        relative = item.relative_to(reference)
        output = dest / relative
        if item.is_dir():
            output.mkdir(parents=True, exist_ok=True)
            continue
        source = installed / relative
        require(source.resolve().is_relative_to(installed.resolve()) and not source.is_symlink()
                and source.is_file() and digest(source) == digest(item), 'MSIX payload mismatch: ' + str(relative))
        output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, output)
        require(digest(output) == digest(item), 'MSIX copy changed')


def run(manifest, archive, expected, work, cache, mingw, nasm, installed, msix):
    target = native_target()
    record = kit['restore'](archive, expected, work)
    require(target == record['target'] and target in kit['GN'], 'Native target required')
    project = work / 'project'
    recipient = manifest.suffix.lower() == '.zip'
    if recipient:
        require(not installed and 'testMsixSha256' not in record, 'Expected a desktop ZIP companion')
        package = manifest
    else:
        meta = json.loads(manifest.read_bytes())
        wanted = binding(meta)
        if msix:
            wanted['testMsixSha256'] = digest(msix)
        require(record == wanted, 'Wrong companion for this package')
        package = manifest.parent / meta['archive']['filename']

    def check_original():
        require(digest(package) == record['archiveSha256'], 'Desktop ZIP differs from source binding')
        if not recipient:
            subprocess.run(['node', 'scripts/check-release-compliance.mjs', '--manifest', manifest],
                           cwd=project, check=True)
        if msix:
            require(digest(msix) == record['testMsixSha256'], 'Test MSIX changed')
    check_original()
    packaged = work / 'original'
    if target.startswith('darwin-'):
        subprocess.run(['ditto', '-x', '-k', package, packaged], check=True)
    else:
        with zipfile.ZipFile(package) as desktop:
            desktop.extractall(packaged)
    gn = kit['tools'](cache, target, work)
    nasm, mingw = kit['x64_tools'](cache, target, work, nasm, mingw)
    cmd = [sys.executable, 'scripts/ffmpeg-rebuild/build.py', '--sources', work / 'sources',
           '--target', target, '--out', work / 'built', '--gn', gn]
    if mingw:
        cmd += ['--mingw', mingw]
    if nasm:
        cmd += ['--nasm', nasm]
    subprocess.run(cmd, cwd=project, check=True)
    mac = target.startswith('darwin-')
    name = 'Security Scan Hub.app' if mac else 'Sec Hub'
    original = packaged / name
    copy = work / name
    relative = Path('Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib'
                    if mac else 'ffmpeg.dll')
    replacement = work / 'built' / relative.name
    require(replacement.is_file() and not replacement.is_symlink() and digest(replacement) !=
            record['librarySha256'], 'Expected a different shared library')
    if mac:
        subprocess.run(['ditto', original, copy], check=True)
    elif installed:
        copy_installed(original, installed, copy)
    else:
        shutil.copytree(original, copy)
    lib = copy / relative
    require(lib.resolve().is_relative_to(copy.resolve()) and not lib.is_symlink()
            and digest(lib) == record['librarySha256'], 'Invalid destination')
    lib.unlink()
    shutil.copy2(replacement, lib)
    if mac:
        subprocess.run(['codesign', '--force', '--deep', '--sign', '-', copy], check=True)
        subprocess.run(['codesign', '--verify', '--deep', '--strict', copy], check=True)
    modified_hash = digest(lib)
    require(modified_hash != record['librarySha256'], 'Unchanged installed library')
    env = os.environ.copy()
    env.pop('SEC_HUB_FFMPEG_MARKER', None)
    probe_marker = work / 'probe-loaded.txt'
    require(not probe_marker.exists(), 'Stale probe marker')
    subprocess.run([sys.executable, 'desktop/codec-probe.py', lib], cwd=project, check=True,
                   env=dict(env, SEC_HUB_FFMPEG_MARKER=str(probe_marker)))
    require(probe_marker.is_file() and probe_marker.read_bytes() == MARKER, 'Rebuilt library lacks the probe')
    marker = work / 'loaded.txt'
    require(not marker.exists(), 'Stale marker')
    env['SEC_HUB_FFMPEG_MARKER'] = str(marker)
    executable = copy if mac else copy / 'Sec Hub.exe'
    # On Windows observe the actual mapped module in this unique recipient
    # copy. A decoder probe in a different process cannot establish app use.
    def smoke_test(exe, stage, environment):
        with smoke_directory() as smoke:
            with subprocess.Popen(['node', 'desktop/smoke.mjs', '--executable', exe, '--out', smoke],
                                  cwd=project, env=environment) as process:
                mapped = False
                if not mac:
                    expected_dll = exe.parent / 'ffmpeg.dll'
                    expected_hash = digest(expected_dll)
                    # A process may exit while enumerating its modules. Observe
                    # only the unique executable in this fresh work directory.
                    # Return the actual digest rather than trusting an exit code.
                    script = """
                    $ErrorActionPreference = 'Stop'
                    for ($i=0; $i -lt 70; $i++) {
                      foreach ($p in (Get-Process -Name 'Sec Hub' -ErrorAction SilentlyContinue)) {
                        try {
                          if ($p.Path -ne $env:HUB_REPLAY_EXE) { continue }
                          foreach ($m in $p.Modules) {
                            if ($m.FileName -ne $env:HUB_REPLAY_DLL) { continue }
                            $file = [IO.File]::Open($m.FileName, 'Open', 'Read', 'ReadWrite, Delete')
                            try {
                              $sha = [Security.Cryptography.SHA256]::Create()
                              try { $hex = [BitConverter]::ToString($sha.ComputeHash($file)).Replace('-', '') }
                              finally { $sha.Dispose() }
                            } finally { $file.Dispose() }
                            if (!$p.HasExited) {
                              Write-Output $hex
                              exit 0
                            }
                          }
                        } catch { continue }
                      }
                      Start-Sleep -Milliseconds 120
                    }
                    exit 1
                    """
                    observer = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', script],
                        env=dict(environment, HUB_REPLAY_EXE=str(exe), HUB_REPLAY_DLL=str(expected_dll)),
                        creationflags=subprocess.CREATE_NO_WINDOW, stdout=subprocess.PIPE, timeout=30)
                    observed = observer.stdout.strip().lower()
                    mapped = observer.returncode == 0 and observed == expected_hash.encode('ascii')
                    print(stage, 'verified loaded module path and hash:', mapped, 'observer exit:', observer.returncode,
                          'digest:', observed.decode('ascii') if re.fullmatch(b'[a-f0-9]{64}', observed) else 'missing',
                          flush=True)
                    if observer.returncode == 0:
                        require(mapped, 'Loaded DLL digest differs')
                process.wait()
            if process.returncode:
                print(stage, 'marker present:', marker.is_file(), flush=True)
                for summary in Path(smoke).glob('private-smoke-*/summary.json'):
                    state = json.loads(summary.read_bytes())
                    code = state.get('error', '')
                    print('Demo flags:', {key: value for key, value in state.get('demoDiagnostics', {}).items()
                                          if type(value) is bool}, flush=True)
                    if isinstance(code, str) and re.fullmatch('[a-z0-9_]{1,110}', code):
                        print('Smoke stage:', code, flush=True)
                    print('Completed checks:', [k for k, v in state.get('checks', {}).items() if v is True], flush=True)
                stderr = (Path(smoke) / 'application-stderr.log').read_bytes()
                print('Unexpected ACL grant:', b'untrusted directory ACL grant' in stderr, flush=True)
                print('Controller initialization failed:', b'Desktop scan initialization failed' in stderr, flush=True)
                shutil.copytree(smoke, work / (stage + '-failure'))
                return None, mapped
            result = json.loads((Path(smoke) / 'smoke-evidence.json').read_bytes())
            if not mac:
                print(stage, 'Windows graphics:', result['windowsGraphics'], flush=True)
            return result, mapped

    evidence, mapped = smoke_test(executable, 'modified', env)
    if not evidence and not mac:
        # Use the same harness and original payload to isolate launcher problems.
        control, _ = smoke_test(original / 'Sec Hub.exe', 'control', os.environ.copy())
        print('Unmodified comparison passed:', bool(control), flush=True)
    require(evidence, 'Recipient smoke failed')
    check_smoke(evidence, marker, mapped)
    (work / 'smoke.json').write_text(json.dumps(evidence, indent=2), encoding='utf8')
    check_original()
    require(digest(lib) == modified_hash, 'Installed copy changed during test')
    result = dict(record, modifiedLibrary=modified_hash, kitSha256=expected, modifiedLoaded=True,
                  pcmFramesVerified=800, mappedPathAndHash=mapped, markerObserved=marker.is_file() and marker.read_bytes() == MARKER,
                  scanAndReport=True, originalIntact=True)
    (work / 'verification.json').write_text(json.dumps(result, indent=2), encoding='utf8')
    print(json.dumps(result, sort_keys=True))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', type=Path)
    parser.add_argument('work', type=Path)
    parser.add_argument('--cache', type=Path, required=True)
    parser.add_argument('--mingw', type=Path)
    parser.add_argument('--nasm', type=Path)
    parser.add_argument('--test-install', type=Path)
    parser.add_argument('--test-msix', type=Path)
    parser.add_argument('--kit', type=Path)
    parser.add_argument('--sha256')
    args = parser.parse_args()
    require(bool(args.kit) == bool(args.sha256), 'Supply kit and trusted digest together')
    require(bool(args.test_install) == bool(args.test_msix) and
            (not args.test_install or (sys.platform == 'win32' and args.test_install.name.startswith('SecurityScanHub.CI_'))),
            'Use only a matched, disposable Windows test package and install')
    manifest, work, cache = args.manifest.resolve(), args.work.resolve(), args.cache.resolve()
    require(args.kit or manifest.suffix.lower() != '.zip', 'Desktop ZIP requires --kit and --sha256')
    archive = args.kit or work.with_suffix('.zip')
    if not args.kit:
        kit['assemble'](manifest, archive, cache, args.test_msix)
    run(manifest, archive, args.sha256 or digest(archive), work, cache,
        args.mingw and args.mingw.resolve(), args.nasm and args.nasm.resolve(), args.test_install, args.test_msix)
