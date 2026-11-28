/**
 * Calendar file (.ics, the iCalendar format that Google Calendar, Apple Calendar
 * and Outlook import). One all-day event per checklist task.
 * Spec notes: lines end in CRLF, long lines are folded at 75 bytes, and commas,
 * semicolons and backslashes in text are escaped.
 */
import type { ChecklistTask } from './checklist.ts';
import { addDays, parseDay, toDay } from './dates.ts';

const escapeText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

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

export function buildIcs(tasks: ChecklistTask[], placeOf: (task: ChecklistTask) => string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//EntryReady Asia//Trip checklist//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Trip checklist (EntryReady Asia)',
  ];
  for (const t of tasks) {
    const end = toDay(addDays(parseDay(t.date)!, 1));
    const flags = t.verified ? '' : '\n\nNot yet verified: check the official source.';
    const description = `${t.detail}${t.url ? `\n\nOfficial link: ${t.url}` : ''}${flags}\n\nFrom EntryReady Asia, an independent guide (not a government service).`;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${t.id}@entryready-asia`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDate(t.date)}`,
      `DTEND;VALUE=DATE:${compactDate(end)}`,
      `SUMMARY:${escapeText(`${placeOf(t)}: ${t.title}`)}`,
      `DESCRIPTION:${escapeText(description)}`,
      ...(t.url ? [`URL:${t.url}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
