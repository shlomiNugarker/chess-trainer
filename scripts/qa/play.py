"""QA: the Play screen (English, desktop) — opening training in every repertoire (the book, then the coach),
leaving the line, a regular game (hint, take back, new game), and state that must not leak between
positions and screens (`states`), the computer's level (`level`).

    python scripts/qa/play.py [--url URL] [--only sicilian,qga]
"""
import json, re, time
from playwright.sync_api import sync_playwright
from common import Report, args, lines, manage_openings, play_setting, wait_until

a = args('Play screen QA')
r = Report('play')
data = lines()
START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'

PLACEMENT_JS = """() => {
  const rows = [];
  for (let r = 8; r >= 1; r--) {
    let row = '', empty = 0;
    for (const f of 'abcdefgh') {
      const p = document.querySelector(`.trainer [data-square="${f}${r}"] [data-piece]`)?.getAttribute('data-piece');
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p[0] === 'w' ? p[1].toUpperCase() : p[1].toLowerCase();
    }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}"""
OWN_JS = """(c) => [...document.querySelectorAll('.trainer [data-square] [data-piece]')]
  .filter(e => e.getAttribute('data-piece')[0] === c).map(e => e.closest('[data-square]').getAttribute('data-square'))"""
TARGETS_JS = """() => [...document.querySelectorAll('.trainer [data-square]')]
  .filter(e => e.outerHTML.includes('radial-gradient')).map(e => e.getAttribute('data-square'))"""


def status(pg): return pg.locator('.trainer .status-text').inner_text().strip()
def placement(pg): return pg.evaluate(PLACEMENT_JS)
def feedback(pg): return pg.locator('.trainer .card.feedback').count() > 0


def settle(pg, after_user, timeout=40):
    """Wait until the app is done with the user's move: the opponent replied, or it stopped / the game ended."""
    t = time.time()
    while time.time() - t < timeout:
        s = status(pg)
        if 'Stopped' in s or 'Game over' in s: return s
        if 'Your move' in s and placement(pg) != after_user: return s
        time.sleep(0.25)
    return 'TIMEOUT(' + status(pg) + ')'


def move(pg, u):
    before = placement(pg)
    pg.click(f'.trainer [data-square="{u[:2]}"]'); pg.click(f'.trainer [data-square="{u[2:4]}"]')
    wait_until(lambda: placement(pg) != before, 5, 0.1)
    after = placement(pg)
    return 'NOT PLAYED' if after == before else settle(pg, after)


def any_legal(pg, color):
    """Plays the first legal move found (using the tap-to-move target dots)."""
    for sq in pg.evaluate(OWN_JS, color):
        pg.click(f'.trainer [data-square="{sq}"]')
        t = pg.evaluate(TARGETS_JS)
        pg.click(f'.trainer [data-square="{sq}"]')  # deselect
        if t: return sq + t[0], move(pg, sq + t[0])
    return None, 'no legal move'


def first_turn(pg, color):
    """After a new game: the user's first turn (as Black, once the engine has moved)."""
    return wait_until(lambda: 'Your move' in status(pg) and (placement(pg) == START) == (color == 'w'), 40)


def settings(pg, mode=None, rep=None, color=None):
    if pg.locator('.settings-toggle').is_visible(): pg.click('.settings-toggle')  # phone: a bottom sheet
    if mode: play_setting(pg, 0, mode)
    if rep: play_setting(pg, 1, rep)
    if color: play_setting(pg, 1, color)
    if pg.locator('.sheet-done').is_visible(): pg.click('.sheet-done')


