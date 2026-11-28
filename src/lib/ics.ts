/**
 * Calendar file (.ics, the iCalendar format that Google Calendar, Apple Calendar
 * and Outlook import).
 * - Most checklist tasks: one all-day event on the task's date.
 * - Arrival cards with a known window: a TIMED event at the exact moment the window
 *   opens, plus a "last chance" event 24 hours before departure. Both are left out
 *   once the card is ticked "Done". Timed events are written in UTC ("…Z"), so every
 *   calendar shows them correctly in the traveller's own time zone; the title and text
 *   give the destination's local time.
 * Spec notes: lines end in CRLF, long lines are folded at 75 bytes, and commas,
 * semicolons and backslashes in text are escaped.
 */
import type { ChecklistTask } from './checklist.ts';
import { addDays, parseDay, toDay } from './dates.ts';
import { formatLocal, zoneLabel } from './arrival-window.ts';

const escapeText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Fold a line into 75-byte chunks (continuation lines start with a space). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) {
      out.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += n;
  }
  out.push(current);
  return out.join('\r\n ');
}

const compactDate = (iso: string) => iso.replace(/-/g, '');
/** 2026-12-07T14:15:00.000Z → 20261207T141500Z */
const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

const FOOTER = '\n\nFrom EntryReady Asia, an independent guide (not a government service).';

export function buildIcs(tasks: ChecklistTask[], placeOf: (task: ChecklistTask) => string, now = new Date()): string {
  const stamp = utcStamp(now);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//EntryReady Asia//Trip checklist//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Trip checklist (EntryReady Asia)',
  ];

  /** One event. `at` = timed (with an alert at that moment), otherwise all-day on `date`. */
  const event = (o: { uid: string; summary: string; description: string; url?: string; date?: string; at?: Date }) => {
    const when = o.at
      ? [`DTSTART:${utcStamp(o.at)}`, `DTEND:${utcStamp(new Date(o.at.getTime() + 30 * 60_000))}`]
      : [`DTSTART;VALUE=DATE:${compactDate(o.date!)}`, `DTEND;VALUE=DATE:${compactDate(toDay(addDays(parseDay(o.date!)!, 1)))}`];
    lines.push(
      'BEGIN:VEVENT',
      `UID:${o.uid}@entryready-asia`,
      `DTSTAMP:${stamp}`,
      ...when,
      `SUMMARY:${escapeText(o.summary)}`,
      `DESCRIPTION:${escapeText(o.description)}`,
      ...(o.url ? [`URL:${o.url}`] : []),
      ...(o.at
        ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(o.summary)}`, 'TRIGGER:PT0M', 'END:VALARM', 'TRANSP:OPAQUE']
        : ['TRANSP:TRANSPARENT']),
      'END:VEVENT',
    );
  };

  for (const t of tasks) {
    const flags = t.verified ? '' : '\n\nNot yet verified: check the official source.';
    const link = t.url ? `\n\nOfficial link: ${t.url}` : '';
    const description = `${t.detail}${link}${flags}${FOOTER}`;
    const summary = `${placeOf(t)}: ${t.title}`;

    if (t.kind === 'arrival_card' && t.at) {
      if (t.done) continue; // ticked off: no more reminders
      event({ uid: t.id, summary, description, url: t.url, at: new Date(t.at) });
      if (t.lastChanceAt) {
        const last = new Date(t.lastChanceAt);
        const local = t.timezone ? ` (${formatLocal(last, t.timezone)}, ${zoneLabel(last, t.timezone, t.zonePlace)})` : '';
        event({
          uid: `${t.id}:last-chance`,
          summary: `${placeOf(t)}: last chance to file your arrival card`,
          description: `Your flight leaves in about 24 hours${local}. If you haven't filed the arrival card yet, do it now. Tick "Done" in the trip planner to stop this reminder.${link}${flags}${FOOTER}`,
          url: t.url,
          at: last,
        });
      }
      continue;
    }
    event({ uid: t.id, summary, description, url: t.url, date: t.date });
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
