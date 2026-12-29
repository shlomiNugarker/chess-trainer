// Merging this device's saved data with the copy in the cloud, key by key, so using the app on two
// devices never loses progress. Pure functions (tested by scripts/check-sync.ts).

export const PREFIX = 'chess-trainer:';

/** Keys that belong to this device only (where you are in the app, sync bookkeeping). */
const LOCAL_ONLY = new Set(['screen', 'learn-view', 'practice-view', 'learn-repertoire', 'learn-line', 'sync-stamps', 'cloud-signed-in', 'cloud-signing-in', 'cloud-last-sync', 'cloud-joined', 'cloud-owner', 'cloud-deleting', 'analyses', 'game-reviews', 'game', 'install-declined', 'play-training', 'play-choice', 'games-fetched', 'error-log', 'stats-queue', 'stats-device', 'stats-qa', 'feedback-queue', 'feedback-last']); // the counts (stats.ts) are this device's own

/** Another account's data, kept aside on this device (see switchOwner in cloud.ts); never uploaded. */
export const ASIDE = PREFIX + 'aside:';

/** Should this localStorage key travel between devices? (`key` includes the prefix) */
export const isSynced = (key: string) => key.startsWith(PREFIX) && !key.startsWith(ASIDE) && !LOCAL_ONLY.has(key.slice(PREFIX.length));

/** In the learned moves of a repertoire, next to the positions: when they were last reset. */
export const RESET_MARK = '@reset';

type Mistake = { fen: string; repertoire: string; at: number; due: number; reviewed?: number };
type LineRecord = { at: number };
type Stats = { played: number; seen: string[]; rush?: { best: number; day: string; today: number } };

