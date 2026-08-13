import assert from "node:assert/strict";
import test from "node:test";
import {
  FixtureSemanticExtractionProvider,
  type SemanticExtractionProvider,
  type SemanticExtractionProviderRequest,
} from "../lib/rgi-semantic-extraction-provider";
import {
  ASSERTION_STATUSES,
  EVENT_STATES,
  NORMALIZED_TEXT_HASH_DOMAIN,
  RGI_SEMANTIC_EXTRACTION_PROMPT_VERSION,
  RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION,
  SEMANTIC_HASH_DOMAIN,
  SUPPLIED_TEXT_HASH_DOMAIN,
  type CanonicalSemanticExtractionInput,
  type SemanticAssertionStatus,
  type SemanticEventState,
  type SemanticProposition,
  type SemanticProviderCandidateOutput,
  type SupportedSemanticRole,
} from "../lib/rgi-semantic-extraction-schema";
import {
  buildCanonicalSemanticExtractionInput,
  extractSemanticEvents,
  mapNormalizedSpanToSuppliedRange,
  normalizedSemanticTextSha256,
  normalizeSemanticBulletinWithMap,
  semanticExtractionSha256,
  suppliedSemanticTextSha256,
} from "../lib/rgi-semantic-extractor";
import { validateSemanticProviderOutput } from "../lib/rgi-semantic-extraction-validator";

function candidate(headline: string, body = "", secondSourceBody?: string) {
  return {
    candidateId: "invented-candidate",
    sourceItems: [
      {
        sourceItemId: "source-item-one",
        fields: [
          { sourceField: "headline", text: headline },
          ...(body ? [{ sourceField: "body", text: body }] : []),
        ],
      },
      ...(secondSourceBody
        ? [
            {
              sourceItemId: "source-item-two",
              fields: [{ sourceField: "body", text: secondSourceBody }],
            },
          ]
        : []),
    ],
  };
}

function span(
  input: CanonicalSemanticExtractionInput,
  text: string,
  bulletin = 0,
) {
  const item = input.bulletins[bulletin]!;
  const start = item.normalizedText.indexOf(text);
  assert.notEqual(start, -1, `missing text ${text}`);
  return {
    bulletinId: item.bulletinId,
    start,
    end: start + text.length,
    exactText: text,
  };
}

function role(
  input: CanonicalSemanticExtractionInput,
  text: string,
  bulletin = 0,
): SupportedSemanticRole {
  return { text, span: span(input, text, bulletin) };
}

function proposition(
  input: CanonicalSemanticExtractionInput,
  options: {
    id?: string;
    sourceItem?: number;
    evidenceBulletins?: number[];
    actor?: [string, number?] | null;
    reporter?: [string, number?] | null;
    owner?: [string, number?] | null;
    causal?: [string, number?] | null;
    affected?: [string, number?] | null;
    action: [string, number?];
    object?: [string, number?] | null;
    time?: [string, number?] | null;
    state: SemanticEventState;
    assertion: SemanticAssertionStatus;
    discourse?: SemanticProposition["discourseRole"];
  },
): SemanticProposition {
  const sourceItemId = input.sourceItemIds[options.sourceItem ?? 0]!;
  const evidenceSpans = (
    options.evidenceBulletins ?? [options.action[1] ?? 0]
  ).map((index) => {
    const bulletin = input.bulletins[index]!;
    return {
      bulletinId: bulletin.bulletinId,
      start: 0,
      end: bulletin.normalizedText.length,
      exactText: bulletin.normalizedText,
    };
  });
  const optional = (value: [string, number?] | null | undefined) =>
    value ? role(input, value[0], value[1]) : null;
  return {
    propositionId: options.id ?? "proposition-one",
    sourceItemId,
    evidenceSpans,
    roles: {
      actor: optional(options.actor),
      reporter: optional(options.reporter),
      actionOwner: optional(options.owner),
      causalActor: optional(options.causal),
      affectedParty: optional(options.affected),
      action: role(input, options.action[0], options.action[1]),
      object: optional(options.object),
      timeReference: optional(options.time),
    },
    eventState: options.state,
    assertionStatus: options.assertion,
    discourseRole: options.discourse ?? "news-event",
  };
}

function output(
  propositions: readonly SemanticProposition[],
  noEventReason: SemanticProviderCandidateOutput["noEventReason"] = null,
): SemanticProviderCandidateOutput {
  return {
    schemaVersion: RGI_SEMANTIC_EXTRACTION_SCHEMA_VERSION,
    promptVersion: RGI_SEMANTIC_EXTRACTION_PROMPT_VERSION,
    propositions,
    noEventReason,
  };
}

