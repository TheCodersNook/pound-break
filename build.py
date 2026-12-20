#!/usr/bin/env python3
"""Build the single, self-contained APOLLO: Pound Break index.html.

Embeds every hand-drawn PNG in assets/ plus src/style.css, src/body.html and
src/game.js into src/template.html. No network resources are referenced.
"""
from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
ASSETS = ROOT / "assets"
OUT = ROOT / "index.html"
IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml"}


def data_uri(path: Path) -> str:
    mime = IMAGE_TYPES.get(path.suffix.lower())
    if not mime:
        raise SystemExit(f"Unsupported asset type: {path.name}")
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def build() -> str:
    template = (SRC / "template.html").read_text(encoding="utf-8")
    style = (SRC / "style.css").read_text(encoding="utf-8").strip()
    body = (SRC / "body.html").read_text(encoding="utf-8").strip()
    game = (SRC / "game.js").read_text(encoding="utf-8").strip()

    asset_files = sorted(p for p in ASSETS.iterdir() if p.is_file() and not p.name.startswith("."))
    if not asset_files:
        raise SystemExit("No assets found in assets/")
    asset_map = {p.stem: data_uri(p) for p in asset_files}
    asset_js = "const ASSET_DATA = " + json.dumps(asset_map, separators=(",", ":")) + ";"
    favicon = asset_map.get("paw_print") or asset_map[asset_files[0].stem]

    if "</script" in game.lower() or "</script" in asset_js.lower():
        raise SystemExit("Embedded JavaScript contains a closing script tag.")

    html = template
    for marker, value in (
        ("<!--FAVICON-->", favicon),
        ("<!--STYLE-->", style),
        ("<!--BODY-->", body),
        ("<!--ASSET_DATA-->", asset_js),
        ("<!--GAME_SCRIPT-->", game),
    ):
        if marker not in html:
            raise SystemExit(f"Template marker missing: {marker}")
        html = html.replace(marker, value, 1)

    for leftover in ("<!--FAVICON-->", "<!--STYLE-->", "<!--BODY-->", "<!--ASSET_DATA-->", "<!--GAME_SCRIPT-->"):
        if leftover in html:
            raise SystemExit(f"Unreplaced template marker: {leftover}")

    OUT.write_text(html, encoding="utf-8")
    return html


def main() -> int:
    html = build()
    assets = sorted(p.name for p in ASSETS.iterdir() if p.is_file() and not p.name.startswith("."))
    print(f"Built {OUT.name}: {OUT.stat().st_size:,} bytes ({OUT.stat().st_size / 1024 / 1024:.2f} MiB)")
    print(f"Embedded assets: {len(assets)}")
    urgent = OUT.stat().st_size
    if len(html.encode("utf-8")) != urgent:
        raise SystemExit("Output size mismatch")
    return 0


if __name__ == "__main__":
    sys.exit(main())
