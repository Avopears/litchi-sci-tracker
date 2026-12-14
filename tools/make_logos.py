"""Turn the publishers' official logo files into src/ui/logos.js.

The source files are not kept in this repository. Download them from Wikimedia Commons
(https://commons.wikimedia.org/wiki/File:<name>) into an empty folder, then run:

    python -I tools/make_logos.py <that folder>

All five are marked "public domain" on Commons (plain text or simple shapes, below the
threshold of originality) and "trademarked": the marks belong to their publishers and are
used here only to show which publisher a card is about.

What this script does to each file:
  - refuses anything that could run code or load something from elsewhere;
  - drops the XML declaration, comments, metadata, editor attributes and ids;
  - folds simple <style> rules (.a{fill:#000}) into the elements, so that several logos on
    one page cannot restyle each other;
  - writes near-black colours as var(--logo-ink, <colour>): the page keeps the original
    colour on a light background and sets --logo-ink on a dark one. Brand colours stay.
Standard library only.
"""
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'src', 'ui', 'logos.js')

# provider id -> (file on Wikimedia Commons, viewBox override or None)
LOGOS = {
    'wiley': ('Wiley_logo.svg', None),
    'mdpi': ('MDPI-logo-black.svg', None),
    'elsevier': ('Elsevier_wordmark.svg', None),
    # the emblem and the letters end at y = 18; below that is the tagline, unreadable at this size
    'ieee': ('IEEE_logo.svg', '0 0 61.61 18.2'),
    'springer': ('Springer_Nature_Logo.svg', None),
}

UNSAFE = (r'<script', r'\son[a-z]+\s*=', r'javascript:', r'<foreignObject', r'<image', r'<use', r'<iframe', r'<a[\s>]',
          r'href\s*=\s*["\'](?!#)', r'@import', r'url\(\s*["\']?(?!#)', r'<!ENTITY')
ALLOWED_TAGS = {'svg', 'g', 'path', 'polygon', 'rect', 'circle', 'ellipse', 'line', 'polyline'}
KEEP_ROOT_STYLE = ('fill-rule', 'clip-rule', 'stroke-linejoin', 'stroke-miterlimit')
HEX = r'#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?'


def is_dark(colour):
    h = colour.lstrip('#')
    if len(h) == 3:
        h = ''.join(c * 2 for c in h)
    channels = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.05


def ink(colour):
    return f'var(--logo-ink,{colour})' if is_dark(colour) else colour


def declarations(text):
    return [(k.strip(), v.strip()) for k, v in (d.split(':', 1) for d in text.split(';') if ':' in d)]


def clean(name, svg, viewbox):
    for pattern in UNSAFE:
        if re.search(pattern, svg, re.I):
            sys.exit(f'{name}: refusing, the file contains {pattern}')

    # simple class rules -> per-element style
    rules = {}
    for block in re.findall(r'<style[^>]*>(.*?)</style>', svg, re.S):
        for cls, body in re.findall(r'\.([\w-]+)\s*\{([^}]*)\}', block):
            rules[cls] = body
    svg = re.sub(r'<\?xml.*?\?>|<!--.*?-->|<!DOCTYPE[^>]*>|<metadata.*?</metadata>|<title.*?</title>|<desc.*?</desc>|<style.*?</style>', '', svg, flags=re.S)

    tags = set(re.findall(r'<([a-zA-Z][\w:-]*)', svg))
    if tags - ALLOWED_TAGS:
        sys.exit(f'{name}: unexpected elements {sorted(tags - ALLOWED_TAGS)}')

    root = re.search(r'<svg\b[^>]*>', svg, re.S)
    box = viewbox or re.search(r'viewBox\s*=\s*"([^"]+)"', root.group(0)).group(1)
    root_style = re.search(r'\sstyle\s*=\s*"([^"]*)"', root.group(0))
    wrapper = [f'{k}:{v}' for k, v in declarations(root_style.group(1) if root_style else '') if k in KEEP_ROOT_STYLE]
    wrapper.append('fill:var(--logo-ink,#000)')  # shapes without a colour of their own are black
    inner = svg[root.end():svg.rindex('</svg>')]

    def element(match):
        tag, attrs = match.group(1), match.group(2)
        closing = '/' if attrs.rstrip().endswith('/') else ''
        found = dict(re.findall(r'([\w:-]+)\s*=\s*"([^"]*)"', attrs))
        style = []
        for cls in found.pop('class', '').split():
            style += declarations(rules.get(cls, ''))
        style += declarations(found.pop('style', ''))
        for key in ('fill', 'stroke'):
            if key in found:
                style.append((key, found.pop(key)))
        style = [(k, ink(v) if re.fullmatch(HEX, v) else v) for k, v in style if k != 'enable-background']
        # a black fill is what the wrapper already gives
        style = [(k, v) for k, v in style if not (k == 'fill' and v in ('var(--logo-ink,#000)', 'var(--logo-ink,#000000)'))]
        for key in [k for k in found if k == 'id' or k == 'version' or ':' in k or k in ('x', 'y') and tag == 'svg']:
            del found[key]
        if style:
            found['style'] = ';'.join(f'{k}:{v}' for k, v in style)
        text = ''.join(f' {k}="{re.sub(chr(92) + "s+", " ", v).strip()}"' for k, v in found.items())
        return f'<{tag}{text}{closing}>'

    inner = re.sub(r'<([a-zA-Z][\w:-]*)((?:\s[^>]*)?)>', element, inner)
    inner = re.sub(r'>\s+<', '><', inner).strip()
    out = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{box}"><g style="{";".join(wrapper)}">{inner}</g></svg>'
    if "'" in out or '\\' in out or '\n' in out:
        out = re.sub(r'\s*\n\s*', ' ', out)
        if "'" in out or '\\' in out:
            sys.exit(f'{name}: a quote or backslash would break the generated file')
    return out


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    lines = [
        '// 各出版社的官方标志。这个文件是 tools/make_logos.py 生成的，不要手改。',
        '// 原始文件来自 Wikimedia Commons（那里标注为公有领域、受商标保护）。商标归各出版社所有，',
        '// 这里只用来标明一张卡片是哪家出版社的，不代表它们认可或参与了这个项目。',
        'export const LOGOS = {',
    ]
    for key, (filename, viewbox) in LOGOS.items():
        with open(os.path.join(sys.argv[1], filename), encoding='utf-8') as f:
            text = clean(filename, f.read(), viewbox)
        lines.append(f"  // {filename}")
        lines.append(f"  {key}: '{text}',")
        print(f'{key}: {len(text)} bytes')
    lines.append('};')
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')


if __name__ == '__main__':
    main()