async function execute(
  value: ReturnType<typeof candidate>,
  factory: (input: CanonicalSemanticExtractionInput) => unknown,
) {
  const provider = new FixtureSemanticExtractionProvider({
    fixtureId: "generic-semantic-fixture",
    response: (request: SemanticExtractionProviderRequest) =>
      factory(request.canonicalInput),
    hash: semanticExtractionSha256,
  });
  return extractSemanticEvents({ candidate: value, provider });
}

async function expectRejected(
  value: ReturnType<typeof candidate>,
  factory: (input: CanonicalSemanticExtractionInput) => unknown,
  code: string,
) {
  const result = await execute(value, factory);
  assert.equal(result.ok, false, JSON.stringify(result));
  if (result.ok) throw new Error("expected rejection");
  assert.deepEqual(result.propositions, []);
  assert.ok(
    result.issues.some((item) => item.code === code),
    JSON.stringify(result.issues),
  );
}

test("source hierarchy is stable and headline/body share one source item", () => {
  const value = candidate(
    "Aurora Board approved the plan.",
    "The plan covers two sites.",
  );
  const one = buildCanonicalSemanticExtractionInput(value);
  const two = buildCanonicalSemanticExtractionInput(value);
  assert.deepEqual(one, two);
  assert.equal(one.hashDomain, SEMANTIC_HASH_DOMAIN);
  assert.deepEqual(one.sourceItemIds, ["source-item-one"]);
  assert.deepEqual(
    one.bulletins.map((b) => [
      b.sourceItemOrdinal,
      b.sourceField,
      b.fieldOrdinal,
      b.bulletinOrdinal,
    ]),
    [
      [0, "headline", 0, 0],
      [0, "body", 1, 0],
    ],
  );
  assert.equal(new Set(one.bulletins.map((b) => b.sourceItemId)).size, 1);
  assert.equal(new Set(one.bulletins.map((b) => b.bulletinId)).size, 2);
});

const NORMALIZATION_VECTORS = [
  [
    "ASCII text",
    "ASCII text",
    0,
    10,
    "b5f7daa1cb986db8b1b3c88b2042870fad378502f7de0abde22df24cf743319c",
    "ddd2db6fa3bd76937ab1bc05aa459147b70aa810493eda889cc56b44d76152d5",
  ],
  [
    "a\r\nb\rc",
    "a\nb\nc",
    0,
    6,
    "13df3f48d2fbb21212ce989a00ef18144dcfb590406422b4f4358b72206d30c8",
    "cee3a4277e7176d13ef4b7e83bf6f69463646c2b3ecccbd82223ff4a0baecb5c",
  ],
  [
    "a   \t b",
    "a b",
    0,
    7,
    "d4495238baaef7572dc06c2b101fd48b6be6f30790a6a947581f5479036b8bbe",
    "0349e8f7ed3c907656e00fef95f3bf87f0452032ed38836aef681ba9a14725bc",
  ],
  [
    "  a  ",
    "a",
    2,
    3,
    "5047e0ecb8a77fd07792c19e7b735c077089ee592188c989d332152c1292128f",
    "cf5f1ecbfd4ac8fea75899cc19e6da390e635686b5a1cde2b07902c2d86b381a",
  ],
  [
    "a \r\n  b",
    "a\nb",
    0,
    7,
    "085b568011c3b8e5c29fd0cf7179981050090c4d7ce2f33d12205ea981d0b7c1",
    "3217f467321319776d914fececbce0f9ec4ca9114bdc9823064d652af8f3f1b8",
  ],
  [
    "ＡＢ①",
    "AB1",
    0,
    3,
    "908b4ba8164b911790ccc0ae5435c3cda7f99eed2746671586e9fabc867d0157",
    "97fa48287151e38a6459007d19d6191710475953b77e9208bf1f637936b4358b",
  ],
  [
    "e\u0301",
    "é",
    0,
    2,
    "ee66499192369720db5ef31f1f230e51b56cd294b1670eb5c9cd8a4ec04b1cf0",
    "90ef89a95f54b82706314face002a46daaf292aeab46c35e72cd60d1d0b9c3c1",
  ],
  [
    "a😀b",
    "a😀b",
    0,
    4,
    "afc3ca956bee24d7a301b6659f971716ee0d2d23339ebd7d34f1d966793f1d65",
    "58a9d3ba79e6618156bd817db315a9de5985d634c59ea4a7b67bfd5c7308acd1",
  ],
  [
    "same same",
    "same same",
    0,
    9,
    "ccca8f65c254016ab60b2a84ee0e7d95fc965dd55f6f33ecf3deaa473bbaacd7",
    "053ee8a98854d164006c692393727ec55d16850d00d9e5126449e9ed371a5c52",
  ],
] as const;

