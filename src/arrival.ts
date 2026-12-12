// The address the app was opened at, before anything tidies it (the language, a shared line and the screen are taken
// out of it as they are read): the anonymous counts say where an arrival came from (stats.ts). Imported first in
// main.tsx.

export const ARRIVAL = typeof location !== 'undefined' ? location.search : '';

/** The counter of where this arrival came from: a post's link (utm_source), a shared line, or null (typed, installed app). */
export function arrivalSource(search = ARRIVAL):
  | 'from_fb_chess' | 'from_fb_chess2' | 'from_fb_homeschool' | 'from_fb_teachers' | 'from_fb_en' | 'from_link_other' | 'from_shared_line' | null {
  const q = new URLSearchParams(search);
  const utm = q.get('utm_source')?.toLowerCase();
  if (utm) {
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
