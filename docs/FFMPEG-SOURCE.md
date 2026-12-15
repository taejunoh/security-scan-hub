# FFmpeg source and recipient rebuild checks

Desktop distribution remains paused. This is an internal verification procedure.
The private proof archives include engineering evidence. Do not publish them.
For a recipient kit, separately assemble and review the redistributable sources,
scripts, licensing materials and build data for each actual package.

## Recipient replay for the reduced desktop ZIP

This procedure works on a separate writable copy. It does not need a
publisher key, the original build directory or access to the maintainer's
account. Do not edit the installed application. Keep both ZIPs unchanged.
See [recipient rights and channel limitations](LGPL-RECIPIENT-RIGHTS.md).

1. Obtain the desktop ZIP and matching companion for the same architecture.
   Compare the companion SHA-256 with a trusted value supplied separately
   before extracting or running anything. On macOS use `shasum -a 256`
   and on Windows use `Get-FileHash -Algorithm SHA256`. A hash supplied
   by an untrusted archive does not authenticate it.
2. Extract the two Python scripts at the top level together. Use Python
   3.12, Git, curl and Node.js 24 on the target architecture. macOS needs
   Xcode command line tools. Use a short private working path on Windows.
   The script fetches hash-pinned GN, NASM on x64 and LLVM-MinGW UCRT
   on Windows into a separate cache. These are build tools, not part of
   the companion. The example and controlled smoke scans need network access.
3. Run from the script directory, replacing the example paths and digest.
   Choose a new work directory. On Windows use `python` for `python3`.

```sh
python3 verify-recipient.py desktop.zip replay --kit sources.zip --sha256 TRUSTED_HEX_DIGEST --cache tools
```

The verifier checks the desktop ZIP against the companion before extracting
it, restores the project from `project.tar`, and builds from the included
FFmpeg and Opus trees. The Electron source archive includes the build
arguments and loader-path patch. The generator and Chromium license are
included for Windows. See `licenses/` for FFmpeg, Electron and bundled Chromium credits. The script changes the FFmpeg version function and
adds a dated load probe in an isolated source tree. It replaces only the
shared library in a disposable app copy. macOS signs that copy locally
with an ad hoc signature. It never asks for publisher credentials.

A pass requires the changed library's marker in a standalone decoder
probe and separate evidence from the running app. The app must decode
800 known PCM frames without playback. The verifier requires an app load
marker or, on Windows, a mapped module matching the copy's path and SHA-256.
It also requires reduced decoder checks, a completed example and controlled scan, visible
recommendations and a saved report. Inspect `replay/verification.json`
and the local `replay/smoke.json`. The latter can include local paths.
Keep it private. The original ZIP is hashed again after the run.

To try your own modifications, edit `replay/sources/ffmpeg` after the
baseline run. Use the restored `project/scripts/ffmpeg-rebuild/build.py`
with `--sources`, a new `--out`, `--target` and the extracted `--gn` path.
Supply `--nasm` on x64 and `--mingw` pointing to the extracted toolchain on
Windows. Preserve the expected ABI. Follow the copy and local signing steps
in `verify-recipient.py`. The version probe is a test aid. It is not a
condition on a recipient's modifications.

## Maintainer procedure

From a clean, matching source checkout, use absolute paths outside the
repository and a newly verified desktop build. The following commands
prepare and test an unpublished candidate.

```sh
python3 scripts/recipient-kit.py pack "$MANIFEST" "$KIT" --cache "$CACHE"
python3 scripts/verify-recipient.py "$MANIFEST" "$WORK" --kit "$KIT" --sha256 "$SHA256" --cache "$CACHE"
```

Record the printed digest separately. Bind each candidate to the exact
commit, desktop archive, final library and target in `binding.json`.
Archive hashes can change when Gitiles recompresses source. For FFmpeg
and Opus the pins cover every regular file path and its bytes, rejecting
links, omissions and extra files. The ZIP includes original upstream
content. Review rights and privacy before any publication. Never substitute
a new candidate for a historical package.

The manual Windows MSIX workflow tests only the disposable CI identity.
It verifies the installed app, then copies the installed files matching the
desktop payload to a user-writable directory. The modified app runs outside
Store identity. Source binding includes the signed test MSIX hash. This
does not demonstrate in-place replacement or access to a real Store package.

For public ZIPs, the proposed §6(d) delivery is a matched pair of the app
ZIP (including the executable and its linked runtime) and the source ZIP,
with version, target and independent digests at the same download location.
Test both downloads as a recipient after approval. For Homebrew, verify
the exact cask hash and provide equivalent source access with that archive.
Do not treat a repository link or an untested promise as delivery. The
Store needs its own terms and access review before choosing a delivery route.

Keep the hold until separate delivery review confirms the entire relevant
host and library source or relinkable work, other linked components, recipient
terms and matching access at the actual point of distribution. Do not rely on
developer ZIP testing as proof for historical, notarized or Store builds.

## Historical internal proofs


### Check retained inputs offline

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

### Replay on an isolated development copy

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
