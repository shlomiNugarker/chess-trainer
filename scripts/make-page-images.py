"""The pictures a link to the pages about openings shows (Facebook, WhatsApp, X): public/og/<page>-v1.png, 1200x630.

Each is the page's own heading and its first board (the list page has the Italian's), read from the built pages:

    node --experimental-strip-types scripts/build-pages.ts
    python scripts/make-page-images.py

A changed picture needs a new number in its name (imageOf in build-pages.ts): the networks keep the old one.
"""
import base64, pathlib, re, tempfile
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
PAGES = ROOT / 'dist/openings'
OUT = ROOT / 'public/og'
FONT = ROOT / 'node_modules/@fontsource/heebo/files'
APP = '\u05de\u05d0\u05de\u05df \u05e9\u05d7\u05de\u05d8'  # "Chess Trainer"


def part(html, pattern):
    return re.search(pattern, html, re.S).group(0)


def face(weight):
    data = base64.b64encode((FONT / f'heebo-hebrew-{weight}-normal.woff2').read_bytes()).decode()
    return f"@font-face{{font-family:Heebo;font-weight:{weight};src:url(data:font/woff2;base64,{data})}}"


logo = base64.b64encode((ROOT / 'public/favicon.svg').read_bytes()).decode()
sources = {'openings': PAGES / 'index.html', **{d.name: d / 'index.html' for d in sorted(PAGES.iterdir()) if d.is_dir()}}
OUT.mkdir(exist_ok=True)
with sync_playwright() as pw:
    b = pw.chromium.launch()
    page = b.new_page(viewport={'width': 1200, 'height': 630}, device_scale_factor=1)
    for name, path in sources.items():
        html = path.read_text(encoding='utf-8')
        boards = html if name != 'openings' else sources['italian-game'].read_text(encoding='utf-8')
        h1 = re.search(r'<h1>(.*?)</h1>', html, re.S).group(1)
        h1 = re.sub(r'\S+-\S+', r'<span style="white-space:nowrap">\g<0></span>', h1)
        doc = f"""<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>
{face(500)}{face(800)}
* {{ margin: 0; box-sizing: border-box; }}
body {{ width: 1200px; height: 630px; background: #16181d; color: #e8eaed; font-family: Heebo, sans-serif;
       display: flex; align-items: center; gap: 56px; padding: 0 64px; }}
.text {{ flex: 1; display: flex; flex-direction: column; gap: 28px; }}
h1 {{ font-size: 78px; font-weight: 800; line-height: 1.1; }}
.app {{ display: flex; align-items: center; gap: 18px; font-size: 38px; font-weight: 500; color: #5fb36b; }}
.app img {{ width: 72px; height: 72px; }}
.pieces {{ position: absolute; }}
.board {{ width: 502px; height: 502px; border-radius: 14px; }}
.board text {{ font: 700 11px Arial, sans-serif; direction: ltr; }} .board .d {{ fill: #fff; }} .board .l {{ fill: #4d6b33; }}
</style></head><body>{part(boards, r'<svg[^>]*class="pieces".*?</svg>')}
<div class="text"><h1>{h1}</h1><div class="app"><img src="data:image/svg+xml;base64,{logo}">{APP}</div></div>
{part(boards, r'<svg class="board".*?</svg>')}</body></html>"""
        with tempfile.NamedTemporaryFile('w', suffix='.html', delete=False, encoding='utf-8') as f:
            f.write(doc)
        page.goto(pathlib.Path(f.name).as_uri())
        page.evaluate('document.fonts.ready')
        out = OUT / f'{name}-v1.png'
        page.screenshot(path=str(out))
        pathlib.Path(f.name).unlink()
        print(f'{out.relative_to(ROOT)}: {out.stat().st_size // 1024} KB')
    b.close()
