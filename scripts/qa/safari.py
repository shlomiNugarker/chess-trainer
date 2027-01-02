"""QA: Safari (WebKit) on an iPhone, upright and on its side, in Hebrew and Spanish.

    python -m playwright install webkit      # once
    python scripts/qa/safari.py [--url URL]

The other scripts run in Chromium. Here, as an iPhone (WebKit, its screen, touch): the welcome, a first exercise solved
by tapping, the lesson map, the game against the bot (a move answered), the puzzles and the settings; on each screen
nothing to tap behind the tab bar or below the panel it is in, no text cut, the text slot of Basics whole, no sideways
scroll, and no page error. Then a game's review on a phone: a move tapped at the end of the page brings the board back, and
the engine's lines do not push what is under them when they come.
"""
import json, time
from playwright.sync_api import sync_playwright
from common import Report, args, wait_until

a = args('Safari QA')
r = Report('safari')

# what is wrong on the screen now: a button out of reach (behind the tab bar at the bottom, or under the end of the
# panel it is in, which does not scroll), a cut name, Basics' text slot longer than itself, a page wider than the screen
PROBLEMS = """(() => { const t = document.querySelector('.tabs').getBoundingClientRect(), out = [];
  const floor = e => { const tabs = t.top > innerHeight / 2 ? t.top : innerHeight; const box = e.closest('aside, .account-panel'); return Math.min(tabs, box && !e.closest('.account-panel') ? box.getBoundingClientRect().bottom : innerHeight); };
  for (const e of document.querySelectorAll('button, select, a')) {
    if (!e.offsetParent || e.closest('.tabs')) continue;
    const b = e.getBoundingClientRect(); if (!b.width) continue;
    let p = e.parentElement, scrolls = false;
    while (p && p !== document.body) { if (/(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) { scrolls = true; break; } p = p.parentElement; }
    const page = document.scrollingElement.scrollHeight - innerHeight;
    if (!e.closest('.account-panel') && b.bottom > floor(e) + 1 && !scrolls && page <= 0) out.push('out of reach: ' + e.innerText.trim().slice(0, 25));
    if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible') out.push('cut: ' + e.innerText.trim().slice(0, 25));
  }
  const slot = document.querySelector('.basics .panel-info'); if (slot && slot.scrollHeight - slot.clientHeight > 4) out.push('text slot +' + (slot.scrollHeight - slot.clientHeight) + 'px');
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('sideways scroll');
  return out; })()"""

