// Anonymous page views, no cookies (Vercel Web Analytics; see the privacy page). Only where Vercel serves it, so a local
// build has no failing request. It is off with the app's own counts: the switch in the settings, or a browser that asks
// not to be tracked (stats.ts). Vercel's script looks at neither, so it is not loaded then; and turned off in a page
// where it is loaded, each view is asked about before it goes.

import { statsOff } from './stats';

export async function startPageViews() {
  if (!import.meta.env.PROD || import.meta.env.VITE_ON_VERCEL !== '1' || statsOff()) return;
  const { inject } = await import('@vercel/analytics');
  if (statsOff()) return; // turned off while it was on its way
  inject({ beforeSend: (event) => (statsOff() ? null : event) });
}
