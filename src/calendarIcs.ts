// A daily reminder in the user's own calendar: an .ics file made on the device (nothing is sent), with an event that
// repeats every day at the chosen time and a link back to the app. "Floating" time (no time zone): 19:00 wherever the
// phone is. Lines end in CRLF and are folded at 75 bytes (RFC 5545). Pure, for scripts/check-reminder.ts.

export type Reminder = { hour: number; minute: number; title: string; description: string; url: string; uid: string; now: number };

const pad = (n: number) => String(n).padStart(2, '0');

/** Text in a value: backslash, comma, semicolon and new lines escaped. */
export const escapeText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** One content line, folded at 75 bytes (a character is never cut in two): the next parts start with a space. */
export function fold(line: string): string {
  const enc = new TextEncoder();
  const parts: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = parts.length ? 74 : 75; // a continuation line spends one byte on its leading space
    if (bytes + n > limit) {
      parts.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

/** The first time at or after `now` (local time) at hour:minute, as a floating date-time (YYYYMMDDTHHMMSS). */
export function firstStart(hour: number, minute: number, now: number): string {
  const d = new Date(now);
  d.setHours(hour, minute, 0, 0);
  if (d.getTime() < now) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(hour)}${pad(minute)}00`;
}

const utcStamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export function buildIcs(r: Reminder): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Chess Trainer//Daily reminder//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${r.uid}`,
    `DTSTAMP:${utcStamp(r.now)}`,
    `DTSTART:${firstStart(r.hour, r.minute, r.now)}`,
    'DURATION:PT10M',
    'RRULE:FREQ=DAILY',
    `SUMMARY:${escapeText(r.title)}`,
    `DESCRIPTION:${escapeText(`${r.description}\n${r.url}`)}`,
    `URL:${r.url}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(r.title)}`,
    'TRIGGER:PT0M',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** "19:00" -> { hour: 19, minute: 0 }; anything else -> 19:00. */
export function parseTime(s: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s);
  const hour = m ? Number(m[1]) : 19;
  const minute = m ? Number(m[2]) : 0;
  return hour < 24 && minute < 60 ? { hour, minute } : { hour: 19, minute: 0 };
}

/** A link opened from the reminder (?from=reminder), and the query without it (other parameters stay). */
export function fromReminder(search: string): { reminder: boolean; rest: string } {
  const q = new URLSearchParams(search);
  if (q.get('from') !== 'reminder') return { reminder: false, rest: search };
  q.delete('from');
  const rest = q.toString();
  return { reminder: true, rest: rest ? `?${rest}` : '' };
}
