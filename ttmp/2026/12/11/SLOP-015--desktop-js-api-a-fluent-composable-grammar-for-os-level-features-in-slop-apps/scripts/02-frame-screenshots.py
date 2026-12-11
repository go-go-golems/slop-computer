#!/usr/bin/env python3
"""Frames report screenshots: each on a soft gradient background, with
rounded corners, a hairline border and a drop shadow. The screenshot itself
is unchanged inside the frame.

    python3 02-frame-screenshots.py <shots dir> <framed dir> [max width]
"""
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFilter

src, dst = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
max_w = int(sys.argv[3]) if len(sys.argv) > 3 else 1800
dst.mkdir(parents=True, exist_ok=True)

# (top-left colour, bottom-right colour, shadow alpha)
LIGHT = ((241, 236, 250), (250, 241, 230), 70)
DARK = ((22, 18, 44), (52, 30, 78), 150)


def gradient(w, h, a, b):
    """A diagonal gradient from a (top left) to b (bottom right): the mean
    of a vertical and a horizontal ramp."""
    down = Image.linear_gradient('L').resize((w, h))
    across = Image.linear_gradient('L').transpose(Image.Transpose.ROTATE_90).transpose(Image.Transpose.FLIP_LEFT_RIGHT).resize((w, h))
    ramp = Image.blend(down, across, 0.5)
    return Image.composite(Image.new('RGB', (w, h), b), Image.new('RGB', (w, h), a), ramp)


def frame(path, out):
    im = Image.open(path).convert('RGBA')
    w, h = im.size
    a, b, shadow_alpha = DARK if 'focus' in path.stem else LIGHT
    radius = 22
    pad = max(72, int(min(w, h) * 0.09))
    W, H = w + 2 * pad, h + 2 * pad
    canvas = gradient(W, H, a, b).convert('RGBA')

    shadow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle([pad, pad + 22, pad + w, pad + h + 22], radius, fill=(10, 5, 30, shadow_alpha))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(34)))

    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, w - 1, h - 1], radius, fill=255)
    canvas.paste(im, (pad, pad), mask)
    # the hairline on its own layer: drawing with alpha straight onto the
    # canvas would replace pixels instead of blending them
    line = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(line).rounded_rectangle([pad, pad, pad + w - 1, pad + h - 1], radius, outline=(20, 10, 40, 40), width=2)
    canvas.alpha_composite(line)

    if W > max_w:
        canvas = canvas.resize((max_w, round(H * max_w / W)), Image.LANCZOS)
    canvas.convert('RGB').save(out, optimize=True)


for p in sorted(src.glob('*.png')):
    frame(p, dst / p.name)
    print(f'- {p.name}')
