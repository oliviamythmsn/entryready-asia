/**
 * DATA RULES (schema) for everything in the /data folder.
 *
 * Every JSON file is checked against these rules when the site is built
 * (and by "npm run check-data"). If a file breaks a rule, for example a typo in a
 * field name, a wrong status word or a missing source, the build STOPS
 * with a message saying which file and which field is wrong. Mistakes
 * never reach travellers.
 *
 * We use Zod (https://zod.dev), a small library for describing data shapes.
 * The TypeScript types at the bottom are generated from these rules, so the
 * code and the data can never disagree.
 */
import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

/** A date written as YYYY-MM-DD, e.g. "2026-11-28". */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD, e.g. 2026-11-28');

/** Short ids used in file names and links: lowercase letters, numbers and dashes. */
const slugId = z.string().regex(/^[a-z0-9-]+$/, 'Use only lowercase letters, numbers and dashes');

/** A full web address that must start with https:// */
const httpsUrl = z.url({ protocol: /^https$/, error: 'Must be a full https:// link' });

/**
 * Website endings we accept as OFFICIAL GOVERNMENT sites for arrival-card links.
 * Look-alike "visa service" sites charge fees for free government forms, so an
 * arrival-card link that does not end in one of these breaks the build.
 * When you add a new country, add its government domain ending here.
 */
export const OFFICIAL_DOMAIN_SUFFIXES = [
  '.go.th', // Thailand
  '.go.jp', // Japan
  '.gov.sg', // Singapore
  '.gov.hk', // Hong Kong SAR
  '.gov.uk', // United Kingdom
  '.gov.in', // India
  // Later: '.gov.vn' (Vietnam), '.go.kr' (South Korea), '.gov.my' (Malaysia),
  // '.go.id' (Indonesia), '.gov.ph' (Philippines), '.gov.kh' (Cambodia), '.gov.tw' (Taiwan)
] as const;

/** True if a link points to a website on the official list above. */
export function isOfficialGovUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return OFFICIAL_DOMAIN_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* passports.json                                                      */
/* ------------------------------------------------------------------ */

export const PassportSchema = z.strictObject({
  /** Short id used inside the destination files, e.g. "hk". */
  id: slugId,
  /** Full name, e.g. "Hong Kong SAR". */
  name: z.string().min(2),
  /** Used in links: /hong-kong-passport/japan/ */
  slug: slugId.refine((s) => s.endsWith('-passport'), 'Passport slugs must end with "-passport"'),
  /** Used in sentences: "for Hong Kong passport holders". */
  holderName: z.string().min(2),
});

export const PassportsFileSchema = z.strictObject({
  $schema: z.string().optional(),
  passports: z.array(PassportSchema).min(1),
});

/* ------------------------------------------------------------------ */
/* destinations/<country-id>.json                                      */
/* ------------------------------------------------------------------ */

/** All possible visa statuses. The label shown to users is set in src/lib/status.ts. */
export const STATUSES = [
  'visa_free',
  'evisa',
  'visa_on_arrival',
  'online_permit',
  'visa_required',
  'citizen',
] as const;

/** One visa rule: what holders of ONE passport need for ONE destination. */
export const RuleSchema = z
  .strictObject({
    status: z.enum(STATUSES),
    /** Longest stay allowed, in days. null = depends on the visa you are given. */
    maxStayDays: z.number().int().positive().nullable(),
    /** One or two sentences: what the traveller must do. */
    actionText: z.string().min(5),
    /** Extra details, exceptions and caveats (can be empty ""). */
    notes: z.string(),
    /**
     * IMPORTANT: true ONLY after a human has checked this rule against the
     * official source. Claude must never set this to true.
     */
    verified: z.boolean(),
    /** Date a human last checked the rule (YYYY-MM-DD), or null if never. */
    lastVerified: isoDate.nullable(),
    /** The official page this rule comes from. */
    sourceUrl: httpsUrl,
  })
  .superRefine((rule, ctx) => {
    // A rule cannot be "verified" without a check date.
    if (rule.verified && !rule.lastVerified) {
      ctx.addIssue({
        code: 'custom',
        path: ['lastVerified'],
        message: 'A verified rule needs a lastVerified date (YYYY-MM-DD)',
      });
    }
  });

