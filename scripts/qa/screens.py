"""QA: Learn extras, Practice (puzzles, my mistakes), My review, account and language, phone layouts, offline.

    python scripts/qa/screens.py [--url URL] [--only learn,puzzles,mistakes,review,empty,fits,firstload,mygames,explore,account,refresh,share,lichess,a11y,feedback,cleardevice,phone,touch,errors,lang,offline]
                                 [--chesscom USER] [--account-url URL]

The review section loads real games from Chess.com; the account panel needs a build with Firebase configured,
so by default it is checked on the live site.
"""
import json, os, pathlib, re, sys, time
from playwright.sync_api import sync_playwright
from common import (LIVE, ROOT, pgn_tools, play_settings, SHOTS, Report, args, close_sheet, current_line, hscroll, line_names, lines, manage_openings, open_opening, pick_line,
                    puzzles_by_board, shown_openings, wait_until)


def extra(p):
    p.add_argument('--chesscom', default=os.environ.get('CHESSCOM_USER', ''), help='Chess.com username for the review (or CHESSCOM_USER)')
    p.add_argument('--account-url', default=LIVE, help='a build with Firebase configured, for the account panel')


a = args('Screens QA', extra)
# the Chess.com account the review loads: given by whoever runs the checks, never written in the repository
if not a.chesscom and (not a.only or {'review', 'explore', 'touch', 'lang'} & set(a.only)):
    sys.exit('Set the Chess.com username for the review: --chesscom USER, or the CHESSCOM_USER environment variable.')
r = Report('screens')
data = lines()
SICILIAN = next(x for x in data if x['id'] == 'sicilian')
PUZZLES = puzzles_by_board()


def open_page(b, tag, locale, w, h, url=None):
    ctx = b.new_context(locale=locale, viewport={'width': w, 'height': h})
    pg = ctx.new_page()
    r.watch(pg, tag)
    pg.goto(url or a.url)
    pg.wait_for_selector('.tabs', timeout=60000)
    return ctx, pg


TABS = ['play', 'learn', 'review', 'drill']  # the scripts number the tabs this way, whatever their order on screen


def pick_lang(pg, lang):
    """The language is chosen in the account / settings panel (the last item of the tab bar)."""
    pg.click('.account-tab'); pg.click(f'.account-panel .chip[lang={lang}]'); pg.keyboard.press('Escape'); time.sleep(0.3)


def tab(pg, i):
    pg.locator(f'.tabs [data-tab={TABS[i]}]').click(); time.sleep(0.6)


def text(pg, sel):
    loc = pg.locator(sel)
    return loc.first.inner_text().replace('\n', ' ') if loc.count() else ''


def status(pg): return text(pg, '.status-text:visible')


# what the board's live region says now (BoardA11y): the verdicts too, not only the moves
LIVE_JS = "[...document.querySelectorAll('[aria-live=polite]')].map(e => e.textContent).join(' | ')"


def section(name):
    def deco(fn):
        def run(*x):
            if a.only and name not in a.only: return
            r.note(f'--- {name}')
            try: fn(*x)
            except Exception as e:
                r.check(False, f'{name}: crashed', str(e).splitlines()[0][:220]); r.shot(x[0] if hasattr(x[0], 'screenshot') else None, f'screens-{name}')
        return run
    return deco


def tour(pg, tag):
    for t in range(4):
        tab(pg, t); time.sleep(1.5)
        got = pg.locator('button:has-text("Got it"), button:has-text("\u05d4\u05d1\u05e0\u05ea\u05d9")')
        if got.count(): got.first.click()
        r.shot(pg, f'{tag}-tab{t}')
        r.check(hscroll(pg) <= 0, f'{tag}: tab {t} ({text(pg, ".tab.active")}) has no horizontal scroll')


@section('learn')
def learn(pg):
    london = data[0]['id']
    pg.click('.tabs .tab:has-text("Learn")')
    if pg.locator('button:has-text("Got it")').count(): pg.click('button:has-text("Got it")')
    open_opening(pg, london)
    r.check(pg.locator('.pick-sheet').count() == 0 and pg.locator('.line-btn .picker-btn-meta').inner_text().endswith(f"/{len(data[0]['lines'])}"), 'a row of the opening list opens it and closes the list')
    for _ in range(3): pg.click('.stepper button:has-text("Next")')
    r.check('2.Bf4' in text(pg, '.learn-move-head'), 'stepper: three times Next shows 2.Bf4')
    pg.click('.stepper button[aria-label="To the end"]')
    r.check('End of the line.' in pg.locator('.learn').inner_text(), 'stepper: to the end')
    pg.click('.stepper button[aria-label="To the start"]')
    # studying, the arrow's move played on the board steps on (both sides' moves); another one goes back, nothing is saved
    sq = lambda s: pg.click(f'#learn-board [data-square={s}]')
    mistakes = lambda: pg.evaluate("(JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]')).length")
    m0, u = mistakes(), data[0]['lines'][0]['uci']
    sq('e2'); sq('e4'); time.sleep(0.3)
    r.check(text(pg, '.learn-move-head').startswith('Starting position'), 'study: a move that is not the arrow\'s does nothing', text(pg, '.learn-move-head'))
    for m in u[:2]: sq(m[:2]); sq(m[2:4]); time.sleep(0.3)
    r.check('1...' in text(pg, '.learn-move-head') and mistakes() == m0, 'study: the arrow\'s moves played on the board step on, and nothing is saved', text(pg, '.learn-move-head'))
    pg.click('.stepper button[aria-label="To the start"]')
    # the line list: every line with its test record; a tap opens the line
    r.check(len(line_names(pg)) == len(data[0]['lines']), 'the line list has every line')
    pg.click('.line-btn')
    r.check(pg.locator('.pick-sheet .sheet-row .sheet-row-meta').count() == len(data[0]['lines']), 'and the test record of each')
    pg.locator('.pick-sheet .sheet-row').nth(2).click(); time.sleep(0.3)
    r.check(current_line(pg) == 2 and pg.locator('.pick-sheet').count() == 0, 'a line in the list opens it')
    # hide / show openings
    before = shown_openings(pg)
    r.check(before == len(data), 'the opening list has every opening', str(before))
    manage_openings(pg)
    rows = lambda: pg.locator('.manage-row input[type="checkbox"]')
    rows().nth(0).uncheck(); rows().nth(2).uncheck()
    r.check(shown_openings(pg) == before - 2, 'hiding two openings takes them off the list')
    pg.click('.tabs .tab:has-text("Play")'); pg.wait_for_selector('.trainer .controls select', state='attached')  # Play's code comes when it is opened
    opts = pg.locator('.controls select').first.locator('option').all_inner_texts()
    r.check(len(opts) == before - 2, 'hidden openings leave the Play picker', str(opts))
    pg.click('.tabs .tab:has-text("Learn")')
    manage_openings(pg)
    for i in range(rows().count() - 1): rows().nth(i).uncheck()
    last_disabled = rows().nth(rows().count() - 1).is_disabled()
    r.check(shown_openings(pg) == 1 and last_disabled, 'the last shown opening cannot be hidden')
    manage_openings(pg)
    for i in range(rows().count()): rows().nth(i).check()
    r.check(shown_openings(pg) == before, 'all openings shown again')
    # PGN import (from the opening list): a new opponent move in the London (2...a6), a contradicting one, then remove the branch
    open_opening(pg, london)
    n_lines = len(line_names(pg))
    pgn_tools(pg); pg.click('.pick-sheet .import-link')
    pg.fill('.import-card textarea', '1. d4 d5 2. Bf4 a6 3. e3 Nf6 4. Nf3')
    pg.click('.import-card button.primary'); time.sleep(0.5)
    names = line_names(pg)
    star = [i for i, o in enumerate(names) if '★' in o]
    r.check(len(names) == n_lines + 1 and star, 'PGN import adds a ★ branch', text(pg, '.import-results'))
    # PGN export (the opening list): the London with the new branch, as one tree; read back by the import
    pg.click('.import-card button.ghost')
    pgn_tools(pg)
    with pg.expect_download() as dl: pg.click('.pick-sheet .export-pgn')
    path = dl.value.path(); exported = open(path, encoding='utf-8').read()
    r.check(dl.value.suggested_filename == 'london.pgn' and '[Event "London System' in exported and '(2...a6' in exported and exported.count('(') >= n_lines - 1,
            'PGN export: the opening as one tree, with the ★ branch as a variation', exported[:120])
    r.check('downloaded' in text(pg, '.export-note'), 'PGN export: says the file was downloaded', text(pg, '.export-note'))
    with pg.expect_download() as dl2: pg.click('.pick-sheet .export-all')
    every = open(dl2.value.path(), encoding='utf-8').read()
    r.check(every.count('[Event ') >= 10, 'PGN export: all the shown openings, a game each', str(every.count('[Event ')))
    pg.click('.pick-sheet .import-link')
    pg.fill('.import-card textarea', exported)
    pg.click('.import-card button.primary'); time.sleep(0.5)
    back = text(pg, '.import-results')
    r.check('legal' not in back and 'Could not read' not in back, 'PGN export: the import reads it back', back)
    # one game with wrapped comments (a row of a comment may start with "1.d4") and a comment before its first move
    pg.fill('.import-card textarea', '[Event "x"]\n\n{The idea of the line,\n1.d4 and a bishop out}\n1.d4 d5 2.Bf4 {not like\n1.d4 d5 2.c4} *\n\n[Event "y"]\n\n{Another}\n1.d4 d5 2.Bf4 *')
    pg.click('.import-card button.primary'); time.sleep(0.5)
    two = pg.locator('.import-results li').all_inner_texts()
    r.check(len(two) == 2 and all('already' in x for x in two), 'PGN import: wrapped comments and one before the first move do not cut a game', str(two))
    pg.fill('.import-card textarea', '1. d4 d5 2. c4')
    pg.click('.import-card button.primary'); time.sleep(0.5)
    r.check('2.Bf4' in text(pg, '.import-results'), 'an import that contradicts the repertoire is refused', text(pg, '.import-results'))
    pg.fill('.import-card textarea', '1. d4 d5 2. Bf4 a6 3. e3')
    r.check(not pg.locator('.import-results').count(), 'editing the text clears what was wrong with the old one')
    if star:
        pick_line(pg, star[0])
        r.check('A line you imported' in text(pg, '.learn-move'), 'an imported branch says it was imported (not added from the games)', text(pg, '.learn-move'))
        pg.click('.remove-branch'); time.sleep(0.5)
        r.check(len(line_names(pg)) == n_lines, 'the branch can be removed')
    pg.click('.import-card button.ghost')



@section('testhint')
def testhint(pg):
    """A hint in a line's test: the piece, then where it goes; it counts as a mistake and the position is kept."""
    london = data[0]['id']; u = data[0]['lines'][0]['uci']
    pg.click('.tabs .tab:has-text("Learn")')
    if pg.locator('button:has-text("Got it")').count(): pg.click('button:has-text("Got it")')
    open_opening(pg, london); pick_line(pg, 0)
    kept = lambda: pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]').filter(m => m.source === 'book' && m.played === '?').map(m => m.correct)")
    k0 = len(kept())
    lit = lambda: pg.evaluate("[...document.querySelectorAll('#learn-board [data-square]')].filter(e => e.outerHTML.includes('106, 167, 232')).map(e => e.dataset.square).sort()")
    pg.click('.actions button:has-text("Test me on this line")'); time.sleep(0.6)
    btn = pg.locator('.test-hint')
    r.check(btn.count() == 1 and 'Hint' in btn.inner_text() and lit() == [], 'test: a hint button at the user\'s move, nothing lit before', str(lit()))
    btn.click(); time.sleep(0.3)
    r.check(lit() == [u[0][:2]] and 'Another hint' in btn.inner_text(), 'test: the first hint lights the piece to move', str(lit()))
    btn.click(); time.sleep(0.3)
    r.check(lit() == sorted([u[0][:2], u[0][2:4]]) and btn.is_disabled(), 'test: the second lights where it goes too, and that is all', str(lit()))
    r.check(len(kept()) == k0 + 1, 'test: the position comes back in "My mistakes" (once for both hints)', str(kept()))
    pg.click(f'#learn-board [data-square={u[0][:2]}]'); pg.click(f'#learn-board [data-square={u[0][2:4]}]')
    r.check(wait_until(lambda: pg.locator('.test-hint').count() == 1 and 'Another' not in pg.locator('.test-hint').inner_text(), 6) and lit() == [], 'test: at the next move the hint starts again', str(lit()))
    for w in (320, 375):
        pg.set_viewport_size({'width': w, 'height': 640}); time.sleep(0.4)
        fits = pg.evaluate("(() => { const s = document.querySelector('.learn .status').getBoundingClientRect(); return [...document.querySelectorAll('.learn .status > *')].every(e => { const b = e.getBoundingClientRect(); return b.left >= s.left - 1 && b.right <= s.right + 1; }) && document.documentElement.scrollWidth <= innerWidth; })()")
        r.check(fits, f'test: the status line with the hint fits at {w}px')
        r.shot(pg, f'learn-test-hint-{w}')
    pg.set_viewport_size({'width': 1280, 'height': 850})
    pg.click('.actions button:has-text("Back to study")'); time.sleep(0.3)
    # the next sections count "My mistakes" from here: the position the hint kept is taken away again
    pg.evaluate("localStorage.setItem('chess-trainer:mistakes', JSON.stringify(JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]').filter(m => !(m.source === 'book' && m.played === '?'))))")


def solving(s):
    """The puzzle waits for the user's move ("Mates" says how many moves the mate takes)."""
    return 'Find the best move' in s or 'Find mate in' in s or 'Right! Now the next move' in s


def puzzle_mode(pg, m):
    """A mode of the puzzles: a chip ("For my level", "From my openings"), or "Mates": the theme picker's "Any mate"."""
    if m == 'Mates':
        pg.click('.puzzle-header .chips button:has-text("Theme")'); pg.click('.theme-sheet .sheet-row:has-text("Any mate")')
    else:
        pg.click(f'.puzzle-header .chips button:has-text("{m}")')


@section('puzzles')
def puzzles(pg):
    pg.click('.tabs .tab:has-text("Practice")'); pg.click('.segmented button:has-text("Puzzles")')
    pg.wait_for_selector('.puzzle-rating', timeout=20000)
    r.check('Rating' in text(pg, '.puzzle-rating'), 'puzzle rating shown')
    wait_until(lambda: solving(status(pg)), 15)
    pg.click('button:visible:has-text("Hint")'); time.sleep(0.4)
    one = pg.locator('button:visible:has-text("Another hint")').count()
    pg.click('button:visible:has-text("Another hint")'); time.sleep(0.4)
    r.check(one == 1 and pg.locator('button:visible:has-text("Another hint")').is_disabled(), 'puzzle hint in two steps: the piece, then also where it goes', f'{one}')
    shown_fen = pg.evaluate(PUZZLE_BOARD_JS)
    pg.click('button:visible:has-text("Show solution")')
    r.check(wait_until(lambda: pg.locator('button:visible:has-text("Next puzzle")').count() > 0, 15), 'show solution, then "Next puzzle"', status(pg))
    kept = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]').filter(m => m.source === 'puzzle' && m.played === '?').map(m => [m.fen, m.played, m.correct])")
    r.check(len(kept) == 1 and kept[0][2] and kept[0][0].split(' ')[0] == str(shown_fen).split(' ')[0],
            'the position whose solution was shown comes back in "My mistakes"', f'{kept} / {shown_fen}')
    pg.click('button:visible:has-text("Next puzzle")'); time.sleep(1)
    # the solution asked for right after a right move, before its answer: it goes on from the answer (an error was thrown)
    for _ in range(12):
        wait_until(lambda: solving(status(pg)), 15); p = PUZZLES.get(pg.evaluate(PUZZLE_BOARD_JS))
        if p and len(p['moves']) >= 3: break
        pg.click('button:visible:has-text("Skip")'); time.sleep(1)
    before_errors = len(r.errors); m = p['moves'][0]
    pg.click(f'[data-square="{m[:2]}"]:visible'); pg.click(f'[data-square="{m[2:4]}"]:visible')
    pg.click('button:visible:has-text("Show solution")')
    r.check(wait_until(lambda: pg.locator('button:visible:has-text("Next puzzle")').count() > 0, 15), 'the solution asked for before the answer to a right move')
    time.sleep(0.5 * len(p['moves'])); r.check(len(r.errors) == before_errors, '  and no error', str(r.errors[before_errors:]))
    pg.click('button:visible:has-text("Next puzzle")'); time.sleep(1)
    for m in ['From my openings', 'Mates', 'For my level']:
        puzzle_mode(pg, m); time.sleep(1.5)
        r.check(solving(status(pg)) and not pg.locator('.drill-empty').count(), f'puzzle mode "{m}" loads', status(pg))
        r.check(('Find mate in' in status(pg)) == (m == 'Mates'), f'"{m}" says how many moves the mate takes only there', status(pg))
        meta = text(pg, '.puzzle-from:visible') if pg.locator('.puzzle-from:visible').count() else ''
        r.check(('From your opening' in meta) == (m == 'From my openings'), f'"{m}" names the opening only there', meta)
    pg.click('button:visible:has-text("Skip")'); time.sleep(1)
    r.check(solving(status(pg)), 'skip loads another puzzle')
    # solving all the way: clean, after a hint, after a wrong move, and in the other two modes
    rating = lambda: int(''.join(ch for ch in text(pg, '.puzzle-rating') if ch.isdigit()) or 0)
    solved = lambda: int(text(pg, '.puzzle-stats').split()[1])
    solved0 = solved()
    for mode, how, want in [('For my level', 'clean', 'Solved ✓'), ('For my level', 'hint', 'half credit'),
                            ('For my level', 'wrong', 'after a wrong move'), ('From my openings', 'clean', 'Solved ✓'),
                            ('Mates', 'clean', 'Solved ✓')]:
        puzzle_mode(pg, mode); time.sleep(1.5)
        before = rating()
        res = solve_puzzle(pg, how)
        after = rating()
        r.check(want in res, f'puzzle solved to the end ({mode}, {how})', f'-> "{res}", rating {before} -> {after}')
        if how == 'clean': r.check(after > before, f'  a clean solve raises the rating ({mode})')
        if mode == 'For my level' and how == 'clean':  # said to a screen reader too, once: the verdict and the rating's change
            said = pg.evaluate(LIVE_JS)
            r.check('Solved' in said and 'Your rating:' in said and said.count('Solved') == 1, '  a solve and the rating are said to a screen reader', said[:100])
        if how == 'wrong': r.check(after < before, '  a solve after a wrong move lowers the rating')
        pg.click('button:visible:has-text("Next puzzle")'); time.sleep(1)
    r.check(solved() >= solved0 + 3, 'puzzle stats count the solves', f'{solved0} -> {solved()} ({text(pg, ".puzzle-stats")})')
    # "from my openings" takes puzzles from the openings the user plays only: hide all but the Pirc
    pg.evaluate("(ids) => localStorage.setItem('chess-trainer:hidden-repertoires', JSON.stringify(ids))", [x['id'] for x in data if x['id'] != 'pirc'])
    pg.reload(); pg.wait_for_selector('.tabs')
    pg.click('.tabs .tab:has-text("Practice")'); pg.click('.segmented button:has-text("Puzzles")')
    pg.wait_for_selector('.puzzle-rating', timeout=20000)
    got = []
    for _ in range(4):
        pg.click('.puzzle-header .chips button:has-text("From my openings")'); time.sleep(1)
        if not wait_until(lambda: solving(status(pg)), 15): break
        p = PUZZLES.get(pg.evaluate(PUZZLE_BOARD_JS))
        got.append(p['openings'] if p else None)
        pg.click('button:visible:has-text("Skip")'); time.sleep(0.8)
    r.check(len(got) == 4 and all(o and 'pirc' in o for o in got), '"From my openings" gives puzzles from the shown openings only', got)
    pg.evaluate("localStorage.setItem('chess-trainer:hidden-repertoires', '[]')"); pg.reload(); pg.wait_for_selector('.tabs')
    # a theme from the picker: every puzzle has it, the task names it, a solve counts in it
    pg.click('.tabs .tab:has-text("Practice")'); pg.click('.segmented button:has-text("Puzzles")'); pg.wait_for_selector('.puzzle-rating', timeout=20000)
    pg.click('.puzzle-header .chips button:has-text("Theme")')
    r.check(pg.locator('.theme-sheet .sheet-row').count() >= 12, 'theme picker: the themes in groups', str(pg.locator('.theme-sheet .sheet-row').count()))
    pg.click('.theme-sheet .sheet-row:has-text("Fork")'); time.sleep(1.2)
    forks = []
    for _ in range(3):
        wait_until(lambda: solving(status(pg)), 15)
        pid = pg.evaluate("document.querySelector('aside[data-puzzle-id]').dataset.puzzleId")  # not the board: it may not show the first move yet
        forks.append('fork' in next((v['themes'] for v in PUZZLES.values() if v['id'] == pid), []))
        pg.click('button:visible:has-text("Skip")'); time.sleep(0.8)
    r.check(all(forks) and 'Fork' in status(pg) and 'Theme: Fork' in text(pg, '.puzzle-header'), 'theme: every puzzle has it, the task and the chip name it', f'{forks} {status(pg)}')
    time.sleep(1.2)  # the board finishes its animation before it is read
    # the theme's record before and after: puzzles of earlier checks (any mode) may have had the theme too
    fork = lambda: pg.evaluate("(JSON.parse(localStorage.getItem('chess-trainer:puzzles') || '{}').themes || {}).fork || [0, 0]")
    f0 = fork()
    res = solve_puzzle(pg, 'clean')
    f1 = fork()
    r.check('Solved' in res and 'In this theme:' in text(pg, '.card.notice') and f1 == [f0[0] + 1, f0[1] + 1], 'theme: a solve counts in the theme', f"{res} / {f0} -> {f1} / {text(pg, '.card.notice')[:120]}")
    pg.click('button:visible:has-text("Next puzzle")'); time.sleep(0.8)
    # the rush: one solved, three skips end it; the score, the best, the missed ones to My mistakes; no rating change
    before = rating()
    # its chip says what a rush is first: the puzzle on the board stays, and closing it changes nothing
    pg.click('.puzzle-header .chips button:has-text("Rush")'); pg.wait_for_selector('.rush-sheet'); said = text(pg, '.rush-sheet'); pg.keyboard.press('Escape'); time.sleep(0.5)
    r.check('Three minutes, three mistakes' in said and 'rating does not change' in said and not pg.locator('.rush-clock').count() and solving(status(pg)), 'rush: the chip says the rules, the clock waits for "Start"', said[:120])
    pg.click('.puzzle-header .chips button:has-text("Rush")'); pg.click('.rush-start'); time.sleep(2)
    r.check(pg.locator('.puzzle-header .chips button:disabled').count() == 3, 'rush: the other modes wait until it ends', str(pg.locator('.puzzle-header .chips button:disabled').count()))
    r.check('⚡' in text(pg, '.rush-clock') and ':' in text(pg, '.rush-clock'), 'rush: the clock and the strikes in the status line', text(pg, '.rush-clock'))
    res = solve_puzzle(pg, 'clean'); time.sleep(0.8)
    # its chip tapped again while it runs: nothing (it wiped the score and went on with the old clock)
    clock = text(pg, '.rush-clock'); pg.click('.puzzle-header .chips button:has-text("Rush")'); time.sleep(0.6)
    secs = lambda s: (lambda m: int(m[1]) * 60 + int(m[2]) if m else -1)(re.search(r'(\d):(\d\d)', s))
    r.check(0 <= secs(clock) - secs(text(pg, '.rush-clock')) <= 4, 'rush: the chip tapped again, the clock goes on', f"{clock} -> {text(pg, '.rush-clock')}")
    for _ in range(3):
        wait_until(lambda: solving(status(pg)), 10); pg.click('button:visible:has-text("Skip")'); time.sleep(0.6)
    over = text(pg, '.rush-over')
    r.check('The rush is over' in status(pg) and not re.search(r'\d:\d\d', text(pg, '.rush-clock')), 'rush: an ended rush says so, without a clock', f"{status(pg)} / {text(pg, '.rush-clock')}")
    r.check('Rush over: 1 solved' in over and 'Your best: 1' in over, 'rush: three skips end it, with the score and the best', over[:120])
    n0 = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]').length")
    pg.click('.rush-over button:has-text("missed to My mistakes")'); time.sleep(0.3)
    n1 = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]').length")
    r.check(n1 == n0 + 3 and rating() == before, 'rush: the missed ones go to My mistakes, the rating does not change', f'{n0} -> {n1}, rating {before} -> {rating()}')
    pg.click('button:visible:has-text("Back to puzzles")'); time.sleep(1)
    r.check(solving(status(pg)) and not pg.locator('.rush-clock').count(), 'rush: back to the puzzles')


PUZZLE_BOARD_JS = """() => {
  const board = [...document.querySelectorAll('.board')].find(b => b.offsetParent !== null);
  const rows = [];
  for (let r = 8; r >= 1; r--) {
    let row = '', empty = 0;
    for (const f of 'abcdefgh') {
      const p = board.querySelector(`[data-square="${f}${r}"] [data-piece]`)?.getAttribute('data-piece');
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p[0] === 'w' ? p[1].toUpperCase() : p[1].toLowerCase();
    }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}"""
DOTS_JS = """() => [...document.querySelectorAll('[data-square]')].filter(e => e.offsetParent !== null && e.outerHTML.includes('radial-gradient')).map(e => e.dataset.square)"""


def solve_puzzle(pg, how='clean'):
    """Recognizes the puzzle on the board (puzzles-vN.json) and plays its solution; returns the final status."""
    board = lambda: pg.evaluate(PUZZLE_BOARD_JS)
    tap = lambda sq: pg.click(f'[data-square="{sq}"]:visible')
    if not wait_until(lambda: solving(status(pg)), 15): return 'never got to solve: ' + status(pg)
    p = PUZZLES.get(board())
    if not p: return 'puzzle not recognized'
    if how == 'hint':
        pg.click('button:visible:has-text("Hint")'); time.sleep(0.3)
    if how == 'wrong':  # a legal move that is not the solution, then "try again"
        sol = p['moves'][0]
        me = 'w' if 'White' in status(pg) else 'b'
        own = pg.evaluate("(c) => [...document.querySelectorAll('[data-square] [data-piece]')].filter(e => e.offsetParent !== null && e.dataset.piece[0] === c).map(e => e.closest('[data-square]').dataset.square)", me)
        for sq in own:
            tap(sq); dots = [d for d in pg.evaluate(DOTS_JS) if sq + d != sol[:4]]
            if dots: tap(dots[0]); break
            tap(sq)
        time.sleep(1)
        fb = text(pg, '.card.feedback')
        r.check('already counts as a miss' in fb and 'try another one' not in fb and pg.locator('.card.feedback').count() == 1, '  a first wrong move in a puzzle: another chance, the answer is not shown yet (the heading only in the status line)', fb[:80])
        r.check('try another one' in status(pg), '  and the status line says so (on a phone it is the only place)', status(pg))
        if pg.locator('button:visible:has-text("Try again")').count(): pg.click('button:visible:has-text("Try again")')
    for i, u in enumerate(p['moves']):
        if i % 2: continue  # the opponent's replies
        before = board()
        tap(u[:2]); tap(u[2:4])
        if i + 1 < len(p['moves']):
            wait_until(lambda: board() != before, 5, 0.1)
            mine = board()
            wait_until(lambda: board() != mine and solving(status(pg)), 10)
            if i == 0 and how == 'clean':  # a right move in the middle is said, so the answer is not taken for a mistake
                r.check('Right! Now the next move' in status(pg), '  a right move in the middle of a puzzle says so', status(pg))
    wait_until(lambda: 'Solved' in status(pg), 10)
    return status(pg)


