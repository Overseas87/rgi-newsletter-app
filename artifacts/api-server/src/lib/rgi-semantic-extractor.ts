import { createHash } from "node:crypto";
import type { CandidateJsonValue } from "./story-discovery-candidate-manifest";
import { toCandidateJsonValue } from "./story-discovery-candidate-manifest";
import type { SemanticExtractionProvider } from "./rgi-semantic-extraction-provider";
import {
  NORMALIZED_TEXT_HASH_DOMAIN,
  RGI_SEMANTIC_EXTRACTION_PROMPT_VERSION,
  RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION,
  SEMANTIC_HASH_DOMAIN,
  SUPPLIED_TEXT_HASH_DOMAIN,
  type CanonicalSemanticExtractionInput,
  type NormalizationMapSegment,
  type SemanticBulletin,
  type SemanticExtractionCandidateInput,
  type SemanticEvidenceSpan,
  type SuppliedEvidenceRange,
} from "./rgi-semantic-extraction-schema";
import {
  validateSemanticProviderOutput,
  type SemanticValidationResult,
} from "./rgi-semantic-extraction-validator";

function canonicalJson(value: CandidateJsonValue): string {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number")
    return Object.is(value, -0) ? "0" : String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    .join(",")}}`;
}

function domainHash(domain: string, representation: string): string {
  return createHash("sha256")
    .update(`${domain}\0`, "utf8")
    .update(representation, "utf8")
    .digest("hex");
}

/** SHA-256 of canonical JSON in the rgi-semantic-canonical-json-v1 domain. */
export function semanticExtractionSha256(value: unknown): string {
  return domainHash(
    SEMANTIC_HASH_DOMAIN,
    canonicalJson(toCandidateJsonValue(value)),
  );
}

export function suppliedSemanticTextSha256(value: string): string {
  return domainHash(SUPPLIED_TEXT_HASH_DOMAIN, value);
}

export function normalizedSemanticTextSha256(value: string): string {
  return domainHash(NORMALIZED_TEXT_HASH_DOMAIN, value);
}

type NormalizedWithMap = Readonly<{
  normalizedText: string;
  normalizationMap: readonly NormalizationMapSegment[];
}>;

function isWhitespace(value: string): boolean {
  return /^\s$/u.test(value);
}

/**
 * Applies the documented whitespace policy first, then performs standards-
 * correct full-string NFKC. Incremental prefix normalization is used only to
 * derive provenance. If later input changes an earlier normalized suffix, the
 * affected suffix becomes one conservative many-to-many mapping unit.
 */
export function normalizeSemanticBulletinWithMap(
  suppliedText: string,
): NormalizedWithMap {
  const whitespaceUnits: Array<{
    text: string;
    suppliedStart: number;
    suppliedEnd: number;
    whitespace: boolean;
    hasLineBreak: boolean;
  }> = [];
  let offset = 0;
  while (offset < suppliedText.length) {
    const start = offset;
    const first = String.fromCodePoint(suppliedText.codePointAt(offset)!);
    offset += first.length;
    if (isWhitespace(first)) {
      let hasLineBreak = first === "\r" || first === "\n";
      while (offset < suppliedText.length) {
        const next = String.fromCodePoint(suppliedText.codePointAt(offset)!);
        if (!isWhitespace(next)) break;
        hasLineBreak ||= next === "\r" || next === "\n";
        offset += next.length;
      }
      whitespaceUnits.push({
        text: hasLineBreak ? "\n" : " ",
        suppliedStart: start,
        suppliedEnd: offset,
        whitespace: true,
        hasLineBreak,
      });
      continue;
    }
    whitespaceUnits.push({
      text: first,
      suppliedStart: start,
      suppliedEnd: offset,
      whitespace: false,
      hasLineBreak: false,
    });
  }

  let intermediateText = "";
  const intermediateUnits: typeof whitespaceUnits = [];
  let pendingWhitespace: (typeof whitespaceUnits)[number] | null = null;
  const emitWhitespaceUnit = (unit: (typeof whitespaceUnits)[number]) => {
    if (!unit.text) return;
    intermediateText += unit.text;
    intermediateUnits.push(unit);
  };
  for (const unit of whitespaceUnits) {
    if (unit.whitespace) {
      if (intermediateText) {
        pendingWhitespace = pendingWhitespace
          ? {
              text:
                pendingWhitespace.hasLineBreak || unit.hasLineBreak
                  ? "\n"
                  : " ",
              suppliedStart: pendingWhitespace.suppliedStart,
              suppliedEnd: unit.suppliedEnd,
              whitespace: true,
              hasLineBreak: pendingWhitespace.hasLineBreak || unit.hasLineBreak,
            }
          : unit;
      }
      continue;
    }
    if (pendingWhitespace) emitWhitespaceUnit(pendingWhitespace);
    pendingWhitespace = null;
    emitWhitespaceUnit(unit);
  }

  let processedIntermediate = "";
  let normalizedText = "";
  let normalizationMap: NormalizationMapSegment[] = [];
  for (const unit of intermediateUnits) {
    processedIntermediate += unit.text;
    const nextNormalized = processedIntermediate.normalize("NFKC");
    let common = 0;
    while (
      common < normalizedText.length &&
      common < nextNormalized.length &&
      normalizedText.charCodeAt(common) === nextNormalized.charCodeAt(common)
    )
      common += 1;
    // A UTF-16 boundary must never split a surrogate pair.
    if (
      common > 0 &&
      common < normalizedText.length &&
      /[\uDC00-\uDFFF]/.test(normalizedText[common]!)
    )
      common -= 1;
    const containing = normalizationMap.find(
      (segment) =>
        segment.normalizedStart < common && segment.normalizedEnd > common,
    );
    if (containing) common = containing.normalizedStart;
    const removed = normalizationMap.filter(
      (segment) => segment.normalizedEnd > common,
    );
    normalizationMap = normalizationMap.filter(
      (segment) => segment.normalizedEnd <= common,
    );
    const replacement = nextNormalized.slice(common);
    if (replacement) {
      normalizationMap.push({
        normalizedStart: common,
        normalizedEnd: nextNormalized.length,
        suppliedStart: Math.min(
          unit.suppliedStart,
          ...removed.map((segment) => segment.suppliedStart),
        ),
        suppliedEnd: Math.max(
          unit.suppliedEnd,
          ...removed.map((segment) => segment.suppliedEnd),
        ),
      });
    }
    normalizedText = nextNormalized;
  }
  if (normalizedText !== intermediateText.normalize("NFKC"))
    throw new Error("Full-string NFKC construction mismatch.");
  return { normalizedText, normalizationMap };
}

export function normalizeSemanticBulletin(value: string): string {
  return normalizeSemanticBulletinWithMap(value).normalizedText;
}

export function semanticBulletinId(input: {
  candidateId: string;
  sourceItemId: string;
  sourceItemOrdinal: number;
  sourceField: string;
  fieldOrdinal: number;
  bulletinOrdinal: number;
  order: number;
  suppliedFieldStart: number;
  suppliedFieldEnd: number;
  normalizedTextSha256: string;
}): string {
  return `bulletin_${semanticExtractionSha256(input).slice(0, 24)}`;
}

function explicitBulletinRanges(value: string): Array<{
  suppliedFieldStart: number;
  suppliedFieldEnd: number;
  suppliedText: string;
}> {
  const lineEnding = String.raw`(?:\r\n|\r(?!\n)|\n)`;
  const separator = new RegExp(`${lineEnding}[\\t ]*${lineEnding}+`, "g");
  const ranges: Array<{
    suppliedFieldStart: number;
    suppliedFieldEnd: number;
    suppliedText: string;
  }> = [];
  let start = 0;
  for (const match of value.matchAll(separator)) {
    const end = match.index!;
    if (normalizeSemanticBulletin(value.slice(start, end))) {
      ranges.push({
        suppliedFieldStart: start,
        suppliedFieldEnd: end,
        suppliedText: value.slice(start, end),
      });
    }
    start = end + match[0].length;
  }
  if (normalizeSemanticBulletin(value.slice(start))) {
    ranges.push({
      suppliedFieldStart: start,
      suppliedFieldEnd: value.length,
      suppliedText: value.slice(start),
    });
  }
  return ranges;
}

export function mapNormalizedSpanToSuppliedRange(
  bulletin: SemanticBulletin,
  span: SemanticEvidenceSpan,
): SuppliedEvidenceRange {
  if (span.bulletinId !== bulletin.bulletinId)
    throw new Error("Span and bulletin differ.");
  const segments = bulletin.normalizationMap.filter(
    (segment) =>
      segment.normalizedStart < span.end && segment.normalizedEnd > span.start,
  );
  if (!segments.length) throw new Error("Span has no normalization mapping.");
  const suppliedStart = Math.min(...segments.map((item) => item.suppliedStart));
  const suppliedEnd = Math.max(...segments.map((item) => item.suppliedEnd));
  return {
    bulletinId: bulletin.bulletinId,
    sourceItemId: bulletin.sourceItemId,
    sourceField: bulletin.sourceField,
    suppliedStart: bulletin.suppliedFieldStart + suppliedStart,
    suppliedEnd: bulletin.suppliedFieldStart + suppliedEnd,
    exactSuppliedText: bulletin.suppliedText.slice(suppliedStart, suppliedEnd),
  };
}

export function buildCanonicalSemanticExtractionInput(
  candidate: SemanticExtractionCandidateInput,
  promptVersion: string = RGI_SEMANTIC_EXTRACTION_PROMPT_VERSION,
): CanonicalSemanticExtractionInput {
  if (!candidate.candidateId.trim())
    throw new Error("candidateId is required.");
  const sourceItemIds = candidate.sourceItems.map((item) => item.sourceItemId);
  if (
    sourceItemIds.some((id) => !id.trim()) ||
    new Set(sourceItemIds).size !== sourceItemIds.length
  ) {
    throw new Error("Source-item IDs must be non-empty and unique.");
  }
  const bulletins: SemanticBulletin[] = [];
  let order = 0;
  candidate.sourceItems.forEach((sourceItem, sourceItemOrdinal) => {
    sourceItem.fields.forEach((field, fieldOrdinal) => {
      if (!field.sourceField.trim())
        throw new Error("sourceField is required.");
      explicitBulletinRanges(field.text).forEach((range, bulletinOrdinal) => {
        const normalized = normalizeSemanticBulletinWithMap(range.suppliedText);
        const normalizedTextSha256 = normalizedSemanticTextSha256(
          normalized.normalizedText,
        );
        const identity = {
          candidateId: candidate.candidateId,
          sourceItemId: sourceItem.sourceItemId,
          sourceItemOrdinal,
          sourceField: field.sourceField,
          fieldOrdinal,
          bulletinOrdinal,
          order,
          suppliedFieldStart: range.suppliedFieldStart,
          suppliedFieldEnd: range.suppliedFieldEnd,
          normalizedTextSha256,
        };
        bulletins.push({
          bulletinId: semanticBulletinId(identity),
          sourceItemId: sourceItem.sourceItemId,
          sourceItemOrdinal,
          sourceField: field.sourceField,
          fieldOrdinal,
          bulletinOrdinal,
          order,
          suppliedFieldStart: range.suppliedFieldStart,
          suppliedFieldEnd: range.suppliedFieldEnd,
          suppliedText: range.suppliedText,
          suppliedTextHashDomain: SUPPLIED_TEXT_HASH_DOMAIN,
          suppliedTextSha256: suppliedSemanticTextSha256(range.suppliedText),
          normalizedText: normalized.normalizedText,
          normalizedTextHashDomain: NORMALIZED_TEXT_HASH_DOMAIN,
          normalizedTextSha256,
          normalizationMap: normalized.normalizationMap,
        });
        order += 1;
      });
    });
  });
  if (
    new Set(bulletins.map((item) => item.bulletinId)).size !== bulletins.length
  )
    throw new Error("Bulletin identity collision.");
  const core = {
    schemaVersion: RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION,
    promptVersion,
    hashDomain: SEMANTIC_HASH_DOMAIN,
    candidateId: candidate.candidateId,
    sourceItemIds,
    bulletins,
  };
  return { ...core, inputCanonicalSha256: semanticExtractionSha256(core) };
}

export async function extractSemanticEvents(input: {
  candidate: SemanticExtractionCandidateInput;
  provider: SemanticExtractionProvider;
  promptVersion?: string;
}): Promise<SemanticValidationResult> {
  const canonicalInput = buildCanonicalSemanticExtractionInput(
    input.candidate,
    input.promptVersion,
  );
  let response: Awaited<ReturnType<SemanticExtractionProvider["extract"]>>;
  try {
    response = await input.provider.extract({
      schemaVersion: canonicalInput.schemaVersion,
      promptVersion: canonicalInput.promptVersion,
      canonicalInput,
      inputCanonicalSha256: canonicalInput.inputCanonicalSha256,
      bulletins: canonicalInput.bulletins,
    });
  } catch {
    return {
      ok: false,
      issues: [
        {
          code: "PROVIDER_FAILURE",
          path: "$.provider",
          detail: "Offline fixture provider failed.",
        },
      ],
      propositions: [],
    };
  }
  const attempt = response.attempt as unknown as Record<string, unknown>;
  const allowedAttemptKeys = ["attempt", "offline", "fixtureId"];
  if (
    response.providerId !== "fixture-provider" ||
    response.modelId !== "offline-fixture-v1" ||
    attempt.attempt !== 1 ||
    attempt.offline !== true ||
    typeof attempt.fixtureId !== "string" ||
    !attempt.fixtureId.trim() ||
    Object.keys(attempt).sort().join(",") !==
      allowedAttemptKeys.sort().join(",")
  ) {
    return {
      ok: false,
      issues: [
        {
          code: "INVALID_OFFLINE_PROVIDER_METADATA",
          path: "$.providerAudit",
          detail: "Phase 1 requires exact offline fixture metadata.",
        },
      ],
      propositions: [],
    };
  }
  return validateSemanticProviderOutput({
    canonicalInput,
    response: response.response,
    providerDeclaredParsedResponseCanonicalSha256:
      response.parsedResponseCanonicalSha256,
    providerAudit: {
      providerId: response.providerId,
      modelId: response.modelId,
      parsedResponseCanonicalSha256: response.parsedResponseCanonicalSha256,
      attempt: 1,
      offline: true,
      fixtureId: attempt.fixtureId,
    },
    hash: semanticExtractionSha256,
  });
}
