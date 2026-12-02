// What waits for the user today, on the installed app's icon (a badge: positions to review and lines to refresh), and
// the daily reminder in the user's calendar (calendarIcs.ts). Nothing here leaves the device.

import { buildIcs, fromReminder, parseTime } from './calendarIcs';
import { withCustom } from './customLines';
import { hiddenIds, visibleOf } from './hiddenReps';
import { tr } from './i18n';
import { linesToRefresh } from './mastery';
import { todaysMistakes } from './mistakes';
import { readStored, writeStored } from './storage';

/** Today's positions to review and lines to refresh, in the openings shown. */
export function waiting(): { review: number; refresh: { repId: string; lineIdx: number }[] } {
  return { review: todaysMistakes().length, refresh: linesToRefresh(visibleOf(hiddenIds()).map(withCustom)) };
}

/** The number on the installed app's icon (iPhone and iPad from iOS 16.4, Chrome and Edge on a computer); 0 clears it. */
export function updateBadge() {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  if (!nav.setAppBadge) return;
  const w = waiting();
  const n = w.review + w.refresh.length;
  try {
    void (n ? nav.setAppBadge(n) : nav.clearAppBadge?.())?.catch(() => {});
  } catch {
    /* not allowed here (no notification permission on iOS): the badge simply does not show */
  }
}

/** The time of the daily reminder, as chosen in the settings (19:00 until then). */
export const reminderTime = () => readStored('reminder-time', '19:00');
export const setReminderTime = (t: string) => writeStored('reminder-time', t);

/** Makes the .ics file of the daily reminder and hands it to the browser (the calendar app opens it). */
export function downloadReminder(time: string) {
  const { hour, minute } = parseTime(time);
  const url = `${location.origin}/?from=reminder`;
  const ics = buildIcs({
    hour,
    minute,
    title: tr('♞ 10 minutes of chess: review and puzzles'),
    description: tr('Your positions to review, the lines to refresh and today’s puzzles are waiting:'),
    url,
    uid: `${crypto.randomUUID?.() ?? Date.now()}@chess-trainer`,
    now: Date.now(),
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  a.download = 'chess-reminder.ics';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** Opened from the reminder: the parameter leaves the address bar, and the app starts at what is waiting. */
export function takeReminderLink(): boolean {
  const { reminder, rest } = fromReminder(location.search);
  if (!reminder) return false;
  history.replaceState(history.state, '', location.pathname + rest + location.hash);
  return true;
}
