"""Build the extension icons from the cat-on-a-lychee drawing (icons/logo.svg): a black cat for
light toolbars (icons/*.png) and a white cat for dark toolbars (icons/dark/*.png). The dark
drawing itself is kept too (icons/dark/logo.svg): the settings page shows the drawings as they
are, where they are large enough to see the detail.

The drawing is an SVG made of flat-coloured groups. The dark-toolbar variant is the same drawing
with the cat's body turned cream and the details that sit on the cat (eyes, whiskers, the small
lettering) turned black; the lychee and the big letters on it are left alone. A detail belongs to
the cat when most of its outline lies inside the cat's silhouette.

Both variants are drawn large by a headless Chrome/Edge (throwaway profile, transparent
background) and scaled down here with an area average. Standard library only:

    python -I tools/cat_icons.py [drawing.svg]
"""
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import zlib

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
SOURCE = os.path.join(ROOT, 'icons', 'logo.svg')
DARK_DRAWING = os.path.join(ROOT, 'icons', 'dark', 'logo.svg')
SIZES = (16, 32, 48, 128)
DRAWN = 768  # the browser draws at this size, then it is averaged down
CAT_GROUP, DETAIL_GROUP, STEM_GROUP = 'cat-base', 'lettering-and-details', 'stem-base'
CAT_DARK, STEM_DARK = '#FEF5E8', '#B08A6A'  # on a dark toolbar: cream cat, lighter stem
DETAIL_ON_CAT = '#060606'
BROWSERS = [
    r'C:\Program Files\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Google\Chrome\Application\chrome.exe',
    r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    r'C:\Program Files\Microsoft\Edge\Application\msedge.exe',
    shutil.which('google-chrome') or '',
    shutil.which('chromium') or '',
]


def fail(message):
    sys.exit(f'cat_icons: {message}')


# ---------- the drawing ----------

def subpaths(d):
    """Path data (absolute M, L, C, Z only) → list of closed polylines; curves are flattened."""
    tokens = re.findall(r'[MLCZ]|-?\d+(?:\.\d+)?', d)
    if re.sub(r'[MLCZ\s,.\d-]', '', d):
        fail('the drawing uses path commands this script does not read (only absolute M, L, C, Z)')
    out, current, i, command = [], [], 0, ''
    number = lambda: float(tokens[i])
    while i < len(tokens):
        if tokens[i] in 'MLCZ':
            command = tokens[i]
            i += 1
            if command == 'Z':
                if current:
                    out.append(current)
                current = []
            continue
        if command == 'M':
            if current:
                out.append(current)
            current = [(float(tokens[i]), float(tokens[i + 1]))]
            i += 2
            command = 'L'
        elif command == 'L':
            current.append((float(tokens[i]), float(tokens[i + 1])))
            i += 2
        elif command == 'C':
            (x0, y0), p = current[-1], [float(t) for t in tokens[i:i + 6]]
            for step in range(1, 9):
                t = step / 8
                a, b, c, e = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t * t, t ** 3
                current.append((a * x0 + b * p[0] + c * p[2] + e * p[4], a * y0 + b * p[1] + c * p[3] + e * p[5]))
            i += 6
        else:
            fail('unexpected number in path data')
    if current:
        out.append(current)
    return out


