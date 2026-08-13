import {
  ASSERTION_STATUSES,
  DISCOURSE_ROLES,
  EVENT_STATES,
  NO_EVENT_REASON_CODES,
  RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION,
  SEMANTIC_HASH_DOMAIN,
  type CanonicalSemanticExtractionInput,
  type OfflineProviderAudit,
  type SemanticAssertionStatus,
  type SemanticEvidenceSpan,
  type SemanticEventState,
  type SemanticProposition,
  type SemanticProviderCandidateOutput,
  type SupportedSemanticRole,
  type SuppliedEvidenceRange,
  type ValidatedSemanticExtraction,
} from "./rgi-semantic-extraction-schema";
import {
  mapNormalizedSpanToSuppliedRange,
  normalizedSemanticTextSha256,
  normalizeSemanticBulletinWithMap,
  semanticBulletinId,
  suppliedSemanticTextSha256,
} from "./rgi-semantic-extractor";

export const SEMANTIC_VALIDATION_CODES = [
  "UNKNOWN_SCHEMA_VERSION",
  "UNKNOWN_FIELD",
  "INVALID_ENUM",
  "SCHEMA_PARSE_FAILED",
  "INVALID_HASH",
  "SUPPLIED_TEXT_HASH_MISMATCH",
  "NORMALIZED_TEXT_MISMATCH",
  "NORMALIZED_TEXT_HASH_MISMATCH",
  "NORMALIZATION_MAP_MISMATCH",
  "INVALID_MAPPING_ORDER",
  "INCOMPLETE_NORMALIZED_COVERAGE",
  "OVERLAPPING_NORMALIZED_SEGMENTS",
  "INVALID_SUPPLIED_RANGE",
  "BULLETIN_ID_MISMATCH",
  "SOURCE_HIERARCHY_MISMATCH",
  "UNKNOWN_SOURCE_ITEM",
  "UNKNOWN_BULLETIN",
  "INVALID_SPAN",
  "EXACT_TEXT_MISMATCH",
  "CROSS_SOURCE_ITEM_EVIDENCE",
  "DISALLOWED_CROSS_BULLETIN_COMPOSITION",
  "ROLE_OUTSIDE_PROPOSITION",
  "ROLE_TEXT_MISMATCH",
  "EMPTY_ACTION",
  "DUPLICATE_PROPOSITION_ID",
  "DUPLICATE_PROPOSITION",
  "FORBIDDEN_SCORING_FIELD",
  "MALFORMED_ZERO_EVENT",
  "PARSED_RESPONSE_HASH_MISMATCH",
  "INVALID_OFFLINE_PROVIDER_METADATA",
  "PROVIDER_FAILURE",
] as const;
export type SemanticValidationCode = (typeof SEMANTIC_VALIDATION_CODES)[number];

export type SemanticValidationIssue = Readonly<{
  code: SemanticValidationCode;
  path: string;
  detail: string;
}>;

export type SemanticValidationResult =
  | Readonly<{ ok: true; value: ValidatedSemanticExtraction }>
  | Readonly<{
      ok: false;
      issues: readonly SemanticValidationIssue[];
      propositions: readonly [];
    }>;

const FORBIDDEN_FIELDS = new Set([
  "score",
  "scores",
  "relevanceScore",
  "editorialRelevance",
  "evidenceConfidence",
  "professorFit",
  "rank",
  "ranking",
  "shortlist",
  "cluster",
  "clusterId",
  "frameEligible",
]);
const TOP_LEVEL_KEYS = new Set([
  "schemaVersion",
  "promptVersion",
  "propositions",
  "noEventReason",
]);
const PROPOSITION_KEYS = new Set([
  "propositionId",
  "sourceItemId",
  "evidenceSpans",
  "roles",
  "eventState",
  "assertionStatus",
  "discourseRole",
]);
const ROLE_KEYS = new Set([
  "actor",
  "reporter",
  "actionOwner",
  "causalActor",
  "affectedParty",
  "action",
  "object",
  "timeReference",
]);
const SUPPORTED_ROLE_KEYS = new Set(["text", "span"]);
const SPAN_KEYS = new Set(["bulletinId", "start", "end", "exactText"]);
const NO_EVENT_KEYS = new Set(["code", "detail"]);

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function issue(
  issues: SemanticValidationIssue[],
  code: SemanticValidationCode,
  path: string,
  detail: string,
): void {
  issues.push({ code, path, detail });
}

function addUnknownKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  path: string,
  issues: SemanticValidationIssue[],
): void {
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_FIELDS.has(key))
      issue(
        issues,
        "FORBIDDEN_SCORING_FIELD",
        `${path}.${key}`,
        "Scoring, ranking, eligibility, and clustering fields are forbidden.",
      );
    else if (!allowed.has(key))
      issue(issues, "UNKNOWN_FIELD", `${path}.${key}`, "Unknown field.");
  }
}

function findForbiddenFields(
  value: unknown,
  path: string,
  issues: SemanticValidationIssue[],
): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) =>
      findForbiddenFields(item, `${path}[${index}]`, issues),
    );
  } else if (object(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_FIELDS.has(key))
        issue(
          issues,
          "FORBIDDEN_SCORING_FIELD",
          `${path}.${key}`,
          "Forbidden semantic-extraction field.",
        );
      findForbiddenFields(child, `${path}.${key}`, issues);
    }
  }
}

function parseSpan(
  value: unknown,
  path: string,
  issues: SemanticValidationIssue[],
): SemanticEvidenceSpan | null {
  if (!object(value)) {
    issue(issues, "SCHEMA_PARSE_FAILED", path, "Span must be an object.");
    return null;
  }
  addUnknownKeys(value, SPAN_KEYS, path, issues);
  if (
    typeof value.bulletinId !== "string" ||
    !Number.isInteger(value.start) ||
    !Number.isInteger(value.end) ||
    typeof value.exactText !== "string"
  ) {
    issue(issues, "SCHEMA_PARSE_FAILED", path, "Malformed span fields.");
    return null;
  }
  return value as SemanticEvidenceSpan;
}

function parseRole(
  value: unknown,
  path: string,
  issues: SemanticValidationIssue[],
  nullable = true,
): SupportedSemanticRole | null {
  if (value === null && nullable) return null;
  if (!object(value)) {
    issue(issues, "SCHEMA_PARSE_FAILED", path, "Role must be supported.");
    return null;
  }
  addUnknownKeys(value, SUPPORTED_ROLE_KEYS, path, issues);
  const span = parseSpan(value.span, `${path}.span`, issues);
  if (typeof value.text !== "string" || !span) {
    issue(issues, "SCHEMA_PARSE_FAILED", path, "Malformed role.");
    return null;
  }
  return { text: value.text, span };
}

