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
  '.gov.vn', // Vietnam
  '.go.kr', // South Korea
  '.gov.my', // Malaysia
  '.go.id', // Indonesia
  '.gov.ph', // Philippines
  '.gov.kh', // Cambodia
  '.gov.tw', // Taiwan
  '.gov.hk', // Hong Kong SAR
  '.gov.uk', // United Kingdom
  '.gov.in', // India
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

export const REGIONS = ['africa', 'americas', 'asia', 'europe', 'oceania', 'other'] as const;

/**
 * Group tags a passport can belong to. Visa policies can list a tag (e.g. "eu")
 * instead of every member. Keep memberships accurate: a wrong tag changes
 * the answer for every destination that uses it.
 */
export const GROUP_TAGS = ['eu', 'schengen', 'eea', 'asean', 'gcc', 'commonwealth'] as const;

export const PassportSchema = z.strictObject({
  /** Short id used in the policy lists: ISO 3166-1 alpha-2 where possible ("gb"), or e.g. "gb-bno". */
  id: slugId,
  /** English name, e.g. "United Kingdom". */
  name: z.string().min(2),
  /** Used in links: /<slug>-passport/japan/ (e.g. "united-kingdom"). Must NOT end in "-passport". */
  slug: slugId.refine((s) => !s.endsWith('-passport'), 'Write the slug without "-passport" (it is added to links)'),
  /** Other names people search for: "UK", "Britain". Used by the passport search box. */
  commonAliases: z.array(z.string().min(1)),
  region: z.enum(REGIONS),
  /** Group tags this passport belongs to (see GROUP_TAGS). */
  groups: z.array(z.enum(GROUP_TAGS)),
  /**
   * "national" = an ordinary passport. "special_document" = refugee travel documents,
   * stateless persons' documents, UN laissez-passer… These always get the honest
   * answer "check with the embassy" for every destination.
   */
  kind: z.enum(['national', 'special_document']),
  /** Optional wording for titles, e.g. "refugee travel document holders". Default: "<name> passport holders". */
  holderLabel: z.string().min(2).optional(),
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
  'check_with_embassy',
] as const;

/** Fields every visa rule has (groups, special cases, the default, concessions). */
const ruleFields = {
  status: z.enum(STATUSES),
  /** Longest stay allowed, in days. null = depends on the visa you are given. */
  maxStayDays: z.number().int().positive().nullable(),
  /** One or two sentences: what the traveller must do. */
  actionText: z.string().min(5),
  /** Extra details, exceptions and caveats (can be empty ""). */
  notes: z.string(),
  /** The official page this rule comes from. */
  sourceUrl: httpsUrl,
  /**
   * IMPORTANT: true ONLY after a human has checked this rule against the
   * official source. Claude must never set this to true.
   */
  verified: z.boolean(),
  /** Date a human last checked the rule (YYYY-MM-DD), or null if never. */
  lastVerified: isoDate.nullable(),
  /** For temporary rules: the last day the rule applies (YYYY-MM-DD). Shown as "This rule ends on …". */
  expiresOn: isoDate.nullable().optional(),
};

/** A verified rule must have a check date. */
function verifiedNeedsDate(rule: { verified: boolean; lastVerified: string | null }, ctx: z.RefinementCtx) {
  if (rule.verified && !rule.lastVerified) {
    ctx.addIssue({ code: 'custom', path: ['lastVerified'], message: 'A verified rule needs a lastVerified date (YYYY-MM-DD)' });
  }
}

/** A list of passports: passport ids ("gb") and/or group tags ("eu"). */
const passportList = z.array(slugId).min(1);

/** The rule for everyone not listed anywhere else. */
export const DefaultRuleSchema = z.strictObject(ruleFields).superRefine(verifiedNeedsDate);

/** One published list, e.g. "visa-free for 30 days: …". A passport may appear in only ONE group. */
export const PolicyGroupSchema = z
  .strictObject({
    id: slugId,
    /** Heading on the country overview page, e.g. "Visa-free for up to 30 days". */
    label: z.string().min(3),
    passports: passportList,
    ...ruleFields,
  })
  .superRefine(verifiedNeedsDate);

/**
 * One-off arrangements checked BEFORE the groups: the destination's own citizens,
 * Hong Kong / Macao / mainland China / Taiwan entry permits, temporary trial schemes.
 */
export const SpecialRuleSchema = z
  .strictObject({
    id: slugId,
    label: z.string().min(3),
    passports: passportList,
    ...ruleFields,
  })
  .superRefine(verifiedNeedsDate);

/**
 * "I also hold …" concessions: e.g. Indian nationals holding a valid US visa may
 * enter visa-free. Shown as extra information; they never replace the main rule.
 */
export const ConcessionSchema = z
  .strictObject({
    id: slugId,
    /** Extra documents that unlock it (any one is enough): ids from src/lib/extra-docs.ts. */
    requiresAny: z.array(slugId).min(1),
    /** Who it applies to: passport ids and/or group tags. */
    appliesTo: passportList,
    ...ruleFields,
  })
  .superRefine(verifiedNeedsDate);

export const VisaPolicySchema = z.strictObject({
  groups: z.array(PolicyGroupSchema),
  default: DefaultRuleSchema,
  special: z.array(SpecialRuleSchema),
  concessions: z.array(ConcessionSchema).optional(),
});

export const DestinationSchema = z
  .strictObject({
    $schema: z.string().optional(),
    /** Must match the file name: thailand.json -> "thailand". Also used in links (/thailand/). */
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
    sources: z
      .array(
        z.strictObject({
          title: z.string().min(2),
          url: httpsUrl,
          /** true = this link was a starting point and still needs confirming by a human. */
          toConfirm: z.boolean().optional(),
        }),
      )
      .min(1),
    /** Date a human last checked the country-level info, or null. */
    lastVerified: isoDate.nullable(),

    /** Visa rules, stored the way governments publish them. Lookup: special → groups → default. */
    visaPolicy: VisaPolicySchema,
    /**
     * Passports we are NOT sure about for this destination. They are left out of every
     * group (so they get the default rule) and the site shows a clear "not yet confirmed" warning.
     */
    needsCheck: z.array(slugId),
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
    if (dest.id.endsWith('-passport')) {
      ctx.addIssue({ code: 'custom', path: ['id'], message: 'A destination id must not end in "-passport"' });
    }
  });

/* ------------------------------------------------------------------ */
/* changes.json: official rule changes                                 */
/* ------------------------------------------------------------------ */

/** One official rule change. Shown on /rule-changes/, the home page, the country pages and the RSS feed. */
export const RuleChangeSchema = z.strictObject({
  /** Unique, never reused (also the RSS item id), e.g. "2026-11-thailand-tdac". */
  id: slugId,
  /** Date the change was announced or took effect (YYYY-MM-DD). */
  date: isoDate,
  /** Destination id, e.g. "thailand" (must match a file in data/destinations/). */
  country: slugId,
  /** Short headline. */
  title: z.string().min(5),
  /** One to three plain sentences: what changed, for whom, from when. */
  detail: z.string().min(10),
  /** The official page announcing the change. */
  sourceUrl: httpsUrl,
  /** true ONLY after a human has checked it against the source. Claude must never set this. */
  verified: z.boolean(),
});

export const ChangesFileSchema = z.strictObject({
  $schema: z.string().optional(),
  changes: z.array(RuleChangeSchema),
});

/* ------------------------------------------------------------------ */
/* reports.json: traveller reports from the border                     */
/* ------------------------------------------------------------------ */

/** A traveller's experience at a border: personal experience, NOT an official rule. */
export const BorderReportSchema = z.strictObject({
  id: slugId,
  /** Date of the crossing (YYYY-MM-DD). */
  date: isoDate,
  /** Destination id, e.g. "japan". */
  country: slugId,
  /** Where it happened, e.g. "Bangkok Suvarnabhumi Airport (BKK)". */
  place: z.string().min(2),
  /** What happened, in the traveller's words (edited for length and privacy). */
  text: z.string().min(10),
  /** Only approved reports are shown on the site. */
  approved: z.boolean(),
});

export const ReportsFileSchema = z.strictObject({
  $schema: z.string().optional(),
  reports: z.array(BorderReportSchema),
});

/* ------------------------------------------------------------------ */
/* TypeScript types (generated from the rules above)                   */
/* ------------------------------------------------------------------ */

export type Passport = z.infer<typeof PassportSchema>;
export type Destination = z.infer<typeof DestinationSchema>;
export type VisaPolicy = z.infer<typeof VisaPolicySchema>;
export type PolicyGroup = z.infer<typeof PolicyGroupSchema>;
export type SpecialRule = z.infer<typeof SpecialRuleSchema>;
export type DefaultRule = z.infer<typeof DefaultRuleSchema>;
export type Concession = z.infer<typeof ConcessionSchema>;
export type GroupTag = (typeof GROUP_TAGS)[number];
export type Status = (typeof STATUSES)[number];
export type ArrivalCard = Destination['arrivalCard'];
export type RuleChange = z.infer<typeof RuleChangeSchema>;
export type BorderReport = z.infer<typeof BorderReportSchema>;
