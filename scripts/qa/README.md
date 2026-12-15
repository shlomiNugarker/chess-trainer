# Browser QA

End-to-end checks that drive the real app in Chromium with [Playwright for Python](https://playwright.dev/python/). They are slower than the `check-*` scripts and are not run in CI; run them before a release or after a larger change.

## Setup (once)

```bash
pip install playwright
python -m playwright install chromium
```

## Run

Build, start the preview server, then run the scripts (from the repo root):

```bash
npm run build
npx vite preview --port 4173          # in a second terminal
python scripts/qa/learn_lines.py      # "Test me" on every line of every repertoire (~15 min)
python scripts/qa/play.py             # Play: training in every repertoire, leaving the line, a regular game, hints and games that must not leak (~4 min)
python scripts/qa/screens.py          # Learn extras, puzzles (solved to the end), my mistakes, review, account, layout, phone, offline (~6 min)
python scripts/qa/nav.py              # the Back button, reload, promotion and every way a game ends (by you and by the computer), daily goal, keyboard in dialogs, a slow or missing engine (~3 min)
python scripts/qa/basics.py            # Basics (learning from zero): every lesson solved on a computer and a phone, the keyboard and the reading keys, progress, "already know this?", My mistakes, the beginner bot (levels in order, speed on a slow phone), buttons that stay put, the first visit's question (the first star in under 30 s), the placement test on three paths, offline (~12 min)
python scripts/qa/safari.py           # Safari (WebKit) as an iPhone, upright and on its side, he/es: the welcome, a first exercise, the map, the bot, puzzles, settings: all in reach, nothing cut (needs `python -m playwright install webkit`; ~3 min)
python scripts/qa/perf.py             # no freezes: the page’s long tasks after switching tabs, opening a game and back to the games (needs CHESSCOM_USER; ~4 min)
python scripts/qa/engine_lines.py     # the content: every move of every line against Stockfish (~30 min the first time, seconds after; see below)
```

On Windows you can start and stop the preview server from PowerShell:

```powershell
Start-Process cmd -ArgumentList '/c','npx vite preview --port 4173'
Get-NetTCPConnection -LocalPort 4173 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess }
```

### Sync

Signing in, syncing between devices and `firestore.rules` run against the local Firebase emulators (Java and `firebase-tools` needed), never against the real project. The other scripts run on a build without Firebase, so they do not cover it.

```bash
firebase emulators:start --only auth,firestore --project demo-chess     # in a second terminal
export VITE_USE_EMULATORS=1 VITE_FIREBASE_API_KEY=demo VITE_FIREBASE_PROJECT_ID=demo-chess VITE_FIREBASE_APP_ID=demo
npx vite build --outDir dist-emu
npx vite preview --outDir dist-emu --port 4188                          # in a third terminal
python scripts/qa/sync.py --url http://localhost:4188                   # (~3 min; needs internet for Google's sign-in script)
```

The anonymous counters' rules (`stats`, `cohorts`) have a short check of their own against the Firestore emulator:

```bash
firebase emulators:exec --only firestore --project demo-chess "python scripts/qa/rules.py"
```

Each script prints every check, ends with a summary, and exits non-zero if a check failed or the page logged an error. Reports (`*.json`) and screenshots (`shots/`) go to `scripts/qa/out/`, which git ignores.

## Options

| Option | Scripts | Meaning |
|---|---|---|
| `--url URL` | all | the app to test (default `http://localhost:4173`; the live site works too, except for `sync`) |
| `--only a,b` | all but `sync` | a subset: repertoire ids (`london,qga`) for `learn_lines`/`play` (`play` also takes `regular`, `states`, `human` and `level`), or sections (`learn,puzzles,mistakes,review,account,layout,phone,touch,lang,offline,stats`…) for `screens` |
| `--chesscom USER` | `screens`, `nav` | the Chess.com account the review loads (real API calls); or the `CHESSCOM_USER` environment variable. Needed by the review sections; an account with games reviewed on Chess.com shows the most. Chess.com turns a headless browser away, so the checks fetch its API from Python and hand the answers to the page (`common.py`). Every answer is kept in `out/chesscom-cache/`, and a day Chess.com refuses the checks (403) is answered from it, with a note in the output |
| `--depth N`, `--limit P`, `--end E`, `--fresh` | `engine_lines` | search depth (16); the most winning chance in % a move may lose to the engine's choice (5); how many pawns a line may end against the user (0.7); ignore the cache |
| `--account-url URL` | `screens` | a build with Firebase configured, for the account panel (default: the live site, since a local build without `.env.local` has no account panel) |

## Notes

- `layout` (in `screens.py`) measures where the board and the first row of buttons are, on a computer, a tablet and a phone (1280×900, 1440×800, 768×1024, 375×812, 375×667): the same place on every screen and after every step that changes the text (a long note, a test, a wrong move, Play's settings, a puzzle). Run it after any change to `App.css` or to a screen's layout.

- `engine_lines.py` checks the content, not the screens: every move the user plays (from the third on) is searched with the app's own Stockfish, in the browser, and compared with the engine's choice; the end of every line too. Results are cached in `out/engine-cache.json` by position, move and depth, so after changing a line only its new positions are searched — run it after every change to `src/repertoire.ts`. A finding at depth 16 deserves a deeper look before a line changes (the engine sometimes prefers another move only until it sees further). Findings checked and kept are listed with their reason in `engine-known.json` and pass; the first list is from `docs/content-review.md` (28 Nov 2026).

- The lines are read from `src/repertoire.ts` on every run (`dump-lines.ts`), so new lines are tested without changes here. Puzzles are read from the newest `public/puzzles-vN.json` (`dump-puzzles.ts`): the script recognizes the puzzle on screen by its board and plays the solution — cleanly, after a hint, and after a wrong move — checking the result and the rating change.
- The scripts play by tapping squares (`[data-square]`), the same tap-to-move path phone users take. After starting a test, the board animates back to the start for a moment; the scripts wait for it.
- Not covered: signing in on Google's real pages (check by hand, on a computer and a phone), and analysing every game.