@section('mistakes')
def mistakes(pg):
    # a mistake in training (Sicilian: 1.e4 a6) is saved, then drilled in "My mistakes"
    pg.click('.tabs .tab:has-text("Play")')
    play_settings(pg, (0, 'train'), (1, 'sicilian'))
    wait_until(lambda: 'Your move' in text(pg, '.trainer .status-text') and pg.locator('.trainer [data-square="e4"] [data-piece]').count() > 0, 40)
    time.sleep(0.5)
    pg.click('.trainer [data-square="a7"]'); pg.click('.trainer [data-square="a6"]'); time.sleep(1)
    pg.click('.trainer button:has-text("Try again")')
    pg.click('.tabs .tab:has-text("Practice")'); pg.click('.segmented button:has-text("My mistakes")'); time.sleep(1)
    r.check('Sicilian' in text(pg, '.drill-meta'), 'the training mistake is in "My mistakes"', text(pg, '.drill-meta'))
    pg.click('[data-square="h7"]:visible'); pg.click('[data-square="h6"]:visible'); time.sleep(1.5)
    r.check('c5' in text(pg, '.card.feedback'), 'a wrong answer shows the right move', text(pg, '.card.feedback'))
    r.check('No. You played' in pg.evaluate(LIVE_JS), 'My mistakes: a wrong answer is said to a screen reader', pg.evaluate(LIVE_JS)[:90])
    r.check(text(pg, '.status:visible').startswith('Not the right move') and '1 left' in text(pg, '.status:visible'),
            'the status line says so too, and the position still counts as left (it comes back)', text(pg, '.status:visible'))
    pg.locator('button:visible:has-text("Next")').first.click(); time.sleep(1)
    pg.click('[data-square="c7"]:visible'); pg.click('[data-square="c5"]:visible'); time.sleep(1.5)
    r.check('Correct!' in pg.locator('body').inner_text(), 'the position comes back, and the right answer is "Correct!"')
    r.check('Correct!' in pg.evaluate(LIVE_JS), 'My mistakes: the right answer is said to a screen reader', pg.evaluate(LIVE_JS)[:90])
    r.check(text(pg, '.status:visible').startswith('Solved') and '0 left' in text(pg, '.status:visible'), 'solved: none left', text(pg, '.status:visible'))
    # removing a position: gone from practice, back with "Undo", and gone for good after "Remove" again
    count = lambda: pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:mistakes')).filter(m => !m.deleted).length")
    pg.evaluate("""() => { const l = JSON.parse(localStorage.getItem('chess-trainer:mistakes'));
      l.push({ fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', played: 'a3', correct: 'Bc4', source: 'book', repertoire: 'italian', at: 1, box: 0, due: 1 });
      localStorage.setItem('chess-trainer:mistakes', JSON.stringify(l)); }""")
    tab(pg, 0); tab(pg, 3); pg.click('.segmented button:has-text("My mistakes")'); time.sleep(1)
    n = count()
    pg.click('button:visible:has-text("Remove from practice")'); time.sleep(0.5)
    r.check(count() == n - 1 and 'removed' in text(pg, '.removed-note'), 'a position can be removed from practice', f'{n} -> {count()}')
    pg.click('.removed-note button:has-text("Undo")'); time.sleep(0.5)
    r.check(count() == n and pg.locator('.removed-note').count() == 0 and pg.locator('[data-square] [data-piece]:visible').count() > 0, '"Undo" brings it back, on the board')
    pg.click('button:visible:has-text("Remove from practice")'); time.sleep(0.5); pg.reload(); pg.wait_for_selector('.tabs')
    r.check(count() == n - 1, 'removed for good after a reload')
    # the daily practice: 20 positions practiced today, 5 more due -> done for today, "Keep going" brings the 5
    pg.evaluate("""() => { const now = Date.now(), l = [];
      for (let i = 0; i < 25; i++) l.push({ fen: `r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - ${i} 3`, played: 'a3', correct: 'Bc4', source: 'book',
        repertoire: 'italian', at: 1, box: i < 20 ? 1 : 0, due: i < 20 ? now + 864e5 : 1, reviewed: i < 20 ? now : undefined });
      localStorage.setItem('chess-trainer:mistakes', JSON.stringify(l)); }""")
    pg.reload(); pg.wait_for_selector('.tabs'); tab(pg, 3); pg.click('.segmented button:has-text("My mistakes")'); time.sleep(1)
    r.check(pg.locator('.tabs .badge:not(.badge-dot)').count() == 0 and '5 more positions are waiting' in text(pg, '.drill-empty'), 'after 20 positions today the practice is done for the day', text(pg, '.drill-empty'))
    pg.click('.drill-empty button:has-text("Keep going")'); time.sleep(0.8)
    r.check('5 left' in text(pg, '.status:visible'), '"Keep going" brings the ones that wait', text(pg, '.status:visible'))
    # a hint, as in the puzzles: first the piece, then its arrow; found with it, the position is not known yet (its step stays)
    sq = lambda s: pg.evaluate("s => [...document.querySelectorAll(`[data-square=${s}]`)].some(e => e.offsetParent && e.outerHTML.includes('106, 167, 232'))", s)
    arrows = lambda: pg.evaluate("document.querySelector('#drill-board svg[viewBox=\"0 0 2048 2048\"]')?.children.length ?? 0")
    fen = pg.evaluate("document.querySelector('[data-square=f1] [data-piece]') && JSON.parse(localStorage.getItem('chess-trainer:mistakes')).filter(m => m.due === 1).map(m => m.fen)")
    a0 = arrows()
    pg.click('button:visible:has-text("Hint")'); time.sleep(0.4)
    r.check(sq('f1') and arrows() == a0, 'My mistakes: the first hint marks the piece to move, no arrow yet')
    pg.click('button:visible:has-text("Another hint")'); time.sleep(0.4)
    r.check(arrows() > a0 and pg.locator('button:visible:has-text("hint")').first.is_disabled(), 'My mistakes: the second hint draws its arrow (no third)', f'{a0} -> {arrows()}')
    pg.click('[data-square="f1"]:visible'); pg.click('[data-square="c4"]:visible'); time.sleep(1.2)
    kept = pg.evaluate("f => JSON.parse(localStorage.getItem('chess-trainer:mistakes')).filter(m => f.includes(m.fen) && m.reviewed).map(m => m.box)", fen)
    r.check('with a hint' in text(pg, '.card.notice') and kept == [0], 'My mistakes: found with a hint, it stays at its first step', f"{text(pg, '.card.notice')[:60]} {kept}")
    pg.click('button:visible:has-text("Next")'); time.sleep(0.6)
    r.check(not sq('f1') and pg.locator('button:visible:has-text("Hint")').count() == 1, 'My mistakes: the next position starts with no hint')
    # a puzzle's position takes any mate, as the puzzle did (9fULa: Rxf8# is the solution, Qxf8# mates too)
    pg.evaluate('''() => localStorage.setItem('chess-trainer:mistakes', JSON.stringify([{ fen: '4Rrk1/6pp/p7/7P/8/QPp5/K1P5/3q4 w - - 1 45', played: 'Qa4', correct: 'Rxf8#',
      source: 'puzzle', repertoire: 'puzzle', puzzleId: '9fULa', at: 1, box: 0, due: 1 }]))''')
    pg.reload(); pg.wait_for_selector('.tabs'); tab(pg, 3); pg.click('.segmented button:has-text("My mistakes")'); time.sleep(1)
    pg.click('[data-square="a3"]:visible'); pg.click('[data-square="f8"]:visible'); time.sleep(1.5)
    r.check(text(pg, '.status:visible').startswith('Solved'), 'a puzzle in "My mistakes": another move that mates is right', text(pg, '.status:visible'))
    # an engine's position: the move that was the mistake is not "good too" (one that lost 7% was), another good move is
    for uci, want in (('b1a3', 'Not the right move'), ('d2d4', 'Solved')):
        pg.evaluate('''() => localStorage.setItem('chess-trainer:mistakes', JSON.stringify([{ fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', played: 'Na3', correct: 'e4',
          source: 'engine', repertoire: 'london', drop: 7, at: 1, box: 0, due: 1 }]))''')
        pg.reload(); pg.wait_for_selector('.tabs'); tab(pg, 3); pg.click('.segmented button:has-text("My mistakes")'); time.sleep(1)
        pg.click(f'[data-square="{uci[:2]}"]:visible'); pg.click(f'[data-square="{uci[2:]}"]:visible')
        wait_until(lambda: not text(pg, '.status:visible').startswith(('Checking', 'Find')), 40)
        r.check(text(pg, '.status:visible').startswith(want), f'an engine mistake (Na3, 7%): {uci} is {"refused" if want[0] == "N" else "good too"}', text(pg, '.status:visible'))


@section('review')
def review(pg):
    # the engines alive before this section: Play's two, when the section before opened Play on this page (they stay
    # while Play is kept, for its game); the review's own must all be gone after Stop
    pg.wait_for_timeout(1500); before_workers = len(pg.workers)
    pg.click('.tabs .tab:has-text("My games")'); pg.wait_for_selector('.review-intro', timeout=10000)  # its code comes when it is opened
    r.check('What you get from your games' in text(pg, '.review-intro'), 'before any games: what My review gives', text(pg, '.review-intro')[:80])
    pg.fill('.review input', a.chesscom); pg.click('.review button:has-text("Load games")')
    pg.wait_for_selector('.recent-game', timeout=180000)
    r.check(pg.locator('.review-intro').count() == 0, 'with games: the intro is gone')
    t = time.time()
    pg.wait_for_selector('.review .tile-value', timeout=180000)
    wait_until(lambda: not pg.locator('.review .progress').count(), 240, 1)
    r.check(True, f'review loaded in {time.time() - t:.0f}s', text(pg, '.review .tile'))
    txt = pg.locator('.review').inner_text()
    for h in ['Your openings as White', 'Your openings as Black', 'How you lose', 'By time control', 'Where your games leave your lines']:
        r.check(h in txt, f'review section "{h}"')
    acc = text(pg, '.accuracy-card')
    r.check('Your accuracy over time' in acc and pg.locator('.accuracy-card .acc-chesscom .dot').count() >= 2, 'accuracy over time: Chess.com months on the chart', acc[:120])
    r.check(pg.evaluate("[...document.querySelectorAll('.chart svg')].every(s => Math.abs(Number(s.getAttribute('viewBox').split(' ')[2]) - s.getBoundingClientRect().width) < 2)"), 'charts are drawn at their real width')
    strengths = text(pg, '.strengths')
    r.check('Your strengths' in strengths and 'As White' in strengths and 'As Black' in strengths, 'the strengths card', strengths[:160])
    r.check(pg.locator('.opening.strong').count() > 0 or 'No opening stands out' in strengths, 'strongest openings marked in the tables',
            f'{pg.locator(".opening.strong").count()} marked')
    r.shot(pg, 'review')
    chips = pg.locator('.review .chips button')
    if chips.count() > 1:
        all_games = text(pg, '.review .tile')
        chips.nth(1).click(); time.sleep(1)
        r.check(text(pg, '.review .tile') != all_games, f'time-control filter "{chips.nth(1).inner_text()}"', text(pg, '.review .tile'))
        chips.nth(0).click(); time.sleep(1)
    add = pg.locator('.branches-card button:has-text("Add a branch")')
    if add.count():
        add.first.click()
        pg.wait_for_selector('.branch-added', timeout=60000)
        added = text(pg, '.branch-added')
        r.check('Branch added' in added, 'add a branch (Stockfish answer)', added[:120])
        pg.locator('.branch-added button, .branch-added a').first.click(); time.sleep(1)
        r.check('★' in text(pg, '.line-btn .picker-btn-value'), '"Learn it" opens the new branch in Learn')
        pg.click('.tabs .tab:has-text("My games")')
    pr = pg.locator('.branches-card button:has-text("Practice")')
    if pr.count():
        pr.first.click(); time.sleep(1)
        r.check(pg.locator('.branches-card button:has-text("Added")').count() > 0, '"Practice" saves the spot for drilling')
        row = pg.locator('.branches-card li:has(button:has-text("Added"))').first
        played = re.search(r'you played (\S+) instead', row.inner_text().replace('⁦', '').replace('⁩', ''))
        row.locator('button').click(); pg.wait_for_selector('.practice .panel-info', timeout=10000); time.sleep(1)  # (Practice's code on its way)
        info = text(pg, '.practice .panel-info').replace('⁦', '').replace('⁩', '')
        r.check(played is not None and f'played {played.group(1).split(".")[-1]}' in info, '"Added — practice ›" starts My mistakes on that position', info[:160])
        pg.click('.tabs .tab:has-text("My games")')
    an = pg.locator('.review button:has-text("Analyze")')
    if an.count():
        an.first.click()
        r.check(wait_until(lambda: pg.locator('.review .deep').count() > 0 and 'per game' in text(pg, '.review .deep'), 60), 'engine analysis shows results', text(pg, '.review .deep')[:300] if pg.locator('.review .deep').count() else 'no .deep: ' + text(pg, '.review')[:300])
        if pg.locator('.review button:has-text("Stop")').count(): pg.click('.review button:has-text("Stop")')
    r.check(hscroll(pg) <= 0, 'review has no horizontal scroll')
    # one game, move by move
    r.check(pg.locator('.recent-game').count() >= 5, 'game review: the latest games are listed')
    workers = lambda: len(pg.workers)
    pg.wait_for_timeout(1500)  # the browser reports a stopped engine a moment later
    idle = workers()
    r.check(idle == before_workers, f'after Stop no engine of the review is left ({before_workers} of Play\'s, kept with its game)', f"{idle}: {[w.url.split('/')[-1][:40] for w in pg.workers]}")
    if pg.locator('.review button:has-text("Analyze")').count():
        pg.locator('.review button:has-text("Analyze")').first.click()
        busy = wait_until(lambda: (pg.wait_for_timeout(100) or workers()) > idle, 10)
        r.check(busy, 'the engine analysis runs its own engine', f'{idle} -> {workers()}')
    else: r.note('  skip', 'game review stops the engine analysis: every recent game is already analyzed')
    pg.click('.recent-games-head button.primary')
    pg.wait_for_selector('.game-review', timeout=10000)
    pg.wait_for_timeout(500)
    r.check(workers() <= idle + 1, 'game review: only one review engine at a time', f'{idle} -> {workers()}')
    t = time.time()
    done = wait_until(lambda: not pg.locator('.review-progress').count(), 300, 1)
    r.check(done, f'game review: the last game is analyzed ({time.time() - t:.0f}s)')
    summary = text(pg, '.review-summary')
    r.check('Accuracy' in summary and pg.locator('.rv-acc').count() == 2 and pg.locator('.rv-count').count() == 18, 'game review: accuracy boxes and the count of every move class for both players', summary[:120])
    moves = pg.locator('.review-moves button.move').count()
    r.check(moves > 0 and pg.locator('.review-moves button.move[class*="cls-"]').count() == moves, 'game review: every move has a label', f'{moves} moves')
    # stepping through the game never moves the buttons (the coach card has one fixed height)
    pg.keyboard.press('Home'); time.sleep(0.2)
    tops = set()
    for _ in range(min(moves, 30)):
        pg.locator('.step-next').click()
        tops.add(round(pg.locator('.stepper').bounding_box()['y']))
    r.check(len(tops) == 1, 'game review: the buttons stay in place while stepping through the moves', f'{len(tops)} different positions')
    pg.keyboard.press('End'); time.sleep(0.3)
    r.check(pg.locator('.review-moves button.move.last').count() == 1, 'game review: End jumps to the last move')
    # the green button: from one key moment to the next (both sides' mistakes and great moves, no inaccuracy), the moves
    # between them playing on the board one by one; after the last move, to the result at the start
    nm = pg.locator('.next-moment')
    at = lambda: pg.evaluate("[...document.querySelectorAll('.review-moves button.move')].findIndex(b => b.classList.contains('last'))")
    green = lambda: pg.evaluate("[...document.querySelectorAll('.game-review button.primary')].filter(b => b.offsetWidth).length")
    classes = pg.evaluate("[...document.querySelectorAll('.review-moves button.move')].map(b => (b.className.match(/cls-(\\w+)/) ?? [])[1])")
    key = [i for i, c in enumerate(classes) if c in ('mistake', 'miss', 'blunder', 'great')]
    pg.keyboard.press('Home'); time.sleep(0.2)
    stops, greens, seen = [], [green()], set()
    for _ in range(moves + 1):
        nm.click(); prev = None
        for _ in range(60):
            cur = at(); seen.add(cur)
            if cur == prev: break
            prev = cur; time.sleep(0.5)
        stops.append(at()); greens.append(green())
        if at() == moves - 1: break
    other = [classes[i] for i in stops if i not in key and i != moves - 1]
    r.check(set(key) <= set(stops) and stops[-1] == moves - 1 and other in ([], ['book']), 'game review: "Next key moment" stops at every mistake and great move, and at the last move, and nowhere else', f'{stops} / {key} {other}')
    r.check(len(seen - set(stops)) >= 1 or len(stops) == moves, 'game review: the moves up to a moment play on the board', str(sorted(seen)))
    r.check(set(greens) == {1}, 'game review: one green button at every stop', str(greens))
    nm.click(); time.sleep(0.4)
    r.check(at() == -1 and 'Your accuracy' in text(pg, '.coach'), 'game review: after the last moment, the result', text(pg, '.coach')[:80])
    if pg.locator('.to-first').count():
        pg.locator('.to-first').click(); time.sleep(0.2)
        r.check(wait_until(lambda: 'Retry' in text(pg, '.coach'), 8), 'game review: to my first mistake')
        card = text(pg, '.coach')
        r.check(any(k in card for k in ['an inaccuracy', 'a mistake', 'a miss', 'a blunder']) and 'The best move was' in card and pg.locator('.board-badge .cls-icon').count() == 1, 'game review: a mistake shows the verdict, the better move and the mark on the board', card[:100])
        badge = lambda: int(text(pg, '.tabs .tab:has-text("Practice") .badge') or 0)
        b0 = badge()
        btn = pg.locator('.coach button:has-text("Practice this position")')
        if btn.count():
            btn.click(); time.sleep(0.4)
            r.check(badge() == b0 + 1 or 'Added to practice' in text(pg, '.coach'), 'game review: "practice this position" saves it')
            # "Practice ›" from here starts with this game's positions; back in the review, the move still says it was added
            # (the first one is from this game; it may be another of its positions, saved earlier from the list of games)
            url = pg.evaluate("document.querySelector('.game-review-head a.small-link')?.href ?? ''")
            pg.click('.coach .branch-added button'); pg.wait_for_selector('.drill-meta', timeout=10000)
            first = pg.evaluate("document.querySelector('.drill-meta a[href*=\"/game\"]')?.href ?? ''")
            r.check(bool(url) and first == url, 'game review: "Practice ›" starts with a position of this game', f'{first} / {url}')
            pg.go_back(); pg.wait_for_selector('.game-review .coach', timeout=10000); time.sleep(0.5)
            r.check(wait_until(lambda: 'Added to practice' in text(pg, '.coach'), 5), 'game review: back from practice, the move still says it was added', text(pg, '.coach')[:120])
    box = pg.locator('.eval-graph').bounding_box()
    pg.mouse.click(box['x'] + box['width'] * 0.25, box['y'] + box['height'] / 2); time.sleep(0.3)
    r.check(pg.locator('.review-moves button.move.last').count() == 1, 'game review: the graph jumps to a move')
    r.check(hscroll(pg) <= 0, 'game review: no horizontal scroll')
    r.shot(pg, 'game-review')
    pg.click('.game-review-head button')
    r.check(pg.wait_for_selector('.recent-games', timeout=5000) is not None and pg.locator('.recent-game .pill').count() >= 1, 'game review: back to the list, the game is marked reviewed')
    r.check(pg.locator('.accuracy-card .acc-own .dot').count() >= 1, 'accuracy over time: the game reviewed here shows on the chart')
    pg.locator('.recent-game').first.click()
    r.check(pg.wait_for_selector('.review-summary', timeout=5000) is not None and not pg.locator('.review-progress').count(), 'game review: a reviewed game opens at once')
    pg.click('.game-review-head button')
    pg.reload(); pg.click('.tabs .tab:has-text("My games")')
    r.check(wait_until(lambda: pg.locator('.review .tile-value').count() > 0, 60), 'the review reloads by itself after a page reload')
    review_page(b)


# a screen's scrolling: how far the page goes, what scrolls up and down inside it, and how far its last card ends under
# the tab bar once it is scrolled to its end
ONE_SCROLL_JS = """() => { const was = scrollY, page = document.scrollingElement.scrollHeight - innerHeight;
  const inner = [...document.querySelectorAll('.screen, .screen *')].filter(e => e.offsetWidth && /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).map(e => e.className);
  scrollTo({ top: 99999, behavior: 'instant' }); const cards = [...document.querySelectorAll('.game-review aside > *')].filter(e => e.offsetHeight);
  const over = Math.round(Math.max(...cards.map(e => e.getBoundingClientRect().bottom), 0) - document.querySelector('.tabs').getBoundingClientRect().top);
  scrollTo({ top: was, behavior: 'instant' }); return { page, inner, over }; }"""


def review_page(b):
    """A game's review on a phone: the whole page scrolls, the board too; what changes the position brings the board back;
    nothing is left of it on the other screens. A simulated Chess.com user (no network): a very short game, lost by the
    user's last move but one, which has its reason in words."""
    user = 'qa-page'
    pgn = chr(10).join(['[Event "x"]', '[White "opp"]', f'[Black "{user}"]', '[Result "1-0"]', '', '1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'])
    games = [{'url': f'https://www.chess.com/game/live/{4000 + i}', 'pgn': pgn, 'rules': 'chess', 'time_class': 'blitz', 'rated': True, 'end_time': 1795000000 + i, 'eco': '',
              'white': {'username': 'opp', 'rating': 1000, 'result': 'win'}, 'black': {'username': user, 'rating': 1000, 'result': 'checkmated'}} for i in range(12)]
    month = f'https://api.chess.com/pub/player/{user}/games/2026/11'
    y = lambda pg: pg.evaluate('Math.round(scrollY)')
    for lang, w, h in (('he', 360, 640), ('en', 320, 568), ('es', 375, 667), ('en', 412, 915)):
        tag = f'review page {lang} {w}x{h}'
        ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True)
        ctx.route('https://api.chess.com/**', lambda route: route.fulfill(status=200, body=json.dumps({'archives': [month]} if route.request.url.endswith('/archives') else {'games': games}),
                                                                       headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
        pg = ctx.new_page(); r.watch(pg, tag); pg.goto(f'{a.url}/?lang={lang}'); pg.wait_for_selector('.tabs', timeout=60000)
        pg.click('[data-tab=review]'); pg.fill('.review input', user); pg.locator('.review button.primary').first.click()
        pg.wait_for_selector('.recent-game', timeout=30000); time.sleep(0.5)
        pg.locator('.recent-game').nth(4).scroll_into_view_if_needed(); time.sleep(0.3); listed = y(pg)
        pg.evaluate("document.querySelectorAll('.recent-game')[4].click()"); pg.wait_for_selector('.game-review .coach')
        r.check(wait_until(lambda: not pg.locator('.review-progress').count(), 120, 1) and y(pg) == 0, f'{tag}: a review opens at its top', str(y(pg)))
        lay = pg.evaluate(ONE_SCROLL_JS)
        r.check(lay['page'] > 100 and not lay['inner'] and lay['over'] <= 0 and hscroll(pg) <= 0, f'{tag}: the page scrolls, nothing inside it does, and its end is above the tab bar', str(lay))
        # reading: a swipe up on a card, and one that begins on the board, on a piece that has no move
        cdp = ctx.new_cdp_session(pg)
        def swipe(x, y0, dy):
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y0}]})
            for i in range(1, 9): time.sleep(0.02); cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y0 + dy * i / 8}]})
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(0.8)
        box = pg.locator('.review-board [data-square="a8"]').bounding_box()
        swipe(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2, -50); on_piece = y(pg)
        r.check(on_piece > 15 and not pg.locator('.explore-head').count(), f'{tag}: a scroll may begin on the board', str(on_piece))
        pg.evaluate("scrollTo({ top: 300, behavior: 'instant' })"); time.sleep(1.2)
        r.check(abs(y(pg) - min(300, lay['page'])) <= 2, f'{tag}: what is scrolled to stays', str(y(pg)))
        # the next moment, a move in the list, a point on the graph: the board comes back (clicks, not taps: the browser
        # drops now and then the first tap after a touch scroll sent by a script, wherever on the page that began)
        pg.evaluate("document.querySelector('.next-moment').click()")
        r.check(wait_until(lambda: y(pg) == 0, 3), f'{tag}: "Next key moment" brings the board back', str(y(pg)))
        pg.evaluate("scrollTo({ top: 9999, behavior: 'instant' }); document.querySelectorAll('.review-moves button.move')[1].click()")
        r.check(wait_until(lambda: y(pg) == 0, 3), f'{tag}: so does a move in the list', str(y(pg)))
        was = pg.evaluate("() => { scrollTo({ top: 9999, behavior: 'instant' }); const g = document.querySelector('.eval-graph svg'), b = g.getBoundingClientRect(); g.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: b.left + b.width / 2, clientY: b.top + 20 })); return scrollY; }")
        r.check(wait_until(lambda: y(pg) == 0, 3) and was > 0, f'{tag}: and a point on the graph', str(y(pg)))
        # the mistake: its reason, with the board, the reason and the green button on the screen together
        pg.evaluate("document.querySelectorAll('.review-moves button.move')[5].click()"); wait_until(lambda: y(pg) == 0, 3); wait_until(lambda: pg.locator('.coach-reason').count(), 10); time.sleep(0.3)
        fit = pg.evaluate("""() => { const q = (s) => document.querySelector(s)?.getBoundingClientRect(), g = [...document.querySelectorAll('.game-review button.primary')].filter(e => e.offsetWidth);
          return { board: q('.review-board').top, reason: q('.coach-reason')?.bottom, green: g[0]?.getBoundingClientRect().bottom, n: g.length, bar: q('.tabs').top }; }""")
        r.check('Qxf7#' in text(pg, '.coach-reason') and fit['n'] == 1, f'{tag}: the mistake says why, and one button is green', f"{text(pg, '.coach-reason')} {fit}")
        r.check(fit['board'] >= 0 and fit['reason'] <= fit['bar'] and (w < 360 or fit['green'] <= fit['bar']), f'{tag}: the board, the reason and the green button on one screen', str(fit))
        r.shot(pg, f'review-page-{lang}-{w}')
        # Retry: a piece dragged does not scroll the page
        pg.evaluate("document.querySelector('.coach-actions button.primary').click()"); time.sleep(0.6)
        sq = lambda n: pg.locator(f'.review-board [data-square="{n}"]').bounding_box()
        f, t = sq('g7'), sq('g6')
        x0, y0, x1, y1 = f['x'] + f['width'] / 2, f['y'] + f['height'] / 2, t['x'] + t['width'] / 2, t['y'] + t['height'] / 2
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x0, 'y': y0}]})
        for i in range(1, 9): time.sleep(0.04); cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x0 + (x1 - x0) * i / 8, 'y': y0 + (y1 - y0) * i / 8}]})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(0.6)
        r.check(y(pg) == 0 and pg.locator('.review-moves li.variation button.move').count() == 1, f'{tag}: retry, a piece is dragged and the page stays', f"{y(pg)} {pg.locator('.review-moves li.variation button.move').count()}")
        # the other tabs keep their layout, and nothing of the scroll; the review opens again at its top
        pg.evaluate("scrollTo({ top: 9999, behavior: 'instant' })")
        for other in ('learn', 'play', 'drill'):
            pg.click(f'[data-tab={other}]'); time.sleep(0.7)
            r.check(y(pg) == 0 and pg.evaluate("document.querySelector('.screen:not(.game-review)') === null || getComputedStyle(document.querySelector('.screen:not(.game-review)')).height !== 'auto'"), f'{tag}: {other} starts at its top', str(y(pg)))
            if other == 'play':
                still = pg.evaluate("() => { const m = [...document.querySelectorAll('.screen > main')].find(e => e.offsetWidth); return m ? [document.scrollingElement.scrollHeight - innerHeight, getComputedStyle(m.querySelector('aside')).overflowY] : null; }")
                r.check(still is None or (still[0] <= 0 and still[1] == 'auto'), f'{tag}: {other} keeps its fixed board and its panel', str(still))
        pg.click('[data-tab=review]'); time.sleep(0.6)
        r.check(y(pg) == 0 and pg.locator('.game-review').count() == 1, f'{tag}: back to the review, at its top', str(y(pg)))
        pg.evaluate("scrollTo({ top: 9999, behavior: 'instant' })"); time.sleep(0.2)
        pg.locator('.game-review-head button').first.click(); pg.wait_for_selector('.recent-game:visible'); time.sleep(0.5)
        r.check(abs(y(pg) - listed) <= 2, f'{tag}: the list is where it was left', f'{listed} -> {y(pg)}')
        ctx.close()


@section('explore')
def explore(b):
    """The game review: other moves from a position of the game, the engine's verdict and answer, and back to the game."""
    ctx, pg = open_page(b, 'explore', 'en-US', 1280, 900)
    pg.click('.tabs .tab:has-text("My games")')
    pg.fill('.review input', a.chesscom); pg.click('.review button:has-text("Load games")')
    pg.wait_for_selector('.recent-games-head button.primary', timeout=180000)
    pg.click('.recent-games-head button.primary')
    pg.wait_for_selector('.game-review', timeout=10000)
    r.check(wait_until(lambda: not pg.locator('.review-progress').count(), 300, 1), 'explore: the game is analyzed')
    board = lambda: pg.evaluate("() => Object.fromEntries([...document.querySelectorAll('.review-board [data-square]')].map(s => [s.dataset.square, s.querySelector('[data-piece]')?.dataset.piece ?? '']))")
    tap = lambda u: (pg.click(f'.review-board [data-square="{u[:2]}"]'), pg.click(f'.review-board [data-square="{u[2:4]}"]'))
    var = lambda: pg.locator('.review-moves li.variation button.move').count()
    last_game = lambda: pg.evaluate("() => [...document.querySelectorAll('.review-moves > li:not(.variation) button.move')].findIndex(b => b.classList.contains('last'))")
    lines = lambda: pg.locator('.engine-lines .engine-line')
    pg.keyboard.press('Home')
    for _ in range(10): pg.locator('.step-next').click()
    r.check(wait_until(lambda: lines().count() == 3, 30), 'explore: the engine shows its 3 best moves for the position on the board', str(lines().count()))
    def settled():  # the board once its pieces stopped moving (stepping animates them)
        prev = board()
        for _ in range(20):
            time.sleep(0.3); cur = board()
            if cur == prev: return cur
            prev = cur
        return prev
    at10, game_uci = settled(), pg.locator('.review-moves > li:not(.variation) button.move').nth(10).get_attribute('data-uci')
    other = next((u for u in [lines().nth(i).get_attribute('data-uci') for i in range(3)] if u != game_uci), None)
    r.check(len(pg.workers) <= 1, 'explore: one engine at most', str(len(pg.workers)))
    # another move than the game's: a line of the user's own, a verdict, and the engine's answer
    tap(other)
    r.check(wait_until(lambda: var() == 2, 30), 'explore: a move that is not the game’s starts a line, and the engine answers', f'{var()} moves in the line')
    wide = pg.evaluate("() => { const v = document.querySelector('.review-moves li.variation').getBoundingClientRect(), l = document.querySelector('.review-moves').getBoundingClientRect(); return v.width / l.width; }")
    r.check(wide > 0.85, 'explore: the line is a row of its own across the move list', f'{wide:.2f} of the width')
    wait_until(lambda: 'thinking' not in text(pg, '.coach'), 30)
    coach = text(pg, '.coach')
    r.check('Your line from' in coach and 'Back to the game' in coach and ' is ' in coach, 'explore: the coach names the line and gives the verdict', coach[:140])
    mine_san = pg.locator('.review-moves li.variation button.move').nth(0).inner_text().split('.')[-1].strip()
    r.check(mine_san in text(pg, '.coach-line') and 'The engine answered' in coach and pg.locator('.board-badge .cls-icon').count() == 1,
            'explore: on the engine’s answer, the verdict is on the user’s own move (and its mark on the board)', f'{mine_san}: {text(pg, ".coach-line")[:80]}')
    # on the user's turn in their line: the engine's next move, named in the card (the first of the engine's lines)
    r.check(wait_until(lambda: pg.locator('.explore-next').count() == 1, 30) and pg.locator('.explore-next').get_attribute('data-uci') == lines().nth(0).get_attribute('data-uci'),
            'explore: on the user’s turn, the best move to play next is shown', text(pg, '.explore-next'))
    r.check(wait_until(lambda: text(pg, '.coach-score') not in ('', '…'), 30), 'explore: the position of the line has a score', text(pg, '.coach-score'))
    pg.keyboard.press('ArrowLeft'); time.sleep(0.3)
    r.check(pg.locator('.review-moves li.variation button.move').nth(0).get_attribute('class').find('last') >= 0, 'explore: the arrow keys step inside the line')
    pg.keyboard.press('Home')
    r.check(wait_until(lambda: board() == at10, 5) and var() == 2, 'explore: Home shows the game’s position the line starts from, the line stays')
    pg.click('.explore-head button')
    r.check(wait_until(lambda: board() == at10, 5) and var() == 0 and last_game() == 9, 'explore: "Back to the game" returns to exactly the same move and position', f'move {last_game()}')
    # the game's own move just steps on
    tap(game_uci); time.sleep(0.4)
    r.check(var() == 0 and last_game() == 10, 'explore: playing the game’s own move steps to the next move', f'move {last_game()}')
    pg.click('.step-prev'); time.sleep(0.3)
    # both sides: no answer, and a tap on an engine line plays the other side's move
    pg.click('.engine-lines .toggle'); time.sleep(0.2)
    wait_until(lambda: lines().count() == 3, 30)
    tap(other); time.sleep(3)
    r.check(var() == 1, 'explore: "I play both sides" — the engine does not answer', f'{var()} moves')
    r.check(wait_until(lambda: lines().count() >= 1 and not lines().first.is_disabled(), 30), 'explore: the other side’s best moves are offered')
    lines().first.click(); time.sleep(0.4)
    r.check(var() == 2, 'explore: a tap on an engine line plays that move', f'{var()} moves')
    pg.click('.engine-lines .toggle'); time.sleep(0.2)
    pg.click('.explore-head button'); time.sleep(0.3)
    # the keyboard: Enter on two squares of the board makes a move (BoardA11y)
    wait_until(lambda: lines().count() == 3, 30)
    for sq in (other[:2], other[2:4]):
        pg.evaluate("s => document.querySelector(`.review-board [data-square=${s}]`).focus()", sq); pg.keyboard.press('Enter'); time.sleep(0.2)
    r.check(wait_until(lambda: var() >= 1, 10), 'explore: a move made with the keyboard (Enter on the squares)', f'{var()} moves')
    # Retry a mistake: the same move again is still a mistake; the engine's move is right, and the game can go on from it
    pg.click('.explore-head button'); time.sleep(0.3)
    pg.keyboard.press('Home'); time.sleep(0.3)
    if pg.locator('.to-first').count():
        pg.click('.to-first'); time.sleep(0.4)
        wait_until(lambda: 'Retry' in text(pg, '.coach'), 6)  # the moves up to it play first
        mistake = last_game()
        played = pg.locator('.review-moves > li:not(.variation) button.move').nth(mistake).get_attribute('data-uci')
        best = pg.locator('.coach').get_attribute('data-best')
        pg.click('.coach button:has-text("Retry")'); time.sleep(0.3)
        r.check('Find a better move than' in text(pg, '.coach') and not pg.locator('.engine-lines').count(),
                'retry: back to the position before the mistake, asked for a better move, the engine’s moves hidden', text(pg, '.coach')[:100])
        tap(played)
        r.check(wait_until(lambda: 'Try again' in text(pg, '.coach'), 30) and 'Correct' not in text(pg, '.coach'), 'retry: the same move again is not right, "Try again"', text(pg, '.coach')[:120])
        pg.click('.coach button:has-text("Try again")'); time.sleep(0.3)
        r.check(var() == 0 and 'Find a better move' in text(pg, '.coach'), 'retry: "Try again" takes the move back')
        tap(best)
        r.check(wait_until(lambda: 'Correct!' in text(pg, '.coach'), 30), 'retry: the engine’s move is right', text(pg, '.coach')[:120])
        pg.click('.coach button:has-text("Continue from here")')
        r.check(wait_until(lambda: var() == 2, 30), 'retry: "Continue from here" goes on as a line, and the engine answers', f'{var()} moves')
        # Show the line: the engine's line for the mistake, move by move
        pg.click('.explore-head button'); time.sleep(0.3)
        pg.locator('.review-moves > li:not(.variation) button.move').nth(mistake).click(); time.sleep(0.3)
        pg.click('.coach button:has-text("Show the line")'); time.sleep(0.4)
        n = var()
        first = pg.locator('.review-moves li.variation button.move').first.get_attribute('class') or ''
        pg.locator('.step-next').click(); time.sleep(0.3)
        second = pg.locator('.review-moves li.variation button.move').nth(1).get_attribute('class') or ''
        r.check(n >= 2 and 'last' in first and 'last' in second, 'show the line: the engine’s line is on the board, and Next steps through it', f'{n} moves')
    else: r.note('  skip', 'retry: no mistake of the user in the last game')
    r.check(hscroll(pg) <= 0, 'explore: no horizontal scroll')
    r.shot(pg, 'explore-desktop')
    # a phone in Hebrew: the coach card fits above the tab bar, nothing in English is left
    pick_lang(pg, 'he'); pg.set_viewport_size({'width': 390, 'height': 844}); time.sleep(0.8)
    fit = pg.evaluate("() => { const c = document.querySelector('.coach').getBoundingClientRect(), t = document.querySelector('.tabs').getBoundingClientRect(); return c.top >= 0 && c.bottom <= t.top + 1; }")
    r.check(fit and hscroll(pg) <= 0, 'explore, phone: the coach card shows whole above the tab bar, no sideways scroll')
    he = text(pg, '.coach') + ' ' + text(pg, '.engine-lines')
    r.check(not re.search(r'(Your|line|engine|Back|game|both|sides|thinking)', he), 'explore, phone in Hebrew: no English left', he[:160])
    r.shot(pg, 'explore-phone-he')
    # a small phone: the page scrolls, whole, and nothing inside it does
    pg.set_viewport_size({'width': 375, 'height': 667}); time.sleep(0.8)
    lay = pg.evaluate(ONE_SCROLL_JS)
    r.check(lay['page'] > 200 and not lay['inner'] and lay['over'] <= 0, 'explore, small phone: the page scrolls, and no panel inside it', str(lay))
    ctx.close()


