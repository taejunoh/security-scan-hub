# Security Scan Hub

**Seven security tools. One place to review the results.**

Security Scan Hub lets you run up to seven configured security tools together
on macOS and up to five on Windows. See which checks ran, review the evidence
for each finding and decide what to fix first. Export reports as HTML, JSON or SARIF.

**New desktop downloads are temporarily paused.** You can still use an existing
installation or [run the CLI from source](#install-and-run).

![Home with folder selection and an example scan](docs/images/onboarding-welcome-en.png)

## Seven integrations

| Tool | What it does |
| --- | --- |
| [Google OSV Scanner](https://github.com/google/osv-scanner) | Finds known vulnerabilities in project dependencies. |
| [NVIDIA SkillSpector](https://github.com/NVIDIA/SkillSpector) | Checks AI agent skills for suspicious patterns. |
| [OpenAI Codex Security](https://github.com/openai/codex-security) | Reviews source code for potential vulnerabilities. |
| [Alibaba Open Code Review](https://github.com/alibaba/open-code-review) | Reviews code for security and correctness issues. |
| [OpenAI PHP2Shell Checker](https://github.com/openai/php2shell-checker) | Checks a supplied URL's headers for signs of affected PHP versions. |
| [Cloudflare Security Audit Skill](https://github.com/cloudflare/security-audit-skill) | Runs a security audit workflow through Codex CLI. |
| Static code review | Runs the [Defending Code Reference Harness](https://github.com/anthropics/defending-code-reference-harness) through Claude Code using `/vuln-scan` in static mode. |

The desktop app bundles OSV Scanner. The other six tools require
[separate setup](desktop/README.md#run-a-multi-tool-scan). The Cloudflare
workflow and Static code review are unavailable in the Windows app.
AI scans require your consent, may send code to providers and may incur charges.

![Tools showing scanner availability, sign-in requirements and setup guides](docs/images/scan-tools-en.png)

## Install and run

We paused new downloads through GitHub Releases, Homebrew and the Microsoft
Store while we review third-party redistribution requirements.

- **Already installed?** Open the app and [try the example](#run-your-first-scan).
  Earlier versions and screenshots may show different labels.
- **Using the source?** With Node.js 22 or later, run `node bin/sec-hub.mjs --help`
  from the repository root. The CLI needs no `npm install`. Install the scanners
  you plan to use separately. See the [CLI guide](docs/REFERENCE.md#installation-and-package-layout)
  or [desktop build instructions](desktop/README.md#build-and-package-checks).

[Interim notices for previous downloads](docs/notices/) ·
[Distribution hold and release checks](docs/RELEASE-COMPLIANCE.md)

## Run your first scan

1. On **Home**, select **Try an example**, then **Start example scan**.
   The bundled OSV Scanner checks the sample project. You can try it without
   your own code or an account.
2. For your own app, drop its source folder onto **Home** or select **Choose folder**.
   Extract ZIP files first. Review the folder and select **Start basic scan**.
3. Open a finding in **Scan results** to see **What to do first**. Return
   to **Home** to reopen a recent report or choose **View all scans**.

For more checks, open **Advanced tools and settings** and follow the
[multi-tool setup guide](desktop/README.md#run-a-multi-tool-scan).

### Optional static code review on macOS

In the current desktop source, **Static code review** uses your separately
installed Claude Code CLI. Sign in directly in Claude Code. Keep passwords and
API keys out of Security Scan Hub and its configuration file.

After you consent to AI use, the app checks your local sign-in before starting
the selected tools. It does not forward API keys or cloud credentials from
your shell to Claude Code. If the check fails, sign in and retry, or deselect
**Static code review** to run the other tools.

## Review results

![Scan results showing example findings, evidence and a recommended action](docs/images/security-inbox-wide.png)

Filter findings by severity or search by package, title or advisory ID.
Select a finding to review the suggested action and the original evidence.
Use **Copy summary for developer** to share the details with someone who can help.

A completed scan with no findings means the selected tools reported no issues
in the scope they checked. Issues outside that scope may still exist.

### Dependency Map

![Dependency Map showing the example project and its lodash dependency](docs/images/dependency-map.png)

Open **Dependency Map** after a scan. Switch between **Map** and **List**,
then select a package to see its dependencies and matching findings.
The map currently supports project-root npm
`package-lock.json` and `npm-shrinkwrap.json` files in lockfile versions 2 or
3. The map reflects the lockfile and can differ from installed packages.
Missing or unsupported data is marked as partial or unavailable.

## Requirements and limitations

- OSV Scanner needs internet access and may send package names and versions
  to advisory and package metadata services. PHP2Shell checks the supplied URL.
- Additional tools may require installation, configuration, and provider
  authentication. SkillSpector needs a target with a top-level `SKILL.md`.
- Upstream updates can change commands, authentication, or report formats.
  Check the [verified versions](src/adapters/SOURCES.md) and
  [Cloudflare and Anthropic requirements](docs/REFERENCE.md#official-security-skill-workflows)
  before upgrading an integration.
- Past release checks covered a hosted Intel Mac and a Windows 11 ARM virtual
  machine using x64 emulation. See [release history](docs/HISTORY.md) for
  version-specific results.

## More information

- [Desktop setup and multi-tool scans](desktop/README.md)
- [CLI setup and technical reference](docs/REFERENCE.md)
- [Synthetic sample report](docs/sample-report.html)
- [Release and verification history](docs/HISTORY.md)

## License

The original Security Scan Hub software, documentation, and artwork are licensed
under [Apache-2.0](LICENSE). Copyright 2026 Taejun Oh. Third-party components
retain their own licenses. Trademark rights are governed by section 6. See [third-party notices](THIRD_PARTY_NOTICES.md)
and the [contribution guide](CONTRIBUTING.md).