function parseProposition(
  value: unknown,
  path: string,
  issues: SemanticValidationIssue[],
): SemanticProposition | null {
  if (!object(value)) {
    issue(issues, "SCHEMA_PARSE_FAILED", path, "Expected proposition object.");
    return null;
  }
  addUnknownKeys(value, PROPOSITION_KEYS, path, issues);
  if (
    typeof value.propositionId !== "string" ||
    !value.propositionId ||
    typeof value.sourceItemId !== "string" ||
    !value.sourceItemId ||
    !Array.isArray(value.evidenceSpans) ||
    !object(value.roles)
  ) {
    issue(issues, "SCHEMA_PARSE_FAILED", path, "Malformed proposition.");
    return null;
  }
  addUnknownKeys(value.roles, ROLE_KEYS, `${path}.roles`, issues);
  if (!EVENT_STATES.includes(value.eventState as SemanticEventState))
    issue(issues, "INVALID_ENUM", `${path}.eventState`, "Unknown state.");
  if (!ASSERTION_STATUSES.includes(value.assertionStatus as never))
    issue(
      issues,
      "INVALID_ENUM",
      `${path}.assertionStatus`,
      "Unknown assertion.",
    );
  if (!DISCOURSE_ROLES.includes(value.discourseRole as never))
    issue(
      issues,
      "INVALID_ENUM",
      `${path}.discourseRole`,
      "Unknown discourse role.",
    );
  const evidenceSpans = value.evidenceSpans
    .map((span, index) =>
      parseSpan(span, `${path}.evidenceSpans[${index}]`, issues),
    )
    .filter((span): span is SemanticEvidenceSpan => Boolean(span));
  const roles = {
    actor: parseRole(value.roles.actor, `${path}.roles.actor`, issues),
    reporter: parseRole(value.roles.reporter, `${path}.roles.reporter`, issues),
    actionOwner: parseRole(
      value.roles.actionOwner,
      `${path}.roles.actionOwner`,
      issues,
    ),
    causalActor: parseRole(
      value.roles.causalActor,
      `${path}.roles.causalActor`,
      issues,
    ),
    affectedParty: parseRole(
      value.roles.affectedParty,
      `${path}.roles.affectedParty`,
      issues,
    ),
    action: parseRole(
      value.roles.action,
      `${path}.roles.action`,
      issues,
      false,
    ),
    object: parseRole(value.roles.object, `${path}.roles.object`, issues),
    timeReference: parseRole(
      value.roles.timeReference,
      `${path}.roles.timeReference`,
      issues,
    ),
  };
  if (!roles.action) return null;
  return {
    propositionId: value.propositionId,
    sourceItemId: value.sourceItemId,
    evidenceSpans,
    roles: roles as SemanticProposition["roles"],
    eventState: value.eventState as SemanticEventState,
    assertionStatus: value.assertionStatus as SemanticAssertionStatus,
    discourseRole: value.discourseRole as SemanticProposition["discourseRole"],
  };
}

function validateSpan(
  span: SemanticEvidenceSpan,
  sourceItemId: string,
  input: CanonicalSemanticExtractionInput,
  path: string,
  issues: SemanticValidationIssue[],
): void {
  const bulletin = input.bulletins.find(
    (item) => item.bulletinId === span.bulletinId,
  );
  if (!bulletin) {
    issue(issues, "UNKNOWN_BULLETIN", path, "Unknown bulletin.");
    return;
  }
  if (bulletin.sourceItemId !== sourceItemId)
    issue(
      issues,
      "CROSS_SOURCE_ITEM_EVIDENCE",
      path,
      "A proposition may use exactly one source item.",
    );
  if (
    span.start < 0 ||
    span.end <= span.start ||
    span.end > bulletin.normalizedText.length
  ) {
    issue(issues, "INVALID_SPAN", path, "Invalid UTF-16 offsets.");
    return;
  }
  if (bulletin.normalizedText.slice(span.start, span.end) !== span.exactText)
    issue(issues, "EXACT_TEXT_MISMATCH", path, "Span text mismatch.");
}

function contains(
  outer: SemanticEvidenceSpan,
  inner: SemanticEvidenceSpan,
): boolean {
  return (
    outer.bulletinId === inner.bulletinId &&
    outer.start <= inner.start &&
    outer.end >= inner.end
  );
}

function normalizedRoleText(role: SupportedSemanticRole | null): string {
  return role?.text.normalize("NFKC").toLocaleLowerCase("en-US").trim() ?? "";
}

/**
 * Conservative deterministic duplicate key. It joins normalized semantic
 * fields and source item, but includes material time, object, assertion, and
 * discourse distinctions. It deliberately does not use similarity.
 */
