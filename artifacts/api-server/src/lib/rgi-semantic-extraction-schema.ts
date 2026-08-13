/** Offline semantic description only. This schema never decides relevance or eligibility. */
export const RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION =
  "rgi-semantic-event-extraction-v1" as const;
export const RGI_SEMANTIC_EXTRACTION_PROMPT_VERSION =
  "rgi-semantic-event-extraction-prompt-v1" as const;
export const SEMANTIC_HASH_DOMAIN = "rgi-semantic-canonical-json-v1" as const;
export const SUPPLIED_TEXT_HASH_DOMAIN =
  "rgi-semantic-supplied-utf8-v1" as const;
export const NORMALIZED_TEXT_HASH_DOMAIN =
  "rgi-semantic-normalized-utf8-v1" as const;

export const EVENT_STATES = [
  "completed",
  "ongoing",
  "pending",
  "planned",
  "observed-condition",
] as const;
export type SemanticEventState = (typeof EVENT_STATES)[number];

export const ASSERTION_STATUSES = [
  "direct-assertion",
  "attributed-report",
  "allegation",
  "denial",
  "proposal",
  "recommendation",
  "modal",
  "conditional",
  "hypothetical",
] as const;
export type SemanticAssertionStatus = (typeof ASSERTION_STATUSES)[number];

export const DISCOURSE_ROLES = [
  "news-event",
  "commentary",
  "analysis",
  "historical-context",
  "background",
] as const;
export type SemanticDiscourseRole = (typeof DISCOURSE_ROLES)[number];

export const NO_EVENT_REASON_CODES = [
  "no-supported-event",
  "commentary-only",
  "analysis-only",
  "historical-context-only",
  "insufficient-evidence",
] as const;
export type NoEventReasonCode = (typeof NO_EVENT_REASON_CODES)[number];

export type SemanticEvidenceFieldInput = Readonly<{
  sourceField: string;
  text: string;
}>;

export type SemanticSourceItemInput = Readonly<{
  sourceItemId: string;
  fields: readonly SemanticEvidenceFieldInput[];
}>;

export type SemanticExtractionCandidateInput = Readonly<{
  candidateId: string;
  sourceItems: readonly SemanticSourceItemInput[];
}>;

/**
 * One mapping segment maps normalized UTF-16 code units to the exact supplied
 * UTF-16 range that produced them. Segments are ordered, non-overlapping, and
 * cover every normalized code unit. A mapped span is the union of its segments.
 */
export type NormalizationMapSegment = Readonly<{
  normalizedStart: number;
  normalizedEnd: number;
  suppliedStart: number;
  suppliedEnd: number;
}>;

export type SemanticBulletin = Readonly<{
  bulletinId: string;
  sourceItemId: string;
  sourceItemOrdinal: number;
  sourceField: string;
  fieldOrdinal: number;
  bulletinOrdinal: number;
  order: number;
  suppliedFieldStart: number;
  suppliedFieldEnd: number;
  suppliedText: string;
  suppliedTextHashDomain: typeof SUPPLIED_TEXT_HASH_DOMAIN;
  suppliedTextSha256: string;
  normalizedText: string;
  normalizedTextHashDomain: typeof NORMALIZED_TEXT_HASH_DOMAIN;
  normalizedTextSha256: string;
  normalizationMap: readonly NormalizationMapSegment[];
}>;

export type CanonicalSemanticExtractionInput = Readonly<{
  schemaVersion: typeof RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION;
  promptVersion: string;
  hashDomain: typeof SEMANTIC_HASH_DOMAIN;
  candidateId: string;
  sourceItemIds: readonly string[];
  bulletins: readonly SemanticBulletin[];
  inputCanonicalSha256: string;
}>;

/** All offsets are JavaScript/TypeScript UTF-16 code-unit offsets. */
export type SemanticEvidenceSpan = Readonly<{
  bulletinId: string;
  start: number;
  end: number;
  exactText: string;
}>;

export type SuppliedEvidenceRange = Readonly<{
  bulletinId: string;
  sourceItemId: string;
  sourceField: string;
  /** UTF-16 offsets in the complete supplied source field. */
  suppliedStart: number;
  suppliedEnd: number;
  exactSuppliedText: string;
}>;

export type SupportedSemanticRole = Readonly<{
  text: string;
  span: SemanticEvidenceSpan;
}>;

export type SemanticPropositionRoles = Readonly<{
  actor: SupportedSemanticRole | null;
  reporter: SupportedSemanticRole | null;
  actionOwner: SupportedSemanticRole | null;
  causalActor: SupportedSemanticRole | null;
  affectedParty: SupportedSemanticRole | null;
  action: SupportedSemanticRole;
  object: SupportedSemanticRole | null;
  timeReference: SupportedSemanticRole | null;
}>;

/**
 * A proposition describes the embedded real-world event or condition. Its
 * eventState belongs to that embedded event; assertionStatus says how the
 * source presents it. Reporting, denial, recommendation, and request speech
 * acts require a separate proposition when they are themselves extracted.
 */
export type SemanticProposition = Readonly<{
  propositionId: string;
  sourceItemId: string;
  evidenceSpans: readonly SemanticEvidenceSpan[];
  roles: SemanticPropositionRoles;
  eventState: SemanticEventState;
  assertionStatus: SemanticAssertionStatus;
  discourseRole: SemanticDiscourseRole;
}>;

export type StructuredNoEventReason = Readonly<{
  code: NoEventReasonCode;
  detail: string;
}>;

export type SemanticProviderCandidateOutput = Readonly<{
  schemaVersion: typeof RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION;
  promptVersion: string;
  propositions: readonly SemanticProposition[];
  noEventReason: StructuredNoEventReason | null;
}>;

export type OfflineProviderAudit = Readonly<{
  providerId: "fixture-provider";
  modelId: "offline-fixture-v1";
  parsedResponseCanonicalSha256: string;
  attempt: 1;
  offline: true;
  fixtureId: string;
}>;

export type ValidatedSemanticExtraction = Readonly<{
  schemaVersion: typeof RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION;
  promptVersion: string;
  hashDomain: typeof SEMANTIC_HASH_DOMAIN;
  candidateId: string;
  inputCanonicalSha256: string;
  propositions: readonly SemanticProposition[];
  noEventReason: StructuredNoEventReason | null;
  suppliedEvidenceRanges: Readonly<
    Record<string, readonly SuppliedEvidenceRange[]>
  >;
  providerAudit: OfflineProviderAudit;
  resultCanonicalSha256: string;
}>;