/** A saved value, or the default when it is missing, broken, or not of the default's kind (a list, an object). */
const parse = <T>(s: string | undefined, fallback: T): T => {
  try {
    if (s === undefined) return fallback;
    const v: unknown = JSON.parse(s);
    const kind = (x: unknown) => (Array.isArray(x) ? 'list' : x === null ? 'null' : typeof x);
    return kind(v) === kind(fallback) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
};

const touched = (m: Mistake) => Math.max(m.at ?? 0, m.reviewed ?? 0);

/** Progress keys are merged item by item; anything else: the newer change wins. */
const MERGERS: Record<string, (a: string, b: string) => string> = {
  // every saved position from both devices; for the same one, the most recently touched state
  mistakes: (a, b) => {
    const out = new Map<string, Mistake>();
    for (const m of [...parse<Mistake[]>(a, []), ...parse<Mistake[]>(b, [])]) {
      const k = `${m.fen}|${m.repertoire}`;
      const prev = out.get(k);
      if (!prev || touched(m) > touched(prev)) out.set(k, m);
    }
    return JSON.stringify([...out.values()]);
  },
  // repertoire -> line -> record: the later test run wins
  mastery: (a, b) => {
    const x = parse<Record<string, Record<string, LineRecord>>>(a, {});
    const y = parse<Record<string, Record<string, LineRecord>>>(b, {});
    for (const [rep, lines] of Object.entries(y)) {
      const into = (x[rep] ??= {});
      for (const [name, r] of Object.entries(lines)) if (!into[name] || r.at > into[name].at) into[name] = r;
    }
    return JSON.stringify(x);
  },
  // Basics: exercise -> best stars; the best of both, with the later try's time and the larger count of tries
  basics: (a, b) => {
    type R = { best: number; at: number; tries: number };
    const x = parse<Record<string, R>>(a, {});
    for (const [id, r] of Object.entries(parse<Record<string, R>>(b, {}))) {
      const o = x[id];
      x[id] = o ? { best: Math.max(o.best, r.best), at: Math.max(o.at, r.at), tries: Math.max(o.tries, r.tries) } : r;
    }
    return JSON.stringify(x);
  },
  // date -> puzzles that day: the larger count (both devices count the same day separately)
  daily: (a, b) => {
    const x = parse<Record<string, number>>(a, {});
    for (const [d, n] of Object.entries(parse<Record<string, number>>(b, {}))) x[d] = Math.max(x[d] ?? 0, n);
    return JSON.stringify(x);
  },
  // the days of Basics (daily.ts): every day from both devices
  'active-days': (a, b) => JSON.stringify([...new Set([...parse<string[]>(a, []), ...parse<string[]>(b, [])])].sort().slice(-400)),
  // puzzle rating: the device that played more, plus every puzzle seen anywhere
  puzzles: (a, b) => {
    const x = parse<Stats>(a, { played: 0, seen: [] });
    const y = parse<Stats>(b, { played: 0, seen: [] });
    const [base, other] = (y.played ?? 0) > (x.played ?? 0) ? [y, x] : [x, y];
    const seen = [...(other.seen ?? []).filter((id) => !(base.seen ?? []).includes(id)), ...(base.seen ?? [])].slice(-2000);
    // the rush changes no rating and plays no rated puzzle: its best is kept from both, today's from the later day
    const ra = base.rush, rb = other.rush;
    const later = !ra ? rb : !rb ? ra : ra.day === rb.day ? { ...ra, today: Math.max(ra.today, rb.today) } : ra.day > rb.day ? ra : rb;
    const rush = later && { ...later, best: Math.max(ra?.best ?? 0, rb?.best ?? 0) };
    return JSON.stringify({ ...base, seen, ...(rush && { rush }) });
  },
  // repertoire -> position -> move: every lesson from both devices (the first lesson stays); a repertoire that was
  // reset on one device drops the lessons of the other, which are from before (RESET_MARK: when)
  learned: (a, b) => {
    const x = parse<Record<string, Record<string, string>>>(a, {});
    const resetAt = (moves?: Record<string, string>) => Number(moves?.[RESET_MARK] ?? 0);
    for (const [rep, moves] of Object.entries(parse<Record<string, Record<string, string>>>(b, {}))) {
      const mine = resetAt(x[rep]);
      const theirs = resetAt(moves);
      if (theirs > mine) x[rep] = moves;
      else if (theirs === mine) x[rep] = { ...moves, ...x[rep] };
    }
    return JSON.stringify(x);
  },
};

type Branch = { moves: string; at: number; removed?: number };
const lastTouch = (c: Branch) => Math.max(c.at ?? 0, c.removed ?? 0);

MERGERS['custom-lines'] = (a, b) => {
  // repertoire -> branches: every branch from both devices (by move list); for the same one, the later of
  // adding and removing it, so a branch removed on one device is not brought back by the other
  const x = parse<Record<string, Branch[]>>(a, {});
  for (const [rep, list] of Object.entries(parse<Record<string, Branch[]>>(b, {}))) {
    if (!Array.isArray(list)) continue; // not what the app writes (another version, damaged): nothing to merge
    const mine = (x[rep] = (Array.isArray(x[rep]) ? x[rep] : []).filter((d) => d && typeof d === 'object'));
    for (const c of list) {
      if (!c || typeof c !== 'object' || typeof c.moves !== 'string') continue;
      const i = mine.findIndex((d) => d.moves === c.moves);
      if (i < 0) mine.push(c);
      else if (lastTouch(c) > lastTouch(mine[i])) mine[i] = c;
    }
  }
  return JSON.stringify(x);
};

export type Side = { data: Record<string, string>; stamps: Record<string, number> };

/**
 * Writes a merged state on this device: what changed here since `before` was read is left for the next sync. `set` may
 * fail without a word (the storage is full): each value is read back, and one that was not kept is not a change (the page
 * reloads for a change, and reloaded without end) and keeps the stamp it had in `before` (a device's first sync: -1, any
 * stamp of the cloud's is newer), or the old value here would win over the cloud's. `full`: something did not fit.
 */
export function applyMerged(merged: Side, before: Side, stamps: Record<string, number>, store: { get: (k: string) => string | null; set: (k: string, v: string) => void }): { changed: boolean; full: boolean } {
  let changed = false;
  let full = false;
  for (const [k, v] of Object.entries(merged.data)) {
    const here = store.get(k) ?? undefined;
    if (here !== before.data[k]) continue;
    if (here !== v) {
      store.set(k, v);
      if (store.get(k) !== v) {
        full = true;
        if (k in before.stamps) stamps[k] = before.stamps[k];
        continue;
      }
      changed = true;
    }
    stamps[k] = merged.stamps[k];
  }
  return { changed, full };
}

/**
 * A device that has never synced: its settings may be defaults or leftovers, so for a key both sides have, the
 * cloud's wins (progress is still merged item by item, and what only this device has is kept).
 */
export const asNewDevice = (side: Side): Side => ({
  data: side.data,
  stamps: Object.fromEntries(Object.keys(side.data).map((k) => [k, -1])),
});

/** The merged state of both sides. Keys are full localStorage keys (with the prefix). */
export function mergeSides(local: Side, remote: Side): Side {
  const data: Record<string, string> = {};
  const stamps: Record<string, number> = {};
  for (const key of new Set([...Object.keys(local.data), ...Object.keys(remote.data)])) {
    if (!isSynced(key)) continue;
    const a = local.data[key];
    const b = remote.data[key];
    const ta = local.stamps[key] ?? 0;
    const tb = remote.stamps[key] ?? 0;
    const merge = MERGERS[key.slice(PREFIX.length)];
    if (a === undefined) data[key] = b;
    else if (b === undefined) data[key] = a;
    else if (merge) {
      // one bad entry (an old version, a bug) must not stop the whole sync: then the newer side wins, as for a setting
      try {
        data[key] = merge(a, b);
      } catch {
        data[key] = tb > ta ? b : a;
      }
    }
    else data[key] = tb > ta ? b : a;
    stamps[key] = Math.max(ta, tb);
  }
  return { data, stamps };
}
