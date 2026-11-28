/**
 * How each visa status is shown to users.
 * Chips always show a TEXT label and a symbol, never colour alone.
 * Colours are defined in src/styles/global.css (.chip--<tone>).
 */
import type { Status } from '../data/schema.ts';

export interface StatusInfo {
  label: string;
  /** Short symbol shown before the label (decorative; the label carries the meaning). */
  icon: string;
  /** Colour family for the chip. */
  tone: 'go' | 'prep' | 'stop' | 'home';
  /** One-line explanation. */
  help: string;
  /** What you apply for, used in sentences: "apply for your eVisa". */
  applyNoun: string;
}

export const STATUS_INFO: Record<Status, StatusInfo> = {
  visa_free: { label: 'Visa-free', icon: '✓', tone: 'go', help: 'No visa needed for a short visit.', applyNoun: 'visa' },
  visa_on_arrival: { label: 'Visa on arrival', icon: '✓', tone: 'prep', help: 'Get the visa at the border; check fees and documents.', applyNoun: 'visa on arrival' },
  online_permit: { label: 'Online permit', icon: '◷', tone: 'prep', help: 'Apply for an online travel permit before you fly.', applyNoun: 'online travel permit' },
  evisa: { label: 'eVisa', icon: '◷', tone: 'prep', help: 'Apply online for an electronic visa before you fly.', applyNoun: 'eVisa' },
  visa_required: { label: 'Visa required', icon: '✕', tone: 'stop', help: 'Apply for a visa before you travel.', applyNoun: 'visa' },
  check_with_embassy: { label: 'Check with embassy', icon: '?', tone: 'prep', help: 'Rules for this document are decided case by case.', applyNoun: 'entry permission' },
  citizen: { label: 'Your country', icon: '⌂', tone: 'home', help: 'You have the right to enter.', applyNoun: 'entry' },
};

/** Statuses applied for online: the visa card shows "Apply on <site>" when the rule has an applyUrl,
 *  and check-data lists these rules when the applyUrl is still missing. */
export const APPLY_ONLINE: Status[] = ['evisa', 'online_permit', 'visa_on_arrival'];

/** Statuses that need an application BEFORE travel (used by the trip planner). */
export const NEEDS_APPLICATION: Status[] = ['evisa', 'online_permit', 'visa_required', 'check_with_embassy'];

/** "Up to 60 days" / "Depends on visa" */
export function stayText(maxStayDays: number | null, status: Status): string {
  if (status === 'citizen') return 'No limit';
  if (status === 'check_with_embassy') return 'Ask the embassy';
  // Visa-free with no fixed length in the official source: the border officer sets it.
  if (maxStayDays === null) return status === 'visa_free' ? 'Stay set on arrival' : 'Depends on visa';
  return `Up to ${maxStayDays} days`;
}
