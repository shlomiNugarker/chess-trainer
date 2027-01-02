"""Shared helpers for the browser QA scripts (see scripts/qa/README.md)."""
import argparse, hashlib, json, pathlib, subprocess, sys, time

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = pathlib.Path(__file__).resolve().parent / 'out'
SHOTS = OUT / 'shots'
_CHESSCOM_CACHE = OUT / 'chesscom-cache'  # Chess.com's answers, for the days it refuses the checks (_chesscom)
LIVE = 'https://chess.shlomi.dev'

# A first visit to Learn asks which openings you play (src/OpeningPicker.tsx). The checks start every browser as if that
# was answered with "Show all", so they see the app as before; pass first_visit=True to new_context/new_page to meet it.
from playwright.sync_api import Browser
_CHOSEN = "try { localStorage.getItem('chess-trainer:openings-chosen') || localStorage.setItem('chess-trainer:openings-chosen', 'true'); } catch {}"
_new_context, _new_page = Browser.new_context, Browser.new_page


# Chess.com's API turns away a headless Chromium (Cloudflare: no CORS header, so the app sees a network error), but not
# a plain HTTP client: the checks fetch it from Python and hand the answer to the page, so the review sections run with
# the real API. A check that mocks Chess.com itself routes it later, and a later route wins.
_REFUSED = []  # Chess.com turned a request away four times: from then on, what is kept is used after one try
def _chesscom(route):
    import urllib.request, urllib.error
    req = route.request
    kept = _CHESSCOM_CACHE / (hashlib.sha1(req.url.encode()).hexdigest() + '.json')
    for attempt in range(4):  # Chess.com turns away 1 request in ~25 of a burst (403); the app's own retry is in check-review
        try:
            with urllib.request.urlopen(urllib.request.Request(req.url, headers={'User-Agent': 'Mozilla/5.0 (chess-trainer QA)'}), timeout=30) as res:
                status, body, ctype = res.status, res.read(), res.headers.get('content-type', 'application/json')
        except urllib.error.HTTPError as e:
            status, body, ctype = e.code, e.read(), e.headers.get('content-type', 'application/json')
        except Exception as e:
            print(f'  (chess.com not reached from the checks: {e}: {req.url})', flush=True)  # the page logs ERR_FAILED
            return route.abort()
        if status not in (403, 429) or (_REFUSED and kept.exists()): break
        time.sleep(1 + attempt)
    else:
        _REFUSED.append(req.url)
    # every answer is kept (scripts/qa/out is not in git: the games hold a username), and a refusal is answered from it,
    # so a day when Chess.com turns the checks away does not stop the review sections
    if status == 200:
        _CHESSCOM_CACHE.mkdir(parents=True, exist_ok=True)
        kept.write_text(json.dumps({'url': req.url, 'type': ctype, 'body': body.decode('utf-8', 'replace'), 'at': time.time()}), encoding='utf-8')
    elif status in (403, 429) and kept.exists():
        c = json.loads(kept.read_text(encoding='utf-8'))
        print(f'  (chess.com {status}, answered from the cache of {time.strftime("%d.%m.%Y", time.localtime(c["at"]))}: {req.url})', flush=True)
        status, body, ctype = 200, c['body'].encode('utf-8'), c['type']
    if status >= 400 and status != 404: print(f'  (chess.com {status}: {req.method} {req.url})', flush=True)
    route.fulfill(status=status, body=body, headers={'content-type': ctype, 'access-control-allow-origin': '*'})


def _missing_month(m):
    """A month on a player's Chess.com list that answers 404 (hikaru's 2026/01, 13 Dec 2026): the app skips it, and
    the browser still logs the failed request."""
    import re
    return 'status of 404' in m.text and bool(re.search(r'api\.chess\.com/pub/player/[^/]+/games/\d{4}/\d{2}$', (m.location or {}).get('url', '')))


def _context(self, *a, first_visit=False, **k):
    ctx = _new_context(self, *a, **k)
    if not first_visit: ctx.add_init_script(_CHOSEN)
    ctx.route('https://api.chess.com/**', _chesscom)
    return ctx


def _page(self, *a, first_visit=False, **k):
    pg = _new_page(self, *a, **k)
    if not first_visit: pg.add_init_script(_CHOSEN)
    pg.route('https://api.chess.com/**', _chesscom)
    return pg


Browser.new_context, Browser.new_page = _context, _page


# Learn: the opening and the line are chosen from two buttons, each opening a list (src/LearnSheets.tsx)
def close_sheet(pg):
    if pg.locator('.pick-sheet').count(): pg.keyboard.press('Escape'); pg.wait_for_timeout(250)


def open_opening(pg, rep_id):
    """Studies this repertoire in Learn (from its row in the opening list)."""
    close_sheet(pg); pg.click('.opening-btn'); pg.click(f'.pick-sheet .sheet-row[data-rep="{rep_id}"]'); pg.wait_for_timeout(250)


def pgn_tools(pg):
    """Opens the opening list with "Import and export" unfolded (.import-link, .export-pgn, .export-all)."""
    if not pg.locator('.pick-sheet').count(): pg.click('.opening-btn')
    if not pg.locator('.pick-sheet .pgn-tools[open]').count(): pg.click('.pick-sheet .pgn-tools summary')


def shown_openings(pg):
    """How many openings the opening list offers (the ones not hidden)."""
    close_sheet(pg); pg.click('.opening-btn'); n = pg.locator('.pick-sheet .sheet-row[data-rep]').count(); close_sheet(pg)
    return n


