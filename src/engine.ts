// Thin wrapper around a Stockfish Web Worker speaking UCI.
// Two instances are used by the app: a weakened "opponent" and a full-strength "coach".

export type Analysis = {
  bestMove: string; // UCI, e.g. "e2e4"
  cp: number | null; // centipawns from side-to-move perspective
  mate: number | null; // mate in N from side-to-move perspective
  pv: string[]; // principal variation in UCI, starting with bestMove
  lines?: Line[]; // with analyze(…, lines > 1): the best lines, best first (lines[0] is the same as the fields above)
};

/** One line of a search with several (MultiPV): its first move, score (side to move) and moves, in UCI. */
export type Line = { uci: string; cp: number | null; mate: number | null; pv: string[] };

/**
 * The result of a search from the engine's output: the last full score of every line ("multipv N", 1 without it),
 * skipping bound scores (a search cut short), and the move of "bestmove". Pure, so scripts/ test it.
 */
export function readInfo(out: string[]): { bestMove: string; lines: Line[] } {
  const lines: Line[] = [];
  let bestMove = '';
  for (const l of out) {
    if (l.startsWith('bestmove')) bestMove = l.split(' ')[1] ?? '';
    if (!l.startsWith('info') || !l.includes(' score ') || l.includes('lowerbound') || l.includes('upperbound')) continue;
    const m = l.match(/score (cp|mate) (-?\d+)/);
    const p = l.match(/ pv (.+)$/);
    if (!m) continue;
    const n = Number(l.match(/ multipv (\d+)/)?.[1] ?? 1);
    const pv = p ? p[1].trim().split(/\s+/) : []; // none when the side to move is mated ("score mate 0")
    lines[n - 1] = { uci: pv[0] ?? '', cp: m[1] === 'cp' ? Number(m[2]) : null, mate: m[1] === 'mate' ? Number(m[2]) : null, pv };
  }
  return { bestMove, lines: lines.filter(Boolean) };
}

/** Fired on window when an engine could not start (detail: false), and if it starts after all (true). */
export const ENGINE_STATUS = 'chess-trainer:engine-status';
/** A worker that has not answered by now may be stuck: another one is started beside it (the first may just be downloading). */
const SECOND_TRY = 8_000;
const START_TIMEOUT = 25_000;

const announce = (ok: boolean) => window.dispatchEvent(new CustomEvent(ENGINE_STATUS, { detail: ok }));