# the browser offers to install (Playwright's does not): a stand-in for Chrome's event
OFFER_INSTALL = """(outcome = 'dismissed') => { const e = new Event('beforeinstallprompt', { cancelable: true });
  e.prompt = async () => { window.__asked = (window.__asked ?? 0) + 1; }; e.userChoice = Promise.resolve({ outcome }); window.dispatchEvent(e); window.__kept = e.defaultPrevented; }"""
IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'
MASTERED = """localStorage.setItem('chess-trainer:mastery', JSON.stringify({ london: { 'main-line-vs-d5-and-c5': { tries: 1, clean: 1, last: 0, at: 1 } } }))"""


@section('install')
def install(b):
    for how in ('declined', 'asked', 'done'):
        ctx, pg = open_page(b, 'install', 'en-US', 1280, 900)
        tab(pg, 1); pg.evaluate(OFFER_INSTALL); time.sleep(0.3)
        r.check(pg.locator('.install-card').count() == 0 and pg.evaluate('window.__kept'), f'install, {how}: not offered to a new user, and the browser does not offer it either')
        pg.evaluate(MASTERED); pg.reload(); tab(pg, 1)
        r.check(pg.locator('.install-card').count() == 0, f'install, {how}: no card where the browser does not offer it')
        pg.evaluate(OFFER_INSTALL, 'accepted' if how == 'done' else 'dismissed'); time.sleep(0.3)
        r.check(pg.locator('.install-card').count() == 1 and hscroll(pg) <= 0, f'install, {how}: the card, after a line without mistakes', text(pg, '.install-card'))
        r.shot(pg, 'install')
        if how == 'declined': pg.click('.install-card button:has-text("Not now")')
        else: pg.click('.install-card button:text-is("Install")')
        time.sleep(0.4)
        r.check(pg.locator('.install-card').count() == 0 and (pg.evaluate('window.__asked ?? 0') == (0 if how == 'declined' else 1)), f'install, {how}: the card goes away' + ('' if how == 'declined' else ', the browser asked once'))
        pg.reload(); tab(pg, 1); pg.evaluate(OFFER_INSTALL); time.sleep(0.3)
        r.check(pg.locator('.install-card').count() == (1 if how == 'done' else 0), f'install, {how}: ' + ('the event of an app that was removed offers it again' if how == 'done' else 'it does not come back'))
        ctx.close()
    for locale in ('en-US', 'he-IL', 'es-ES'):
        ctx = b.new_context(locale=locale, viewport={'width': 390, 'height': 664}, user_agent=IPHONE, has_touch=True, is_mobile=True)
        pg = ctx.new_page(); r.watch(pg, 'iphone'); pg.goto(a.url); pg.wait_for_selector('.tabs')
        pg.evaluate(MASTERED); pg.reload(); pg.wait_for_selector('.tabs'); tab(pg, 1)
        r.check(pg.locator('.install-card').count() == 1 and pg.locator('.install-card button').count() == 1 and hscroll(pg) <= 0, f'install, iPhone, {locale}: the steps', text(pg, '.install-card'))
        r.check(not pg.evaluate(SMALL_JS), f'install, iPhone, {locale}: the button is big enough', str(pg.evaluate(SMALL_JS)))
        fits = pg.evaluate("""() => [...document.querySelectorAll('.learn button.primary')].pop().getBoundingClientRect().bottom <= document.querySelector('.tabs').getBoundingClientRect().top""")
        r.check(fits, f'install, iPhone, {locale}: "Next" is still in view on a low phone')
        r.shot(pg, f'install-iphone-{locale}')
        pg.locator('.install-card button').tap(); pg.reload(); pg.wait_for_selector('.tabs'); tab(pg, 1)
        r.check(pg.locator('.install-card').count() == 0, f'install, iPhone, {locale}: closed for good')
        ctx.close()


@section('privacy')
def privacy(b):
    # /privacy: the app with the privacy page on top; Back closes it and stays in the app. On a phone, in every language
    for locale in ('en-US', 'he-IL', 'es-ES'):
        ctx, pg = open_page(b, f'privacy-{locale}', locale, 375, 812, a.url.rstrip('/') + '/privacy?utm_source=x')
        pg.wait_for_selector('.privacy-panel'); time.sleep(0.5)  # the sheet slides up
        body = pg.locator('.privacy-panel').inner_text()
        r.check(pg.evaluate('location.pathname + location.search') == '/?utm_source=x' and 'Vercel Web Analytics' in body and 'Firestore' in body and 'Chess.com' in body,
                f'/privacy, {locale}: the page, over the app at /', pg.evaluate('location.pathname'))
        r.check(pg.evaluate("(() => { const p = document.querySelector('.privacy-panel').getBoundingClientRect(); return p.top >= 0 && p.bottom <= innerHeight + 1; })()") and hscroll(pg) <= 0,
                f'/privacy, {locale}: it fits on the screen (its text scrolls inside)')
        r.shot(pg, f'privacy-{locale}')
        pg.go_back(); time.sleep(0.5)
        r.check(pg.locator('.privacy-panel').count() == 0 and pg.locator('.tabs').count() == 1, f'/privacy, {locale}: Back closes it, in the app')
        ctx.close()


@section('account')
def account(b):
    ctx, pg = open_page(b, 'account', 'en-US', 1280, 900, a.account_url)
    pg.click('.tabs .account-tab'); pg.wait_for_selector('.account-panel')
    txt = pg.locator('.account-panel').inner_text()
    r.check('Sign in with Google' in txt or 'Sign out' in txt, 'account panel: Google sign-in')
    r.check('Licenses' in txt, 'account panel: licenses link')
    pg.click('.account-panel .chips button[lang=he]')
    wait_until(lambda: pg.evaluate('document.documentElement.dir') == 'rtl', 10)  # its texts are loaded only now
    r.check(pg.evaluate('document.documentElement.dir') == 'rtl' and '\u05de\u05d0\u05de\u05df \u05e9\u05d7\u05de\u05d8' in pg.locator('body').inner_text(), 'language: Hebrew, right to left')
    pg.click('.account-panel .chips button[lang=en]'); time.sleep(0.5)
    r.check(pg.evaluate('document.documentElement.dir') == 'ltr', 'language: English, left to right')
    r.check(pg.locator('.install-row').count() == 0, 'account panel: no install button where the browser does not offer it')
    pg.evaluate(OFFER_INSTALL); time.sleep(0.3)
    r.check(text(pg, '.install-row button') == 'Install the app', 'account panel: the install button', text(pg, '.install-row'))
    pg.click('.account-foot button:has-text("Privacy")'); pg.wait_for_selector('.privacy-panel')
    r.check('Vercel Web Analytics' in pg.locator('.privacy-panel').inner_text(), 'account panel: the privacy page')
    pg.go_back(); time.sleep(0.5)
    r.check(pg.locator('.privacy-panel').count() == 0, 'Back closes the privacy page')
    if not pg.locator('.account-panel').count(): pg.click('.tabs .account-tab'); pg.wait_for_selector('.account-panel')
    pg.click('.account-panel button[aria-label="Close"]'); time.sleep(0.3)
    r.check(pg.locator('.account-panel').count() == 0, 'account panel closes')
    ctx.close()


@section('importcard')
def importcard(b):
    """Adding your own lines on a phone: the card comes into view, ready for the paste (it opened far down the panel,
    under the guide, and nothing seemed to happen); a line of another opening names the opening it fits."""
    for locale in ('he-IL', 'en-US'):
        ctx = b.new_context(locale=locale, viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        pg = ctx.new_page(); r.watch(pg, f'import-{locale}'); pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
        tab(pg, 1); open_opening(pg, data[0]['id'])
        pgn_tools(pg); pg.locator('.pick-sheet .import-link').first.click(); time.sleep(1)
        got = pg.evaluate("(() => { const c = document.querySelector('.import-card textarea').getBoundingClientRect(), t = document.querySelector('.tabs').getBoundingClientRect(); return [Math.round(c.top), Math.round(c.bottom), Math.round(t.top), document.activeElement.tagName]; })()")
        r.check(got[0] >= 0 and got[1] <= got[2] and got[3] == 'TEXTAREA', f'add your own lines, phone {locale}: the box in view, ready for the paste', str(got))
        pg.fill('.import-card textarea', '1. e4 e5 2. f4 exf4'); pg.click('.import-card button.primary'); time.sleep(0.5)
        res = text(pg, '.import-results')
        r.check(('Gambit' in res or '\u05d2\u05de\u05d1\u05d9\u05d8 \u05d4\u05de\u05dc\u05da' in res) and pg.evaluate("document.querySelector('.import-results').getBoundingClientRect().bottom <= document.querySelector('.tabs').getBoundingClientRect().top + 1"),
                f'add your own lines, {locale}: a line of another opening names the one it fits, in view', res[-120:])
        ctx.close()


@section('rows')
def rows(b):
    """The row at the top of each tab, on the smallest phone (320px) in the longest language: nothing past the edge. It
    scrolls sideways with no bar, so what went past was cut (Practice: "Hoy 0/5"; the bot's level, in basics.py). A day
    already played, as for anyone who finished a lesson: Practice's "🔥 1 day" went past the edge from 390px down."""
    JS = "[...document.querySelectorAll('.stage-head')].filter(h => h.offsetParent).map(h => h.scrollWidth - h.clientWidth)"
    # the tab bar at 360px: "My games" in Hebrew broke onto two lines there (the other names did not)
    for locale in ('he-IL', 'es-ES'):
        ctx = b.new_context(locale=locale, viewport={'width': 360, 'height': 740}, is_mobile=True, has_touch=True)
        pg = ctx.new_page(); r.watch(pg, f'tabbar-{locale}'); pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000); time.sleep(0.5)
        tall = pg.evaluate("[...document.querySelectorAll('.tabs .tab-label')].filter(l => l.getBoundingClientRect().height > 20 || l.scrollWidth > l.clientWidth).map(l => l.textContent)")
        r.check(not tall, f'360px {locale}: each tab name on one line, whole', str(tall))
        ctx.close()
    for locale in ('es-ES', 'he-IL'):
        # a phone: its scrollbar takes no room (a desktop Chromium's takes 15px of the 320)
        ctx = b.new_context(locale=locale, viewport={'width': 320, 'height': 640}, is_mobile=True, has_touch=True)
        ctx.add_init_script("const d = new Date(), k = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');"
                            " localStorage.setItem('chess-trainer:active-days', JSON.stringify([k]))")
        pg = ctx.new_page(); r.watch(pg, f'rows-{locale}'); pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
        for t in range(4):
            tab(pg, t); time.sleep(0.8)
            over = pg.evaluate(JS)  # My games before any games has no row
            r.check(max(over, default=0) <= 0, f'320px {locale}: the top row of {TABS[t]} fits', str(over))
            if t == 3:
                tall = pg.evaluate("[...document.querySelectorAll('.tabs .tab-label')].filter(l => l.getBoundingClientRect().height > 20 || l.scrollWidth > l.clientWidth).map(l => l.textContent)")
                r.check(not tall, f'320px {locale}: each tab name on one line, whole', str(tall))
                stats = pg.locator('.puzzle-stats').inner_text()
                r.check('🔥' in stats, f'320px {locale}: the days in a row, under the buttons', stats)
        ctx.close()


@section('damaged')
def damaged(b):
    """Stored data that is not what the app wrote (a restore, a sync, another version): every tab still opens. A mistake
    whose FEN has a letter that is no piece ("bad fen") broke the whole Practice screen (react-chessboard's Piece)."""
    good = {'fen': 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'played': 'a3', 'correct': 'Bc4', 'source': 'book', 'repertoire': 'italian', 'at': 1, 'box': 0, 'due': 1}
    bad = {**good, 'fen': 'bad fen'}
    keys = 'active-days analyses custom-lines daily game-reviews hidden-repertoires learned mastery puzzles basics screen sound'.split()
    for name, value in (('garbage', '{not json'), ('a number', '42'), ('a list of nothing', '[1,"a",null]'), ('objects without fields', '[{}, {}]')):
        ctx = b.new_context(locale='en-US', viewport={'width': 375, 'height': 740}, is_mobile=True, has_touch=True)
        ctx.add_init_script("(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); for (const k of %s) localStorage.setItem('chess-trainer:' + k, %s); localStorage.setItem('chess-trainer:mistakes', %s); })()"
                            % (json.dumps(keys), json.dumps(value), json.dumps(json.dumps([good, bad]))))
        pg = ctx.new_page(); r.watch(pg, f'damaged-{name}'); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.tabs', timeout=60000)
        broken = []
        for t in ('learn', 'play', 'drill', 'review'):
            pg.locator(f'.tabs [data-tab={t}]').click(); time.sleep(1.2)
            if t == 'drill':
                pg.click('.segmented button:has-text("Puzzles")'); time.sleep(1)
                if pg.locator('.screen-error').count(): broken.append('puzzles')
                pg.click('.segmented button:has-text("My mistakes")'); time.sleep(1)
            if pg.locator('.screen-error').count(): broken.append(t)
        pg.locator('.tabs [data-tab=drill]').click(); time.sleep(0.8); pg.click('.segmented button:has-text("My mistakes")'); time.sleep(1)
        r.check(not broken and pg.locator('.drill-meta').count() == 1, f'damaged storage ({name}): every tab opens, the one good position in My mistakes', str(broken))
        ctx.close()
    # entries damaged inside what is right around them: a line's record that is null broke Learn
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 800})
    ctx.add_init_script("(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('chess-trainer:mastery', %s); localStorage.setItem('chess-trainer:learned', %s); localStorage.setItem('chess-trainer:basics', %s); })()"
                        % (json.dumps(json.dumps({'london': {'x': None, 'y': 'z'}, 'caro': None})), json.dumps(json.dumps({'london': None, 'caro': [1, 2]})), json.dumps(json.dumps({'a1.1': None, 'a1.2': 5}))))
    pg = ctx.new_page(); r.watch(pg, 'damaged-records'); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.tabs', timeout=60000)
    broken = []
    for t in range(4):
        tab(pg, t); time.sleep(0.8)
        if pg.locator('.screen-error').count(): broken.append(TABS[t])
    tab(pg, 1); open_opening(pg, 'london'); time.sleep(0.5)
    r.check(not broken and not pg.locator('.screen-error').count(), 'damaged records (a line\'s record null, lines learned not a map): every tab and Learn open', str(broken))
    ctx.close()
    # the device's caches of game reviews with an entry null: the whole My games tab fell ("reading 'evals'")
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 800})
    ctx.add_init_script("(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('chess-trainer:game-reviews', %s); localStorage.setItem('chess-trainer:analyses', %s); })()"
                        % (json.dumps(json.dumps({'v': 3, 'games': {'x': None, 'y': {'evals': 5}}})), json.dumps(json.dumps({'v': 1, 'games': {'x': None, 'y': {'mistakes': 'z'}}}))))
    pg = ctx.new_page(); r.watch(pg, 'damaged-caches'); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.tabs', timeout=60000)
    pg.click('.tabs .tab:has-text("My games")'); time.sleep(1.2)
    r.check(not pg.locator('.screen-error').count() and pg.locator('.review input').count() > 0, 'damaged review caches (an entry null): My games opens')
    ctx.close()
    # the view of Learn and of Practice not one of theirs: the Learn tab was empty, nothing to go back with
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 800})
    ctx.add_init_script("(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('chess-trainer:learn-view', '\"x\"'); localStorage.setItem('chess-trainer:practice-view', '42'); })()")
    pg = ctx.new_page(); r.watch(pg, 'damaged-views'); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.tabs', timeout=60000)
    tab(pg, 1); time.sleep(0.5); learn_ok = pg.locator('.learn-switch').count() > 0
    pg.click('.tabs .tab:has-text("Practice")'); time.sleep(1)
    r.check(learn_ok and pg.locator('.segmented button:has-text("Puzzles")').count() > 0 and not pg.locator('.screen-error').count(), 'damaged views (Learn\'s "x"): Learn and Practice show one of theirs')
    ctx.close()
    # the game against the bot kept in the tab, from an older version (a phone restores the tab after a deploy): a bad
    # FEN took Basics down, a move that was a number broke the bot
    for name, kept in (('a bad FEN', {'id': 'a16', 'fen': 'bad fen', 'before': ['x'], 'moves': ['zz']}),
                       ('moves not objects', {'id': 'a16', 'fen': 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', 'before': ['rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'], 'moves': [5], 'mem': None})):
        ctx = b.new_context(locale='en-US', viewport={'width': 375, 'height': 740}, is_mobile=True, has_touch=True)
        ctx.add_init_script("(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); sessionStorage.setItem('chess-trainer:basics-game', %s); sessionStorage.setItem('chess-trainer:basics-link-opened', 'true'); })()" % json.dumps(json.dumps(kept)))
        pg = ctx.new_page(); r.watch(pg, f'damaged-kept-{name}'); pg.goto(a.url + '/?basics=1&lang=en'); pg.wait_for_selector('.basics-path', timeout=60000)
        pg.locator('.basics-node').nth(15).click(); pg.locator('.basics-pick button.primary').click(); time.sleep(2)
        r.check(not pg.locator('.screen-error').count() and pg.locator('#basics-board [data-square=e2] [data-piece=wP]').count() == 1, f'damaged kept game ({name}): the bot\'s game starts anew')
        ctx.close()
    # the puzzles' stats with a rating that is not a number: "Rating x", and puzzles chosen at 500
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 800})
    ctx.add_init_script("(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('chess-trainer:puzzles', %s); })()" % json.dumps(json.dumps({'rating': 'x', 'played': 'y', 'seen': 'abc'})))
    pg = ctx.new_page(); r.watch(pg, 'damaged-puzzles'); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.tabs', timeout=60000)
    pg.click('.tabs .tab:has-text("Practice")'); pg.click('.segmented button:has-text("Puzzles")'); pg.wait_for_selector('.puzzle-rating', timeout=20000); time.sleep(1)
    rating = text(pg, '.puzzle-rating')
    r.check(re.search(r'Rating \d{3,4}$', rating) is not None, 'damaged puzzle stats: the rating a number, the start one', rating)
    ctx.close()
    # your own lines (they sync): one whose moves are not text took the whole app down at its start, one with a move
    # that is not legal broke Learn ("Invalid move")
    for name, lines in (('moves not text', [None, 'x', {'dev': 'x', 'at': 1}, {'moves': 42, 'dev': 'x', 'at': 1}]),
                        ('a move that is no move', [{'moves': 'd4 zz', 'dev': 'x', 'at': 1}]), ('an illegal move', [{'moves': 'd4 d5 Ke3', 'dev': 'x', 'at': 1}])):
        ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 800})
        ctx.add_init_script("(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('chess-trainer:custom-lines', %s); })()"
                            % json.dumps(json.dumps({'london': lines + [{'moves': 'd4 d5 Bf4 c5 e3 Nc6 c3 Qb6 Qb3', 'dev': '4...Qb6', 'at': 1}], 'caro': 'not a list'})))
        pg = ctx.new_page(); r.watch(pg, f'damaged-lines-{name}'); pg.goto(a.url + '/?lang=en')
        opened = pg.locator('.tabs').first.is_visible(timeout=30000) if pg.wait_for_selector('.tabs', timeout=30000) else False
        tab(pg, 1); open_opening(pg, 'london'); time.sleep(0.5)
        names = line_names(pg)
        r.check(opened and not pg.locator('.screen-error').count() and any('\u2605' in n or 'Qb6' in n for n in names), f'damaged own lines ({name}): the app and Learn open, the good line in the list', str(names[-2:]))
        ctx.close()

    # the errors kept and the feedback waiting, from an older version or damaged: an error without a time made "Copy for a
    # bug report" throw; a null in the feedback queue threw when the app came up, and what waited after it was not sent.
    # The bot's level not one of its own (300): the game after it saved no level, and the bot broke
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 800}, permissions=[])
    sent = []
    def answer(route):
        if route.request.method == 'POST' and '/documents/feedback' in route.request.url: sent.append(route.request.post_data)
        route.fulfill(status=200, body='{}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
    ctx.route('https://firestore.googleapis.com/**', answer)
    good_fb = {'text': 'kept offline', 'where': 'learn', 'lang': 'en', 'device': 'desktop', 'day': '2026-12-14', 'expireAt': '2027-12-14T00:00:00Z'}
    ctx.add_init_script("(() => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"'); localStorage.setItem('chess-trainer:error-log', %s); localStorage.setItem('chess-trainer:feedback-queue', %s); localStorage.setItem('chess-trainer:basics-bot', %s); })()"
                        % (json.dumps(json.dumps([{}, None, {'at': 'x', 'where': 'a', 'message': 'b'}, {'at': 1, 'where': 'learn', 'message': 'boom'}])),
                           json.dumps(json.dumps([None, 7, good_fb])), json.dumps(json.dumps({'level': 300, 'streak': 'x'}))))
    pg = ctx.new_page(); r.watch(pg, 'damaged-errors'); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.tabs', timeout=60000)
    for _ in range(32):  # sent 8 seconds after the app is up (App.tsx); the page's wait lets the route answer meanwhile
        if sent: break
        pg.wait_for_timeout(500)
    r.check(len(sent) == 1 and 'kept offline' in sent[0], 'damaged feedback queue: the good one waiting is sent', str(len(sent)))
    pg.click('.tabs .account-tab'); pg.wait_for_selector('.account-panel'); time.sleep(0.5)
    row = pg.locator('.error-log-row')
    r.check(row.count() == 1 and '1 error' in row.inner_text(), 'damaged error log: the one good error is counted', row.inner_text() if row.count() else '')
    if row.count():
        pg.evaluate("Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })")
        row.locator('.chip', has_text='Copy').click(); time.sleep(0.4)
        report = pg.locator('.error-report').input_value() if pg.locator('.error-report').count() else ''
        r.check('learn: boom' in report, 'damaged error log: "Copy for a bug report" gives the report', report[-80:])
    ctx.close()

@section('goal')
def goal(b):
    """The day's fifth puzzle on a phone: "Daily goal reached!" comes into view. It is the card's last line, and was half
    behind the tab bar: the panel under the board scrolls by itself, and the reveal scrolled the page, which does not.
    A rush's end card too (it was not brought up at all)."""
    for w, h in ((360, 640), (375, 667), (740, 360)):  # and a phone on its side: the line was under the fold of the text slot
        ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True)
        ctx.add_init_script("const d = new Date(), k = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');"
                            " localStorage.getItem('chess-trainer:daily') || localStorage.setItem('chess-trainer:daily', JSON.stringify({ [k]: 4 }))")
        pg = ctx.new_page(); r.watch(pg, f'goal-{w}'); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.tabs', timeout=60000)
        pg.click('.tabs .tab:has-text("Practice")'); pg.click('.segmented button:has-text("Puzzles")')
        # the board drawn, and the opponent's first move played
        wait_until(lambda: pg.locator('.board:visible [data-piece]').count() > 0 and pg.evaluate(PUZZLE_BOARD_JS) in PUZZLES, 20)
        res = solve_puzzle(pg, 'clean')
        met = wait_until(lambda: pg.locator('.daily-done').count() > 0, 5); time.sleep(1.2)
        # its bottom above the tab bar (at the bottom of a phone upright) and inside the text slot (which scrolls on its side)
        BOX = """(sel) => { const d = document.querySelector(sel), t = document.querySelector('.tabs').getBoundingClientRect(); if (!d) return null;
          const slot = d.closest('.panel-info').getBoundingClientRect(), end = Math.min(t.top > innerHeight / 2 ? t.top : innerHeight, d.closest('.panel-info').scrollHeight > d.closest('.panel-info').clientHeight + 1 ? slot.bottom : Infinity);
          return [Math.round(d.getBoundingClientRect().bottom), Math.round(end)] }"""
        box = pg.evaluate(BOX, '.daily-done')
        r.check(met and box and box[0] <= box[1], f'goal, {w}px: the day\'s goal reached, its line in view above the tab bar', f'{res} {box}')
        # a rush ended (three skips): its card, with "Add the missed to My mistakes", came in behind the tab bar too. (On
        # a low phone the solved puzzle's card takes the modes' place, d2a586e: they are back with the next puzzle)
        if not pg.locator('.rush-chip:visible').count() and h <= 700:
            pg.locator('.panel-buttons button:visible:has-text("Next puzzle")').first.click(); pg.wait_for_selector('.rush-chip:visible', timeout=10000)
        pg.locator('.rush-chip:visible').first.click(); pg.click('.rush-start'); time.sleep(1.5)
        for _ in range(3): pg.locator('.panel-buttons button:visible:has-text("Skip")').first.click(); time.sleep(1.2)
        wait_until(lambda: pg.locator('.rush-over').count() > 0, 5); time.sleep(1)
        box = pg.evaluate(BOX, '.rush-over button')  # its button: on a phone on its side the card is taller than the slot
        r.check(box and box[0] <= box[1], f'goal, {w}px: a rush over, its card in view above the tab bar', str(box))
        ctx.close()


# [how many coordinates, their largest font size, the width] of the board on screen: they follow its width (3%, 9-13px)
COORD_JS = """(() => { const b = [...document.querySelectorAll('.board')].find(e => e.offsetParent), s = [...b.querySelectorAll('span')].filter(e => /^[a-h1-8]$/.test(e.textContent) && getComputedStyle(e).position === 'absolute');
  return [s.length, Math.max(...s.map(e => parseFloat(getComputedStyle(e).fontSize))), Math.round(b.getBoundingClientRect().width)]; })()"""


# a row's buttons: [primaries, [the look of each: fill / border / colour / height]] (one rule on every screen: the step
# forward green, a help a button with a border, leaving quiet)
ROW_JS = """(sel) => { const row = [...document.querySelectorAll(sel)].find(e => e.offsetParent); if (!row) return null;
  const bs = [...row.querySelectorAll('button')].filter(e => e.offsetParent);
  return [bs.filter(e => e.classList.contains('primary')).length, bs.map(e => { const s = getComputedStyle(e);
    return [e.textContent.trim().slice(0, 14), s.backgroundColor, s.borderTopColor, s.color, Math.round(e.getBoundingClientRect().height)]; })]; }"""