test("fixed reversible normalization vectors use UTF-16 offsets and domain hashes", () => {
  for (const [
    supplied,
    expected,
    expectedStart,
    expectedEnd,
    expectedSuppliedSha256,
    expectedNormalizedSha256,
  ] of NORMALIZATION_VECTORS) {
    const normalized = normalizeSemanticBulletinWithMap(supplied);
    assert.equal(normalized.normalizedText, expected);
    const input = buildCanonicalSemanticExtractionInput(candidate(supplied));
    const bulletin = input.bulletins[0]!;
    assert.equal(bulletin.suppliedText, supplied);
    assert.equal(bulletin.suppliedTextHashDomain, SUPPLIED_TEXT_HASH_DOMAIN);
    assert.equal(
      bulletin.normalizedTextHashDomain,
      NORMALIZED_TEXT_HASH_DOMAIN,
    );
    assert.equal(bulletin.suppliedTextSha256, expectedSuppliedSha256);
    assert.equal(bulletin.normalizedTextSha256, expectedNormalizedSha256);
    assert.equal(suppliedSemanticTextSha256(supplied), expectedSuppliedSha256);
    assert.equal(
      normalizedSemanticTextSha256(expected),
      expectedNormalizedSha256,
    );
    if (expected) {
      const mapped = mapNormalizedSpanToSuppliedRange(bulletin, {
        bulletinId: bulletin.bulletinId,
        start: 0,
        end: expected.length,
        exactText: expected,
      });
      assert.equal(mapped.exactSuppliedText, bulletin.suppliedText.trim());
      assert.equal(mapped.suppliedStart, expectedStart);
      assert.equal(mapped.suppliedEnd, expectedEnd);
    }
  }
});

test("mapping distinguishes repeated phrases and crosses normalized whitespace", () => {
  const input = buildCanonicalSemanticExtractionInput(
    candidate("same   same 😀"),
  );
  const bulletin = input.bulletins[0]!;
  const second = mapNormalizedSpanToSuppliedRange(
    bulletin,
    span(input, "same", 0),
  );
  assert.equal(second.exactSuppliedText, "same");
  const crossing = mapNormalizedSpanToSuppliedRange(bulletin, {
    bulletinId: bulletin.bulletinId,
    start: 2,
    end: 8,
    exactText: "me sam",
  });
  assert.equal(crossing.exactSuppliedText, "me   sam");
  assert.equal(bulletin.normalizedText.length, 12); // emoji consumes two UTF-16 units
});

test("fixed canonical hash vectors seal domains", () => {
  assert.equal(
    semanticExtractionSha256({ b: 2, a: 1 }),
    "728fafa8b7449435e293e08e68f6e404beb68a2f774d36e551fc13de89afd690",
  );
  assert.equal(
    suppliedSemanticTextSha256("abc"),
    "21c7010d8f7283b845ec68db544e64fa2c3605ee800013f633a25d2fc173f6f1",
  );
  assert.equal(
    normalizedSemanticTextSha256("abc"),
    "be3c9bbfb56f5c17b9b14707906968ce6419a5c8fbe0b385e72b6d0c5a87ab51",
  );
});

