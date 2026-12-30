"""QA: Basics (learning chess from zero, src/basics/), opened with ?basics=1 while it is a preview.

    python scripts/qa/basics.py [--url URL] [--only lessons,phone,keyboard,progress,skip,mistakes,bot,undo,layout,voice,playtab,welcome,placement,mix,moments,offline,link,order,hints,missed,learnview,slips]

Solves every lesson that is built to the end by tapping (on a computer and on a phone), solves one exercise with the keyboard only
and reads the board with P / S / G and Shift+row, checks that the stars are kept after a reload and shown on the
map, that the buttons under the board never move, and that a lesson loads and is solved offline.
"""
import json, re, subprocess, time
from playwright.sync_api import sync_playwright
from common import ROOT, SHOTS, Report, args, play_mode, wait_until

a = args('Basics QA')
r = Report('basics')

# every exercise of the lessons that are built, with what solves it (from the lessons themselves: dump-basics.ts)
ALL = json.loads(subprocess.run(['node', '--experimental-strip-types', str(ROOT / 'scripts/qa/dump-basics.ts')],
                                cwd=ROOT, capture_output=True, text=True, encoding='utf-8', check=True).stdout)
LESSONS = [l for l in ALL if l['id'] not in ('p', 'pool')]
POOL = {e['id']: e for e in next(l for l in ALL if l['id'] == 'pool')['exercises']}  # the mixed practice's puzzles
PLACEMENT = next(l for l in ALL if l['id'] == 'p')  # the placement test (the welcome screen's "I know the rules")


def section(name):
    def deco(fn):
        def run(*x):
            if a.only and name not in a.only: return
            r.note(f'--- {name}')
            try: fn(*x)
            except Exception as e: r.check(False, f'{name}: crashed', str(e).splitlines()[0][:220])
        run.itself = fn  # for a section that is another one with something changed
        return run
    return deco


def open_basics(b, tag, w=1280, h=850, mobile=False, ctx_args=None, lang='en'):
    ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile, **(ctx_args or {}))
    # as the live site: its feedback link ("Something unclear? Tell us") shows, which a local build leaves out (no
    # project); what it would send is answered here. The end cards were measured without it, and cut on the live site
    ctx.add_init_script("localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"')")
    ctx.route('https://firestore.googleapis.com/**', lambda route: route.fulfill(status=200, body='{}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
    pg = ctx.new_page()
    r.watch(pg, tag)
    pg.goto(a.url + f'/?basics=1&lang={lang}')
    pg.wait_for_selector('.basics-path, .basics', timeout=60000)
    return ctx, pg


def open_lesson(pg, title):
    """Opens a lesson from the map by its title exactly: its dot (on its track: the arrows go to the other one), then
    the button of the panel ("11 Checkmate": a word of a title can be in another lesson's text)."""
    if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click()
    pg.wait_for_selector('.basics-path')
    name = re.compile(r'^\s*' + re.escape(title) + r'\s*$')
    node = lambda: pg.locator('.basics-node').filter(has=pg.locator('.basics-node-name', has_text=name))
    if not node().count(): pg.locator('.basics-path-arrow:not([disabled])').first.click(); time.sleep(0.2)
    node().first.click()
    pg.locator('.basics-pick button.primary').click()
    pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.4)


def coord_font(pg):
    """[how many coordinates, their largest font size, the board's width] of the first board on the page."""
    return pg.evaluate("""(() => { const b = document.querySelector('.board'), s = [...b.querySelectorAll('span')].filter(e => /^[a-h1-8]$/.test(e.textContent) && getComputedStyle(e).position === 'absolute');
      return [s.length, Math.max(...s.map(e => parseFloat(getComputedStyle(e).fontSize))), Math.round(b.getBoundingClientRect().width)]; })()""")


def tap(pg, sq, wait=0.3):
    pg.locator(f'#basics-board [data-square={sq}]').click(); time.sleep(wait)


def move(pg, uci, wait=0.45):
    tap(pg, uci[:2], 0.25); tap(pg, uci[2:4], wait)


def resign(pg):
    """'Resign' asks first ('Resign?' for 3 seconds): the second tap, past the double-tap guard (450ms), resigns. It is off until
    both sides have moved (the click waits for it)."""
    pg.locator('.basics-resign').click(); time.sleep(0.6)
    pg.locator('.basics-resign').click(); time.sleep(0.3)


def info(pg):
    return pg.locator('.basics .panel-info').inner_text().replace('\n', ' | ')


def step(pg):
    """Where the lesson is ("Exercise 4/10"): the bar's name for a screen reader, beside the lesson's name."""
    bar = pg.locator('.stage-head .basics-steps')
    return bar.get_attribute('aria-label') if bar.count() else ''


def phase_solved(pg):
    return pg.locator('.basics .status-text .stars').count() > 0


def exercise(pg):
    return pg.get_attribute('.basics', 'data-exercise')


def next_exercise(pg, before):
    """Goes on to the next exercise (by itself after three stars, or with "Next")."""
    nxt = pg.locator('.basics .panel-buttons button.primary')
    if not wait_until(lambda: exercise(pg) != before, 2.5) and nxt.count():  # it may go on by itself just after
        try: nxt.first.click(timeout=2000)
        except Exception: pass
    wait_until(lambda: exercise(pg) != before, 4)
    time.sleep(0.5)  # a press within 400ms of a new exercise does nothing (the second tap of a double one)


@section('lessons')
def lessons(b, phone=False):
    tag = 'phone' if phone else 'desktop'
    ctx, pg = open_basics(b, tag, *((375, 740, True) if phone else (1280, 850)))
    behind = []  # a button under the tab bar at an exercise's start (a phone: Spanish "On the board" wrapped to a row behind it)
    BEHIND_JS = """(() => { const t = document.querySelector('.tabs').getBoundingClientRect(); if (t.top < 100) return [];
      return [...document.querySelectorAll('.basics .panel-buttons button')].filter(e => e.offsetParent && e.getBoundingClientRect().bottom > t.top + 0.5).map(e => e.innerText.trim()) })()"""
    for lesson in LESSONS:
        open_lesson(pg, lesson['title'])
        for n, ex in enumerate(lesson['exercises']):
            before = exercise(pg)
            if phone: behind += [f"{ex['id']}: {x}" for x in pg.evaluate(BEHIND_JS)]
            if ex.get('pre'): time.sleep(1.0)  # a puzzle: the opponent's first move is played first
            for s in ex['steps']:
                if s == 'resign': resign(pg); time.sleep(0.2)
                elif s.startswith('tap:'): tap(pg, s[4:])
                elif s.startswith('choose:'):
                    pg.locator('.basics .panel-buttons button').nth(ex['options'].index(s[7:])).click(); time.sleep(0.3)
                else: move(pg, s, 1.1 if ex['game'] or ex['kind'] == 'line' else 0.45)
            # (or it went on already: a clean solve goes on by itself after 1.3s or more, and on a machine out of memory the page
            # stood still that long, the stars drawn and gone at once; the exercise changes only when it is solved)
            solved = wait_until(lambda: phase_solved(pg) or pg.locator('.basics-done').count() > 0 or exercise(pg) != before, 4)
            r.check(solved, f"{tag} {ex['id']}: solved", info(pg))
            if not solved:
                r.shot(pg, f"basics-{tag}-{ex['id']}"); break
            if n < len(lesson['exercises']) - 1: next_exercise(pg, before)
        r.check(pg.locator('.basics-done').count() == 1, f"{tag} {lesson['id']}: the lesson ends with its card", info(pg))
        # nothing of the end card out of view ("You learned" was cut): on a phone the status row is hidden at the end, on a
        # computer Basics' slot is 240px
        over = pg.evaluate("(() => { const i = document.querySelector('.basics .panel-info'); return i.scrollHeight - i.clientHeight })()")
        # the feedback link where it is seen: under the buttons on a computer, in the card's title on a phone (under the
        # buttons it was behind the tab bar: the check counted it, and never looked)
        fb = pg.evaluate("""(() => { const t = document.querySelector('.tabs').getBoundingClientRect(), mob = innerWidth <= 600;
          return [...document.querySelectorAll('.basics .feedback-link')].filter(e => e.offsetParent).map(e => { const b = e.getBoundingClientRect();
            return b.bottom <= (mob ? t.top : innerHeight) && b.top >= 0 && e.closest(mob ? '.basics-done' : '.panel-buttons') ? 'seen' : 'hidden' }) })()""")
        r.check(over <= 1 and fb == ['seen'], f"{tag} {lesson['id']}: the lesson's end card is all in view, its feedback link seen", f'{over}px hidden, {fb}')
    if phone: r.check(not behind, f'{tag}: every button of every exercise above the tab bar', '; '.join(behind[:5]))
    stored = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:basics') || '{}')")
    total = sum(len(l['exercises']) for l in LESSONS)
    r.check(len(stored) == total and all(v['best'] >= 1 for v in stored.values()), f'{tag}: the stars of all {total} exercises are kept', str(len(stored)))
    r.shot(pg, f'basics-{tag}-done')
    ctx.close()


@section('phone')
def phone(b):
    lessons.itself(b, True)  # (through its own --only, "phone" alone checked nothing, and passed)


@section('keyboard')
def keyboard(b):
    ctx, pg = open_basics(b, 'keyboard')
    open_lesson(pg, 'The rook')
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
    r.check('Start here' in pg.locator('.basics-pick').inner_text(), 'progress: a first visit is told where to start')
    r.check('The goal and the board' in pg.locator('.basics-pick').inner_text(), 'progress: and it is the first lesson')
    pg.locator('.basics-pick button.primary').click(); pg.wait_for_selector('#basics-board [data-square=e4]'); time.sleep(0.4)
    tap(pg, 'e1'); next_exercise(pg, 'a1.6'); tap(pg, 'e4'); time.sleep(0.5)  # the king, then e4
    pg.reload(); pg.wait_for_selector('.basics'); time.sleep(0.5)
    if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
    r.check('Continue' in pg.locator('.basics-pick').inner_text(), 'progress: after a reload, "continue" the lesson started')
    card = pg.locator('.basics-pick').inner_text()
    r.check('2/8' in card and pg.locator('.basics-node.started').count() == 1, 'progress: the map shows how far the lesson is', card.replace('\n', ' | '))
    soon = 0  # every lesson is built
    r.check(pg.locator('.basics-node:disabled').count() == soon, f'progress: the lessons to come are on the map, as "soon" ({soon})')
    # a lesson finished, then the tab opened again (a reload; a phone keeps the tab): the map, the next lesson picked,
    # not the finished lesson's first exercise again
    first = next(l for l in LESSONS if l['id'] == 'a1')
    open_lesson(pg, first['title'])
    for n, ex in enumerate(first['exercises']):
        if exercise(pg) != ex['id']: continue  # the ones done before the reload
        before = exercise(pg); solve(pg, ex, 'progress')
        if n < len(first['exercises']) - 1: next_exercise(pg, before)
    r.check(pg.locator('.basics-done').count() == 1, 'progress: lesson 1 finished')
    pg.reload(); pg.wait_for_selector('.basics, .basics-path'); time.sleep(0.6)
    r.check(pg.locator('.basics-path').count() == 1 and 'The rook' in pg.locator('.basics-pick').inner_text() and 'Continue here' in pg.locator('.basics-pick').inner_text(), 'progress: the tab opened again after a lesson finished: the map, the next lesson picked',
            pg.locator('.basics-pick').inner_text()[:60] if pg.locator('.basics-pick').count() else str(exercise(pg)))
    ctx.close()


@section('skip')
def skip(b):
    """"Already know this?": the last three exercises right at once, and the lesson is done."""
    ctx, pg = open_basics(b, 'skip')
    lesson = next(l for l in LESSONS if l['id'] == 'a3')
    open_lesson(pg, lesson['title'])
    pg.locator('.basics-skip').click(); time.sleep(0.4)
    tests = [e for e in lesson['exercises'] if not e['game']][-3:]
    for ex in tests:
        r.check(exercise(pg) == ex['id'], f"skip: the quick check asks {ex['id']}", exercise(pg))
        # "three right, no hint": no Hint in it (a hint there ended the check, said only after the answer)
        r.check(pg.locator('.basics .panel-buttons button:visible:has-text("💡")').count() == 0, f"skip: no Hint in the quick check ({ex['id']})")
        before = exercise(pg)
        for st in ex['steps']:
            if st.startswith('tap:'): tap(pg, st[4:])
            else: move(pg, st)
        if ex is not tests[-1]: wait_until(lambda: exercise(pg) != before, 3); time.sleep(0.4)  # the board settles
    r.check(wait_until(lambda: 'already know' in info(pg), 3), 'skip: the lesson is done', info(pg))
    ctx.close()
    # not passed: why, then the lesson from its first exercise not solved (it went on from the mistake, to "Lesson complete"
    # with the first ones never seen); a mistake (a10) and a slow solve of the last one (a2), on a phone and a computer
    def check_fails(lid, w, h, before_it, spoil, lang='en'):
        ctx, pg = open_basics(b, f'skip-failed-{lid}-{w}', w, h, w < 600, lang=lang)
        lesson = next(l for l in LESSONS if l['id'] == lid); n = len(lesson['exercises'])
        pg.evaluate("l => sessionStorage.setItem('chess-trainer:basics-lesson', JSON.stringify(l))", lid); pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)
        pg.locator('.basics-skip:visible, .basics-skip-btn:visible').first.click(); time.sleep(0.5)
        tests = [e for e in lesson['exercises'] if not e['game']][-3:]
        for e in tests[:before_it]:
            was = exercise(pg)
            for st in e['steps']: move(pg, st)
            wait_until(lambda: exercise(pg) != was, 4); time.sleep(0.4)
        at = exercise(pg)
        for m in spoil(tests[before_it]): move(pg, m, 0.9)
        go = pg.locator('.basics .panel-buttons button')
        wait_until(lambda: go.count() == 1, 5)
        said, over = info(pg), pg.evaluate("(() => { const i = document.querySelector('.basics .panel-info'); return i.scrollHeight - i.clientHeight })()")
        r.check(at == tests[before_it]['id'] and go.count() == 1 and pg.locator('.lesson-done').count() == 0 and pg.locator('.check-over').count() == 1 and over <= 1, f'skip, not passed ({lid}, {w}px {lang}): the lesson is not over, and one button goes to it', f'{go.all_inner_texts()} {over}px {said[:160]}')
        if lang == 'en': r.check(f'starts from exercise 1 of {n}' in said, f'skip, not passed ({lid}, {w}px): it says where the lesson starts', said[:200])
        if lang == 'he': r.shot(pg, f'basics-check-failed-{w}')
        go.first.click(); time.sleep(0.6)
        r.check(exercise(pg) == lesson['exercises'][0]['id'] and pg.evaluate("JSON.parse(sessionStorage.getItem('chess-trainer:basics-at')).stars.length") == 0, f'skip, not passed ({lid}, {w}px {lang}): the first exercise not solved', exercise(pg))
        return ctx, pg, lesson
    slow = lambda e: ['a1b1', 'b1a1'] + e['steps']
    for lang, w, h in (('he', 375, 667), ('en', 360, 640), ('es', 360, 640), ('en', 1280, 850)):
        ctx, pg, l10 = check_fails('a10', w, h, 0, lambda e: ['e1f1'], lang); ctx.close()
    ctx, pg, l2 = check_fails('a2', 1280, 850, 2, slow)
    # the lesson then goes through all of its exercises, to its end card
    for n, e in enumerate(l2['exercises']):
        was = exercise(pg); solve(pg, e, 'skip-after')
        if n < len(l2['exercises']) - 1: next_exercise(pg, was)
    r.check(wait_until(lambda: pg.locator('.lesson-done').count() == 1, 5), 'skip, not passed: the whole lesson, then its end card', exercise(pg))
    stored = pg.evaluate("Object.keys(JSON.parse(localStorage.getItem('chess-trainer:basics') || '{}')).length")
    r.check(stored == len(l2['exercises']), 'skip, not passed: every exercise of it is solved', str(stored))
    ctx.close()
    # the same in a5, on a phone and a computer, in every language; outside the check the lesson keeps its Hint
    for lang, w, h, mobile in (('he', 375, 667, True), ('es', 375, 667, True), ('en', 1280, 850, False), ('he', 1280, 850, False)):
        ctx, pg = open_basics(b, f'skip-hint-{lang}-{w}', w, h, mobile, lang=lang)
        if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
        a5 = next(l for l in LESSONS if l['id'] == 'a5')
        pg.locator('.basics-node').nth(4).click(); pg.locator('.basics-pick button.primary').click(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)  # a5, by its place
        hint = lambda: pg.locator('.basics .panel-buttons button:visible:has-text("💡")').count()
        lesson_hint = hint()
        pg.locator('.basics-skip:visible, .basics-skip-btn:visible').first.click(); time.sleep(0.5)
        r.check(lesson_hint == 1 and hint() == 0 and exercise(pg) != a5['exercises'][0]['id'] and exercise(pg).startswith('a5'), f'skip {lang} {w}px: a5\'s quick check has no Hint, the lesson has one', f'{lesson_hint} {hint()} {exercise(pg)}')
        ctx.close()
    # a tablet upright (768x1024): the panel is under the board, and the end card went past the screen's bottom
    ctx, pg = open_basics(b, 'skip-tablet', 768, 1024)
    open_lesson(pg, lesson['title'])
    pg.locator('.basics-skip').click(); time.sleep(0.4)
    for ex in tests:
        before = exercise(pg)
        for st in ex['steps']:
            if st.startswith('tap:'): tap(pg, st[4:])
            else: move(pg, st)
        if ex is not tests[-1]: wait_until(lambda: exercise(pg) != before, 3); time.sleep(0.4)
    wait_until(lambda: pg.locator('.lesson-done').count() > 0, 3); time.sleep(1.2)
    end = pg.evaluate("(() => { const d = document.querySelector('.lesson-done'); return d ? [Math.round(d.getBoundingClientRect().bottom), innerHeight] : null })()")
    r.check(end and end[0] <= end[1], 'skip, a tablet upright: the end card brought into view', str(end))
    stored = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:basics') || '{}')")
    r.check(all(e['id'] in stored for e in lesson['exercises']), 'skip: every exercise of the lesson counts as done', str(len(stored)))
    ctx.close()
    # on a phone the first exercise's card was 51-72px longer than the text slot, "Already know this?" always under
    # its fold: the lesson's name is in the header there, and the link is a button in place of "Start over" (a lesson
    # that opens with a question keeps its link: the answers are the buttons)
    for lang in ('en', 'es', 'he'):
        ctx, pg = open_basics(b, f'skip-phone-{lang}', 360, 640, True)
        pg.goto(a.url + f'/?basics=1&lang={lang}'); pg.wait_for_selector('.basics-path')
        bad = []
        for track in (0, 1):
            if track: pg.locator('.basics-path-arrow').nth(1).click(); time.sleep(0.3)
            for k in range(pg.locator('.basics-node').count()):
                pg.locator('.basics-node').nth(k).click(); pg.locator('.basics-pick button.primary').click()
                pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.4)
                m = pg.evaluate("""(() => { const i = document.querySelector('.basics .panel-info'), tabs = document.querySelector('.tabs').getBoundingClientRect();
                  const sk = [...document.querySelectorAll('.basics-skip-btn, .basics-skip')].find(e => e.offsetParent);
                  const lesson = !document.querySelector('.basics-intro .basics-intro-vs, .basics-intro .basics-intro-lead');
                  return { over: i.scrollHeight - i.clientHeight, skip: !sk ? 'none' : sk.getBoundingClientRect().bottom <= Math.min(tabs.top, i.getBoundingClientRect().bottom) || sk.classList.contains('basics-skip-btn') ? 'ok' : 'hidden', lesson }; })()""")
                if m['over'] > 4 or (m['lesson'] and m['skip'] != 'ok'): bad.append(f"{track}.{k} {m}")
                # and the quick check's exercise ("Start over" there: in Spanish "On the board" went to a row behind the tab bar)
                if pg.locator('.basics-skip-btn:visible').count():
                    pg.locator('.basics-skip-btn').click(); time.sleep(0.4)
                    under = pg.evaluate("""(() => { const t = document.querySelector('.tabs').getBoundingClientRect();
                      return [...document.querySelectorAll('.basics .panel-buttons button')].filter(e => e.offsetParent && (e.getBoundingClientRect().bottom > t.top + 0.5 || e.scrollWidth > e.clientWidth + 1)).map(e => e.innerText.trim()) })()""")
                    if under: bad.append(f"{track}.{k} quick check: {under}")
                pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path'); time.sleep(0.15)
        r.check(not bad, f'skip, phone {lang}: every lesson\'s first card is in view, "Already know this?" with it', '; '.join(bad[:4]))
        if lang == 'es':
            # a computer with a narrow panel (1024px): the Spanish names of the buttons were cut ("Pi...", "Empezar de nu...")
            c2, p2 = open_basics(b, 'skip-1024-es', 1024, 700)
            p2.goto(a.url + '/?basics=1&lang=es'); p2.wait_for_selector('.basics-path')
            cut = []
            for k in (1, 15):  # a lesson (its buttons and "Start over") and the full game against the bot
                p2.locator('.basics-node').nth(k).click(); p2.locator('.basics-pick button.primary').click(); p2.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)
                cut += p2.evaluate("[...document.querySelectorAll('.basics .panel-buttons button')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map(e => e.innerText.trim())")
                p2.locator('.basics-back').click(); p2.wait_for_selector('.basics-path')
            r.check(not cut, 'skip, 1024px es: no button name cut', str(cut))
            c2.close()
            # a phone on its side (740x360): the first card was 61-81px longer than its slot, and the bot's "On the board"
            # below the screen
            c3, p3 = open_basics(b, 'skip-landscape-es', 740, 360, True)
            p3.goto(a.url + '/?basics=1&lang=es'); p3.wait_for_selector('.basics-path')
            SEEN = """(() => { const i = document.querySelector('.basics .panel-info'); return [i.scrollHeight - i.clientHeight, [...document.querySelectorAll('.basics .panel-buttons button, .basics-on-board')].filter(e => e.offsetParent).filter(e => { const b = e.getBoundingClientRect(), s = e.closest('aside').getBoundingClientRect(); return b.bottom > Math.min(innerHeight, s.bottom) + .5 || e.scrollWidth > e.clientWidth + 1 }).map(e => e.innerText.trim())] })()"""
            seen = []
            for k in (1, 15):
                p3.locator('.basics-node').nth(k).click(); p3.locator('.basics-pick button.primary').click(); p3.wait_for_selector('#basics-board [data-square]'); time.sleep(0.6)
                seen.append(p3.evaluate(SEEN)); p3.locator('.basics-back').click(); p3.wait_for_selector('.basics-path')
            r.check(seen[0][0] <= 4 and not seen[0][1] and not seen[1][1], 'skip, a phone on its side (es): the first card in its slot, every button in view', str(seen))
            c3.close()
        if lang == 'en':
            lesson = next(l for l in LESSONS if l['id'] == 'a3')
            open_lesson(pg, lesson['title'])
            pg.locator('.basics-skip-btn').click(); time.sleep(0.4)
            first = [e for e in lesson['exercises'] if not e['game']][-3]
            r.check(exercise(pg) == first['id'] and 'Quick check: 1/3' in step(pg), 'skip, phone: "I know this" starts the quick check', step(pg))
        ctx.close()


