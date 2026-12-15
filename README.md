# Security Scan Hub

**Seven security tools. One place to review the results.**

Security Scan Hub is a desktop app that brings together dependency checks,
code reviews, and AI security scans. Scan a project's source folder, see which
checks ran, and review findings and recommended next steps in one place.
Reports are also available as HTML, JSON, and SARIF.

The screenshots show the current source build. Earlier desktop releases may use different labels.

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
| [Anthropic Defending Code Reference Harness](https://github.com/anthropics/defending-code-reference-harness) | Runs Claude Code's `/vuln-scan` skill in static mode. |

OSV Scanner is included for a first scan. Other tools need separate setup.
Some require sign-in. AI scans are opt-in and may send code or context to their
providers. Windows supports up to five integrations: the Cloudflare and
Anthropic workflows are disabled. See [tool setup](desktop/README.md#run-a-multi-tool-scan).

![Tools showing scanner availability, sign-in requirements and setup guides](docs/images/scan-tools-en.png)

## Install and run

New desktop downloads for macOS and Windows are temporarily paused while we
review third-party redistribution requirements. This covers GitHub Releases,
Homebrew and new Microsoft Store acquisitions. Existing installations can
still be used. The Apache-2.0 source and command-line workflow remain available.

- [Use an existing desktop installation](docs/GETTING-STARTED.md)
- [Run the CLI from source](docs/REFERENCE.md)
- [Develop the desktop app locally](desktop/README.md#build-and-package-checks)
- [Interim license notices for previous desktop downloads](docs/notices/)
- [Distribution hold and release checks](docs/RELEASE-COMPLIANCE.md)

## Run your first scan

1. On **Home**, select **Try an example**, then **Start example scan**.
   The bundled OSV Scanner checks the sample project. You can try it without
   your own code or an account.
2. For your own app, drop its source folder onto **Home** or select **Choose folder**.
   Extract ZIP files first. Review the folder and select **Start basic scan**.
3. Open a finding in **Scan results** to see **What to do first**. Return
   to **Home** to reopen a recent report or choose **View all scans**.

To run multiple configured tools together, see [Run a multi-tool scan](desktop/README.md#run-a-multi-tool-scan).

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
- The notarized Intel ZIP passed smoke testing on a hosted Intel Mac; it was
  not tested on a physical user's Mac. The Store's OSV scan and reports were
  tested on Windows 11 ARM in a virtual machine using x64 emulation; that check
  did not cover every integration or native Intel/AMD hardware.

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
