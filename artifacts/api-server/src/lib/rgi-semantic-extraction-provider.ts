import type {
  CanonicalSemanticExtractionInput,
  SemanticProviderCandidateOutput,
} from "./rgi-semantic-extraction-schema";

export type SemanticExtractionProviderRequest = Readonly<{
  schemaVersion: CanonicalSemanticExtractionInput["schemaVersion"];
  promptVersion: string;
  canonicalInput: CanonicalSemanticExtractionInput;
  inputCanonicalSha256: string;
  bulletins: CanonicalSemanticExtractionInput["bulletins"];
}>;

export type OfflineSemanticExtractionAttemptMetadata = Readonly<{
  attempt: 1;
  offline: true;
  fixtureId: string;
}>;

/**
 * Phase 1 hashes the canonical parsed structured response, not raw provider
 * bytes. Raw-byte authentication belongs to a future live-provider contract.
 */
export type SemanticExtractionProviderResponse = Readonly<{
  providerId: "fixture-provider";
  modelId: "offline-fixture-v1";
  response: unknown;
  parsedResponseCanonicalSha256: string;
  attempt: OfflineSemanticExtractionAttemptMetadata;
}>;

export interface SemanticExtractionProvider {
  extract(
    request: SemanticExtractionProviderRequest,
  ): Promise<SemanticExtractionProviderResponse>;
}

export class FixtureSemanticExtractionProvider implements SemanticExtractionProvider {
  readonly #responseFactory: (
    request: SemanticExtractionProviderRequest,
  ) => SemanticProviderCandidateOutput | unknown;
  readonly #hash: (value: unknown) => string;
  readonly #fixtureId: string;

  constructor(input: {
    fixtureId: string;
    response:
      | SemanticProviderCandidateOutput
      | unknown
      | ((
          request: SemanticExtractionProviderRequest,
        ) => SemanticProviderCandidateOutput | unknown);
    hash: (value: unknown) => string;
  }) {
    if (!input.fixtureId.trim()) throw new Error("fixtureId is required.");
    this.#fixtureId = input.fixtureId;
    this.#responseFactory =
      typeof input.response === "function"
        ? (input.response as (
            request: SemanticExtractionProviderRequest,
          ) => SemanticProviderCandidateOutput | unknown)
        : () => input.response;
    this.#hash = input.hash;
  }

  async extract(
    request: SemanticExtractionProviderRequest,
  ): Promise<SemanticExtractionProviderResponse> {
    const response = this.#responseFactory(request);
    return {
      providerId: "fixture-provider",
      modelId: "offline-fixture-v1",
      response,
      parsedResponseCanonicalSha256: this.#hash(response),
      attempt: { attempt: 1, offline: true, fixtureId: this.#fixtureId },
    };
  }
}
