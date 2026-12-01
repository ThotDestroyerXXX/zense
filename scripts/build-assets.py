"""
Builds the web copies of the journey's CC0 Poly Haven assets.

    python scripts/build-assets.py [land]

Reads assets-src/polyhaven/ (see scripts/fetch-assets.mjs) and writes WebP
files into public/assets/lands/<land>/, one folder per quality tier:

    <tier>/<slot>_alb.webp  albedo (sRGB)
    <tier>/<slot>_nor.webp  normal map (OpenGL, linear)
    <tier>/<slot>_arm.webp  AO, roughness, metalness (linear)
    <tier>/sky.webp         the sky, in greyscale (the lands are black and white)

Tier sizes: textures high 2048 / medium 1024 / low 512; the sky 4096 /
2048 / 2048 wide (equirectangular, 2:1). Secondary slots (anything but
"floor") use half that size, and ARM maps are always half their slot's
size: they carry less detail than albedo and normal, and halve the bytes.
"""

import json
import os
import sys

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, "assets-src", "polyhaven")
OUT = os.path.join(ROOT, "public", "assets", "lands")

TEX = {"high": 2048, "medium": 1024, "low": 512}
SKY = {"high": 4096, "medium": 2048, "low": 2048}

Image.MAX_IMAGE_PIXELS = None


def save(img, path, quality):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "WEBP", quality=quality, method=6)
    return os.path.getsize(path)


def main():
    with open(os.path.join(ROOT, "scripts", "land-assets.json"), encoding="utf-8") as f:
        manifest = json.load(f)
    only = sys.argv[1] if len(sys.argv) > 1 else None
    for land, spec in manifest.items():
        if land.startswith("$") or (only and land != only):
            continue
        totals = {t: 0 for t in TEX}
        if "sky" in spec:
            sky = Image.open(os.path.join(SRC, spec["sky"], spec["sky"] + ".jpg")).convert("L")
            for tier, w in SKY.items():
                img = sky.resize((w, w // 2), Image.LANCZOS)
                totals[tier] += save(img, os.path.join(OUT, land, tier, "sky.webp"), 84)
        for slot, asset in spec.get("textures", {}).items():
            for kind, q in (("diff", 84), ("nor", 80), ("arm", 84)):
                src = Image.open(os.path.join(SRC, asset, f"{asset}_{kind}_2k.jpg")).convert("RGB")
                name = {"diff": "alb", "nor": "nor", "arm": "arm"}[kind]
                for tier, full in TEX.items():
                    size = full if slot == "floor" else full // 2
                    if kind == "arm":
                        size //= 2
                    size = max(size, 256)
                    img = src if src.width == size else src.resize((size, size), Image.LANCZOS)
                    totals[tier] += save(img, os.path.join(OUT, land, tier, f"{slot}_{name}.webp"), q)
        print(land, {t: f"{v / 1e6:.2f} MB" for t, v in totals.items()})


if __name__ == "__main__":
    main()
