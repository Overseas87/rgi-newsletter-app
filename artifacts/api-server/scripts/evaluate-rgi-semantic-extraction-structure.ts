import {
  buildCanonicalSemanticExtractionInput,
  mapNormalizedSpanToSuppliedRange,
  normalizedSemanticTextSha256,
  normalizeSemanticBulletinWithMap,
  semanticBulletinId,
  suppliedSemanticTextSha256,
} from "../src/lib/rgi-semantic-extractor";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

type FirestoreValue = {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
};

type FirestoreDocument = {
  name: string;
  fields?: Record<string, FirestoreValue>;
};

function decode(value: FirestoreValue | undefined): unknown {
  if (!value) return null;
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return value.doubleValue;
  if ("timestampValue" in value) return value.timestampValue;
  if ("stringValue" in value) return value.stringValue;
  if (value.arrayValue) return (value.arrayValue.values ?? []).map(decode);
  if (value.mapValue) {
    return Object.fromEntries(
      Object.entries(value.mapValue.fields ?? {}).map(([key, item]) => [
        key,
        decode(item),
      ]),
    );
  }
  throw new Error(
    "Unsupported Firestore value in read-only structural inventory.",
  );
}

async function listDocuments(
  base: string,
  collection: string,
): Promise<FirestoreDocument[]> {
  const documents: FirestoreDocument[] = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({ pageSize: "100" });
    if (pageToken) query.set("pageToken", pageToken);
    const response = await fetch(`${base}/${collection}?${query}`, {
      method: "GET",
      headers: { Authorization: "Bearer owner" },
    });
    if (!response.ok)
      throw new Error(`Read-only list failed (${response.status}).`);
    const payload = (await response.json()) as {
      documents?: FirestoreDocument[];
      nextPageToken?: string;
    };
    documents.push(...(payload.documents ?? []));
    pageToken = payload.nextPageToken ?? "";
  } while (pageToken);
  return documents;
}