@section('mistakes')
def mistakes(b):
    """An exercise found only after two mistakes comes back in My mistakes, and is answered there by its rule."""
    ctx, pg = open_basics(b, 'mistakes')
    open_lesson(pg, 'Checkmate')
    for _ in range(2):  # to the first "find" exercise (a11.3: mate in one on the back rank). A right answer goes on by
        # itself in about 1.5s, and a tap in the first 400ms of the next exercise does nothing (14fd0e5): wait for it
        before = exercise(pg)
        pg.locator('.basics .panel-buttons button').nth(0 if before == 'a11.1' else 1).click()
        wait_until(lambda: exercise(pg) != before, 5); time.sleep(0.6)
    r.check(exercise(pg) == 'a11.3', 'mistakes: at the mate in one', exercise(pg))
    for _ in range(2):
        move(pg, 'g1h1', 0.4)  # not mate
        pg.locator('.basics .panel-buttons button.primary').click(); time.sleep(0.3)
    move(pg, 'a1a8', 0.5)
    saved = pg.evaluate("(JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]')).filter(m => m.source === 'basics')")
    r.check(len(saved) == 1 and saved[0]['rule'] == 'mate' and saved[0]['played'] == 'Kh1', 'mistakes: the exercise is saved for practice, with its rule', str(saved))
    pg.locator('.tabs [data-tab=drill]').click(); time.sleep(0.8)
    pg.locator('.practice .segmented button').nth(1).click(); time.sleep(0.8)
    r.check('From a lesson in Basics' in pg.locator('.drill-meta').inner_text(), 'mistakes: My mistakes shows it, from a lesson')
    pg.locator('[data-square=a1]').first.click(); pg.locator('[data-square=a8]').first.click(); time.sleep(0.8)
    r.check('Solved' in pg.locator('.status-text').first.inner_text(), 'mistakes: the mate is right there too')
    ctx.close()


@section('bot')
def bot(b):
    """The beginner bot, bot against bot (src/basics/botLab.ts, ?botlab=1): the levels in order of strength, and fast
    enough on a phone (the search of each move, with the processor slowed four times)."""
    pg = b.new_page()
    r.watch(pg, 'bot')
    pg.goto(a.url + '/?basics=1&botlab=1&lang=en'); pg.wait_for_function('() => window.botLab', timeout=60000)
    def match(strong, weak, n):
        won = 0
        for i in range(n):
            white, black = (strong, weak) if i % 2 == 0 else (weak, strong)
            g = pg.evaluate(f"() => botLab.play({white}, {black}, 'qa-{strong}-{weak}-{i}')")
            won += (g['result'] == 'w' and white == strong) or (g['result'] == 'b' and black == strong)
        return won
    w = match(600, 200, 6)
    r.check(w >= 4, f'bot: 600 beats 200 ({w}/6)')
    w = match(1000, 400, 6)
    r.check(w >= 4, f'bot: 1000 beats 400 ({w}/6)')
    cdp = pg.context.new_cdp_session(pg)
    cdp.send('Emulation.setCPUThrottlingRate', {'rate': 4})
    g = pg.evaluate("() => botLab.play(200, 200, 'qa-speed')")
    ms = sorted(g['searchMs'])
    median = ms[len(ms) // 2] if ms else 0
    r.check(median < 800, f'bot: the search of a move on a slow phone ({median:.0f} ms median, {ms[-1] if ms else 0:.0f} ms at most)')
    pg.close()


@section('undo')
def undo(b):
    """A game against the bot: a hint or "Threat?" whose answer comes after the next move is not shown on the new position;
    and in the opening game a move taken back does not count in the checklist (the queen out early, castling)."""
    ctx, pg = open_basics(b, 'undo', ctx_args=None)
    status = lambda: pg.locator('.basics .status-text').inner_text()
    pill = lambda: pg.locator('.basics .status .pill').inner_text()
    button = lambda name: pg.locator('.basics .panel-buttons button', has_text=name)
    anyway = lambda: status() == 'Sure?' and (time.sleep(0.5), button('Play it anyway').click())
    # every message to an engine waits a second, as on a slow phone
    ctx.add_init_script("const W = Worker; window.Worker = class extends W { postMessage(m) { setTimeout(() => super.postMessage(m), 1000); } };")
    pg.goto(a.url + '/?basics=1&lang=en'); pg.wait_for_selector('.basics-path')
    open_lesson(pg, 'Your first full game')
    for name, late in (('Hint', 'blue arrow'), ('Threat?', 'threat')):
        if name == 'Hint': button(name).click(); time.sleep(0.6)
        button(name).click(); time.sleep(0.2)
        move(pg, 'e2e4' if name == 'Hint' else 'd2d3', 0.1); anyway()
        seen = wait_until(lambda: late in info(pg), 6)
        r.check(not seen, f'undo: "{name}" answered after the move: not shown on the new position', info(pg))
        wait_until(lambda: status() == 'Your move', 20); time.sleep(0.6)
    ctx.close()
    # the opening game of b3
    ctx, pg = open_basics(b, 'undo-opening')
    pg.evaluate("""() => { sessionStorage.setItem('chess-trainer:basics-lesson', '"b3"');
                           sessionStorage.setItem('chess-trainer:basics-at', JSON.stringify({ id: 'b3', idx: 5, stars: [3, 3, 3, 3, 3] })); }""")
    pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)
    mine = lambda: wait_until(lambda: status() in ('Your move', 'Sure?') or 'principles kept' in status(), 20)
    move(pg, 'e2e4', 0.2); anyway(); mine(); time.sleep(0.6)
    move(pg, 'd1f3', 0.2); anyway(); mine(); time.sleep(0.6)
    r.check(pill() == 'Move 3/10', 'undo: the queen came out on the second move', pill())
    button('Undo').click(); time.sleep(0.6)
    r.check(pill() == 'Move 2/10', 'undo: taken back', pill())
    quiet = ['g1f3', 'b1c3', 'd2d3', 'f1e2', 'a2a3', 'h2h3', 'c1d2', 'b2b3', 'g2g3', 'a1b1', 'h1g1', 'e1f1', 'a3a4', 'h3h4', 'b1a1', 'c3b1', 'f3g1', 'e1d1', 'f1e1', 'g1h1'] * 3  # (again: a move the bot's own did not allow, a check or a piece taken, may be possible later)
    while quiet and 'principles kept' not in status():
        was = pill(); move(pg, quiet.pop(0), 0.2)
        if status() == 'Sure?': anyway()
        mine(); time.sleep(0.6)
    row = pg.locator('.basics-checklist li', has_text='The queen did not come out early')
    r.check(row.count() == 1 and 'placement-ok' in (row.get_attribute('class') or ''), 'undo: the queen taken back home is not "out early" in the checklist', status())
    # the lesson's end: on to the next one; opened again, it begins at its first exercise (it showed the game over, at move 10)
    names = pg.locator('.basics .panel-buttons .buttons button').all_inner_texts()
    r.check(names == ['Next lesson', 'Play again', 'Lessons'] and pg.locator('.basics .panel-buttons button.primary').count() == 1, 'b3: the opening game ends with the next lesson', str(names))
    r.check(pg.evaluate("sessionStorage.getItem('chess-trainer:basics-game')") is None, 'b3: the game over is not kept')
    button('Lessons').click(); pg.wait_for_selector('.basics-path'); open_lesson(pg, next(l for l in LESSONS if l['id'] == 'b3')['title'])
    r.check(exercise(pg) == 'b3.1', 'b3: "Do it again" opens its first exercise', exercise(pg))
    # (its first five solved, as they are on a device that is there)
    pg.evaluate("""() => { const k = 'chess-trainer:basics', p = JSON.parse(localStorage.getItem(k) || '{}'); for (const n of [1, 2, 3, 4, 5]) p['b3.' + n] = { ...p['b3.6'], best: 3 };
                           localStorage.setItem(k, JSON.stringify(p)); sessionStorage.setItem('chess-trainer:basics-at', JSON.stringify({ id: 'b3', idx: 5, stars: [3, 3, 3, 3, 3] })); }"""); pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)
    r.check(pill() == 'Move 1/10', 'b3: and the game, a new one', pill())
    ctx.close()


