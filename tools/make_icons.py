"""Draw the Litchi icon (a red lychee with a leaf) into icons/*.png.

Standard library only:  python tools/make_icons.py
"""
import math
import os
import struct
import zlib

SIZES = (16, 32, 48, 128)
SAMPLES = 4  # supersampling per axis, for smooth edges

SKIN = (200, 30, 80)
SKIN_DARK = (150, 16, 58)
HIGHLIGHT = (255, 150, 180)
LEAF = (56, 142, 60)
STEM = (93, 64, 55)


def mix(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def colour_at(x, y):
    """Colour and coverage of the unit-square point (x, y); y grows downwards."""
    # leaf: a rotated ellipse at the top right
    lx, ly = x - 0.68, y - 0.17
    c, s = math.cos(-0.6), math.sin(-0.6)
    u, v = lx * c - ly * s, lx * s + ly * c
    if (u / 0.20) ** 2 + (v / 0.085) ** 2 <= 1:
        return mix(LEAF, (30, 100, 40), min(1, abs(v) / 0.085)), 1
    # stem
    if abs(x - 0.5) <= 0.03 and 0.08 <= y <= 0.24:
        return STEM, 1
    # fruit
    dx, dy = x - 0.5, y - 0.58
    r = math.hypot(dx, dy)
    if r <= 0.38:
        shade = max(0.0, min(1.0, (dx + dy) / 0.6 + 0.35))
        base = mix(SKIN, SKIN_DARK, shade)
        # the bumpy skin: a soft dotted pattern
        bump = (math.sin(x * 46) * math.sin(y * 46) + 1) / 2
        base = mix(base, SKIN_DARK, 0.28 * bump)
        glow = max(0.0, 1 - math.hypot(dx + 0.14, dy + 0.15) / 0.17)
        return mix(base, HIGHLIGHT, 0.55 * glow), 1
    return (0, 0, 0), 0


def render(size):
    rows = []
    for py in range(size):
        row = bytearray([0])  # PNG filter type: none
        for px in range(size):
            total = [0.0, 0.0, 0.0]
            cover = 0.0
            for sy in range(SAMPLES):
                for sx in range(SAMPLES):
                    rgb, alpha = colour_at((px + (sx + 0.5) / SAMPLES) / size, (py + (sy + 0.5) / SAMPLES) / size)
                    cover += alpha
                    for i in range(3):
                        total[i] += rgb[i] * alpha
            if cover:
                row += bytes(int(round(total[i] / cover)) for i in range(3))
            else:
                row += b"\0\0\0"
            row.append(int(round(255 * cover / SAMPLES**2)))
        rows.append(bytes(row))
    return b"".join(rows)


def chunk(kind, data):
    body = kind + data
    return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body))


def png(size):
    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)  # 8-bit RGBA
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(render(size), 9)) + chunk(b"IEND", b"")


def main():
    out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "icons")
    os.makedirs(out, exist_ok=True)
    for size in SIZES:
        path = os.path.join(out, f"{size}.png")
        with open(path, "wb") as handle:
            handle.write(png(size))
        print(path)


if __name__ == "__main__":
    main()
