#!/usr/bin/env python3
"""
Render VECTOR mockups to PNG for design review.

Requires: pip install playwright && playwright install chromium
Run from repo root:
  python Docs/design-language/build_screenshots.py
  python Docs/design-language/build_screenshots.py --revision revision-d

Output: Docs/design-language/shots/<revision>/<name>-desktop.png
        Docs/design-language/shots/<revision>/<name>-mobile.png  (where listed)
Updates: Docs/design-language/shots/manifest.json
"""

from __future__ import annotations

import argparse
import json
import threading
from datetime import date
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
MOCKUPS = ROOT / "mockups"
SHOTS = ROOT / "shots"

PAGES = [
    {"file": "foundations.html", "name": "foundations", "mobile": False},
    {"file": "overview.html", "name": "overview", "mobile": True},
    {"file": "overview-idle.html", "name": "overview-idle", "mobile": True},
    {"file": "overview-unplugged.html", "name": "overview-unplugged", "mobile": True},
    {"file": "overview-advisory.html", "name": "overview-advisory", "mobile": False},
    {"file": "overview-no-forecast.html", "name": "overview-no-forecast", "mobile": False},
    {"file": "overview-manual-soc.html", "name": "overview-manual-soc", "mobile": False},
    {"file": "price-forecast.html", "name": "price-forecast", "mobile": True},
    {"file": "schedule.html", "name": "schedule", "mobile": True},
    {"file": "tuning.html", "name": "tuning", "mobile": False},
    {"file": "configuration.html", "name": "configuration", "mobile": False},
    {"file": "configuration-vehicle.html", "name": "configuration-vehicle", "mobile": False},
]

ITERATION_LABELS = {
    "revision-b": "Revision B — dusted pastels, panel sections, dark-only",
    "revision-c": "Revision C — state variants, setup pages, component gaps",
  "revision-d": "Revision D — status grid, three-zone SoC bar, stacked plots",
  "revision-e": "Revision E — plot colours, zone fix, chart typography",
  "revision-f": "Revision F — calm pastels, variant parity, chart grid",
  "revision-g": "Revision G — production-parity SoC bar, dusted palette",
  "revision-h": "Revision H — warm minimalism: caramel palette, rounded, focal",
  "revision-i": "Revision I — distinct tones, opaque bubbly fills, solid away pills",
  "revision-j": "Revision J — earth triad: sage good-signal, distinct hues, plot-style specs",
  "revision-k": "Revision K — lighter distinct palette, sage state everywhere, Today strip",
  "revision-l": "Revision L — chromatic ladder: espresso/chocolate/golden-umber, foundations-only reviews",
  "revision-m": "Revision M — neutral chrome (true greyscale), warmth confined to the earth triad",
}


def start_server(port: int) -> ThreadingHTTPServer:
    handler = partial(SimpleHTTPRequestHandler, directory=str(MOCKUPS))
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server


def shot(page, base_url: str, html_file: str, out_path: Path, width: int, height: int) -> None:
    url = f"{base_url}/{html_file}"
    page.set_viewport_size({"width": width, "height": height})
    page.goto(url, wait_until="networkidle", timeout=60_000)
    page.wait_for_timeout(800)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(out_path), full_page=True)
    print(f"  wrote {out_path.relative_to(ROOT.parent.parent)}")


def update_manifest(revision: str, label: str, entries: list[dict]) -> None:
    manifest_path = SHOTS / "manifest.json"
    manifest: dict = {"iterations": []}
    if manifest_path.exists():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    iterations = [i for i in manifest.get("iterations", []) if i.get("id") != revision]
    iterations.append(
        {
            "id": revision,
            "label": label,
            "date": date.today().isoformat(),
            "shots": entries,
        }
    )
    iterations.sort(key=lambda i: i.get("date", ""), reverse=True)
    manifest["iterations"] = iterations
    manifest["latest"] = revision
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"  updated {manifest_path.relative_to(ROOT.parent.parent)}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Render VECTOR mockup screenshots")
    parser.add_argument(
        "--revision",
        default="revision-m",
        help="Iteration folder name under shots/ (default: revision-m)",
    )
    parser.add_argument(
        "--label",
        default=None,
        help="Human label stored in manifest.json",
    )
    args = parser.parse_args()
    revision = args.revision
    label = args.label or ITERATION_LABELS.get(revision, revision)
    out_dir = SHOTS / revision

    entries: list[dict] = []
    server = start_server(8765)
    base_url = "http://127.0.0.1:8765"

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(device_scale_factor=2)

            for spec in PAGES:
                html = MOCKUPS / spec["file"]
                if not html.exists():
                    print(f"  skip missing {html.name}")
                    continue

                desktop = out_dir / f"{spec['name']}-desktop.png"
                shot(page, base_url, spec["file"], desktop, 1280, 900)
                entries.append(
                    {
                        "page": spec["name"],
                        "file": f"{revision}/{spec['name']}-desktop.png",
                        "viewport": "desktop",
                        "mockup": spec["file"],
                    }
                )

                if spec["mobile"]:
                    mobile = out_dir / f"{spec['name']}-mobile.png"
                    shot(page, base_url, spec["file"], mobile, 390, 844)
                    entries.append(
                        {
                            "page": spec["name"],
                            "file": f"{revision}/{spec['name']}-mobile.png",
                            "viewport": "mobile",
                            "mockup": spec["file"],
                        }
                    )

            browser.close()
    finally:
        server.shutdown()

    update_manifest(revision, label, entries)
    print("screenshots: ok")


if __name__ == "__main__":
    main()
