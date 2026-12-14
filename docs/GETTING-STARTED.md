# Getting started with Security Scan Hub Desktop

New desktop downloads for macOS and Windows are temporarily paused while we
review third-party redistribution requirements. This covers GitHub Releases,
Homebrew and new Microsoft Store acquisitions. Existing installations can
still be used. The Apache-2.0 source and command-line workflow remain available.

## 1. Open your installed app

- **macOS.** Open **Security Scan Hub** in Applications or wherever you saved it.
- **Windows.** Open **Security Scan Hub** from the Start menu. For an existing
  portable copy, open **Sec Hub.exe** in its extracted folder.

If you are starting without an installed copy, see the [CLI setup](REFERENCE.md)
or the [desktop development instructions](../desktop/README.md#build-and-package-checks).

## 2. Run your first scan

On the welcome screen, choose **Try an example** and then **Start
example scan** to explore a report without your own source code. The example
uses the bundled OSV Scanner, does not run example code, and is marked as an
example rather than a scan of your project. Package names and versions are sent
to OSV lookup services. For your project, select **Choose folder** on **Home**.
If your version shows **Scan my app**, select it first. Review the package-file
guidance and select **Start basic scan**. If you have a ZIP file, extract it
first and choose the project folder. The report opens when the scan finishes.

Earlier Microsoft Store versions have the earlier scan screen. In it,
open **Project security scan**, choose a project folder, keep **OSV Scanner**
selected, and click **Start scan**. The report opens in the **Security Inbox**;
reopen saved reports with **File → Show recent scans**.

## 3. Understand the results

Start with critical and high findings. Open a finding and look under
**What to do next** for **Check first** and **Recommended action**. The app
uses the scanner's saved evidence to show an advisory fix, a tool suggestion,
or the checks to make before deciding what to change.

OSV checks supported dependency files for known vulnerabilities. It needs an
internet connection and may send package names and versions to OSV services.
A completed scan can have findings, and an empty report doesn't prove the
project is safe.

To scan with more tools, configure them and select them before clicking
**Start scan**. AI tools require provider sign-in and consent. A supported Apple
silicon Mac can run all seven integrations after setup. The Cloudflare and Anthropic
workflows are disabled on Windows. [Multi-tool setup guide](../desktop/README.md#run-a-multi-tool-scan)

## Intel Mac: Scan from Terminal

This optional fallback lets Intel Mac users run an OSV scan from Terminal and
review the results in a browser. The Intel desktop package requires macOS 13
or later and targets a macOS 15 Intel runner for release validation. Other
macOS versions and the CLI steps are not covered by that package validation.

1. Install **Node.js 22 or newer** for macOS **x64**, choosing a release
   compatible with your macOS version. [Node.js downloads](https://nodejs.org/en/download)
2. Install **OSV Scanner**. If you already use Homebrew, run
   `brew install osv-scanner`. The verified OSV Scanner 2.7.0 release also
   provides `osv-scanner_darwin_amd64` for Intel Macs. If you use that
   download, name the executable `osv-scanner` and put it on your Terminal's
   PATH. Confirm that `node --version` and `osv-scanner --version` both run.
   [OSV installation guide](https://google.github.io/osv-scanner/installation/) · [OSV Scanner 2.7.0](https://github.com/google/osv-scanner/releases/tag/v2.7.0)
3. Open Terminal and run the commands below. Replace `/path/to/project` with
   the folder you want to scan. A JavaScript project with a
   `package-lock.json` is a good first scan. The output folder must be
   empty or new.

   ```sh
   git clone --branch desktop-v0.2.11 https://github.com/taejunoh/security-scan-hub.git
   cd security-scan-hub
   node bin/sec-hub.mjs scan "/path/to/project" --tools osv --out ./sec-hub-runs/first-scan
   node bin/sec-hub.mjs serve --runs "$PWD/sec-hub-runs"
   ```

4. Open the `127.0.0.1` address printed by Terminal. Select the saved scan
   and a finding to see **What to do next**. Press **Control-C** in Terminal
   when you are done. The scan also saves a standalone HTML report at
   `sec-hub-runs/first-scan/report.html`.