with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(locale='en-US', viewport={'width': 1280, 'height': 900})
    r.watch(pg, 'play')
    pg.goto(a.url)
    pg.wait_for_selector('.tabs', timeout=60000)
    pg.click('.tabs .tab:has-text("Play")')
    pg.wait_for_selector('.trainer .status-text')

    for rep in data:
        if a.only and rep['id'] not in a.only: continue
        c, rid = rep['color'], rep['id']
        try:
            settings(pg, mode='train', rep=rid)
            if not r.check(first_turn(pg, c), f'{rid}: first turn'): continue
            plies, s = 0, 'Your move'
            while plies < 40 and 'Your move' in s and not feedback(pg):
                u = rep['book'].get(placement(pg))
                if not u: break
                s = move(pg, u); plies += 1
            r.check('Your move' in s and not feedback(pg) and plies >= 4, f'{rid}: book moves accepted', f'({plies} moves, status {s})')
            # after the book: some legal move; the coach must answer (go on, warn, or stop to correct)
            mv, s = any_legal(pg, c)
            r.check(any(x in s for x in ['Your move', 'Stopped', 'Game over']), f'{rid}: coach answered {mv}', f'-> {s}')
            for label in ['Go back and play', 'Try again']:
                btn = pg.locator(f'.trainer button:has-text("{label}")')
                if btn.count():
                    btn.first.click(); time.sleep(0.8)
                    r.check('Your move' in status(pg) and not feedback(pg), f'{rid}: "{label}" restores the position')
                    break
        except Exception as e:
            r.check(False, f'{rid}: training', str(e).splitlines()[0][:200]); r.shot(pg, f'play-{rid}')

    if not a.only or 'sicilian' in a.only:
        try:  # leaving the line on purpose: 1.e4 a6 in the Sicilian
            settings(pg, mode='train', rep='sicilian'); first_turn(pg, 'b')
            s = move(pg, 'a7a6')
            txt = pg.locator('.trainer .card.feedback').inner_text() if feedback(pg) else ''
            r.check('You left the line' in txt and 'c5' in txt, 'leaving the line is caught', f'({s})')
            # the card on screen follows a change of language (it was kept in the language it was made in)
            lang = lambda l: (pg.click('.account-tab'), pg.click(f'.account-panel .chip[lang={l}]'), pg.keyboard.press('Escape'), time.sleep(0.5))
            lang('es'); es = pg.locator('.trainer .card.feedback').inner_text(); lang('en')
            r.check('You left the line' not in es and 'c5' in es and 'You left the line' in pg.locator('.trainer .card.feedback').inner_text(),
                    'the correction on screen changes with the language', es[:80])
            pg.click('.trainer button:has-text("Try again")'); time.sleep(0.8)
            r.check('Your move' in status(pg) and not feedback(pg), '"Try again" takes the move back')
            move(pg, 'a7a6')
            pg.click('.trainer button:has-text("Continue anyway")')
            after_a6 = 'rnbqkbnr/1ppppppp/p7/8/4P3/8/PPPP1PPP/RNBQKBNR'
            r.check(wait_until(lambda: 'Your move' in status(pg) and placement(pg).startswith('rnbqkbnr/1ppppppp/p7')
                               and placement(pg) != after_a6, 40),
                    '"Continue anyway" keeps the move and the engine replies')
        except Exception as e:
            r.check(False, 'leaving the line', str(e).splitlines()[0][:200]); r.shot(pg, 'play-deviation')

    if not a.only or 'regular' in a.only:
        try:
            settings(pg, mode='play', color='w')
            r.check(first_turn(pg, 'w'), 'regular game as White starts')
            for _ in range(4):
                mv, s = any_legal(pg, 'w')
                r.check(any(x in s for x in ['Your move', 'Game over']), f'regular: engine answers {mv}', f'-> {s}')
            pg.click('.trainer button:has-text("Hint")'); time.sleep(2)
            r.check(pg.locator('.trainer svg line, .trainer svg path').count() > 0, 'hint draws an arrow')
            before = placement(pg)
            pg.click('.trainer button:has-text("Take back")'); time.sleep(0.8)
            r.check(placement(pg) != before and 'Your move' in status(pg), 'take back')
            under_way = placement(pg)
            # a game under way: "Finish" in place of "New game". It asks; ended, its review opens ("Not finished", not a draw),
            # and Back returns to the game's end, with the way to the review again and a move that can be taken back
            finish = lambda: (pg.click('.trainer .actions button:has-text("Finish")'), pg.wait_for_selector('.finish-game'))
            finish(); r.check(pg.locator('.finish-game .finish-choices button').count() == 3 and placement(pg) == under_way, 'finish: in a game under way, the first tap only asks')
            pg.click('.finish-game button:has-text("Keep playing")'); time.sleep(0.5)
            r.check(pg.locator('.finish-game').count() == 0 and 'Your move' in status(pg) and placement(pg) == under_way, 'finish: "Keep playing" goes on with the game')
            finish(); pg.click('.finish-game button.primary'); pg.wait_for_selector('.game-review', timeout=15000)
            r.check('Not finished' in pg.locator('.game-review-head').inner_text(), 'finish: the review of the game opens, "Not finished"', pg.locator('.game-review-head').inner_text()[:80])
            n = pg.evaluate("JSON.stringify(JSON.parse(localStorage.getItem('chess-trainer:stats-queue') || 'null') || '').includes('game_finished')")
            r.check(not n, 'finish: a game ended by the button is not counted as finished (a mate or a draw)')
            pg.go_back(); wait_until(lambda: pg.locator('.trainer .notice').is_visible(), 5)
            r.check('Game over' in status(pg) and pg.locator('.trainer .notice button:has-text("Review this game")').is_visible() and placement(pg) == under_way, 'finish: Back from the review: the game at its end', status(pg))
            pg.click('.trainer .actions button:has-text("New game")'); r.check(first_turn(pg, 'w'), 'new game after it')
            for _ in range(3): any_legal(pg, 'w')
            finish(); pg.click('.finish-game button:has-text("New game")'); r.check(first_turn(pg, 'w'), 'finish: "New game" starts one')
            settings(pg, mode='play', color='b')
            r.check(first_turn(pg, 'b'), 'regular game as Black: the engine opens')
        except Exception as e:
            r.check(False, 'regular game', str(e).splitlines()[0][:200]); r.shot(pg, 'play-regular')
    if not a.only or 'states' in a.only:
        # what belongs to one position must not stay on another; a slow coach makes the timing certain
        pg2 = b.new_page(locale='en-US', viewport={'width': 1280, 'height': 900})
        r.watch(pg2, 'states')
        pg2.add_init_script("""{ const post = Worker.prototype.postMessage;
          Worker.prototype.postMessage = function (m, ...rest) { return post.call(this, m === 'go movetime 700' ? 'go movetime 3000' : m, ...rest); }; }""")
        pg2.goto(a.url); pg2.wait_for_selector('.tabs', timeout=60000)
        pg2.click('.tabs .tab:has-text("Play")'); pg2.wait_for_selector('.trainer .status-text')
        arrows = lambda: pg2.evaluate("[...document.querySelectorAll('.trainer svg')].filter(s => s.outerHTML.includes('28, 78, 160')).length")  # the hint's blue
        try:
            settings(pg2, mode='play', color='w')
            first_turn(pg2, 'w')
            r.check(arrows() == 0, 'no arrow before asking for a hint', str(arrows()))
            pg2.wait_for_timeout(10000)  # the slow coach finishes the searches of the games before
            pg2.click('.trainer button:has-text("New game")'); first_turn(pg2, 'w')
            pg2.click('.trainer button:has-text("Hint")')
            s = move(pg2, 'a2a3')  # before the coach has answered
            seen = []
            for _ in range(24):
                seen.append(arrows()); pg2.wait_for_timeout(250)
            r.check('Your move' in s and max(seen) == 0, 'a hint that comes after the move is not drawn', f'{s} {max(seen)}')
            pg2.click('.trainer button:has-text("Hint")')
            drawn = False
            for _ in range(40):
                if arrows(): drawn = True; break
                pg2.wait_for_timeout(250)
            r.check(drawn, 'a hint that was waited for is drawn')
            pg2.click('.trainer button:has-text("Take back")'); pg2.wait_for_timeout(1000)
            r.check(arrows() == 0, 'take back removes the hint', str(arrows()))

            # an opening hidden in Learn (the one Play had selected) does not restart a regular game
            move(pg2, 'h2h3'); before = placement(pg2)
            first = json.loads(pg2.evaluate("localStorage.getItem('chess-trainer:repertoire')") or 'null')
            rid = first or data[0]['id']
            pg2.click('.tabs .tab:has-text("Learn")')
            manage_openings(pg2); pg2.locator(f'.manage-row[data-rep="{rid}"] input').click(); pg2.wait_for_timeout(500); pg2.keyboard.press('Escape')
            r.check(len(json.loads(pg2.evaluate("localStorage.getItem('chess-trainer:hidden-repertoires')") or '[]')) == 1, 'an opening is hidden in Learn')
            pg2.click('.tabs .tab:has-text("Play")'); pg2.wait_for_timeout(1000)
            r.check(placement(pg2) == before, 'hiding an opening does not restart a regular game', f'{before} -> {placement(pg2)}')

            # the "To review" count follows changes made elsewhere
            count = lambda: int((re.search(r'Positions to review\s*(\d+)', pg2.locator('.trainer').inner_text()) or [0, 0])[1])  # none yet: not shown
            settings(pg2, mode='train'); pg2.wait_for_timeout(1500)
            was = count()
            pg2.evaluate("""() => { const k = 'chess-trainer:mistakes', l = JSON.parse(localStorage.getItem(k) || '[]');
              l.push({ fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', played: 'a3', correct: 'Bc4', source: 'book', repertoire: 'italian', at: 1, box: 0, due: 1 }); // a position the board can draw (others are left out)
              localStorage.setItem(k, JSON.stringify(l)); window.dispatchEvent(new Event('chess-trainer:mistakes-changed')); }""")
            pg2.wait_for_timeout(300)
            r.check(count() == was + 1, 'the "To review" count follows a mistake saved on another screen', f'{was} -> {count()}')
        except Exception as e:
            r.check(False, 'states', str(e).splitlines()[0][:200]); r.shot(pg2, 'play-states')
    if not a.only or 'level' in a.only:
        # the computer's level is sent to its engine before its first search, whichever way Play is reached: kept ready
        # behind another tab, then opened, it was not, and "Level 3" played at full strength
        SPY = """(() => { window.__engines = []; const post = Worker.prototype.postMessage, stop = Worker.prototype.terminate;
          Worker.prototype.postMessage = function (m) { let e = window.__engines.find((x) => x.w === this); if (!e) window.__engines.push(e = { w: this, said: [] }); e.said.push(String(m)); return post.apply(this, arguments); };
          Worker.prototype.terminate = function () { const e = window.__engines.find((x) => x.w === this); if (e) e.gone = true; return stop.apply(this, arguments); }; })()"""
        # the opponent's engine is the one that searches for 400ms here (Regular game); what it heard of its level before that
        HEARD = """() => window.__engines.filter((e) => e.said.some((s) => s === 'go movetime 400')).map((e) => ({ gone: !!e.gone,
          before: e.said.slice(0, e.said.indexOf('go movetime 400')).filter((s) => s.includes('Skill Level')), all: e.said.filter((s) => s.includes('Skill Level')) }))"""
        def regular(lp):
            settings(lp, mode='play', color='b')
            return wait_until(lambda: any(not e['gone'] for e in lp.evaluate(HEARD)), 40)
        for how in ('straight', 'behind another tab'):
            try:
                ctx3 = b.new_context(locale='en-US', viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, first_visit=True); ctx3.add_init_script(SPY)
                lp = ctx3.new_page(); r.watch(lp, f'level-{how}'); lp.goto(a.url); lp.wait_for_selector('.welcome', timeout=60000)
                if how == 'straight':
                    lp.click('[data-tab=play]'); lp.locator('.play-option').last.click()
                else:
                    lp.click('[data-tab=play]'); lp.wait_for_selector('.play-choice'); lp.click('[data-tab=learn]')
                    lp.locator('.welcome-answer').last.click(); time.sleep(0.6); lp.click('.start-three'); time.sleep(0.5)
                    lp.click('[data-tab=drill]'); wait_until(lambda: lp.locator('.trainer').count() == 1, 10)
                    r.check(lp.locator('.trainer').count() == 1, 'level: Play is kept ready behind Practice', str(lp.locator('.trainer').count()))
                    lp.click('[data-tab=play]')
                lp.wait_for_selector('.trainer .status-text'); started = regular(lp); heard = [e for e in lp.evaluate(HEARD) if not e['gone']]
                r.check(started and len(heard) == 1 and heard[0]['before'][-1:] == ['setoption name Skill Level value 3'], f'level, Play opened {how}: level 3 is sent before the first search', str(heard))
                # changed while another tab is shown later, and after a reload: the new engine hears the new level first
                lp.evaluate("localStorage.setItem('chess-trainer:skill', '7')"); lp.reload(); lp.wait_for_selector('.trainer .status-text', timeout=20000)
                regular(lp); heard = [e for e in lp.evaluate(HEARD) if not e['gone']]
                r.check(len(heard) == 1 and heard[0]['before'][-1:] == ['setoption name Skill Level value 7'], f'level, Play opened {how}: engines started again hear the level kept', str(heard))
                ctx3.close()
            except Exception as e:
                r.check(False, f'level, {how}: crashed', str(e).splitlines()[0][:200])

    if not a.only or 'human' in a.only:
        try:  # the opponent by what players play (fake numbers: after 1.d4 in the London, Nf6 almost always)
            AFTER_D4 = 'rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq -'
            numbers = {'low': [['Nf6', 960], ['d5', 20], ['f5', 20]]}
            ctx2 = b.new_context(locale='en-US', viewport={'width': 1280, 'height': 900}, service_workers='block')  # the numbers change below: no cached copy
            ctx2.route('**/human-moves-v1.json', lambda route: route.fulfill(status=200, content_type='application/json', body=json.dumps({AFTER_D4: numbers})))
            hp = ctx2.new_page(); r.watch(hp, 'human'); hp.goto(a.url); hp.wait_for_selector('.tabs', timeout=60000)
            hp.click('[data-tab=play]'); time.sleep(1); settings(hp, mode='train', rep='london'); first_turn(hp, 'w')
            replies = []
            for _ in range(8):
                move(hp, 'd2d4')
                replies.append(hp.evaluate("[...document.querySelectorAll('.trainer .moves button.move')].map(b => b.textContent)[1] ?? ''"))
                hp.click('.trainer .actions button:has-text("New game")'); first_turn(hp, 'w')
            r.check(replies.count('Nf6') >= 6, 'human: the opponent picks by what players play (Nf6 at 96%)', ' '.join(replies))
            move(hp, 'd2d4')
            share = hp.locator('.trainer .reply-share')
            r.check(share.count() == 0 or 'of games at your level' in share.inner_text(), 'human: the line card says how often the reply is played', share.inner_text() if share.count() else '(not Nf6 this time)')
            # "like real players": a common move outside the book (e6 at 90%), with "Add a branch"
            numbers['low'] = [['e6', 900], ['Nf6', 100]]
            hp.reload(); hp.wait_for_selector('.tabs'); hp.click('[data-tab=play]'); time.sleep(1)
            hp.click('.trainer .settings-toggle'); hp.locator('.more-settings summary').click(); time.sleep(0.3)
            hp.click('.toggle:has-text("Opponent like real players")'); hp.click('.trainer .sheet-done'); time.sleep(0.3)
            seen = False
            for _ in range(4):
                hp.click('.trainer .actions button:has-text("New game")'); first_turn(hp, 'w'); move(hp, 'd2d4')
                if 'not cover' in (hp.locator('.trainer .card.notice').inner_text() if hp.locator('.trainer .card.notice').count() else ''):
                    seen = True; break
            r.check(seen and hp.locator('.trainer .card.notice button:has-text("as a branch")').count() == 1,
                    'human: like real players: a common move outside the book, with "Add … as a branch"')
            if seen:
                hp.click('.trainer .card.notice button:has-text("as a branch")')
                r.check(wait_until(lambda: 'Branch added' in hp.locator('.trainer .card.notice').inner_text(), 60), 'human: the branch is added (Learn has it as a ★ line)')
            ctx2.close()
        except Exception as e:
            r.check(False, 'human: crashed', str(e).splitlines()[0][:200])

    b.close()
r.done()
