#!/usr/bin/env python3
"""Create a clean, reproducible customer ZIP. Runtime secrets and customer data are never included."""
from __future__ import annotations
import argparse, hashlib, json, os, time
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
FILES = [
    "package.json", "Dockerfile", "docker-compose.yml", ".env.example",
    "README.md", "LICENSE-COMMERCIAL.txt"
]
DIRS = ["src", "public", "test", "scripts"]
EXCLUDED = {".env", ".dev.vars", "node_modules", "dist", "data", "media", "tmp", ".git", "__pycache__"}
EXCLUDED_SUFFIXES = {".pyc", ".log", ".mp4", ".zip", ".sqlite", ".db"}
def include(path: Path) -> bool:
    rel = path.relative_to(ROOT)
    return not any(part in EXCLUDED for part in rel.parts) and path.suffix.lower() not in EXCLUDED_SUFFIXES and (path.name == ".env.example" or not path.name.startswith(".env.")) and path.name != ".env"

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--output",default="dist/VI-RUSH-Content-OS-1.0.0.zip")
    args=parser.parse_args()
    output=(ROOT/args.output).resolve()
    output.parent.mkdir(parents=True,exist_ok=True)
    entries=[]
    with ZipFile(output,"w",ZIP_DEFLATED,compresslevel=9) as archive:
        for name in FILES:
            p=ROOT/name
            if p.is_file() and include(p):
                archive.write(p,Path("VI-RUSH-Content-OS")/name)
                entries.append({"path":name,"sha256":hashlib.sha256(p.read_bytes()).hexdigest(),"bytes":p.stat().st_size})
        for directory in DIRS:
            base=ROOT/directory
            if not base.exists(): continue
            for p in sorted(base.rglob("*")):
                if p.is_file() and include(p):
                    rel=p.relative_to(ROOT)
                    archive.write(p,Path("VI-RUSH-Content-OS")/rel)
                    entries.append({"path":str(rel),"sha256":hashlib.sha256(p.read_bytes()).hexdigest(),"bytes":p.stat().st_size})
        manifest={
          "product":"VI RUSH Content OS","version":"1.0.0","license_product_code":"VI-RUSH-FACTORY",
          "license_model":"perpetual customer license; one active installation; online activation required",
          "pricing_usd":{"professional":799,"studio":1299,"agency":2499},
          "contains_vendor_keys":False,"contains_customer_secrets":False,"contains_customer_media":False,
          "generated_at_utc":time.strftime("%Y-%m-%dT%H:%M:%SZ",time.gmtime()),
          "files":entries
        }
        archive.writestr("VI-RUSH-Content-OS/PACKAGE-MANIFEST.json",json.dumps(manifest,indent=2)+"\n")
    print("PACKAGE_PATH="+str(output))
    print("PACKAGE_SIZE="+str(output.stat().st_size))
    print("PACKAGE_FILES="+str(len(entries)))
if __name__=="__main__": main()
