// The address the app was opened at, before anything tidies it (the language, a shared line and the screen are taken
// out of it as they are read): the anonymous counts say where an arrival came from (stats.ts). Imported first in
// main.tsx.

export const ARRIVAL = typeof location !== 'undefined' ? location.search : '';

/** The post this arrival came from, as its link names it (utm_source), or null. */
export const arrivalPost = (search = ARRIVAL): string | null => new URLSearchParams(search).get('utm_source')?.toLowerCase() || null;

/** The pages about openings (pages/he) link to the app with utm_source=page-<name>; each has a counter of its own. */
const PAGES = ['italian', 'london', 'caro', 'qg', 'sicilian'] as const;
/** This arrival came from one of our pages about openings (also one this version does not know). */
export const fromPage = (search = ARRIVAL) => !!arrivalPost(search)?.startsWith('page-');

/** The counter of where this arrival came from: a post's link or one of our pages (utm_source), a shared line, or null (typed, installed app). */
export function arrivalSource(search = ARRIVAL):
  | 'from_fb_chess' | 'from_fb_chess2' | 'from_fb_homeschool' | 'from_fb_teachers' | 'from_fb_en' | 'from_link_other' | 'from_shared_line' | `from_page_${(typeof PAGES)[number]}` | null {
  const q = new URLSearchParams(search);
  const utm = arrivalPost(search);
  if (utm) {
    const page = PAGES.find((p) => utm === `page-${p}`);
    if (page) return `from_page_${page}`;
    const known: Record<string, 'from_fb_chess' | 'from_fb_chess2' | 'from_fb_homeschool' | 'from_fb_teachers'> = {
      'fb-chess-group': 'from_fb_chess',
      'fb-chess-group2': 'from_fb_chess2',
      'fb-homeschool': 'from_fb_homeschool',
      'fb-teachers': 'from_fb_teachers',
    };
    // the posts in English (fb-en-group, fb-chess-knights, fb-chess-genius): one counter
    return known[utm] ?? (/^fb-(en|chess-(knights|genius))/.test(utm) ? 'from_fb_en' : 'from_link_other');
  }
  return q.has('line') ? 'from_shared_line' : null;
}
