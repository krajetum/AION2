"""Template for hand-drawn mascot sprite atlases: python3 scripts/mascot-template.py [out_dir]

Writes into art/mascot-template/ (default):
  guides.png   the atlas at full size (CELL px cells), transparent, with guides only: put it as a locked layer UNDER your
               drawing (Aseprite / Krita / Photoshop), draw each frame in its cell, hide the guides and export.
  preview.png  the same at 2x with each row's name, frame count and fps in a left margin (reference only, never shipped).
  example.json an Aseprite JSON (Hash) export of this layout, as the app reads it (src/domain/mascot-atlas.ts): a tag per
               animation, per-frame durations, land / snowball played once, a `feet` slice at the anchor.
  README.md    how to draw and export a mascot in Aseprite and where its files go.
The rows and frame counts follow src/domain/mascot.ts ANIMS (keep them in step); cells past an animation's frames are greyed.
"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

CELL = 64             # px per frame, shown at 2x = a 128 px box (the cat's size)
COLS = 8              # frames per row at most (ANIMS uses up to 6: room to add in-betweens)
ANCHOR = (32, 58)     # the feet: centre x, ground line y, the same in every frame (so rows don't jump)
SAFE = 4              # keep the body this far from the cell's edges (effects may cross it, never the cell's edge)

# name, frames, fps, loop: ANIMS order (row = index). Winter rows last.
ANIMS = [
    ("idle", 4, 4, True), ("walk", 6, 8, True), ("shout", 4, 9, True), ("happy", 6, 10, True),
    ("celebrate", 6, 8, True), ("sad", 4, 3, True), ("held", 4, 6, True), ("thrown", 4, 12, True),
    ("dizzy", 4, 6, True), ("land", 3, 8, False), ("rift", 4, 10, True), ("fight", 6, 8, True),
    ("cocoa", 6, 4, True), ("skate", 6, 8, True), ("gift", 6, 6, True), ("sparkler", 4, 10, True), ("snowball", 6, 10, False),
]

def guides() -> Image.Image:
    w, h = COLS * CELL, len(ANIMS) * CELL
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for r, (_, frames, _, _) in enumerate(ANIMS):
        for c in range(COLS):
            x, y = c * CELL, r * CELL
            if c >= frames:
                d.rectangle([x, y, x + CELL - 1, y + CELL - 1], fill=(0, 0, 0, 90))
                continue
            d.rectangle([x + SAFE, y + SAFE, x + CELL - 1 - SAFE, y + CELL - 1 - SAFE], outline=(80, 160, 255, 70))
            d.line([x + ANCHOR[0], y, x + ANCHOR[0], y + CELL - 1], fill=(255, 255, 255, 40))
            d.line([x, y + ANCHOR[1], x + CELL - 1, y + ANCHOR[1]], fill=(255, 80, 80, 140))
            d.point((x + ANCHOR[0], y + ANCHOR[1]), fill=(255, 0, 0, 255))
            d.rectangle([x, y, x + CELL - 1, y + CELL - 1], outline=(255, 255, 255, 110))
    return im

def preview(g: Image.Image) -> Image.Image:
    margin, s = 150, 2
    im = Image.new("RGBA", (margin + g.width * s, g.height * s), (30, 32, 40, 255))
    im.alpha_composite(g.resize((g.width * s, g.height * s), Image.NEAREST), (margin, 0))
    d, font = ImageDraw.Draw(im), ImageFont.load_default()
    for r, (name, frames, fps, loop) in enumerate(ANIMS):
        y = r * CELL * s
        d.text((8, y + 40), f"{r:>2} {name}", fill="white", font=font)
        d.text((8, y + 60), f"{frames} f · {fps} fps{'' if loop else ' · once'}", fill=(170, 170, 180), font=font)
        for c in range(frames):
            d.text((margin + c * CELL * s + 4, y + 3), str(c), fill=(200, 200, 200), font=font)
    return im

def example() -> dict:
    """What Aseprite writes for this layout (File > Export Sprite Sheet: JSON Hash, Tags, Slices, no trim), one frame per cell."""
    frames, tags = {}, []
    for r, (name, n, fps, loop) in enumerate(ANIMS):
        tag = {"name": name, "from": len(frames), "to": len(frames) + n - 1, "direction": "forward", "color": "#000000ff"}
        if not loop:
            tag["repeat"] = "1"
        tags.append(tag)
        for c in range(n):
            frames[f"mascot {len(frames)}.aseprite"] = {
                "frame": {"x": c * CELL, "y": r * CELL, "w": CELL, "h": CELL}, "rotated": False, "trimmed": False,
                "spriteSourceSize": {"x": 0, "y": 0, "w": CELL, "h": CELL}, "sourceSize": {"w": CELL, "h": CELL},
                "duration": round(1000 / fps)}
    return {"frames": frames, "meta": {
        "app": "https://www.aseprite.org/", "image": "mascot.png", "format": "RGBA8888",
        "size": {"w": COLS * CELL, "h": len(ANIMS) * CELL}, "scale": "1", "frameTags": tags, "layers": [],
        "slices": [{"name": "feet", "color": "#0000ffff",
                    "keys": [{"frame": 0, "bounds": {"x": 0, "y": 0, "w": CELL, "h": CELL}, "pivot": {"x": ANCHOR[0], "y": ANCHOR[1]}}]}]}}

README = f"""# Mascot template (Aseprite)