@section('phone')
def phone(b):
    # the panels' buttons at 390x844 he: one green at most, Hint drawn the same in a lesson, a puzzle and My mistakes,
    # the quiet ones (Skip, Remove, I know this) 44px high
    looks = {}
    ctx = b.new_context(locale='he-IL', viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    ctx.add_init_script("""localStorage.setItem('chess-trainer:mistakes', JSON.stringify([{ fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', played: 'a3', correct: 'Bc4',
      source: 'book', repertoire: 'italian', at: 1, box: 0, due: 1 }])); localStorage.setItem('chess-trainer:guide-dismissed', 'true');""")
    pg = ctx.new_page(); r.watch(pg, 'weights'); pg.goto(a.url + '/?basics=1'); pg.wait_for_selector('#basics-board [data-square]', timeout=60000); time.sleep(0.8)
    if pg.locator('.basics-path').count(): pg.locator('.basics-node').nth(1).click(); pg.locator('.basics-pick button.primary').click(); time.sleep(0.8)
    looks['lesson'] = pg.evaluate(ROW_JS, '.basics .panel-buttons .buttons')
    tab(pg, 3); pg.locator('.practice .segmented button').nth(0).click(); pg.wait_for_selector('.puzzle-stats', timeout=20000); time.sleep(1.5)
    looks['puzzle'] = pg.evaluate(ROW_JS, 'aside[data-puzzle-id] .panel-buttons .buttons')
    pg.locator('.practice .segmented button').nth(1).click(); pg.wait_for_selector('.drill-meta', timeout=10000); time.sleep(0.8)
    looks['mistakes'] = pg.evaluate(ROW_JS, '.practice .panel-buttons .buttons')
    ctx.close()
    hint = {k: v[1][0][1:3] for k, v in looks.items() if v}  # the first button of each row is Hint
    r.check(all(v and v[0] <= 1 for v in looks.values()) and len(set(map(tuple, hint.values()))) == 1 and len(hint) == 3,
            'buttons at 390x844 he: one green at most in a row, Hint drawn the same in a lesson, a puzzle and My mistakes', str(hint))
    quiet = [x for v in looks.values() if v for x in v[1] if x[1] == 'rgba(0, 0, 0, 0)' and x[2] == 'rgba(0, 0, 0, 0)']
    r.check(quiet and all(x[4] >= 44 for x in quiet), 'buttons at 390x844 he: the quiet ones (no fill, no border) are 44px high', str([x[0] + ':' + str(x[4]) for x in quiet]))
    # a short phone: My mistakes' three buttons in one row of 44px (Hint, Show answer, Remove), and a puzzle's result
    # with no scroll in the panel (the modes give their place to its card: it scrolled 57px, the modes under the tab bar)
    seed = """localStorage.setItem('chess-trainer:mistakes', JSON.stringify([{ fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', played: 'a3', correct: 'Bc4',
      source: 'book', repertoire: 'italian', at: 1, box: 0, due: 1 }])); localStorage.setItem('chess-trainer:guide-dismissed', 'true');"""
    for locale, w, h in (('he-IL', 375, 667), ('en-US', 375, 667), ('es-ES', 360, 640), ('he-IL', 360, 640)):
        tag = f'short-{locale}-{w}x{h}'
        ctx = b.new_context(locale=locale, viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True); ctx.add_init_script(seed)
        pg = ctx.new_page(); r.watch(pg, tag); pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
        tab(pg, 3); pg.locator('.practice .segmented button').nth(1).click(); time.sleep(1)
        row = pg.evaluate("""(() => { const r = [...document.querySelectorAll('.panel-buttons .buttons button')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect());
          return [r.length, r.map(x => Math.round(x.height)), new Set(r.map(x => Math.round(x.top))).size]; })()""")
        r.check(row[0] == 3 and all(x >= 44 for x in row[1]) and row[2] == 1, f'{tag}: My mistakes: Hint, Show answer and Remove in one row of 44px', str(row))
        pg.locator('.practice .segmented button').nth(0).click(); pg.wait_for_selector('.puzzle-stats', timeout=20000)
        wait_until(lambda: solving(status(pg)), 15)
        pg.locator('.panel-buttons button:visible:has-text("solution"), .panel-buttons button:visible').nth(1).click(); time.sleep(3)
        got = pg.evaluate("""(() => { const a = document.querySelector('aside[data-puzzle-id]'), c = document.querySelector('.chips.puzzle-modes');
          return [a.scrollHeight - a.clientHeight, !!c.offsetParent, Math.round(a.getBoundingClientRect().bottom - document.querySelector('.tabs').getBoundingClientRect().top)]; })()""")
        r.check(got[0] <= 1 and not got[1] and got[2] <= 0, f'{tag}: a puzzle\'s solution shown: all of the panel in view, no scroll in it, the modes away', str(got))
        said = pg.evaluate(LIVE_JS)
        r.check(status(pg) and status(pg) in said, f'{tag}: the solution shown is said to a screen reader', said[:90])
        pg.locator('.panel-buttons button.primary:visible').click(); time.sleep(2)
        r.check(pg.locator('.chips.puzzle-modes').is_visible(), f'{tag}: the next puzzle: the modes are back')
        # a rush over (three skipped): its card whole with no scroll in the panel ("Add the missed" was under the tab bar,
        # the status line half under the buttons), and not green with nothing solved
        pg.locator('.chips.puzzle-modes .rush-chip').click(); pg.click('.rush-start'); time.sleep(2)
        for _ in range(3): pg.locator('.panel-buttons button:visible').nth(0).click(); time.sleep(1.6)
        wait_until(lambda: pg.locator('.rush-over').count() > 0, 5); time.sleep(0.8)
        got = pg.evaluate("""(() => { const a = document.querySelector('aside[data-puzzle-id]'), add = document.querySelector('.rush-over .buttons button'), o = document.querySelector('.rush-over');
          return [a.scrollHeight - a.clientHeight, add ? Math.round(add.getBoundingClientRect().bottom - document.querySelector('.tabs').getBoundingClientRect().top) : null, o.classList.contains('tone-ok')]; })()""")
        r.check(got[0] <= 1 and got[1] is not None and got[1] <= 0 and not got[2], f'{tag}: a rush over: its card and "Add the missed" in view, no scroll in the panel, not green at 0', str(got))
        ctx.close()
    line = SICILIAN['lines'][0]['uci']
    for tag, locale in [('phone-he', 'he-IL'), ('phone-en', 'en-US')]:
        ctx, pg = open_page(b, tag, locale, 390, 844)
        r.check(pg.evaluate('document.documentElement.dir') == ('rtl' if locale == 'he-IL' else 'ltr'), f'{tag}: page direction')
        tour(pg, tag)
        tab(pg, 0); pg.click('.settings-toggle'); time.sleep(0.4)
        r.check(pg.locator('.controls.open').count() == 1 and hscroll(pg) <= 0, f'{tag}: Play settings sheet')
        r.shot(pg, f'{tag}-sheet')
        pg.click('.sheet-done'); time.sleep(0.3)
        tab(pg, 1); open_opening(pg, SICILIAN['id'])
        pg.locator('.actions button').filter(has_text='🎯').first.click(); time.sleep(0.8)
        try:
            for k, u in enumerate(line):
                if k % 2 != 1: continue
                pg.wait_for_selector(f'.pill:has-text("{k}/{len(line)}")', timeout=8000)
                pg.click(f'.learn .board [data-square="{u[:2]}"]'); pg.click(f'.learn .board [data-square="{u[2:4]}"]')
            pg.wait_for_selector('.card.notice.tone-ok', timeout=8000)
            ok = True
        except Exception:
            ok = False
        r.check(ok and hscroll(pg) <= 0, f'{tag}: "Test me" on a Sicilian line by tapping')
        f = pg.evaluate(COORD_JS)
        r.check(f[0] == 16 and f[1] <= 11, f'{tag}: the board\'s coordinates {f[1]}px on a board of {f[2]}px (13px was a third of a square)', str(f))
        r.shot(pg, f'{tag}-learn-done')
        if locale == 'en-US':
            # a wrong move in a puzzle: on a phone its card is not shown, the status line under the board says it
            pg.click('.tabs .tab:has-text("Practice")'); pg.click('.segmented button:has-text("Puzzles")')
            pg.wait_for_selector('.puzzle-stats', timeout=20000)
            wait_until(lambda: solving(status(pg)), 15)
            me = 'w' if 'White' in status(pg) else 'b'
            for _ in range(3):  # any legal move; the rare one that is the answer: the next puzzle, and again
                own = pg.evaluate("(c) => [...document.querySelectorAll('[data-square] [data-piece]')].filter(e => e.offsetParent !== null && e.dataset.piece[0] === c).map(e => e.closest('[data-square]').dataset.square)", me)
                for sq in own:
                    pg.click(f'[data-square="{sq}"]:visible'); dots = pg.evaluate(DOTS_JS)
                    if dots: pg.click(f'[data-square="{dots[-1]}"]:visible'); break
                    pg.click(f'[data-square="{sq}"]:visible')
                time.sleep(1.2)
                if 'Not that move' in status(pg): break
                # the move was right: solved (the next puzzle), or right with more to come ("Right! Now the next move"): skipped
                pg.click('button:visible:has-text("Next puzzle")' if 'Solved' in status(pg) else 'button:visible:has-text("Skip")')
                wait_until(lambda: solving(status(pg)), 15); me = 'w' if 'White' in status(pg) else 'b'
            r.check('Not that move' in status(pg), f'{tag}: a wrong move in a puzzle shows in the status line under the board', status(pg) or 'nothing visible')
            r.check('Not that move' in pg.evaluate(LIVE_JS), f'{tag}: and it is said to a screen reader', pg.evaluate(LIVE_JS)[:90])
            f = pg.evaluate(COORD_JS)
            r.check(f[0] == 16 and f[1] <= 11, f'{tag}: the puzzle board\'s coordinates {f[1]}px on a board of {f[2]}px', str(f))
        ctx.close()


# buttons a finger must hit (shorter than 44px), among the ones that can be seen now
SMALL_JS = """() => [...document.querySelectorAll('button, .account-panel a, .manage-row')].filter(e => e.offsetParent !== null && !e.disabled)
  .map(e => [e, e.getBoundingClientRect().height]).filter(([, h]) => h > 0 && h < 43.5)
  .map(([e, h]) => `${e.className || e.tagName}:${Math.round(h)}`)"""
BADGE_JS = """() => { const b = document.querySelector('.tabs .badge:not(.badge-dot)').getBoundingClientRect(), t = document.querySelector('.tabs .badge:not(.badge-dot)').closest('button');
  const i = t.querySelector('.tab-icon').getBoundingClientRect(), l = t.querySelector('.tab-label').getBoundingClientRect(), tb = t.getBoundingClientRect();
  const over = (x) => Math.max(0, Math.min(b.right, x.right) - Math.max(b.left, x.left)) * Math.max(0, Math.min(b.bottom, x.bottom) - Math.max(b.top, x.top));
  return { icon: over(i) / (i.width * i.height), label: over(l), inside: b.left >= tb.left - 1 && b.right <= tb.right + 1 && b.top >= tb.top }; }"""
SEED_JS = """(n) => { const l = []; for (let i = 0; i < n; i++) l.push({ fen: `r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - ${i} 3`,
  played: 'a3', correct: 'Bc4', source: 'book', repertoire: i < 15 ? 'london' : 'italian', at: 1, box: 0, due: i + 1 });
  localStorage.setItem('chess-trainer:mistakes', JSON.stringify(l)); localStorage.setItem('chess-trainer:guide-dismissed', 'true'); }"""


@section('touch')
def touch(b):
    """Phones: sizes for a finger, the badge, hidden openings in the practice, and the game review on a small screen."""
    # a first visit (the "How to learn here" card): nothing to tap is under the tab bar, and the line picker can be read
    UNDER_TABS = """() => { const t = document.querySelector('.tabs').getBoundingClientRect().top;
      // a button cut by the edge of a panel that scrolls (the phone's side panel ends at the tab bar) is a swipe away, not under the bar
      const inScroll = (e) => { const p = e.closest('aside'); return !!p && getComputedStyle(p).overflowY !== 'visible'; };
      return [...document.querySelectorAll('.learn button, .learn select, .learn a')].filter(e => e.offsetParent && !inScroll(e))
        .map(e => [e.className || e.tagName, e.getBoundingClientRect()]).filter(([, r]) => r.top < t - 0.5 && r.bottom > t + 0.5)
        .map(([c, r]) => `${c}:${Math.round(r.top)}-${Math.round(r.bottom)}`); }"""
    # the opening and line buttons: their name is cut with an ellipsis only when it does not fit
    PICKER = """() => [...document.querySelectorAll('.picker-btn-value')].map(e => [e.scrollWidth, e.clientWidth])"""
    def past_welcome(pg):
        """The first visit asks first whether you play (Welcome.tsx): "I already play" leads to the opening picker."""
        pg.wait_for_selector('.welcome'); pg.locator('.welcome-answer').nth(2).click(); pg.wait_for_selector('.picker-start')
        time.sleep(0.5)  # a tap where the answer was, sooner, is a double tap and is let go (clickGuard.ts): a person reads first
    def to_list(pg):
        """The picker's first step shows three openings; the whole list is one button away."""
        pg.click('.choose-own'); pg.wait_for_selector('.opening-picker .chip')
    # in view without scrolling: both buttons of the first step, above the tab bar
    START_JS = """() => { const t = document.querySelector('.tabs').getBoundingClientRect(), end = t.top > 100 ? t.top : innerHeight;
      return [...document.querySelectorAll('.picker-start button')].map(e => e.getBoundingClientRect()).every(r => r.top >= 0 && r.bottom <= end); }"""
    # the very first visit: which openings do you play? Only those are shown; "Show all" keeps every one
    for locale, pick in (('en-US', True), ('he-IL', False)):
        ctx = b.new_context(locale=locale, viewport={'width': 375, 'height': 812}, is_mobile=True, has_touch=True, first_visit=True)
        pg = ctx.new_page(); r.watch(pg, f'picker-{locale}'); pg.goto(a.url); past_welcome(pg)
        r.check(pg.locator('.opening-picker .chip').count() == 0 and pg.locator('.picker-three li').count() == 3 and str(len(data)) in pg.inner_text('.choose-own'), f'first visit, {locale}: three openings first, the list behind a button', pg.inner_text('.choose-own'))
        to_list(pg)
        r.check(pg.evaluate("document.activeElement === document.querySelector('.opening-picker > strong') && scrollY === 0"), f'first visit, {locale}: the list opens at its top, with the keyboard there')
        all_chips = pg.locator('.opening-picker .chip').count()
        r.check(all_chips == len(data) and pg.locator('.opening-picker button.primary').is_disabled() and hscroll(pg) <= 0 and not pg.evaluate(SMALL_JS),
                f'first visit, {locale}: the opening picker, grouped, every opening once', f'{all_chips} of {len(data)}')
        r.shot(pg, f'picker-{locale}')
        if pick:
            pg.locator('.opening-picker .chip').nth(0).click(); pg.locator('.opening-picker .chip').nth(4).click()
            pg.click('.opening-picker button.primary'); time.sleep(0.5)
            pg.wait_for_selector('.opening-btn'); chips = shown_openings(pg)
            r.check(pg.locator('.opening-picker').count() == 0 and chips == 2 and pg.locator('.guide').count() == 1, f'first visit, {locale}: only the two chosen openings, then the guide', str(chips))
        else:
            pg.click('.opening-picker .show-all'); time.sleep(0.5)
            pg.wait_for_selector('.opening-btn')
            r.check(shown_openings(pg) == len(data), f'first visit, {locale}: "Show all" keeps every opening')
        pg.reload(); pg.wait_for_selector('.learn .stepper')
        r.check(pg.locator('.opening-picker').count() == 0, f'first visit, {locale}: asked once')
        ctx.close()
    # "Not sure? Recommend for me": three openings for a beginner (White, vs 1.e4, vs 1.d4), and Learn opens on the first.
    # Every chip is readable: nothing cut (a long name wraps) and inside the screen; "Sicilian with ...e6" keeps its dots,
    # as "e6" alone would read as a White move
    CHIPS_JS = r"""() => [...document.querySelectorAll('.opening-picker .chip')].filter(c => c.scrollWidth > c.clientWidth + 1
      || c.getBoundingClientRect().left < -0.5 || c.getBoundingClientRect().right > innerWidth + 0.5
      || (c.dataset.rep === 'sicilian' && !c.textContent.includes('...e6'))).map(c => c.textContent)"""
    for locale in ('en-US', 'he-IL', 'es-ES'):
        for w, h in ((375, 812), (1280, 860)):
            ctx = b.new_context(locale=locale, viewport={'width': w, 'height': h}, is_mobile=w < 600, has_touch=w < 600, first_visit=True)
            pg = ctx.new_page(); r.watch(pg, f'recommend-{locale}-{w}'); pg.goto(a.url); past_welcome(pg)
            three = pg.eval_on_selector_all('.picker-three li', 'e => e.map(x => x.dataset.rep)')
            r.check(three == ['london', 'caro', 'slav'] and pg.evaluate(START_JS) and hscroll(pg) <= 0 and (w > 600 or not pg.evaluate(SMALL_JS)), f'first visit, {locale}, {w}px: the three openings and both buttons in view', str(three))
            r.shot(pg, f'start-three-{locale}-{w}')
            # on a phone from the first step, on a desktop from inside the list: both choose the same three
            if w > 600: to_list(pg)
            rec = pg.locator('.recommend-btn' if w > 600 else '.start-three')
            r.check(rec.is_visible() and rec.bounding_box()['y'] < h * (0.5 if w > 600 else 0.8) and not pg.evaluate(CHIPS_JS) and hscroll(pg) <= 0,
                    f'first visit, {locale}, {w}px: the recommendation is in view, every chip readable', str(pg.evaluate(CHIPS_JS)))
            r.shot(pg, f'recommend-{locale}-{w}')
            rec.click(); time.sleep(0.5); pg.wait_for_selector('.opening-btn')
            # inside the guide on a first visit (one card): on a phone the board's step buttons stay above the tab bar
            r.check(pg.locator('.guide .guide-picked').count() == 1 and len(text(pg, '.guide-picked')) > 40 and not pg.evaluate(UNDER_TABS),
                    f'first visit, {locale}, {w}px: says which openings were chosen, and nothing to tap is under the tab bar', text(pg, '.guide-picked')[:90])
            close_sheet(pg); pg.click('.opening-btn')
            reps = pg.eval_on_selector_all('.pick-sheet .sheet-row[data-rep]', 'e => e.map(x => x.dataset.rep)')
            current = pg.get_attribute('.pick-sheet .sheet-row.active', 'data-rep'); close_sheet(pg)
            r.check(reps == ['london', 'caro', 'slav'] and current == 'london' and pg.locator('.guide').count() == 1,
                    f'first visit, {locale}, {w}px: "recommend for me" shows the London, the Caro-Kann and the Slav, and opens the London', f'{reps} {current}')
            manage_openings(pg)
            hidden = pg.locator('.manage-row input:not(:checked)').count()
            r.check(hidden == len(data) - 3, f'  the other openings are hidden, not deleted ({locale}, {w}px)', str(hidden))
            ctx.close()
    # a first visit on smaller phones: the start's text in view above the tab bar (its first line at least), the guide
    # under it a swipe away, and its "Got it" still closes it
    for locale, w, h in (('he-IL', 375, 667), ('en-US', 375, 667), ('he-IL', 390, 844), ('en-US', 360, 640), ('he-IL', 360, 640)):
        ctx, pg = open_page(b, f'first-{locale}-{w}x{h}', locale, w, h)
        pg.wait_for_selector('.learn .stepper'); time.sleep(0.8)
        got = pg.evaluate("""(() => { const t = document.querySelector('.tabs').getBoundingClientRect().top, i = document.querySelector('.panel-info').getBoundingClientRect(),
          l = document.querySelector('.learn-move').getBoundingClientRect(), g = document.querySelector('.card.guide').getBoundingClientRect();
          return [Math.round(i.top), Math.round(l.top), Math.round(g.top), Math.round(t)]; })()""")
        r.check(got[0] < got[3] and got[1] + 24 < got[3] and got[1] < got[2], f'first visit, {locale}, {w}x{h}: the start\'s text above the tab bar, the guide under it', str(got))
        pg.locator('.card.guide button:has-text("Got it"), .card.guide .guide-head button').first.click(); time.sleep(0.4)
        r.check(pg.locator('.card.guide').count() == 0, f'first visit, {locale}, {w}x{h}: "Got it" closes the guide')
        ctx.close()
    for locale in ('en-US', 'he-IL', 'es-ES'):
        ctx, pg = open_page(b, f'first-{locale}', locale, 375, 812)
        pg.wait_for_selector('.learn .stepper'); time.sleep(0.8)
        r.check(pg.locator('.guide').count() == 1 and not pg.evaluate(UNDER_TABS), f'first visit, {locale}, 375x812: nothing to tap under the tab bar', str(pg.evaluate(UNDER_TABS)))
        sizes = pg.evaluate(PICKER)
        r.check(sizes[0][0] <= sizes[0][1], f'first visit, {locale}: the opening button shows the whole name', str(sizes))
        lb = pg.evaluate("[...document.querySelectorAll('.line-btn > span')].filter(e => e.getBoundingClientRect().width > 1 && getComputedStyle(e).display !== 'none').map(e => e.textContent.trim()).join(' ')")
        r.check(lb.split()[-1] == f"1/{len(data[0]['lines'])}" and len(lb) < 14, f'first visit, {locale}: the line button shows "Line 1/N" (its name was always cut; a screen reader still reads it)', lb)
        r.shot(pg, f'first-{locale}')
        # the start's text first, the guide under it (put first, it pushed the text under the tab bar on every phone)
        top = lambda q: pg.evaluate(f"document.querySelector('{q}').getBoundingClientRect().top")
        r.check(top('.learn-move') < top('.card.guide') and top('.learn-move') < top('.tabs') - 60, f'first visit, {locale}: the start\'s text under the buttons, in view, the guide under it', f"{top('.learn-move')} {top('.tabs')}")
        pg.locator('.stepper button.primary').click(); time.sleep(0.5)
        r.check(top('.learn-move') < top('.card.guide') and top('.learn-move') < top('.tabs') - 60, f'first visit, {locale}: after Next, the move\'s note in view, the guide under it', f"{top('.learn-move')} {top('.tabs')}")
        # the test: what it asks and its hint in view, the guide away (it filled the panel and pushed them under the tab bar)
        pg.locator('.actions-2 button').first.click(); time.sleep(0.8)
        r.check(pg.locator('.card.guide').count() == 0 and pg.locator('.test-hint').count() == 1 and top('.test-hint') < top('.tabs') - 30,
                f'first visit, {locale}: in the test, what it asks and its hint above the tab bar, no guide', f"{pg.locator('.card.guide').count()} {top('.test-hint') if pg.locator('.test-hint').count() else '-'} {top('.tabs')}")
        ctx.close()
    for tag, locale, w, h in [('touch-he', 'he-IL', 375, 667), ('touch-en', 'en-US', 360, 740)]:
        ctx, pg = open_page(b, tag, locale, w, h)
        pg.evaluate(SEED_JS, 235); pg.reload(); pg.wait_for_selector('.tabs')
        badge = lambda: int(pg.locator('.tabs .badge:not(.badge-dot)').inner_text()) if pg.locator('.tabs .badge:not(.badge-dot)').count() else 0
        r.check(badge() == 20, f'{tag}: 235 positions are due, the badge shows today\'s 20', str(badge()))
        o = pg.evaluate(BADGE_JS)
        r.check(o['icon'] < 0.2 and o['label'] == 0 and o['inside'], f'{tag}: the badge does not hide the icon', str(o))
        for i, name in [(0, 'Play'), (1, 'Learn'), (3, 'Practice')]:
            tab(pg, i); time.sleep(1.5)
            small = pg.evaluate(SMALL_JS)
            r.check(not small, f'{tag}: {name} has no button too small for a finger', f'{len(small)}: {sorted(set(small))[:6]}')
            r.check(hscroll(pg) <= 0, f'{tag}: {name} has no horizontal scroll')
            r.shot(pg, f'{tag}-{name}')
        tab(pg, 1); time.sleep(0.8)
        end = pg.evaluate("document.querySelector('.learn .stepper').getBoundingClientRect().bottom")
        bar = pg.evaluate("document.querySelector('.tabs').getBoundingClientRect().top")
        r.check(end + 40 <= bar, f'{tag}: Learn shows the step buttons and the start of the explanation without scrolling', f'{end:.0f} / {bar:.0f}')

        # hidden openings leave the practice and come back
        manage_openings(pg); box = pg.locator('.manage-row[data-rep="london"] input')
        time.sleep(0.3)
        small = pg.evaluate(SMALL_JS)
        r.check(not small, f'{tag}: the list of openings has no row too small for a finger', f'{len(small)}: {sorted(set(small))[:6]}')
        box.uncheck(); time.sleep(0.5); pg.keyboard.press('Escape'); time.sleep(0.3)
        r.check('20' in pg.locator('.today:visible').inner_text(), f'{tag}: also in "today"', pg.locator('.today:visible').inner_text()[:60].replace('\n', ' '))
        tab(pg, 0); time.sleep(0.5)
        r.check(re.search(r'220', pg.locator('.trainer aside').inner_text()) is not None, f'{tag}: and in Play')
        tab(pg, 3); pg.locator('.practice .segmented button').nth(1).click(); wait_until(lambda: '20' in pg.locator('.status').last.inner_text(), 10); time.sleep(0.3)
        r.check('20' in pg.locator('.status').last.inner_text() and 'London' not in pg.locator('main').last.inner_text() and '\u05dc\u05d5\u05e0\u05d3\u05d5\u05df' not in pg.locator('main').last.inner_text(),
                f'{tag}: the practice starts with an opening that is shown', pg.locator('main').last.inner_text()[-120:].replace('\n', ' '))
        stored = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:mistakes')).length")
        r.check(stored == 235, f'{tag}: nothing was deleted', str(stored))
        pg.evaluate("""() => { const l = JSON.parse(localStorage.getItem('chess-trainer:mistakes')).filter(m => m.repertoire === 'london');
          localStorage.setItem('chess-trainer:mistakes', JSON.stringify(l)); }""")
        pg.reload(); pg.wait_for_selector('.tabs'); tab(pg, 3); pg.locator('.practice .segmented button').nth(1).click(); time.sleep(0.8)
        r.check(pg.locator('.drill-empty').count() == 1 and '15' in pg.locator('.drill-empty').inner_text() and pg.locator('.drill-empty p').count() == 1, f'{tag}: only hidden ones left: the empty screen says so',
                pg.locator('.drill-empty').inner_text()[:120].replace('\n', ' ') if pg.locator('.drill-empty').count() else 'not empty')
        tab(pg, 1); time.sleep(0.5)
        manage_openings(pg); pg.locator('.manage-row[data-rep="london"] input').check(); time.sleep(0.5); pg.keyboard.press('Escape')
        r.check(badge() == 15, f'{tag}: showing the opening brings them back', str(badge()))

        # account panel
        if pg.locator('.account-tab').count():
            pg.click('.account-tab'); time.sleep(0.4)
            small = pg.evaluate(SMALL_JS)
            r.check(not small, f'{tag}: account has no button too small for a finger', f'{len(small)}: {sorted(set(small))[:6]}')
            pg.locator('.account-panel .icon-btn').click()

        # My review and the game review
        tab(pg, 2); pg.fill('.review input', a.chesscom); pg.locator('.review button.primary').first.click()
        pg.wait_for_selector('.recent-game', timeout=180000); time.sleep(1)
        small = pg.evaluate(SMALL_JS)
        r.check(not small, f'{tag}: My review has no button too small for a finger', f'{len(small)}: {sorted(set(small))[:6]}')
        r.check(hscroll(pg) <= 0, f'{tag}: My review has no horizontal scroll')
        pg.locator('.recent-game').first.click(); pg.wait_for_selector('.game-review')
        pg.evaluate('scrollTo(0, 0)')
        for _ in range(9): pg.locator('.step-next').click()
        time.sleep(0.5)
        box = pg.evaluate("""() => { const t = (q) => document.querySelector(q).getBoundingClientRect();
          return { coach: t('.game-review .coach').bottom, bar: t('.tabs').top, board: t('.game-review .review-board').width, head: t('.game-review-head').height, scroll: scrollY }; }""")
        r.check(box['coach'] <= box['bar'] and box['scroll'] == 0, f'{tag}: game review shows the whole coach card without scrolling', str(box))
        info = pg.locator('.game-review-info').inner_text()
        r.check(not re.search(r'\d+[./]\d+[./]\d{2,4}', info) and  # no date (a name may have digits)
                pg.evaluate("(() => { const e = document.querySelector('.game-review-info'); return e.scrollWidth <= e.clientWidth + 1; })()"), f'{tag}: the opponent is not cut', info)
        r.check(box['board'] >= 260, f'{tag}: and the board is still big', str(box['board']))
        small = pg.evaluate(SMALL_JS)
        r.check(not small, f'{tag}: game review has no button too small for a finger', f'{len(small)}: {sorted(set(small))[:6]}')
        r.check(hscroll(pg) <= 0, f'{tag}: game review has no horizontal scroll')
        r.shot(pg, f'{tag}-game-review')
        # the marks of two characters drawn in their order: in Hebrew the page's direction reversed them, ?! read !?
        wait_until(lambda: pg.evaluate("document.querySelectorAll('.review-moves .cls-icon').length") > 3, 90, 1)
        drawn = pg.evaluate(GLYPHS_JS)
        r.check(drawn and all(g == t for g, t in drawn), f'{tag}: the marks ?! and ?? are drawn as written', str(drawn[:8]))
        ctx.close()


# [what a move's mark says, the order its characters are drawn in] for each mark of two characters on the page
GLYPHS_JS = """[...document.querySelectorAll('.cls-icon.cls-inaccuracy, .cls-icon.cls-blunder')].map(e => {
  const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), n = w.nextNode(), r = document.createRange(), at = [];
  for (let i = 0; i < n.length; i++) { r.setStart(n, i); r.setEnd(n, i + 1); at.push([r.getBoundingClientRect().left, n.data[i]]); }
  return [at.sort((x, y) => x[0] - y[0]).map(x => x[1]).join(''), n.data]; }).filter(x => x[1].length === 2)"""


@section('errors')
def errors(b):
    """A screen that throws shows a card with the way back (ErrorBoundary.tsx); the rest of the app works; the log keeps it."""
    ctx = b.new_context(locale='en-US', viewport={'width': 375, 'height': 740}, has_touch=True)
    pg = ctx.new_page()  # not watched: the crash it makes on purpose is logged to the console
    pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
    pg.evaluate("sessionStorage.setItem('chess-trainer:qa-crash', 'learn')")
    pg.reload(); pg.wait_for_selector('.tabs', timeout=60000); tab(pg, 1); time.sleep(0.5)
    card = text(pg, '.screen-error')
    r.check('Something went wrong on this screen' in card and pg.locator('.screen-error button:has-text("Try again")').count() == 1,
            'errors: a screen that throws shows what happened and the way back', card[:120])
    r.shot(pg, 'errors-card')
    tab(pg, 0); time.sleep(1)
    r.check(pg.locator('.board:visible').count() == 1, 'errors: the other screens go on working (Play shows its board)')
    pg.click('.account-tab'); time.sleep(0.5)
    row = text(pg, '.error-log-row')
    r.check('1 error on this device' in row, 'errors: the settings show the log, to copy for a bug report', row)
    synced = pg.evaluate("Object.keys(localStorage).includes('chess-trainer:error-log')")
    pg.keyboard.press('Escape'); time.sleep(0.3)
    tab(pg, 1); time.sleep(0.3)
    pg.click('.screen-error button:has-text("Try again")'); time.sleep(1)
    r.check(pg.locator('.screen-error').count() == 0 and pg.locator('.board:visible').count() == 1, 'errors: "Try again" brings the screen back')
    pg.click('.account-tab'); time.sleep(0.4); pg.click('.error-log-row button:has-text("Clear")'); time.sleep(0.3)
    r.check(synced and pg.locator('.error-log-row').count() == 0, 'errors: "Clear" empties the log, and its row goes')
    pg.keyboard.press('Escape'); time.sleep(0.3)
    pg.evaluate("window.dispatchEvent(new ErrorEvent('error', { message: 'ResizeObserver loop completed with undelivered notifications.' }))")
    pg.evaluate("window.dispatchEvent(new ErrorEvent('error', { message: 'Uncaught TypeError: x is undefined', error: new TypeError('x is undefined') }))")
    log = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:error-log') || '[]').map(e => e.message)")
    r.check(log == ['x is undefined'], 'errors: a real error is logged, the browser’s harmless ResizeObserver note is not', str(log))
    ctx.close()
    # a screen whose file did not come is said so, and is not counted as a screen that fell
    ctx = b.new_context(locale='en-US', viewport={'width': 375, 'height': 740}, has_touch=True, service_workers='block')
    ctx.add_init_script("localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"')")
    ctx.route('https://firestore.googleapis.com/**', lambda route: route.abort())
    ctx.route(re.compile(r'/(assets|src)/Practice[-.]'), lambda route: route.abort())
    pg = ctx.new_page(); pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000); tab(pg, 3); pg.wait_for_selector('.screen-error', timeout=15000)
    fell = lambda: pg.evaluate("Object.values(JSON.parse(localStorage.getItem('chess-trainer:stats-queue') || '{}').day || {}).reduce((n, d) => n + (d.screen_error || 0), 0)")
    missing, said = fell(), text(pg, '.screen-error')
    pg.evaluate("sessionStorage.setItem('chess-trainer:qa-crash', 'learn')"); tab(pg, 1); time.sleep(0.6)
    r.check('The app was updated' in said, 'errors: a file that did not come is said as that', said[:100])
    r.check(missing == 0 and fell() >= 1, 'errors: it is not counted as a screen that fell; one that threw is', f'{missing} {fell()}')
    # a file of the app that does not come: gone from the server (a new version was deployed: 404) reloads the page
    # once; a network failure (offline) does not, and the app goes on as it is. No service worker: it would serve the file
    def lang_file_fails(how, reloads=False):
        c = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900}, service_workers='block'); p2 = c.new_page()
        c.route('**/assets/es-*.js', how)
        p2.goto(a.url); p2.wait_for_selector('.tabs', timeout=60000)
        loads = []; p2.on('load', lambda _: loads.append(1))
        pick_lang(p2, 'es')
        end = time.time() + 30
        while reloads and not loads and time.time() < end: p2.wait_for_timeout(100)  # not time.sleep: the route answers only while Playwright runs
        p2.wait_for_timeout(4000)  # a second one, or one that should not come
        c.close()
        return len(loads)
    n = lang_file_fails(lambda route: route.abort())
    r.check(n == 0, 'errors: a file that fails on the network does not reload the page', str(n))
    n = lang_file_fails(lambda route: route.fulfill(status=404, body=''), True)
    r.check(n == 1, 'errors: a file gone from the server (a new version) reloads the page, once', str(n))
    ctx.close()