def inside(polygon, x, y):
    hit = False
    for (x1, y1), (x2, y2) in zip(polygon, polygon[1:] + polygon[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


def group(svg, name):
    found = re.search(rf'<g id="{re.escape(name)}"[^>]*>(.*?)</g>', svg, re.S)
    if not found:
        fail(f'the drawing has no group called {name}')
    return found


def dark_variant(svg):
    """The same drawing for a dark toolbar. Returns (svg text, details recoloured, details in all)."""
    cat = group(svg, CAT_GROUP)
    silhouette = [polygon for d in re.findall(r'\bd="([^"]+)"', cat.group(1)) for polygon in subpaths(d)]
    # holes in the cat are part of its silhouette here: take the outer outlines only
    outer = [p for p in silhouette if not any(q is not p and all(inside(q, x, y) for x, y in p[::4]) for q in silhouette)]

    def on_cat(d):
        points = [point for polygon in subpaths(d) for point in polygon]
        return sum(any(inside(p, x, y) for p in outer) for x, y in points) > len(points) / 2

    details = group(svg, DETAIL_GROUP)
    counts = [0, 0]

    def recolour(match):
        counts[1] += 1
        if not on_cat(re.search(r'\bd="([^"]+)"', match.group(0)).group(1)):
            return match.group(0)
        counts[0] += 1
        return re.sub(r'fill="[^"]+"', f'fill="{DETAIL_ON_CAT}"', match.group(0), count=1)

    new_details = re.sub(r'<path\b[^>]*>', recolour, details.group(1))
    new_cat = re.sub(r'fill="[^"]+"', f'fill="{CAT_DARK}"', cat.group(1))
    stem = group(svg, STEM_GROUP)
    new_stem = re.sub(r'fill="[^"]+"', f'fill="{STEM_DARK}"', stem.group(1))
    out = svg
    for old, new in ((details.group(1), new_details), (cat.group(1), new_cat), (stem.group(1), new_stem)):
        out = out.replace(old, new, 1)
    return out, counts[0], counts[1]


# ---------- drawing and scaling ----------

def draw(browser, svg, folder, name):
    """Have the browser draw the SVG at DRAWN×DRAWN on a transparent background → rows of RGBA bytes."""
    page, out, profile = os.path.join(folder, f'{name}.html'), os.path.join(folder, f'{name}.png'), os.path.join(folder, f'profile-{name}')
    with open(os.path.join(folder, f'{name}.svg'), 'w', encoding='utf-8') as f:
        f.write(svg)
    with open(page, 'w', encoding='utf-8') as f:
        f.write(f'<!doctype html><html><body style="margin:0;background:transparent;overflow:hidden"><img src="{name}.svg" width="{DRAWN}" height="{DRAWN}" style="display:block"></body></html>')
    subprocess.run(
        [browser, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--force-device-scale-factor=1',
         '--default-background-color=00000000', f'--user-data-dir={profile}', f'--window-size={DRAWN},{DRAWN}', '--virtual-time-budget=5000',
         f'--screenshot={out}', 'file:///' + page.replace(os.sep, '/')],
        check=False, timeout=120, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if not os.path.exists(out):
        fail('the browser did not produce a picture')
    width, height, rows = read_png(out)
    if (width, height) != (DRAWN, DRAWN):
        fail(f'the browser drew {width}×{height}, expected {DRAWN}×{DRAWN}')
    if all(row[3::4] == bytes([255]) * width for row in rows):
        fail('the browser drew an opaque background; the icons need a transparent one')
    return rows


def read_png(path):
    data = open(path, 'rb').read()
    position, packed, head = 8, b'', None
    while position < len(data):
        length, kind = struct.unpack('>I4s', data[position:position + 8])
        body = data[position + 8:position + 8 + length]
        if kind == b'IHDR':
            head = struct.unpack('>IIBBBBB', body)
        elif kind == b'IDAT':
            packed += body
        position += 12 + length
    width, height, depth, colour, _, _, interlace = head
    if (depth, colour, interlace) != (8, 6, 0):
        fail(f'{os.path.basename(path)} is not a plain 8-bit RGBA PNG')
    raw, stride, rows, previous = zlib.decompress(packed), width * 4, [], bytearray(width * 4)
    for y in range(height):
        kind = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - 4] if i >= 4 else 0
            b = previous[i]
            c = previous[i - 4] if i >= 4 else 0
            if kind == 1:
                line[i] = (line[i] + a) & 255
            elif kind == 2:
                line[i] = (line[i] + b) & 255
            elif kind == 3:
                line[i] = (line[i] + ((a + b) >> 1)) & 255
            elif kind == 4:
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        previous = line
    return width, height, rows


def write_png(path, size, rows):
    def chunk(kind, body):
        return struct.pack('>I', len(body)) + kind + body + struct.pack('>I', zlib.crc32(kind + body) & 0xFFFFFFFF)
    raw = b''.join(b'\x00' + bytes(row) for row in rows)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def scale(rows, size):
    """Area average with premultiplied alpha; DRAWN is a multiple of every icon size."""
    step = DRAWN // size
    out = []
    for y in range(size):
        line = bytearray()
        for x in range(size):
            r = g = b = alpha = 0
            for row in rows[y * step:(y + 1) * step]:
                cell = row[x * step * 4:(x + 1) * step * 4]
                for i in range(0, len(cell), 4):
                    a = cell[i + 3]
                    r += cell[i] * a
                    g += cell[i + 1] * a
                    b += cell[i + 2] * a
                    alpha += a
            line += bytes((round(r / alpha), round(g / alpha), round(b / alpha), round(alpha / (step * step)))) if alpha else b'\x00\x00\x00\x00'
        out.append(line)
    return out


def main():
    source = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else SOURCE
    if not os.path.exists(source):
        fail(f'no drawing at {source}')
    if any(DRAWN % size for size in SIZES):
        fail('DRAWN must be a multiple of every icon size')
    browser = next((b for b in BROWSERS if b and os.path.exists(b)), None)
    if not browser:
        fail('needs Chrome, Chromium or Edge to draw the SVG')
    svg = open(source, encoding='utf-8').read()
    dark, recoloured, details = dark_variant(svg)
    print(f'dark variant: {recoloured} of {details} details sit on the cat and turn black')
    os.makedirs(os.path.dirname(DARK_DRAWING), exist_ok=True)
    with open(DARK_DRAWING, 'w', encoding='utf-8', newline='\n') as f:
        f.write(dark)
    print(f'dark drawing → {os.path.relpath(DARK_DRAWING, ROOT)}')
    with tempfile.TemporaryDirectory(prefix='litchi-icons-') as folder:
        for name, text, target in (('light', svg, os.path.join(ROOT, 'icons')), ('dark', dark, os.path.join(ROOT, 'icons', 'dark'))):
            rows = draw(browser, text, folder, name)
            os.makedirs(target, exist_ok=True)
            for size in SIZES:
                write_png(os.path.join(target, f'{size}.png'), size, scale(rows, size))
            print(f'{name}: {", ".join(f"{size}.png" for size in SIZES)} → {os.path.relpath(target, ROOT)}')


if __name__ == '__main__':
    main()
