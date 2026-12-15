"""Rebuild a modified Electron 45.1.0 Chromium-profile FFmpeg from local sources."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys


TARGETS = {
    'darwin-arm64': ('mac', 'arm64'),
    'darwin-x64': ('mac', 'x64'),
    'win32-x64': ('win', 'x64'),
}
PATCH_HASH = 'e2f63a2036ffa803db9a50dfec74c4f5628abc476cb44a5ede9d7e775bc7b238'
FFMPEG = Path('third_party/ffmpeg')
GN_OUT = Path('harness/out')


def run(command, **options):
    subprocess.run(command, check=True, **options)


def prepare(sources):
    # Keep a pristine input tree and a private, editable copy for this build.
    patch = sources / 'link_with_loader_path.patch'
    if hashlib.sha256(patch.read_bytes()).hexdigest() != PATCH_HASH:
        raise ValueError('Unexpected Electron FFmpeg patch')
    shutil.copytree(sources / 'ffmpeg', FFMPEG, ignore=shutil.ignore_patterns('.git'))
    # Avoid having git silently skip files when --out is inside another repository.
    env = dict(os.environ, GIT_CEILING_DIRECTORIES=str(FFMPEG.parent.resolve()))
    run(['git', 'apply', '--no-index', patch], cwd=FFMPEG, env=env)
    if '@loader_path/libffmpeg.dylib' not in (FFMPEG / 'BUILD.gn').read_text(encoding='utf-8'):
        raise ValueError('Electron loader path patch was not applied')

    version = FFMPEG / 'libavutil/version.c'
    text = version.read_text(encoding='utf-8')
    anchor = 'return FFMPEG_VERSION;'
    if text.count(anchor) != 1:
        raise ValueError('Expected a single av_version_info version string')
    text = text.replace(anchor, 'return FFMPEG_VERSION "-sechub-recipient";')
    marker = Path(__file__).with_name('marker.c').read_text(encoding='utf-8')
    version.write_text(f'/* Recipient modification, {date.today()}. */\n{marker}\n{text}',
                       encoding='utf-8')


def ffmpeg_sources(gn, platform, cpu):
    # Evaluate Chromium's own source selection. No Ninja build or full checkout needed.
    harness = GN_OUT.parent
    config = harness / 'build/config'
    (config / 'sanitizers').mkdir(parents=True)
    for name in ('arm', 'cast', 'chrome_build', 'sanitizers/sanitizers'):
        (config / f'{name}.gni').touch()
    for name in ('ffmpeg_generated.gni', 'ffmpeg_options.gni'):
        shutil.copyfile(FFMPEG / name, harness / name)
    (harness / '.gn').write_text('buildconfig = "//BUILDCONFIG.gn"\n', encoding='utf-8')
    settings = {
        'current_cpu': cpu, 'current_os': platform, 'is_mac': platform == 'mac',
        'is_apple': platform == 'mac', 'is_win': platform == 'win', 'is_clang': True,
        'arm_use_neon': cpu == 'arm64', 'is_component_build': False,
        'is_linux': False, 'is_chromeos': False, 'is_fuchsia': False, 'is_ios': False,
        'is_android': False, 'is_msan': False, 'is_castos': False, 'is_cast_android': False,
        'is_chrome_branded': False, 'is_chrome_for_testing_branded': False,
    }
    (harness / 'BUILDCONFIG.gn').write_text(
        'set_default_toolchain("//:host")\n' +
        ''.join(f'{name} = {json.dumps(value)}\n' for name, value in settings.items()),
        encoding='utf-8')
    (harness / 'BUILD.gn').write_text('''
import("//ffmpeg_generated.gni")
assert(ffmpeg_branding == "Chromium")
write_file("$root_build_dir/c.json", ffmpeg_c_sources + ffmpeg_gas_sources, "json")
write_file("$root_build_dir/asm.json", ffmpeg_asm_sources, "json")
toolchain("host") {
  tool("stamp") {
    command = "touch {{output}}"
  }
}
group("default") {}
''', encoding='utf-8')
    run([gn, 'gen', 'out', '--args=ffmpeg_branding="Chromium"'], cwd=harness)
    return [json.loads((GN_OUT / name).read_text(encoding='utf-8'))
            for name in ('c.json', 'asm.json')]


def opus_sources(opus, cpu):
    # The pinned Opus BUILD.gn lists baseline and per-ISA units in separate blocks.
    text = (opus / 'BUILD.gn').read_text(encoding='utf-8')
    library = text.split('static_library("opus") {', 1)[1]

    def units(block):
        return re.findall(r'"([^"]+\.c)"', block.split('sources', 1)[1].split(']', 1)[0])

    architecture = 'arm' if cpu == 'arm64' else 'x86'
    optimized = library.split(f'if (use_opus_{architecture}_optimization) {{', 1)[1]
    # The common block has two arrays, including the Silk floating-point sources.
    baseline = re.findall(r'"([^"]+\.c)"', library.split('configs -=', 1)[0])
    sources = [(name, []) for name in baseline + units(optimized)]
    if cpu == 'x64':
        for group, options in [('sse41', ['-msse4.1']), ('avx2', ['-mavx', '-mfma', '-mavx2'])]:
            block = text.split(f'source_set("opus_{group}") {{', 1)[1]
            sources.extend((name, options) for name in units(block))
    return sources


def defines(names):
    return ['-D' + name for name in names.split()]


def build(args):
    platform, cpu = TARGETS[args.target]
    win = platform == 'win'
    arm = cpu == 'arm64'
    opus = args.sources / 'opus'
    config = FFMPEG / 'chromium/config/Chromium' / platform / cpu
    common = ['-O2', '-ffile-prefix-map=' + str(args.sources) + '=/sources']
    ff = defines('HAVE_AV_CONFIG_H _POSIX_C_SOURCE=200112 _XOPEN_SOURCE=600 PIC '
                 'FFMPEG_CONFIGURATION=NULL CHROMIUM_NO_LOGGING')
    # The generated wrappers use ../../third_party/ffmpeg relative to harness/out.
    ff += ['-I' + str(folder) for folder in [GN_OUT, config, FFMPEG, opus / 'src/include']]
    ff += ['-Wno-deprecated-declarations', '-Wno-incompatible-pointer-types']
    op = defines('OPUS_BUILD OPUS_EXPORT= ENABLE_HARDENING USE_ALLOCA HAVE_ALLOCA_H CHROMIUM_NO_LOGGING')
    op += ['-I' + str(opus / 'src' / name) for name in ('', 'include', 'celt', 'silk', 'silk/fixed', 'silk/float')]
    if win:
        tools = args.mingw / 'bin'
        suffix = '.exe' if os.name == 'nt' else ''
        clang = tools / ('x86_64-w64-mingw32-clang' + suffix)
        ar = tools / ('llvm-ar' + suffix)
        common += defines('_WIN32_WINNT=0x0A00 _CRT_SECURE_NO_WARNINGS WIN32_LEAN_AND_MEAN UNICODE _UNICODE')
        common += ['-mstackrealign']
        ff += defines('_ISOC99_SOURCE _LARGEFILE_SOURCE')
        for header in ('snprintf.h', 'strtod.h'):
            ff += ['-include', FFMPEG / 'compat/msvcrt' / header]
        op += ['-Dinline=__inline']
    else:
        clang = 'clang'
        sdk = subprocess.check_output(['xcrun', '--sdk', 'macosx', '--show-sdk-path'], text=True).strip()
        common += ['-arch', 'arm64' if arm else 'x86_64', '-mmacosx-version-min=12.0',
                   '-isysroot', sdk, '-fPIC', '-fstack-protector-strong']
        ff += ['-D_DARWIN_C_SOURCE', '-DHAVE_VFP_ARGS=0' if arm else '-fomit-frame-pointer']
        op += defines('HAVE_LRINT HAVE_LRINTF')
    if arm:
        op += defines('OPUS_ARM_MAY_HAVE_NEON OPUS_ARM_MAY_HAVE_NEON_INTR OPUS_ARM_PRESUME_NEON '
                      'OPUS_ARM_PRESUME_NEON_INTR OPUS_ARM_PRESUME_AARCH64_NEON_INTR')
    else:
        op += defines('OPUS_HAVE_RTCD CPU_INFO_BY_ASM OPUS_X86_MAY_HAVE_SSE OPUS_X86_MAY_HAVE_SSE2 '
                      'OPUS_X86_PRESUME_SSE OPUS_X86_PRESUME_SSE2 OPUS_X86_MAY_HAVE_SSE4_1 OPUS_X86_MAY_HAVE_AVX2')

    prepare(args.sources)
    c_files, asm_files = ffmpeg_sources(args.gn, platform, cpu)
    opus_files = opus_sources(opus, cpu)
    counts = (len(c_files), len(asm_files), len(opus_files))
    print('FFmpeg C/GAS, NASM, Opus:', *counts, flush=True)
    if counts != ((225, 0, 143) if arm else (224, 12, 152)):
        raise ValueError('Unexpected source selection for the pinned Chromium profile')

    Path('obj').mkdir()
    jobs = []
    for name in c_files:
        jobs.append([clang, *common, *ff, '-c', FFMPEG / name])
    for name in asm_files:
        flags = ['-f', 'win64' if win else 'macho64', '-DARCH_X86_64', '-DPIC']
        if not win:
            flags += ['-DPREFIX']
        flags += ['-W+error=all', '-Wno-macro-params-legacy', '-P' + (config / 'config.asm').as_posix()]
        for folder in (config, FFMPEG / 'libavcodec/x86', FFMPEG / 'libavutil/x86', FFMPEG, GN_OUT):
            flags += ['-I' + folder.as_posix() + '/']
        jobs.append([args.nasm, *flags, (FFMPEG / name).as_posix()])
    split = len(jobs)
    for name, options in opus_files:
        jobs.append([clang, *common, *op, *options, '-c', opus / name])
    # Short relative object names also keep the Windows linker command below its limit.
    objects = [f'obj/{i}.o' for i in range(len(jobs))]
    with ThreadPoolExecutor(args.jobs) as pool:
        list(pool.map(run, [job + ['-o', obj] for job, obj in zip(jobs, objects)]))

    if win:
        run([ar, 'rcs', 'libopus.a', *objects[split:]])
        run([sys.executable, args.sources / 'generate_stubs.py', '-i', '.', '-o', '.',
             '-t', 'windows_def', '-m', 'ffmpeg.dll', FFMPEG / 'chromium/ffmpeg.sigs'])
        run([clang, '-shared', '-o', 'ffmpeg.dll', *objects[:split], 'libopus.a',
             'ffmpeg.def', '-lbcrypt', '-lws2_32'])
    else:
        run(['libtool', '-static', '-o', 'libopus.a', *objects[split:]])
        run([clang, *common, '-dynamiclib', '-Wl,-install_name,@loader_path/libffmpeg.dylib',
             '-o', 'libffmpeg.dylib', *objects[:split], 'libopus.a'])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--sources', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True, help='New build directory')
    parser.add_argument('--target', choices=TARGETS, required=True)
    parser.add_argument('--gn', default='gn', help='GN executable')
    parser.add_argument('--nasm', default='nasm', help='NASM executable for x64 targets')
    parser.add_argument('--mingw', type=Path, help='LLVM-MinGW UCRT root for win32-x64')
    parser.add_argument('--jobs', type=int, default=4)
    args = parser.parse_args()
    if args.jobs < 1:
        parser.error('--jobs must be positive')
    if args.target == 'win32-x64' and not args.mingw:
        parser.error('win32-x64 requires --mingw')
    if args.mingw:
        args.mingw = args.mingw.resolve()
    for name in (['gn', 'nasm'] if args.target.endswith('x64') else ['gn']):
        executable = shutil.which(getattr(args, name))
        if not executable:
            parser.error(f'Cannot find {name}, specify --{name}')
        setattr(args, name, Path(executable).absolute())
    args.sources = args.sources.resolve()
    args.out = args.out.resolve()
    if args.out.is_relative_to(args.sources / 'ffmpeg') or args.out.is_relative_to(args.sources / 'opus'):
        parser.error('Choose a build directory outside the source trees')
    args.out.mkdir(parents=True)
    os.chdir(args.out)
    build(args)


if __name__ == '__main__':
    main()
