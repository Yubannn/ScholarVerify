"""Build an offline demo or an explicitly requested private research copy."""
import argparse
import base64
import csv
import hashlib
import json
import re
from pathlib import Path
from urllib.request import urlopen

parser = argparse.ArgumentParser()
parser.add_argument("--pilot", action="store_true", help="embed the separate local pilot corpus")
args = parser.parse_args()
root = Path(__file__).resolve().parent
folder = root.parent / "ScholarVerify-study"
local = root / "local"
cache = local / "assets"
cache.mkdir(parents=True, exist_ok=True)


def encode(data):
    return base64.b64encode(data).decode("ascii")


def dependencies():
    source = (root / "assets.js").read_text(encoding="utf-8")
    manifest, _ = json.JSONDecoder().raw_decode(source.split("const manifest = ", 1)[1])
    assets = {}
    for url, checksum in manifest.values():
        path = cache / url.split("/")[-1]
        if path.is_file():
            data = path.read_bytes()
        else:
            print("Downloading", path.name)
            with urlopen(url, timeout=120) as response:
                data = response.read()
        if hashlib.sha256(data).hexdigest() != checksum:
            raise ValueError("Checksum mismatch for " + path.name)
        if not path.exists():
            path.write_bytes(data)
        assets[path.name] = encode(data)
    return "globalThis.offlineAssets=" + json.dumps(assets) + ";"


def pilot():
    with (folder / "pilot.csv").open(encoding="utf-8-sig") as fh:
        ids = [record["pmcid"] for record in csv.DictReader(fh)]
    files = []
    for num, pmc in enumerate(ids, 1):
        if not (pmc.startswith("PMC") and pmc[3:].isdigit()):
            raise ValueError(pmc)
        data = (folder / ".cache" / (pmc + ".xml")).read_bytes()
        files.append(dict(key=f"S{num:02}", file=pmc + ".xml", data=encode(data)))
    return "const sampleFiles=" + json.dumps(files) + ";"


def bundle(study, deps):
    base = "ScholarVerify" if args.pilot else "ScholarVerify-offline"
    blind = base + "-blind.html"
    page = "study.html" if study else "index.html"
    html = (root / page).read_text(encoding="utf-8")
    html = html.replace('href="study.html"', f'href="{blind}"')
    html = re.sub(r'connect-src [^"]+', 'connect-src blob:', html)
    css = (root / "ui.css").read_text(encoding="utf-8")
    html, count = re.subn(r'<link rel="stylesheet" href="ui\.css"\s*/?>',
                          lambda _: '<style>'+css+'</style>', html)
    if count != 1:
        raise ValueError("Expected one stylesheet in " + page)
    scripts = ["engine.js", "assets.js", "pdf-reader.js", "semantic.js", "demo.js"]
    scripts.extend(["benchmark.js", "study.js"] if study else ["ui.js"])
    for name in scripts:
        js = (root / name).read_text(encoding="utf-8")
        if name == "demo.js" and args.pilot:
            js = pilot()
        if name == "assets.js":
            js = deps + js
        assert "</script" not in js.lower()
        tag = f'<script src="{name}"></script>'
        if html.count(tag) != 1:
            raise ValueError(f"Missing or duplicate script reference: {name}")
        html = html.replace(tag, '<script>'+js+'</script>')
    out = local / (blind if study else base + ".html")
    out.write_text(html, encoding="utf-8")
    print("Built", out.name)


assets = dependencies()
for is_study in (True, False):
    bundle(is_study, assets)
