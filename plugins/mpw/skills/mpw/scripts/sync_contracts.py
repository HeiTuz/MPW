#!/usr/bin/env python3
"""Validate or refresh MPW's canonical contracts/manifest.json hashes."""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
CONTRACTS = ROOT / "contracts"
MANIFEST = CONTRACTS / "manifest.json"


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_manifest() -> dict[str, Any]:
    value = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if value.get("manifest_version") != 1 or not isinstance(value.get("files"), dict):
        raise ValueError("invalid_contract_manifest")
    return value


def write_manifest(manifest_path: Path = MANIFEST, contracts_root: Path = CONTRACTS) -> dict[str, Any]:
    """Refresh every listed file hash and write the manifest deterministically."""
    value = json.loads(manifest_path.read_text(encoding="utf-8"))
    if value.get("manifest_version") != 1 or not isinstance(value.get("files"), dict):
        raise ValueError("invalid_contract_manifest")
    value["files"] = {
        relative: sha256_file(contracts_root / relative)
        for relative in sorted(value["files"])
    }
    manifest_path.write_text(
        json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    return value


def source_errors(manifest: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    for relative, expected in sorted(manifest["files"].items()):
        path = CONTRACTS / relative
        if not path.is_file():
            errors.append(f"missing_source:{relative}")
        elif sha256_file(path) != expected:
            errors.append(f"source_drift:{relative}")
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Check or refresh canonical MPW contract manifest hashes")
    parser.add_argument(
        "--write-manifest",
        action="store_true",
        help="Regenerate the canonical manifest hashes before checking",
    )
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)

    try:
        manifest = write_manifest() if args.write_manifest else load_manifest()
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        result = {"ok": False, "errors": [str(exc)]}
    else:
        errors = source_errors(manifest)
        result = {"ok": not errors, "errors": errors}

    if args.json:
        print(json.dumps(result, ensure_ascii=False, sort_keys=True))
    elif result["ok"]:
        print("OK contract manifest")
    else:
        for error in result["errors"]:
            print(f"FAIL {error}", file=sys.stderr)
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
