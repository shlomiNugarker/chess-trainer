"""QA: Basics (learning chess from zero, src/basics/), opened with ?basics=1 while it is a preview.

    python scripts/qa/basics.py [--url URL] [--only lessons,phone,keyboard,progress,layout,offline]

Solves every lesson that is built to the end by tapping (on a computer and on a phone), solves one exercise with the keyboard only
and reads the board with P / S / G and Shift+row, checks that the stars are kept after a reload and shown on the
map, that the buttons under the board never move, and that a lesson loads and is solved offline.
"""
import json, re, subprocess, time
from playwright.sync_api import sync_playwright
from common import ROOT, SHOTS, Report, args, wait_until

a = args('Basics QA')
r = Report('basics')

# every exercise of the lessons that are built, with what solves it (from the lessons themselves: dump-basics.ts)
LESSONS = json.loads(subprocess.run(['node', '--experimental-strip-types', str(ROOT / 'scripts/qa/dump-basics.ts')],
                                    cwd=ROOT, capture_output=True, text=True, encoding='utf-8', check=True).stdout)


def section(name):
    def deco(fn):
        def run(*x):
            if a.only and name not in a.only: return
            r.note(f'--- {name}')
            try: fn(*x)
            except Exception as e: r.check(False, f'{name}: crashed', str(e).splitlines()[0][:220])
        return run
    return deco


def open_basics(b, tag, w=1280, h=850, mobile=False, ctx_args=None):
    ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile, **(ctx_args or {}))
    pg = ctx.new_page()
    r.watch(pg, tag)
    pg.goto(a.url + '/?basics=1&lang=en')
    pg.wait_for_selector('.basics-map, .basics', timeout=60000)
    return ctx, pg


def tap(pg, sq, wait=0.3):
    pg.locator(f'#basics-board [data-square={sq}]').click(); time.sleep(wait)


def move(pg, uci, wait=0.45):
    tap(pg, uci[:2], 0.25); tap(pg, uci[2:4], wait)


def info(pg):
    return pg.locator('.basics .panel-info').inner_text().replace('\n', ' | ')


def phase_solved(pg):
    return pg.locator('.basics .status-text .stars').count() > 0


def exercise(pg):
    return pg.get_attribute('.basics', 'data-exercise')


def next_exercise(pg, before):
    """Goes on to the next exercise (by itself after three stars, or with "Next")."""
    if not wait_until(lambda: exercise(pg) != before, 2.5):
        pg.locator('.basics .panel-buttons button.primary').first.click()
        wait_until(lambda: exercise(pg) != before, 3)
    time.sleep(0.3)


@section('lessons')
def lessons(b, phone=False):
    tag = 'phone' if phone else 'desktop'
    ctx, pg = open_basics(b, tag, *((375, 740, True) if phone else (1280, 850)))
    for lesson in LESSONS:
        if not pg.locator('.basics-map').count(): pg.locator('.basics-back').click()
        pg.wait_for_selector('.basics-map')
        # by its title exactly ("11 Checkmate"): a word of a title can be in another lesson's text
        pg.locator('button.basics-lesson').filter(has=pg.locator('.basics-lesson-title', has_text=re.compile(r'^\s*\d+\s+' + re.escape(lesson['title']) + r'\s*$'))).first.click()
        pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.4)
        for n, ex in enumerate(lesson['exercises']):
            before = exercise(pg)
            for s in ex['steps']:
                if s.startswith('tap:'): tap(pg, s[4:])
                elif s.startswith('choose:'):
                    pg.locator('.basics .panel-buttons button').nth(ex['options'].index(s[7:])).click(); time.sleep(0.3)
                else: move(pg, s, 1.1 if ex['game'] else 0.45)
            solved = wait_until(lambda: phase_solved(pg) or pg.locator('.basics-done').count() > 0, 4)
            r.check(solved, f"{tag} {ex['id']}: solved", info(pg))
            if not solved:
                r.shot(pg, f"basics-{tag}-{ex['id']}"); break
            if n < len(lesson['exercises']) - 1: next_exercise(pg, before)
        r.check(pg.locator('.basics-done').count() == 1, f"{tag} {lesson['id']}: the lesson ends with its card", info(pg))
    stored = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:basics') || '{}')")
    total = sum(len(l['exercises']) for l in LESSONS)
    r.check(len(stored) == total and all(v['best'] >= 1 for v in stored.values()), f'{tag}: the stars of all {total} exercises are kept', str(len(stored)))
    r.shot(pg, f'basics-{tag}-done')
    ctx.close()


@section('phone')
def phone(b):
    lessons(b, True)