@section('layout')
def layout(b):
    # a phone on its side: the map and the lesson picked side by side, inside the screen (each was the screen's width:
    # the map stood past the right edge and the page scrolled sideways)
    for w, h in ((844, 390), (740, 360)):
        ctx, pg = open_basics(b, f'layout-side-{w}', w, h, True)
        got = pg.evaluate("""(() => { const m = document.querySelector('.basics-path').getBoundingClientRect(), c = document.querySelector('.basics-pick').getBoundingClientRect();
          return [document.documentElement.scrollWidth - innerWidth, Math.round(m.left), Math.round(m.right), Math.round(m.width), Math.round(c.width)]; })()""")
        r.check(got[0] <= 0 and got[1] >= 0 and got[2] <= w and got[3] > 300 and got[4] < w / 2, f'phone on its side {w}x{h}: the map beside the lesson picked, on the screen', str(got))
        if h == 360:  # a small board (210px): its coordinates at their least, 9px (8 was faint on the light squares)
            open_lesson(pg, 'The rook'); f = coord_font(pg)
            r.check(f[0] == 16 and f[1] == 9, f'phone on its side {w}x{h}: the coordinates {f[1]}px on a board of {f[2]}px', str(f))
        ctx.close()
    # the map: under its title, all of it on the screen, no scrolling inside it (centered in a box as tall as the board,
    # it went over the title on a tablet on its side, and floated in the middle of a large screen)
    for w, h, mobile in ((1024, 768, True), (1920, 1080, False), (1366, 768, False)):
        ctx, pg = open_basics(b, f'layout-map-{w}', w, h, mobile)
        if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
        got = pg.evaluate("""(() => { const r = s => document.querySelector(s).getBoundingClientRect(), n = document.querySelector('.basics-nodes');
          return [Math.round(r('.basics-path-head').bottom), Math.round(r('.basics-node').top), n.scrollHeight - n.clientHeight, Math.round(r('.basics-path').bottom), innerHeight]; })()""")
        r.check(got[0] <= got[1] and got[2] <= 0 and got[3] <= got[4], f'map {w}x{h}: under its title, on the screen, nothing hidden inside it', str(got))
        ctx.close()
    # the map on a phone: whole, only the page scrolls (held to the screen's height it scrolled inside its card too, the
    # last row's names and stars cut); on a low phone the lesson's card above it, as before
    for lang, w, h in (('he', 375, 667), ('he', 360, 640), ('es', 375, 667), ('en', 360, 640), ('en', 390, 844)):
        ctx, pg = open_basics(b, f'layout-map-{lang}-{w}x{h}', w, h, True, lang=lang)
        if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
        above = pg.evaluate("document.querySelector('.basics-pick').getBoundingClientRect().top < document.querySelector('.basics-path').getBoundingClientRect().top")
        pg.evaluate("scrollTo(0, document.documentElement.scrollHeight)"); time.sleep(0.4)
        got = pg.evaluate("""(() => { const r = s => document.querySelector(s).getBoundingClientRect(), n = document.querySelector('.basics-nodes'), last = [...n.children].pop().getBoundingClientRect();
          return [n.scrollHeight - n.clientHeight, Math.round(last.bottom), Math.round(r('.tabs').top), 0, Math.round(last.top - r('.basics-pick').bottom)]; })()""")
        got[3] = -1 if above else 1
        if h <= 760:  # the card above the map is not sticky: 150px down, the map's arrows and its first row's names are in view
            pg.evaluate("scrollTo(0, 150)"); time.sleep(0.3)
            seen = pg.evaluate("(() => { const t = document.querySelector('.basics-path-head').getBoundingClientRect(), n = document.querySelector('.basics-node-name').getBoundingClientRect(), c = document.querySelector('.basics-pick').getBoundingClientRect(); return [Math.round(t.top), Math.round(n.top), Math.round(c.bottom)]; })()")
            r.check(seen[0] >= seen[2] and seen[0] >= 0 and seen[1] > 0, f'map {lang} {w}x{h}: scrolled 150px, the map\'s arrows and first row in view, the card not over them', str(seen))
        r.check(got[0] <= 1 and got[1] <= got[2] and (h > 760 or got[3] < 0) and (h > 760 or got[4] >= 0), f'map {lang} {w}x{h}: whole, no scroll inside it, its last row above the tab bar (the page scrolled), the lesson\'s card {"above" if h <= 760 else "under"} it', str(got))
        ctx.close()
    # a wrong square tapped ("That is a1."): tinted on the board while it is said, gone with the next tap
    ctx, pg = open_basics(b, 'layout-miss', 375, 667, True, lang='he')
    if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
    r.check(pg.locator('.learn-switch').is_visible(), 'layout he 375x667: on the map, the Basics | Openings switch')
    open_lesson(pg, pg.locator('.basics-node-name').first.inner_text().strip())  # the first lesson, by its Hebrew name
    # in a lesson on a phone: Back and the lesson's name only (the switch's one icon, beside Back, left for Openings)
    r.check(not pg.locator('.learn-switch').is_visible() and pg.locator('.basics-back').is_visible() and pg.locator('.basics-title').is_visible(), 'layout he 375x667: in a lesson, Back and its name, no switch')
    red = lambda sq: pg.evaluate("s => document.querySelector(`#basics-board [data-square=${s}]`).outerHTML.includes('224, 108, 95')", sq)
    tap(pg, 'e1'); next_exercise(pg, 'a1.6'); tap(pg, 'a1')  # (the lesson opens with the king)
    r.check(exercise(pg) == 'a1.1' and red('a1'), 'layout: a wrong square tapped is tinted on the board', str(exercise(pg)))
    tap(pg, 'e4', 0.6)
    r.check(wait_until(lambda: phase_solved(pg), 3) and not red('a1'), 'layout: the right square then: solved, no tint left', str(exercise(pg)))
    ctx.close()
    # a computer with room: the words of a lesson large, its first cards whole (the longest: the bot, the pins)
    for lang, w, h in (('he', 1366, 768), ('en', 1366, 768), ('es', 1366, 768), ('en', 1280, 850), ('en', 1000, 800)):
        ctx, pg = open_basics(b, f'layout-words-{lang}-{w}', w, h, lang=lang); got = []
        for lid in ('a2', 'a16', 'a17', 'b9'):
            pg.evaluate("l => { sessionStorage.setItem('chess-trainer:basics-lesson', JSON.stringify(l)); sessionStorage.removeItem('chess-trainer:basics-at') }", lid); pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.4)
            got.append(pg.evaluate("(() => { const f = s => parseFloat(getComputedStyle(document.querySelector('.basics ' + s)).fontSize), i = document.querySelector('.basics .panel-info'); return [f('.status-text'), f('.panel-info > .card'), f('.panel-buttons .buttons button'), i.scrollHeight - i.clientHeight] })()"))
        big = all(g[:3] == [19, 17, 14 if lang == 'es' and i == 1 else 16] for i, g in enumerate(got))  # (the bot's four in Spanish: 14px)
        r.check(big == (w >= 1100) and all(g[3] <= 0 for g in got), f'layout {lang} {w}x{h}: the lesson\'s words {"large" if w >= 1100 else "as before"}, no scroll in the slot', str(got))
        ctx.close()
    # a low phone: the first card of every lesson of track B whole, in every language; the bot's four buttons whole, on one
    # line each (on a phone only Spanish at 360px is held to one), there and on computers, the panel at its narrowest too
    open_at = lambda pg, lid: (pg.evaluate("l => { sessionStorage.setItem('chess-trainer:basics-lesson', JSON.stringify(l)); sessionStorage.removeItem('chess-trainer:basics-at') }", lid), pg.reload(), pg.wait_for_selector('#basics-board [data-square]'), time.sleep(0.4))
    LINES = "[...document.querySelectorAll('.bot-buttons button')].map(e => { const g = document.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect(), c = e.getBoundingClientRect(); return [Math.round(t.height / parseFloat(getComputedStyle(e).lineHeight)), e.scrollWidth <= e.clientWidth && t.left >= c.left && t.right <= c.right] })"
    for lang in ('es', 'en', 'he'):
        for w, h in ((360, 640), (375, 667)):
            ctx, pg = open_basics(b, f'layout-cards-{lang}-{w}', w, h, True, lang=lang); bad = []
            for lid in [l['id'] for l in LESSONS if l['id'][0] == 'b'] + ['a16']:
                open_at(pg, lid)
                over = pg.evaluate("(() => { const i = document.querySelector('.basics .panel-info'); return i.scrollHeight - i.clientHeight })()")
                if over > 0: bad.append(f'{lid}: {over}px')
            r.check(not bad, f'layout {lang} {w}x{h}: the first card of every lesson of "Getting better" whole', '; '.join(bad))
            lines = pg.evaluate(LINES)
            r.check(len(lines) == 4 and all(x[1] for x in lines) and (lang != 'es' or w != 360 or all(x[0] == 1 for x in lines)), f'layout {lang} {w}x{h}: the bot\'s four buttons, none cut', str(lines))
            ctx.close()
        ctx, pg = open_basics(b, f'layout-bot-{lang}', 1280, 850, lang=lang); open_at(pg, 'a16')
        for w, h in ((1280, 850), (1100, 800), (1100, 700), (1280, 1024), (1440, 1000), (1366, 768), (1280, 720), (1000, 800)):
            pg.set_viewport_size({'width': w, 'height': h}); time.sleep(0.6); lines = pg.evaluate(LINES)
            r.check(lines == [[1, True]] * 4, f'layout {lang} {w}x{h}: the bot\'s four buttons on one line each, none cut', str(lines))
        ctx.close()
    # the bot's game on a computer: its moves listed, the last one marked, the buttons in their place
    for lang, w, h in (('he', 1280, 850), ('en', 1440, 900), ('es', 1280, 850), ('en', 390, 844)):
        ctx, pg = open_basics(b, f'layout-moves-{lang}-{w}', w, h, w < 600, lang=lang)
        pg.evaluate("() => { sessionStorage.setItem('chess-trainer:basics-lesson', JSON.stringify('a16')); sessionStorage.removeItem('chess-trainer:basics-at') }"); pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)
        tops, mine = set(), lambda: pg.evaluate("(() => { const s = document.querySelector('.basics .status'); return s.classList.contains('status-user') || s.classList.contains('status-paused') })()")
        there = lambda sq: pg.locator(f'#basics-board [data-square={sq}] [data-piece]').count()
        for _ in range(5):  # five quiet pawn moves; the bot's own are its choice, and a bishop on h3 stood in the way of h3
            u = next(x for x in ('e2e3', 'd2d3', 'c2c3', 'a2a3', 'h2h3', 'b2b3', 'f2f3', 'g2g3') if pg.locator(f'#basics-board [data-square={x[:2]}] [data-piece=wP]').count() and not there(x[2:]))
            tops.add(pg.evaluate("Math.round(document.querySelector('.bot-buttons').getBoundingClientRect().top)")); move(pg, u, 0.3)
            if pg.locator('.bot-buttons').count() == 0: pg.locator('.basics .panel-buttons .buttons button').nth(1).click()
            wait_until(lambda: not mine(), 1); wait_until(mine, 25); time.sleep(0.5)
        tops.add(pg.evaluate("Math.round(document.querySelector('.bot-buttons').getBoundingClientRect().top)"))
        m = pg.locator('.bot-moves'); seen = m.is_visible(); words = m.inner_text().split() if seen else []
        ok = not seen if w < 600 else seen and words[:2] == ['1.', 'e3'] and words.count('5.') == 1 and len(words) == 15 and m.locator('.last').inner_text() == words[-1]
        r.check(ok and len(tops) == 1, f'layout {lang} {w}x{h}: the bot\'s game {"as before on a phone" if w < 600 else "lists its moves, the last one marked"}, the buttons do not move', f"{' '.join(words)} {tops}")
        ctx.close()
    # the end of lesson 1: on a phone with room the stars first, then the next lesson (The rook) at the card's end; a low
    # phone drops that block first; never a scroll in the slot
    a1 = next(l for l in LESSONS if l['id'] == 'a1')
    for lang, w, h in (('he', 390, 844), ('en', 390, 844), ('es', 390, 844), ('he', 375, 667), ('en', 360, 640), ('es', 360, 640)):
        ctx, pg = open_basics(b, f'layout-end-{lang}-{w}x{h}', w, h, True, lang=lang)
        if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
        open_lesson(pg, pg.locator('.basics-node-name').first.inner_text().strip())
        for n, ex in enumerate(a1['exercises']):
            before = exercise(pg); solve(pg, ex, 'end')
            if n < len(a1['exercises']) - 1: next_exercise(pg, before)
        wait_until(lambda: pg.locator('.lesson-done').count() > 0, 4); time.sleep(1.2)
        got = pg.evaluate("(() => { const i = document.querySelector('.basics .panel-info'), n = document.querySelector('.lesson-done-next'), s = document.querySelector('.lesson-done-stars'); return [i.scrollHeight - i.clientHeight, n ? n.querySelector('b').textContent : null, s ? getComputedStyle(s).display : null]; })()")
        r.check(got[0] <= 1 and (got[1] and got[2] == 'block' if h > 760 else True), f'layout {lang} {w}x{h}: lesson 1 done, the card whole{", stars first, the next lesson named" if h > 760 else ""}', str(got))
        ctx.close()
    # lesson 1's first exercise at 360x640: no scroll in the panel (4px in English: "Start over" on two lines made the row 54px)
    for lang in ('en', 'he', 'es'):
        ctx, pg = open_basics(b, f'layout-a1-{lang}', 360, 640, True, lang=lang)
        if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
        open_lesson(pg, pg.locator('.basics-node-name').first.inner_text().strip())
        over = pg.evaluate("(() => { const a = document.querySelector('.basics aside'); return a.scrollHeight - a.clientHeight; })()")
        r.check(exercise(pg) == 'a1.6' and over <= 0, f'layout {lang} 360x640: a1.6 with no scroll in the panel', str(over))
        ctx.close()
    ctx, pg = open_basics(b, 'layout-switch', 375, 667, True)
    if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
    open_lesson(pg, 'The rook')
    r.check(not pg.locator('.learn-switch').is_visible() and pg.locator('.basics-title').inner_text() == 'The rook', 'layout en 375x667: in a lesson, Back and its name, no switch')
    pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
    pg.locator('.learn-switch [role=tab]').nth(1).click(); time.sleep(0.6)
    r.check(pg.locator('.learn-header').count() == 1, 'layout en 375x667: from the map the switch opens Openings')
    ctx.close()
    for tag, w, h, mobile in (('phone', 375, 740, True), ('desktop', 1280, 850, False)):
        ctx, pg = open_basics(b, f'layout-{tag}', w, h, mobile)
        open_lesson(pg, 'The rook')
        # the board's letters and numbers as large as the board: a fixed 13px was a third of a phone's square, over the
        # pieces of the first file and row (3% of the board's width, 9-13px)
        if tag == 'desktop': r.check(pg.locator('.learn-switch').is_visible(), 'layout desktop: in a lesson the switch is kept')
        f = coord_font(pg)
        r.check(f[0] == 16 and (f[1] <= 11 if tag == 'phone' else f[1] == 13), f'layout {tag}: the coordinates {f[1]}px on a board of {f[2]}px', str(f))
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