test("full-string NFKC fixed vectors cover contractions, expansions, and adjacency", () => {
  const vectors = [
    {
      supplied: "가",
      normalized: "가",
      map: [[0, 1, 0, 2]],
      suppliedHash:
        "91ce9cdb06284ca5eaf995eacfe84336ad1d2f92a152aac9236551a942a73da5",
      normalizedHash:
        "540152b2149ab2b1e7479877a957e2fedf82e157e65e4c7c3ae5c8b68ad436bc",
    },
    {
      supplied: "각나",
      normalized: "각나",
      map: [
        [0, 1, 0, 3],
        [1, 2, 3, 5],
      ],
      suppliedHash:
        "02e122cf6ab0733a9ddc5aad5d7d1df39332661f412565e9862617a51bea08b1",
      normalizedHash:
        "df26208163f1d7164abf391340bdef7f1858b123058c6c7318a53b8e98f4bce8",
    },
    {
      supplied: "e\u0301",
      normalized: "é",
      map: [[0, 1, 0, 2]],
      suppliedHash:
        "ee66499192369720db5ef31f1f230e51b56cd294b1670eb5c9cd8a4ec04b1cf0",
      normalizedHash:
        "90ef89a95f54b82706314face002a46daaf292aeab46c35e72cd60d1d0b9c3c1",
    },
    {
      supplied: "a\u0301\u0327",
      normalized: "á̧",
      map: [
        [0, 1, 0, 2],
        [1, 2, 2, 3],
      ],
      suppliedHash:
        "df1772a6fa6ad369440f6613665d24d5f4fb326474efdae334d396491b274905",
      normalizedHash:
        "85b7bc39e7d1df38451bfa11a72bdf6eff236b7f5f4c548abb7c4ff8007d37bb",
    },
    {
      supplied: "ﬃ",
      normalized: "ffi",
      map: [[0, 3, 0, 1]],
      suppliedHash:
        "55ae89b70be3211d6d01ee5f800dab4a896ee8e8fdea9917f8b66012f34baf11",
      normalizedHash:
        "52158b752599e8cdf2894e0aaccbc691ef5959cc23b1a7db7d695d2823a32aca",
    },
    {
      supplied: "x가y",
      normalized: "x가y",
      map: [
        [0, 1, 0, 1],
        [1, 2, 1, 3],
        [2, 3, 3, 4],
      ],
      suppliedHash:
        "84fc562e76c266ececeebe3d26c56b62b19b435421bbbbe22c18cffbae148471",
      normalizedHash:
        "279aec90cd9ce09924fefe48bb1b8998214cfa4bd28d82baff89c07ace30d24a",
    },
    {
      supplied: "😀가",
      normalized: "😀가",
      map: [
        [0, 2, 0, 2],
        [2, 3, 2, 4],
      ],
      suppliedHash:
        "1a592d2411607893563dd7a426c0559d4c6c2890de3c379b85ad1fdb312caed5",
      normalizedHash:
        "98d9db1e802a2cd0ed317ce6d822f20acb2ff6ece7dfa0b3e52c52c3a9b47ca1",
    },
  ] as const;
  for (const vector of vectors) {
    const result = normalizeSemanticBulletinWithMap(vector.supplied);
    assert.equal(result.normalizedText, vector.supplied.normalize("NFKC"));
    assert.equal(result.normalizedText, vector.normalized);
    assert.deepEqual(
      result.normalizationMap.map((s) => [
        s.normalizedStart,
        s.normalizedEnd,
        s.suppliedStart,
        s.suppliedEnd,
      ]),
      vector.map,
    );
    assert.equal(
      suppliedSemanticTextSha256(vector.supplied),
      vector.suppliedHash,
    );
    assert.equal(
      normalizedSemanticTextSha256(vector.normalized),
      vector.normalizedHash,
    );
    const input = buildCanonicalSemanticExtractionInput(
      candidate(vector.supplied),
    );
    const bulletin = input.bulletins[0]!;
    for (const segment of bulletin.normalizationMap) {
      const mapped = mapNormalizedSpanToSuppliedRange(bulletin, {
        bulletinId: bulletin.bulletinId,
        start: segment.normalizedStart,
        end: segment.normalizedEnd,
        exactText: bulletin.normalizedText.slice(
          segment.normalizedStart,
          segment.normalizedEnd,
        ),
      });
      assert.equal(
        mapped.exactSuppliedText,
        vector.supplied.slice(segment.suppliedStart, segment.suppliedEnd),
      );
    }
  }
});

test("partial spans inside an expansion and across a contraction map conservatively", () => {
  const expanded = buildCanonicalSemanticExtractionInput(candidate("ﬃ"))
    .bulletins[0]!;
  for (const [start, end] of [
    [0, 1],
    [1, 2],
    [2, 3],
  ] as const) {
    const mapped = mapNormalizedSpanToSuppliedRange(expanded, {
      bulletinId: expanded.bulletinId,
      start,
      end,
      exactText: expanded.normalizedText.slice(start, end),
    });
    assert.equal(mapped.exactSuppliedText, "ﬃ");
  }
  const contracted = buildCanonicalSemanticExtractionInput(candidate("가"))
    .bulletins[0]!;
  const mapped = mapNormalizedSpanToSuppliedRange(contracted, {
    bulletinId: contracted.bulletinId,
    start: 0,
    end: 1,
    exactText: "가",
  });
  assert.equal(mapped.exactSuppliedText, "가");
});

