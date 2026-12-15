# FFmpeg recipient rights by desktop channel

**Distribution remains paused.** This review covers prospective Electron
45.1.0 packages with the reduced Chromium FFmpeg profile. The [runtime
lock](../desktop/runtime-lock.json) pins three inputs. The [builder](../desktop/build.mjs)
stages a shared library and the [development notice](../desktop/licenses/FFmpeg.txt).
These establish build intent only. Review prior releases separately.

## What recipients must receive

Apply [GNU LGPL 2.1](https://www.gnu.org/licenses/old-licenses/lgpl-2.1.html)
for this review, preserving the library's “or later” option and the
[license text](../desktop/licenses/COPYING.LGPLv2.1.txt). Verify the configuration,
patches and linked dependencies against [FFmpeg's guidance](https://ffmpeg.org/legal.html).

- **Library rights and source (§§0–2, 4, 10–11).** Preserve rights to copy,
  modify, link and redistribute the library under the LGPL without added
  restrictions. Retain notices and identify changed files and dates. Supply
  complete matching machine-readable library source, including interfaces,
  changes and build and installation scripts. For downloads, equivalent
  source access at the same place can satisfy §4. This duty also applies
  when shipping the DLL or dylib under a §6(b) linking plan.
- **Combined work (§6).** All applicable terms must allow recipients to
  modify the linked work for their own use and reverse engineer it to debug
  those changes. Give prominent notice with each copy that FFmpeg and its
  use are covered by the LGPL. Include the license. If the running app shows
  copyright notices, include FFmpeg's copyright and directions to the license
  there too. Check every localized listing, agreement and packaged notice.
- **Choose and document a §6 route.** For §6(b), verify runtime loading from
  the recipient's system and operation with a user-installed, interface-compatible
  modified library. Alternatively, accompany the package under §6(a) with
  library source and sufficient application and runtime objects or source,
  data and utilities to relink a modified executable. For §6(d) downloads,
  offer equivalent access to those materials from the same place.

## Channel decisions still open

| Channel | Evidence to obtain before approval |
| --- | --- |
| Windows x64 ZIP | Test §6(b) with a modified `ffmpeg.dll` beside the executable in a fresh, writable extraction on native Windows as a standard user. Verify matching source access on the release page. |
| macOS ARM64 and x64 ZIP, including Homebrew | The Developer ID build uses Hardened Runtime with [JIT only](../desktop/mac-jit.entitlements.plist). [Apple library validation](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.cs.disable-library-validation) limits loading by signer. Prefer §6(a) or §6(d). Test a separately rebuilt, locally signed copy on each architecture without publisher keys. Check each cask's resolved archive, notices and source access. |
| Microsoft Store x64 MSIX | [Installed package files are read-only](https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-behind-the-scenes#installation). Avoid relying on in-place DLL replacement. Evaluate bundling §6(a) materials with a tested way to export them and run a separate modified build. An external source URL alone leaves same-place delivery unresolved. |

For the Store, review the [App Developer Agreement §4(b–c) and Exhibit G §3](https://learn.microsoft.com/en-us/legal/windows/agreements/app-developer-agreement).
The publisher remains responsible for source availability and Microsoft's
distribution rights. Default terms restrict reverse engineering subject to
legal exceptions. Use [Additional license terms](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/add-additional-information#additional-license-terms)
for reviewed separate terms. Verify what recipients actually see in each
market and resolve conflicts before distribution.

Record each package and final library hash, effective terms, source retrieval
and [clean rebuild results](FFMPEG-SOURCE.md), including the loaded path,
modification marker and scan outcome. Keep [release checks](RELEASE-COMPLIANCE.md)
and owner review open until the evidence matches the channel and build.
