"""The mascot's event companions (public/mascots/foe.png, festival.png), drawn pixel by pixel from code: original pixel
art made for this app (no game art). 48x48 frames left to right, facing left (they stand right of the mascot; the app
mirrors them). Frame counts must match EXTRAS in src/domain/mascot.ts.

    foe.png       the Dimensional Invasion: a rift wisp the mascot fights, 6 frames (hit on 3 and 4, with the mascot's strike)
    festival.png  the Shugo Festival: a paper-lantern critter that bounces next to the mascot, 6 frames
    snowman.png   winter: a snowman standing by the mascot while it sleeps, 4 frames (bob, scarf in the wind, a blink)
    snowball-fx.png  winter: the mascot's thrown snowball, 6 frames (0-1 spinning in flight, 2-5 the splat on the window's edge)
    snowcover.png    winter: snow drawn over the mascot as the player's snowballs hit it, 7 frames: 0 the legs, 1 + the body,
                     2 + the head (a snowman's face), 3 the same blinking, 4-6 the snow bursting off as it shakes it away

    python3 scripts/mascot-extras.py [OUT] [--preview]

Needs Pillow (a development tool: the app only ships the PNGs).
"""
import math, os, random, sys
from PIL import Image, ImageDraw

S = 48
OUT = next((a for a in sys.argv[1:] if not a.startswith("--")), os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public", "mascots"))
os.makedirs(OUT, exist_ok=True)
INK = "#16161f"

def blob(d, box, fill, outline=INK):
    d.ellipse(box, fill=fill, outline=outline)

def px(d, pts, col):
    for x, y in pts: d.point((x, y), fill=col)

# --- foe: a dark wisp with horns and glowing eyes, bobbing; flinches white when hit -------------------------------------
def foe(t):
    im = Image.new("RGBA", (S, S)); d = ImageDraw.Draw(im)
    hit = t in (3, 4)
    bob = (0, -1, -2, 0, 1, 0)[t] + (2 if hit else 0)
    x0 = 14 + (3 if hit else 0)
    body, dark, glow = ("#f4ecff", "#c9b6f0", "#ffffff") if t == 3 else ("#5b3a9e", "#3a2368", "#ffd84a")
    # tail of smoke under it
    for k in range(4):
        w = 9 - k * 2
        d.ellipse([x0 + 10 - w + (k + t) % 2, 36 + bob + k * 2, x0 + 10 + w + (k + t) % 2, 40 + bob + k * 2], fill=dark)
    blob(d, [x0, 14 + bob, x0 + 21, 38 + bob], body)
    d.chord([x0 + 1, 26 + bob, x0 + 20, 37 + bob], 0, 180, fill=dark)
    # horns
    d.polygon([(x0 + 3, 17 + bob), (x0 + 1, 8 + bob), (x0 + 7, 15 + bob)], fill=dark, outline=INK)
    d.polygon([(x0 + 18, 17 + bob), (x0 + 20, 8 + bob), (x0 + 14, 15 + bob)], fill=dark, outline=INK)
    # eyes, looking left at the mascot; squeezed when hit
    if hit: px(d, [(x0 + 4, 23 + bob), (x0 + 5, 24 + bob), (x0 + 4, 25 + bob), (x0 + 11, 23 + bob), (x0 + 10, 24 + bob), (x0 + 11, 25 + bob)], INK)
    else:
        d.rectangle([x0 + 3, 22 + bob, x0 + 5, 25 + bob], fill=glow); d.rectangle([x0 + 10, 22 + bob, x0 + 12, 25 + bob], fill=glow)
    d.line([x0 + 5, 30 + bob, x0 + 10, 30 + bob], fill=INK)
    # little claws reaching left
    d.polygon([(x0 + 1, 28 + bob), (x0 - 4 + (t % 2), 30 + bob), (x0 + 1, 32 + bob)], fill=dark, outline=INK)
    # sparkles of the rift around it
    r = random.Random(t)
    px(d, [(r.randrange(4, 44), r.randrange(4, 44)) for _ in range(5)], "#b38bff")
    return im

# --- festival: a round paper lantern with feet, a face and a tassel, bouncing among confetti ---------------------------
def festival(t):
    im = Image.new("RGBA", (S, S)); d = ImageDraw.Draw(im)
    jump = (0, -2, -5, -6, -4, -1)[t]
    squash = 2 if t == 0 else 0
    y0, y1 = 14 + jump + squash, 38 + jump
    # feet
    if jump < -1: d.ellipse([16, y1 - 1, 21, y1 + 3], fill="#7a4a2a", outline=INK); d.ellipse([27, y1 - 1, 32, y1 + 3], fill="#7a4a2a", outline=INK)
    else: d.ellipse([15, 39, 21, 43], fill="#7a4a2a", outline=INK); d.ellipse([27, 39, 33, 43], fill="#7a4a2a", outline=INK)
    # the lantern: body, ribs, caps
    d.ellipse([9, y0, 39, y1], fill="#e8483c", outline=INK)
    for k, yy in enumerate((y0 + 6, y0 + 12, y1 - 6)):
        d.arc([10, yy - 3, 38, yy + 3], 0, 180, fill="#b52f27")
    d.ellipse([13, y0 + 3, 20, y0 + 8], fill="#ff8a7a")  # shine
    d.rectangle([17, y0 - 3, 31, y0 + 1], fill="#2b2b36", outline=INK)
    d.rectangle([18, y1 - 1, 30, y1 + 1], fill="#2b2b36")
    d.line([24, y0 - 7, 24, y0 - 3], fill=INK); d.ellipse([22, y0 - 9, 26, y0 - 6], fill="#ffd84a", outline=INK)
    # tassel swinging
    sw = (0, 1, 2, 1, 0, -1)[t]
    d.line([35, y0 + 10, 38 + sw, y0 + 16], fill="#ffd84a"); d.line([38 + sw, y0 + 16, 38 + sw, y0 + 22], fill="#f0a020")
    # face, looking left; happy eyes at the top of the jump
    ey = y0 + 13
    if jump <= -5: px(d, [(15, ey + 1), (16, ey), (17, ey + 1), (24, ey + 1), (25, ey), (26, ey + 1)], INK)
    else: d.rectangle([15, ey, 16, ey + 2], fill=INK); d.rectangle([24, ey, 25, ey + 2], fill=INK)
    px(d, [(19, ey + 4), (20, ey + 5), (21, ey + 5), (22, ey + 4)], INK)
    px(d, [(13, ey + 3), (14, ey + 3), (27, ey + 3), (28, ey + 3)], "#ffb0a0")
    # confetti
    r = random.Random(100 + t)
    for _ in range(9):
        x, y = r.randrange(2, 46), r.randrange(0, 14)
        d.rectangle([x, y, x + 1, y], fill=r.choice(["#ffd84a", "#7ee081", "#86ccff", "#b38bff", "#ff6b6b"]))
    return im

# --- snowman: three snowballs, coal eyes, a carrot nose (pointing left, at the mascot), a scarf and twig arms ------------
def snowman(t):
    im = Image.new("RGBA", (S, S)); d = ImageDraw.Draw(im)
    b = (0, 0, 1, 0)[t]
    blob(d, [10, 26, 38, 46], "#f4f6fb"); d.chord([11, 27, 37, 45], 300, 60, fill="#c3cede")
    blob(d, [13, 15 + b, 35, 33], "#f4f6fb"); d.chord([14, 16 + b, 34, 32], 300, 60, fill="#c3cede")
    blob(d, [15, 4 + b, 33, 20 + b], "#f4f6fb")
    if t == 3: px(d, [(18, 10 + b), (19, 10 + b), (25, 10 + b), (26, 10 + b)], INK)  # a blink
    else: d.rectangle([18, 8 + b, 19, 10 + b], fill=INK); d.rectangle([25, 8 + b, 26, 10 + b], fill=INK)
    d.polygon([(22, 11 + b), (11, 14 + b), (22, 14 + b)], fill="#f08a24", outline=INK)  # carrot
    px(d, [(18, 16 + b), (20, 17 + b), (22, 17 + b), (24, 17 + b), (26, 16 + b)], INK)
    d.rectangle([14, 19 + b, 34, 22 + b], fill="#d23a3a", outline=INK)  # scarf
    sw = (0, 1, 2, 1)[t]
    d.polygon([(30, 21 + b), (35 + sw, 30 + b), (31 + sw, 31 + b), (28, 22 + b)], fill="#d23a3a", outline=INK)
    for y in (25, 30, 35): d.rectangle([23, y + b, 24, y + 1 + b], fill=INK)  # coal buttons
    d.line([14, 24 + b, 5, 18 + b], fill="#6b4a2a", width=2); d.line([8, 20 + b, 6, 16 + b], fill="#6b4a2a")
    d.line([34, 24 + b, 43, 19 + b - sw], fill="#6b4a2a", width=2)
    return im

# --- snowball: the ball spinning, then the splat flattened on the window's right edge (the app mirrors it for the left) --
def snowball_fx(t):
    im = Image.new("RGBA", (S, S)); d = ImageDraw.Draw(im)
    if t < 2:
        blob(d, [20, 20, 27, 27], "#f4f6fb"); px(d, [(22 + t * 3, 25 - t), (23 + t, 22 + t)], "#c3cede")
        return im
    k = t - 2  # 0..3: hits, spreads, slides down, fades
    r = random.Random(7)
    a = ("#f4f6fb", "#f4f6fb", "#e4eaf3", "#c3cede")[k]
    d.ellipse([41 - k * 2, 14 + k * 2, 50, 30 + k * 3], fill=a, outline=None if k == 3 else INK)
    for _ in range(4 + k * 2):
        x, y = r.randrange(30 - k * 3, 46), r.randrange(10, 34) + k * 2
        d.rectangle([x, y, x + (1 if k < 2 else 0), y + 1], fill=a)
    return im

# --- snowcover: snow over the mascot (its frame box, facing right), built up from the feet; then bursting off -----------
SNOW, SNOW_SHADE = "#f4f6fb", "#c3cede"
def snowcover(t):
    im = Image.new("RGBA", (S, S)); d = ImageDraw.Draw(im)
    if t >= 4:  # the burst: chunks flying out from the body, fewer each frame
        r = random.Random(40 + t)
        k = t - 4
        for _ in range(16 - k * 5):
            a, dist = r.uniform(0, 6.283), r.uniform(8, 14) + k * 6
            x, y = 24 + math.cos(a) * dist, 26 + math.sin(a) * dist * 0.8 + k * 2
            w = r.choice((1, 2, 2, 3)) - (1 if k == 2 else 0)
            d.ellipse([x, y, x + max(1, w), y + max(1, w)], fill=SNOW if r.random() < 0.7 else SNOW_SHADE)
        return im
    layers = min(3, t + 1)
    shade = lambda box: d.chord(box, 300, 60, fill=SNOW_SHADE)
    blob(d, [10, 31, 38, 50], SNOW); shade([11, 32, 37, 49])                      # the legs: a mound to the knees
    px(d, [(16, 36), (30, 38), (22, 41)], SNOW_SHADE)
    if layers >= 2:
        blob(d, [13, 20, 35, 40], SNOW); shade([14, 21, 34, 39])                  # the body
        for y in (26, 31, 36): d.rectangle([23, y, 24, y + 1], fill=INK)          # coal buttons
    if layers >= 3:
        blob(d, [12, 6, 36, 28], SNOW); shade([13, 7, 35, 27])                    # the head, the hat's tip poking out
        if t == 3: px(d, [(18, 15), (19, 15), (27, 15), (28, 15)], INK)
        else: d.rectangle([18, 13, 19, 15], fill=INK); d.rectangle([27, 13, 28, 15], fill=INK)
        d.polygon([(24, 17), (33, 19), (24, 20)], fill="#f08a24", outline=INK)       # carrot, pointing the way it faces
        px(d, [(19, 22), (21, 23), (23, 23), (25, 23), (27, 22)], INK)
    return im

for name, fn, n in (("foe", foe, 6), ("festival", festival, 6), ("snowman", snowman, 4), ("snowball-fx", snowball_fx, 6), ("snowcover", snowcover, 7)):
    frames = [fn(t) for t in range(n)]
    sheet = Image.new("RGBA", (S * len(frames), S))
    for k, f in enumerate(frames): sheet.paste(f, (k * S, 0), f)
    sheet.save(os.path.join(OUT, f"{name}.png"))
    if "--preview" in sys.argv:
        bg = Image.new("RGBA", sheet.size, (38, 42, 50, 255)); bg.alpha_composite(sheet)
        bg.resize((sheet.width * 4, S * 4), Image.NEAREST).save(os.path.join(OUT, f"{name}-4x.png"))