test("canonical-input verifier rejects every independent provenance mutation", () => {
  const original = buildCanonicalSemanticExtractionInput(
    candidate("  가 ﬃ  "),
  );
  const response = output([], { code: "no-supported-event", detail: "None." });
  const responseHash = semanticExtractionSha256(response);
  const verify = (
    mutate: (value: CanonicalSemanticExtractionInput) => void,
    code: string,
  ) => {
    const value = structuredClone(original) as CanonicalSemanticExtractionInput;
    mutate(value);
    const result = validateSemanticProviderOutput({
      canonicalInput: value,
      response,
      providerDeclaredParsedResponseCanonicalSha256: responseHash,
      providerAudit: {
        providerId: "fixture-provider",
        modelId: "offline-fixture-v1",
        parsedResponseCanonicalSha256: responseHash,
        attempt: 1,
        offline: true,
        fixtureId: "mutation",
      },
      hash: semanticExtractionSha256,
    });
    assert.equal(result.ok, false, code);
    if (!result.ok)
      assert.ok(
        result.issues.some((item) => item.code === code),
        JSON.stringify(result.issues),
      );
  };
  verify((value) => {
    (value.bulletins[0] as { suppliedTextSha256: string }).suppliedTextSha256 =
      "0".repeat(64);
  }, "SUPPLIED_TEXT_HASH_MISMATCH");
  verify((value) => {
    const b = value.bulletins[0] as {
      normalizedText: string;
      normalizedTextSha256: string;
    };
    b.normalizedText = "fabricated";
    b.normalizedTextSha256 = normalizedSemanticTextSha256("fabricated");
  }, "NORMALIZED_TEXT_MISMATCH");
  verify((value) => {
    (
      value.bulletins[0] as { normalizedTextSha256: string }
    ).normalizedTextSha256 = "0".repeat(64);
  }, "NORMALIZED_TEXT_HASH_MISMATCH");
  verify((value) => {
    (
      value.bulletins[0] as unknown as { normalizationMap: unknown[] }
    ).normalizationMap.reverse();
  }, "NORMALIZATION_MAP_MISMATCH");
  verify((value) => {
    const map = (
      value.bulletins[0] as unknown as {
        normalizationMap: Array<{ normalizedStart: number }>;
      }
    ).normalizationMap;
    map[1]!.normalizedStart = map[0]!.normalizedStart;
  }, "OVERLAPPING_NORMALIZED_SEGMENTS");
  verify((value) => {
    const map = (
      value.bulletins[0] as unknown as {
        normalizationMap: Array<{ normalizedStart: number }>;
      }
    ).normalizationMap;
    map[0]!.normalizedStart = 1;
  }, "INCOMPLETE_NORMALIZED_COVERAGE");
  verify((value) => {
    const map = (
      value.bulletins[0] as unknown as {
        normalizationMap: Array<{ suppliedEnd: number }>;
      }
    ).normalizationMap;
    map[0]!.suppliedEnd = 999;
  }, "INVALID_SUPPLIED_RANGE");
  verify((value) => {
    const map = (
      value.bulletins[0] as unknown as {
        normalizationMap: Array<{ suppliedStart: number }>;
      }
    ).normalizationMap;
    map[1]!.suppliedStart = 0;
  }, "INVALID_MAPPING_ORDER");
  verify((value) => {
    (value.bulletins[0] as { bulletinId: string }).bulletinId =
      "bulletin_fabricated";
  }, "BULLETIN_ID_MISMATCH");
  verify((value) => {
    (value.bulletins[0] as { sourceItemOrdinal: number }).sourceItemOrdinal = 9;
  }, "SOURCE_HIERARCHY_MISMATCH");
});

test("same-source headline/body can jointly support one proposition", async () => {
  const value = candidate(
    "Aurora Board approved the plan.",
    "The plan covers two sites.",
  );
  const result = await execute(value, (input) =>
    output([
      proposition(input, {
        evidenceBulletins: [0, 1],
        actor: ["Aurora Board", 0],
        owner: ["Aurora Board", 0],
        action: ["approved", 0],
        object: ["two sites", 1],
        state: "completed",
        assertion: "direct-assertion",
      }),
    ]),
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) {
    assert.equal(result.value.propositions[0]!.evidenceSpans.length, 2);
    assert.equal(
      result.value.suppliedEvidenceRanges["proposition-one"]!.length,
      2,
    );
  }
});