def manage_openings(pg):
    """Opens "which openings to show"; its checkboxes are .manage-row[data-rep=<id>] input."""
    if pg.locator('.pick-sheet .manage-row').count(): return
    close_sheet(pg); pg.click('.opening-btn'); pg.click('.pick-sheet .manage-chip'); pg.wait_for_timeout(200)


def line_names(pg):
    """The names in the line list of the opening studied."""
    close_sheet(pg); pg.click('.line-btn'); names = pg.locator('.pick-sheet .sheet-row-name').all_inner_texts(); close_sheet(pg)
    return names


def pick_line(pg, i):
    close_sheet(pg); pg.click('.line-btn'); pg.locator('.pick-sheet .sheet-row').nth(i).click(); pg.wait_for_timeout(200)


def current_line(pg):
    """The index of the line studied (the line button shows "3/8")."""
    return int(pg.inner_text('.line-btn .picker-btn-meta').split('/')[0]) - 1


def args(description, extra=None):
    p = argparse.ArgumentParser(description=description)
    p.add_argument('--url', default='http://localhost:4173', help='app to test (default: local vite preview)')
    p.add_argument('--only', default='', help='comma-separated subset (repertoire ids or section names)')
    if extra: extra(p)
    a = p.parse_args()
    a.only = [x for x in a.only.split(',') if x]
    SHOTS.mkdir(parents=True, exist_ok=True)
    return a


def lines():
    """Repertoire lines as UCI (regenerated from src/repertoire.ts on every run)."""
    raw = subprocess.run(['node', '--experimental-strip-types', str(ROOT / 'scripts/qa/dump-lines.ts')],
                         cwd=ROOT, capture_output=True, text=True, encoding='utf-8', check=True).stdout
    (OUT / 'lines.json').write_text(raw, encoding='utf-8')
    return json.loads(raw)


def puzzles_by_board():
    """The current puzzle set (the newest public/puzzles-vN.json), keyed by the board the solver sees."""
    files = sorted((ROOT / 'public').glob('puzzles-v*.json'), key=lambda f: int(f.stem.split('-v')[1]))
    raw = subprocess.run(['node', '--experimental-strip-types', str(ROOT / 'scripts/qa/dump-puzzles.ts'), str(files[-1])],
                         cwd=ROOT, capture_output=True, text=True, encoding='utf-8', check=True).stdout
    return json.loads(raw)


class Report:
    """Collects checks and page errors; `done()` prints a summary and exits non-zero on any failure."""

    def __init__(self, name):
        self.name, self.fails, self.passed, self.errors, self.log = name, [], 0, [], []

    def note(self, *a):
        s = ' '.join(str(x) for x in a)
        self.log.append(s)
        print(s, flush=True)

    def check(self, ok, label, detail=''):
        if ok:
            self.passed += 1
            self.note('  ok  ', label, detail)
        else:
            self.fails.append(f'{label} {detail}'.strip())
            self.note('  FAIL', label, detail)
        return ok

    def watch(self, page, tag):
        # the browser's harmless note that a resize was handled a frame later (WebKit reports it as an error; the app
        # ignores it too: errorLog.ts NOISE)
        page.on('pageerror', lambda e: str(e).startswith('ResizeObserver loop') or self.errors.append(f'[{tag}] pageerror: {e}'))
        # and the browser's note that the board's library tried to cancel a touch which was a scroll by then
        page.on('console', lambda m: m.type == 'error' and not _missing_month(m) and 'cancel a touchend event' not in m.text and self.errors.append(f'[{tag}] console: {m.text[:300]}'))

    def shot(self, page, name):
        try:
            page.screenshot(path=str(SHOTS / f'{name}.png'))
        except Exception:
            pass

    def done(self):
        for e in self.errors: self.fails.append(e)
        (OUT / f'{self.name}.json').write_text(json.dumps({'passed': self.passed, 'fails': self.fails, 'log': self.log},
                                                          ensure_ascii=False, indent=1), encoding='utf-8')
        print(f'\n{self.name}: {self.passed} passed, {len(self.fails)} failed ({len(self.errors)} page errors)')
        for f in self.fails[:30]: print('  -', f[:250])
        sys.exit(1 if self.fails else 0)


def hscroll(page):
    return page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')


def wait_until(fn, timeout=30, step=0.25):
    t = time.time()
    while time.time() - t < timeout:
        if fn(): return True
        time.sleep(step)
    return False


def confirm_change(pg):
    """A change of mode / opening / color in a game under way (6 moves or more) asks first: start the new game."""
    time.sleep(0.2)
    if pg.locator('.trainer .change-confirm').is_visible(): pg.click('.trainer .change-confirm button.primary'); time.sleep(0.3)


def play_setting(pg, i, v):
    """In the open settings: 0 the mode (two buttons, 'train' or 'play'), then the selects: 1 the opening or the color."""
    if i == 0: pg.click(f'.trainer .mode-switch [data-mode={v}]')
    else: pg.locator('.trainer .controls select').nth(i - 1).select_option(v)
    confirm_change(pg)


def play_mode(pg):
    """The mode chosen in Play's settings (also while they are closed): 'train' or 'play'."""
    return pg.locator('.trainer .mode-switch [aria-pressed=true]').get_attribute('data-mode')


def play_settings(pg, *pairs):
    """Play's settings open in a window (a bottom sheet on a phone): open it, choose (index, value), close it."""
    pg.click('.trainer .settings-toggle'); pg.wait_for_selector('.trainer .controls.open', timeout=10000)
    for i, v in pairs: play_setting(pg, i, v)
    pg.click('.trainer .sheet-done'); time.sleep(0.3)