export const DestinationSchema = z
  .strictObject({
    $schema: z.string().optional(),
    /** Must match the file name: thailand.json -> "thailand". Also used in links. */
    id: slugId,
    name: z.string().min(2),
    mainCity: z.string().min(2),

    arrivalCard: z.strictObject({
      /** true = every traveller must file it. */
      required: z.boolean(),
      /** Name of the form, e.g. "Thailand Digital Arrival Card (TDAC)". Empty "" if there is none. */
      name: z.string(),
      /** Link to the OFFICIAL government form (must be a government domain), or null. */
      officialUrl: httpsUrl.nullable(),
      /** How many days before arrival you can start filing. null = no fixed window. */
      fileWindowDays: z.number().int().min(0).max(365).nullable(),
      /** Plain-language explanation of when to file. */
      windowText: z.string(),
    }),

    /** Passport must be valid for this many months after arrival. 0 = for the whole stay. */
    passportValidityMonths: z.number().int().min(0).max(24),

    onwardTicket: z.strictObject({
      /** "required" = you must have one; "may_be_asked" = officers or airlines can ask; "not_required". */
      rule: z.enum(['required', 'may_be_asked', 'not_required']),
      notes: z.string(),
    }),

    proofOfFunds: z.string(),
    accommodationProof: z.string(),
    customs: z.array(z.string().min(3)),
    transit: z.string(),
    sources: z.array(z.strictObject({ title: z.string().min(2), url: httpsUrl })).min(1),
    /** Date a human last checked the country-level info, or null. */
    lastVerified: isoDate.nullable(),
    /** Visa rules, one per passport id from passports.json: { "hk": {...}, "gb": {...} } */
    rules: z.record(slugId, RuleSchema),
  })
  .superRefine((dest, ctx) => {
    const card = dest.arrivalCard;
    // A required card must have a name and an official link.
    if (card.required && (!card.name || !card.officialUrl)) {
      ctx.addIssue({
        code: 'custom',
        path: ['arrivalCard'],
        message: 'A required arrival card needs a name and an officialUrl',
      });
    }
    // Arrival-card links must go to a government website (scam protection).
    if (card.officialUrl && !isOfficialGovUrl(card.officialUrl)) {
      ctx.addIssue({
        code: 'custom',
        path: ['arrivalCard', 'officialUrl'],
        message:
          `Not a recognised government website: ${card.officialUrl}. ` +
          `Arrival-card links must end in one of: ${OFFICIAL_DOMAIN_SUFFIXES.join(', ')} ` +
          '(add the country to OFFICIAL_DOMAIN_SUFFIXES in src/data/schema.ts if it is genuinely official).',
      });
    }
  });

/* ------------------------------------------------------------------ */
/* updates.json: rule changes and traveller reports                     */
/* ------------------------------------------------------------------ */

/** An official rule change. Must link to the official source announcing it. */
export const RuleChangeSchema = z.strictObject({
  date: isoDate,
  /** Destination id, e.g. "thailand". */
  destinationId: slugId,
  /** One or two plain sentences: what changed and from when. */
  text: z.string().min(10),
  sourceUrl: httpsUrl,
});

/** A traveller's report from the border: personal experience, NOT an official rule. */
export const BorderReportSchema = z.strictObject({
  date: isoDate,
  destinationId: slugId,
  /** Where it happened, e.g. "Bangkok Suvarnabhumi (BKK)". */
  place: z.string().min(2),
  text: z.string().min(10),
});

export const UpdatesFileSchema = z.strictObject({
  $schema: z.string().optional(),
  ruleChanges: z.array(RuleChangeSchema),
  borderReports: z.array(BorderReportSchema),
});

/* ------------------------------------------------------------------ */
/* TypeScript types (generated from the rules above)                   */
/* ------------------------------------------------------------------ */

export type Passport = z.infer<typeof PassportSchema>;
export type Destination = z.infer<typeof DestinationSchema>;
export type Rule = z.infer<typeof RuleSchema>;
export type Status = (typeof STATUSES)[number];
export type ArrivalCard = Destination['arrivalCard'];
export type RuleChange = z.infer<typeof RuleChangeSchema>;
export type BorderReport = z.infer<typeof BorderReportSchema>;