@section('lang')
def languages(b):
    # Hebrew: the openings' texts come on demand (i18n.ts requireExplanations): Learn and Play wait for them, and the
    # first name shown is already Hebrew (no English one first); a lesson's first load does not ask for them
    for where in ('learn', 'play'):
        c = b.new_context(locale='he-IL', viewport={'width': 390, 'height': 844}, service_workers='block')
        c.add_init_script("""localStorage.setItem('chess-trainer:openings-chosen', 'true'); localStorage.setItem('chess-trainer:guide-dismissed', 'true');
          window.__first = null; new MutationObserver(() => { const e = document.querySelector('.opening-btn, .trainer .settings-toggle, .trainer .status-text');
            if (e && e.textContent.trim() && window.__first === null) window.__first = e.textContent.trim(); }).observe(document, { subtree: true, childList: true, characterData: true });""")
        p = c.new_page(); r.watch(p, f'explained-{where}'); asked = []
        p.on('request', lambda q: asked.append(q.url) if 'repertoire.he' in q.url else None)
        p.goto(a.url + f'/?lang=he&tab={where}'); p.wait_for_selector('.learn-header, .trainer', timeout=60000); time.sleep(1.5)
        first = p.evaluate('window.__first') or ''
        r.check(bool(re.search('[\u0590-\u05ff]', first)) and len(asked) == 1, f'Hebrew, {where}: the openings\' texts come on demand, the first name shown is Hebrew', f'{first[:40]} ({len(asked)} asked)')
        c.close()
    # (no service worker here: it keeps every file of the build for offline, the page did not ask for them)
    c = b.new_context(locale='he-IL', viewport={'width': 390, 'height': 844}, service_workers='block'); p = c.new_page(); asked = []
    p.on('request', lambda q: asked.append(q.url) if 'repertoire.he' in q.url else None)
    p.goto(a.url + '/?lang=he&basics=1'); p.wait_for_selector('#basics-board [data-square=e4]', timeout=60000); time.sleep(1.5)
    r.check(not asked, 'Hebrew, a lesson opened first: the openings\' texts are not downloaded', str(len(asked)))
    c.close()
    """Spanish: chosen by the browser, every screen, kept after a reload, offline, and what happens when its texts cannot load."""
    src = (pathlib.Path(__file__).resolve().parents[2] / 'src/lang/es.ts').read_text(encoding='utf-8')
    # English sentences that must not show (explanations of openings stay English, so only the interface's own texts)
    english = [k for k in re.findall(r"^  '([^'{]+)':", src, re.M) if len(k.split()) >= 3]
    left = lambda pg: [k for k in english if k in pg.evaluate('document.body.innerText')]
    # the longest language on a computer: no button's name past its edge ("Nueva partida" by 9px, "Ponme a prueba en
    # esta línea" by 32px; a name cut with "…" on purpose does not count)
    CUT = "[...document.querySelectorAll('main button, .screen button')].filter(b => b.offsetParent && b.scrollWidth > b.clientWidth + 1 && getComputedStyle(b).textOverflow !== 'ellipsis').map(b => b.textContent.trim())"
    for w, h in ((1280, 900), (1024, 768)):
        ctx = b.new_context(locale='es-ES', viewport={'width': w, 'height': h}); pg = ctx.new_page(); r.watch(pg, f'es-cut-{w}')
        pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
        for t in (0, 1, 3):
            tab(pg, t); time.sleep(1.2)
            cut = pg.evaluate(CUT)
            r.check(not cut, f'Spanish, {w}px, {TABS[t]}: every button\'s name whole', str(cut))
        ctx.close()
    # Play's settings sheet on a phone, its options open: the longest language never runs past the screen
    for locale in ('es-ES', 'he-IL'):
        ctx, pg = open_page(b, f'settings-{locale}', locale, 360, 740)
        pg.click('[data-tab=play]'); time.sleep(1); pg.click('.settings-toggle'); time.sleep(0.4); pg.locator('.more-settings summary').click(); time.sleep(0.3)
        wide = pg.evaluate("[...document.querySelectorAll('.controls.open *')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 0.5).map(e => e.className || e.tagName)")
        r.check(not wide and hscroll(pg) <= 0, f'settings sheet, {locale}, 360px: every option inside the screen', str(wide[:4]))
        ctx.close()
    # a link's language wins over the browser's, is kept, and leaves the address bar (the other parameters stay)
    ctx, pg = open_page(b, 'lang-link', 'en-US', 1280, 900, a.url.rstrip('/') + '/?lang=he&utm_source=facebook#x')
    time.sleep(0.5)
    r.check(pg.evaluate('document.documentElement.lang') == 'he' and pg.evaluate('location.search + location.hash') == '?utm_source=facebook#x',
            'a link with ?lang=he: Hebrew, and only the other parameters stay', pg.evaluate('location.href'))
    pg.goto(a.url); pg.wait_for_selector('.tabs')
    r.check(pg.evaluate('document.documentElement.lang') == 'he', 'the language of the link is kept')
    pg.goto(a.url.rstrip('/') + '/?lang=xx'); pg.wait_for_selector('.tabs')
    r.check(pg.evaluate('document.documentElement.lang') == 'he' and pg.evaluate('location.search') == '', 'an unknown ?lang= changes nothing, and is removed too')
    ctx.close()
    for tag, w, h in [('es-desktop', 1280, 900), ('es-phone', 360, 740)]:
        ctx, pg = open_page(b, tag, 'es-MX', w, h)
        r.check(pg.evaluate('document.documentElement.lang + document.documentElement.dir') == 'esltr', f'{tag}: a Spanish browser gets Spanish')
        r.check('ajedrez' in pg.title(), f'{tag}: title', pg.title())
        for i, name in enumerate(['play', 'learn', 'review', 'practice']):
            tab(pg, i); time.sleep(2 if i != 3 else 4)
            r.check(not left(pg) and hscroll(pg) <= 0, f'{tag}: {name} is in Spanish and fits', f'{left(pg)[:4]} scroll {hscroll(pg)}')
            r.shot(pg, f'{tag}-{name}')
        cut = pg.evaluate("[...document.querySelectorAll('.tabs .tab-label')].filter(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().height > 22).map(e => e.innerText)")
        r.check(not cut, f'{tag}: the tab names fit', str(cut))
        tab(pg, 1); time.sleep(0.5)
        r.check('están en inglés' in pg.locator('.learn').inner_text(), f'{tag}: Learn says the explanations are in English')
        tab(pg, 3); pg.locator('.practice .segmented button').nth(1).click(); time.sleep(0.5)
        r.check('Aún no hay errores guardados' in pg.inner_text('body') and not left(pg), f'{tag}: my mistakes (a first visit)', str(left(pg)[:4]))
        if tag == 'es-desktop':
            tab(pg, 2); pg.fill('.review input', a.chesscom); pg.locator('.review button.primary').first.click()
            pg.wait_for_selector('.recent-game', timeout=180000); time.sleep(2)
            r.check(not left(pg) and 'Desconocida' not in text(pg, '.strengths'), f'{tag}: the whole review is in Spanish', str(left(pg)[:6]))
            pg.screenshot(path=str(SHOTS / f'{tag}-review-full.png'), full_page=True)
            pg.locator('.recent-game').first.click(); pg.wait_for_selector('.game-review')
            for _ in range(3): pg.locator('.step-next').click()
            r.check(wait_until(lambda: 'Aún se está analizando' not in text(pg, '.coach'), 30) and not left(pg), f'{tag}: game review', f"{text(pg, '.coach')[:90]} {left(pg)[:4]}")
            r.shot(pg, f'{tag}-game-review')
        ctx.close()

    # switching, and keeping the choice
    ctx, pg = open_page(b, 'es-switch', 'en-US', 1280, 900)
    asked = []
    pg.on('request', lambda q: asked.append(q.url) if '/assets/es-' in q.url else None)
    pg.reload(); pg.wait_for_selector('.tabs'); pg.wait_for_timeout(500)
    r.check(not asked and pg.evaluate('document.documentElement.lang') == 'en', 'English does not download the Spanish texts', str(len(asked)))
    pick_lang(pg, 'es'); pg.wait_for_function("document.documentElement.lang === 'es'")
    r.check('Aprender' in pg.inner_text('.tabs'), 'switching to Spanish')
    pg.reload(); pg.wait_for_selector('.tabs')
    r.check('Aprender' in pg.inner_text('.tabs'), 'Spanish is kept after a reload')
    pick_lang(pg, 'he'); pg.wait_for_function("document.documentElement.dir === 'rtl'")
    pick_lang(pg, 'en'); pg.wait_for_function("document.documentElement.lang === 'en'")
    r.check('Learn' in pg.inner_text('.tabs'), 'and back through Hebrew to English')
    ctx.close()

    # the Spanish texts cannot be loaded: the app works in English
    ctx = b.new_context(locale='es-ES', viewport={'width': 1280, 'height': 900}, service_workers='block'); pg = ctx.new_page()
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    ctx.route('**/assets/es-*.js', lambda route: route.abort())
    pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=15000)
    r.check('Learn' in pg.inner_text('.tabs') and not errs, 'without the Spanish file the app opens in English', str(errs))
    ctx.close()

    # offline after one visit
    ctx, pg = open_page(b, 'es-offline', 'es-ES', 1280, 900)
    pg.evaluate('navigator.serviceWorker.ready.then(() => true)'); time.sleep(3)
    pg.reload(); pg.wait_for_selector('.tabs'); time.sleep(2)
    ctx.set_offline(True); pg.reload(); pg.wait_for_selector('.tabs')
    r.check('Aprender' in pg.inner_text('.tabs'), 'Spanish works offline')
    ctx.close()


@section('fonts')
def fonts(b):
    """Heebo is served from the site itself: no request leaves it on load, and Hebrew and Latin are drawn in Heebo."""
    from urllib.parse import urlparse
    host = urlparse(a.url).netloc
    FONT_JS = r"""() => { const c = document.createElement('canvas').getContext('2d'), out = {};
      for (const w of [400, 500, 700]) for (const [k, t] of [['he', '\u05e4\u05ea\u05d9\u05d7\u05d5\u05ea \u05e9\u05dc\u05d5\u05de\u05d3\u05d9\u05dd \u05e6\u05e2\u05d3 \u05d0\u05d7\u05e8 \u05e6\u05e2\u05d3'], ['en', 'Openings you learn step by step']]) {
        c.font = `${w} 16px Heebo, monospace`; const heebo = c.measureText(t).width; c.font = `${w} 16px monospace`;
        out[`${k}${w}`] = document.fonts.check(`${w} 16px Heebo`, t) && Math.abs(heebo - c.measureText(t).width) > 1; }
      const files = performance.getEntriesByType('resource').map(e => e.name).filter(n => /\.woff2?($|\?)/.test(n));
      return { out, files }; }"""
    for locale, lang in (('he-IL', 'he'), ('en-US', 'en')):
        for w, h in ((390, 844), (1280, 860)):
            ctx = b.new_context(locale=locale, viewport={'width': w, 'height': h}, is_mobile=w < 600, has_touch=w < 600)
            pg = ctx.new_page(); r.watch(pg, f'fonts-{lang}-{w}'); away = []
            pg.on('request', lambda q: urlparse(q.url).netloc not in (host, '') and away.append(q.url[:80]))
            pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000); pg.evaluate('document.fonts.ready'); time.sleep(1)
            res = pg.evaluate(FONT_JS)
            want = [k for k in res['out'] if k.startswith(lang)]
            r.check(not away, f'fonts, {lang}, {w}px: no request leaves the site on load', str(away[:5]))
            r.check(all(res['out'][k] for k in want) and res['files'] and all(urlparse(f).netloc == host for f in res['files']),
                    f'fonts, {lang}, {w}px: drawn in Heebo (400/500/700), served from the site', str(res))
            ctx.close()


@section('refresh')
def refresh(b):
    """A mastered line comes back to be tested after a few days: "Refresh 1 line" in Today, a mark in the line list,
    the button starts the test at once, and a clean test sends it away again (for 7 days)."""
    lon = data[0]; day = 24 * 3600 * 1000
    now = int(time.time() * 1000)
    m = {lon['id']: {lon['lines'][1]['id']: {'tries': 1, 'clean': 1, 'last': 0, 'at': now - 4 * day, 'streak': 1},
                     lon['lines'][0]['id']: {'tries': 1, 'clean': 0, 'last': 2, 'at': now - 9 * day, 'streak': 0},
                     lon['lines'][2]['id']: {'tries': 2, 'clean': 2, 'last': 0, 'at': now - 4 * day, 'streak': 2}}}
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900})
    # the feedback link of the live site in the result card (a local build has no project to send to)
    ctx.add_init_script("localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"')")
    ctx.route('https://firestore.googleapis.com/**', lambda route: route.fulfill(status=200, body='{}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
    ctx.add_init_script("if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');"
                        f"localStorage.setItem('chess-trainer:mastery', {json.dumps(json.dumps(m))});"
                        "localStorage.setItem('chess-trainer:openings-chosen', 'true'); localStorage.setItem('chess-trainer:guide-dismissed', 'true');"
                        "localStorage.setItem('chess-trainer:screen', '\"learn\"'); }")
    pg = ctx.new_page(); r.watch(pg, 'refresh'); pg.goto(a.url); pg.wait_for_selector('.learn-header', timeout=60000)
    btn = pg.locator('.today:visible .refresh-lines')  # the header's, or under the buttons on a phone: only one shows
    r.check(btn.count() == 1 and 'Refresh 1 line' in btn.inner_text(), 'refresh: Today offers the one line that is due (not the one to learn, not the one tested recently)', text(pg, '.today:visible'))
    open_opening(pg, lon['id'])
    pg.click('.line-btn')
    marks = pg.locator('.pick-sheet .sheet-line')
    due = [i for i in range(marks.count()) if marks.nth(i).locator('.refresh-mark').count()]
    r.check(due == [1], 'refresh: the line list marks it', str(due))
    close_sheet(pg)
    pg.click('.today:visible .refresh-lines'); time.sleep(0.8)
    n = len(lon['lines'][1]['uci'])
    r.check(current_line(pg) == 1 and pg.locator(f'.pill:text-is("Test · 0/{n}")').count() == 1, 'refresh: the button opens the line and starts its test')
    for k, u in enumerate(lon['lines'][1]['uci']):
        if k % 2: continue
        pg.wait_for_selector(f'.pill:text-is("Test · {k}/{n}")', timeout=8000)
        pg.click(f'.learn .board [data-square="{u[:2]}"]'); pg.click(f'.learn .board [data-square="{u[2:4]}"]')
    r.check(wait_until(lambda: pg.locator('.card.notice.tone-ok').count() == 1, 10), 'refresh: the test is passed')
    r.check('comes back for a test in 7 days' in text(pg, '.learn-done'), 'refresh: it says when the line comes back (7 days after two clean runs)', text(pg, '.learn-done'))
    over = pg.evaluate("(() => { const i = document.querySelector('.learn .panel-info'); return i.scrollHeight - i.clientHeight })()")
    r.check(over <= 1 and pg.locator('.learn-done .feedback-link').count() == 1, "refresh: the test's result card all in view on a computer, with its feedback link (it was cut under its buttons)", f'{over}px hidden')
    pg.click('.actions button:has-text("Back to study")'); time.sleep(0.4)
    rec = pg.evaluate(f"JSON.parse(localStorage.getItem('chess-trainer:mastery'))[{json.dumps(lon['id'])}][{json.dumps(lon['lines'][1]['id'])}]")
    r.check(pg.locator('.today:visible .refresh-lines').count() == 0 and rec['streak'] == 2, 'refresh: a clean test sends it away, two clean in a row', str(rec))
    # the same line passed again on the same day: the wait stays 7 days
    pg.click('button:visible:has-text("Test me")'); time.sleep(0.8)  # the pieces go back to the start
    for k, u in enumerate(lon['lines'][1]['uci']):
        if k % 2: continue
        pg.wait_for_selector(f'.pill:text-is("Test · {k}/{n}")', timeout=8000)
        pg.click(f'.learn .board [data-square="{u[:2]}"]'); pg.click(f'.learn .board [data-square="{u[2:4]}"]')
    r.check(wait_until(lambda: 'comes back for a test in 7 days' in text(pg, '.learn-done'), 10), 'refresh: passed again on the same day, it still comes back in 7 days', text(pg, '.learn-done'))
    ctx.close()


@section('share')
def share(b):
    """"Share this line": a link copied on a desktop opens the same line in Learn for someone else, without the first
    question of which openings to play, also when that opening is hidden there; the parameter leaves the address bar."""
    lon, caro = data[0], next(x for x in data if x['id'] == 'caro')
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900}, permissions=['clipboard-read', 'clipboard-write'])
    ctx.add_init_script("localStorage.setItem('chess-trainer:openings-chosen', 'true'); localStorage.setItem('chess-trainer:guide-dismissed', 'true')")
    pg = ctx.new_page(); r.watch(pg, 'share'); pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
    pg.click('.tabs [data-tab=learn]'); open_opening(pg, lon['id']); pick_line(pg, 2)
    pg.click('.share-line button')
    r.check(wait_until(lambda: 'Link copied' in text(pg, '.share-line'), 5), 'share: the link is copied', text(pg, '.share-line'))
    url = pg.evaluate('navigator.clipboard.readText()')
    r.check(f"line={lon['id']}%2F" in url, 'share: the link names the opening and the line', url)
    open_opening(pg, caro['id']); pick_line(pg, 1); pg.click('.share-line button'); time.sleep(0.3)
    caro_url = pg.evaluate('navigator.clipboard.readText()')
    ctx.close()
    # someone else, on a first visit (Play was their last tab: the link still opens Learn)
    ctx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    ctx.add_init_script("if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem('chess-trainer:screen', '\"play\"'); }")
    pg = ctx.new_page(); r.watch(pg, 'share-friend'); pg.goto(url + '&utm_source=test'); pg.wait_for_selector('.tabs', timeout=60000); time.sleep(0.5)
    r.check(pg.locator('.opening-picker').count() == 0 and pg.locator('.learn-header').count() == 1, 'share: a first visit from the link skips the opening question and shows Learn')
    r.check(lon['id'] and current_line(pg) == 2 and pg.locator(f'.pick-sheet').count() == 0, 'share: the same line is open', str(current_line(pg)))
    r.check('line=' not in pg.url and 'utm_source=test' in pg.url, 'share: the parameter leaves the address bar, the others stay', pg.url)
    r.check('A line shared with you' in text(pg, '.learn'), 'share: it says the line was shared', text(pg, '.guide-picked, .picked-note'))
    ctx.close()
    # with the guide gone, a card of its own; showing the guide's sentence or the card, Learn must not cut its buttons
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900})
    ctx.add_init_script("if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem('chess-trainer:guide-dismissed', 'true'); }")
    pg = ctx.new_page(); r.watch(pg, 'share-card'); pg.goto(url); pg.wait_for_selector('.learn-header', timeout=60000); time.sleep(0.5)
    r.check(pg.locator('.picked-note').count() == 1, 'share: without the guide the note is a card of its own')
    pg.click('.picked-note button'); time.sleep(0.2)
    r.check(pg.locator('.picked-note').count() == 0, 'share: "Got it" closes it')
    ctx.close()
    # the opening is hidden on the device that opens the link: it is shown again
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900})
    ctx.add_init_script("if (!sessionStorage.getItem('s')) { sessionStorage.setItem('s', '1'); localStorage.setItem('chess-trainer:openings-chosen', 'true');"
                        "localStorage.setItem('chess-trainer:guide-dismissed', 'true'); localStorage.setItem('chess-trainer:hidden-repertoires', JSON.stringify(['caro'])); }")
    pg = ctx.new_page(); r.watch(pg, 'share-hidden'); pg.goto(caro_url); pg.wait_for_selector('.learn-header', timeout=60000); time.sleep(0.5)
    r.check(caro['lines'][1]['name'][:12] in text(pg, '.line-btn') and current_line(pg) == 1 and 'Caro' in text(pg, '.opening-btn'),
            'share: a hidden opening is shown again for the link', text(pg, '.opening-btn') + ' | ' + text(pg, '.line-btn'))
    pg.goto(a.url + '?line=nothing%2Fhere'); pg.wait_for_selector('.learn-header', timeout=60000); time.sleep(0.3)
    r.check('line=' not in pg.url and 'was not found' in text(pg, '.picked-note'), 'share: a link to nothing the app has says so, in Learn', pg.url + ' | ' + text(pg, '.picked-note'))
    pg.goto(a.url + f"?line={caro['id']}%2Fno-such-line"); pg.wait_for_selector('.learn-header', timeout=60000); time.sleep(0.3)
    r.check('Caro' in text(pg, '.opening-btn') and current_line(pg) == 0 and 'no longer in the app' in text(pg, '.picked-note'),
            'share: a line gone from an opening opens the opening, and says so', text(pg, '.opening-btn') + ' | ' + text(pg, '.picked-note'))
    ctx.close()


@section('newversion')
def newversion(b):
    """An installed app back on the screen after a while (no page loaded): a new version on the server is offered."""
    ctx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); r.watch(pg, 'newversion')
    pg.clock.install()
    pg.goto(a.url); pg.wait_for_selector('.tabs')
    # under the service worker, as an installed app is (it keeps the page: the question must not get the kept one)
    pg.evaluate("navigator.serviceWorker.ready"); pg.reload(); pg.wait_for_selector('.tabs')
    r.check(pg.evaluate("!!navigator.serviceWorker.controller"), 'new version: the page is under the service worker')
    # the server's page, as the app gets it (Playwright's routing does not see a request the service worker lets through):
    # window.__new swaps its script for another, as a new version would
    pg.evaluate("""() => { const real = window.fetch; window.__asked = []; window.__new = false;
      window.fetch = async (u, o) => { const res = await real(u, o); if (u !== '/') return res; window.__asked.push(o && o.cache);
        const html = await res.text(); return new Response(window.__new ? html.replace(/\\/assets\\/index-[^"]+\\.js/, '/assets/index-NEWVERSION.js') : html, { status: res.status }); }; }""")
    asked = lambda: pg.evaluate('window.__asked')
    def away(minutes):
        pg.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'))")
        pg.clock.fast_forward(minutes * 60_000)
        pg.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange'))")
        time.sleep(1.2)
    banner = lambda: pg.locator('.new-version').count()
    away(5)
    r.check(not asked() and not banner(), 'new version: 5 minutes away, nothing asked', str(asked()))
    away(40)
    r.check(asked() == ['no-store'] and not banner(), 'new version: 40 minutes away, the server is asked (not the cache); the same version, nothing shown', str(asked()))
    # the service worker lets that question through to the server: the page it keeps is not the answer
    got = pg.evaluate("caches.open('chess-trainer-v5').then(c => c.put('/', new Response('KEPT', { headers: { 'content-type': 'text/html' } }))).then(() => window.fetch('/', { cache: 'no-store', headers: { 'x-version-check': '1' } })).then(r => r.text()).then(t => t.slice(0, 40))")
    r.check('KEPT' not in got and '<!' in got.upper(), 'new version: the question gets the server\'s page under the service worker, not the kept one', got)
    pg.evaluate('window.__asked = []; window.__new = true'); away(40)
    r.check(len(asked()) == 1 and banner() == 1 and 'A new version' in text(pg, '.new-version'), 'new version: a new one on the server is offered', str(asked()))
    r.shot(pg, 'new-version')
    pg.click('.new-version button:has-text("Not now")'); time.sleep(0.3)
    r.check(not banner(), 'new version: "Not now" puts it away')
    pg.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })")
    ctx.close()


@section('backup')
def backup(b):
    """Settings: the progress saved to a file on one device, restored on another: merged, nothing lost."""
    def mistake(fen, san):
        return {'fen': fen, 'played': 'h3', 'correct': san, 'source': 'book', 'repertoire': 'london', 'at': 1795000000000, 'box': 0, 'due': 1795000000000}
    one = mistake('rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2', 'Bf4')
    two = mistake('rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR w KQkq - 2 3', 'e3')
    def device(m):
        ctx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 844}, accept_downloads=True); pg = ctx.new_page(); r.watch(pg, 'backup')
        pg.goto(a.url); pg.wait_for_selector('.tabs')
        pg.evaluate("m => localStorage.setItem('chess-trainer:mistakes', JSON.stringify([m]))", m); pg.reload(); pg.wait_for_selector('.tabs')
        pg.click('.account-tab'); pg.wait_for_selector('.backup-row')
        return ctx, pg
    c1, p1 = device(one)
    with p1.expect_download() as dl: p1.click('.save-backup')
    path = str(pathlib.Path(SHOTS).parent / 'backup-qa.json'); dl.value.save_as(path); saved = json.loads(open(path, encoding='utf-8').read())  # kept past the context
    keys = sorted(saved.get('data', {}))
    r.check(saved.get('kind') == 'chess-trainer-backup' and 'chess-trainer:mistakes' in keys and dl.value.suggested_filename.startswith('chess-trainer-backup-'),
            'backup: the progress is saved to a file', f'{dl.value.suggested_filename} {keys[:6]}')
    r.check(not any(k.endswith(x) for k in keys for x in ('stats-device', 'stats-queue', 'error-log', 'cloud-owner')), 'backup: not what belongs to this device only (the counts, the error log, sign-in)', str(keys))
    r.shot(p1, 'backup-settings')
    c1.close()
    c2, p2 = device(two)
    wrong = os.path.join(os.path.dirname(path), 'not-a-backup.json'); open(wrong, 'w').write('{"hello": 1}')
    p2.set_input_files('.backup-row input[type=file]', wrong); time.sleep(0.5)
    r.check('not a backup' in text(p2, '.account-panel, .sheet, body'), 'backup: another file is refused, and says so')
    with p2.expect_navigation(timeout=15000): p2.set_input_files('.backup-row input[type=file]', path)
    p2.wait_for_selector('.tabs')
    got = p2.evaluate("JSON.parse(localStorage.getItem('chess-trainer:mistakes') || '[]').map(m => m.correct).sort()")
    r.check(got == ['Bf4', 'e3'], 'backup: restored on another device, merged with what was there', str(got))
    r.check(p2.locator('.backup-inapp').count() == 0, 'backup: in a usual browser, no note about the in-app browser')
    c2.close()
    # a browser that keeps nothing (the app keeps it in memory): a restore would be gone with the reload after it
    c4 = b.new_context(locale='en-US', viewport={'width': 390, 'height': 844}); p4 = c4.new_page(); r.watch(p4, 'backup-nothing-kept')
    p4.add_init_script("Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } })")
    p4.goto(a.url + '/?lang=en'); p4.wait_for_selector('.tabs'); p4.click('.account-tab'); p4.wait_for_selector('.backup-row')
    p4.evaluate('window.__same = true'); p4.set_input_files('.backup-row input[type=file]', path); time.sleep(2)
    r.check('could not be restored' in text(p4, '.account-panel') and p4.evaluate('window.__same') is True, 'backup: a browser that keeps nothing: the restore says so, and does not reload', text(p4, '.account-panel')[-200:])
    c4.close()
    # inside Facebook's browser a download link does nothing: the share sheet where it can take a file, or else a note
    # (open the page in the browser); Restore stays
    ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.1;]'
    for lang, share in (('en', False), ('he', False), ('es', False), ('en', True)):
        c3 = b.new_context(locale='en-US', viewport={'width': 390, 'height': 844}, user_agent=ua, accept_downloads=True); p3 = c3.new_page(); r.watch(p3, f'backup-fb-{lang}')
        if share: p3.add_init_script("navigator.canShare = () => true; navigator.share = (d) => { window.__shared = d.files.map(f => f.name); return Promise.resolve(); }")
        p3.goto(a.url + f'/?lang={lang}'); p3.wait_for_selector('.tabs'); p3.click('.account-tab'); p3.wait_for_selector('.backup-row')
        if share:
            p3.click('.save-backup'); time.sleep(0.5)
            shared = p3.evaluate('window.__shared || null')
            r.check(shared and shared[0].startswith('chess-trainer-backup-') and p3.locator('.backup-inapp').count() == 0, 'backup, Facebook\'s browser that shares files: the file goes to the share sheet, no note', str(shared))
        else:
            note = text(p3, '.backup-inapp')
            r.check(len(note) > 40 and p3.locator('.restore-backup').count() == 1 and p3.evaluate("(() => { const n = document.querySelector('.backup-inapp').getBoundingClientRect(); return n.width > 0; })()"),
                    f'backup, Facebook\'s browser ({lang}): a note says to open the page in the browser, Restore stays', note[:90])
        c3.close()