def first_visit(b, tag, w=1280, h=850, mobile=False, lang='en'):
    """A first visit to the app (nothing kept): the welcome screen asks whether you play."""
    ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile, first_visit=True)
    pg = ctx.new_page(); r.watch(pg, tag)
    pg.goto(a.url + f'/?lang={lang}'); pg.wait_for_selector('.welcome', timeout=60000)
    return ctx, pg


# a voice that keeps what it was asked to say
VOICE_JS = """window.__said = []; const v = { lang: 'he-IL', localService: true, name: 'x' }, en = { lang: 'en-US', localService: true, name: 'y' };
  Object.defineProperty(window, 'speechSynthesis', { value: { speaking: false, getVoices: () => [v, en], speak(u) { window.__said.push(u.text) }, cancel() {}, addEventListener() {}, removeEventListener() {} } });
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };"""


@section('voice')
def voice(b):
    """Read aloud: what is asked, and for a question its answers too (they are on the buttons); not the card's links."""
    ctx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 780}, is_mobile=True, has_touch=True); ctx.add_init_script(VOICE_JS)
    pg = ctx.new_page(); r.watch(pg, 'voice'); pg.goto(a.url + '/?basics=1&lang=en'); pg.wait_for_selector('.basics-path')
    said = lambda: (pg.locator('.basics-speak').click(), time.sleep(0.2), pg.evaluate('window.__said.at(-1)'))[2]
    open_lesson(pg, 'The goal and the board'); s = said()
    r.check('Tap the white king' in s and 'Already know' not in s and 'Hint' not in s, 'voice: the task, in words, without the links', s)
    open_lesson(pg, 'Stalemate'); s = said()
    r.check(s.endswith('Checkmate. Stalemate. Neither.') and '?.' not in s, 'voice: a question is read with its answers', s)
    pg.locator('.basics .panel-buttons button').first.click(); time.sleep(0.5); s = said()
    r.check('Is the king in check' in s and 'Neither' not in s, 'voice: after a wrong answer, why (the answers are gone)', s)
    ctx.close()


@section('playtab')
def playtab(b):
    """Play for someone of Basics who chose no opening: the friendly bot is offered, not the training of an opening."""
    # a question and three answers (the bot, a game, the training), each with what it is, all in view, one green
    OPTIONS = """(() => { const t = document.querySelector('.tabs').getBoundingClientRect(), end = t.top > 100 ? t.top : innerHeight, o = [...document.querySelectorAll('.play-option')];
      return [o.length, o.map(c => (c.querySelector('span')?.textContent.trim().length ?? 0) > 20 && c.getBoundingClientRect().bottom <= end + 0.5), document.querySelectorAll('.play-choice button.primary').length]; })()"""
    for w, h, lang in ((390, 844, 'he'), (390, 844, 'en'), (390, 844, 'es'), (375, 667, 'he'), (375, 667, 'en'), (375, 667, 'es')):
        ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True, first_visit=True)
        pg = ctx.new_page(); r.watch(pg, f'playchoice-{lang}-{w}'); pg.goto(f'{a.url}/?lang={lang}&tab=play'); pg.wait_for_selector('.play-choice', timeout=20000); time.sleep(0.4)
        got = pg.evaluate(OPTIONS)
        r.check(got[0] == 3 and all(got[1]) and got[2] == 1 and pg.locator('.play-choice h2').count() == 1, f'play tab, {w}x{h} {lang}: a question and three options, each with what it is, in view, one green', str(got))
        ctx.close()
    for w, h, lang in ((375, 667, 'he'), (1280, 850, 'en'), (320, 568, 'es'), (360, 640, 'es')):
        ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=w < 600, has_touch=w < 600, first_visit=True)
        ctx.add_init_script("localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"')")  # the feedback link, as the live site
        ctx.route('https://firestore.googleapis.com/**', lambda route: route.fulfill(status=200, body='{}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
        pg = ctx.new_page(); r.watch(pg, f'playtab-{lang}'); pg.goto(f'{a.url}/?lang={lang}&basics=1'); pg.wait_for_selector('.basics-pick')
        pg.locator('.basics-pick button.primary').click(); pg.wait_for_selector('#basics-board [data-square=e4]'); time.sleep(0.4); tap(pg, 'e1')
        pg.click('.tab[data-tab=play]'); time.sleep(0.5)
        fits = pg.evaluate("(() => { const t = document.querySelector('.tabs').getBoundingClientRect(), end = t.top > 100 ? t.top : innerHeight; return [...document.querySelectorAll('.play-choice button')].every(x => x.getBoundingClientRect().bottom <= end) && document.documentElement.scrollWidth <= innerWidth; })()")
        r.check(pg.locator('.play-choice button').count() == 3 and pg.locator('.trainer').count() == 0 and fits, f'play tab, {w}px {lang}: a beginner is offered the bot', pg.locator('.play-choice').inner_text()[:120])
        r.shot(pg, f'basics-playtab-{lang}')
        pg.locator('.play-choice button.primary').click(); pg.wait_for_selector('.basics-level', timeout=10000)
        active = pg.get_attribute('.tab.active', 'data-tab')
        r.check(exercise(pg) == 'a16.1' and active == 'play', f'play tab, {lang}: the bot opens its game, in Play (the tab bar said Learn)', f'{exercise(pg)} {active}')
        row = pg.evaluate("(() => { const h = document.querySelector('.basics > .stage-head'), l = document.querySelector('.basics-level').getBoundingClientRect(); return [h.scrollWidth - h.clientWidth, Math.round(l.left), Math.round(l.right), innerWidth]; })()")
        r.check(row[0] <= 0 and row[1] >= 0 and row[2] <= row[3], f'the bot\'s game, {w}px {lang}: its level fits the top row (it went past the edge, cut)', str(row))
        # the level's name whole in its list ("Bot 200 (princi…" at 360px in Spanish), the lesson's name on two lines at most
        fit = pg.evaluate("""(() => { const s = document.querySelector('.basics-level-select'), c = document.createElement('canvas').getContext('2d'), st = getComputedStyle(s);
          c.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`; const need = c.measureText(s.selectedOptions[0].text).width + parseFloat(st.paddingLeft) + parseFloat(st.paddingRight);
          const t = document.querySelector('.basics-title'); return [Math.round(need), s.clientWidth, Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight || 20))]; })()""")
        r.check(fit[0] <= fit[1] + 1 and fit[2] <= 2, f'the bot\'s game, {w}px {lang}: the level\'s name whole, the lesson\'s name on two lines at most', str(fit))
        # the phone's Back: to the choice (it went to the tab before), Forward: the game again
        pg.go_back(); time.sleep(0.6)
        r.check(pg.locator('.play-choice').count() == 1 and pg.get_attribute('.tab.active', 'data-tab') == 'play', f'play tab, {lang}: Back from the bot\'s game returns to the choice')
        pg.go_forward(); pg.wait_for_selector('.basics-level', timeout=10000); time.sleep(0.4)
        # another tab right after the move, while the bot thinks: the move is kept and the bot answers on coming back (the
        # game was kept on the learner's turn only: the move, or the whole game after the first one, was lost)
        move(pg, 'e2e4', 0.1)
        pg.click('.tab[data-tab=learn]'); time.sleep(0.5); pg.click('.tab[data-tab=play]'); pg.wait_for_selector('.basics-level', timeout=10000)
        black = "[...document.querySelectorAll('#basics-board [data-piece^=b]')].map(e => e.closest('[data-square]').dataset.square).sort().join()"
        start = 'a7,a8,b7,b8,c7,c8,d7,d8,e7,e8,f7,f8,g7,g8,h7,h8'
        answered = wait_until(lambda: pg.evaluate(black) != start, 10)
        r.check(pg.locator('#basics-board [data-square=e4] [data-piece=wP]').count() == 1 and answered, f'play tab, {lang}: left while the bot thought, the move is kept and the bot answers', pg.evaluate(black))
        # everything of the game in view (on a phone "Resign" was on a second row and "On the board" under it, both
        # behind the tab bar): in English and Spanish the four buttons did not fit one row
        # (the 👁 in the status row is wider inside than its box on a touch screen: its tap area, a ::after around it)
        SEEN = """(sel) => { const t = document.querySelector('.tabs').getBoundingClientRect(), end = t.top > 100 ? t.top : innerHeight;
          return [...document.querySelectorAll(sel)].filter(e => e.offsetParent).map(e => { const b = e.getBoundingClientRect();
            return (b.bottom <= end + 0.5 && (e.scrollWidth <= e.clientWidth + 1 || e.matches('.basics-speak')) ? 'seen ' : 'HIDDEN ') + e.innerText.trim(); }) }"""
        seen = pg.evaluate(SEEN, '.basics .panel-buttons button, .basics-on-board, .bot-on-board-icon')
        r.check(len(seen) == 5 and all(x.startswith('seen') for x in seen), f'the bot\'s game, {w}px {lang}: its buttons and "On the board" in view', str(seen))
        # in a game the level is off: a tap on it says it changes for the next game (it was silently off)
        wait_until(lambda: pg.locator('.basics-level-why').count() == 1, 5)
        pg.locator('.basics-level-why').click(); time.sleep(0.3)
        why = pg.get_attribute('.basics-level-why', 'aria-label') or ''
        r.check(pg.locator('.basics-level-select').is_disabled() and pg.locator('.basics .panel-info .card').count() >= 1 and why.count('.') >= 1, f'the bot\'s game, {w}px {lang}: a tap on the level in a game says why it is off', why)
        # Resign: the first tap says what the second does (the panel was left empty), the second resigns
        pg.locator('.basics-resign').click(); time.sleep(0.6)
        ask = pg.evaluate(SEEN, '.basics-resign-ask')
        r.check(ask and ask[0].startswith('seen'), f'the bot\'s game, {w}px {lang}: the first tap of Resign says to tap again', str(ask))
        pg.locator('.basics-resign').click(); time.sleep(1.5)
        r.check(pg.locator('.basics .status.status-neutral').count() == 1 and pg.locator('.basics-level-why').count() == 0, f'the bot\'s game, {w}px {lang}: resigned, the status dot is not the green of a win, the level can change')
        # the end card whole in its slot, its verdict first (with "Review this game" on a line of its own the slot scrolled
        # 39px and opened at its bottom, the verdict out of view)
        wait_until(lambda: pg.locator('.bot-moments-line .muted').count() > 0, 20); time.sleep(0.6)
        end = pg.evaluate("(() => { const i = document.querySelector('.basics .panel-info'), c = [...document.querySelectorAll('.basics .basics-done')].pop(); return [i.scrollHeight - i.clientHeight, Math.round(c.firstElementChild.getBoundingClientRect().top - i.getBoundingClientRect().top)]; })()")
        r.check(end[0] <= 1 and end[1] >= 0, f'the bot\'s game, {w}px {lang}: resigned, the end card whole with its verdict in view', str(end))
        seen = pg.evaluate(SEEN, '.basics .feedback-link')
        r.check(seen and all(x.startswith('seen') for x in seen), f'the bot\'s game, {w}px {lang}: over, its feedback link in view', str(seen))
        # the game graded move by move, as after a game in Play: the review of My games, against "Bot 200"; Back: a new game
        rv = pg.locator('.bot-review-game')
        r.check(rv.count() == 1, f'the bot\'s game, {w}px {lang}: over, "Review this game"')
        if rv.count():
            rv.click(); pg.wait_for_selector('.game-review', timeout=10000)
            graded = wait_until(lambda: pg.locator('.game-review .cls-icon').count() >= 1, 90, 1)
            who = text_of(pg, '.game-review-info')
            r.check(graded and '200' in who and pg.get_attribute('.tab.active', 'data-tab') == 'review', f'the bot\'s game, {w}px {lang}: its review, every move graded, against the bot', f"{graded} {pg.get_attribute('.tab.active', 'data-tab')} {pg.locator('.game-review .cls-icon').count()} {who[:60]}")
            nm = pg.locator('.game-review button:has-text("mistake"), .game-review .next-mistake')
            if lang == 'en' and nm.count() and nm.first.is_enabled():
                nm.first.click(); time.sleep(0.6)
                save = pg.locator('.coach button[aria-label="Practice this position"]')
                if save.count(): save.click(); time.sleep(0.4); r.check('Added to practice' in text_of(pg, '.coach'), f'the bot\'s game, {lang}: "Practice this position" from its review')
            pg.go_back(); pg.wait_for_selector('.basics-level', timeout=10000); time.sleep(0.6)
            r.check(pg.locator('.basics-done').count() == 0 and pg.get_attribute('.tab.active', 'data-tab') == 'play', f'the bot\'s game, {w}px {lang}: Back from its review, a new game in Play (no board left over)')
        pg.locator('.basics-done').count() and pg.locator('.basics .panel-buttons button.primary').first.click(); time.sleep(0.6)
        pg.locator('.basics-back').click(); time.sleep(0.5)
        r.check(pg.locator('.play-choice').count() == 1, f'play tab, {lang}: "Back" returns to the choice')
        # a game against the computer, then "Another kind of game" in its settings: the choice again, also after a reload
        pg.locator('.play-choice button').nth(1).click(); pg.wait_for_selector('.trainer', timeout=10000)
        mode = play_mode(pg); pg.click('.trainer .settings-toggle'); pg.click('.trainer .other-game'); pg.wait_for_selector('.play-choice', timeout=10000)
        pg.reload(); pg.wait_for_selector('.play-choice, .trainer', timeout=20000)
        r.check(mode == 'play' and pg.locator('.play-choice').count() == 1 and pg.locator('.trainer').count() == 0, f'play tab, {lang}: a game against the computer, and the choice again from its settings', mode)
        pg.locator('.play-choice button').nth(2).click()
        r.check(pg.wait_for_selector('.trainer', timeout=10000) is not None and pg.locator('.play-choice').count() == 0 and play_mode(pg) == 'train', f'play tab, {lang}: the training, when it is asked for')
        pg.reload(); pg.wait_for_selector('.trainer', timeout=20000)
        r.check(pg.locator('.play-choice').count() == 0, f'play tab, {lang}: not asked again')
        ctx.close()
    # who chose openings: the training, as before
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 850}); pg = ctx.new_page(); pg.goto(a.url + '/?lang=en&tab=play'); pg.wait_for_selector('.trainer')
    r.check(pg.locator('.play-choice').count() == 0, 'play tab: openings chosen, the training as before')
    ctx.close()
    # a new visitor who goes straight to the tab (no Basics, no opening chosen): the bot is offered, not the London training
    ctx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 664}, is_mobile=True, has_touch=True, first_visit=True)
    pg = ctx.new_page(); r.watch(pg, 'playtab-new'); pg.goto(a.url + '/?lang=en&tab=play'); pg.wait_for_selector('.play-choice, .trainer', timeout=20000)
    r.check(pg.locator('.play-choice').count() == 1 and pg.locator('.trainer').count() == 0, 'play tab: a first visit straight to Play, the bot is offered')
    ctx.close()


