// How the opponent picks its move in training, from what players at the user's level play (public/human-moves-vN.json,
// built by scripts/build-human-moves.ts from the Lichess opening explorer). Pure, for scripts/check-human-moves.ts.

/** The data file, in public/. A new build of it gets a new name (v2, v3…): the service worker keeps files by name. */
export const HUMAN_MOVES_FILE = 'human-moves-v1.json';

/** Rating bands of the data: the opponents a player meets online. */
export const BANDS = ['low', 'high'] as const; // up to 1600 / 1600 and up
export type Band = (typeof BANDS)[number];

/** In a position: per band, the moves played (SAN) and how often, in thousandths of the games. */
export type HumanMoves = Record<string, Partial<Record<Band, [string, number][]>>>;

/** A book reply with no data, or rarely played, still comes now and then (it is part of the repertoire to practice). */
export const FLOOR = 0.1;
/** A common move outside the book (in thousandths): with "like real players", it may be played from this often. */
export const WIDE_MIN = 150;
/** A move outside the book weighs this part of its share: "now and then", so most games still go down a line. */
export const OUTSIDE_WEIGHT = 0.25;

/** The band of a rating (an online rating, any site: the bands are wide). */
export const bandOf = (rating: number | null | undefined): Band => (rating && rating >= 1600 ? 'high' : 'low');

/**
 * The opponent's move: among the book's replies by how often players at that level play them (none under FLOOR of
 * the even share), and with `wide`, also a common move outside the book, by a part of its share (OUTSIDE_WEIGHT). No data: an even pick
 * among the book's replies, as before. `rand` is in [0, 1).
 */
export function pickReply(stats: [string, number][] | undefined, book: string[], wide: boolean, rand: number): { san: string; share: number | null; outside: boolean } {
  const known = new Map(stats ?? []);
  const options: { san: string; w: number; share: number | null; outside: boolean }[] = book.map((san) => ({
    san,
    w: known.get(san) ?? 0,
    share: known.has(san) ? known.get(san)! / 1000 : null,
    outside: false,
  }));
  const total = options.reduce((n, o) => n + o.w, 0);
  if (!total) {
    // nothing known here: as before, every book reply alike
    const o = options[Math.min(options.length - 1, Math.floor(rand * options.length))];
    return { san: o.san, share: null, outside: false };
  }
  // the book's replies keep at least FLOOR of an even share of what the book's moves are played in
  const floor = (FLOOR * total) / options.length;
  for (const o of options) o.w = Math.max(o.w, floor);
  if (wide) for (const [san, n] of stats ?? []) if (!book.includes(san) && n >= WIDE_MIN) options.push({ san, w: n * OUTSIDE_WEIGHT, share: n / 1000, outside: true });
  const sum = options.reduce((n, o) => n + o.w, 0);
  let x = rand * sum;
  for (const o of options) {
    x -= o.w;
    if (x < 0) return { san: o.san, share: o.share, outside: o.outside };
  }
  const last = options[options.length - 1];
  return { san: last.san, share: last.share, outside: last.outside };
}