@section('stale')
def stale(b):
    """Chess.com / Lichess down after a good load: the games kept on the device show, with a note (simulated: no network)."""
    def game(i, user):
        pgn = '\n'.join(['[Event "x"]', f'[White "{user}"]', f'[Black "opp{i}"]', '[Result "1-0"]', '', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 1-0'])
        return {'url': f'https://www.chess.com/game/live/{1000 + i}', 'pgn': pgn, 'rules': 'chess', 'time_class': 'blitz', 'rated': True,
                'end_time': 1795000000 + i * 3600, 'eco': 'https://www.chess.com/openings/Ruy-Lopez-Opening',
                'white': {'username': user, 'rating': 1000, 'result': 'win'}, 'black': {'username': f'opp{i}', 'rating': 1000, 'result': 'resigned'}}
    user = 'qa-player'
    month = f'https://api.chess.com/pub/player/{user}/games/2026/11'
    down = {'on': False}
    def chesscom(route):
        if down['on']: return route.fulfill(status=500, body='down', headers={'access-control-allow-origin': '*'})
        body = {'archives': [month]} if route.request.url.endswith('/archives') else {'games': [game(i, user) for i in range(6)]}
        route.fulfill(status=200, body=json.dumps(body), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
    # not r.watch: the console's "failed to load" lines for the simulated 500 and 404 are the point here
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900}); pg = ctx.new_page()
    pg.on('pageerror', lambda e: r.errors.append(f'[stale] pageerror: {e}'))
    ctx.route('https://api.chess.com/**', chesscom)
    pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
    pg.click('.tabs .tab:has-text("My games")')
    pg.fill('.review input', user); pg.click('.review .search button.primary')
    r.check(wait_until(lambda: pg.locator('.recent-game').count() > 0, 30) and not pg.locator('.stale-note').count(), 'stale: a good load, no note', str(pg.locator('.recent-game').count()))
    down['on'] = True
    pg.click('.games-refresh')
    r.check(wait_until(lambda: pg.locator('.stale-note').count() == 1, 30) and pg.locator('.recent-game').count() > 0,
            'stale: Chess.com down: the kept games show, and a note says they could not be refreshed', text(pg, '.stale-note')[:90])
    pg.click('.games-change'); pg.fill('.review input', 'nobody-here'); ctx.unroute('https://api.chess.com/**')
    ctx.route('https://api.chess.com/**', lambda route: route.fulfill(status=404, body='{}', headers={'access-control-allow-origin': '*'}))
    pg.click('.review .search button.primary')
    r.check(wait_until(lambda: 'No Chess.com user' in text(pg, '.review'), 30) and not pg.locator('.stale-note').count(), 'stale: a name that does not exist is still an error')
    ctx.close()
    # the first name typed, mistyped (no games kept): the screen stayed as it was, what it offers under the message; it
    # jumped to the bar of loaded games, with nothing loaded
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 800})
    ctx.route('https://api.chess.com/**', lambda route: route.fulfill(status=404, body='{}', headers={'access-control-allow-origin': '*'}))
    pg = ctx.new_page(); pg.goto(a.url + '/?lang=en&tab=review'); pg.wait_for_selector('.review input', timeout=60000)
    pg.fill('.review input', 'nobody-here'); pg.click('.review .search button.primary')
    shown = wait_until(lambda: 'No Chess.com user' in text(pg, '.review'), 30)
    r.check(shown and pg.locator('.review > .review-intro').count() == 1, 'stale: a mistyped first name: the message, and what My games offers stays under it', text(pg, '.review')[:100])
    ctx.close()


@section('calls')
def calls(b):
    """Fewer calls: My games opened again within 10 minutes asks Chess.com nothing; Refresh asks for this month only."""
    import datetime
    user = 'qa-calls'
    t = datetime.datetime.now(datetime.timezone.utc)
    months = [f'https://api.chess.com/pub/player/{user}/games/{t.year - 1}/12', f'https://api.chess.com/pub/player/{user}/games/{t.year}/{t.month:02d}']
    def game(i):
        pgn = chr(10).join(['[Event "x"]', f'[White "{user}"]', f'[Black "opp{i}"]', '[Result "1-0"]', '', '1. e4 e5 2. Nf3 Nc6 1-0'])
        return {'url': f'https://www.chess.com/game/live/{2000 + i}', 'pgn': pgn, 'rules': 'chess', 'time_class': 'blitz', 'rated': True,
                'end_time': 1795000000 + i * 3600, 'eco': '', 'white': {'username': user, 'rating': 1000, 'result': 'win'},
                'black': {'username': f'opp{i}', 'rating': 1000, 'result': 'resigned'}}
    asked = []
    def chesscom(route):
        u = route.request.url
        asked.append('list' if u.endswith('/archives') else u[-7:])
        body = {'archives': months} if u.endswith('/archives') else {'games': [game(i) for i in range(3)]}
        route.fulfill(status=200, body=json.dumps(body), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900}); pg = ctx.new_page()
    pg.on('pageerror', lambda e: r.errors.append(f'[calls] pageerror: {e}'))
    ctx.route('https://api.chess.com/**', chesscom)
    pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
    pg.click('.tabs .tab:has-text("My games")'); pg.fill('.review input', user); pg.click('.review .search button.primary')
    wait_until(lambda: pg.locator('.recent-game').count() > 0, 30); time.sleep(0.5)
    r.check(asked.count('list') == 1 and len(asked) == 3, 'calls: the first load asks for the list and every month', str(asked))
    asked.clear()
    pg.reload(); pg.wait_for_selector('.tabs'); pg.click('.tabs .tab:has-text("My games")')
    wait_until(lambda: pg.locator('.recent-game').count() > 0, 30); time.sleep(0.5)
    r.check(asked == [] and 'Updated' in text(pg, '.fetched-note'), 'calls: opened again within 10 minutes: no request, and "Updated ... ago"', f'{asked} {text(pg, ".fetched-note")}')
    pg.click('.games-refresh')
    wait_until(lambda: pg.locator('.recent-game').count() > 0 and len(asked) > 0, 30); time.sleep(0.5)
    r.check(asked == [months[-1][-7:]], 'calls: Refresh asks for this month only (the kept list already has it)', str(asked))
    ctx.close()


@section('swipe')
def swipe(b):
    """Touch: a sheet swiped down closes (a short drag springs back, a scrolled list scrolls), a swipe on the card under
    the board steps through the moves (the other way in Hebrew), and a tapped button keeps no hover color."""
    def phone(locale):
        ctx = b.new_context(locale=locale, viewport={'width': 375, 'height': 812}, is_mobile=True, has_touch=True)
        pg = ctx.new_page(); r.watch(pg, f'swipe-{locale}')
        pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000)
        return ctx, pg, ctx.new_cdp_session(pg)
    def drag(cdp, x, y, dx, dy, steps=8, ms=160):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
        for i in range(1, steps + 1):
            time.sleep(ms / steps / 1000)
            cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x + dx * i / steps, 'y': y + dy * i / steps}]})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
        time.sleep(0.5)
    def center(pg, sel):
        pg.wait_for_selector(sel, timeout=30000)  # a tab's code comes after the tab bar: Learn about half a second later
        pg.evaluate("s => document.querySelector(s).scrollIntoView({ block: 'center' })", sel); time.sleep(0.3)  # as a finger would, above the tab bar
        box = pg.locator(sel).first.bounding_box()
        return box['x'] + box['width'] / 2, box['y'] + min(box['height'] / 2, 40)

    ctx, pg, cdp = phone('en-US')
    # each sheet: a short drag from its handle springs back, a long one closes it
    sheets = [('the opening picker', lambda: pg.click('.opening-btn'), '.pick-sheet'),
              ('the account panel', lambda: pg.click('.account-tab'), '.account-panel'),
              ('Play settings', lambda: (pg.click('[data-tab=play]'), time.sleep(0.8), pg.click('.settings-toggle')), '.controls.open')]
    for name, open_it, sel in sheets:
        open_it(); time.sleep(0.6)
        x, y = center(pg, f'{sel} .sheet-handle')
        drag(cdp, x, y, 0, 30)
        still = pg.locator(sel).count() == 1 and pg.evaluate(f"getComputedStyle(document.querySelector('{sel}')).transform") in ('none', 'matrix(1, 0, 0, 1, 0, 0)')
        # down and back up, then let go: it stays, without playing its opening animation again (it was open)
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
        for dy in (20, 60, 100, 60, 20, 0):
            time.sleep(0.03); cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y + dy}]})
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); time.sleep(0.05)
        replay = pg.evaluate(f"document.querySelector('{sel}').getAnimations().filter(a => a.animationName === 'sheet-up').length")
        time.sleep(0.4)
        r.check(pg.locator(sel).count() == 1 and replay == 0, f'swipe: {name}: dragged down and back, it stays open and does not open again', str(replay))
        drag(cdp, x, y, 0, 260)
        r.check(still and pg.locator(sel).count() == 0, f'swipe: {name}: a short drag springs back, a swipe down closes it')
    # privacy, from the account panel
    pg.click('[data-tab=learn]'); time.sleep(0.4); pg.click('.account-tab'); time.sleep(0.4); pg.click('.account-panel button:has-text("Privacy")'); time.sleep(0.6)
    x, y = center(pg, '.privacy-panel .sheet-handle'); drag(cdp, x, y, 0, 260)
    r.check(pg.locator('.privacy-panel').count() == 0, 'swipe: the privacy page closes with a swipe down')
    if pg.locator('.account-panel').count(): pg.keyboard.press('Escape'); time.sleep(0.3)
    # a long list scrolled down: a drag scrolls it; at its top, the same drag closes the sheet
    pg.click('.opening-btn'); time.sleep(0.6)
    pg.evaluate("document.querySelector('.pick-sheet-body').scrollTop = 400"); time.sleep(0.2)
    box = pg.locator('.pick-sheet-body').bounding_box(); x, y = box['x'] + box['width'] / 2, box['y'] + 60
    # (a synthetic touch does not scroll the list natively here: what counts is that the sheet is left alone)
    drag(cdp, x, y, 0, 200)
    r.check(pg.locator('.pick-sheet').count() == 1 and pg.evaluate("document.querySelector('.pick-sheet').style.transform") == '',
            'swipe: a list scrolled down is not dragged: the swipe is the list’s (it scrolls back)')
    pg.evaluate("document.querySelector('.pick-sheet-body').scrollTop = 0"); time.sleep(0.2)
    drag(cdp, x, y, 0, 260)
    r.check(pg.locator('.pick-sheet').count() == 0, 'swipe: at its top, the same drag closes it')
    # Learn: a swipe on the move's note steps through the line (left = next in English)
    head = lambda: text(pg, '.learn-move-head')
    h0 = head(); x, y = center(pg, '.learn-move')
    drag(cdp, x + 80, y, -160, 0, 6, 150); h1 = head()
    drag(cdp, x - 80, y, 160, 0, 6, 150); h2 = head()
    r.check(h1 != h0 and h2 == h0, 'swipe: on the note, left is the next move and right the one before', f'{h0[:12]} -> {h1[:12]} -> {h2[:12]}')
    # a tapped button keeps its own color, not the hover one (hover is for a mouse)
    btn = pg.locator('.learn .stepper button.primary')
    bg = pg.evaluate("e => getComputedStyle(e).backgroundColor", btn.element_handle())
    btn.tap(); time.sleep(0.4)
    r.check(pg.evaluate("e => getComputedStyle(e).backgroundColor", btn.element_handle()) == bg, 'touch: a tapped button keeps no hover color', bg)
    ctx.close()
    # Hebrew: the other way (right = next)
    ctx, pg, cdp = phone('he-IL')
    head = lambda: text(pg, '.learn-move-head')
    h0 = head(); x, y = center(pg, '.learn-move')
    drag(cdp, x - 80, y, 160, 0, 6, 150)
    r.check(head() != h0 and '1.' in head(), 'swipe: in Hebrew a swipe to the right is the next move', head()[:14])
    ctx.close()
    # a game review: a swipe on the coach card steps through the game (a simulated Chess.com game: no network)
    ctx, pg, cdp = phone('en-US')
    user = 'qa-swipe'
    pgn = chr(10).join(['[Event "x"]', f'[White "{user}"]', '[Black "opp"]', '[Result "1-0"]', '', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 1-0'])
    g = {'url': 'https://www.chess.com/game/live/3001', 'pgn': pgn, 'rules': 'chess', 'time_class': 'blitz', 'rated': True, 'end_time': 1795000000, 'eco': '',
         'white': {'username': user, 'rating': 1000, 'result': 'win'}, 'black': {'username': 'opp', 'rating': 1000, 'result': 'resigned'}}
    month = f'https://api.chess.com/pub/player/{user}/games/2026/11'
    ctx.route('https://api.chess.com/**', lambda route: route.fulfill(status=200, body=json.dumps({'archives': [month]} if route.request.url.endswith('/archives') else {'games': [g]}),
                                                                   headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
    pg.click('.tabs .tab:has-text("My games")'); pg.fill('.review input', user); pg.click('.review .search button.primary')
    pg.wait_for_selector('.recent-game', timeout=30000); pg.locator('.recent-game').first.click(); pg.wait_for_selector('.game-review')
    wait_until(lambda: not pg.locator('.review-progress').count(), 120, 1)
    last = lambda: pg.evaluate("[...document.querySelectorAll('.review-moves > li:not(.variation) button.move')].findIndex(b => b.classList.contains('last'))")
    pg.locator('.step-next').click(); time.sleep(0.4)
    m0 = last(); x, y = center(pg, '.game-review .coach')
    drag(cdp, x + 80, y, -160, 0, 6, 150); m1 = last()
    drag(cdp, x - 80, y, 160, 0, 6, 150); m2 = last()
    r.check(m1 == m0 + 1 and m2 == m0, 'swipe: on the coach card of a game review, left is the next move and right the one before', f'{m0} -> {m1} -> {m2}')
    ctx.close()
    # a desktop: the account panel is a popover, a drag on it does nothing
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900}); pg = ctx.new_page(); pg.goto(a.url); pg.wait_for_selector('.tabs')
    pg.click('.account-tab'); time.sleep(0.4)
    box = pg.locator('.account-panel').bounding_box()
    pg.mouse.move(box['x'] + 40, box['y'] + 20); pg.mouse.down(); pg.mouse.move(box['x'] + 40, box['y'] + 300, steps=8); pg.mouse.up(); time.sleep(0.4)
    r.check(pg.locator('.account-panel').count() == 1, 'swipe: on a desktop the account popover does not close by dragging')
    ctx.close()


# what Chrome's translation (Google Translate) does to a page, as seen with Google's own script on 11 Dec 2026: before
# each text a <font><font>…</font></font> is put, and the text is taken out; also for what comes later. "~": translated
TRANSLATE_JS = r"""() => { const mine = new WeakSet();
  const skip = (p) => !p || p.closest('script, style, textarea, svg, [translate=no]');
  const wrap = (t) => { if (mine.has(t) || !t.isConnected || !/\p{L}{2}/u.test(t.data) || skip(t.parentElement)) return;
    const a = document.createElement('font'), b = document.createElement('font'), n = document.createTextNode('~' + t.data);
    mine.add(n); b.append(n); a.append(b); const p = t.parentNode; p.insertBefore(a, t); p.removeChild(t); };
  const all = (root) => { if (root.nodeType === 3) return wrap(root); const w = document.createTreeWalker(root, 4), l = []; while (w.nextNode()) l.push(w.currentNode); l.forEach(wrap); };
  all(document.body);
  new MutationObserver((ms) => ms.forEach((m) => { m.addedNodes.forEach(all); if (m.type === 'characterData') wrap(m.target); })).observe(document.body, { childList: true, subtree: true, characterData: true }); }"""


@section('translated')
def translated(b):
    """A page translated by the browser (src/translated.ts): the texts go on changing and no screen falls."""
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900}); ctx.add_init_script("localStorage.setItem('chess-trainer:guide-dismissed', 'true')")
    pg = ctx.new_page(); r.watch(pg, 'translated'); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.learn .stepper'); pg.evaluate(TRANSLATE_JS); time.sleep(0.4)
    fell = lambda: pg.get_by_text('Something went wrong').count()
    seen = []
    for _ in range(4): pg.click('.stepper button.primary'); time.sleep(0.4); seen.append(text(pg, '.learn-move .muted'))
    want = ['1...d5', '2.Bf4', '2...Nf6', '3.e3']
    r.check(all(w in x and '~' in x for w, x in zip(want, seen)), 'translated: "Next" follows the line', str(seen))
    r.check('~' not in text(pg, '.learn .moves') and '~' not in pg.inner_text('.learn .board'), 'translated: moves and the board are left as they are')
    pg.locator('.learn .actions button').first.click(); time.sleep(1.2)
    pg.click('[data-square="d2"]:visible'); pg.click('[data-square="d4"]:visible'); time.sleep(1.5)
    r.check(not fell() and '2/' in text(pg, '.learn .status'), 'translated: a test starts and goes on', text(pg, '.learn .status') if not fell() else 'the screen fell')
    pg.click('[data-square="a2"]:visible'); pg.click('[data-square="a3"]:visible'); time.sleep(0.8)
    pg.locator('.learn .feedback button.primary').click(); time.sleep(0.6)
    r.check(not fell() and pg.locator('.learn .feedback').count() == 0, 'translated: a wrong move, and "Try again"')
    pg.locator('.learn .actions button').first.click(); time.sleep(0.6)
    r.check(not fell() and pg.locator('.learn .stepper').count() == 1, 'translated: back to study')
    pg.click('.tab[data-tab=play]'); wait_until(lambda: 'Your move' in text(pg, '.trainer .status-text'), 40)
    pg.click('.trainer [data-square="a2"]'); pg.click('.trainer [data-square="a3"]'); pg.wait_for_selector('.trainer .feedback'); time.sleep(0.6)
    pg.locator('.trainer .feedback button.primary').click(); time.sleep(0.6)
    pg.click('.trainer [data-square="d2"]'); pg.click('.trainer [data-square="d4"]')
    r.check(wait_until(lambda: pg.locator('.trainer .moves .move').count() >= 2, 15) and not fell(), 'translated: Play stops off the line, and goes on')
    pg.click('.tab[data-tab=drill]'); wait_until(lambda: 'Find the best move' in text(pg, '.practice .status-text'), 20)
    for _ in range(2):
        pg.locator('.practice .panel-buttons .buttons button').nth(1).click()
        wait_until(lambda: pg.locator('.practice .buttons button.primary').count() > 0, 15); time.sleep(3)
        pg.locator('.practice .buttons button.primary').first.click(); wait_until(lambda: 'Find the best move' in text(pg, '.practice .status-text'), 10); time.sleep(0.5)
    r.check(not fell() and 'Find the best move' in text(pg, '.practice .status-text'), 'translated: puzzles, one after another', text(pg, '.practice .status'))
    pg.locator('.practice .segmented button').nth(1).click(); time.sleep(0.8)
    for _ in range(2): pg.locator('.practice .panel-buttons .buttons button').first.click(); time.sleep(0.7)
    r.check(not fell(), 'translated: My mistakes')
    pg.click('.tab[data-tab=learn]'); time.sleep(0.5); pg.locator('.learn [role=tab]', has_text='Basics').first.click(); pg.wait_for_selector('.basics-path'); time.sleep(0.8)
    pg.locator('.basics-pick button.primary').click(); pg.wait_for_selector('#basics-board [data-square]'); time.sleep(0.6)
    for sq in ('a1', 'e1', 'e4', 'c3'): pg.click(f'#basics-board [data-square="{sq}"]'); time.sleep(2)
    r.check(not fell() and pg.locator('#basics-board').count() == 1, 'translated: an exercise of Basics, missed and solved', text(pg, '.panel-info:visible')[:120])
    pg.click('.account-tab'); time.sleep(0.5); pg.keyboard.press('Escape'); time.sleep(0.4)
    r.check(not fell(), 'translated: the settings open and close')
    ctx.close()


# a user whose archive is empty (Chess.com answers, with no games): the line, three ways forward and what the screen gives
EMPTY_JS = """(() => { const t = document.querySelector('.tabs').getBoundingClientRect().top, seen = (s) => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= t + 0.5; };
  return [seen('.review-empty p'), seen('.review-empty button.primary'), seen('.review-other-site'), seen('.review-empty p.muted'), !!document.querySelector('.review-intro')]; })()"""


