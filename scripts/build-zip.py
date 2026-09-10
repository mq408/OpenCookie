#!/usr/bin/env python3
"""
Package the OpenCookie extension into a zip for Chrome Web Store upload.

Uses a whitelist strategy: only files actually needed at runtime go into the package,
never dev files like docs/, node_modules/, .git/, tests, or build scripts.
A whitelist is safer than a blacklist -- new dev files won't leak into the store package by default.

Usage: python3 scripts/build-zip.py
Output: dist/opencookie-<version>.zip
"""
import json
import os
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Whitelist: every file the extension needs at CWS runtime.
# Derived from manifest.json (4 PNG icons), popup.html (8 files under src/), and the
# import.html/import.js relay page that popup.js opens at runtime.
INCLUDE = [
    "manifest.json",
    "src/popup.html",
    "src/popup.css",
    "src/cookie-format.js",
    "src/theme.js",
    "src/permissions.js",
    "src/cookies.js",
    "src/render.js",
    "src/popup.js",
    "src/import.html",
    "src/import.js",
    "icons/icon16.png",
    "icons/icon32.png",
    "icons/icon48.png",
    "icons/icon128.png",
]


def main():
    # Read the version from the manifest so the zip name matches the extension version.
    with open(os.path.join(ROOT, "manifest.json"), encoding="utf-8") as f:
        version = json.load(f)["version"]

    # Pre-flight check: every whitelisted file must exist; bail out if any is missing.
    missing = [rel for rel in INCLUDE if not os.path.isfile(os.path.join(ROOT, rel))]
    if missing:
        print("❌ Missing the following files; cannot package:", file=sys.stderr)
        for rel in missing:
            print(f"   - {rel}", file=sys.stderr)
        sys.exit(1)

    dist_dir = os.path.join(ROOT, "dist")
    os.makedirs(dist_dir, exist_ok=True)
    out_path = os.path.join(dist_dir, f"opencookie-{version}.zip")

    # Always ZIP_DEFLATED; write each whitelisted file, preserving its relative path.
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel in INCLUDE:
            zf.write(os.path.join(ROOT, rel), rel)

    total = sum(zinfo.file_size for zinfo in zipfile.ZipFile(out_path).infolist())
    print(f"✓ Packaged: dist/opencookie-{version}.zip")
    print(f"  files: {len(INCLUDE)}  uncompressed total: {total} bytes")
    print("  contents:")
    for rel in INCLUDE:
        print(f"   - {rel}")


if __name__ == "__main__":
    main()
