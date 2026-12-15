# Private desktop evidence

Desktop distribution remains paused. These commands only copy files locally.
They do not submit, publish, sign, extract or run a package.

Use Python 3.11+ on a trusted POSIX host. Use local owner-only directories
(mode 0700) outside Git, shared storage and cloud sync. Keep the receipt digest
in a separate trusted private record and maintain an independent private backup.
The script checks ownership, permissions and Git markers. It cannot detect
sync services, filesystem ACLs or a compromised account. Keep the source and
destination trees stable during the operation. Allow space for two copies.

## Preserve originals

For an unsigned Store upload, use the [verified candidate command](../desktop/README.md)
with its original build record. For an existing ZIP or Store-signed MSIX, use
the expected full-file SHA-256 from an independent release or delivery record.
Signed and unsigned hashes are separate. Generic preservation checks bytes only.
Verify the Store signature and manifest separately on Windows before drawing
conclusions about publisher identity. Never reconstruct an original from an
installed directory.

```sh
python3 desktop/msix/archive.py \
  --artifact "$PACKAGE" --sha256 "$EXPECTED_SHA256" \
  --archive-root "$PRIVATE_ROOT" --run-url "$BUILD_OR_DELIVERY_URL" \
  --record "$SUBMISSION_RECEIPT" --record "$SIGNATURE_REPORT"
```

Both modes accept repeated optional `--record` files. Include available commit,
build, license, signature, notarization and submission records. Use unique
basenames and URLs without credentials. A submission receipt acquired later
belongs in a separate private record linked by the independent digest. Adding
files to a sealed folder invalidates its inventory.

The command creates a fresh folder, copies each original, hashes the files
and performs a temporary restore. It refuses an existing destination. Only
after a successful round trip does it print the archived package path on
stdout and the SHA-256 of `receipt.json` on stderr. Keep both private. Never
paste the package path, records or receipt into public CI logs.

## Verify recovery

Restore from the private backup into a different existing 0700 directory.
Supply the previously recorded receipt hash from independent storage.

```sh
python3 desktop/msix/archive.py \
  --restore "$ARCHIVE_FOLDER" --receipt-sha256 "$TRUSTED_RECEIPT_SHA256" \
  --restore-root "$PRIVATE_RECOVERY_ROOT"
```

A successful recovery prints the restored package path. It checks the full
inventory, copied bytes, package size and custody record. Unsigned candidates
also repeat manifest and build-record checks. If any check fails, keep the
originals intact and investigate before considering submission. A restored
copy does not authorize distribution.
