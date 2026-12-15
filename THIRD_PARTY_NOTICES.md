# Third-party notices and licensing scope

Copyright 2026 Taejun Oh. Apache-2.0 applies to original Security Scan Hub
software, documentation, and original product artwork that Taejun Oh has the
authority to license, including the original app icon artwork and its exported
variants in `desktop/branding/`. Third-party material retains its own terms.
Apache-2.0 grants no trademark rights in the product name, logos, or other
marks except as provided by section 6. Screenshots, fixtures and generated
artifacts retain any rights limitations of the material they contain.

| Material in this source tree | Terms and attribution |
| --- | --- |
| Cloudflare Security Audit Skill | Portions of the Cloudflare prompt and role modules are adapted from the upstream work. See the [MIT license](src/agents/third-party/Cloudflare-MIT.txt) and the [pinned upstream source](https://github.com/cloudflare/security-audit-skill/tree/c1c8a8c1471069fb0e188eeaff69b8e8db6564a8). |
| Anthropic Defending Code Reference Harness | The [source-only test fixture](test/fixtures/anthropic-registration/README.md) preserves [the upstream Apache-2.0 license](test/fixtures/anthropic-registration/LICENSE) and provenance. |
| Pretendard Variable 1.3.9 | The font is distributed under [SIL Open Font License 1.1](src/web/fonts/OFL.txt). Preserve its copyright notices and reserved font names. |

The desktop distributions also contain separately licensed runtimes and
components, including Electron, Chromium, Node.js, FFmpeg, OSV Scanner and
its Go dependencies. Platform-specific components have their own terms.
This source license does not change the terms or contents of any previously
published installer.

Optional tools have separate software licenses, installation requirements
and, where applicable, hosted-service terms. See
[adapter sources and versions](src/adapters/SOURCES.md).
Third-party names identify compatibility. Their use does not imply endorsement.

Current desktop development builds dynamically link the Chromium variant of
FFmpeg from Electron. See the [FFmpeg notice](desktop/licenses/FFmpeg.txt)
and [LGPL 2.1 text](desktop/licenses/COPYING.LGPLv2.1.txt). Desktop distribution
remains paused while source delivery and recipient rights are reviewed.