@section('welcome')
def welcome(b):
    # a beginner: from the first screen to the first star in 30 seconds (here: the first exercise, by tapping)
    ctx, pg = first_visit(b, 'welcome-beginner', 375, 740, True)
    r.check(pg.locator('.welcome-answer').count() == 3 and pg.locator('.opening-picker').count() == 0, 'welcome: three answers, before the opening picker')
    r.shot(pg, 'basics-welcome')
    t0 = time.time()
    pg.locator('.welcome-answer').nth(0).click(); pg.wait_for_selector('#basics-board [data-square=e4]'); time.sleep(0.3)
    r.check(exercise(pg) == 'a1.6', 'welcome: "just starting" opens the first lesson at once, on the king', str(exercise(pg)))
    tap(pg, 'e1')
    r.check(wait_until(lambda: phase_solved(pg), 3) and time.time() - t0 < 30, f'welcome: the first star in {time.time() - t0:.1f}s (under 30)')
    pg.reload(); pg.wait_for_selector('.basics'); time.sleep(0.4)
    r.check(pg.locator('.welcome').count() == 0, 'welcome: not asked again once Basics was started')
    ctx.close()
    # a beginner who opens Practice before any exercise: a beginner's puzzles (600), not a player's (1200)
    ctx, pg = first_visit(b, 'welcome-practice', 375, 740, True)
    pg.locator('.welcome-answer').nth(0).click(); pg.wait_for_selector('#basics-board [data-square=e4]')
    pg.click('.tab[data-tab=drill]'); pg.wait_for_selector('.puzzle-stats', timeout=20000); time.sleep(0.5)
    rating = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:puzzles') || '{}').rating")
    level = pg.locator('.pill:has-text("Puzzle")').first.inner_text() if pg.locator('.pill:has-text("Puzzle")').count() else ''
    num = int(''.join(c for c in level if c.isdigit()) or 0)
    r.check(rating in (None, 600) and 0 < num <= 950, 'welcome: "just starting", then Practice at once: puzzles of a beginner', f'{rating} {level}')
    ctx.close()
    # a player: the opening picker, as before
    ctx, pg = first_visit(b, 'welcome-player')
    pg.locator('.welcome-answer').nth(2).click()
    r.check(pg.wait_for_selector('.opening-picker', timeout=5000) is not None, 'welcome: "I already play" leads to the opening picker')
    ctx.close()
    # the puzzle under the answers: whole and in sight, nothing cut, at every size; under 580px it has its words only
    CARD = """(() => { const R = (e) => e.getBoundingClientRect(), c = document.querySelector('.welcome-puzzle'), pic = c.querySelector('.board-picture'), t = R(document.querySelector('.tabs'));
      const words = [...document.querySelectorAll('.welcome, .welcome *')].filter((e) => !e.closest('svg') && e.clientWidth);
      return { card: [R(c).top, R(c).bottom], end: t.top > 100 ? t.top : innerHeight, page: [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth],
        cut: words.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.className || e.tagName),
        picture: pic.offsetParent ? R(pic).left < R(c.querySelector('strong')).left ? 'left' : 'right' : 'none', answers: document.querySelectorAll('.welcome-answer').length }; })()"""
    for w, h in ((390, 844), (390, 664), (375, 667), (360, 640), (1280, 850), (360, 639), (390, 600), (360, 580), (360, 560), (320, 568), (740, 360)):
        for lang in ('he', 'en', 'es'):
            ctx, pg = first_visit(b, f'welcome-puzzle-{w}x{h}-{lang}', w, h, w < 1000, lang); time.sleep(0.4)
            m = pg.evaluate(CARD); side = 'none' if h < 580 else 'left' if lang == 'he' else 'right'
            ok = m['answers'] == 3 and not m['cut'] and m['page'][1] <= 0 and m['picture'] == side
            if (w, h) in ((320, 568), (740, 360)):  # the page may scroll: the card is reached whole
                pg.evaluate('scrollTo(0, document.documentElement.scrollHeight)'); time.sleep(0.2); m['card'] = pg.evaluate(CARD)['card']
            else: ok = ok and m['page'][0] <= 0
            r.check(ok and m['card'][0] >= 0 and m['card'][1] <= m['end'], f'welcome: the puzzle under the answers, {w}x{h} {lang}: whole, nothing cut, the picture {side}', str(m))
            ctx.close()
    # a tap opens the puzzle pictured; Back is the question again; solved, the question comes without it
    board = lambda pg: pg.evaluate("[...document.querySelectorAll('#puzzle-board [data-square] [data-piece]')].map((e) => e.closest('[data-square]').dataset.square + e.dataset.piece).sort().join()")
    ctx, pg = first_visit(b, 'welcome-puzzle', 390, 664, True, 'he')
    pictured = pg.evaluate("[...document.querySelectorAll('.board-picture [data-pictured]')].map((e) => e.dataset.pictured).sort().join()")
    place = pg.evaluate("""(() => { const p = document.querySelector('.board-picture').getBoundingClientRect(), k = document.querySelector('[data-pictured=c1wR]').getBoundingClientRect();
      return [Math.round((k.left - p.left) / p.width * 8), Math.round((p.bottom - k.bottom) / p.height * 8)]; })()""")
    r.check(pictured.count(',') == 14 and place == [2, 0], 'welcome: the picture in Hebrew: 15 pieces, c1 the third square from the left in the lowest row', f'{place} {pictured}')
    pg.locator('.welcome-puzzle').tap(); pg.wait_for_selector('[data-puzzle-id]', timeout=30000)
    r.check(pg.get_attribute('[data-puzzle-id]', 'data-puzzle-id') == '3Lr2z' and pg.get_attribute('.tab.active', 'data-tab') == 'drill', 'welcome: the puzzle tapped opens in Practice', str(pg.get_attribute('[data-puzzle-id]', 'data-puzzle-id')))
    r.check(wait_until(lambda: board(pg) == pictured, 5), 'welcome: its board is the one pictured', board(pg))
    pg.go_back(); pg.wait_for_selector('.welcome')
    r.check(pg.locator('.welcome-answer').count() == 3 and pg.locator('.welcome-puzzle').count() == 1, 'welcome: Back from the puzzle: the question again')
    pg.locator('.welcome-puzzle').tap(); pg.wait_for_selector('[data-puzzle-id="3Lr2z"]'); wait_until(lambda: board(pg) == pictured, 5); time.sleep(0.4)
    for sq in ('c1', 'c8'): pg.locator(f'#puzzle-board [data-square={sq}]').click(); time.sleep(0.3)
    solved = wait_until(lambda: pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:puzzles') || '{}').solved") == 1, 5)
    pg.click('.tab[data-tab=learn]'); pg.wait_for_selector('.welcome')
    r.check(solved and pg.locator('.welcome-answer').count() == 3 and pg.locator('.welcome-puzzle').count() == 0, 'welcome: the puzzle solved by c1, c8; the question then comes without it')
    ctx.close()
    # with the keyboard: one stop after the three answers, its name its words; nothing in the picture is reached
    ctx, pg = first_visit(b, 'welcome-puzzle-keys')
    pg.locator('.welcome-answer').nth(2).focus(); pg.keyboard.press('Tab')
    here = pg.evaluate("document.activeElement.className"); pg.keyboard.press('Tab')
    r.check(here == 'welcome-puzzle' and pg.evaluate("!document.activeElement.closest('.welcome')"), 'welcome: the puzzle is one stop of Tab', here)
    r.check(pg.get_by_role('button', name='Or solve a puzzle White to move: mate in one. Can you find it?').count() == 1, 'welcome: the puzzle named by its title and its line')
    pg.locator('.welcome-puzzle').focus(); pg.keyboard.press('Enter')
    r.check(pg.wait_for_selector('[data-puzzle-id="3Lr2z"]', timeout=30000) is not None, 'welcome: the puzzle opened by Enter')
    ctx.close()
    # a first visit from a link to Basics, on the low windows of a browser inside another app: "Start" is in sight, also
    # after another lesson was picked on the map
    for w, h in ((360, 640), (390, 664), (320, 568), (375, 812), (375, 667)):
        for lang in ('he', 'en', 'es'):
            ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True, first_visit=True)
            pg = ctx.new_page(); r.watch(pg, f'link-{w}-{lang}'); pg.goto(f'{a.url}/?lang={lang}&basics=1'); pg.wait_for_selector('.basics-pick'); time.sleep(0.4)
            seen = lambda: pg.evaluate("(() => { const b = document.querySelector('.basics-pick button.primary').getBoundingClientRect(); return b.top >= 0 && b.bottom <= document.querySelector('.tabs').getBoundingClientRect().top; })()")
            first = seen(); pg.locator('.basics-node').nth(10).click(); time.sleep(0.6)
            if w in (360, 375, 320) and lang in ('he', 'en'):  # lessons 12-17, low in the map: the card whole, its title too
                for n in range(11, 17):
                    pg.locator('.basics-node').nth(n).click(); time.sleep(0.6)
                    top = pg.evaluate("(() => { const c = document.querySelector('.basics-pick').getBoundingClientRect(), s = document.querySelector('.basics-pick button.primary').getBoundingClientRect(); return [Math.round(c.top), Math.round(s.bottom), Math.round(document.querySelector('.tabs').getBoundingClientRect().top)]; })()")
                    r.check(top[0] >= 0 and top[1] <= top[2], f'link to Basics, {w}x{h} {lang}: lesson {n + 1} picked low in the map, its card whole (title and Start)', str(top))
            picked = pg.locator('.basics-pick-title').inner_text()
            r.check(first and (seen() or h > 760) and pg.evaluate("document.documentElement.scrollWidth <= innerWidth"), f'link to Basics, {w}x{h} {lang}: "Start" in sight, also for a lesson picked', picked)
            ctx.close()
    # someone who chose openings before (another device, synced) is not asked
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 850})
    pg = ctx.new_page(); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.learn'); time.sleep(0.4)
    r.check(pg.locator('.welcome').count() == 0, 'welcome: not shown to someone who chose openings')
    ctx.close()


def placement_run(b, wrong, tag):
    """The placement test from the welcome screen, with the positions in `wrong` answered wrong; returns the page."""
    ctx, pg = first_visit(b, tag)
    pg.locator('.welcome-answer').nth(1).click(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.4)
    WRONG = {'p1': 'tap:f7', 'p2': 'd1d2', 'p3': 'e1d2', 'p4': 'choose:mate', 'p5': 'choose:yes', 'p6': 'b5d6'}
    for ex in PLACEMENT['exercises']:
        r.check(exercise(pg) == ex['id'], f"{tag}: position {ex['id']}", str(exercise(pg)))
        before = exercise(pg)
        r.check(pg.locator('.basics .panel-buttons button', has_text='Hint').count() == 0, f"{tag} {ex['id']}: no hint") if ex['id'] == 'p2' else None
        if ex['id'] == 'p1' and not wrong:  # an empty square where a piece is asked: said, and not an answer
            tap(pg, 'd4')
            r.check(exercise(pg) == 'p1' and 'Tap a piece.' in info(pg) and not pg.evaluate("sessionStorage.getItem('chess-trainer:basics-exam')"), f'{tag} p1: an empty square tapped says "Tap a piece." and is no answer', info(pg)[:80])
        for s in ([WRONG[ex['id']]] if ex['id'] in wrong else ex['steps']):
            if s.startswith('tap:'): tap(pg, s[4:])
            elif s.startswith('choose:'): pg.locator('.basics .panel-buttons button').nth(ex['options'].index(s[7:])).click(); time.sleep(0.3)
            else: move(pg, s)
        if ex is not PLACEMENT['exercises'][-1]: wait_until(lambda: exercise(pg) != before, 4); time.sleep(0.4)
    r.check(wait_until(lambda: pg.locator('.basics-placement').count() > 0, 4), f'{tag}: the result', info(pg) if pg.locator('.basics .panel-info').count() else '')
    return ctx, pg