test("cross-source and same-field adjacent-bulletin composition reject distinctly", async () => {
  const cross = candidate(
    "Aurora Board approved the plan.",
    "",
    "Other Office described two sites.",
  );
  await expectRejected(
    cross,
    (input) =>
      output([
        proposition(input, {
          evidenceBulletins: [0, 1],
          actor: ["Aurora Board", 0],
          action: ["described", 1],
          object: ["two sites", 1],
          state: "completed",
          assertion: "direct-assertion",
        }),
      ]),
    "CROSS_SOURCE_ITEM_EVIDENCE",
  );
  const adjacent = candidate("First event.\n\nSecond event.");
  await expectRejected(
    adjacent,
    (input) =>
      output([
        proposition(input, {
          evidenceBulletins: [0, 1],
          action: ["event", 0],
          state: "completed",
          assertion: "direct-assertion",
        }),
      ]),
    "DISALLOWED_CROSS_BULLETIN_COMPOSITION",
  );
});

test("semantic target is embedded event, with reporter separate", async () => {
  const value = candidate(
    "Cobalt Wire reported that Orion Office opened the lab.",
  );
  const result = await execute(value, (input) =>
    output([
      proposition(input, {
        actor: ["Orion Office"],
        reporter: ["Cobalt Wire"],
        owner: ["Orion Office"],
        action: ["opened"],
        object: ["the lab"],
        state: "completed",
        assertion: "attributed-report",
      }),
    ]),
  );
  assert.equal(result.ok, true);
  if (result.ok)
    assert.equal(result.value.propositions[0]!.roles.action.text, "opened");
});

test("all 45 orthogonal state and assertion combinations are representable", async () => {
  const stateClause: Record<
    SemanticEventState,
    { clause: string; action: string }
  > = {
    completed: {
      clause: "Nova Office completed the transfer",
      action: "completed",
    },
    ongoing: {
      clause: "Nova Office is operating the facility",
      action: "is operating",
    },
    pending: {
      clause: "Nova Office has a pending transfer",
      action: "pending",
    },
    planned: { clause: "Nova Office plans the transfer", action: "plans" },
    "observed-condition": {
      clause: "Nova Office lacks reserves",
      action: "lacks",
    },
  };
  const present = (assertion: SemanticAssertionStatus, clause: string) =>
    ({
      "direct-assertion": `${clause}.`,
      "attributed-report": `Cedar Desk reported that ${clause}.`,
      allegation: `Cedar Desk alleged that ${clause}.`,
      denial: `Cedar Desk denied that ${clause}.`,
      proposal: `Cedar Desk proposed that ${clause}.`,
      recommendation: `Cedar Desk recommended assuming that ${clause}.`,
      modal: `Cedar Desk said it may be true that ${clause}.`,
      conditional: `If the account is correct, ${clause}.`,
      hypothetical: `Cedar Desk hypothesized that ${clause}.`,
    })[assertion];
  for (const state of EVENT_STATES) {
    for (const assertion of ASSERTION_STATUSES) {
      const fixture = stateClause[state];
      const value = candidate(present(assertion, fixture.clause));
      const result = await execute(value, (input) =>
        output([
          proposition(input, {
            actor: ["Nova Office"],
            action: [fixture.action],
            state,
            assertion,
          }),
        ]),
      );
      assert.equal(
        result.ok,
        true,
        `${state}/${assertion}: ${JSON.stringify(result)}`,
      );
      if (result.ok) {
        assert.equal(result.value.propositions[0]!.eventState, state);
        assert.equal(result.value.propositions[0]!.assertionStatus, assertion);
        assert.equal(
          result.value.propositions[0]!.roles.action.text,
          fixture.action,
        );
      }
    }
  }
});