with sync_playwright() as p:
    try:
        b = p.webkit.launch()
    except Exception as e:
        raise SystemExit(f'WebKit is not installed: python -m playwright install webkit ({str(e).splitlines()[0]})')
    for device in ('iPhone SE', 'iPhone 13', 'iPhone 13 landscape', 'iPhone SE landscape'):
        for lang in ('he', 'es'):
            tag = f'{device} {lang}'
            ctx = b.new_context(**{**p.devices[device], 'locale': lang}, first_visit=True)
            pg = ctx.new_page(); r.watch(pg, tag)
            pg.goto(f'{a.url}/?lang={lang}'); pg.wait_for_selector('.welcome', timeout=60000); time.sleep(0.8)
            seen = {'welcome': pg.evaluate(PROBLEMS)}
            pg.locator('.welcome-answer').nth(0).tap(); pg.wait_for_selector('#basics-board [data-square=e4]'); time.sleep(0.8)
            seen['first exercise'] = pg.evaluate(PROBLEMS)
            pg.locator('#basics-board [data-square=e1]').tap(); time.sleep(1.2)  # lesson 1 opens with the king
            r.check(pg.locator('.basics .status-text .stars').count() > 0 or pg.get_attribute('.basics', 'data-exercise') != 'a1.6', f'{tag}: the first exercise solved by a tap')
            pg.locator('.basics-back').tap(); pg.wait_for_selector('.basics-path'); time.sleep(0.5)
            seen['lesson map'] = pg.evaluate(PROBLEMS)
            pg.locator('.basics-node').nth(15).tap(); pg.locator('.basics-pick button.primary').tap(); pg.wait_for_selector('.basics-level'); time.sleep(0.8)
            seen['the bot\'s game'] = pg.evaluate(PROBLEMS)
            pg.locator('#basics-board [data-square=e2]').tap(); time.sleep(0.3); pg.locator('#basics-board [data-square=e4]').tap()
            black = "[...document.querySelectorAll('#basics-board [data-piece^=b]')].map(e => e.closest('[data-square]').dataset.square).sort().join()"
            start = pg.evaluate(black); t0 = time.time()
            while time.time() - t0 < 15 and pg.evaluate(black) == start: time.sleep(0.3)
            r.check(pg.evaluate(black) != start and pg.locator('#basics-board [data-square=e4] [data-piece=wP]').count() == 1, f'{tag}: a move against the bot, and its answer')
            seen['the bot\'s game, a move in'] = pg.evaluate(PROBLEMS)
            if 'landscape' in device: pg.locator('.basics-back').tap(); pg.wait_for_selector('.basics-path')  # a lesson has no tabs there
            pg.locator('.tabs [data-tab=drill]').tap(); pg.wait_for_selector('.puzzle-stats', timeout=20000); time.sleep(1.5)
            seen['puzzles'] = pg.evaluate(PROBLEMS)
            pg.locator('.account-tab').tap(); pg.wait_for_selector('.account-panel'); time.sleep(0.8)
            top = pg.evaluate("document.querySelector('.account-panel').getBoundingClientRect().top")
            r.check(top >= 0, f'{tag}: the settings, their top on the screen', f'{top:.0f}px')
            for where, found in seen.items():
                r.check(not found, f'{tag}, {where}: everything in reach, nothing cut', '; '.join(found[:4]))
            ctx.close()

    # a game's review (a simulated Chess.com user, no network; the service worker would go around the simulation)
    user = 'qa-page'
    pgn = chr(10).join(['[Event "x"]', '[White "opp"]', f'[Black "{user}"]', '[Result "1/2-1/2"]', '', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 1/2-1/2'])
    game = {'url': 'https://www.chess.com/game/live/4000', 'pgn': pgn, 'rules': 'chess', 'time_class': 'blitz', 'rated': True, 'end_time': 1795000000, 'eco': '',
            'white': {'username': 'opp', 'rating': 1000, 'result': 'agreed'}, 'black': {'username': user, 'rating': 1000, 'result': 'agreed'}}
    month = f'https://api.chess.com/pub/player/{user}/games/2026/11'
    for lang, w, h in (('he', 375, 667), ('en', 320, 568), ('es', 412, 915)):
        tag = f'review {lang} {w}x{h}'
        ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True, service_workers='block')
        ctx.route('https://api.chess.com/**', lambda route: route.fulfill(status=200, body=json.dumps({'archives': [month]} if route.request.url.endswith('/archives') else {'games': [game]}),
                                                                       headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
        pg = ctx.new_page(); r.watch(pg, tag); pg.goto(f'{a.url}/?lang={lang}'); pg.wait_for_selector('.tabs', timeout=60000)
        pg.click('[data-tab=review]'); pg.fill('.review input', user); pg.locator('.review button.primary').first.click()
        pg.wait_for_selector('.recent-game', timeout=30000); time.sleep(0.5)
        pg.evaluate("document.querySelector('.recent-game').click()"); pg.wait_for_selector('.game-review .coach')
        r.check(wait_until(lambda: not pg.locator('.review-progress').count(), 240, 1), f'{tag}: analyzed')
        y = lambda: pg.evaluate('Math.round(scrollY)')
        for off in (0, 60, 110, 300):
            wait_until(lambda: pg.locator('.engine-line').count(), 15); time.sleep(0.3)
            pg.evaluate("off => scrollTo({ top: document.scrollingElement.scrollHeight - innerHeight - off, behavior: 'instant' })", off); time.sleep(0.3); was = y()
            k = pg.evaluate("""() => { const bar = document.querySelector('.tabs').getBoundingClientRect().top;
              return [...document.querySelectorAll('.review-moves > li:not(.variation) button.move')].findLastIndex(e => { const q = e.getBoundingClientRect(); return q.top > 10 && q.bottom < bar - 4 && !e.classList.contains('last'); }); }""")
            if k < 0: r.check(off == 300, f'{tag}: a move in view, {off}px from the end'); continue
            box = pg.locator('.review-moves > li:not(.variation) button.move').nth(k).bounding_box()
            pg.touchscreen.tap(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
            r.check(was > 0 and wait_until(lambda: y() == 0, 4), f'{tag}: a move tapped {off}px from the end brings the board back', f'{was} -> {y()}')
        # the graph under the engine's lines: its place while the engine thinks, and after
        place = "document.querySelector('.eval-graph').getBoundingClientRect().top + scrollY"
        seen = pg.evaluate(f"""async () => {{ const at = () => Math.round({place}), out = [];
          document.querySelectorAll('.review-moves > li:not(.variation) button.move')[6].click();
          for (let i = 0; i < 400; i++) {{ await new Promise(requestAnimationFrame); const t = !!document.querySelector('.engine-thinking'); if (t || document.querySelectorAll('.engine-line').length === 3) out.push([t, at() - Math.round(document.querySelector('.engine-lines').getBoundingClientRect().top + scrollY)]); if (!t && out.some(o => o[0])) break; }}
          return out; }}""")
        thinking, ready = [v for t, v in seen if t], [v for t, v in seen if not t]
        r.check(bool(thinking and ready) and abs(thinking[-1] - ready[-1]) <= 2, f'{tag}: the engine\'s lines do not push the graph', f'{thinking[-1:]} -> {ready[-1:]}')
        ctx.close()
    b.close()
r.done()