Made by `python3 scripts/mascot-template.py`. A mascot = one PNG sheet + its Aseprite JSON; the app plays it with its own
player (`src/domain/mascot-atlas.ts`) and draws it with PixiJS at 2x ({CELL} px cells = a {CELL * 2} px box).

## Draw
- New sprite {CELL}x{CELL}, one frame per cell of `guides.png` (`preview.png` names each row). Put `guides.png` as a
  locked layer under your drawing for the first export only, or keep the cells' feet on the red line yourself.
- One tag per animation, named as in `example.json` (`idle`, `walk`, … `snowball`), in that order; a missing tag plays
  `idle`. Per-frame durations are yours (holds and quick in-betweens are fine).
- `land` and `snowball` play once (tag repeat 1); every other tag loops. Directions forward, reverse, pingpong and
  pingpong_reverse all work.
- Optional transitions: a tag named `from>to` (e.g. `idle>walk`) plays once on that change, then `to`.
- The feet: a slice named `feet` with a pivot on the ground point ({ANCHOR[0]}, {ANCHOR[1]}) in the cell (Slice tool, then
  "Pivot"). Keys may move it from a frame on. No slice = bottom centre at {ANCHOR[1]}/{CELL} of the height.
- Face right; keep the body {SAFE} px inside the cell.

## Export (File > Export Sprite Sheet)
- Layout: By rows (or Packed: the JSON holds every rect), Constraints: none, no padding.
- Output: JSON Data on, **Hash**, Meta: **Tags** on, **Slices** on, Layers off.
- **Trim off** (trimming drops empty frames and their durations).

## Where the files go
- `public/mascots/<name>.png` and `src/assets/mascots/<name>.json`.
- An entry in `MASCOT_ATLASES` (`src/domain/mascot-atlas.ts`): `"<sheet>": {{ atlas: "<name>", scale: 2 }}`; a winter
  version = `<name>-winter.png` / `.json` next to it.
- `npm test` parses every bundled atlas.
"""

if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else "art/mascot-template"
    os.makedirs(out, exist_ok=True)
    g = guides()
    g.save(os.path.join(out, "guides.png"))
    preview(g).save(os.path.join(out, "preview.png"))
    with open(os.path.join(out, "example.json"), "w", newline="\n") as f:
        json.dump(example(), f, indent=1)
        f.write("\n")
    with open(os.path.join(out, "README.md"), "w", newline="\n") as f:
        f.write(README)
    if os.path.exists(os.path.join(out, "atlas.json")):
        os.remove(os.path.join(out, "atlas.json"))
    assert g.size == (COLS * CELL, len(ANIMS) * CELL)
    print(f"{out}: {g.width}x{g.height} ({COLS}x{len(ANIMS)} cells of {CELL} px)")