@section('empty')
def empty(b):
    for lang, w, h in (('he', 360, 640), ('en', 360, 640), ('es', 360, 640), ('he', 390, 844), ('en', 390, 844), ('es', 390, 844)):
        ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True); pg = ctx.new_page(); r.watch(pg, f'empty-{lang}-{w}')
        pg.route('https://api.chess.com/pub/player/nogames-qa/**', lambda route: route.fulfill(status=200, body='{"archives": []}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
        pg.goto(a.url + f'/?lang={lang}'); pg.wait_for_selector('.tabs', timeout=60000); tab(pg, 2); pg.wait_for_selector('.review input', timeout=10000)
        pg.fill('.review input', 'nogames-qa'); pg.locator('.review button.primary').first.click(); pg.wait_for_selector('.review-empty', timeout=20000); time.sleep(0.6)
        got = pg.evaluate(EMPTY_JS)
        r.check(all(got[:4]) and got[4], f'My games, no games ({lang} {w}x{h}): the line, the bot, Lichess and the spelling in view, and what the screen gives', str(got))
        if lang == 'en' and h == 640:
            link = pg.locator('.review-other-site').inner_text()
            pg.locator('.review-other-site').click(); time.sleep(0.4)
            r.check('Lichess' in link and pg.locator('.games-site button.active').inner_text().strip() == 'Lichess', 'My games, no games: the link selects Lichess', link)
            # the same way back, from Lichess with no games
            pg.route('https://lichess.org/**', lambda route: route.fulfill(status=200, body='\n' if '/api/games/' in route.request.url else '{}', headers={'content-type': 'application/x-ndjson', 'access-control-allow-origin': '*'}))
            pg.fill('.review input', 'nogames-qa'); pg.locator('.review button.primary').first.click(); pg.wait_for_selector('.review-empty', timeout=20000)
            link = pg.locator('.review-other-site').inner_text()
            pg.locator('.review-other-site').click(); time.sleep(0.4)
            r.check('Chess.com' in link and pg.locator('.games-site button.active').inner_text().strip() == 'Chess.com', 'My games, no games on Lichess: the link selects Chess.com', link)
            wait_until(lambda: pg.locator('.review-empty').count() > 0, 20)
            # the line is read out once
            said = pg.evaluate("[...document.querySelectorAll('.review [role=status], .review [role=alert]')].filter(e => e.textContent.includes('No standard chess games')).length")
            r.check(said == 1, 'My games, no games: the line is in one live region', str(said))
            # a second name, mistyped: the error does not promise games below
            pg.route('https://api.chess.com/pub/player/nosuch-qa/**', lambda route: route.fulfill(status=404, body='{}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
            pg.fill('.review input', 'nosuch-qa'); pg.locator('.review button.primary').first.click(); pg.wait_for_selector('.review .notice[role=alert]', timeout=20000)
            err = pg.locator('.review .notice[role=alert]').inner_text()
            r.check('Below' not in err, 'My games, no games, then a name not found: no "Below: the games of"', err)
            r.errors[:] = [e for e in r.errors if not (e.startswith('[empty') and '404' in e)]  # the browser logs the 404 of the unknown user
            pg.fill('.review input', 'nogames-qa'); pg.locator('.review button.primary').first.click(); pg.wait_for_selector('.review-empty', timeout=20000)
            pg.locator('.review-empty button.primary').click(); pg.wait_for_selector('.basics-level', timeout=15000)
            r.check(pg.get_attribute('.basics', 'data-exercise') == 'a16.1', 'My games, no games: the button opens the bot', str(pg.get_attribute('.basics', 'data-exercise')))
            # trying the bot does not change what Learn opens on; a reload during the game stays on it
            pg.reload(); pg.wait_for_selector('.basics-level', timeout=15000)
            tab(pg, 3); tab(pg, 0); time.sleep(1)
            r.check(pg.locator('.basics').count() == 0 and 'basics' not in str(pg.evaluate("localStorage.getItem('chess-trainer:learn-view')")), 'My games, no games: after the bot, Learn opens on what it did before', str(pg.evaluate("localStorage.getItem('chess-trainer:learn-view')")))
        ctx.close()


def long_names(lang):
    """The two longest names of openings, as the app writes them."""
    raw = (ROOT / ('src/lang/repertoire.he.ts' if lang == 'he' else 'src/repertoire.ts')).read_text(encoding='utf-8')
    names = [m[1] or m[2] for m in re.finditer(r'''^    name: (?:'((?:[^'\\]|\\.)+)'|"([^"]+)")''', raw, re.M)]
    if lang == 'es': names = [n.replace('(White)', '(Blancas)').replace('(Black)', '(Negras)') for n in names]
    return sorted((n.replace("\\'", "'") for n in names), key=len)[-2:]


@section('fits')
def fits(b):
    """What has room on the screen is whole, with no scroll in a box: low phones, every language."""
    OVER = "s => { const e = document.querySelector(s); return e ? e.scrollHeight - e.clientHeight : null }"
    def phone(lang, w, h, seed=None, path=''):
        ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=True, has_touch=True)
        ctx.add_init_script("(s => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem('chess-trainer:' + k, JSON.stringify(v)); })(" + json.dumps({'guide-dismissed': True, **(seed or {})}) + ")")
        pg = ctx.new_page(); r.watch(pg, f'fits-{lang}-{w}'); pg.goto(f'{a.url}/?lang={lang}{path}'); pg.wait_for_selector('.tabs', timeout=60000)
        return ctx, pg
    for lang in ('he', 'en', 'es'):
        for w, h in ((375, 667), (360, 640)):
            ctx, pg = phone(lang, w, h, path='&tab=drill'); pg.wait_for_selector('aside[data-puzzle-id]', timeout=40000); time.sleep(1)
            level = pg.evaluate(OVER, 'aside[data-puzzle-id]')
            pg.locator('.puzzle-modes .chip').nth(1).click(); pg.wait_for_selector('.puzzle-from', timeout=10000); time.sleep(1.2)
            r.check(level == 0 and pg.evaluate(OVER, 'aside[data-puzzle-id]') == 0, f'fits {lang} {w}x{h}: puzzles for my level and from my openings, no scroll in the panel', f"{level} {pg.evaluate(OVER, 'aside[data-puzzle-id]')} {text(pg, '.solution-note')}")
            # a rush over: nothing of its pinned row past its card (a dark strip under it); while it runs the modes are away
            # (one tap on them ended it with no result), and its clock can be read
            pg.locator('.puzzle-modes .rush-chip').click(); pg.click('.rush-start'); time.sleep(1.5); modes = pg.locator('.puzzle-modes').count()
            light = pg.evaluate("(() => { const lum = c => { const [r, g, b] = c.match(/[\\d.]+/g).map(Number).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }); return .2126 * r + .7152 * g + .0722 * b }; const s = getComputedStyle(document.querySelector('.rush-clock')), [x, y] = [lum(s.color), lum(s.backgroundColor)].sort((p, q) => q - p); return (x + .05) / (y + .05) })()")
            for _ in range(3): pg.locator('.practice .panel-buttons button').first.click(); time.sleep(1.2)
            pg.wait_for_selector('.rush-over', timeout=10000); time.sleep(0.5)
            past = pg.evaluate("document.querySelector('.rush-over .buttons').getBoundingClientRect().bottom - document.querySelector('.rush-over').getBoundingClientRect().bottom")
            r.check(light >= 4.5 and modes == 0 and past <= 0 and pg.evaluate(OVER, 'aside[data-puzzle-id]') == 0, f'fits {lang} {w}x{h}: the rush: no modes under it, its clock read easily, its end card closed at its edge', f'contrast {light:.1f}, {past}px')
            ctx.close()
        # with room, the name of the opening a puzzle comes from is whole, the longest ones too (it was cut to share a line)
        for w, h in ((390, 844), (412, 915), (1280, 850), (1366, 768)):
            ctx = b.new_context(locale='en-US', viewport={'width': w, 'height': h}, is_mobile=w < 600, has_touch=w < 600); ctx.add_init_script("localStorage.setItem('chess-trainer:guide-dismissed', 'true')"); pg = ctx.new_page(); r.watch(pg, f'fits-from-{lang}-{w}')
            pg.goto(f'{a.url}/?lang={lang}&tab=drill'); pg.wait_for_selector('aside[data-puzzle-id]', timeout=40000); pg.locator('.practice .chips .chip:visible').nth(1).click(); pg.wait_for_selector('.puzzle-from', timeout=10000); time.sleep(1)
            seen = []
            for name in (None, *long_names(lang)):
                if name: pg.evaluate("n => { const e = document.querySelector('.puzzle-from'), t = e.firstChild; t.nodeValue = t.nodeValue.split(': ')[0] + ': ' + n }", name); time.sleep(0.2)
                seen.append(pg.evaluate("(() => { const n = document.querySelector('.solution-note'), box = n.getBoundingClientRect(), p = document.querySelector('aside[data-puzzle-id]'); return [Math.max(...[...n.children].map(e => { const g = document.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect(); return Math.max(e.clientWidth ? e.scrollWidth - e.clientWidth : 0, box.left - t.left, t.right - box.right) })), p.scrollHeight - p.clientHeight] })()"))
            r.check(all(cut <= 1 and over <= 0 for cut, over in seen), f'fits {lang} {w}x{h}: the opening a puzzle comes from, its name whole, no scroll in the panel', f"{seen} {text(pg, '.solution-note')}"); ctx.close()
        # My mistakes done: one exercise is "one", and the way on is there
        one = {'fen': 'rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR w KQkq - 2 3', 'played': 'a3', 'correct': 'e3', 'source': 'book', 'repertoire': 'london', 'at': 1, 'box': 0, 'due': 1}
        ctx, pg = phone(lang, 390, 844, {'mistakes': [one], 'practice-view': 'mistakes'}, '&tab=drill'); pg.wait_for_selector('.drill-meta', timeout=30000)
        pg.click('[data-square=e2]:visible'); pg.click('[data-square=e3]:visible'); time.sleep(1.5); pg.locator('.practice button.primary').first.click(); pg.wait_for_selector('.drill-empty')
        said = text(pg, '.drill-empty h2'); go = pg.locator('.drill-empty button')
        r.check('{' not in said and go.count() == 1 and 'primary' in go.get_attribute('class') and (lang != 'en' or said == 'Well done! You solved 1 exercise.'), f'fits {lang}: My mistakes done: one exercise, and one button', f'{said} / {go.all_inner_texts()}')
        go.click(); r.check(pg.wait_for_selector('aside[data-puzzle-id]', timeout=20000) is not None, f'fits {lang}: it leads to the puzzles')
        ctx.close()
        # a text enlarged by the phone: the tab bar's names whole, the bar as high as before
        for zoom in (100, 130):
            ctx, pg = phone(lang, 360, 640); pg.add_style_tag(content=f'html {{ -webkit-text-size-adjust: {zoom}% !important; text-size-adjust: {zoom}% !important }}'); time.sleep(0.4)
            cut = pg.evaluate("[...document.querySelectorAll('.tab-label')].filter(e => e.scrollHeight > e.getBoundingClientRect().height + 1 || e.scrollWidth > e.clientWidth || e.getBoundingClientRect().bottom > innerHeight).map(e => e.innerText)")
            r.check(not cut and pg.evaluate("document.querySelector('.tabs').offsetHeight") == 60, f'fits {lang}: the names in the tab bar at {zoom}% text', str(cut)); ctx.close()
        ctx, pg = phone(lang, 390, 844, path='&tab=drill'); pg.wait_for_selector('aside[data-puzzle-id]', timeout=40000); time.sleep(0.8); pg.locator('.puzzle-modes .rush-chip').click(); pg.click('.rush-start'); time.sleep(1.5)
        for _ in range(3): pg.locator('.practice .panel-buttons button').first.click(); time.sleep(1.2)
        pg.wait_for_selector('.rush-over', timeout=10000); time.sleep(0.5)
        r.check(pg.evaluate(OVER, 'aside[data-puzzle-id]') == 0, f'fits {lang} 390x844: a rush over, the panel whole', str(pg.evaluate(OVER, 'aside[data-puzzle-id]'))); ctx.close()
    # a long opponent name is cut at its end, also in Hebrew, in the list and in the review; the review's controls fit a finger
    names = ('bob', 'ZubenkoPetrovichMafiozi_the_second')
    games = [{'url': f'https://www.chess.com/game/live/{i}', 'pgn': '[Event "x"]\n[Result "1-0"]\n\n1. d4 d5 2. Bf4 Nf6 3. e3 e6 1-0', 'time_class': 'blitz', 'rules': 'chess', 'rated': True, 'end_time': 1764600000 + i,
              'white': {'username': 'fits-qa', 'rating': 900, 'result': 'win'}, 'black': {'username': n, 'rating': 1912, 'result': 'resigned'}} for i, n in enumerate(names)]
    START = "s => { const e = [...document.querySelectorAll(s)][0], c = e.getBoundingClientRect(), g = document.createRange(); g.setStart(e.firstChild, 0); g.setEnd(e.firstChild, 1); const f = g.getBoundingClientRect(); return [e.scrollWidth > e.clientWidth, f.left >= c.left - 0.5 && f.right <= c.right + 0.5] }"
    for lang in ('he', 'en'):
        ctx, pg = phone(lang, 360, 640)
        pg.route('https://api.chess.com/**', lambda route: route.fulfill(status=200, body=json.dumps({'games': games} if '/games/20' in route.request.url else {'archives': ['https://api.chess.com/pub/player/fits-qa/games/2025/12']}), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
        pg.click('[data-tab=review]'); pg.fill('.review input', 'fits-qa'); pg.locator('.review button.primary').first.click(); pg.wait_for_selector('.recent-game', timeout=20000)
        listed = pg.evaluate(START, '.recent-opp bdi'); pg.locator('.recent-game').first.click(); pg.wait_for_selector('.game-review-head'); time.sleep(0.8)
        r.check(listed == [True, True] and pg.evaluate(START, '.game-review-info bdi') == [True, True], f'fits {lang}: a long name is cut at its end, its beginning seen', f"{listed} {pg.evaluate(START, '.game-review-info bdi')}")
        small = pg.evaluate("[...document.querySelectorAll('.game-review-head button, .game-review-head a, .stepper button')].map(e => e.getBoundingClientRect()).filter(b => b.width && (b.width < 44 || b.height < 44)).length")
        r.check(small == 0, f'fits {lang}: the review\'s controls are 44px', str(small)); ctx.close()
    # a screen whose code is slow: nothing for a moment, then a word that it is coming
    ctx, pg = phone('he', 360, 640); held = []
    ctx.route(re.compile(r'/(assets|src)/Practice[-.]'), lambda route: held.append(route))
    pg.click('[data-tab=drill]'); pg.wait_for_timeout(120); soon = pg.locator('.screen-loading').count(); pg.wait_for_timeout(600); then = pg.locator('.screen-loading').count()
    for route in held: route.continue_()
    pg.wait_for_selector('.practice', timeout=20000)
    r.check(held and soon == 0 and then == 1 and pg.locator('.screen-loading').count() == 0, 'fits: a slow screen: nothing at once, then "Loading", then the screen', f'{len(held)} held, {soon} {then}')
    ctx.close()


@section('firstload')
def firstload(b):
    """A name typed and loaded for the first time: its games are asked for once (a second load began when the name was
    stored, a whole download where the browser keeps no copies)."""
    game = {'url': 'https://www.chess.com/game/live/1', 'pgn': '[Event "Live Chess"]\n[Result "1-0"]\n\n1. d4 d5 2. Bf4 Nf6 3. a3 e6 1-0', 'time_class': 'blitz', 'rules': 'chess', 'rated': True, 'end_time': 1764600000,
            'white': {'username': 'firstload-qa', 'rating': 900, 'result': 'win'}, 'black': {'username': 'other', 'rating': 900, 'result': 'resigned'}}
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 850})
    ctx.add_init_script("Object.defineProperty(window, 'caches', { value: { open: () => Promise.reject(new Error('refused')), delete: () => Promise.resolve(false), keys: () => Promise.resolve([]), match: () => Promise.resolve(undefined) } })")
    asked = []
    def api(route):
        asked.append(route.request.url)
        body = {'games': [game]} if '/games/20' in route.request.url else {'archives': ['https://api.chess.com/pub/player/firstload-qa/games/2025/12']}
        route.fulfill(status=200, body=json.dumps(body), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
    pg = ctx.new_page(); r.watch(pg, 'firstload'); pg.route('https://api.chess.com/**', api)
    pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000); tab(pg, 2); pg.wait_for_selector('.review input', timeout=10000)
    pg.fill('.review input', 'firstload-qa'); pg.locator('.review button.primary').first.click(); pg.wait_for_selector('.recent-game', timeout=20000); time.sleep(2.5)
    r.check(len(asked) == len(set(asked)) and len(asked) == 2 and pg.locator('.recent-game').count() == 1, 'My games: a first name loaded asks for its games once', ' '.join(u.split('/player/')[-1] for u in asked))
    pg.reload(); pg.wait_for_selector('.recent-game', timeout=20000)
    r.check(True, 'My games: after a reload the games of the name kept load by themselves')
    # "Here you left the line", at a position My mistakes has from a game (the engine's answer, other move counters): the
    # line's question is another one: "Practice" adds it beside the game's, and practice starts on it
    pg.evaluate('''() => localStorage.setItem('chess-trainer:mistakes', JSON.stringify([
      { fen: 'rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 2', played: 'h4', correct: 'c4', source: 'engine', repertoire: 'chesscom', at: 1, box: 0, due: 1 },
      { fen: 'rnbqkb1r/ppp1pppp/5n2/3p4/3P1B2/8/PPP1PPPP/RN1QKBNR w KQkq - 4 9', played: 'h4', correct: 'Nc3', source: 'engine', repertoire: 'chesscom', at: 2, box: 0, due: 2 }]))''')
    pg.reload(); pg.wait_for_selector('.branches-card li button', timeout=20000)
    go = pg.locator('.branches-card li button')
    r.check(go.count() == 1 and go.inner_text().strip() == 'Practice', 'left the line: a position there with another answer is not "Added"', str(go.all_inner_texts()))
    go.click(); wait_until(lambda: 'Added' in go.inner_text(), 5)
    rows = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:mistakes')).map(m => [m.repertoire, m.source, m.correct, m.fen.split(' ')[5]].join(' '))")
    r.check('Added' in go.inner_text() and rows == ['chesscom engine c4 2', 'chesscom engine Nc3 9', 'london book e3 3'], 'left the line: "Practice" adds the line\'s question beside the game\'s', str(rows))
    go.click(); pg.wait_for_selector('.drill-meta', timeout=10000); time.sleep(0.6)
    r.check('played a3' in text(pg, '.panel-info:visible').replace('\u2068', '').replace('\u2069', ''), 'left the line: "Added - practice" starts on it', text(pg, '.panel-info:visible')[:120])
    r.check('London' in text(pg, '.drill-meta'), 'left the line: and says which opening asks', text(pg, '.drill-meta'))
    ctx.close()


@section('mygames')
def mygames(b):
    """My games follows what changes around it: how many games are analyzed, a branch added in Learn, a last game with no moves."""
    def g(i, moves): return {'url': f'https://www.chess.com/game/live/{i}', 'pgn': f'[Event "x"]\n[Result "1-0"]\n\n{moves} 1-0', 'time_class': 'blitz', 'rules': 'chess', 'rated': True, 'end_time': 1764600000 + i,
                             'white': {'username': 'mygames-qa', 'rating': 900, 'result': 'win'}, 'black': {'username': f'p{i}', 'rating': 900, 'result': 'resigned'}}
    games = [g(i, '1. d4 d5 2. Bf4 h5 3. e3') for i in range(12)] + [g(12, '')]
    slip = lambda i: {'fen': 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'moveNumber': 1, 'played': 'a3', 'best': 'e4', 'bestUci': 'e2e4', 'drop': 30, 'kind': 'blunder', 'phase': 'opening', 'gameUrl': f'https://www.chess.com/game/live/{i}'}
    kept = {'v': 1, 'games': {f'https://www.chess.com/game/live/{i}': {'url': f'https://www.chess.com/game/live/{i}', 'userMoves': 3, 'mistakes': [slip(i)], 'at': 1} for i in range(12)}}
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900})
    ctx.add_init_script("(s => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(s)) localStorage.setItem('chess-trainer:' + k, JSON.stringify(v)); })(" + json.dumps({'guide-dismissed': True, 'analyses': kept}) + ")")
    pg = ctx.new_page(); r.watch(pg, 'mygames')
    pg.route('https://api.chess.com/**', lambda route: route.fulfill(status=200, body=json.dumps({'games': games} if '/games/20' in route.request.url else {'archives': ['https://api.chess.com/pub/player/mygames-qa/games/2025/12']}), headers={'content-type': 'application/json', 'access-control-allow-origin': '*'}))
    pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.tabs', timeout=60000); tab(pg, 2); pg.fill('.review input', 'mygames-qa'); pg.locator('.review button.primary').first.click(); pg.wait_for_selector('#deep', timeout=20000); time.sleep(0.8)
    ten = text(pg, '#deep'); pg.select_option('#deep select', '20'); time.sleep(0.4); twenty = text(pg, '#deep'); pg.select_option('#deep select', '5'); time.sleep(0.4); five = text(pg, '#deep')
    n = lambda t: (lambda m: int(m[1]) if m else -1)(re.search(r'(\d+)\s*Blunders', t))
    r.check([n(ten), n(twenty), n(five)] == [10, 12, 5], 'My games: the results follow the number of games chosen', str([n(ten), n(twenty), n(five)]))
    off = lambda: pg.locator('.branches-card button:has-text("Add a branch")').count()
    r.check(wait_until(lambda: off() == 1, 15), 'My games: an opponent move with no line', str(off()))
    pg.evaluate("() => { localStorage.setItem('chess-trainer:custom-lines', JSON.stringify({ london: [{ moves: 'd4 d5 Bf4 h5 e3', dev: '2...h5', at: 1 }] })); window.dispatchEvent(new Event('chess-trainer:custom-lines-changed')); }")
    r.check(wait_until(lambda: off() == 0, 15), 'My games: a branch added elsewhere, and the move has its line', str(off()))
    pg.locator('.recent-games-head button').click(); pg.wait_for_selector('.game-review-head', timeout=15000)
    r.check('p11' in text(pg, '.game-review-head'), 'My games: "Review my last game" opens the last one with moves', text(pg, '.game-review-head'))
    ctx.close()


@section('lichess')
def lichess(b):
    """Games from Lichess, against a stand-in for its API (no network; Lichess also refuses headless browsers): the site
    switch keeps a username for each site, the games load and are reviewed, the next load asks only for new games, and
    an unknown user gets a clear message."""
    day = 24 * 3600 * 1000; now = int(time.time() * 1000)
    def game(i, white, black, winner, opening, moves, speed='blitz', acc=None):
        pl = lambda n, r: {'user': {'name': n, 'id': n.lower()}, 'rating': r}
        g = {'id': f'qa{i:06d}', 'rated': True, 'variant': 'standard', 'speed': speed, 'createdAt': now - (10 - i) * day, 'lastMoveAt': now - (10 - i) * day + 600000,
             'status': 'resign' if winner else 'draw', 'players': {'white': pl(*white), 'black': pl(*black)},
             'opening': {'eco': 'A00', 'name': opening}, 'pgn': f'[Event "Rated blitz game"]\n[Site "https://lichess.org/qa{i:06d}"]\n\n{moves} *'}
        if winner: g['winner'] = winner
        if acc: g['players']['white']['analysis'] = {'accuracy': acc}
        return g
    me, opp = ('QaPlayer', 1500), ('Rival', 1480)
    first = [game(1, me, opp, 'white', "Queen's Pawn Game: London System", '1. d4 d5 2. Bf4 Nf6 3. e3 e6 4. Nf3 c5 5. c3 Nc6', acc=81),
             game(2, opp, me, 'black', 'Caro-Kann Defense: Advance Variation', '1. e4 c6 2. d4 d5 3. e5 Bf5 4. Nf3 e6 5. Be2 c5', speed='rapid'),
             game(3, me, opp, None, 'Italian Game: Two Knights Defense', '1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. d3 Be7 5. O-O O-O')]
    later = [game(4, opp, me, 'white', 'Sicilian Defense: Najdorf Variation', '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6')]
    # a correspondence game that started before the first load and ended after it; the other one was over by then
    mail = lambda i, end: {**game(i, me, opp, 'white', 'Scotch Game', '1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. Nxd4 Nf6', speed='correspondence'), 'createdAt': now - (30 - i) * day, 'lastMoveAt': end}
    first.append(mail(5, now - 12 * day)); ended = mail(6, now - 1000)
    asked = []
    def api(route):
        url = route.request.url; asked.append(url)
        if 'perfType=correspondence' in url:
            return route.fulfill(status=200, body=''.join(json.dumps(g) + '\n' for g in (ended, first[-1])), headers={'access-control-allow-origin': '*', 'content-type': 'application/x-ndjson'})
        if '/api/user/nobody' in url: return route.fulfill(status=404, body='{"error":"Not found"}', headers={'access-control-allow-origin': '*'})
        if '/api/user/' in url: return route.fulfill(status=200, body=json.dumps({'id': 'qaplayer', 'count': {'all': 3 + (len(asked) > 4)}}), headers={'access-control-allow-origin': '*', 'content-type': 'application/json'})
        games = later if 'since=' in url else first
        return route.fulfill(status=200, body=''.join(json.dumps(g) + '\n' for g in reversed(games)), headers={'access-control-allow-origin': '*', 'content-type': 'application/x-ndjson'})
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900})
    ctx.add_init_script("localStorage.setItem('chess-trainer:openings-chosen', 'true')")
    ctx.route('https://lichess.org/api/**', api)
    pg = ctx.new_page(); r.watch(pg, 'lichess')
    pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000); pg.click('[data-tab=review]'); time.sleep(0.5)
    pg.click('.games-site button:has-text("Lichess")')
    r.check(pg.input_value('.search input') == '' and 'Your Lichess username' in text(pg, '.search label'), 'lichess: the site switch, with its own (empty) username')
    pg.fill('.search input', 'QaPlayer'); pg.click('.search button.primary')
    r.check(wait_until(lambda: pg.locator('.recent-game').count() == 4, 20), 'lichess: four games loaded', str(pg.locator('.recent-game').count()))
    games_q = next((u for u in asked if '/api/games/user/qaplayer' in u), '')
    r.check('pgnInJson=true' in games_q and 'opening=true' in games_q and 'since=' not in games_q, 'lichess: the first load asks for the games with their openings', games_q)
    txt = pg.locator('.review').inner_text()
    r.check('Your openings as White' in txt and 'London System' in txt and 'Caro Kann Defense' in txt, 'lichess: the review, with the openings named the same way as on Chess.com', txt[:200])
    pg.click('.games-change'); pg.click('.games-site button:has-text("Chess.com")'); time.sleep(0.5)
    r.check(pg.input_value('.search input') == '' and pg.locator('.recent-game').count() == 0, 'lichess: Chess.com keeps its own (empty) username')
    n_asked = len(asked)
    pg.click('.games-site button:has-text("Lichess")')
    r.check(wait_until(lambda: pg.locator('.recent-game').count() == 4, 20) and len(asked) == n_asked,
            'lichess: back on Lichess within minutes, the kept games, and nothing is asked', f'{pg.locator(".recent-game").count()} games, {len(asked) - n_asked} requests')
    pg.click('.games-refresh')  # Refresh: asks, for the new games only
    r.check(wait_until(lambda: 'More games' in text(pg, '.recent-games'), 20), 'lichess: Refresh adds the new ones to the kept games', str(pg.locator('.recent-game').count()))
    pg.click('.recent-games button:has-text("More games")'); time.sleep(0.2)
    r.check(pg.locator('.recent-game').count() == 6 and 'Daily · Scotch' in text(pg, '.recent-game'), 'lichess: and the correspondence game that ended since, though it started before', f"{pg.locator('.recent-game').count()} {text(pg, '.recent-game')}")
    r.check(any('since=' in u for u in asked[n_asked:] if '/api/games/user/' in u), 'lichess: the next load asks only for games since the last one')
    pg.locator('.recent-game').first.click(); time.sleep(2)
    r.check('Lichess' in text(pg, '.game-review-head a'), 'lichess: a game review links to Lichess', text(pg, '.game-review-head a'))
    pg.click('.game-review-head button'); time.sleep(0.5)
    pg.click('.games-change'); pg.fill('.search input', 'nobody'); pg.click('.search button.primary')
    r.check(wait_until(lambda: 'No Lichess user with this name.' in text(pg, '.review .notice'), 10), 'lichess: an unknown user', text(pg, '.review .notice'))
    r.errors[:] = [e for e in r.errors if not (e.startswith('[lichess]') and '404' in e)]  # the browser logs the 404 of the unknown user
    ctx.close()
    # a phone, in Hebrew: the switch fits
    ctx = b.new_context(locale='he-IL', viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    ctx.add_init_script("localStorage.setItem('chess-trainer:openings-chosen', 'true')")
    pg = ctx.new_page(); r.watch(pg, 'lichess-phone'); pg.goto(a.url + '?lang=he'); pg.wait_for_selector('.tabs', timeout=60000); pg.click('[data-tab=review]'); time.sleep(0.5)
    box = pg.locator('.games-site').bounding_box()
    r.check(box and box['x'] >= 0 and box['x'] + box['width'] <= 390 and not hscroll(pg), 'lichess: the site switch fits a phone', str(box))
    r.shot(pg, 'lichess-phone-he')
    ctx.close()


@section('a11y')
def a11y(b):
    # "Reduce motion": the pieces land at once on every board (the lessons' did; Learn's, Play's, the puzzles' glided)
    landed = {}
    for rm in ('reduce', 'no-preference'):
        c = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 850}, reduced_motion=rm)
        c.add_init_script("localStorage.setItem('chess-trainer:openings-chosen', 'true'); localStorage.setItem('chess-trainer:guide-dismissed', 'true')")
        p = c.new_page(); r.watch(p, f'motion-{rm}'); p.goto(a.url + '/?lang=en'); p.wait_for_selector('.tabs', timeout=60000); time.sleep(1)
        tab(p, 1)
        if p.locator('.learn-switch [role=tab]').count() and not p.locator('.learn .stepper').count(): p.locator('.learn-switch [role=tab]').nth(1).click(); time.sleep(0.8)
        p.wait_for_selector('.learn .stepper'); time.sleep(0.5)
        first = data[0]['lines'][0]['uci'][0][2:4]
        p.locator('.stepper button.primary').click()
        landed[rm] = p.evaluate(f"document.querySelector('.learn [data-square={first}] [data-piece]') !== null")
        c.close()
    r.check(landed['reduce'] and not landed['no-preference'], 'reduce motion: a move on the board lands at once (and glides without it)', str(landed))
    """The board for screen readers and the keyboard: every square is a named button, one Tab stop for the board (the
    pieces' drag handles are out of the Tab order), the arrows move between squares as shown, Enter taps: a line is
    played in "Test me" and a move against the computer, with the keyboard alone; the last move is announced."""
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900})
    ctx.add_init_script("localStorage.setItem('chess-trainer:openings-chosen', 'true'); localStorage.setItem('chess-trainer:guide-dismissed', 'true')")
    pg = ctx.new_page(); r.watch(pg, 'a11y'); pg.goto(a.url); pg.wait_for_selector('.learn-header', timeout=60000)
    open_opening(pg, data[0]['id']); pick_line(pg, 0)
    info = pg.evaluate("""() => { const b = document.getElementById('learn-board'), sq = [...b.querySelectorAll('[data-square]')];
      return { role: b.getAttribute('role'), label: b.getAttribute('aria-label'), n: sq.filter(s => s.getAttribute('role') === 'button').length,
        stops: sq.filter(s => s.tabIndex === 0).length, handles: [...b.querySelectorAll('[aria-roledescription]')].filter(h => h.tabIndex >= 0).length,
        e1: document.querySelector('#learn-board [data-square=e1]').getAttribute('aria-label'), e4: document.querySelector('#learn-board [data-square=e4]').getAttribute('aria-label') } }""")
    r.check(info['role'] == 'group' and info['label'] == 'Chess board' and info['n'] == 64 and info['stops'] == 1 and info['handles'] == 0,
            'a11y: 64 named squares, one Tab stop, no drag handle in the Tab order', str(info))
    r.check(info['e1'] == 'e1, white king' and info['e4'] == 'e4, empty', 'a11y: a square says its piece', str(info))
    pg.click('.actions button:has-text("Test me on this line")'); time.sleep(0.8)
    def key_move(board, frm, to):
        pg.evaluate(f"document.querySelector('#{board}-board [data-square={frm}]').focus()"); pg.keyboard.press('Enter')
        f, t = 'abcdefgh'.index(frm[0]) - 'abcdefgh'.index(to[0]), int(to[1]) - int(frm[1])
        white = pg.evaluate(f"document.querySelector('#{board}-board [data-square]').dataset.square") == 'a8'
        for _ in range(abs(f)): pg.keyboard.press(('ArrowLeft' if f > 0 else 'ArrowRight') if white else ('ArrowRight' if f > 0 else 'ArrowLeft'))
        for _ in range(abs(t)): pg.keyboard.press(('ArrowUp' if t > 0 else 'ArrowDown') if white else ('ArrowDown' if t > 0 else 'ArrowUp'))
        here = pg.evaluate("document.activeElement.dataset.square")
        pg.keyboard.press('Enter')
        return here
    u = data[0]['lines'][0]['uci'][0]
    # the piece picked says so, and Escape puts it down (the test stays open)
    pg.evaluate(f"document.querySelector('#learn-board [data-square={u[:2]}]').focus()"); pg.keyboard.press('Enter')
    label = lambda: pg.evaluate("document.activeElement.getAttribute('aria-label')")
    picked = wait_until(lambda: label().endswith(', selected'), 3)
    pg.keyboard.press('Escape')
    r.check(picked and wait_until(lambda: not label().endswith(', selected'), 3) and pg.locator('.actions button:has-text("Back to study")').count() == 1,
            'a11y: the piece picked is "selected", and Escape puts it down', label())
    here = key_move('learn', u[:2], u[2:4])
    r.check(here == u[2:4] and wait_until(lambda: pg.locator('.pill:text-is("Test · 2/%d")' % len(data[0]['lines'][0]['uci'])).count() == 1, 5),
            'a11y: "Test me" played with the arrows and Enter (the line goes on)', here)
    r.check(wait_until(lambda: 'Last move:' in pg.locator('#learn-board ~ .sr-only, .learn .sr-only').first.inner_text(), 3), 'a11y: the last move is announced',
            pg.locator('.learn .sr-only').first.inner_text())
    # the arrows on the board do not step the line (they move between squares)
    pg.click('.actions button:has-text("Back to study")'); time.sleep(0.4)
    head = text(pg, '.learn-move-head')
    pg.evaluate("document.querySelector('#learn-board [data-square=e2]').focus()"); pg.keyboard.press('ArrowRight')
    r.check(text(pg, '.learn-move-head') == head and pg.evaluate("document.activeElement.dataset.square") == 'f2', 'a11y: on the board, an arrow moves to the next square, not to the next move')
    # Play: a move against the computer with the keyboard
    pg.click('[data-tab=play]'); time.sleep(1)
    play_settings(pg, (0, 'play'), (1, 'w')); time.sleep(1)
    key_move('trainer', 'e2', 'e4')
    black = "[...document.querySelectorAll('#trainer-board [data-piece]')].filter(e => e.dataset.piece[0]==='b').map(e => e.closest('[data-square]').dataset.square).sort().join()"
    r.check(wait_until(lambda: pg.evaluate("document.querySelector('#trainer-board [data-square=e4]').getAttribute('aria-label')") == 'e4, white pawn'
                       and pg.evaluate(black) != 'a7,a8,b7,b8,c7,c8,d7,d8,e7,e8,f7,f8,g7,g8,h7,h8', 30), 'a11y: Play: 1.e4 with the keyboard, and the computer answers')
    # a hint is an arrow on the board: it is said in words too
    wait_until(lambda: pg.locator('.actions button:has-text("Hint"):enabled').count() == 1, 30)
    pg.click('.actions button:has-text("Hint")')
    spoken = lambda: pg.evaluate("[...document.querySelectorAll('[aria-live]')].map(e => e.textContent).join(' | ')")
    r.check(wait_until(lambda: 'Hint: ' in spoken(), 30), 'a11y: Play: the hint is said in words, not only drawn', spoken())
    ctx.close()


@section('layout')
def layout(b):
    """The board and its buttons stay put: on a computer, a tablet and a phone, the board has the same place and size on
    every tab (Learn, Play with and without the win-chance bar, Puzzles, My mistakes, a game review), and the first row of
    buttons starts at the same height; within a screen, a long note, a wrong move, the end of a test, a correction or the
    settings window move neither. On a phone the page itself never scrolls, and nothing to tap is under the tab bar."""
    BOX = """() => { const s = [...document.querySelectorAll('.screen')].find(e => e.getClientRects().length && !e.closest('[hidden]'));
      const board = s && [...s.querySelectorAll('.board')].find(e => e.offsetParent); const pb = s && s.querySelector('.panel-buttons');
      const r = board?.getBoundingClientRect(), bar = document.querySelector('.topbar').getBoundingClientRect();
      // from the top of the page, not of the window: on a tablet the page scrolls (a tap below the fold scrolls it)
      return { board: r ? [Math.round(r.x), Math.round(r.y + scrollY), Math.round(r.width)] : null, buttons: pb ? Math.round(pb.getBoundingClientRect().top + scrollY) : null,
        bottom: pb ? Math.round(pb.getBoundingClientRect().bottom) : null, bar: Math.round(bar.top), page: document.documentElement.scrollHeight - innerHeight,
        side: document.documentElement.scrollWidth - innerWidth } }"""
    def sq(pg, board, x): pg.click(f'#{board}-board [data-square={x}]')
    for w, h, locale in [(1280, 900, 'en-US'), (1440, 800, 'he-IL'), (768, 954, 'he-IL'), (683, 650, 'en-US'), (601, 900, 'es-ES'), (375, 812, 'he-IL'), (375, 667, 'en-US')]:
        tag = f'layout {w}x{h} {locale[:2]}'
        phone = w <= 600
        ctx = b.new_context(locale=locale, viewport={'width': w, 'height': h}, has_touch=phone, is_mobile=phone)
        ctx.add_init_script("localStorage.setItem('chess-trainer:guide-dismissed', 'true')")
        pg = ctx.new_page(); r.watch(pg, tag); pg.goto(a.url); pg.wait_for_selector('.learn-header', timeout=60000); time.sleep(1)
        seen = {}
        def at(name):
            box = pg.evaluate(BOX); seen[name] = box
            # between a phone and a computer (half a laptop's screen, a tablet): the buttons were below the screen's edge
            if 600 < w <= 900: r.check((box['bottom'] or 0) <= h, f'{tag}: {name}: the buttons are on the screen', str(box))
            r.check(box['side'] <= 0 and (not phone or (box['page'] <= 0 and (box['bottom'] or 0) <= box['bar'])),
                    f'{tag}: {name}: no sideways scroll' + (', the page does not scroll, the buttons above the tab bar' if phone else ''), str(box))
        at('Learn')
        for _ in range(6): pg.click('.stepper button.primary'); time.sleep(0.12)
        at('Learn, a long note')
        pg.click('.actions-2 button >> nth=0'); time.sleep(1.2); at('Learn, a test')
        sq(pg, 'learn', 'h2'); sq(pg, 'learn', 'h3'); time.sleep(0.6); at('Learn, a wrong move')
        pg.click('[data-tab=play]'); time.sleep(2.5); at('Play')
        pg.click('.trainer .settings-toggle'); time.sleep(0.4); at('Play, the settings open'); pg.click('.trainer .sheet-done'); time.sleep(0.4)
        play_settings(pg, (0, 'play'), (1, 'w')); time.sleep(1.5); at('Play, a regular game with the win-chance bar')
        pg.click('[data-tab=drill]'); time.sleep(0.5)
        pg.locator('.practice .segmented button').nth(0).click(); pg.wait_for_selector('.puzzle-header', timeout=30000); time.sleep(2); at('Puzzles')
        pg.click('aside button:has-text("Skip"), aside button:has-text("\u05d3\u05dc\u05d2"), aside button:has-text("Saltar")'); time.sleep(1.5); at('Puzzles, the next one')
        pg.click('.rush-chip:visible'); pg.click('.rush-start'); time.sleep(2); at('Puzzles, a rush')  # on a phone the modes are under the buttons
        pg.locator('.practice .panel-buttons button').nth(1).click(); time.sleep(0.6)  # end it: the modes are back
        # a low phone has no room for the modes under the rush's card: "Back to puzzles" brings them
        pg.locator('.puzzle-header .chips button:visible, .puzzle-modes button:visible, .practice .panel-buttons button.quiet').nth(0).click(); time.sleep(1.5)
        pg.locator('.practice .segmented button').nth(1).click(); time.sleep(1.5)
        if pg.locator('.drill-meta').count(): at('My mistakes')
        ref = seen['Learn']
        # on a phone the puzzles keep less room under the board (one row of buttons and the task): their board may be
        # larger on a low screen, and is the same on each of their own steps
        puzzles = {k: v for k, v in seen.items() if phone and k.startswith('Puzzles')}
        same = {k: v for k, v in seen.items() if k not in puzzles and v['board'] == ref['board'] and v['buttons'] == ref['buttons']}
        r.check(len(same) + len(puzzles) == len(seen), f'{tag}: the board and the first row of buttons in the same place on every screen and step',
                '; '.join(f'{k}: {v["board"]} / {v["buttons"]}' for k, v in seen.items() if k not in same and k not in puzzles) or str(ref))
        if puzzles:
            p0 = seen['Puzzles']
            r.check(all(v['board'] == p0['board'] and v['buttons'] == p0['buttons'] for v in puzzles.values()) and p0['board'][2] >= ref['board'][2],
                    f'{tag}: the puzzles: the same board on each step, not smaller than the others', '; '.join(f'{k}: {v["board"]}' for k, v in puzzles.items()) + f' / {ref["board"]}')
        ctx.close()


