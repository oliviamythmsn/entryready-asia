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

/** True if the text is a time zone this computer knows, e.g. "Asia/Singapore". */
export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
    return tz.includes('/');
  } catch {
    return false;
  }
}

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
  /** Extra details, exceptions and caveats (can be empty ""). Shown ONLY when notesSourceUrl is set. */
  notes: z.string(),
  /** The official page the notes come from. Without it the notes are not shown (check-data lists them). */
  notesSourceUrl: httpsUrl.optional(),
  /**
   * Optional conditions from the rule's own official source (sourceUrl), shown clearly with the
   * result, e.g. "ICAO-compliant ePassport required; others need a visa in advance".
   */
  conditions: z.array(z.string().min(5)).optional(),
  /** The official page this rule comes from. */
  sourceUrl: httpsUrl,
  /**
   * Optional: the official page where you actually APPLY (eVisa, online permit, e-VoA).
   * Shown as an "Apply on <domain>" button. Must be a government domain (look-alike
   * sites charge fees). Leave it out when unsure; check-data lists rules still missing one.
   */
  applyUrl: httpsUrl
    .refine((u) => isOfficialGovUrl(u), { message: 'applyUrl must be an official government site (see OFFICIAL_DOMAIN_SUFFIXES)' })
    .nullable()
    .optional(),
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
 * Kinds of document a traveller can add under "Other visas and residence":
 * visa (sticker or eVisa; student, work and tourist visas all count), residence card or
 * permit, permanent residence (e.g. a US green card).
 */
export const DOC_TYPES = ['visa', 'residence', 'permanent_residence'] as const;

/**
 * One kind of document a special rule accepts.
 * issuer: a country id from passports.json (e.g. "us"), or "schengen" (a visa or residence
 * card from any Schengen country counts).
 */
export const AcceptedDocumentSchema = z.strictObject({
  issuer: slugId,
  types: z.array(z.enum(DOC_TYPES)).min(1),
  /** Optional: the document must still be valid this many days after arrival (missing = valid on arrival). */
  minValidityDays: z.number().int().min(1).max(3650).optional(),
  /** Optional short note about this document (shown to travellers). */
  notes: z.string().optional(),
});

/**
 * Special rules for holders of another country's visa or residence card ("concessions" in the
 * data; the UI never uses that word). E.g. Indian passport + valid US visa → Taiwan online permit.
 * Applied only when the traveller adds a matching document valid long enough; the result names it.
 */
export const ConcessionSchema = z
  .strictObject({
    id: slugId,
    /** Who it applies to: passport ids and/or group tags. May be empty while every candidate is in needsCheck. */
    appliesTo: z.array(slugId),
    /** Passports that MIGHT qualify but are not confirmed: never applied; listed by check-data. */
    needsCheck: z.array(slugId),
    /** Any ONE of these documents is enough. */
    acceptedDocuments: z.array(AcceptedDocumentSchema).min(1),
    /** The result with a matching document. */
    effect: z.strictObject({
      status: z.enum(STATUSES),
      maxStayDays: z.number().int().positive().nullable(),
      actionText: z.string().min(5),
    }),
    /** Short plain-language conditions, e.g. "Visa must be valid on arrival". */
    conditions: z.array(z.string().min(5)).min(1),
    notes: z.string(),
    notesSourceUrl: httpsUrl.optional(),
    sourceUrl: httpsUrl,
    applyUrl: httpsUrl
      .refine((u) => isOfficialGovUrl(u), { message: 'applyUrl must be an official government site (see OFFICIAL_DOMAIN_SUFFIXES)' })
      .nullable()
      .optional(),
    verified: z.boolean(),
    lastVerified: isoDate.nullable(),
    expiresOn: isoDate.nullable().optional(),
  })
  .superRefine(verifiedNeedsDate)
  .superRefine((c, ctx) => {
    if (c.appliesTo.length === 0 && c.needsCheck.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['appliesTo'], message: 'List at least one passport in appliesTo or needsCheck' });
    }
    for (const id of c.needsCheck) {
      if (c.appliesTo.includes(id)) ctx.addIssue({ code: 'custom', path: ['needsCheck'], message: `"${id}" is in both appliesTo and needsCheck` });
    }
  });

/**
 * What a foreign RESIDENT of this destination needs to return (shown instead of
 * tourist rules when the traveller enters a residence permit issued by this destination).
 */
export const ReturningResidentSchema = z
  .strictObject({
    /** Which residence documents count (normally both kinds). */
    types: z.array(z.enum(DOC_TYPES)).min(1),
    actionText: z.string().min(5),
    /** Re-entry permit rules, in plain language. */
    reEntryPermit: z.string().min(5),
    /** Arrival card rules for residents. */
    arrivalCard: z.string().min(5),
    notes: z.string(),
    sourceUrl: httpsUrl,
    verified: z.boolean(),
    lastVerified: isoDate.nullable(),
  })
  .superRefine(verifiedNeedsDate);