function duplicateKey(proposition: SemanticProposition): string {
  return JSON.stringify({
    sourceItemId: proposition.sourceItemId,
    actor: normalizedRoleText(proposition.roles.actor),
    reporter: normalizedRoleText(proposition.roles.reporter),
    owner: normalizedRoleText(proposition.roles.actionOwner),
    causalActor: normalizedRoleText(proposition.roles.causalActor),
    affectedParty: normalizedRoleText(proposition.roles.affectedParty),
    action: normalizedRoleText(proposition.roles.action),
    object: normalizedRoleText(proposition.roles.object),
    time: normalizedRoleText(proposition.roles.timeReference),
    state: proposition.eventState,
    assertion: proposition.assertionStatus,
    discourse: proposition.discourseRole,
  });
}

export function validateSemanticProviderOutput(input: {
  canonicalInput: CanonicalSemanticExtractionInput;
  response: unknown;
  providerDeclaredParsedResponseCanonicalSha256: string;
  providerAudit: OfflineProviderAudit;
  hash: (value: unknown) => string;
}): SemanticValidationResult {
  const issues: SemanticValidationIssue[] = [];
  const sha256 = /^[0-9a-f]{64}$/;
  const inputCore = {
    schemaVersion: input.canonicalInput.schemaVersion,
    promptVersion: input.canonicalInput.promptVersion,
    hashDomain: input.canonicalInput.hashDomain,
    candidateId: input.canonicalInput.candidateId,
    sourceItemIds: input.canonicalInput.sourceItemIds,
    bulletins: input.canonicalInput.bulletins,
  };
  if (
    input.canonicalInput.hashDomain !== SEMANTIC_HASH_DOMAIN ||
    !sha256.test(input.canonicalInput.inputCanonicalSha256) ||
    input.hash(inputCore) !== input.canonicalInput.inputCanonicalSha256
  )
    issue(
      issues,
      "INVALID_HASH",
      "$.canonicalInput",
      "Invalid canonical input hash.",
    );
  const hierarchyFields = new Map<
    string,
    {
      sourceField: string;
      nextBulletinOrdinal: number;
      previousFieldEnd: number;
    }
  >();
  for (const [index, bulletin] of input.canonicalInput.bulletins.entries()) {
    const path = `$.canonicalInput.bulletins[${index}]`;
    const reconstructed = normalizeSemanticBulletinWithMap(
      bulletin.suppliedText,
    );
    if (
      suppliedSemanticTextSha256(bulletin.suppliedText) !==
      bulletin.suppliedTextSha256
    )
      issue(
        issues,
        "SUPPLIED_TEXT_HASH_MISMATCH",
        path,
        "Supplied-text hash mismatch.",
      );
    if (reconstructed.normalizedText !== bulletin.normalizedText)
      issue(
        issues,
        "NORMALIZED_TEXT_MISMATCH",
        path,
        "Declared normalization differs from reconstructed full-string NFKC.",
      );
    if (
      normalizedSemanticTextSha256(reconstructed.normalizedText) !==
      bulletin.normalizedTextSha256
    )
      issue(
        issues,
        "NORMALIZED_TEXT_HASH_MISMATCH",
        path,
        "Normalized-text hash mismatch.",
      );
    if (
      JSON.stringify(reconstructed.normalizationMap) !==
      JSON.stringify(bulletin.normalizationMap)
    )
      issue(
        issues,
        "NORMALIZATION_MAP_MISMATCH",
        path,
        "Declared map differs from reconstructed map.",
      );
    let expectedNormalizedStart = 0;
    let previousSuppliedEnd = 0;
    for (const [segmentIndex, segment] of bulletin.normalizationMap.entries()) {
      const segmentPath = `${path}.normalizationMap[${segmentIndex}]`;
      if (segment.normalizedStart < expectedNormalizedStart)
        issue(
          issues,
          "OVERLAPPING_NORMALIZED_SEGMENTS",
          segmentPath,
          "Normalized mapping segments overlap.",
        );
      if (segment.normalizedStart > expectedNormalizedStart)
        issue(
          issues,
          "INCOMPLETE_NORMALIZED_COVERAGE",
          segmentPath,
          "Normalized mapping has a gap.",
        );
      if (
        segment.normalizedEnd <= segment.normalizedStart ||
        segment.normalizedEnd > bulletin.normalizedText.length
      )
        issue(
          issues,
          "INVALID_MAPPING_ORDER",
          segmentPath,
          "Invalid normalized mapping order.",
        );
      if (
        segment.suppliedStart < 0 ||
        segment.suppliedEnd <= segment.suppliedStart ||
        segment.suppliedEnd > bulletin.suppliedText.length
      )
        issue(
          issues,
          "INVALID_SUPPLIED_RANGE",
          segmentPath,
          "Invalid supplied range.",
        );
      if (segment.suppliedStart < previousSuppliedEnd)
        issue(
          issues,
          "INVALID_MAPPING_ORDER",
          segmentPath,
          "Supplied mapping ranges overlap or regress.",
        );
      expectedNormalizedStart = segment.normalizedEnd;
      previousSuppliedEnd = segment.suppliedEnd;
    }
    if (expectedNormalizedStart !== bulletin.normalizedText.length)
      issue(
        issues,
        "INCOMPLETE_NORMALIZED_COVERAGE",
        `${path}.normalizationMap`,
        "Map does not cover all normalized text.",
      );
    if (
      bulletin.sourceItemOrdinal < 0 ||
      input.canonicalInput.sourceItemIds[bulletin.sourceItemOrdinal] !==
        bulletin.sourceItemId ||
      bulletin.fieldOrdinal < 0 ||
      bulletin.bulletinOrdinal < 0 ||
      bulletin.order !== index ||
      bulletin.suppliedFieldStart < 0 ||
      bulletin.suppliedFieldEnd - bulletin.suppliedFieldStart !==
        bulletin.suppliedText.length
    )
      issue(
        issues,
        "SOURCE_HIERARCHY_MISMATCH",
        path,
        "Invalid source hierarchy.",
      );
    const hierarchyKey = `${bulletin.sourceItemOrdinal}:${bulletin.fieldOrdinal}`;
    const hierarchy = hierarchyFields.get(hierarchyKey) ?? {
      sourceField: bulletin.sourceField,
      nextBulletinOrdinal: 0,
      previousFieldEnd: 0,
    };
    if (
      hierarchy.sourceField !== bulletin.sourceField ||
      hierarchy.nextBulletinOrdinal !== bulletin.bulletinOrdinal ||
      bulletin.suppliedFieldStart < hierarchy.previousFieldEnd
    )
      issue(
        issues,
        "SOURCE_HIERARCHY_MISMATCH",
        path,
        "Field identity, bulletin order, or supplied-field ranges are inconsistent.",
      );
    hierarchyFields.set(hierarchyKey, {
      sourceField: bulletin.sourceField,
      nextBulletinOrdinal: bulletin.bulletinOrdinal + 1,
      previousFieldEnd: bulletin.suppliedFieldEnd,
    });
    const expectedBulletinId = semanticBulletinId({
      candidateId: input.canonicalInput.candidateId,
      sourceItemId: bulletin.sourceItemId,
      sourceItemOrdinal: bulletin.sourceItemOrdinal,
      sourceField: bulletin.sourceField,
      fieldOrdinal: bulletin.fieldOrdinal,
      bulletinOrdinal: bulletin.bulletinOrdinal,
      order: bulletin.order,
      suppliedFieldStart: bulletin.suppliedFieldStart,
      suppliedFieldEnd: bulletin.suppliedFieldEnd,
      normalizedTextSha256: bulletin.normalizedTextSha256,
    });
    if (expectedBulletinId !== bulletin.bulletinId)
      issue(
        issues,
        "BULLETIN_ID_MISMATCH",
        `${path}.bulletinId`,
        "Invalid bulletin structural identity.",
      );
  }
  const recomputedResponseHash = input.hash(input.response);
  if (
    !sha256.test(input.providerDeclaredParsedResponseCanonicalSha256) ||
    input.providerDeclaredParsedResponseCanonicalSha256 !==
      input.providerAudit.parsedResponseCanonicalSha256 ||
    input.providerAudit.parsedResponseCanonicalSha256 !== recomputedResponseHash
  )
    issue(
      issues,
      "PARSED_RESPONSE_HASH_MISMATCH",
      "$.providerAudit.parsedResponseCanonicalSha256",
      "Declared, audited, and recomputed canonical parsed-response hashes differ.",
    );
  if (
    input.providerAudit.providerId !== "fixture-provider" ||
    input.providerAudit.modelId !== "offline-fixture-v1" ||
    input.providerAudit.attempt !== 1 ||
    input.providerAudit.offline !== true ||
    !input.providerAudit.fixtureId.trim()
  )
    issue(
      issues,
      "INVALID_OFFLINE_PROVIDER_METADATA",
      "$.providerAudit",
      "Invalid Phase 1 offline fixture metadata.",
    );

  findForbiddenFields(input.response, "$", issues);
  if (!object(input.response))
    return {
      ok: false,
      issues: [
        ...issues,
        { code: "SCHEMA_PARSE_FAILED", path: "$", detail: "Expected object." },
      ],
      propositions: [],
    };
  addUnknownKeys(input.response, TOP_LEVEL_KEYS, "$", issues);
  if (input.response.schemaVersion !== RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION)
    issue(
      issues,
      "UNKNOWN_SCHEMA_VERSION",
      "$.schemaVersion",
      "Unsupported schema.",
    );
  if (
    input.response.promptVersion !== input.canonicalInput.promptVersion ||
    !Array.isArray(input.response.propositions)
  )
    issue(issues, "SCHEMA_PARSE_FAILED", "$", "Malformed response header.");
  const propositions = (
    Array.isArray(input.response.propositions)
      ? input.response.propositions
      : []
  )
    .map((value, index) =>
      parseProposition(value, `$.propositions[${index}]`, issues),
    )
    .filter((value): value is SemanticProposition => Boolean(value));

  let noEventReason: SemanticProviderCandidateOutput["noEventReason"] = null;
  if (input.response.noEventReason !== null) {
    if (!object(input.response.noEventReason))
      issue(
        issues,
        "MALFORMED_ZERO_EVENT",
        "$.noEventReason",
        "Expected structured reason.",
      );
    else {
      addUnknownKeys(
        input.response.noEventReason,
        NO_EVENT_KEYS,
        "$.noEventReason",
        issues,
      );
      const { code, detail } = input.response.noEventReason;
      if (
        !NO_EVENT_REASON_CODES.includes(code as never) ||
        typeof detail !== "string" ||
        !detail.trim()
      )
        issue(
          issues,
          "MALFORMED_ZERO_EVENT",
          "$.noEventReason",
          "Incomplete reason.",
        );
      else noEventReason = { code: code as never, detail };
    }
  }
  if ((propositions.length === 0) !== Boolean(noEventReason))
    issue(
      issues,
      "MALFORMED_ZERO_EVENT",
      "$.noEventReason",
      "Zero propositions requires one reason; events require null.",
    );

  const ids = new Set<string>();
  const duplicates = new Map<string, SemanticProposition[]>();
  const suppliedEvidenceRanges: Record<string, SuppliedEvidenceRange[]> = {};
  propositions.forEach((proposition, index) => {
    const path = `$.propositions[${index}]`;
    if (!input.canonicalInput.sourceItemIds.includes(proposition.sourceItemId))
      issue(
        issues,
        "UNKNOWN_SOURCE_ITEM",
        `${path}.sourceItemId`,
        "Unknown source item.",
      );
    if (ids.has(proposition.propositionId))
      issue(
        issues,
        "DUPLICATE_PROPOSITION_ID",
        `${path}.propositionId`,
        "Duplicate ID.",
      );
    ids.add(proposition.propositionId);
    const key = duplicateKey(proposition);
    const priorEquivalent = duplicates.get(key) ?? [];
    const overlapsPrior = priorEquivalent.some((prior) =>
      prior.evidenceSpans.some((left) =>
        proposition.evidenceSpans.some(
          (right) =>
            left.bulletinId === right.bulletinId &&
            left.start < right.end &&
            right.start < left.end,
        ),
      ),
    );
    if (overlapsPrior)
      issue(
        issues,
        "DUPLICATE_PROPOSITION",
        path,
        "Duplicate semantic proposition.",
      );
    duplicates.set(key, [...priorEquivalent, proposition]);
    if (!proposition.evidenceSpans.length)
      issue(
        issues,
        "INVALID_SPAN",
        `${path}.evidenceSpans`,
        "Evidence is required.",
      );
    const bulletinIds = new Set(
      proposition.evidenceSpans.map((span) => span.bulletinId),
    );
    if (bulletinIds.size > 1) {
      const sourceItems = new Set(
        [...bulletinIds].map(
          (id) =>
            input.canonicalInput.bulletins.find((b) => b.bulletinId === id)
              ?.sourceItemId,
        ),
      );
      if (sourceItems.size > 1)
        issue(
          issues,
          "CROSS_SOURCE_ITEM_EVIDENCE",
          `${path}.evidenceSpans`,
          "Evidence spans cross source items.",
        );
      const bulletins = [...bulletinIds]
        .map((id) =>
          input.canonicalInput.bulletins.find((b) => b.bulletinId === id),
        )
        .filter(Boolean);
      const distinctFields = new Set(bulletins.map((b) => b!.fieldOrdinal));
      if (distinctFields.size < 2)
        issue(
          issues,
          "DISALLOWED_CROSS_BULLETIN_COMPOSITION",
          `${path}.evidenceSpans`,
          "Multiple bulletins from one field may not be composed.",
        );
    }
    proposition.evidenceSpans.forEach((span, spanIndex) => {
      validateSpan(
        span,
        proposition.sourceItemId,
        input.canonicalInput,
        `${path}.evidenceSpans[${spanIndex}]`,
        issues,
      );
      const bulletin = input.canonicalInput.bulletins.find(
        (b) => b.bulletinId === span.bulletinId,
      );
      if (
        bulletin &&
        span.start >= 0 &&
        span.end <= bulletin.normalizedText.length &&
        span.end > span.start
      ) {
        suppliedEvidenceRanges[proposition.propositionId] ??= [];
        suppliedEvidenceRanges[proposition.propositionId]!.push(
          mapNormalizedSpanToSuppliedRange(bulletin, span),
        );
      }
    });
    for (const [name, role] of Object.entries(proposition.roles)) {
      if (!role) continue;
      validateSpan(
        role.span,
        proposition.sourceItemId,
        input.canonicalInput,
        `${path}.roles.${name}.span`,
        issues,
      );
      if (role.text !== role.span.exactText)
        issue(
          issues,
          "ROLE_TEXT_MISMATCH",
          `${path}.roles.${name}.text`,
          "Role/span mismatch.",
        );
      if (!proposition.evidenceSpans.some((span) => contains(span, role.span)))
        issue(
          issues,
          "ROLE_OUTSIDE_PROPOSITION",
          `${path}.roles.${name}.span`,
          "Role evidence is outside proposition evidence.",
        );
    }
    if (!proposition.roles.action.text.trim())
      issue(
        issues,
        "EMPTY_ACTION",
        `${path}.roles.action`,
        "Action is required.",
      );
  });

  if (issues.length) return { ok: false, issues, propositions: [] };
  const core = {
    schemaVersion: RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION,
    promptVersion: input.canonicalInput.promptVersion,
    hashDomain: SEMANTIC_HASH_DOMAIN,
    candidateId: input.canonicalInput.candidateId,
    inputCanonicalSha256: input.canonicalInput.inputCanonicalSha256,
    propositions,
    noEventReason,
    suppliedEvidenceRanges,
    providerAudit: input.providerAudit,
  };
  return {
    ok: true,
    value: { ...core, resultCanonicalSha256: input.hash(core) },
  };
}
