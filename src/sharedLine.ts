// A link to one line of the repertoire (?line=<repertoire id>/<line id>), made by "Share this line" in Learn.
// Read once at startup, before nav.ts restores the last tab (main.tsx imports this module before App): the app opens
// on Learn, on that line, and the parameter leaves the address bar (others, such as lang or utm_*, stay).

import { REPERTOIRES } from './repertoire';
import { writeStored } from './storage';
import { hiddenIds, setHidden } from './hiddenReps';
import { fromPage } from './arrival';

/** The line a link asks for (lineIdx -1: no such line any more; repId '': no such opening), and the query without it. */
export function sharedLineFromSearch(search: string): { repId: string; lineIdx: number; rest: string } | null {
  const q = new URLSearchParams(search);
  const asked = q.get('line');
  if (asked === null) return null;
  q.delete('line');
  const rest = q.toString() ? `?${q}` : '';
  const cut = asked.indexOf('/');
  if (cut < 0) {
    // a link to an opening only (?line=london): the opening, from its first line
    const only = REPERTOIRES.find((r) => r.id === asked);
    return { repId: only?.id ?? '', lineIdx: only ? 0 : -1, rest };
  }
  const rep = REPERTOIRES.find((r) => r.id === asked.slice(0, cut));
  const lineIdx = rep ? rep.lines.findIndex((l) => l.id === asked.slice(cut + 1)) : -1;
  return { repId: cut > 0 && rep ? rep.id : '', lineIdx: cut > 0 ? lineIdx : -1, rest };
}

/** The address of a line, for "Share this line". */
export const shareUrl = (repId: string, lineId: string) => `${location.origin}/?line=${encodeURIComponent(`${repId}/${lineId}`)}`;

/** A link to a line the app does not have (any more): 'line' — its opening is opened instead; 'opening' — neither. */
export let linkMissing: 'line' | 'opening' | null = null;

function open(): boolean {
  if (typeof window === 'undefined') return false;
  const asked = sharedLineFromSearch(location.search);
  if (!asked) return false;
  history.replaceState(history.state, '', location.pathname + asked.rest + location.hash);
  writeStored('screen', 'learn'); // Learn says what happened to the link, whatever it was
  if (!asked.repId) {
    linkMissing = 'opening';
    return false;
  }
  if (asked.lineIdx < 0) linkMissing = 'line'; // the opening, from its first line
  writeStored('learn-repertoire', asked.repId);
  writeStored('learn-line', Math.max(0, asked.lineIdx));
  const hidden = hiddenIds();
  if (hidden.includes(asked.repId)) setHidden(hidden.filter((id) => id !== asked.repId)); // a hidden opening is shown again
  // from one of our pages about openings: who read it and chose to practise it has answered the first visit's question
  // (a shared line has not: the question waits for the next visit, as before)
  if (fromPage()) writeStored('openings-chosen', true);
  return true;
}

/** This visit came from a link to a line: Learn shows it at once, without the first question of which openings you play. */
export const openedFromLink = open();
