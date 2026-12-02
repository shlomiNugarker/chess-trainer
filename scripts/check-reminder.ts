// The daily reminder (src/calendarIcs.ts): a valid .ics with a daily event at the chosen local time, text escaped and
// folded by bytes (Hebrew too), the link back; the time as typed; the ?from=reminder link read and taken out.
import assert from 'node:assert/strict';
import { buildIcs, escapeText, firstStart, fold, fromReminder, parseTime } from '../src/calendarIcs.ts';

const B = String.fromCharCode(92); // a backslash, written so no tool can turn it into an escape
const at = (s: string) => new Date(s).getTime(); // local time
const ics = buildIcs({
  hour: 19, minute: 0, title: '♞ 10 δέκα λεπτά: σκάκι επανάληψη', description: 'και, γρίφοι; θέσεις γραμμές περιμένουν:',
  url: 'https://chess.shlomi.dev/?from=reminder', uid: 'abc@chess-trainer', now: at('2026-12-03T10:00:00'),
});
const lines = ics.split('\r\n');
assert.ok(ics.endsWith('\r\n') && !/[^\r]\n/.test(ics), 'CRLF line ends only');
assert.equal(lines[0], 'BEGIN:VCALENDAR');
assert.equal(lines.at(-2), 'END:VCALENDAR');
for (const want of ['VERSION:2.0', 'BEGIN:VEVENT', 'RRULE:FREQ=DAILY', 'DURATION:PT10M', 'UID:abc@chess-trainer', 'BEGIN:VALARM', 'TRIGGER:PT0M', 'END:VEVENT'])
  assert.ok(lines.includes(want), want);
assert.ok(lines.includes('DTSTART:20261203T190000'), 'today at 19:00, floating time (no Z, no time zone)');
const enc = new TextEncoder();
for (const l of lines) assert.ok(enc.encode(l).length <= 75, `folded at 75 bytes: ${l}`);
const unfolded = ics.replace(/\r\n /g, '');
assert.ok(unfolded.includes('SUMMARY:♞ 10 δέκα λεπτά: σκάκι επανάληψη'), 'the title, whole after unfolding');
assert.ok(unfolded.includes(`DESCRIPTION:και${B}, γρίφοι${B}; θέσεις γραμμές περιμένουν:${B}nhttps://chess.shlomi.dev/?from=reminder`), 'escaped, and the link');
assert.ok(unfolded.includes('URL:https://chess.shlomi.dev/?from=reminder'));

// the first time: later today, or tomorrow when the hour has passed
assert.equal(firstStart(19, 30, at('2026-12-03T19:31:00')), '20261204T193000');
assert.equal(firstStart(7, 5, at('2026-12-31T08:00:00')), '20270101T070500');
// escaping and folding
const NL = String.fromCharCode(10);
assert.equal(escapeText('a,b;c' + B + 'd' + NL + 'e'), 'a' + B + ',b' + B + ';c' + B + B + 'd' + B + 'ne');
assert.equal(fold('x'.repeat(80)), 'x'.repeat(75) + '\r\n ' + 'x'.repeat(5));
assert.ok(fold('σε'.repeat(50)).split('\r\n').every((p) => enc.encode(p).length <= 75), 'a letter of two bytes is never cut');
// the time as typed
assert.deepEqual(parseTime('07:45'), { hour: 7, minute: 45 });
assert.deepEqual(parseTime(''), { hour: 19, minute: 0 });
assert.deepEqual(parseTime('25:00'), { hour: 19, minute: 0 });
// the link from the reminder
assert.deepEqual(fromReminder('?from=reminder'), { reminder: true, rest: '' });
assert.deepEqual(fromReminder('?lang=he&from=reminder'), { reminder: true, rest: '?lang=he' });
assert.deepEqual(fromReminder('?from=elsewhere'), { reminder: false, rest: '?from=elsewhere' });

console.log('check-reminder: all good');