/**
 * How a visa is applied for can depend on where the traveller LIVES (Japan's eVISA).
 * Used only when the passport's result is "visa_required". The site asks "Where do you live?"
 * (default: the passport country) and shows the matching route.
 */
const ResidenceRouteFields = {
  /** "Apply online before you go"-style status for the chip, steps and dates. */
  status: z.enum(['evisa', 'visa_required']),
  /** Plain verdict shown at the top, e.g. "Apply online for an eVisa". */
  verdict: z.string().min(5),
  actionText: z.string().min(5),
  /** Route-specific conditions (shown with the route). */
  conditions: z.array(z.string().min(5)).optional(),
  /** true = this route uses the eVisa, so the shared eVisa conditions are shown. */
  usesEvisa: z.boolean(),
};
export const ResidenceRoutesSchema = z
  .strictObject({
    routes: z
      .array(
        z.strictObject({
          id: slugId,
          /** Where the traveller lives: passport ids (countries / territories). */
          residence: z.array(slugId).min(1),
          /** Optional: only holders of these passports (e.g. Chinese nationals living in China). */
          nationals: z.array(slugId).optional(),
          ...ResidenceRouteFields,
        }),
      )
      .min(1),
    /** Everyone else. */
    fallback: z.strictObject(ResidenceRouteFields),
    /** Conditions shared by every eVisa route. */
    evisaConditions: z.array(z.string().min(5)),
    /** Scam warning shown with eVisa routes (look-alike sites). */
    warning: z.string().min(5),
    sourceUrl: httpsUrl,
    verified: z.boolean(),
    lastVerified: isoDate.nullable(),
  })
  .superRefine(verifiedNeedsDate);

export const VisaPolicySchema = z.strictObject({
  groups: z.array(PolicyGroupSchema),
  default: DefaultRuleSchema,
  special: z.array(SpecialRuleSchema),
  concessions: z.array(ConcessionSchema).optional(),
  residenceRoutes: ResidenceRoutesSchema.optional(),
});

