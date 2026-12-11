#!/usr/bin/env python3
"""Preserve an unsigned Store candidate in a local, private POSIX directory."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import xml.etree.ElementTree as ET
import zipfile


def verify(package, identity, expected):
    with package.open("rb") as stream:
        size = os.fstat(stream.fileno()).st_size
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if size != expected["size"] or digest != expected["sha256"]:
            raise ValueError("MSIX size or SHA-256 differs from the build record")

        stream.seek(0)
        with zipfile.ZipFile(stream) as archive:
            manifests = [member for member in archive.infolist()
                          if member.filename.casefold() == "appxmanifest.xml"]
            if len(manifests) != 1 or manifests[0].file_size > 1024 * 1024:
                raise ValueError("Expected one bounded AppxManifest.xml")
            if any(name.casefold() == "appxsignature.p7x" for name in archive.namelist()):
                raise ValueError("Expected the unsigned upload, not the Store-signed package")
            root = ET.fromstring(archive.read(manifests[0]))
            element = root.find("{http://schemas.microsoft.com/appx/manifest/foundation/windows10}Identity")
            values = {
                "Name": identity["name"], "Publisher": identity["publisher"],
                "Version": identity["version"], "ProcessorArchitecture": "x64",
            }
            if element is None or any(element.get(key) != value for key, value in values.items()):
                raise ValueError("MSIX manifest identity differs from the build record")


def preserve(package, sidecar, root, run_url):
    if os.name != "posix":
        raise ValueError("Run on a POSIX host with a private archive directory")
    root_info = root.lstat()
    if (not stat.S_ISDIR(root_info.st_mode) or root_info.st_uid != os.getuid()
            or stat.S_IMODE(root_info.st_mode) != 0o700):
        raise ValueError("Archive root must be an existing owner-only directory (mode 0700)")
    if not stat.S_ISREG(package.lstat().st_mode) or not stat.S_ISREG(sidecar.lstat().st_mode):
        raise ValueError("MSIX and build record must be regular files")

    build_bytes = sidecar.read_bytes()
    build = json.loads(build_bytes)
    identity = build["identity"]
    if (build["schemaVersion"] != 1
            or build["signing"]["status"] != "unsigned-store-submission"
            or build.get("archiveVerification", {}).get("status") != "passed"):
        raise ValueError("Expected a verified unsigned Store candidate build record")
    if (not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]{1,48}[A-Za-z0-9]", identity["name"])
            or not re.fullmatch(r"[1-9]\d{0,4}\.\d{1,5}\.\d{1,5}\.0", identity["version"])):
        raise ValueError("Invalid package name or version")
    filename = f'{identity["name"]}_{identity["version"]}_x64.msix'
    expected = build["package"]
    if package.name != filename or expected["filename"] != filename:
        raise ValueError("MSIX filename differs from the build identity")
    verify(package, identity, expected)

    folder = root / f"{package.stem}-{expected['sha256']}"
    folder.mkdir(mode=0o700)
    try:
        archived = folder / filename
        with package.open("rb") as source, archived.open("xb") as destination:
            shutil.copyfileobj(source, destination, 1024 * 1024)
            destination.flush()
            os.fsync(destination.fileno())
        verify(archived, identity, expected)
        (folder / "msix-identity.json").write_bytes(build_bytes)
        record = {"buildRun": run_url, "package": expected, "identity": identity,
                  "architecture": "x64", "status": "verified-from-private-copy"}
        (folder / "custody.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
    except BaseException:
        shutil.rmtree(folder)
        raise
    return archived


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--msix", type=Path, required=True)
    parser.add_argument("--build-record", type=Path, required=True)
    parser.add_argument("--archive-root", type=Path, required=True)
    parser.add_argument("--run-url", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    try:
        print(preserve(args.msix, args.build_record, args.archive_root, args.run_url))
    except (OSError, ValueError, KeyError, TypeError, ET.ParseError, zipfile.BadZipFile) as error:
        parser.exit(1, f"MSIX archive failed: {error}\n")


if __name__ == "__main__":
    main()