@section('placement')
def placement(b):
    # a lesson's "tap the piece": an empty square says so (it did nothing), in every language; a square to tap keeps them
    for lang, said in (('en', 'Tap a piece.'), ('he', '\u05dc\u05d7\u05e6\u05d5 \u05e2\u05dc \u05db\u05dc\u05d9.'), ('es', 'Toca una pieza.')):
        ctx, pg = open_basics(b, f'pick-empty-{lang}', 375, 667, True, lang=lang)
        pg.evaluate("() => { sessionStorage.setItem('chess-trainer:basics-at', JSON.stringify({ id: 'a8', idx: 4, stars: [3, 3, 3, 3] })); sessionStorage.setItem('chess-trainer:basics-lesson', JSON.stringify('a8')); }")
        pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)
        tap(pg, 'e4')
        r.check(exercise(pg) == 'a8.5' and said in info(pg) and not pg.evaluate("document.querySelector('#basics-board').outerHTML.includes('224, 108, 95')"), f'pick {lang}: an empty square tapped in "tap the pieces" says so', f'{exercise(pg)} {info(pg)[:60]}')
        ctx.close()
    ctx, pg = placement_run(b, [], 'placement-all')
    res = pg.locator('.basics-placement').inner_text()
    r.check('6/6' in res and pg.locator('.basics-placement button.primary', has_text='openings').count() == 1, 'placement: all right, the openings are suggested', res[:120])
    r.shot(pg, 'basics-placement-all')
    stored = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:basics') || '{}')")
    r.check('a15.1' in stored and 'a16.1' not in stored, 'placement: the lessons before the game are marked as known', str(len(stored)))
    pg.locator('.basics-placement button.primary').click(); time.sleep(0.6)
    r.check(pg.locator('.opening-picker').count() == 1, 'placement: "To the openings" opens the opening picker')
    ctx.close()
    ctx, pg = placement_run(b, ['p3', 'p5'], 'placement-check')
    res = pg.locator('.basics-placement').inner_text()
    r.check('4/6' in res and 'out of check' in res, 'placement: two missed, start with the first of their lessons (out of check)', res[-160:])
    stored = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:basics') || '{}')")
    r.check('a9.1' in stored and 'a10.1' not in stored, 'placement: the lessons before it are marked, not the one to learn')
    pg.locator('.basics-placement button.primary').click(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.4)
    r.check(exercise(pg) == 'a10.1', 'placement: the button opens that lesson', str(exercise(pg)))
    pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
    r.check('out of check' in pg.locator('.basics-pick').inner_text(), 'placement: the map goes on from there')
    first = pg.locator('.basics-node').first.inner_text()
    r.check('✓' in first and '★' not in first, 'placement: a lesson known from the test says so, without stars', first.replace(chr(10), ' | ')[-60:])
    ctx.close()
    ctx, pg = placement_run(b, ['p6'], 'placement-fork')
    res = pg.locator('.basics-placement').inner_text()
    r.check('5/6' in res and 'The knight fork' in res and pg.locator('.basics-placement button', has_text='openings').count() == 0, 'placement: only the fork missed, the lesson on the knight fork', res[-160:])
    # (the map had lesson 16 as "Start here", the first one not done)
    pg.locator('.basics-placement button', has_text='Lessons').click(); pg.wait_for_selector('.basics-path'); pick = pg.locator('.basics-pick').inner_text()
    r.check('The knight fork' in pick and 'Start here' in pick, 'placement: back on the map without starting, the same lesson is offered', pick.replace(chr(10), ' | ')[:160])
    pg.reload(); pg.wait_for_selector('.basics-path')
    r.check('The knight fork' in pg.locator('.basics-pick').inner_text(), 'placement: and after a reload')
    ctx.close()


def solve(pg, ex, tag):
    """Plays an exercise of the dump (lessons.py's own loop, for one)."""
    before = exercise(pg)
    if ex.get('pre'): time.sleep(1.0)
    for st in ex['steps']:
        if st.startswith('tap:'): tap(pg, st[4:])
        elif st.startswith('choose:'): pg.locator('.basics .panel-buttons button').nth(ex['options'].index(st[7:])).click(); time.sleep(0.3)
        else: move(pg, st, 1.1 if ex['kind'] == 'line' or ex['game'] else 0.45)
    return wait_until(lambda: phase_solved(pg) or pg.locator('.basics-done').count() > 0 or exercise(pg) != before, 4)  # as in the lessons' loop


def text_of(pg, sel):
    loc = pg.locator(sel)
    return loc.first.inner_text().replace('\n', ' ') if loc.count() else ''


@section('mix')
def mix(b):
    """The mixed practice: after a lesson of track B, six puzzles of its motifs; and the card "ready for the openings"."""
    b1 = next(l for l in LESSONS if l['id'] == 'b1')
    done = {e['id']: {'best': 3, 'at': 1, 'tries': 1} for e in b1['exercises']}
    done[b1['exercises'][-1]['id']]['best'] = 1  # one puzzle missed: it comes back first
    # on a short phone, in every language: the line of where it comes from, and no scroll inside the panel
    for lang in ('he', 'en', 'es'):
        ctx, pg = open_basics(b, f'mix-phone-{lang}', 375, 667, True, lang=lang)
        pg.evaluate("p => localStorage.setItem('chess-trainer:basics', JSON.stringify(p))", done); pg.reload(); pg.wait_for_selector('.basics-path, .basics'); time.sleep(0.4)
        if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
        pg.locator('.basics-today-row').first.click(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.6)
        got = pg.evaluate("(() => { const a = document.querySelector('.basics aside'), f = document.querySelector('.basics-mix-from'); return [document.querySelector('.basics').dataset.exercise, !!f && f.getBoundingClientRect().bottom <= document.querySelector('.tabs').getBoundingClientRect().top, a.scrollHeight - a.clientHeight]; })()")
        r.check(got[0].startswith('mix') or got[0].startswith('b'), f'mix {lang}: the practice opened', got[0])
        r.check(got[1] and got[2] <= 1, f'mix {lang} 375x667: where the puzzle comes from in view, no scroll in the panel', str(got))
        ctx.close()
    ctx, pg = open_basics(b, 'mix')
    pg.evaluate("p => localStorage.setItem('chess-trainer:basics', JSON.stringify(p))", done)
    pg.reload(); pg.wait_for_selector('.basics-path, .basics'); time.sleep(0.4)
    if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
    row = pg.locator('.basics-today-row', has_text='Mixed practice')
    r.check(row.count() == 1, 'mix: after a lesson of track B, the today card offers the mixed practice')
    row.click(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.3)
    ids = []
    for n in range(6):
        ex_id = exercise(pg); ids.append(ex_id)
        ex = POOL.get(ex_id) or next((e for l in LESSONS for e in l['exercises'] if e['id'] == ex_id), None)
        # where the puzzle comes from, in its slot (it was empty under the status line)
        r.check('From the lesson: ' in text_of(pg, '.basics-mix-from'), f'mix: puzzle {n + 1} says the lesson it comes from', text_of(pg, '.basics-mix-from'))
        ok = ex is not None and solve(pg, ex, 'mix')
        r.check(ok, f'mix: puzzle {n + 1} ({ex_id}) solved', info(pg))
        if not ok: break
        if n < 5: next_exercise(pg, ex_id)
    r.check(b1['exercises'][-1]['id'] in ids, 'mix: the puzzle missed in the lesson comes back', str(ids))
    ctx2, p2 = open_basics(b, 'mix-link')
    p2.evaluate("p => localStorage.setItem('chess-trainer:basics', JSON.stringify(p))", done); p2.reload(); p2.wait_for_selector('.basics-path, .basics'); time.sleep(0.4)
    if not p2.locator('.basics-path').count(): p2.locator('.basics-back').click(); p2.wait_for_selector('.basics-path')
    p2.locator('.basics-today-row', has_text='Mixed practice').click(); p2.wait_for_selector('.basics-mix-from'); p2.locator('.basics-mix-from button').click(); time.sleep(0.6)
    r.check(exercise(p2) and not exercise(p2).startswith('mix') and p2.locator('.basics-title').count() == 1, 'mix: its link opens the lesson', str(exercise(p2)))
    ctx2.close()
    r.check(len(set(ids)) == 6 and sum(i.startswith('mix:') for i in ids) >= 4, 'mix: six different puzzles, most of them new', str(ids))
    days = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:active-days') || '[]')")
    r.check(wait_until(lambda: pg.locator('.basics-done').count() > 0, 3) and len(days) == 1, 'mix: done, and a day of Basics for the streak', str(days))
    # every lesson of track B done: on to the openings
    all_b = {e['id']: {'best': 2, 'at': 1, 'tries': 1} for l in LESSONS if l['id'].startswith('b') for e in l['exercises']}
    pg.evaluate("p => localStorage.setItem('chess-trainer:basics', JSON.stringify(p))", all_b)
    pg.reload(); pg.wait_for_selector('.basics'); time.sleep(0.4)
    if not pg.locator('.basics-path').count(): pg.locator('.basics-back').click(); pg.wait_for_selector('.basics-path')
    r.check(pg.locator('.basics-ready').count() == 1, 'mix: track B done, the card "ready for the openings"')
    pg.locator('.basics-ready button').click(); time.sleep(0.6)
    r.check(pg.locator('.learn').count() == 1 and pg.locator('.basics-path').count() == 0, 'mix: it opens the openings')
    ctx.close()


@section('moments')
def moments(b):
    """After a game against the bot (Fool's mate given away): the moment is found, solved as "find it yourself" (the move
    played refuted on the board, the hint in three steps), linked to its lesson, and saved in My mistakes with the link."""
    def fools_mate(tag):
        ctx, pg = open_basics(b, tag)
        open_lesson(pg, 'Your first full game')
        status = lambda: pg.locator('.basics .status-text').inner_text()
        # Fool's mate: f3, and after e5 (or e6) g4 allows Qh4#; the bot does not always answer e5, so a game is started
        # again until it does
        for _ in range(25):
            move(pg, 'f2f3', 0.3)
            wait_until(lambda: status() == 'Your move' and pg.locator('.basics .status .pill').inner_text() == 'Move 2', 15)
            time.sleep(0.8)  # the bot's piece is on its square once it has moved there
            if pg.locator('#basics-board [data-square=e5] [data-piece=bP], #basics-board [data-square=e6] [data-piece=bP]').count(): break
            resign(pg)
            pg.locator('.basics .panel-buttons button', has_text='Play again').click(); time.sleep(0.6)
        r.check(pg.locator('#basics-board [data-square=f3] [data-piece=wP]').count() == 1, 'moments: a game with f3 and e5 (or e6)')
        move(pg, 'g2g4', 0.5)
        if status() == 'Sure?':  # the safety question at the low levels: the mate is allowed anyway
            pg.locator('.basics .panel-buttons button', has_text='Play it anyway').click(); time.sleep(0.3)
        wait_until(lambda: status() != 'The bot is thinking…', 15)
        if not pg.locator('.basics .panel-buttons button', has_text='Play again').count() and not pg.locator('.basics-moments-go').count():
            resign(pg)
        r.check(wait_until(lambda: pg.locator('.basics-moments-go').count() > 0, 60), 'moments: "Find it yourself" after the game', info(pg))
        return ctx, pg
    ctx, pg = fools_mate('moments')
    r.check('1 moment to look at again' in info(pg), 'moments: one moment, counted on the end card', info(pg))
    pg.locator('.basics-moments-go').click(); time.sleep(0.5)
    r.check('In the game you played the move of the red arrow (g4)' in info(pg), 'moments: the position before the move, and the move played', info(pg))
    r.check(pg.locator('#basics-board svg [stroke], #basics-board svg polygon').count() > 0, 'moments: the move played is drawn')
    move(pg, 'g2g4', 1.4)  # the move played: the bot's answer on the board, then why
    r.check('checkmate' in info(pg).lower() and pg.locator('#basics-board [data-square=h4] [data-piece=bQ]').count() == 1, 'moments: the move played is answered by the mate, and said why', info(pg))
    pg.locator('.basics .panel-buttons button.primary').click(); time.sleep(0.3)
    hint = lambda: (time.sleep(0.4), pg.locator('.basics .panel-buttons button', has_text='Hint').click())  # past the double-tap guard
    hint(); time.sleep(0.3)
    r.check('Defend first' in info(pg), 'moments: hint 1, a sentence', info(pg))
    hint(); time.sleep(0.3)
    m = re.search(r'Look at the piece on ([a-h][1-8])', info(pg))
    r.check(bool(m), 'moments: hint 2, the piece', info(pg))
    saved = pg.evaluate("(JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]')).filter(m => m.repertoire === 'basics' && m.source === 'engine')")
    r.check(len(saved) == 1 and saved[0]['played'] == 'g4' and saved[0].get('lesson') == 'b6', 'moments: saved in My mistakes, with its lesson', str(saved))
    hint(); time.sleep(0.3)
    r.check(pg.locator('#basics-board svg line, #basics-board svg path').count() > 0 or 'arrow' in info(pg), 'moments: hint 3, the arrow')
    if m and saved:
        to = re.findall(r'[a-h][1-8]', saved[0]['correct'])[-1] if re.findall(r'[a-h][1-8]', saved[0]['correct']) else None
        if to: move(pg, m.group(1) + to, 0.6)
    r.check(phase_solved(pg) and 'In the game you played the pawn to g4. After this move' in info(pg), 'moments: found, then why the move played was not good', info(pg))
    link = pg.locator('.basics .panel-buttons .basics-lesson-link')  # under the buttons: the text slot above may be full
    r.check(link.count() == 1 and 'Defending against threats' in link.inner_text(), 'moments: the link to its lesson')
    r.check(pg.locator('.basics .panel-buttons button', has_text='The game').count() == 1, 'moments: back to the game')
    link.click(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.4)
    r.check(pg.locator('.basics-title').inner_text() == 'Defending against threats', 'moments: the link opens the lesson', pg.locator('.basics-title').inner_text())
    # My mistakes: from a game against the bot, the move played, and the link after the answer
    pg.locator('.tabs [data-tab=drill]').click(); time.sleep(0.8)
    pg.locator('.practice .segmented button').nth(1).click(); time.sleep(0.8)
    r.check('From a game against the bot' in pg.locator('.drill-meta').inner_text(), 'moments: My mistakes says where it is from')
    r.check('In the game you played g4' in pg.locator('.panel-info').first.inner_text(), 'moments: and the move played')
    pg.locator('.panel-buttons button', has_text='Show answer').click(); time.sleep(0.5)
    dl = pg.locator('.drill-lesson')
    r.check(dl.count() == 1 and 'Defending against threats' in dl.inner_text(), 'moments: the link to the lesson in My mistakes')
    dl.click(); time.sleep(1)
    r.check(pg.locator('.basics-title').count() == 1 and pg.locator('.basics-title').inner_text() == 'Defending against threats', 'moments: it opens the lesson in Learn')
    ctx.close()
    # the review of the same game: its big mistake is the moment, in practice already, not a second position
    ctx, pg = fools_mate('moments-review')
    pg.locator('.basics button', has_text='Review this game').first.click(); pg.wait_for_selector('.game-review-head', timeout=15000)
    practice = lambda: pg.locator('.branch-added', has_text='added to practice').count()
    add = lambda: pg.locator('button:visible', has_text='to practice').count()
    wait_until(lambda: practice() or add(), 90)
    r.check(practice() == 1 and add() == 0, 'moments: the review of the game says its mistake is in practice already')
    rows = pg.evaluate("(JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]')).map(m => m.repertoire + ' ' + m.played)")
    r.check(rows == ['basics g4'], 'moments: one entry in My mistakes for it', str(rows))
    # "Practice" there starts with it, before the positions that were waiting
    pg.evaluate("""() => { const k = 'chess-trainer:mistakes', l = JSON.parse(localStorage.getItem(k)); l.unshift({ fen: 'rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR w KQkq - 2 3', played: 'a3', correct: 'e3', source: 'book', repertoire: 'london', at: 1, box: 0, due: 1 }); localStorage.setItem(k, JSON.stringify(l)); }""")
    pg.locator('.branch-added button').first.click(); pg.wait_for_selector('.drill-meta', timeout=15000); time.sleep(0.6)
    said = pg.locator('.practice .panel-info').inner_text()
    r.check('From a game against the bot' in said and 'g4' in said, 'moments: "Practice" in the review starts with that position', said[:160])
    ctx.close()


