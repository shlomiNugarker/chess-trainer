/** The first moves of a PGN in SAN (headers, comments, move numbers and the result left out). */
export function pgnMoves(pgn: string, n: number): string[] {
  const body = pgn.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\([^()]*\)/g, ' ');
  const out: string[] = [];
  for (const t of body.split(/\s+/)) {
    const san = t.replace(/^\d+\.+/, '').replace(/[!?]+$/, '');
    if (!san || /^(1-0|0-1|1\/2-1\/2|\*|\$\d+)$/.test(san)) continue;
    out.push(san);
    if (out.length === n) break;
  }
  return out;
}
