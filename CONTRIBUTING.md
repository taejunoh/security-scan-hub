# Contributing

For changes that affect scanner behavior, reports, packaging, or security
boundaries, describe the expected behavior and include relevant regression
coverage.

## Tests

Run `npm test` from the repository root. On macOS and Linux, this uses the same
runner as CI and fetches and verifies the pinned Cloudflare fixture before the
suite starts. The Windows subset requires the native Windows helper prepared by
the Windows CI build. Set `CI_ARTIFACT_DIR` to an absolute directory to retain
test logs and the summary.

## License and third-party material

Unless you explicitly state otherwise, contributions intentionally submitted
for inclusion are licensed under [Apache-2.0](LICENSE) under section 5.
Confirm that you have the authority to submit your changes. Identify the
source, version and license of any copied or adapted code, text, fixtures
or assets. Preserve upstream notices and record any modifications. Use
descriptive names for third-party tools and platforms unless the relevant
logo use is authorized.

See [third-party notices](THIRD_PARTY_NOTICES.md) for existing licenses and
scope exclusions.