@section('stats')
def stats(b):
    """The anonymous counts (src/stats.ts): one request a few seconds after the app is up, with counters and numbers only
    (no id, nothing about the user); a first step counted on the next send; nothing at all once the switch in the
    settings is off, when the browser asks not to be tracked, or where counting is not set up (a local build)."""
    import json as _json
    allowed_day = re.findall(r"'([a-z_0-9]+)'", (ROOT / 'src/statsCore.ts').read_text(encoding='utf-8').split('DAY_COUNTERS = [')[1].split('] as const')[0])
    def open_ctx(qa=True, gpc=False):
        sent = []
        ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900})
        ctx.add_init_script("localStorage.setItem('chess-trainer:guide-dismissed', 'true')" + ("; localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"')" if qa else ''))
        if gpc: ctx.add_init_script("Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true })")
        ctx.route('https://firestore.googleapis.com/**', lambda route: (sent.append(route.request.post_data or ''), route.fulfill(status=200, body='{}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})))
        pg = ctx.new_page(); r.watch(pg, 'stats'); pg.goto(a.url); pg.wait_for_selector('.learn-header', timeout=60000)
        return ctx, pg, sent
    def wait(pg, cond, secs):  # not time.sleep: the route answers only while Playwright runs
        for _ in range(int(secs * 4)):
            if cond(): return True
            pg.wait_for_timeout(250)
        return cond()
    ctx, pg, sent = open_ctx()
    r.check(wait(pg, lambda: len(sent) >= 1, 40), 'stats: one request a few seconds after the app is up', str(len(sent)))
    body = _json.loads(sent[0]) if sent else {'writes': []}
    # a small document per counter (stats/{day}/n/{counter}, statsCore.ts): the counter is the document's name
    def counted(b, prefix='stats/'):
        return {w['transform']['document'].split('/')[-1]: int(w['transform']['fieldTransforms'][0]['increment']['integerValue'])
                for w in b['writes'] if w['transform']['document'].split('/documents/')[1].startswith(prefix)}
    fields = counted(body)
    docs = [w['transform']['document'].split('/documents/')[1] for w in body['writes']]
    r.check(fields.get('visit') == 1 and fields.get('new') == 1 and fields.get('lang_en') == 1 and fields.get('desktop') == 1, 'stats: the first visit: visit, new, its language and device', str(fields))
    r.check(all(re.fullmatch(r'(stats/\d{4}-\d{2}-\d{2}|cohorts/\d{4}-W\d{2})/n/[a-z0-9_]+', d) for d in docs) and set(fields) <= set(allowed_day), 'stats: only the counters of the day and of the week', str(docs))
    raw = sent[0] if sent else ''
    r.check(not re.search(r'(uid|user|email|fen|url|chess\.com|lichess\.org|[a-h][1-8][a-h][1-8])', raw.replace('fieldTransforms', '').replace('fieldPath', '')), 'stats: nothing about the user in the request', raw[:200])
    # a first step, sent on the next start; the visit is not counted twice the same day
    pg.click('.stepper button.primary'); time.sleep(0.3)
    # at the end of the line the main button is the test, not the "Next" that has nowhere to go
    main = lambda: pg.evaluate("[...document.querySelectorAll('.learn .panel-buttons button.primary')].map(b => b.innerText)")
    before = main(); pg.click('.stepper button[aria-label="To the end"]'); time.sleep(0.5); at_end = main()
    r.check(len(before) == 1 and 'Next' in before[0] and len(at_end) == 1 and 'Test me' in at_end[0], 'learn: at the end of a line the main button is the test', f'{before} -> {at_end}')
    r.shot(pg, 'learn-end')
    pg.click('.actions button:has-text("Test me on this line")'); time.sleep(0.6)
    n = len(sent); pg.reload(); pg.wait_for_selector('.learn-header')
    r.check(wait(pg, lambda: len(sent) > n, 40), 'stats: what was done is sent on the next start')
    later = _json.loads(sent[-1]) if len(sent) > n else {'writes': []}
    f2 = counted(later, '')
    r.check(f2.get('test_started') == 1 and 'test_done' not in f2, 'stats: a test started is counted, and not as done', str(f2))
    r.check(f2.get('line_viewed') == 1 and 'visit' not in f2, 'stats: the first line looked at, and no second visit that day', str(f2))
    pg.click('.actions button:has-text("Back to study")'); time.sleep(0.4)
    # a training game counts from the learner's first move, once: opening Play starts a game by itself
    waiting = lambda: pg.evaluate("Object.values(JSON.parse(localStorage.getItem('chess-trainer:stats-queue') || '{}').day || {}).reduce((n, d) => n + (d.game_train || 0), 0)")
    pg.click('.tabs .tab:has-text("Play")')
    wait_until(lambda: 'Your move' in text(pg, '.trainer .status-text'), 40); opened = waiting()
    for x, y in (('a2', 'a3'), ('d2', 'd4')):  # off the line, "Try again", then the line's move
        pg.click(f'.trainer [data-square="{x}"]'); pg.click(f'.trainer [data-square="{y}"]'); time.sleep(0.8)
        if pg.locator('.trainer button:has-text("Try again"):visible').count(): pg.click('.trainer button:has-text("Try again"):visible'); time.sleep(0.8)
    r.check(opened == 0 and waiting() == 1, "stats: a game counts from the learner's first move, once", f'{opened} -> {waiting()}')
    pg.click('.tabs .tab:has-text("Learn")'); pg.wait_for_selector('.learn-header')
    # the switch in the settings: off, and nothing more is sent
    pg.click('.account-tab'); sw = pg.locator('.stats-row input[type=checkbox]'); sw.wait_for(state='attached', timeout=10000)  # the panel's code comes when it opens
    r.check(sw.count() == 1 and sw.is_checked(), 'stats: the switch in the settings, on')
    pg.click('.stats-row .toggle'); r.check(not sw.is_checked(), 'stats: the switch turns off'); pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
    pg.click('.stepper button.primary'); n = len(sent); pg.reload(); pg.wait_for_selector('.learn-header'); pg.wait_for_timeout(7000)
    r.check(len(sent) == n and pg.evaluate("localStorage.getItem('chess-trainer:stats-device')") is None, 'stats: turned off, nothing is sent and the device forgets its first visit', str(len(sent) - n))
    ctx.close()
    # the first visit's question: seen and answered, each counted once; a page closed at once counts nothing
    waits = lambda pg: pg.evaluate("Object.values(JSON.parse(localStorage.getItem('chess-trainer:stats-queue') || '{}').day || {})[0] || {}")
    for nth, name in enumerate(('beginner', 'rules', 'player')):
        ctx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 780}, first_visit=True); bodies = []
        ctx.add_init_script("localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"')")
        ctx.route('https://firestore.googleapis.com/**', lambda route: (bodies.append(route.request.post_data or ''), route.fulfill(status=200, body='{}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})))
        pg = ctx.new_page(); r.watch(pg, 'stats'); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.welcome', timeout=60000)
        got = {}
        def take():
            for x in bodies: got.update(counted(_json.loads(x)))
            return got
        if nth == 0:
            at_once = waits(pg)
            r.check(at_once == {}, 'stats: the first question: nothing is counted at once', str(at_once))
            # (the question's code comes a moment after the app, and so does its count after the visit's)
            r.check(wait(pg, lambda: take().get('visit') == 1 and (got.get('welcome_seen') or waits(pg).get('welcome_seen')), 40) and (got.get('welcome_seen') or waits(pg).get('welcome_seen')) == 1, 'stats: the first question seen is counted with the visit', f'{got} {waits(pg)}')
        pg.locator('.welcome-answer').nth(nth).click(); pg.wait_for_timeout(300)
        have = {**take(), **waits(pg)}
        r.check(have.get('welcome_seen') == 1 and [k for k in have if k.startswith('welcome_') and k != 'welcome_seen'] == [f'welcome_{name}'] and have[f'welcome_{name}'] == 1, f'stats: the first question answered: {name}', str(have))
        ctx.close()
    # 17 Dec 2026: the question left by the puzzle under it, or by another tab, within its 5 seconds: seen, and that way
    # only. The settings open over it, which leaves nothing; an answer after a tab is not one more
    for name, way in (('puzzle', '.welcome-puzzle'), ('tab', '.tab[data-tab=play]'), ('tab', '.tab[data-tab=drill]')):
        ctx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 780}, first_visit=True)
        ctx.add_init_script("localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"')")
        ctx.route('https://firestore.googleapis.com/**', lambda route: route.abort())  # nothing goes: what waits is read
        pg = ctx.new_page(); pg.goto(a.url + '/?lang=en'); pg.wait_for_selector('.welcome', timeout=60000)
        if way.startswith('.tab'):
            pg.click('.account-tab'); pg.wait_for_timeout(500); pg.keyboard.press('Escape'); pg.wait_for_timeout(500); pg.click('.tab[data-tab=learn]')
            early = {k for k in waits(pg) if k.startswith('welcome_')} - {'welcome_seen'}
            r.check(not early, f'stats: the first question under the settings, or its own tab tapped ({way}): not left', str(early))
        pg.click(way); pg.wait_for_timeout(500)
        ways = lambda: {k: v for k, v in waits(pg).items() if k.startswith('welcome_')}
        first = ways(); pg.click('.tab[data-tab=learn]'); pg.wait_for_selector('.welcome:visible'); pg.locator('.welcome-answer:visible').nth(2).click(); pg.wait_for_timeout(300)
        r.check(first == ways() == {'welcome_seen': 1, f'welcome_{name}': 1}, f'stats: the first question left by {way}: counted once, with "seen", and an answer after it is not one more', f'{first} {ways()}')
        ctx.close()
    # 12 Dec 2026: where an arrival came from, the time in sight, a test left, help in a puzzle, a screen that fell
    waiting_now = lambda pg: pg.evaluate("(() => { const q = JSON.parse(localStorage.getItem('chess-trainer:stats-queue') || '{}'); const out = {}; for (const d of Object.values(q.day || {})) for (const [k, v] of Object.entries(d)) out[k] = (out[k] || 0) + v; return out; })()")
    # the counts leave the queue the moment their request goes, and come back when it fails (stats.ts, flush): read
    # while it is out, the queue is empty, and a page left then (here: reloaded) loses them, where a real one's request
    # goes on (keepalive). So the queue is read once the page's request went and its counts are back; it only grows,
    # so a count twice still shows as 2
    went = []
    def queued(pg, sends=0):
        wait(pg, lambda: len(went) >= sends and bool(waiting_now(pg)), 20)
        return waiting_now(pg)
    ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900})
    ctx.add_init_script("localStorage.setItem('chess-trainer:guide-dismissed', 'true'); localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"')")
    ctx.route('https://firestore.googleapis.com/**', lambda route: (went.append(1), route.abort()))  # nothing goes: what waits is read
    pg = ctx.new_page(); pg.clock.install()
    pg.goto(a.url + '/?lang=en&utm_source=fb-homeschool'); pg.wait_for_selector('.learn-header'); pg.clock.run_for(6000)
    q = queued(pg, 1); r.check(q.get('from_fb_homeschool') == 1, 'stats: an arrival from the parents\' post', str(q))
    pg.reload(); pg.wait_for_selector('.learn-header'); pg.clock.run_for(6000)
    q = queued(pg, 2); r.check(q.get('from_fb_homeschool') == 1 and 'utm_source' in pg.url, 'stats: a reload is not another arrival', f'{q} {pg.url}')
    pg.clock.run_for(125_000)
    q = queued(pg); r.check(q.get('used_2m') == 1 and 'used_5m' not in q, 'stats: two minutes in sight', str(q))
    pg.click('.actions button:has-text("Test me on this line")'); pg.clock.run_for(1500)
    pg.click('[data-square="a2"]'); pg.click('[data-square="a3"]'); pg.clock.run_for(800)
    pg.click('.learn .feedback button.primary'); pg.clock.run_for(500)
    pg.click('.actions button:has-text("Back to study")'); pg.clock.run_for(500)
    q = queued(pg)
    r.check(q.get('test_wrong') == 1 and q.get('test_left') == 1, 'stats: a wrong move in a test, and the test left', str(q))
    ctx.close()


    # the browser asks not to be tracked: nothing is sent, and the switch says why
    ctx, pg, sent = open_ctx(gpc=True); pg.wait_for_timeout(7000)
    pg.click('.account-tab')
    r.check(not sent and pg.locator('.stats-row input[type=checkbox]').is_disabled() and 'not to track' in text(pg, '.stats-row'), 'stats: Global Privacy Control: nothing is sent, the switch says why', str(len(sent)))
    ctx.close()
    # not set up (a local build without Firebase): nothing, and no switch
    ctx, pg, sent = open_ctx(qa=False); pg.wait_for_timeout(7000)
    pg.click('.account-tab')
    r.check(not sent and pg.locator('.stats-row').count() == 0, 'stats: not set up here: nothing is sent and there is no switch', str(len(sent)))
    ctx.close()


@section('offline')
def offline(b):
    # before the app's code is here: the logo and a moving bar, not a black page; the app takes their place
    for path in ('/', '/en'):
        cx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 780}, service_workers='block'); pb = cx.new_page(); held, hold = [], [True]
        pb.route('**/assets/*.js', lambda route: held.append(route) if hold else route.continue_())
        pb.goto(a.url.rstrip('/') + path, wait_until='commit'); pb.wait_for_selector('.boot svg', timeout=15000)
        seen = pb.evaluate("performance.getEntriesByName('first-contentful-paint').length") or wait_until(lambda: pb.evaluate("performance.getEntriesByName('first-contentful-paint').length") == 1, 5)
        hold.clear()
        for route in held: route.continue_()
        pb.wait_for_selector('.tabs', timeout=30000)
        r.check(bool(seen) and pb.locator('.boot').count() == 0, f'boot {path}: the logo shows while the code is on its way, then the app')
        cx.close()
    # code that never comes (a bad connection, an old browser): after 12 seconds the page says so, with a reload
    for path, in_hebrew in (('/', True), ('/en/', False)):  # /en/: the preview server has no rewrites
        cx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 780}, service_workers='block'); pb = cx.new_page(); lost = [True]
        pb.route('**/assets/*.js', lambda route: route.abort() if lost else route.continue_())
        pb.goto(a.url.rstrip('/') + path, wait_until='commit'); pb.wait_for_selector('.boot svg', timeout=15000)
        early = pb.locator('.boot-late a').is_visible()
        pb.wait_for_selector('.boot-late a', timeout=20000)
        said = pb.locator('.boot-late').inner_text(); hebrew = any(0x5d0 <= ord(c) <= 0x5ea for c in said)
        pb.screenshot(path=str(SHOTS / f'boot-late{"" if in_hebrew else "-en"}.png'))
        lost.clear(); pb.click('.boot-late a'); pb.wait_for_selector('.tabs', timeout=30000)
        r.check(not early and 'Reload' in said and hebrew == in_hebrew, f'boot {path}: code that does not come is said after a while, and "Reload" brings the app', said)
        cx.close()
    ctx, pg = open_page(b, 'offline', 'en-US', 1280, 900)
    pg.evaluate('navigator.serviceWorker ? navigator.serviceWorker.ready.then(() => true) : false')
    # Practice is not opened before going offline: the puzzle file is kept by itself a while after the first visit
    kept = r"caches.keys().then(ks => Promise.all(ks.map(k => caches.open(k).then(c => c.keys())))).then(l => l.flat().some(q => /puzzles-v\d+\.json/.test(q.url)))"
    r.check(wait_until(lambda: pg.evaluate(kept), 40), 'offline: the puzzle file is kept after the first visit, without opening Practice')
    engine = r"caches.keys().then(ks => Promise.all(ks.map(k => caches.open(k).then(c => c.keys())))).then(l => l.flat().map(q => q.url)).then(u => u.some(x => x.endsWith('.wasm')) && u.some(x => x.endsWith('stockfish-19-lite-single.js')))"
    r.check(wait_until(lambda: pg.evaluate(engine), 40), 'offline: the engine is kept after the first visit too, without opening Play')
    pg.reload(); pg.wait_for_selector('.tabs'); time.sleep(2)
    # a picture opened by its address is not kept as the app's page
    po = ctx.new_page(); po.goto(a.url.rstrip('/') + '/og-image.png'); time.sleep(1.5); po.close()
    home = pg.evaluate("caches.match('/').then(x => x.headers.get('content-type'))")
    r.check('text/html' in (home or ''), "offline: a file opened by its address does not take the app's place", str(home))
    ctx.set_offline(True)
    pg.reload()
    r.check(pg.wait_for_selector('.tabs', timeout=15000) is not None, 'offline: the app loads')
    tab(pg, 0)
    play_settings(pg, (0, 'play'), (1, 'w'))
    wait_until(lambda: 'Your move' in text(pg, '.trainer .status-text'), 30)
    pg.click('.trainer [data-square="e2"]'); pg.click('.trainer [data-square="e4"]')
    black = "[...document.querySelectorAll('.trainer [data-square] [data-piece]')].filter(e => e.getAttribute('data-piece')[0]==='b').map(e => e.closest('[data-square]').dataset.square).sort().join()"
    r.check(wait_until(lambda: 'Your move' in text(pg, '.trainer .status-text') and pg.evaluate(black) != 'a7,a8,b7,b8,c7,c8,d7,d8,e7,e8,f7,f8,g7,g8,h7,h8', 30),
            'offline: the engine answers 1.e4')
    tab(pg, 3); pg.click('.segmented button:has-text("Puzzles")'); time.sleep(3)
    r.check(pg.locator('.puzzle-rating').count() == 1 and pg.locator('.board [data-piece]').count() > 0, 'offline: puzzles')
    tab(pg, 1)
    r.check(shown_openings(pg) > 1, 'offline: Learn')
    r.check(pg.evaluate("document.fonts.ready.then(() => document.fonts.check('700 16px Heebo', 'Learn'))"), 'offline: the font (Heebo) is there')
    ctx.close()


@section('cleardevice')
def cleardevice(b):
    """"Delete the data on this device" (the settings), for everyone: asked first; then the progress, the settings, the
    tab's state and the games loaded (Cache Storage) are gone, the language and "do not count my use" stay, and the app
    opens again as on a first visit."""
    ctx = b.new_context(locale='en-US', viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    pg = ctx.new_page(); r.watch(pg, 'cleardevice')
    pg.goto(a.url); pg.wait_for_selector('.tabs', timeout=60000); time.sleep(1)
    pg.evaluate("""async () => {
      const set = (k, v) => localStorage.setItem('chess-trainer:' + k, JSON.stringify(v));
      set('openings-chosen', true); set('guide-dismissed', true); set('lang', 'es'); set('stats-off', true);
      set('puzzles', { rating: 1400, played: 5, solved: 4, streak: 1, best: 2, seen: [] });
      set('mistakes', [{ fen: '8/8/8/8/8/8/8/K6k w - - 0 1', played: 'a2', correct: 'b2', box: 0, misses: 1 }]);
      set('basics', { 'a1.1': { best: 3, at: 1, tries: 1 } });
      sessionStorage.setItem('chess-trainer:basics-lesson', JSON.stringify('a2'));
      localStorage.setItem('other-site-key', 'stays');
      const c = await caches.open('lichess-games-v1'); await c.put('/qa', new Response('[]'));
      const d = await caches.open('chesscom-archives-v2'); await d.put('/qa', new Response('[]'));
    }""")
    pg.reload(); pg.wait_for_selector('.tabs'); time.sleep(0.8)
    pg.click('.account-tab'); pg.wait_for_selector('.account-panel')
    pg.locator('.clear-device-row button').click(); pg.wait_for_selector('.confirm-dialog')
    r.check('no se puede deshacer' in pg.inner_text('.confirm-dialog').lower(), 'clear device: asked first, and it says it cannot be undone (in the language chosen)', pg.inner_text('.confirm-dialog')[:80])
    pg.locator('.confirm-dialog button.ghost').click(); time.sleep(0.3)
    kept = pg.evaluate("localStorage.getItem('chess-trainer:puzzles')")
    r.check(kept is not None and pg.locator('.confirm-dialog').count() == 0, 'clear device: Cancel keeps everything')
    pg.locator('.clear-device-row button').click(); pg.wait_for_selector('.confirm-dialog')
    with pg.expect_navigation(timeout=15000):
        pg.locator('.confirm-dialog button.danger').click()
    pg.wait_for_selector('.tabs', timeout=30000); time.sleep(1)
    st = pg.evaluate("""async () => ({
      keys: Object.keys(localStorage).filter(k => k.startsWith('chess-trainer:')),
      other: localStorage.getItem('other-site-key'), session: Object.keys(sessionStorage).filter(k => k.startsWith('chess-trainer:')),
      caches: (await caches.keys()).filter(n => /^(chesscom|lichess)/.test(n)), lang: document.documentElement.lang })""")
    # (openings-chosen is written again on every page by common.py, for all the checks)
    gone = [k for k in ('puzzles', 'mistakes', 'basics', 'guide-dismissed') if 'chess-trainer:' + k in st['keys']]
    r.check(not gone, 'clear device: the progress and the settings are gone', str(gone))
    r.check('chess-trainer:lang' in st['keys'] and st['lang'] == 'es' and 'chess-trainer:stats-off' in st['keys'], 'clear device: the language and "do not count" stay', str(st['keys']))
    r.check(not st['caches'] and 'chess-trainer:basics-lesson' not in st['session'], 'clear device: the games loaded and the tab state are gone', str(st))
    r.check(st['other'] == 'stays', "clear device: only this app's keys")
    ctx.close()


@section('feedback')
def feedback(b):
    """Feedback (src/feedback.ts): the link in the settings opens the window; nothing goes while it is empty; a send has the
    text, the vote and where, with the language, device and date, and no id of any kind (even signed in it would not); one a
    minute; offline it waits on the device and goes the next time; and with no project (a local build) there is no link."""
    import json as _json
    def open_ctx(qa=True, fail=False):
        sent = []
        ctx = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900})
        ctx.add_init_script("localStorage.setItem('chess-trainer:guide-dismissed', 'true')" + ("; localStorage.setItem('chess-trainer:stats-qa', '\"demo-chess\"')" if qa else ''))
        def handle(route):
            if '/documents/feedback' in route.request.url: sent.append(route.request.post_data or '')
            if fail and '/documents/feedback' in route.request.url: return route.abort()
            route.fulfill(status=200, body='{"name": "projects/demo-chess/databases/(default)/documents/feedback/x"}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})
        ctx.route('https://firestore.googleapis.com/**', handle)
        # App Check (on in a build with its site key): reCAPTCHA blocked, as by an ad blocker, so a send goes at once
        # without its token; with it, a send waits for Google's answer, longer than these checks wait
        ctx.route('https://www.google.com/recaptcha/**', lambda route: route.abort())
        pg = ctx.new_page()
        if not fail: r.watch(pg, 'feedback')  # offline on purpose: the browser logs the request that failed
        pg.goto(a.url); pg.wait_for_selector('.learn-header', timeout=60000)
        return ctx, pg, sent
    def settings_feedback(pg):
        pg.click('.tabs .account-tab'); pg.wait_for_selector('.account-panel')
        pg.click('.feedback-row .chip'); pg.wait_for_selector('.feedback-sheet', timeout=10000)
    ctx, pg, sent = open_ctx()
    settings_feedback(pg)
    r.check(pg.locator('.account-panel').count() == 0, 'feedback: the settings close, the window opens')
    send = pg.locator('.feedback-sheet button.primary')
    r.check(send.is_disabled(), 'feedback: nothing to send while it is empty')
    pg.click('.feedback-vote button >> nth=1')
    pg.fill('.feedback-sheet textarea', 'The rook lesson was unclear')
    # with the keyboard: Tab reaches the box, and Send after it (the box was missing from the dialog's list, so Tab went
    # around past it, and from it back to Close)
    here = "(document.activeElement.closest('.feedback-sheet') && (document.activeElement.matches('textarea') ? 'box' : document.activeElement.matches('.primary') ? 'send' : 'other')) || 'outside'"
    pg.locator('.feedback-sheet .icon-btn').focus(); path = []
    for _ in range(5): pg.keyboard.press('Tab'); path.append(pg.evaluate(here))
    pg.keyboard.press('Shift+Tab'); path.append(pg.evaluate(here))
    r.check(path == ['other', 'other', 'box', 'send', 'other', 'send'], 'feedback: Tab goes on to the box, then to Send, and around; Shift+Tab back', str(path))
    send.click()
    # the page asked first: the route's handler runs only while Playwright is called (the send leaves after App Check)
    r.check(wait_until(lambda: pg.locator('.feedback-thanks').count() == 1 and len(sent) == 1, 10), 'feedback: sent, and thanked', str(len(sent)))
    body = _json.loads(sent[0]) if sent else {'fields': {}}
    f = {k: list(v.values())[0] for k, v in body['fields'].items()}
    r.check(f.get('text') == 'The rook lesson was unclear' and f.get('vote') == 'down' and f.get('where') == 'settings' and f.get('lang') == 'en'
            and f.get('device') == 'desktop' and re.fullmatch(r'\d{4}-\d{2}-\d{2}', f.get('day', '')) and 'expireAt' in f, 'feedback: the text, the vote and where, with its context', str(f))
    r.check(set(f) <= {'text', 'vote', 'where', 'lang', 'device', 'version', 'day', 'errors', 'expireAt'} and 'errors' not in f, 'feedback: no id, no other field, and no errors unless ticked', str(sorted(f)))
    pg.click('.feedback-sheet button.primary')  # close
    settings_feedback(pg)
    pg.fill('.feedback-sheet textarea', 'again')
    pg.click('.feedback-sheet button.primary'); time.sleep(0.5)
    r.check(len(sent) == 1 and 'a minute' in text(pg, '.feedback-sheet'), 'feedback: one a minute from a device', str(len(sent)))
    ctx.close()
    # offline: it waits on the device, and goes the next time the app is up
    ctx, pg, sent = open_ctx(fail=True)
    settings_feedback(pg)
    pg.fill('.feedback-sheet textarea', 'sent later')
    pg.click('.feedback-sheet button.primary'); wait_until(lambda: 'kept on this device' in text(pg, '.feedback-sheet'), 10)
    queued = pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:feedback-queue') || '[]').length")
    r.check(queued == 1 and 'kept on this device' in text(pg, '.feedback-sheet'), 'feedback: offline, it waits on the device, and says so', str(queued))
    ctx.unroute('https://firestore.googleapis.com/**')
    later = []
    ctx.route('https://firestore.googleapis.com/**', lambda route: (later.append(route.request.url), route.fulfill(status=200, body='{}', headers={'content-type': 'application/json', 'access-control-allow-origin': '*'})))
    pg.reload(); pg.wait_for_selector('.learn-header', timeout=60000)
    for _ in range(60):
        if any('/documents/feedback' in u for u in later): break
        pg.wait_for_timeout(250)
    r.check(any('/documents/feedback' in u for u in later) and pg.evaluate("JSON.parse(localStorage.getItem('chess-trainer:feedback-queue') || '[]').length") == 0, 'feedback: and goes once the app is up again')
    ctx.close()
    # a local build (no project): no link
    ctx, pg, sent = open_ctx(qa=False)
    pg.click('.tabs .account-tab'); pg.wait_for_selector('.account-panel')
    r.check(pg.locator('.feedback-row').count() == 0, 'feedback: no link where it cannot be sent')
    ctx.close()


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx, pg = open_page(b, 'desktop-en', 'en-US', 1280, 900)
    if not a.only: tour(pg, 'desktop-en')
    learn(pg); testhint(pg); mistakes(pg); puzzles(pg); review(pg)  # mistakes first: the puzzle section adds its own
    ctx.close()
    explore(b)
    install(b); privacy(b); account(b); refresh(b); share(b); newversion(b); backup(b); stale(b); calls(b); swipe(b); translated(b); lichess(b); empty(b); fits(b); firstload(b); mygames(b); a11y(b); stats(b); feedback(b); cleardevice(b); layout(b); importcard(b); rows(b); goal(b); damaged(b); phone(b); touch(b); errors(b); languages(b); fonts(b); offline(b)
    b.close()
r.done()