@section('offline')
def offline(b):
    ctx, pg = open_basics(b, 'offline')
    pg.evaluate('navigator.serviceWorker ? navigator.serviceWorker.ready.then(() => true) : false')
    open_lesson(pg, 'The rook'); time.sleep(0.6)
    pg.reload(); pg.wait_for_selector('.basics'); time.sleep(2)  # the lesson's code is kept by the service worker
    ctx.set_offline(True)
    pg.reload()
    r.check(pg.wait_for_selector('#basics-board [data-square=e2] [data-piece]', timeout=15000) is not None, 'offline: the lesson loads')
    move(pg, 'e2e7', 0.5)
    r.check(phase_solved(pg), 'offline: an exercise is solved')
    ctx.close()


@section('link')
def link(new_context):
    """A link to Basics (the posts): someone new lands on the first exercise of the first lesson, as the post showed;
    one who has solved an exercise, on the map; Back to the map, or a reload, stays there."""
    for lang, w, h, mobile in (('he', 375, 740, True), ('en', 1280, 850, False), ('es', 360, 640, True)):
        ctx = new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile)
        pg = ctx.new_page(); r.watch(pg, f'link-{lang}')
        pg.goto(f'{a.url}/?lang={lang}&basics=1&utm_source=fb-teachers'); pg.wait_for_selector('.basics', timeout=60000); time.sleep(1)
        r.check(pg.locator('.basics-path').count() == 0 and pg.locator('#basics-board').count() == 1, f'link {lang}: someone new lands in the first lesson, not the map')
        title = pg.locator('.basics-title').inner_text() if pg.locator('.basics-title').count() else ''
        r.check(title != '', f'link {lang}: the lesson has its title', title)
        start = pg.locator('#basics-board [data-square=e2] [data-piece]')
        r.check(start.count() == 1 or pg.locator('.basics-intro-title').count() == 1, f'link {lang}: the first exercise (the rook) or its opening card is shown')
        pg.reload(wait_until='domcontentloaded'); pg.wait_for_selector('.basics', timeout=60000); time.sleep(0.8)
        r.check(pg.locator('#basics-board').count() == 1, f'link {lang}: a reload keeps the lesson')
        pg.go_back(); time.sleep(0.8)
        if pg.locator('.basics-path').count() == 0:  # the lesson was the first entry of the tab: its own Back button
            back = pg.locator('.basics-back').first
            if back.count(): back.click(); time.sleep(0.8)
        on_map = pg.locator('.basics-path').count() == 1
        r.check(on_map, f'link {lang}: Back goes to the map')
        if on_map:
            pg.reload(wait_until='domcontentloaded'); pg.wait_for_selector('.basics-path, .basics', timeout=60000); time.sleep(0.8)
            r.check(pg.locator('.basics-path').count() == 1, f'link {lang}: after Back, a reload stays on the map')
        ctx.close()
    # one who has already solved an exercise: the map, as before
    ctx = new_context(locale='en-US', viewport={'width': 375, 'height': 740}, is_mobile=True, has_touch=True)
    ctx.add_init_script("localStorage.setItem('chess-trainer:basics', JSON.stringify({'a1.1': {best: 3, at: 1, tries: 1}}))")
    pg = ctx.new_page(); r.watch(pg, 'link-started')
    pg.goto(f'{a.url}/?lang=en&basics=1'); pg.wait_for_selector('.basics-path', timeout=60000)
    r.check(pg.locator('#basics-board').count() == 0, 'link: one who has started lands on the map')
    ctx.close()



@section('order')
def order(b):
    """Lesson 1 opens with the king since 29.12.2026 (a1.6 was sixth). A device that began it in the old order is asked the
    king, then goes on where it stopped: what it solved is not asked again, its stars stay, and a finished lesson is finished."""
    a1 = next(l for l in LESSONS if l['id'] == 'a1'); ids = [e['id'] for e in a1['exercises']]
    r.check(ids[0] == 'a1.6' and sorted(ids) == [f'a1.{n}' for n in range(1, 9)], 'order: lesson 1 begins with the king, its exercises the same ones', str(ids))
    for name, done, at, want in (
        ('three solved, the tab still open', ['a1.1', 'a1.2', 'a1.3'], 3, ['a1.6', 'a1.4', 'a1.5', 'a1.7', 'a1.8']),
        ('three solved, a new tab', ['a1.1', 'a1.2', 'a1.3'], None, ['a1.6', 'a1.4', 'a1.5', 'a1.7', 'a1.8']),
        ('six solved', ['a1.1', 'a1.2', 'a1.3', 'a1.4', 'a1.5', 'a1.6'], 6, ['a1.7', 'a1.8'])):
        ctx, pg = open_basics(b, 'order', 375, 667, True)
        pg.evaluate("""([ids, at]) => { localStorage.setItem('chess-trainer:basics', JSON.stringify(Object.fromEntries(ids.map(i => [i, { best: 2, at: 1, tries: 1 }]))));
          if (at !== null) sessionStorage.setItem('chess-trainer:basics-at', JSON.stringify({ id: 'a1', idx: at, stars: Array(at).fill(2) })); sessionStorage.setItem('chess-trainer:basics-lesson', '"a1"'); }""", [done, at])
        pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)
        asked = []
        for _ in range(8):
            asked.append(exercise(pg)); solve(pg, next(e for e in a1['exercises'] if e['id'] == asked[-1]), 'order')
            if pg.locator('.lesson-done').count(): break
            next_exercise(pg, asked[-1])
        kept = pg.evaluate("Object.values(JSON.parse(localStorage.getItem('chess-trainer:basics'))).map(v => v.best).sort()")
        r.check(asked == want and pg.locator('.lesson-done').count() == 1 and kept == [2] * len(done) + [3] * len(want), f'order: {name}: the king if it was not solved, then only what was left, to the end card', f'{asked} {kept}')
        ctx.close()
    ctx, pg = open_basics(b, 'order-done')
    pg.evaluate("ids => localStorage.setItem('chess-trainer:basics', JSON.stringify(Object.fromEntries(ids.map(i => [i, { best: 3, at: 1, tries: 1 }]))))", ids); pg.reload(); pg.wait_for_selector('.basics-path')
    r.check(pg.locator('.basics-node.done').count() == 1 and 'The rook' in pg.locator('.basics-pick').inner_text(), 'order: a lesson 1 finished before stays finished', pg.locator('.basics-pick').inner_text()[:40])
    ctx.close()


@section('hints')
def hints(b):
    """The first hint of an exercise with no sentence written for it (67 of them): it repeated the exercise's own words; now
    the board shows it at once (the square, the piece). A quick double tap: its second tap is not taken by the button that
    has just come in place of the one pressed."""
    ctx, pg = open_basics(b, 'hints', 375, 740, True)
    open_lesson(pg, 'The goal and the board')
    for ex_id, sq in (('a1.6', 'e1'), ('a1.1', 'e4'), ('a1.2', 'd5')):
        tap(pg, sq); next_exercise(pg, ex_id)
    r.check(exercise(pg) == 'a1.3', 'hints: at the corner square h8', exercise(pg))
    pg.locator('.basics .panel-buttons button', has_text='Hint').click(); time.sleep(0.4)
    said = info(pg)
    outlined = pg.evaluate("(() => { const s = document.querySelector('#basics-board [data-square=h8]'); return getComputedStyle(s).boxShadow + getComputedStyle(s).outline })()")
    r.check('Look at the square h8' in said and 'Tap the corner square' not in said.split('Look')[1:][0] if 'Look' in said else False, 'hints: no hint written, the first one names the square (not the exercise again)', said[:120])
    r.check(outlined not in ('none0px none rgb(0, 0, 0)', ''), 'hints: and the square is shown on the board', outlined[:80])
    tap(pg, 'h8'); time.sleep(0.4)
    stars = pg.locator('.basics .status-text .stars').get_attribute('aria-label')
    r.check(stars == '2 stars of 3', 'hints: it costs what a first hint costs (2 stars)', stars)
    ctx.close()
    # a move to find, no sentence written (the rook to the star in two moves): the piece first, at a first hint's cost;
    # then its arrow, the full hint (the arrow at once showed the answer for the price of a first hint)
    ctx, pg = open_basics(b, 'hints-move', 1280, 850)
    open_lesson(pg, 'The rook')
    a2 = next(l for l in LESSONS if l['id'] == 'a2')
    for ex in a2['exercises'][:5]:
        before = exercise(pg)
        for st in ex['steps']: move(pg, st, 0.6)
        wait_until(lambda: phase_solved(pg), 4); next_exercise(pg, before)
    arrows = lambda: pg.evaluate("document.querySelector('#basics-board svg[viewBox=\"0 0 2048 2048\"]')?.children.length ?? 0")
    r.check(exercise(pg) == 'a2.6' and arrows() == 0, 'hints: at the star in two moves, no arrow', exercise(pg))
    pg.locator('.basics .panel-buttons button', has_text='Hint').click(); time.sleep(0.4)
    r.check('Look at the piece on a1' in info(pg) and arrows() == 0, 'hints: no sentence written: the first hint names the piece, no arrow yet', info(pg)[:90])
    pg.locator('.basics .panel-buttons button', has_text='Hint').click(); time.sleep(0.4)
    r.check(arrows() > 0 and 'blue arrow' in info(pg), 'hints: the second one draws its arrow', f'{arrows()} {info(pg)[:80]}')
    ctx.close()
    ctx, pg = open_basics(b, 'hints-double', 1280, 850)
    open_lesson(pg, 'The goal and the board')
    a1 = next(l for l in LESSONS if l['id'] == 'a1')
    for ex in a1['exercises'][:-1]:  # all but the last question, solved
        before = exercise(pg)
        for st in ex['steps']:
            if st.startswith('tap:'): tap(pg, st[4:])
            elif st.startswith('choose:'): pg.locator('.basics .panel-buttons button').nth(ex['options'].index(st[7:])).click(); time.sleep(0.3)
        wait_until(lambda: phase_solved(pg), 4); next_exercise(pg, before)
    last = a1['exercises'][-1]
    r.check(exercise(pg) == last['id'], 'hints: at the last question', exercise(pg))
    btn = pg.locator('.basics .panel-buttons button').nth(last['options'].index(last['steps'][-1][7:]))
    box = btn.bounding_box(); x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    pg.mouse.click(x, y); pg.wait_for_timeout(450); pg.mouse.click(x, y); time.sleep(0.8)  # tapped twice "to be sure", half a second apart
    r.check(pg.locator('.basics-done').count() == 1, 'hints: the last answer tapped twice: the end card stays ("Again", come in its place, not pressed)', exercise(pg) + ' ' + info(pg)[:60])
    pg.locator('.basics .panel-buttons button', has_text='Again').click(); time.sleep(0.6)
    r.check(exercise(pg) == 'a1.6' and pg.locator('.basics-done').count() == 0, 'hints: "Again" pressed on purpose begins the lesson anew', exercise(pg))
    ctx.close()