export async function inventorySealedCandidateInputs(input: {
  emulatorHost: string;
  projectId: string;
  operationId: string;
  expectedManifestSha256: string;
  expectedCandidateCount: number;
}) {
  if (input.emulatorHost !== "127.0.0.1:8180") {
    throw new Error("Structural inventory is pinned to 127.0.0.1:8180.");
  }
  if (input.projectId !== "demo-rgi-opportunities") {
    throw new Error(
      "Structural inventory is pinned to demo-rgi-opportunities.",
    );
  }
  const base = `http://${input.emulatorHost}/v1/projects/${encodeURIComponent(input.projectId)}/databases/(default)/documents`;
  const operationResponse = await fetch(
    `${base}/story_discovery_operations/${encodeURIComponent(input.operationId)}`,
    { method: "GET", headers: { Authorization: "Bearer owner" } },
  );
  if (!operationResponse.ok)
    throw new Error(`Operation read failed (${operationResponse.status}).`);
  const operation = (await operationResponse.json()) as FirestoreDocument;
  const manifest = decode(operation.fields?.candidateInputManifestSha256);
  if (manifest !== input.expectedManifestSha256)
    throw new Error("Sealed manifest hash mismatch.");

  const chunks = await listDocuments(
    base,
    `story_discovery_operations/${encodeURIComponent(input.operationId)}/candidate_input_chunks`,
  );
  const orderedChunks = chunks
    .map((document) => ({
      chunkIndex: Number(decode(document.fields?.chunkIndex)),
      entries: decode(document.fields?.entries) as Array<
        Record<string, unknown>
      >,
    }))
    .sort((left, right) => left.chunkIndex - right.chunkIndex);
  const entries = orderedChunks.flatMap((chunk) => chunk.entries);
  if (entries.length !== input.expectedCandidateCount)
    throw new Error("Candidate count mismatch.");
  const identities = entries.map((entry) => Number(entry.articleId));
  if (new Set(identities).size !== identities.length)
    throw new Error("Duplicate candidate identity.");
  const ordinals = entries.map((entry) => Number(entry.ordinal));
  const firstOrdinal = ordinals[0];
  if (
    !Number.isInteger(firstOrdinal) ||
    ordinals.some((ordinal, index) => ordinal !== firstOrdinal + index)
  ) {
    throw new Error("Candidate order is discontinuous.");
  }

  let bulletinCount = 0;
  let sourceItemCount = 0;
  let fieldCount = 0;
  let sharedHeadlineBodySourceItems = 0;
  let provenanceMappingFailures = 0;
  let inputConstructionFailures = 0;
  let deterministicHashMismatches = 0;
  const sourceFieldCounts: Record<string, number> = {};
  for (const entry of entries) {
    try {
      const fields = [
        { sourceField: "headline", text: String(entry.headline ?? "") },
        { sourceField: "scoringText", text: String(entry.scoringText ?? "") },
      ].filter((field) => field.text.trim());
      const sourceItemId = `article:${String(entry.articleDocumentPath ?? entry.articleId)}`;
      const candidate = {
        candidateId: String(entry.articleId),
        sourceItems: [{ sourceItemId, fields }],
      };
      const first = buildCanonicalSemanticExtractionInput(candidate);
      const second = buildCanonicalSemanticExtractionInput(candidate);
      if (
        first.inputCanonicalSha256 !== second.inputCanonicalSha256 ||
        JSON.stringify(first.bulletins) !== JSON.stringify(second.bulletins)
      )
        deterministicHashMismatches += 1;
      sourceItemCount += first.sourceItemIds.length;
      fieldCount += fields.length;
      if (fields.length === 2) sharedHeadlineBodySourceItems += 1;
      bulletinCount += first.bulletins.length;
      for (const bulletin of first.bulletins) {
        const reconstructed = normalizeSemanticBulletinWithMap(
          bulletin.suppliedText,
        );
        let normalizedCursor = 0;
        let suppliedCursor = 0;
        const mappingValid = bulletin.normalizationMap.every((segment) => {
          const mapped = mapNormalizedSpanToSuppliedRange(bulletin, {
            bulletinId: bulletin.bulletinId,
            start: segment.normalizedStart,
            end: segment.normalizedEnd,
            exactText: bulletin.normalizedText.slice(
              segment.normalizedStart,
              segment.normalizedEnd,
            ),
          });
          const valid =
            segment.normalizedStart === normalizedCursor &&
            segment.normalizedEnd > segment.normalizedStart &&
            segment.normalizedEnd <= bulletin.normalizedText.length &&
            segment.suppliedStart >= suppliedCursor &&
            segment.suppliedStart >= 0 &&
            segment.suppliedEnd > segment.suppliedStart &&
            segment.suppliedEnd <= bulletin.suppliedText.length &&
            mapped.suppliedStart ===
              bulletin.suppliedFieldStart + segment.suppliedStart &&
            mapped.suppliedEnd ===
              bulletin.suppliedFieldStart + segment.suppliedEnd &&
            mapped.exactSuppliedText ===
              bulletin.suppliedText.slice(
                segment.suppliedStart,
                segment.suppliedEnd,
              );
          normalizedCursor = segment.normalizedEnd;
          suppliedCursor = segment.suppliedEnd;
          return valid;
        });
        const expectedId = semanticBulletinId({
          candidateId: first.candidateId,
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
        if (
          reconstructed.normalizedText !== bulletin.normalizedText ||
          JSON.stringify(reconstructed.normalizationMap) !==
            JSON.stringify(bulletin.normalizationMap) ||
          normalizedCursor !== bulletin.normalizedText.length ||
          !mappingValid ||
          suppliedSemanticTextSha256(bulletin.suppliedText) !==
            bulletin.suppliedTextSha256 ||
          normalizedSemanticTextSha256(bulletin.normalizedText) !==
            bulletin.normalizedTextSha256 ||
          expectedId !== bulletin.bulletinId
        )
          provenanceMappingFailures += 1;
        sourceFieldCounts[bulletin.sourceField] =
          (sourceFieldCounts[bulletin.sourceField] ?? 0) + 1;
      }
    } catch {
      inputConstructionFailures += 1;
    }
  }
  return {
    label: "structural infrastructure validation; not semantic acceptance",
    operationId: input.operationId,
    manifestSha256: manifest,
    candidatesVisited: entries.length,
    uniqueCandidateIdentities: new Set(identities).size,
    missingCandidateIdentities: 0,
    duplicateCandidateIdentities: identities.length - new Set(identities).size,
    exactSourceOrder: true,
    firstOrdinal,
    lastOrdinal: ordinals.at(-1),
    chunkCount: orderedChunks.length,
    sourceItemCount,
    fieldCount,
    bulletinCount,
    sharedHeadlineBodySourceItems,
    sourceFieldCounts,
    inputConstructionFailures,
    deterministicHashMismatches,
    provenanceMappingFailures,
    providerCalls: 0,
    persistenceAttempts: 0,
    semanticClaimsProduced: 0,
  } as const;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1])
) {
  const operationId = process.env.RGI_SEMANTIC_SOURCE_OPERATION_ID;
  const expectedManifestSha256 =
    process.env.RGI_SEMANTIC_SOURCE_MANIFEST_SHA256;
  if (!operationId || !expectedManifestSha256) {
    throw new Error(
      "Explicit source operation and manifest environment variables are required.",
    );
  }
  const report = await inventorySealedCandidateInputs({
    emulatorHost: process.env.FIRESTORE_EMULATOR_HOST ?? "",
    projectId: process.env.GCLOUD_PROJECT ?? "",
    operationId,
    expectedManifestSha256,
    expectedCandidateCount: 351,
  });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}