@section('keyboard')
def keyboard(b):
    ctx, pg = open_basics(b, 'keyboard')
    pg.locator('.basics-continue').click(); pg.wait_for_selector('#basics-board [data-square=e2]'); time.sleep(0.4)
    live = lambda: pg.evaluate("document.querySelector('.basics .board .sr-only[aria-live]').textContent")
    r.check('Move the rook' in live(), 'keyboard: a new exercise says its goal', live())
    pg.locator('.basics-back').focus()
    for _ in range(12):
        pg.keyboard.press('Tab')
        if pg.evaluate("document.activeElement?.dataset?.square"): break
    sq = pg.evaluate("document.activeElement?.dataset?.square")
    r.check(bool(sq), 'keyboard: Tab reaches the board', str(sq))
    for key, want in (('p', 'rook e2'), ('s', 'e7'), ('g', 'Move the rook'), ('Shift+Digit2', 'Row'), ('Shift+KeyE', 'Column')):
        pg.keyboard.press(key); time.sleep(0.2)
        r.check(want in live(), f'keyboard: {key} reads aloud', live())
    f, rank = 'abcdefgh'.index(sq[0]), int(sq[1])
    for _ in range(abs(4 - f)): pg.keyboard.press('ArrowRight' if f < 4 else 'ArrowLeft')
    for _ in range(abs(2 - rank)): pg.keyboard.press('ArrowDown' if rank > 2 else 'ArrowUp')
    pg.keyboard.press('Enter')
    for _ in range(5): pg.keyboard.press('ArrowUp')
    pg.keyboard.press('Enter'); time.sleep(0.5)
    r.check(phase_solved(pg), 'keyboard: the rook goes to the star with the arrows and Enter', info(pg))
    ctx.close()


@section('progress')
def progress(b):
    ctx, pg = open_basics(b, 'progress')
    r.check('Start here' in pg.locator('.basics-continue').inner_text(), 'progress: a first visit is told where to start')
    pg.locator('.basics-continue').click(); pg.wait_for_selector('#basics-board [data-square=e2]'); time.sleep(0.4)
    move(pg, 'e2e7'); time.sleep(1.6); move(pg, 'd4h4'); time.sleep(0.5)
    pg.reload(); pg.wait_for_selector('.basics'); time.sleep(0.5)
    if not pg.locator('.basics-map').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-map')
    r.check('Continue' in pg.locator('.basics-continue').inner_text(), 'progress: after a reload, "continue" the lesson started')
    card = pg.locator('.basics-lesson').filter(has_text='The rook').first.inner_text()
    r.check('2/10' in card, 'progress: the map shows how far the lesson is', card.replace('\n', ' | '))
    r.check(pg.locator('.basics-lesson.soon').count() == 26, 'progress: the lessons to come are on the map, as "soon"')
    ctx.close()


@section('layout')
def layout(b):
    for tag, w, h, mobile in (('phone', 375, 740, True), ('desktop', 1280, 850, False)):
        ctx, pg = open_basics(b, f'layout-{tag}', w, h, mobile)
        pg.locator('.basics-continue').click(); pg.wait_for_selector('#basics-board [data-square=e2]'); time.sleep(0.4)
        top = lambda: round(pg.evaluate("document.querySelector('.basics .panel-buttons').getBoundingClientRect().top"))
        board = lambda: round(pg.evaluate("document.querySelector('#basics-board').getBoundingClientRect().top"))
        ys, bs = [top()], [board()]
        move(pg, 'e2e5', 0.3); ys.append(top()); bs.append(board())  # a miss: a card, then back to the start
        time.sleep(1.9); ys.append(top())
        move(pg, 'e2e7', 0.3); ys.append(top())  # solved
        r.check(len(set(ys)) == 1, f'layout {tag}: the buttons do not move', str(ys))
        r.check(len(set(bs)) == 1, f'layout {tag}: the board does not move', str(bs))
        r.check(pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f'layout {tag}: no sideways scroll')
        ctx.close()


@section('offline')
def offline(b):
    ctx, pg = open_basics(b, 'offline')
    pg.evaluate('navigator.serviceWorker ? navigator.serviceWorker.ready.then(() => true) : false')
    pg.locator('.basics-continue').click(); pg.wait_for_selector('#basics-board'); time.sleep(1)
    pg.reload(); pg.wait_for_selector('.basics'); time.sleep(2)  # the lesson's code is kept by the service worker
    ctx.set_offline(True)
    pg.reload()
    r.check(pg.wait_for_selector('#basics-board [data-square=e2]', timeout=15000) is not None, 'offline: the lesson loads')
    move(pg, 'e2e7', 0.5)
    r.check(phase_solved(pg), 'offline: an exercise is solved')
    ctx.close()


with sync_playwright() as p:
    b = p.chromium.launch()
    lessons(b); phone(b); keyboard(b); progress(b); layout(b); offline(b)
    b.close()
r.done()