@section('slips')
def slips(b):
    """Small slips: what a tap too soon does, a line started over, a blocked pawn war, a wrong piece of the placement test."""
    def at(pg, lid, i):
        pg.evaluate("([l, i]) => { sessionStorage.setItem('chess-trainer:basics-lesson', JSON.stringify(l)); sessionStorage.setItem('chess-trainer:basics-at', JSON.stringify({ id: l, idx: i, stars: Array(i).fill(3) })) }", [lid, i])
        pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)
    button = lambda pg, name: pg.locator('.basics .panel-buttons button', has_text=name)
    piece = lambda pg, sq: pg.locator(f'#basics-board [data-square={sq}] [data-piece]').count()
    ctx, pg = open_basics(b, 'slips')
    # the pawn war, every way blocked
    at(pg, 'a7', 8)
    for u in ('b2b3', 'd2d3', 'c2c4', 'd3c4', 'b3b4'): move(pg, u, 1.3) if piece(pg, u[:2]) else None
    blocked = pg.evaluate("[...document.querySelectorAll('#basics-board [data-piece=wP]')].length")
    if 'no move left' not in info(pg): r.note(f'  (the pawns were not all blocked this way: {blocked} left, {info(pg)[:80]})')
    else: r.check(button(pg, 'Try again').count() == 1, 'slips: the pawn war with no move left is said, and tried again', info(pg)[:120])
    # a wrong answer, and a tap half a moment later where "Try again" came: the why stays
    q = next((l['id'], n, e) for l in LESSONS for n, e in enumerate(l['exercises']) if e['kind'] == 'choice' and l['id'] == 'a11')
    at(pg, q[0], q[1]); wrong = next(o for o in q[2]['options'] if f'choose:{o}' != q[2]['steps'][0])
    pg.locator('.basics .panel-buttons button').nth(q[2]['options'].index(wrong)).click()
    pg.evaluate("() => { const b = document.querySelector('.basics .panel-buttons button.primary'); if (b) b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: 900, clientY: 700 })); }")
    time.sleep(0.2); r.check(button(pg, 'Try again').count() == 1 and pg.locator('.basics .feedback').count() == 1, 'slips: a tap right after a wrong answer does not wipe the why', info(pg)[:100])
    time.sleep(0.4); button(pg, 'Try again').click(); time.sleep(0.3)
    r.check(button(pg, 'Try again').count() == 0, 'slips: and a moment later "Try again" does', info(pg)[:80])
    # a line: after its first move and a wrong second one, "Try again" stays there, "Start over" goes to its start
    at(pg, 'b11', 1); move(pg, 'e1e8', 1.4); move(pg, 'e8e4', 1.6)
    r.check('h6' in info(pg), 'slips: a line, a wrong second move', info(pg)[:120])
    button(pg, 'Try again').click(); time.sleep(0.6); there = piece(pg, 'e8')
    button(pg, 'Start over').click(); time.sleep(0.6)
    r.check(there == 1 and piece(pg, 'e1') == 1 and piece(pg, 'g8') == 1, 'slips: "Try again" goes on from that move, "Start over" from the line\'s first', f'{there} {piece(pg, "e1")}')
    move(pg, 'e1e8', 1.4); move(pg, 'e8e4', 1.6); button(pg, 'Try again').click(); time.sleep(0.6)
    move(pg, 'e8h5', 1.4); move(pg, 'h5e8', 1.0)
    kept = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]').map(m => [m.fen.split(' ')[0], m.played, m.correct])")
    r.check(kept == [['4Q3/6pk/8/8/8/8/qr4PP/7K', 'Qe4+', 'Qh5+']], 'slips: My mistakes keeps the position where the move was missed', str(kept))
    # the bot: no resigning before a game; a level chosen before the first move brings its take-backs
    at(pg, 'a16', 0)
    r.check(button(pg, 'Resign').is_disabled(), 'slips: no game yet, nothing to resign')
    pg.locator('.basics-level-select').select_option('600'); time.sleep(0.3)
    move(pg, 'e2e4', 0.3); wait_until(lambda: button(pg, 'Undo').is_enabled(), 20); time.sleep(0.4); button(pg, 'Undo').click(); time.sleep(0.5)
    move(pg, 'd2d4', 0.3); wait_until(lambda: pg.locator('.basics .status-text').inner_text() == 'Your move', 20); time.sleep(0.4)
    r.check(button(pg, 'Undo').is_disabled(), 'slips: the bot at 600, chosen before the game: one take-back')
    ctx.close()
    # the placement test: the white king is not an answer; the black one is, with its own why
    ctx, pg = open_basics(b, 'slips-placement')
    pg.evaluate("() => sessionStorage.setItem('chess-trainer:basics-lesson', JSON.stringify('placement'))"); pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.5)
    tap(pg, 'e1'); r.check('Tap a black piece' in info(pg) and 'nobody protects' in info(pg), 'slips: the placement test: a tap on White\'s king is not an answer', info(pg)[:100])
    tap(pg, 'g8'); r.check('A king is never taken' in info(pg), 'slips: and on Black\'s king: a king is never taken', info(pg)[:100])
    ctx.close()


@section('learnview')
def learnview(b):
    """What Learn opens on when it was never chosen on this device: Basics for who did something there and chose no opening
    (a new device after a sign-in, a backup restored, a game against the bot first); a choice and a link always win."""
    PROGRESS = {'basics': {'a1.1': {'best': 3, 'at': 1, 'tries': 1}}}
    MISTAKE = {'mistakes': [{'fen': '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'played': 'h3', 'correct': 'Ra8#', 'source': 'basics', 'repertoire': 'basics', 'at': 1, 'box': 0, 'due': 1}]}
    VIEW = """(() => document.querySelector('.welcome') ? 'welcome' : document.querySelector('.opening-picker') ? 'picker' : document.querySelector('.basics-path') ? 'map' : document.querySelector('.basics') ? 'lesson' : document.querySelector('.learn-header') ? 'openings' : '')()"""
    def opened(tag, seed, path='/?lang=en'):
        ctx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, first_visit=True)
        ctx.add_init_script("(s => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem('chess-trainer:' + k, JSON.stringify(v)); })(" + json.dumps(seed) + ")")
        pg = ctx.new_page(); r.watch(pg, f'learnview-{tag}'); pg.goto(a.url + path); view(pg)
        return ctx, pg
    view = lambda pg: (wait_until(lambda: pg.evaluate(VIEW) != '', 20), time.sleep(0.4), pg.evaluate(VIEW))[2]
    kept = lambda pg: pg.evaluate("localStorage.getItem('chess-trainer:learn-view')")
    for tag, seed, path, want in (
        ('a new visitor', {}, '/?lang=en', 'welcome'),
        ('Basics progress only', PROGRESS, '/?lang=en', 'map'),
        ('a position of Basics in My mistakes only', MISTAKE, '/?lang=en', 'map'),
        ('openings chosen, and Basics progress', {**PROGRESS, 'openings-chosen': True, 'guide-dismissed': True}, '/?lang=en', 'openings'),
        ('a hidden opening, and Basics progress', {**PROGRESS, 'hidden-repertoires': ['london'], 'guide-dismissed': True}, '/?lang=en', 'openings'),
        ('moves learned in Play, no opening chosen, and the bot once', {'basics': {'a16.1': {'best': 1, 'at': 1, 'tries': 1}}, 'learned': {'london': {'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq -': 'Bf4'}}}, '/?lang=en', 'welcome'),
        ('a branch added, and Basics progress', {**PROGRESS, 'custom-lines': {'london': [{'moves': 'd4 d5', 'dev': '1...d5', 'at': 1000}]}}, '/?lang=en', 'picker'),
        ('a mistake of an opening, and Basics progress', {**PROGRESS, 'mistakes': [{'fen': 'rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR w KQkq - 2 3', 'played': 'a3', 'correct': 'e3', 'source': 'book', 'repertoire': 'london', 'at': 1, 'box': 0, 'due': 1}]}, '/?lang=en', 'picker'),
        ('puzzles and a game in My mistakes, and Basics progress', {**PROGRESS, 'learned': {}, 'mistakes': [{'fen': 'rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR w KQkq - 2 3', 'played': 'a3', 'correct': 'e3', 'source': 'engine', 'repertoire': 'chesscom', 'at': 1, 'box': 0, 'due': 1}]}, '/?lang=en', 'map'),
        ('the openings chosen in the switch, and Basics progress', {**PROGRESS, 'learn-view': 'openings'}, '/?lang=en', 'picker'),
        ('Basics chosen in the switch, and openings', {'learn-view': 'basics', 'openings-chosen': True}, '/?lang=en', 'map'),
        ('a damaged choice, and Basics progress', {**PROGRESS, 'learn-view': 'x'}, '/?lang=en', 'map'),
        ('a shared line, and Basics progress', {**PROGRESS, 'guide-dismissed': True}, '/?lang=en&line=london%2Fx', 'openings'),
        ('a link to Basics, and openings chosen', {**PROGRESS, 'learn-view': 'openings', 'openings-chosen': True}, '/?lang=en&basics=1', 'map')):
        ctx, pg = opened(tag, seed, path)
        got = view(pg)
        r.check(got == want, f'learnview: {tag}: {want}', got)
        if tag == 'Basics progress only':
            r.check(kept(pg) is None, 'learnview: and that is not stored as a choice', str(kept(pg)))
            pg.locator('.learn-switch button').nth(0).click(); time.sleep(0.3)
            r.check(kept(pg) == '"basics"', 'learnview: a tap on the view already shown is a choice, kept', str(kept(pg)))
            pg.locator('.learn-switch button').nth(1).click(); time.sleep(0.3); pg.reload()
            r.check(view(pg) in ('picker', 'openings') and kept(pg) == '"openings"', 'learnview: the openings chosen stay after a reload', f'{view(pg)} {kept(pg)}')
        ctx.close()
    # the bot first, from Play: then Learn opens on Basics
    def play_and_resign(pg):
        pg.wait_for_selector('#basics-board [data-square=e2] [data-piece]', timeout=20000); time.sleep(0.5)
        move(pg, 'e2e4', 0.3); wait_until(lambda: pg.locator('.basics .status-text').inner_text() == 'Your move', 25); resign(pg)
        wait_until(lambda: pg.locator('.basics-done').count() > 0, 10)
    ctx, pg = opened('play', {})
    pg.click('[data-tab=play]'); pg.wait_for_selector('.play-choice'); pg.locator('.play-option.primary').first.click(); play_and_resign(pg)
    pg.click('[data-tab=learn]')
    r.check(view(pg) in ('map', 'lesson'), 'learnview: a first game against the bot in Play, then Learn: Basics', view(pg))
    ctx.close()
    # the same game tried from My games (no games there): Learn opens on what it did before, for a new visitor and for a player
    for tag, seed, want in (('a new visitor', {}, 'welcome'), ('a player', {'openings-chosen': True, 'guide-dismissed': True}, 'openings')):
        ctx, pg = opened(f'mygames {tag}', seed)
        pg.route('https://api.chess.com/pub/player/**', lambda route: route.fulfill(status=200, body='{"archives": []}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
        pg.click('[data-tab=review]'); pg.fill('.review input', 'nogames-qa'); pg.locator('.review button.primary').first.click(); pg.wait_for_selector('.review-empty', timeout=20000)
        pg.locator('.review-empty button.primary').click(); play_and_resign(pg)
        pg.click('[data-tab=drill]'); time.sleep(0.6); pg.click('[data-tab=learn]')
        r.check(view(pg) == want, f'learnview: the bot tried from My games by {tag}, then Learn: {want}', view(pg))
        pg.reload(); r.check(view(pg) == want, f'learnview: and after a reload', view(pg))
        ctx.close()


@section('missed')
def missed(b):
    """A one-move try that missed the star: why stays after the piece is back (it was gone with it, 1.6 seconds later),
    until the next move; it fits the way the piece moves; the star shows above its arrow. And the piece a pawn took is named."""
    title = lambda i: next(l for l in LESSONS if l['id'] == i)['title']
    said = lambda pg: (lambda f: f.first.inner_text().strip() if f.count() else '')(pg.locator('.basics .panel-info .feedback'))
    piece = lambda pg, sq: pg.locator(f'#basics-board [data-square={sq}] [data-piece]').count()
    for lang, w, h in (('he', 375, 667), ('en', 375, 667), ('es', 360, 640), ('he', 1366, 768), ('en', 1366, 768)):
        ctx, pg = open_basics(b, f'missed-{lang}-{w}', w, h, w < 600, lang=lang)
        pg.evaluate("sessionStorage.setItem('chess-trainer:basics-lesson', JSON.stringify('a2'))"); pg.reload(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.6)
        move(pg, 'e2e5', 0.4)
        first = said(pg)
        time.sleep(2.8)
        over = pg.evaluate("(() => { const i = document.querySelector('.basics .panel-info'); return i.scrollHeight - i.clientHeight })()")
        r.check(len(first) > 10 and said(pg) == first and piece(pg, 'e2') == 1 and over <= 1, f'missed {lang} {w}x{h}: 3 seconds on, the rook is back and why it missed is still there, whole', f'"{first}" / "{said(pg)}" {over}px hidden')
        top = pg.evaluate("""(() => { const st = document.createElement('style'); st.textContent = '#basics-board svg, #basics-board svg *, .basics-star { pointer-events: auto !important }'; document.head.append(st);
          const s = document.querySelector('.basics-star'), q = s.getBoundingClientRect(), arrows = document.querySelector('#basics-board svg[viewBox="0 0 2048 2048"]')?.children.length ?? 0;
          const e = document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2); st.remove(); return [arrows > 0, e === s] })()""")
        r.check(top == [True, True], f'missed {lang} {w}x{h}: the arrow is drawn, and the star is above its head', str(top))
        if lang == 'he': r.shot(pg, f'basics-missed-{w}')
        move(pg, 'e2e7', 0.4)
        r.check(said(pg) == '' and phase_solved(pg), f'missed {lang} {w}x{h}: gone with the next move', said(pg))
        ctx.close()
    ctx, pg = open_basics(b, 'missed-pieces')
    for lesson, uci, want in (('a2', 'e2e8', 'Too far'), ('a3', 'c1e3', 'further along the same diagonal'), ('a3', 'c1b2', 'which diagonal'), ('a5', 'g1h3', 'Look for an L'), ('a9', 'd4e4', 'which line')):
        open_lesson(pg, title(lesson)); move(pg, uci, 2.4)
        r.check(want in said(pg) and 'row' not in said(pg) and 'column' not in said(pg), f'missed: {uci} in {lesson} is answered in the way its piece moves', said(pg))
    # the same miss again: told again to a screen reader (the live region changes, though the words are the same)
    live = lambda: pg.evaluate("[...document.querySelectorAll('[aria-live=polite]')].map(e => e.textContent).find(t => t.includes('line')) || ''")
    once = live(); move(pg, 'd4e4', 2.4); twice = live()
    r.check('which line' in once and once != twice and once.strip('\u200b') == twice.strip('\u200b'), 'missed: the same miss again is announced again', f'{once!r} {twice!r}')
    # a hint takes its place
    pg.locator('.basics .panel-buttons button', has_text='Hint').click(); time.sleep(0.3)
    r.check(said(pg) == '' and 'green arrow' in info(pg), 'missed: a hint takes its place', info(pg)[:120])
    pg.evaluate("localStorage.setItem('chess-trainer:basics', JSON.stringify(Object.fromEntries([1, 2, 3, 4, 5].map(i => ['a4.' + i, { best: 3, at: 1, tries: 1 }]))))"); pg.reload(); time.sleep(0.8)
    open_lesson(pg, title('a4'))
    r.check(exercise(pg) == 'a4.6', 'missed: at the queen against the pawns', str(exercise(pg)))
    move(pg, 'd1d6', 1.6)
    r.check('The pawn took your' in said(pg) and 'queen' in said(pg) and 'rook' not in said(pg), 'missed: a pawn took the queen: the queen is named', said(pg))
    ctx.close()


with sync_playwright() as p:
    b = p.chromium.launch()
    # a link to Basics lands someone new on the first lesson (switch.tsx); these sections test the map, as one who
    # came back to it: the link is marked as already followed in the tab. The section "link" tests the landing
    raw_context = b.new_context
    def map_context(*args, **kw):
        ctx = raw_context(*args, **kw)
        ctx.add_init_script("sessionStorage.setItem('chess-trainer:basics-link-opened', 'true')")
        return ctx
    b.new_context = map_context
    link(raw_context)
    order(b); hints(b); missed(b); learnview(b); slips(b)
    lessons(b); phone(b); keyboard(b); progress(b); skip(b); mistakes(b); bot(b); undo(b); layout(b); voice(b); playtab(b); welcome(b); placement(b); mix(b); moments(b); offline(b)
    b.close()
r.done()
