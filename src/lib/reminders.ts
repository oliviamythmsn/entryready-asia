/**
 * REMINDERS (data structure only; sending is not built yet).
 *
 * The trip planner saves, per stop, whether the traveller wants reminders
 * ("Remind me"). When email reminders are added (planned: Resend free plan +
 * a small scheduled job), the job will:
 *   1. receive a saved trip (with an email address the traveller confirmed),
 *   2. call buildChecklist() for it,
 *   3. call reminderJobs() below to get one job per task to send,
 *   4. send each job on its sendOn date.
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
  /** YYYY-MM-DD to send on. */
  sendOn: string;
  title: string;
  detail: string;
  url?: string;
}

/** One job per task, only for stops with "Remind me" switched on and tasks not yet past. */
export function reminderJobs(stops: TripStop[], tasks: ChecklistTask[], settings: ReminderSettings): ReminderJob[] {
  const wanted = new Set(stops.filter((s) => s.remind).map((s) => s.id));
  return tasks
    .filter((t) => wanted.has(t.stopId) && !t.overdue)
    .map((t) => {
      const d = new Date(`${t.date}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - settings.daysBefore);
      return { id: t.id, sendOn: d.toISOString().slice(0, 10), title: t.title, detail: t.detail, url: t.url };
    });
}