test("duplicate identity preserves distinct causal actors and affected parties", async () => {
  const value = candidate(
    "Cedar Group and Vale Group caused a closure affecting North Unit and South Unit.",
  );
  const result = await execute(value, (input) =>
    output([
      proposition(input, {
        id: "causal-one",
        causal: ["Cedar Group"],
        affected: ["North Unit"],
        action: ["closure"],
        state: "completed",
        assertion: "direct-assertion",
      }),
      proposition(input, {
        id: "causal-two",
        causal: ["Vale Group"],
        affected: ["North Unit"],
        action: ["closure"],
        state: "completed",
        assertion: "direct-assertion",
      }),
      proposition(input, {
        id: "affected-two",
        causal: ["Cedar Group"],
        affected: ["South Unit"],
        action: ["closure"],
        state: "completed",
        assertion: "direct-assertion",
      }),
    ]),
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  if (result.ok) assert.equal(result.value.propositions.length, 3);
});

test("paired assertion semantics remain distinct", async () => {
  const cases: Array<[SemanticEventState, SemanticAssertionStatus]> = [
    ["completed", "direct-assertion"],
    ["completed", "attributed-report"],
    ["completed", "allegation"],
    ["completed", "denial"],
    ["planned", "direct-assertion"],
    ["planned", "attributed-report"],
    ["planned", "proposal"],
    ["planned", "recommendation"],
    ["planned", "modal"],
    ["planned", "conditional"],
    ["planned", "hypothetical"],
    ["pending", "direct-assertion"],
    ["ongoing", "conditional"],
    ["observed-condition", "attributed-report"],
  ];
  for (const [state, assertion] of cases) {
    const result = await execute(
      candidate("Nova Office performed action on object."),
      (input) =>
        output([
          proposition(input, { action: ["performed"], state, assertion }),
        ]),
    );
    assert.equal(result.ok, true, `${state}/${assertion}`);
  }
});

test("historical and background discourse do not imply eligibility", async () => {
  for (const discourse of ["historical-context", "background"] as const) {
    const result = await execute(
      candidate("Years ago Nova Office performed action."),
      (input) =>
        output([
          proposition(input, {
            action: ["performed"],
            time: ["Years ago"],
            state: "completed",
            assertion: "direct-assertion",
            discourse,
          }),
        ]),
    );
    assert.equal(result.ok, true);
    if (result.ok)
      assert.equal(result.value.propositions[0]!.discourseRole, discourse);
  }
});

test("valid zero event remains structured", async () => {
  const result = await execute(candidate("A general essay."), () =>
    output([], {
      code: "commentary-only",
      detail: "No supported embedded event.",
    }),
  );
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.value.propositions, []);
});

test("audit hash must agree across provider declaration, audit, and recomputation", async () => {
  const value = candidate("Nova Office performed action.");
  const provider: SemanticExtractionProvider = {
    async extract() {
      return {
        providerId: "fixture-provider",
        modelId: "offline-fixture-v1",
        response: output([], { code: "no-supported-event", detail: "None." }),
        parsedResponseCanonicalSha256: "0".repeat(64),
        attempt: { attempt: 1, offline: true, fixtureId: "bad-hash" },
      };
    },
  };
  const result = await extractSemanticEvents({ candidate: value, provider });
  assert.equal(result.ok, false);
  if (!result.ok)
    assert.ok(
      result.issues.some(
        (item) => item.code === "PARSED_RESPONSE_HASH_MISMATCH",
      ),
    );
});

test("invalid offline metadata rejects live-looking, missing, and retry metadata", async () => {
  const baseResponse = output([], {
    code: "no-supported-event",
    detail: "None.",
  });
  for (const attempt of [
    { attempt: 1, offline: false, fixtureId: "fixture" },
    { attempt: 1, offline: true, fixtureId: "" },
    { attempt: 1, offline: true, fixtureId: "fixture", retry: 1 },
  ]) {
    const provider = {
      async extract() {
        return {
          providerId: "fixture-provider",
          modelId: "offline-fixture-v1",
          response: baseResponse,
          parsedResponseCanonicalSha256: semanticExtractionSha256(baseResponse),
          attempt,
        } as never;
      },
    };
    const result = await extractSemanticEvents({
      candidate: candidate("No event."),
      provider,
    });
    assert.equal(result.ok, false);
    if (!result.ok)
      assert.ok(
        result.issues.some(
          (item) => item.code === "INVALID_OFFLINE_PROVIDER_METADATA",
        ),
      );
  }
});

test("provider is invoked exactly once on success and never retried on failure", async () => {
  let successCalls = 0;
  const success = new FixtureSemanticExtractionProvider({
    fixtureId: "counting",
    hash: semanticExtractionSha256,
    response: () => {
      successCalls += 1;
      return output([], { code: "no-supported-event", detail: "None." });
    },
  });
  assert.equal(
    (
      await extractSemanticEvents({
        candidate: candidate("No event."),
        provider: success,
      })
    ).ok,
    true,
  );
  assert.equal(successCalls, 1);
  let failureCalls = 0;
  const failure: SemanticExtractionProvider = {
    async extract() {
      failureCalls += 1;
      throw new Error("fixture failure");
    },
  };
  const result = await extractSemanticEvents({
    candidate: candidate("No event."),
    provider: failure,
  });
  assert.equal(result.ok, false);
  assert.equal(failureCalls, 1);
});