export const DestinationSchema = z
  .strictObject({
    $schema: z.string().optional(),
    /** Must match the file name: thailand.json -> "thailand". Also used in links (/thailand/). */
    id: slugId,
    name: z.string().min(2),
    mainCity: z.string().min(2),

    /**
     * Airports where travellers arrive (at least one). Each has its own time zone, so countries
     * spanning several zones (Indonesia: WIB / WITA / WIT) get the right local times.
     */
    entryPoints: z
      .array(
        z.strictObject({
          id: slugId,
          /** Airport name, e.g. "Ngurah Rai International (Bali)". */
          name: z.string().min(3),
          /** Three-letter airport code, e.g. "DPS". */
          iata: z.string().regex(/^[A-Z]{3}$/, 'Three capital letters, e.g. "DPS"'),
          /** Short place name used in "Bali time", e.g. "Bali". */
          city: z.string().min(2),
          timezone: z.string().refine(isTimeZone, 'Must be an IANA time zone, e.g. "Asia/Makassar"'),
        }),
      )
      .min(1),
    /** The entry point chosen by default (the most popular one, e.g. Bali for Indonesia). */
    defaultEntryPoint: slugId,

    arrivalCard: z
      .strictObject({
        /** true = every traveller must file it. */
        required: z.boolean(),
        /** Name of the form, e.g. "Thailand Digital Arrival Card (TDAC)". Empty "" if there is none. */
        name: z.string(),
        /** Link to the OFFICIAL government form (must be a government domain), or null. */
        officialUrl: httpsUrl.nullable(),
        /**
         * When filing opens. null = no fixed window. Two kinds, NEVER converted into each other:
         *  - calendar_days: "within 3 days before arrival". Opens at 00:00 on a calendar day.
         *      includesArrivalDay: true  → opens on arrival date − (days − 1)
         *                          false → opens on arrival date − days
         *                          null  → not confirmed: the site uses the LATER date (same as true)
         *      systemTimezone: the zone the official system counts days in: an IANA zone, "entry_point"
         *                      (local time at the arrival airport), or null = not confirmed (the site then
         *                      uses the latest opening across the country's zones).
         *  - exact_hours: "within 72 hours before arrival". Opens exactly that many hours before.
         *  anchor: count from when you land ("arrival") or when your flight leaves ("departure").
         */
        window: z
          .discriminatedUnion('type', [
            z.strictObject({
              type: z.literal('calendar_days'),
              days: z.number().int().min(1).max(60),
              includesArrivalDay: z.boolean().nullable(),
              anchor: z.enum(['arrival', 'departure']),
              systemTimezone: z
                .string()
                .refine((v) => v === 'entry_point' || isTimeZone(v), 'An IANA time zone, "entry_point", or null')
                .nullable(),
            }),
            z.strictObject({
              type: z.literal('exact_hours'),
              hours: z.number().int().min(1).max(1440),
              anchor: z.enum(['arrival', 'departure']),
            }),
          ])
          .nullable(),
        /**
         * The window as written on the official site, copied word for word.
         * "" = not copied yet (the site then says so; check-data lists it).
         */
        officialWording: z.string(),
        /** Plain reason shown with Required / Optional, e.g. "Optional — you can use paper forms instead". */
        reason: z.string().optional(),
        /** Our own short notes (cost, exemptions…). Shown ONLY when notesSourceUrl is set. */
        notes: z.string(),
        notesSourceUrl: httpsUrl.optional(),
        /**
         * The government's OWN app for filing this card (optional). Add one ONLY when a government page
         * names it (sourceUrl, must be a government domain). Store links must be apps.apple.com /
         * play.google.com and should be the exact ones the government page links to. Look-alike apps exist.
         * verified/lastVerified: only the owner sets these, after checking the government page.
         */
        officialApp: z
          .strictObject({
            name: z.string().min(2),
            /** Plain note, e.g. "eTravel is one of the services inside the eGovPH app." */
            note: z.string().optional(),
            sourceUrl: httpsUrl.refine((u) => isOfficialGovUrl(u), {
              message: 'officialApp.sourceUrl must be a government page that names the app (see OFFICIAL_DOMAIN_SUFFIXES)',
            }),
            appStoreUrl: httpsUrl.refine((u) => new URL(u).hostname === 'apps.apple.com', { message: 'appStoreUrl must be on apps.apple.com' }).nullable(),
            googlePlayUrl: httpsUrl.refine((u) => new URL(u).hostname === 'play.google.com', { message: 'googlePlayUrl must be on play.google.com' }).nullable(),
            verified: z.boolean(),
            lastVerified: isoDate.nullable(),
          })
          .superRefine(verifiedNeedsDate)
          .optional(),
        /** true ONLY after a human checked the card and its window. Claude never sets this. */
        verified: z.boolean(),
        lastVerified: isoDate.nullable(),
      })
      .superRefine(verifiedNeedsDate),

    /** Announced future changes: shown as "Coming changes" with the date and source. */
    comingChanges: z
      .array(z.strictObject({ date: isoDate, text: z.string().min(5), sourceUrl: httpsUrl }))
      .optional(),

    /** Passport must be valid for this many months after arrival. 0 = for the whole stay. */
    passportValidityMonths: z.number().int().min(0).max(24),

    onwardTicket: z.strictObject({
      /** "required" = you must have one; "may_be_asked" = officers or airlines can ask; "not_required". */
      rule: z.enum(['required', 'may_be_asked', 'not_required']),
      notes: z.string(),
    }),

    proofOfFunds: z.string(),
    accommodationProof: z.string(),
    /**
     * Customs and medicine notes. A plain string is covered by the country-level lastVerified;
     * an object has its own official source and check (shown with its own badge).
     */
    customs: z.array(
      z.union([
        z.string().min(3),
        z
          .strictObject({ text: z.string().min(3), sourceUrl: httpsUrl, verified: z.boolean(), lastVerified: isoDate.nullable() })
          .superRefine(verifiedNeedsDate),
      ]),
    ),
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

    /** This destination's own id in passports.json (e.g. "jp" for japan.json): its residence permits make you a returning resident. */
    countryCode: slugId,
    /** Rules for foreign residents of this destination coming back. */
    returningResident: ReturningResidentSchema,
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
    const entryIds = dest.entryPoints.map((e) => e.id);
    if (new Set(entryIds).size !== entryIds.length) {
      ctx.addIssue({ code: 'custom', path: ['entryPoints'], message: 'Two entry points have the same id' });
    }
    if (!entryIds.includes(dest.defaultEntryPoint)) {
      ctx.addIssue({ code: 'custom', path: ['defaultEntryPoint'], message: `"${dest.defaultEntryPoint}" is not one of the entryPoints ids` });
    }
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
export type AcceptedDocument = z.infer<typeof AcceptedDocumentSchema>;
export type ReturningResident = z.infer<typeof ReturningResidentSchema>;
export type DocType = (typeof DOC_TYPES)[number];
export type GroupTag = (typeof GROUP_TAGS)[number];
export type Status = (typeof STATUSES)[number];
export type ArrivalCard = Destination['arrivalCard'];
export type RuleChange = z.infer<typeof RuleChangeSchema>;
export type BorderReport = z.infer<typeof BorderReportSchema>;
export type ResidenceRoutes = z.infer<typeof ResidenceRoutesSchema>;
export type CustomsItem = Destination['customs'][number];
