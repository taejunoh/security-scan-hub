#!/usr/bin/env python3
"""Load only a trusted, previously verified Electron 45.1.0 FFmpeg library.

This checks software decoder registration, not operating-system media support.
Run with Python matching the target architecture. Loading executes native code.
"""
import ctypes
import json
from pathlib import Path
import sys

# Chromium's FFmpeg fork, libavcodec/codec_id.h. Windows exports lookup by ID.
CODEC_IDS = {"h264": 27, "aac": 0x15002, "pcm_s16le": 0x10000}


def probe(path):
    if not path.is_file() or path.is_symlink() or path.suffix.lower() not in (".dll", ".dylib"):
        raise ValueError("Expected a regular FFmpeg DLL or dylib")
    library = ctypes.CDLL(str(path.resolve(strict=True)))
    lookup = library.avcodec_find_decoder
    lookup.argtypes = [ctypes.c_int]
    lookup.restype = ctypes.c_void_p
    decoders = {name: bool(lookup(number)) for name, number in CODEC_IDS.items()}
    passed = decoders == {"h264": False, "aac": False, "pcm_s16le": True}
    return {"passed": passed, "decoders": decoders}


def main(args):
    try:
        if len(args) != 1:
            raise ValueError("Usage: codec-probe.py TRUSTED_LIBRARY")
        result = probe(Path(args[0]))
    except (AttributeError, OSError, ValueError, RuntimeError) as error:
        result = {"passed": False, "error": str(error)}
    print(json.dumps(result, sort_keys=True))
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
