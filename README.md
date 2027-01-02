# Chess Trainer

Learn a chess opening repertoire step by step, train it against Stockfish until you know it by heart, solve puzzles at your level, and review your own Chess.com or Lichess games — in the browser, on your phone, even offline. Free, open source (GPL-3.0), no account needed, no ads.

English, Hebrew and Spanish (a link can choose one: `/?lang=he`). Every board also works with a screen reader and the keyboard alone (Tab to the board, arrows, Enter).

**Live:** https://chess.shlomi.dev

<p>
  <img src="docs/screenshots/learn.png" alt="Learn page: a London System line step by step, with the idea of every move" width="62%">
  <img src="docs/screenshots/train-phone.png" alt="Training on a phone: the line you are in and why the move is played" width="18%">
  <img src="docs/screenshots/puzzle-phone.png" alt="A puzzle on a phone" width="18%">
</p>

## Features

- **Learn** — on the first visit choose the openings you play (or let the app recommend three for a beginner). Every line of the repertoire on a board, move by move, with the idea of the line and a one-sentence reason for each of your moves. "Test me" quizzes you on the line; a line you passed comes back to be refreshed after 3 days, then 7, 14, 30 and 60 (spaced repetition); per-line success rate and the move you miss most. A "Today" card says what to do next (positions to review, lines to refresh, puzzles, the next line). "Share this line" makes a link that opens the same line for a friend. Import your own lines from PGN — each is checked against the repertoire and added as a branch — and export an opening (or all of them) as PGN, one tree with its explanations as comments, for Lichess Study, ChessBase or Chessable. Hide the openings you don’t play (the opening list → ⚙) — nothing is deleted.
- **Basics** (Learn → 🌱) — learning chess from zero, in short lessons: the board, each piece, capturing and protecting, check, checkmate, stalemate, castling, mate with two rooks, en passant — 16 lessons (and a bonus one, mate with the queen), about 100 exercises (collect stars, find the move, answer a question, tap the squares) and mini-games (rook against pawns, a pawn war, a small battle), ending in a whole game against a friendly beginner bot (Stockfish at a fixed depth, with the mistakes players of 200–1000 make; it moves up and down a level with your results). Then 12 lessons of "Getting better" (is it safe, piece values, opening principles, double attacks, forks, pins, skewers, discovered attacks, back-rank mates, defending, saving a draw, simple endings) with puzzles of several moves where the opponent answers, and a daily mixed practice. After a game against the bot, its costliest moves come back as "find it yourself" (any move as good as the best counts), each linked to the lesson that teaches it and saved in My mistakes, and one good move is praised. A 🔊 button reads the exercise aloud where the device has a voice in the app's language. A first visit asks whether you already play: beginners start the first lesson, those who know the rules take a six-position placement test. A wrong move is answered on the board, then one sentence says why ("your rook on a2 can be taken: the pawn on b3 attacks it"); the reasons come from the position itself (a static exchange evaluation and checks for forks, pins, skewers and mates, checked against the puzzle database), not from a language model. Stars, hints, "already know this?" (three right answers skip a lesson), exercises missed twice come back in My mistakes, progress syncs, and the board can be read with a screen reader (P: the pieces, S: the stars, G: the goal, Shift+row or column).
- **Play** — train the repertoire against the computer. Leave the line and the game stops, shows the right move and why, and lets you **try again** or **continue**. After the book, a full-strength coach keeps correcting you up to move 15 and remembers the best moves, so the line grows from your own games. In the book the opponent answers like players at your level do (from the Lichess games database, by rating), and the line's card says how often; with "opponent like real players", now and then it plays a common move your repertoire does not cover, and one tap adds the engine's answer as a branch. Or play a regular game at any level.
- **Repertoire** — 31 openings, 418 lines, almost all of them 11 of your moves deep. **As White** (12 openings, 175 lines): London System, 1.e4 with the Italian (through the Bishop’s Opening) and lines against every other reply, Ruy Lopez, Scotch, King’s Gambit, Vienna, Open Sicilian, English, Colle, Queen’s Gambit, Catalan, Trompowsky. **As Black against 1.e4** (10, 134 lines): 1...e5, Alekhine, Petrov, Scandinavian, French, Pirc, Modern, Caro-Kann, the Sicilian with ...e6, Najdorf. **Against 1.d4** (8, 96 lines): King’s Indian, Nimzo- and Queen’s Indian, Grünfeld, Queen’s Gambit Declined, Benko, Dutch, Slav, Queen’s Gambit Accepted. **Against other first moves** (1, 13 lines): 1.c4 and 1.Nf3. Every user move was checked with Stockfish; where the opening itself costs some win chance (the King’s Gambit, the Scandinavian, the Alekhine…), its note says so.
- **Practice** — 10,838 puzzles from the Lichess puzzle database with a personal rating, and four ways to pick them:
  - *for my level*;
  - *from my openings* — at least 100 from each repertoire, only from the openings you play;
  - *a theme* — 13 themes in four groups (tactics, mates, endgames, defense), at least 70 of each at every level, with your success in each and your weakest one offered;
  - *rush* — three minutes, three mistakes, each solve a little harder, with your best score (the missed ones can go to My mistakes).

  A hint counts as half a point, and there is a daily goal with a streak. **My mistakes** brings back every position you got wrong with spaced repetition (Leitner).