export class Engine {
  private worker: Worker | null = null; // the one that answered first
  private starting: Worker[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private listener: ((line: string) => void) | null = null;
  /** Settles once the engine has started (cancel() does not touch it). Everything else waits for it. */
  readonly ready: Promise<void>;
  /** Settles if the engine could not start: a caller that must not wait forever (an answer to judge) gives up then. */
  readonly gaveUp: Promise<void>;
  private round = 0; // cancel() starts a new one: searches of an older round are dropped
  private searching = false;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor() {
    let giveUp = () => {};
    this.gaveUp = new Promise<void>((r) => (giveUp = r));
    const fail = () => {
      announce(false);
      giveUp();
    };
    this.ready = new Promise<void>((resolve) => {
      let failed = 0;
      const start = () => {
        if (this.worker) return;
        // the address is resolved here, not at module load, so pure helpers in this file also run under Node (scripts/)
        const w = new Worker(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`);
        this.starting.push(w);
        w.onerror = (e) => {
          failed++;
          if (this.worker) return;
          // not started (its file did not come, or a page came instead: a Wi-Fi that wants a sign-in): the screen says
          // the engine did not load; not a bug for the device's error log, where it went as "Unexpected token '<'"
          e.preventDefault();
          if (this.starting.length < 2) start();
          else if (failed === this.starting.length) fail();
        };
        w.onmessage = (e: MessageEvent) => {
          const line = typeof e.data === 'string' ? e.data : String(e.data);
          if (this.worker === w) this.listener?.(line);
          else if (!this.worker && line === 'uciok') {
            this.worker = w;
            this.starting.filter((x) => x !== w).forEach((x) => x.terminate());
            this.timers.forEach(clearTimeout);
            announce(true);
            resolve();
          }
        };
        w.postMessage('uci');
      };
      this.timers = [
        setTimeout(() => this.starting.length < 2 && start(), SECOND_TRY),
        setTimeout(fail, START_TIMEOUT), // e.g. the .wasm file did not arrive
      ];
      start();
    });
  }

  /** Send commands and resolve once `done(line)` returns true. Commands are serialized. */
  private exec(cmds: string[], done: (line: string) => boolean, onLine?: (l: string) => void, dropped?: () => boolean) {
    const run = () =>
      new Promise<void>((resolve) => {
        if (dropped?.()) return resolve();
        this.searching = !!dropped;
        this.listener = (line) => {
          onLine?.(line);
          if (done(line)) {
            this.listener = null;
            this.searching = false;
            resolve();
          }
        };
        cmds.forEach((c) => this.worker?.postMessage(c));
      });
    const p = this.queue.then(run, run);
    this.queue = p;
    return p;
  }

  async setOption(name: string, value: string | number) {
    await this.ready;
    await this.exec([`setoption name ${name} value ${value}`, 'isready'], (l) => l === 'readyok');
  }

  async newGame() {
    await this.ready;
    await this.exec(['ucinewgame', 'isready'], (l) => l === 'readyok');
  }

  /**
   * Forget the searches asked for so far: the one running stops now, those waiting are skipped (their promises
   * never settle). For callers that have moved on, e.g. after "take back": the next search starts at once.
   */
  cancel() {
    this.round++;
    if (this.searching) this.worker?.postMessage('stop');
  }

  /** Search a position. `go` is e.g. "movetime 700" or "depth 14"; `lines` > 1 also returns the next best lines. */
  async analyze(fen: string, go = 'movetime 700', lines = 1): Promise<Analysis> {
    const round = this.round;
    await this.ready;
    const out: string[] = [];
    // sent with every search (cheap): a search skipped by cancel() never sends its commands, so no state to track
    const cmds = [`setoption name MultiPV value ${lines}`, `position fen ${fen}`, `go ${go}`];
    await this.exec(cmds, (l) => l.startsWith('bestmove'), (l) => out.push(l), () => round !== this.round);
    if (round !== this.round) return new Promise(() => {});
    const { bestMove, lines: found } = readInfo(out);
    const top = found[0];
    // the last full line normally starts with bestmove's move; if not, keep just the move itself
    const pv = top && top.pv[0] === bestMove ? top.pv : bestMove ? [bestMove] : [];
    return { bestMove, cp: top?.cp ?? null, mate: top?.mate ?? null, pv, ...(lines > 1 ? { lines: found } : {}) };
  }

  terminate() {
    this.timers.forEach(clearTimeout);
    this.starting.forEach((w) => w.terminate());
  }
}

/**
 * Win% a move loses to count as an inaccuracy / mistake / blunder: close to what Chess.com marks (compared move by
 * move, see PLAN.md). The one place for the whole app: the trainer's words, "My review" and the game review.
 */
export const DROP = { inaccuracy: 6, mistake: 12, blunder: 20 } as const;

/** Win% a move of a game loses to be added to "My mistakes" in bulk: only the big ones, or the practice would be endless. */
export const DRILL_DROP = 20;

/** Lichess win% model: 0..100 for the side whose perspective the score is in. */
export function winPercent(a: Pick<Analysis, 'cp' | 'mate'>): number {
  if (a.mate !== null) return a.mate > 0 ? 100 : 0; // mate 0 = side to move is mated
  const cp = Math.max(-1000, Math.min(1000, a.cp ?? 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** Win% for White, from an analysis whose score is from the side-to-move's perspective in `fen`. */
export function whiteWinPercent(a: Pick<Analysis, 'cp' | 'mate'>, fen: string): number {
  const w = winPercent(a);
  return fen.split(' ')[1] === 'w' ? w : 100 - w;
}
