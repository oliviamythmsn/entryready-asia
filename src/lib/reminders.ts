/**
 * REMINDERS (data structure only; sending is not built yet).
 *
 * The trip planner saves, per stop, whether the traveller wants reminders
 * ("Remind me"). When email reminders are added (planned: Resend free plan +
 * a small scheduled job), the job will:
 *   1. receive a saved trip (with an email address the traveller confirmed),
 *   2. call buildChecklist() for it,
 *   3. call reminderJobs() below to get one job per task to send,
 *   4. send each job on its sendOn date, or at its exact sendAt moment when it has one
 *      (arrival cards: when the window opens, and a "last chance" 24 hours before the
 *      flight, skipped once the traveller ticks the card "Done").
 * Keeping this pure means the same code can run in a Worker or a GitHub Action.
 */
import type { ChecklistTask, TripStop } from './checklist.ts';

export interface ReminderSettings {
  /** Email address for reminders, once the feature exists and the traveller has confirmed it. */
  email: string | null;
  /** Days before each task's date to send the reminder (0 = on the day). */
  daysBefore: number;
}

export const DEFAULT_REMINDERS: ReminderSettings = { email: null, daysBefore: 1 };

export interface ReminderJob {
  /** Same as the task id, so a resend never duplicates. */
  id: string;
  /** YYYY-MM-DD to send on (UTC date of sendAt for timed jobs). */
  sendOn: string;
  /** Exact moment to send (ISO, UTC), for timed reminders such as an arrival-card window opening. */
  sendAt?: string;
  title: string;
  detail: string;
  url?: string;
}

/**
 * One job per task, only for stops with "Remind me" switched on, tasks not yet past
 * and not ticked "Done". Arrival cards with a known window get two timed jobs instead.
 */
export function reminderJobs(stops: TripStop[], tasks: ChecklistTask[], settings: ReminderSettings, now = new Date()): ReminderJob[] {
  const wanted = new Set(stops.filter((s) => s.remind).map((s) => s.id));
  const jobs: ReminderJob[] = [];
  for (const t of tasks) {
    if (!wanted.has(t.stopId) || t.overdue || t.done) continue;
    if (t.kind === 'arrival_card' && t.at) {
      const timed = (id: string, at: string, title: string, detail: string) => {
        if (new Date(at).getTime() > now.getTime()) jobs.push({ id, sendOn: at.slice(0, 10), sendAt: at, title, detail, url: t.url });
      };
      timed(t.id, t.at, t.title, t.detail);
      if (t.lastChanceAt) {
        timed(`${t.id}:last-chance`, t.lastChanceAt, 'Last chance to file your arrival card', `Your flight leaves in about 24 hours. ${t.detail}`);
      }
      continue;
    }
    const d = new Date(`${t.date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - settings.daysBefore);
    jobs.push({ id: t.id, sendOn: d.toISOString().slice(0, 10), title: t.title, detail: t.detail, url: t.url });
  }
  return jobs;
}
