#!/usr/bin/env python3
"""Build a customer-only install ZIP; application source and development files are not shipped."""
from __future__ import annotations
import argparse
import hashlib
import json
import subprocess
import time
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
FILES = ["Dockerfile", "docker-compose.yml", ".env.example", "README.md", "LICENSE-COMMERCIAL.txt"]
DIRS = ["dist", "public"]
EXCLUDED = {".env", ".dev.vars", "node_modules", "data", "media", "tmp", ".git", "__pycache__"}
EXCLUDED_SUFFIXES = {".pyc", ".log", ".mp4", ".zip", ".sqlite", ".db", ".map"}

def include(path: Path) -> bool:
    rel = path.relative_to(ROOT)
    return (
        not any(part in EXCLUDED for part in rel.parts)
        and path.suffix.lower() not in EXCLUDED_SUFFIXES
        and path.name != ".env"
        and (path.name == ".env.example" or not path.name.startswith(".env."))
    )

def runtime_package() -> dict:
    source = json.loads((ROOT / "package.json").read_text("utf8"))
    return {
        "name": source["name"],
        "version": source["version"],
        "private": True,
        "type": "module",
        "engines": source.get("engines", {"node": ">=22"}),
        "scripts": {"start": "node dist/server.mjs", "worker": "node dist/worker.mjs"},
        "dependencies": source["dependencies"],
    }

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="dist/VI-RUSH-Content-OS-1.0.0.zip")
    args = parser.parse_args()

    subprocess.run(["npm", "run", "build"], cwd=ROOT, check=True)
    output = (ROOT / args.output).resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    entries = []

    def write_file(archive: ZipFile, path: Path, relative: str):
        archive.write(path, Path("VI-RUSH-Content-OS") / relative)
        entries.append({
            "path": relative,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "bytes": path.stat().st_size,
        })

    with ZipFile(output, "w", ZIP_DEFLATED, compresslevel=9) as archive:
        package_bytes = (json.dumps(runtime_package(), indent=2) + "\n").encode("utf8")
        archive.writestr("VI-RUSH-Content-OS/package.json", package_bytes)
        entries.append({
            "path": "package.json",
            "sha256": hashlib.sha256(package_bytes).hexdigest(),
            "bytes": len(package_bytes),
        })

        for name in FILES:
            path = ROOT / name
            if path.is_file() and include(path):
                write_file(archive, path, name)

        for directory in DIRS:
            base = ROOT / directory
            if not base.exists():
                raise RuntimeError(f"Required customer directory is missing: {directory}")
            for path in sorted(base.rglob("*")):
                if path.is_file() and include(path):
                    write_file(archive, path, str(path.relative_to(ROOT)))

        manifest = {
            "product": "VI RUSH Content OS",
            "version": "1.0.0",
            "license_product_code": "VI-RUSH-FACTORY",
            "license_model": "perpetual customer license; one active host installation; online activation required",
            "pricing_usd": {"professional": 799, "studio": 1299, "agency": 2499},
            "runtime": "Node.js 22; Docker Compose; PostgreSQL 16; Redis 7; FFmpeg",
            "contains_vendor_keys": False,
            "contains_customer_secrets": False,
            "contains_customer_media": False,
            "contains_application_source": False,
            "contains_development_tests": False,
            "generated_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "files": entries,
        }
        archive.writestr(
            "VI-RUSH-Content-OS/PACKAGE-MANIFEST.json",
            json.dumps(manifest, indent=2) + "\n",
        )

    with ZipFile(output) as archive:
        names = archive.namelist()
        forbidden = ("/src/", "/test/", "/scripts/", "/node_modules/", ".map")
        leaked = [
            name for name in names
            if any(token in name for token in forbidden)
            or Path(name).name == ".env"
            or (Path(name).name.startswith(".env.") and Path(name).name != ".env.example")
        ]
        if leaked:
            raise RuntimeError("Customer ZIP contains forbidden development/source files: " + ", ".join(leaked))
        required = [
            "VI-RUSH-Content-OS/package.json",
            "VI-RUSH-Content-OS/Dockerfile",
            "VI-RUSH-Content-OS/docker-compose.yml",
            "VI-RUSH-Content-OS/.env.example",
            "VI-RUSH-Content-OS/dist/server.mjs",
            "VI-RUSH-Content-OS/dist/worker.mjs",
            "VI-RUSH-Content-OS/PACKAGE-MANIFEST.json",
        ]
        missing = [name for name in required if name not in names]
        if missing:
            raise RuntimeError("Customer ZIP is incomplete: " + ", ".join(missing))

    print("PACKAGE_PATH=" + str(output))
    print("PACKAGE_SIZE=" + str(output.stat().st_size))
    print("PACKAGE_FILES=" + str(len(entries)))

if __name__ == "__main__":
    main()
