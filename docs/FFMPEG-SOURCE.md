# FFmpeg source and recipient rebuild checks

Desktop distribution remains paused. This is an internal verification procedure.
The private proof archives include engineering evidence. Do not publish them.
For a recipient kit, separately assemble and review the redistributable sources,
scripts, licensing materials and build data for each actual package.

## Check retained inputs offline

Run with Python 3.11+ on a trusted local copy. Set `MATERIALS` to the extracted
Electron 45.1.0 source review directory and `PROOFS` to the directory containing
the three private rebuild and x64 supplement ZIPs.

```sh
python3 scripts/verify-ffmpeg-source.py --materials "$MATERIALS" --proofs "$PROOFS"
```

The check requires six exact archive hashes, the Electron loader-path patch
inside the source tarball, the ARM64 and x64 recipes, NASM sources, the Windows
DEF generator and its license. It does not extract or execute the inputs.
A missing file or mismatch returns a failure. Different compression can
change an archive digest even if the source tree is identical. Investigate
before changing any pin.

## Replay on an isolated development copy

1. Match the installer and target to the exact application source, runtime,
   build flags and component hashes. Keep the historical Chrome configuration
   separate from the prospective Chromium configuration. Record all changes.
2. Use [Electron 45.1.0](https://github.com/electron/electron/tree/45d20ec03000aac41e73b2abdb707936b4f98ed0)
   with Chromium 156.0.8078.49, the [Chromium FFmpeg fork](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/9db86ce5b5b454dfc96c435f9f0723012980c37f/)
   and the matching Chromium Opus source. Apply Electron's
   `patches/ffmpeg/link_with_loader_path.patch` once using `patch -p1` in
   the FFmpeg tree. The archived ARM64 recipe's `prepare.sh` already does this.
3. In a fresh working directory unpack the reviewed x64 proof and supplement,
   and unpack the ARM64 proof into `kit/`. Review the scripts before execution.
   Set the environment inputs listed by `kit/prepare.sh` and run
   `(cd kit && sh prepare.sh)` on macOS. The legacy script also requires
   original app resources and official archives for comparison.
4. For ARM64 the original recipe uses Chrome. To test the reduced variant
   in a fresh copy, change the config include in `kit/build-proof.py` to
   `chromium/config/Chromium/mac/arm64` and regenerate the file list with
   `(cd kit/harness && ../gn-tools/gn gen out --args='ffmpeg_branding="Chromium"')`.
   Check the SDK path and run `(cd kit && python3 build-proof.py)`. Never
   reuse objects between profiles. Confirm the marker in the modified build.
5. For x64 extract the NASM source in `nasm/`, prepare the LLVM-MinGW UCRT
   cross-toolchain in `mingw/` for Windows and run `python3 build-nasm.py`.
   Run `python3 build-x64.py mac Chromium` or
   `python3 build-x64.py win Chromium`. Use the matching FFmpeg headers,
   export signatures and Chromium DEF generator. Keep a separate original
   profile run for historical comparisons.
6. Check all imports and architecture. In a disposable development copy
   replace only the FFmpeg shared library. On macOS sign the development
   copy locally as needed. Preserve the original signed app and installed
   Store package. Check the loaded library path, hash and modification marker,
   PCM decoding, H.264 and AAC decoder availability, sandboxed startup,
   example scan and report. Test Windows on native Windows as a standard user.
   Retain commands, tool versions, source changes, output hashes and results.

## Outstanding delivery work

A matching hash inventory does not demonstrate a successful recipient rebuild.
The review recipes use historical inputs and a developer toolchain. Repeat
the procedure from a clean recipient kit without private archives, publisher
credentials or prebuilt FFmpeg. Verify all matching library sources, headers,
changes, build and installation scripts, applicable notices and the associated
application materials needed for modification and relinking. Check that the
actual channel terms preserve own-use modification and debugging rights.
Confirm source access alongside the exact package and review other linked
components, host codecs and platform restrictions independently. Keep the
release hold until these checks and owner review are complete.

[GNU LGPL 2.1](https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html) ·
[FFmpeg licensing guidance](https://ffmpeg.org/legal.html)
