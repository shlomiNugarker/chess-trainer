"""QA: the app never freezes while moving around — the main thread's long tasks after each tap stay small: switching
tabs, opening a game for review and going back to the list, stepping through it (a phone-sized page; ~4 min).

    python scripts/qa/perf.py [--url URL] [--chesscom USER]

The limits are for this computer's full speed (a phone is ~4x slower): well under them today, so a change that
does slow work on a tap again (parsing every game, rebuilding the opening books) fails here.
"""
import os, sys, time
from playwright.sync_api import sync_playwright
from common import Report, args

a = args('No freezes QA', lambda p: p.add_argument('--chesscom', default=os.environ.get('CHESSCOM_USER', ''), help='Chess.com username (or CHESSCOM_USER)'))
if not a.chesscom:
    sys.exit('Set the Chess.com username: --chesscom USER, or the CHESSCOM_USER environment variable.')
r = Report('perf')
# every task over 50ms after the tap, as the browser reports them
LONG_TASKS = "window.__lt = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });"


def wait_until(fn, timeout, step=0.5):
    end = time.time() + timeout
    while time.time() < end:
        if fn(): return True
        time.sleep(step)
    return False


def blocked(pg, fn, settle=1.2):
    """The main thread's long tasks (ms) from a tap until the page settles."""
    pg.evaluate('window.__lt = []')
    fn()
    time.sleep(settle)
    return pg.evaluate('window.__lt')


def under(pg, label, fn, limit, settle=1.2):
    lt = blocked(pg, fn, settle)
    r.check(sum(lt) <= limit, f'{label}: the page is busy at most {limit}ms', f'{sum(lt)}ms {lt[:6]}')


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    ctx.add_init_script(LONG_TASKS)
    pg = ctx.new_page(); r.watch(pg, 'perf')
    pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
    time.sleep(2)
    # switching tabs (the first time each one is opened, then again)
    for tab in ['play', 'drill', 'review', 'learn']:
        under(pg, f'tab {tab}, first time', lambda: pg.click(f'[data-tab={tab}]'), 350)
    for tab in ['play', 'drill', 'review', 'learn']:
        under(pg, f'tab {tab}, again', lambda: pg.click(f'[data-tab={tab}]'), 200)

    # the games: the list's cards are computed without freezing it (the branches card walks the games in slices)
    pg.click('[data-tab=review]')
    pg.fill('.review input', a.chesscom); pg.click('.review .search button.primary')
    pg.wait_for_selector('.recent-game', timeout=180000)
    lt = blocked(pg, lambda: wait_until(lambda: pg.locator('.review .tile-value').count() > 0 and not pg.locator('.branches-card[aria-busy]').count(), 120), 0.5)
    r.check(max(lt, default=0) <= 300, 'the games’ cards are computed without one long freeze', f'longest {max(lt, default=0)}ms of {len(lt)}')
    pg.evaluate('window.scrollTo(0, 400)'); time.sleep(0.3)
    y = pg.evaluate('scrollY')

    # a game: the first open analyzes it; then back and forth with its review stored
    pg.locator('.recent-game').nth(0).click(); pg.wait_for_selector('.game-review')
    r.check(wait_until(lambda: not pg.locator('.review-progress').count(), 300, 1), 'the game is analyzed')
    time.sleep(1)
    for i in range(3):
        under(pg, f'next move {i + 1}', lambda: pg.locator('.game-review .stepper button.primary').click(), 120, 0.6)
    under(pg, 'back to the games', lambda: pg.click('.game-review-head > button'), 150)
    r.check(abs(pg.evaluate('scrollY') - y) <= 2, 'back to the games: the list is where it was left', f'{y} -> {pg.evaluate("scrollY")}')
    under(pg, 'open a reviewed game', lambda: (pg.locator('.recent-game').nth(0).click(), pg.wait_for_selector('.game-review')), 400)
    under(pg, 'back to the games again', lambda: pg.click('.game-review-head > button'), 150)
    under(pg, 'tab learn and back to the games', lambda: (pg.click('[data-tab=learn]'), time.sleep(0.5), pg.click('[data-tab=review]')), 250)
    b.close()
r.done()