test("duplicates reject expanded/overlapping evidence but preserve material distinctions", async () => {
  const value = candidate(
    "Nova Office opened lab one in May; Nova Office opened lab two in June.",
  );
  await expectRejected(
    value,
    (input) => {
      const one = proposition(input, {
        id: "one",
        actor: ["Nova Office"],
        action: ["opened"],
        object: ["lab one"],
        time: ["May"],
        state: "completed",
        assertion: "direct-assertion",
      });
      return output([
        one,
        {
          ...one,
          propositionId: "two",
          evidenceSpans: [span(input, "Nova Office opened lab one in May")],
        },
      ]);
    },
    "DUPLICATE_PROPOSITION",
  );
  const result = await execute(value, (input) =>
    output([
      proposition(input, {
        id: "one",
        actor: ["Nova Office"],
        action: ["opened"],
        object: ["lab one"],
        time: ["May"],
        state: "completed",
        assertion: "direct-assertion",
      }),
      proposition(input, {
        id: "two",
        actor: ["Nova Office"],
        action: ["opened"],
        object: ["lab two"],
        time: ["June"],
        state: "completed",
        assertion: "direct-assertion",
      }),
    ]),
  );
  assert.equal(result.ok, true);
});

test("allegation and denial sharing event words remain separate", async () => {
  const value = candidate(
    "Union alleged Nova Office closed the lab; Nova Office denied it closed the lab.",
  );
  const result = await execute(value, (input) =>
    output([
      proposition(input, {
        id: "allegation",
        reporter: ["Union"],
        actor: ["Nova Office"],
        action: ["closed"],
        object: ["the lab"],
        state: "completed",
        assertion: "allegation",
      }),
      proposition(input, {
        id: "denial",
        reporter: ["Nova Office"],
        actor: ["Nova Office"],
        action: ["closed"],
        object: ["the lab"],
        state: "completed",
        assertion: "denial",
      }),
    ]),
  );
  assert.equal(result.ok, true);
});

test("two repeated but separately supported completed actions remain distinct", async () => {
  const value = candidate(
    "Nova Office reopened the gate in May; Nova Office reopened the gate in June.",
  );
  const result = await execute(value, (input) => {
    const bulletin = input.bulletins[0]!;
    const firstStart = bulletin.normalizedText.indexOf("Nova Office reopened");
    const secondStart = bulletin.normalizedText.lastIndexOf(
      "Nova Office reopened",
    );
    const build = (id: string, start: number): SemanticProposition => ({
      ...proposition(input, {
        id,
        action: ["reopened"],
        state: "completed",
        assertion: "direct-assertion",
      }),
      evidenceSpans: [
        {
          bulletinId: bulletin.bulletinId,
          start,
          end: start + "Nova Office reopened the gate".length,
          exactText: "Nova Office reopened the gate",
        },
      ],
      roles: {
        actor: null,
        reporter: null,
        actionOwner: null,
        causalActor: null,
        affectedParty: null,
        action: {
          text: "reopened",
          span: {
            bulletinId: bulletin.bulletinId,
            start: start + "Nova Office ".length,
            end: start + "Nova Office reopened".length,
            exactText: "reopened",
          },
        },
        object: null,
        timeReference: null,
      },
    });
    return output([
      build("may-event", firstStart),
      build("june-event", secondStart),
    ]);
  });
  assert.equal(result.ok, true, JSON.stringify(result));
});

test("all-or-nothing rejection returns zero propositions", async () => {
  await expectRejected(
    candidate("Nova Office opened a lab."),
    (input) => {
      const valid = proposition(input, {
        id: "valid",
        action: ["opened"],
        object: ["a lab"],
        state: "completed",
        assertion: "direct-assertion",
      });
      return output([
        valid,
        {
          ...valid,
          propositionId: "bad",
          roles: {
            ...valid.roles,
            action: { ...valid.roles.action, text: "fabricated" },
          },
        },
      ]);
    },
    "ROLE_TEXT_MISMATCH",
  );
});

test("strict parser rejects malformed spans, unknown fields, schema, and forbidden scoring", async () => {
  const value = candidate("Nova Office opened a lab.");
  await expectRejected(
    value,
    (input) => ({
      ...output([
        proposition(input, {
          action: ["opened"],
          state: "completed",
          assertion: "direct-assertion",
        }),
      ]),
      rank: 1,
    }),
    "FORBIDDEN_SCORING_FIELD",
  );
  await expectRejected(
    value,
    () => ({
      ...output([], { code: "no-supported-event", detail: "None." }),
      schemaVersion: "unknown",
    }),
    "UNKNOWN_SCHEMA_VERSION",
  );
  await expectRejected(
    value,
    (input) => {
      const p = proposition(input, {
        action: ["opened"],
        state: "completed",
        assertion: "direct-assertion",
      });
      return output([
        { ...p, evidenceSpans: [{ ...p.evidenceSpans[0]!, end: 999 }] },
      ]);
    },
    "INVALID_SPAN",
  );
});
