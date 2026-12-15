#!/usr/bin/env python3
"""Preserve and restore desktop packages in a local, private POSIX directory."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import tempfile
import sys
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


def regular(path, private=False):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode):
        raise ValueError("Expected a regular file")
    if private and (info.st_uid != os.getuid() or info.st_mode & 0o077 or info.st_nlink != 1):
        raise ValueError("Archive members must be private, unlinked files")


def private_directory(root):
    if os.name != "posix":
        raise ValueError("Use a private POSIX host")
    info = root.lstat()
    if (not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid()
            or stat.S_IMODE(info.st_mode) != 0o700):
        raise ValueError("Expected existing owner-only directory (0700)")
    resolved = root.resolve(strict=True)
    for directory in (resolved, *resolved.parents):
        if os.path.lexists(directory / ".git") or directory.name == ".git":
            raise ValueError("Choose a private directory outside a Git worktree")
    return resolved


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def copy_checked(source, target, expected):
    with source.open("rb") as src, target.open("xb") as dest:
        shutil.copyfileobj(src, dest, 1024 * 1024)
        dest.flush()
        os.fsync(dest.fileno())
    if digest(target) != expected:
        raise ValueError("Private copy SHA-256 mismatch")


def unsigned_record(package, sidecar):
    regular(sidecar)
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

    return build_bytes, {"package": expected, "identity": identity, "architecture": "x64"}


def restore(folder, receipt_hash, destination):
    folder = private_directory(folder)
    destination = private_directory(destination)
    receipt = folder / "receipt.json"
    regular(receipt, private=True)
    data = receipt.read_bytes()
    if hashlib.sha256(data).hexdigest() != receipt_hash:
        raise ValueError("Receipt SHA-256 differs from independent record")
    files = json.loads(data)["files"]
    if (not isinstance(files, dict) or "custody.json" not in files
            or set(files) | {"receipt.json"} != {p.name for p in folder.iterdir()}):
        raise ValueError("Unexpected archive contents")
    output = destination / folder.name
    output.mkdir(mode=0o700)
    try:
        for name, expected in files.items():
            regular(folder / name, private=True)
            copy_checked(folder / name, output / name, expected)
        copy_checked(receipt, output / receipt.name, receipt_hash)
        record = json.loads((output / "custody.json").read_bytes())
        package = record["package"]
        if package["filename"] not in files or files[package["filename"]] != package["sha256"]:
            raise ValueError("Package differs from custody record")
        target = output / package["filename"]
        if target.stat().st_size != package["size"]:
            raise ValueError("Package size mismatch")
        if record["kind"] == "unsigned-store-submission":
            unsigned_record(target, output / "msix-identity.json")
        return target
    except BaseException:
        shutil.rmtree(output)
        raise


def preserve(package, sidecar, root, run_url, expected_hash, records):
    root = private_directory(root)
    regular(package)
    build_bytes = None
    if sidecar:
        build_bytes, record = unsigned_record(package, sidecar)
        record["kind"] = "unsigned-store-submission"
    else:
        if package.suffix.lower() not in (".msix", ".zip") or digest(package) != expected_hash:
            raise ValueError("Expected original ZIP or MSIX with matching SHA-256")
        record = {"kind": "byte-preservation", "package": {
            "filename": package.name, "size": package.stat().st_size, "sha256": expected_hash}}
    record.update(buildRun=run_url, status="verified-from-private-copy")
    sha = record["package"]["sha256"]
    folder = root / f"{package.stem}-{sha}"
    folder.mkdir(mode=0o700)
    try:
        archived = folder / package.name
        copy_checked(package, archived, sha)
        if build_bytes:
            (folder / "msix-identity.json").write_bytes(build_bytes)
        for path in records:
            regular(path)
            if path.name.casefold() in {"receipt.json", "custody.json", "msix-identity.json", ".git"}:
                raise ValueError("Reserved record name")
            copy_checked(path, folder / path.name, digest(path))
        (folder / "custody.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
        files = {item.name: digest(item) for item in folder.iterdir()}
        receipt = folder / "receipt.json"
        receipt.write_text(json.dumps({"files": files}, sort_keys=True) + "\n", encoding="utf-8")
        receipt_hash = digest(receipt)
        with tempfile.TemporaryDirectory(dir=root) as temporary:
            restore(folder, receipt_hash, Path(temporary))
    except BaseException:
        shutil.rmtree(folder)
        raise
    return archived, receipt_hash


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    operation = parser.add_mutually_exclusive_group(required=True)
    for name in ("msix", "artifact", "restore"):
        operation.add_argument("--" + name, type=Path)
    for name in ("build-record", "archive-root", "restore-root"):
        parser.add_argument("--" + name, type=Path)
    parser.add_argument("--record", type=Path, action="append", default=[])
    parser.add_argument("--run-url")
    parser.add_argument("--sha256")
    parser.add_argument("--receipt-sha256")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        if args.restore:
            if not args.restore_root or not args.receipt_sha256:
                parser.error("Restore requires --restore-root and --receipt-sha256")
            print(restore(args.restore, args.receipt_sha256, args.restore_root))
            return
        if not args.archive_root or not args.run_url:
            parser.error("Preservation requires --archive-root and --run-url")
        if args.msix and (not args.build_record or args.sha256):
            parser.error("Use --build-record for an unsigned submission")
        if args.artifact and (args.build_record or not args.sha256):
            parser.error("Use --sha256 for an original ZIP or signed MSIX")
        archived, receipt_hash = preserve(args.msix or args.artifact, args.build_record,
                                          args.archive_root, args.run_url, args.sha256, args.record)
        print(archived)
        print("Receipt SHA-256:", receipt_hash, file=sys.stderr)
    except (OSError, ValueError, KeyError, TypeError, ET.ParseError, zipfile.BadZipFile) as error:
        parser.exit(1, f"Desktop archive failed: {error}\n")


if __name__ == "__main__":
    main()
