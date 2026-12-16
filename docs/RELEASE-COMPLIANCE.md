# Desktop license checks

For each new build, run the [recipient replay](FFMPEG-SOURCE.md) and review
[the terms for each distribution channel](LGPL-RECIPIENT-RIGHTS.md).
Check the hashes of the delivered app and its matching source companion
after downloading both from the recipient's actual access point. A successful
local replay cannot lift the distribution hold.


Desktop distribution remains paused. Run these commands from the repository
root using Node 22 or newer. They work offline and do not upload files.

```sh
node scripts/check-release-compliance.mjs
node --test desktop/test/release-compliance.test.mjs
```

The source check requires private Apache-2.0 root and desktop packages with
no declared dependencies or package manager lockfiles at those two roots.
It compares the Electron and OSV locks, example project lockfile, adapter
references, font, notices, licenses, historical installer index and interim
notice ZIP with [reviewed hashes](../scripts/release-license-baseline.json).
Text hashes normalize CRLF to LF. Binary hashes cover the original bytes.
A lockfile change requires reviewing the versions, hashes and upstream
terms again. Review changes to the baseline alongside the underlying files.
Do not regenerate the baseline just to make a failing check pass.

After a private build, keep the ZIP and extracted `package/` alongside its
manifest and run the following with the actual local manifest path.

```sh
node scripts/check-release-compliance.mjs --manifest /private/build/example.manifest.json
```

This checks the builder's recorded extraction and inventory digest, the ZIP
size and hash, the full extracted file inventory, locked Electron and OSV inputs, and selected packaged files
against inventory and source references. Electron and Chromium notice hashes
come from the [interim notice archive](notices/README.md). Use trusted build
records. This does not authenticate a manifest, independently unpack the ZIP,
check Store signatures or discover arbitrary new vendored code.

`node scripts/check-release-compliance.mjs --release` deliberately returns a
nonzero status. No command-line switch grants an exception. Keep the hold
until the owner has reviewed evidence for LGPL corresponding source and
recipient rights, codec selection, Microsoft redistribution, Anthropic
product use, target-specific package validation and private restore checks.
A successful source check does not establish compliance for prior or future
distributions. Resumption requires a separately approved change.

## Source-only pushes during the hold

The two desktop validation workflows are manual and use read-only repository
permissions. They build on temporary runners and check the license manifest.
The Windows MSIX job installs a disposable test identity. No workflow uploads
artifacts during the hold. Check job logs for results. Prior releases and old
workflow revisions are outside these checks. Do not rerun old publishing jobs.

Use the versioned hook for a push from a clean checkout with Python 3.11+
and Node 22+. Review and preserve any existing local hooks before using a
different hooks path. This command selects the hook for this invocation only.

```sh
git -c core.hooksPath=.githooks push origin HEAD:main
```

The hook reads outgoing Git trees, including intermediate commits. New branches
use origin/main as the base. It rejects tag creation, unexpected binaries,
private records, links and unreviewed workflows. The existing macOS ACL helper,
artwork, font, English and Korean screenshots, historical notice ZIP and
validation workflows are pinned by path and SHA-256 in
[source-only-pins.json](../scripts/source-only-pins.json). Compare a changed
file to its reviewed source before changing its individual pin. Keep installer
bytes out of this list.

CI checks the checked-out tree after a push or on a pull request. A local
hook can be bypassed. Repository code cannot prevent a maintainer from
publishing through an external account, directly uploading a release or
changing these checks. Keep GitHub Releases, Homebrew and Store acquisitions
paused independently. No evidence of a successful test grants permission to
resume distribution.

### Windows shader compiler notices

Electron 45.1.0 x64 includes Dawn's `dxcompiler.dll`. The Windows ZIP, MSIX
and private recipient kit include the [DXC license](../desktop/licenses/DXC-LICENSE.txt),
[regex copyright](../desktop/licenses/DXC-REGEX.txt),
[third-party notices](../desktop/licenses/DXC-ThirdPartyNotices.txt) and
[HLSL header license](../desktop/licenses/DXC-HLSL-LICENSE.txt) under
`licenses/windows` in the resources or kit directory. Review the
[Dawn dependency pin](https://dawn.googlesource.com/dawn/+/1da41e55bb915dd03f61028fad64a99ee1786d48/DEPS)
and [DXC sources](https://github.com/microsoft/DirectXShaderCompiler/tree/9757d44faa47de7e8d1bb731c30551ec608624f9)
when the runtime changes. Check the DLL digest and all notices again.
Windows supplies the separate legacy D3DCompiler at runtime.
