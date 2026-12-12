"""Draws Slop Desktop's icons as PNG files with only the standard library.

Run from desktop/: python3 -I scripts/make-icons.py

- resources/icons/trayTemplate.png, @2x: the tray icon while the server
  runs (a filled disc); macOS tints "Template" images for the menu bar.
- resources/icons/trayStoppedTemplate.png, @2x: a ring, for every other
  state.
- resources/icons/icon.png: the 1024 px app icon electron-builder turns
  into .icns.
"""
import math
import struct
import zlib


def png(path, w, h, pixel):
    rows = bytearray()
    for y in range(h):
        rows.append(0)
        for x in range(w):
            rows.extend(pixel(x + 0.5, y + 0.5))
    def chunk(kind, data):
        c = struct.pack(">I", len(data)) + kind + data
        return c + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
    data += chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)


def cover(d):
    """Alpha coverage for a signed distance d (negative inside), 1 px AA."""
    return max(0.0, min(1.0, 0.5 - d))


def disc(size, ring):
    c, r = size / 2, size * 0.36
    width = size * 0.11
    def pixel(x, y):
        d = math.hypot(x - c, y - c) - r
        if ring:
            d = abs(d + width / 2) - width / 2
        return (0, 0, 0, round(255 * cover(d * size / 16 if size < 32 else d)))
    return pixel


def app_icon(size):
    c = size / 2
    half, radius = size * 0.42, size * 0.18
    def pixel(x, y):
        qx, qy = abs(x - c) - (half - radius), abs(y - c) - (half - radius)
        box = math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - radius
        a = cover(box)
        dot = cover(math.hypot(x - c, y - c) - size * 0.2)
        ring = cover(abs(math.hypot(x - c, y - c) - size * 0.3) - size * 0.025)
        g = max(dot, ring)
        bg = (28, 30, 36)
        fg = (244, 242, 236)
        rgb = tuple(round(bg[i] * (1 - g) + fg[i] * g) for i in range(3))
        return (*rgb, round(255 * a))
    return pixel


for name, ring in (("trayTemplate", False), ("trayStoppedTemplate", True)):
    png(f"resources/icons/{name}.png", 16, 16, disc(16, ring))
    png(f"resources/icons/{name}@2x.png", 32, 32, disc(32, ring))
png("resources/icons/icon.png", 1024, 1024, app_icon(1024))
