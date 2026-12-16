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
  visa_free: { label: 'No visa needed', icon: '✓', tone: 'go', help: 'No visa needed for a short visit.', applyNoun: 'visa' },
  visa_on_arrival: { label: 'Visa on arrival', icon: '✓', tone: 'prep', help: 'Get the visa when you land; check fees and documents.', applyNoun: 'visa on arrival' },
  online_permit: { label: 'Online permit needed', icon: '◷', tone: 'prep', help: 'Get an online travel permit before you fly.', applyNoun: 'online travel permit' },
  evisa: { label: 'Apply online (eVisa)', icon: '◷', tone: 'prep', help: 'Apply online for an electronic visa before you fly.', applyNoun: 'eVisa' },
  visa_required: { label: 'Embassy visa needed', icon: '✕', tone: 'stop', help: 'Get a visa from an embassy or consulate before you travel.', applyNoun: 'visa' },
  check_with_embassy: { label: 'Ask the embassy', icon: '?', tone: 'prep', help: 'Rules for this document are decided case by case.', applyNoun: 'entry permission' },
  citizen: { label: 'Your own country', icon: '⌂', tone: 'home', help: 'You have the right to enter.', applyNoun: 'entry' },
};

/**
 * The plain verdict at the top of a country page, e.g. "No visa needed — stay up to 90 days".
 * One idea, no jargon.
 */
export function verdict(r: { status: Status; maxStayDays: number | null; verdictText?: string | null }): string {
  // A route chosen by "Where do you live?" has its own verdict (e.g. "Apply online for an eVisa").
  if (r.verdictText) return r.verdictText;
  const stay = r.maxStayDays ? ` — stay up to ${r.maxStayDays} days` : '';
  switch (r.status) {
    case 'visa_free':
      return r.maxStayDays ? `No visa needed${stay}` : 'No visa needed — the officer sets your stay';
    case 'evisa':
      return 'Apply online before you go';
    case 'online_permit':
      return 'Get an online permit before you go';
    case 'visa_on_arrival':
      return 'Get a visa when you land';
    case 'visa_required':
      return 'Get a visa from the embassy before you go';
    case 'check_with_embassy':
      return 'Ask the embassy before you go';
    case 'citizen':
      return "It's your country: you can enter freely";
  }
}

/**
 * Short "What's this?" explanations for terms people may not know.
 * K-ETA is South Korea's online permit; other online permits get the general text.
 */
export function whatsThis(status: Status, destinationId?: string): { term: string; text: string } | null {
  switch (status) {
    case 'evisa':
      return { term: 'eVisa', text: 'A visa you apply for and receive online, before you travel. No embassy visit. Print it or keep it on your phone.' };
    case 'visa_on_arrival':
      return { term: 'Visa on arrival', text: 'A visa you buy at the airport when you land. Some countries also sell it online first (e-VoA), which saves queueing.' };
    case 'online_permit':
      return destinationId === 'south-korea'
        ? { term: 'K-ETA', text: "Korea Electronic Travel Authorization: a short online form you fill in before you fly. It is not a visa. Approval usually takes up to 3 days." }
        : { term: 'Online entry permit', text: 'A short online form you complete before you fly, instead of a visa. Print the approval and carry it.' };
    default:
      return null;
  }
}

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