- **My review** — enter a Chess.com username (up to your latest 5,000 games, reloaded automatically next time) or a Lichess one (your latest 500 games the first time, about half a minute at Lichess's pace; they are kept in the browser, and later loads add only the new games). You get:
  - the three most useful things to improve;
  - results by color / time control / opening, how you lose, and a rating chart;
  - your accuracy month by month (from games reviewed on Chess.com or analyzed on Lichess, and here);
  - an optional Stockfish pass over recent games (its big mistakes become drills);
  - **where your games leave your lines**: add Stockfish's answer to an opponent's unexpected move as a new branch of your repertoire, or practice the spots where you left the line yourself.
- **Game review** — pick any recent game (or "Review my last game") and go through it move by move. You get:
  - every move labeled (book, best, good, inaccuracy, mistake, blunder), with the better move as a green arrow and the engine's line;
  - both players' accuracy, and a win-chance graph you can tap;
  - "my next mistake", and where the game left your repertoire;
  - your own line from any move, checked by the engine;
  - one tap to practice a position.

  Stockfish runs on your device, so there is no daily limit; a reviewed game opens at once the next time.
- **A steady layout** — the board and the main buttons keep the same place on every screen, on a computer and on a phone; long explanations scroll inside their own box.
- **Installable, offline** — a PWA; after the first visit, learning, training, puzzles and the engine work without internet (the engine and the puzzle file are kept a few seconds after the first visit has loaded, so they do not slow it down).
- **Private** — no sign-in needed, and nothing about you is sent anywhere:
  - Vercel Web Analytics gives anonymous page counts, with no cookies.
  - The app counts anonymously what is done in it (`src/stats.ts`). It sends only "add one to this counter today", to its own Firebase project: no id, no cookie, and nothing that ties two of them to one device. Coming back in the week after a first visit is known on the device itself.
  - The counting is off with a switch in the settings, and whenever the browser asks not to be tracked (GPC / Do Not Track).

  The privacy page is in the account panel and at `/privacy`.
- **Optional Google sign-in** — syncs all progress between devices (Firebase Auth + Firestore). "Delete my cloud data" in the account panel deletes the cloud copy and the sign-in; progress on the device stays.

## Run it

Requires Node.js 24.

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build: `npm run build`, then `npm run preview`.

### Checks

```bash
npm run check   # lint + build + all the checks below
npm test        # just the checks:
                #   scripts/check-i18n.ts         every text of the interface is translated
                #   scripts/check-lines.ts        every repertoire line is legal and fully translated, and reads back from its PGN export
                #   scripts/check-review.ts       review logic (Chess.com and Lichess) and the move-by-move game review
                #   scripts/check-puzzles.ts      every puzzle in public/puzzles-v5.json is legal; every repertoire and theme has puzzles; the first screen's puzzle is in it, as pictured
                #   scripts/check-sync.ts         merge rules for syncing between devices, and the day streak
                #   scripts/check-mistakes.ts     My mistakes: one entry for a position, and what counts as a new mistake or a right move
                #   scripts/check-sending.ts      the counts, the feedback and the sync when the network, App Check or the storage fail
                #   scripts/check-sw.ts           offline: the app that opens has all its files, also after an update cut in the middle
                #   scripts/check-mastery.ts      lines to refresh (spaced repetition of the repertoire)
                #   scripts/check-stats.ts        the anonymous counters, and that firestore.rules matches them
                #   scripts/check-human-moves.ts  the opponent's choice by rating, and the data file if present
                #   scripts/check-basics.ts       every Basics exercise: legal, solvable in its budget, its answers and mini-games
                #   scripts/check-explain.ts      the facts behind the "why" sentences (by hand, mirrored, and against the puzzles)
                #   scripts/check-reasons.ts      why a mistake of a reviewed game was one: the sentence, and when there is none
                #   scripts/check-moments.ts      after a game against the bot: its moments, their lessons, the move praised
                #   scripts/check-bot.ts          the beginner bot's choices and levels
                #   scripts/check-pages.ts        the built pages about openings: addresses, links, pictures, sitemap, no script (after a build)
```

The same checks run on every push and pull request (GitHub Actions), and Vercel runs `npm run check` as its build, so a failing check is never deployed.

The browser checks — every line played through the real interface, every screen on a computer and a phone, in every language and offline — are Python + Playwright scripts in [`scripts/qa/`](scripts/qa/README.md). They are slower and run by hand before a release.

### Google sign-in on your own deployment (optional)

Without configuration the app works fully, with progress kept in the browser. To enable sign-in and sync:

1. Create a Firebase project with Google sign-in and Firestore, and publish [`firestore.rules`](firestore.rules) — step by step in [`docs/google-login-setup.md`](docs/google-login-setup.md).
2. Copy [`.env.example`](.env.example) to `.env.local` (and set the same variables in your host).
3. In [`vercel.json`](vercel.json), point the `/__/auth` rewrite at **your** project (`<project-id>.firebaseapp.com`).

The anonymous counters use the same Firestore project, and only on a Vercel build (`VITE_ON_VERCEL`); a local build sends nothing. `node --experimental-strip-types scripts/stats-report.ts` prints them for the owner (an admin token, see the script). Feedback sent from the app ("Tell us": a vote, a short text and where it was written, no id) goes there too, into `feedback/`, which nobody can read from outside; `scripts/feedback-report.ts` prints it the same way.

### Data files

| File | Built by | Notes |
|---|---|---|
| `public/puzzles-v5.json` | `scripts/build-puzzles.py` | A selection from the Lichess puzzle database (CC0) |
| `public/human-moves-v1.json` | `scripts/build-human-moves.ts` | How often players of each rating play each move in the repertoire's positions, from the Lichess opening explorer (games under CC0). Needs a Lichess token in `LICHESS_TOKEN`, which stays on the machine that runs it. Without the file the opponent picks among the book's moves alike |

A new version of a data file gets a new name (`-v6`, `-v2`): the service worker caches files by name, so the same name would never reach existing users.

## Project structure

| Path | What it is |
|---|---|
| `src/App.tsx`, `src/App.css` | Tab shell and the shared layout (the board and the button rows keep their place on every screen) |
| `src/Learn.tsx`, `src/LearnSheets.tsx`, `src/OpeningPicker.tsx` | Learn page, the line and opening pickers, the first visit's "which openings do you play" |
| `src/mastery.ts`, `src/lineStats.ts`, `src/hiddenReps.ts`, `src/sharedLine.ts` | "Test me" progress and lines to refresh, per-line stats, hidden openings, shared line links |
| `src/repertoire.ts`, `src/openingGroups.ts` | The opening lines (SAN), ideas and notes; how the openings are grouped and ordered |
| `src/Trainer.tsx`, `src/learned.ts`, `src/savedGame.ts` | Training / regular game: book phase, coach, corrections, the moves learned after the book, a game that survives a reload |
| `src/humanMoves.ts`, `src/humanMovesCore.ts` | The opponent's replies in the book, by how often players of your rating play them |
| `src/Practice.tsx`, `src/Puzzles.tsx`, `src/puzzleData.ts`, `src/daily.ts` | Puzzles: rating, themes, rush, daily goal |
| `src/Drill.tsx`, `src/mistakes.ts` | "My mistakes" spaced repetition |
| `src/basics/` | Basics: the lessons (`lessons.ts`) and their puzzles (`puzzles.ts`, from `scripts/pick-basics-puzzles.ts`), the rules of the exercises (`rules.ts`, `judge.ts`), the mixed practice (`mix.ts`), the opening principles (`opening.ts`), the facts and their sentences (`see.ts`, `facts.ts`, `engineFacts.ts`, `explain.ts`), the beginner bot (`bot.ts`, `botLevel.ts`, `BotGame.tsx`) and what comes after a game with it (`moments.ts`, `praise.ts`), the lesson player and the map |
| `src/Review.tsx`, `src/reviewStats.ts`, `src/chesscom.ts`, `src/lichess.ts`, `src/analysisCache.ts` | Review of your Chess.com or Lichess games |
| `src/GameReview.tsx`, `src/gameAnalysis.ts`, `src/useExplore.ts` | Reviewing one game move by move, and your own line from any move |
| `src/Branches.tsx`, `src/deviations.ts`, `src/customLines.ts` | Where games leave the repertoire; branches added from your games |
| `src/engine.ts`, `src/EvalBar.tsx` | Stockfish Web Worker wrapper, the Lichess win% formula, what counts as an inaccuracy / mistake / blunder; the win-chance bar |
| `src/BoardA11y.tsx`, `src/useClickToMove.ts` | The board for screen readers and the keyboard; tap-to-move |
| `src/nav.ts`, `src/useFitBoard.ts`, `src/useSidePanel.ts` | The Back button; the board's size; the side panel's scrolling |
| `src/cloud.ts`, `src/firebase.ts`, `src/syncMerge.ts`, `src/Account.tsx` | Optional sign-in and sync |
| `src/stats.ts`, `src/statsCore.ts`, `firestore.rules`, `scripts/stats-rules.ts` | The anonymous counters; the rules are made from the counters' list (`stats-rules.ts --write`) |
| `src/Privacy.tsx` | The privacy page |
| `src/i18n.ts`, `src/lang/` | The languages, without a library: `tr('English')` in place, and a dictionary per language. Hebrew: the interface and the opening explanations; Spanish: the interface (the explanations show in English) |
| `src/install.ts`, `src/InstallCard.tsx` | Installing the app: when it can be, and the suggestion in Learn and in the account panel |
| `index.html`, `scripts/make-og-image.py` | The link preview of social networks (static tags, and `public/og-image.png`, made from the running app) |
| `pages/he/`, `scripts/build-pages.ts`, `scripts/make-page-images.py` | The pages about openings at `/openings`, in Hebrew, for who searches for one: a small Markdown file each, made into plain HTML with no script by `npm run build`; every move in them is played, and an illegal one fails the build. `src/articles.ts`: which opening of the app links to which page |
| `public/engine/` | Stockfish 19 lite (WASM) |
| `public/sw.js` | Offline cache |
| `scripts/check-*.ts` | The checks of `npm test` |
| `scripts/qa/` | Browser checks (Playwright) |

The roadmap and the history of what was built are in [`PLAN.md`](PLAN.md); the review of the opening explanations is in [`docs/content-review.md`](docs/content-review.md).

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

Copyright © 2026 Shlomi Nugarker.

Chess Trainer is free software: you can redistribute it and/or modify it under the terms of the **GNU General Public License v3.0 or later** — see [LICENSE](LICENSE). It bundles the Stockfish engine (GPL-3.0) and uses other open-source software and data listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Credits

[Stockfish](https://stockfishchess.org) and [Stockfish.js](https://github.com/nmrugg/stockfish.js) · [chess.js](https://github.com/jhlywa/chess.js) · [react-chessboard](https://github.com/Clariity/react-chessboard) · puzzles from the [Lichess puzzle database](https://database.lichess.org/#puzzles) (CC0) · how players answer, from the [Lichess opening explorer](https://github.com/lichess-org/lila-openingexplorer) (Lichess games, CC0) · game data from the [Chess.com published-data API](https://www.chess.com/news/view/published-data-api) and the [Lichess API](https://lichess.org/api).
