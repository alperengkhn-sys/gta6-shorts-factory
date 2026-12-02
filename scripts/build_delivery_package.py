#!/usr/bin/env python3
"""Build a clean VI RUSH source delivery ZIP without secrets or transient jobs."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
INCLUDE_FILES = {
    "README.md", "package.json", "wrangler.toml", "CUSTOMER-WRANGLER-EXAMPLE.toml", ".gitignore",
}
INCLUDE_DIRS = {
    "src", "renderer", "branding", "docs", "tests", "scripts", ".github/workflows",
    ".github/published-clips",
}
EXCLUDE_NAMES = {
    ".env", ".dev.vars", "node_modules", ".wrangler", "__pycache__",
}
EXCLUDE_SUFFIXES = {".pyc", ".log", ".tmp", ".mp4", ".zip"}


def should_exclude(path: Path) -> bool:
    rel = path.relative_to(ROOT)
    if any(part in EXCLUDE_NAMES for part in rel.parts):
        return True
    if path.suffix.lower() in EXCLUDE_SUFFIXES:
        return True
    if path.name.startswith(".env"):
        return True
    return False


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="dist/vi-rush-gta6-shorts-factory.zip")
    parser.add_argument("--commit", default=os.environ.get("GITHUB_SHA", "local"))
    args = parser.parse_args()

    output = (ROOT / args.output).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    manifest = {
        "package": "VI RUSH GTA 6 Shorts Factory",
        "commit": args.commit,
        "contains_live_database": False,
        "contains_secrets": False,
        "preserves_published_source_markers": True,
        "scope": "Twitch GTA VI discovery + YouTube public publishing + optional Instagram Reels publishing + vendor-hosted online license activation",
        "license_server": "https://gta6-shorts-engine.alperen-gkhn.workers.dev",
        "license_keys_stored_as_hashes": True,
        "tamper_proof_drm": False,
    }
    with ZipFile(output, "w", ZIP_DEFLATED, compresslevel=9) as archive:
        for rel in sorted(INCLUDE_FILES):
            path = ROOT / rel
            if path.is_file() and not should_exclude(path):
                archive.write(path, Path("vi-rush-gta6-shorts-factory") / rel)
        for dirname in sorted(INCLUDE_DIRS):
            base = ROOT / dirname
            if not base.exists():
                continue
            for path in sorted(base.rglob("*")):
                if path.is_file() and not should_exclude(path):
                    rel = path.relative_to(ROOT)
                    archive.write(path, Path("vi-rush-gta6-shorts-factory") / rel)
        archive.writestr(
            "vi-rush-gta6-shorts-factory/PACKAGE-MANIFEST.json",
            json.dumps(manifest, indent=2) + "\n",
        )
    print(f"PACKAGE_CREATED={output}")
    print(f"PACKAGE_BYTES={output.stat().st_size}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
