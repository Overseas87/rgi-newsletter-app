import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {
  CreateProfessorProfileBodySchema,
  ProfessorProfileSchema,
  UpdateProfessorProfileBodySchema,
} from "@workspace/api-zod";
import {
  PROFESSOR_PROFILES_COLLECTION,
  ProfessorProfileRevisionConflictError,
  createProfessorProfileInDb,
  getProfessorProfileFromDb,
  listProfessorProfilesFromDb,
  professorLibraryWritesEnabled,
  professorWritesDisabledPayload,
  updateProfessorProfileInDb,
} from "../lib/professor-profiles";
import professorRouter, {
  createProfessorRouter,
  writesDisabled,
} from "../routes/professors";

const now = new Date("2026-07-10T00:00:00.000Z");

function makeDb() {
  const store = new Map<string, Record<string, unknown>>();
  const writes: Array<{ id: string; data: Record<string, unknown> }> = [];
  const collection = {
    doc(id?: string) {
      const docId = id ?? "prof_auto_generated_01";
      return {
        id: docId,
        async set(
          data: Record<string, unknown>,
          options?: { merge?: boolean },
        ) {
          writes.push({ id: docId, data: { ...data } });
          store.set(
            docId,
            options?.merge
              ? { ...(store.get(docId) ?? {}), ...data }
              : { ...data },
          );
        },
        async get() {
          const data = store.get(docId);
          return {
            id: docId,
            exists: Boolean(data),
            data: () => data,
          };
        },
      };
    },
    where(field: string, operator: string, value: unknown) {
      assert.equal(field, "status");
      assert.equal(operator, "==");
      return {
        async get() {
          return {
            docs: [...store.entries()]
              .filter(([, data]) => data.status === value)
              .map(([id, data]) => ({ id, data: () => data })),
          };
        },
      };
    },
    async get() {
      return {
        docs: [...store.entries()].map(([id, data]) => ({
          id,
          data: () => data,
        })),
      };
    },
  };
  return {
    collectionName: "",
    store,
    writes,
    db: {
      collection(name: string) {
        assert.equal(name, PROFESSOR_PROFILES_COLLECTION);
        return collection;
      },
      async runTransaction(
        callback: (transaction: {
          get: (ref: { get: () => Promise<unknown> }) => Promise<unknown>;
          set: (
            ref: {
              set: (
                data: Record<string, unknown>,
                options?: { merge?: boolean },
              ) => Promise<void>;
            },
            data: Record<string, unknown>,
            options?: { merge?: boolean },
          ) => void;
        }) => Promise<unknown>,
      ) {
        const pending: Promise<void>[] = [];
        const result = await callback({
          get: (ref) => ref.get(),
          set: (ref, data, options) => {
            pending.push(ref.set(data, options));
          },
        });
        await Promise.all(pending);
        return result;
      },
    },
    FieldValue: {
      serverTimestamp: () => now,
    },
  };
}

const validBody = {
  fullName: "  Dr. Example Professor  ",
  academicTitle: " Professor of Strategy ",
  department: " International Business ",
  coursesTaught: [" Global Strategy ", "Global Strategy", "Leadership"],
  expertiseTags: ["Governance", "governance", "AI Policy"],
  researchInterests: ["Boards", "Responsible AI"],
  professionalExperienceTags: ["board advisory"],
  academicExperienceTags: ["business education"],
  industries: ["Higher Education"],
  topicInterests: ["corporate governance"],
  regions: ["North America"],
  affiliations: ["RGI University"],
  professionalBackground: " Works with boards. ",
  approvedBio: " Approved public bio. ",
  publications: ["Journal article"],
  publicationTopicTags: ["corporate governance"],
  recurringThemes: ["Institutional trust"],
  contactableTopics: ["AI governance"],
  restrictedTopics: ["Active litigation"],
  doNotContactTopics: ["Personal matters"],
  institutionalConflicts: ["Example Corporation"],
  affiliationConcerns: ["Example Foundation"],
  status: "active" as const,
};

test("valid professor profile create body trims strings and deduplicates arrays", () => {
  const parsed = CreateProfessorProfileBodySchema.parse({
    ...validBody,
    coursesTaught: [...validBody.coursesTaught, "  "],
  });
  assert.equal(parsed.fullName, "Dr. Example Professor");
  assert.equal(parsed.academicTitle, "Professor of Strategy");
  assert.equal(parsed.department, "International Business");
  assert.deepEqual(parsed.coursesTaught, ["Global Strategy", "Leadership"]);
  assert.deepEqual(parsed.expertiseTags, ["governance", "ai policy"]);
});

test("professor profile schema supports matching inclusion status and timestamps", () => {
  const parsed = ProfessorProfileSchema.parse({
    ...CreateProfessorProfileBodySchema.parse(validBody),
    id: "prof_auto_generated_01",
    schemaVersion: 2,
    profileRevision: 1,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });
  assert.equal(parsed.status, "active");
  assert.equal(parsed.profileRevision, 1);
  assert.equal(
    ProfessorProfileSchema.parse({ ...parsed, status: "inactive" }).status,
    "inactive",
  );
  assert.throws(
    () => ProfessorProfileSchema.parse({ ...parsed, status: "paused" }),
    /Invalid enum value/,
  );
});

test("invalid required fields fail and update allows partial status changes", () => {
  assert.throws(
    () =>
      CreateProfessorProfileBodySchema.parse({ ...validBody, fullName: " " }),
    /String must contain/,
  );
  assert.throws(() => UpdateProfessorProfileBodySchema.parse({}), /Required/);
  assert.throws(
    () => UpdateProfessorProfileBodySchema.parse({ expectedRevision: 1 }),
    /At least one professor profile field/,
  );
  assert.throws(
    () => UpdateProfessorProfileBodySchema.parse({ status: "inactive" }),
    /Required/,
  );
  assert.throws(
    () =>
      UpdateProfessorProfileBodySchema.parse({
        expectedRevision: 0,
        status: "inactive",
      }),
    /greater than or equal to 1/,
  );
  assert.deepEqual(
    UpdateProfessorProfileBodySchema.parse({
      expectedRevision: 1,
      status: "inactive",
    }),
    {
      expectedRevision: 1,
      status: "inactive",
    },
  );
  assert.throws(
    () =>
      CreateProfessorProfileBodySchema.parse({
        ...validBody,
        id: "prof_forbidden_01",
      }),
    /Unrecognized key/,
  );
  assert.throws(
    () =>
      CreateProfessorProfileBodySchema.parse({
        ...validBody,
        createdAt: now.toISOString(),
      }),
    /Unrecognized key/,
  );
  assert.throws(
    () =>
      UpdateProfessorProfileBodySchema.parse({
        expectedRevision: 1,
        id: "prof_forbidden_01",
      }),
    /Unrecognized key/,
  );
  assert.throws(
    () =>
      UpdateProfessorProfileBodySchema.parse({
        expectedRevision: 1,
        createdAt: now.toISOString(),
      }),
    /Unrecognized key/,
  );
  assert.throws(
    () =>
      CreateProfessorProfileBodySchema.parse({
        ...validBody,
        participationStatus: "available",
      }),
    /Unrecognized key/,
  );
  assert.throws(
    () =>
      CreateProfessorProfileBodySchema.parse({
        ...validBody,
        maxOpenRequests: 2,
      }),
    /Unrecognized key/,
  );
  assert.throws(
    () =>
      UpdateProfessorProfileBodySchema.parse({
        expectedRevision: 1,
        participationStatus: "available",
      }),
    /Unrecognized key/,
  );
  assert.throws(
    () =>
      UpdateProfessorProfileBodySchema.parse({
        expectedRevision: 1,
        maxOpenRequests: 2,
      }),
    /Unrecognized key/,
  );
  assert.throws(
    () =>
      CreateProfessorProfileBodySchema.parse({
        ...validBody,
        status: "paused",
      }),
    /Invalid enum value/,
  );
  assert.throws(
    () =>
      UpdateProfessorProfileBodySchema.parse({
        expectedRevision: 1,
        status: "paused",
      }),
    /Invalid enum value/,
  );
});

test("professor library writes require the exact true flag value", () => {
  const previous = process.env.PROFESSOR_LIBRARY_WRITES_ENABLED;
  const previousReadOnly = process.env.RGI_READ_ONLY_STARTUP;
  delete process.env.PROFESSOR_LIBRARY_WRITES_ENABLED;
  delete process.env.RGI_READ_ONLY_STARTUP;
  try {
    assert.equal(professorLibraryWritesEnabled(), false);
    for (const value of ["", "false", "TRUE", "1", " true "]) {
      process.env.PROFESSOR_LIBRARY_WRITES_ENABLED = value;
      assert.equal(
        professorLibraryWritesEnabled(),
        false,
        `expected ${JSON.stringify(value)} to remain disabled`,
      );
    }
    process.env.PROFESSOR_LIBRARY_WRITES_ENABLED = "true";
    assert.equal(professorLibraryWritesEnabled(), true);
    assert.deepEqual(professorWritesDisabledPayload(), {
      error: "Professor Library writes are disabled",
      code: "PROFESSOR_LIBRARY_WRITES_DISABLED",
      retryable: false,
      userMessage: "Professor Library editing is disabled in this environment.",
    });
    process.env.RGI_READ_ONLY_STARTUP = "true";
    assert.equal(professorLibraryWritesEnabled(), false);
    assert.deepEqual(professorWritesDisabledPayload(), {
      error: "Professor Library writes are blocked by read-only startup",
      code: "READ_ONLY_STARTUP",
      retryable: false,
      userMessage:
        "Professor Library editing is blocked while the application is in read-only mode.",
    });
  } finally {
    if (previous === undefined)
      delete process.env.PROFESSOR_LIBRARY_WRITES_ENABLED;
    else process.env.PROFESSOR_LIBRARY_WRITES_ENABLED = previous;
    if (previousReadOnly === undefined)
      delete process.env.RGI_READ_ONLY_STARTUP;
    else process.env.RGI_READ_ONLY_STARTUP = previousReadOnly;
  }
});

test("disabled writes return a typed 403 response", () => {
  let statusCode = 0;
  let payload: unknown;
  const response = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      payload = body;
      return this;
    },
  };
  writesDisabled(response as never);
  assert.equal(statusCode, 403);
  assert.deepEqual(payload, professorWritesDisabledPayload());
});

test("professor repository uses mocked Firestore auto ids and status updates", async () => {
  const { db, FieldValue, writes } = makeDb();
  const created = await createProfessorProfileInDb(db, FieldValue, validBody);
  assert.equal(created.id, "prof_auto_generated_01");
  assert.equal(created.fullName, "Dr. Example Professor");

  const updated = await updateProfessorProfileInDb(db, FieldValue, created.id, {
    expectedRevision: 1,
    status: "inactive",
  });
  assert.equal(updated?.status, "inactive");
  assert.equal(updated?.profileRevision, 2);

  const writesBeforeConflict = writes.length;
  await assert.rejects(
    () =>
      updateProfessorProfileInDb(db, FieldValue, created.id, {
        expectedRevision: 1,
        fullName: "Stale overwrite",
      }),
    (error) =>
      error instanceof ProfessorProfileRevisionConflictError &&
      error.code === "PROFESSOR_PROFILE_REVISION_CONFLICT" &&
      error.status === 409 &&
      error.expectedRevision === 1 &&
      error.currentRevision === 2,
  );
  assert.equal(writes.length, writesBeforeConflict);
  assert.equal(
    (await getProfessorProfileFromDb(db, created.id))?.fullName,
    "Dr. Example Professor",
  );
  assert.equal(
    (await getProfessorProfileFromDb(db, created.id))?.profileRevision,
    2,
  );

  const inactive = await listProfessorProfilesFromDb(db, {
    status: "inactive",
  });
  assert.equal(inactive.length, 1);
  assert.equal(inactive[0].id, created.id);
  assert.equal(
    (await getProfessorProfileFromDb(db, created.id))?.id,
    created.id,
  );
  assert.equal(await getProfessorProfileFromDb(db, "prof_missing_01"), null);
  assert.equal(
    await updateProfessorProfileInDb(db, FieldValue, "prof_missing_01", {
      expectedRevision: 1,
      status: "inactive",
    }),
    null,
  );
});

test("authorized professor routes create, expose coverage/config, and reject stale updates without writing", async () => {
  const previousAdminKey = process.env.ADMIN_API_KEY;
  const previousWritesEnabled = process.env.PROFESSOR_LIBRARY_WRITES_ENABLED;
  const previousReadOnly = process.env.RGI_READ_ONLY_STARTUP;
  const { db, FieldValue, store, writes } = makeDb();
  const app = express();
  app.use(express.json());
  app.use(
    "/api",
    createProfessorRouter({
      listProfiles: (query) => listProfessorProfilesFromDb(db, query),
      getProfile: (id) => getProfessorProfileFromDb(db, id),
      createProfile: (profile) =>
        createProfessorProfileInDb(db, FieldValue, profile),
      updateProfile: (id, patch) =>
        updateProfessorProfileInDb(db, FieldValue, id, patch),
    }),
  );
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolveListening, reject) => {
    server.once("listening", resolveListening);
    server.once("error", reject);
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
  const authorizedHeaders = {
    "content-type": "application/json",
    "x-admin-api-key": "professor-route-secret",
  };

  try {
    process.env.ADMIN_API_KEY = "professor-route-secret";
    process.env.PROFESSOR_LIBRARY_WRITES_ENABLED = "true";
    process.env.RGI_READ_ONLY_STARTUP = "false";

    let response = await fetch(`${base}/professors/config`, {
      headers: authorizedHeaders,
    });
    assert.equal(response.status, 200);
    const config = (await response.json()) as {
      writesEnabled: boolean;
      taxonomyVersion: string;
      taxonomyTerms: Array<{ slug: string; aliases: string[] }>;
      matchDimensions: Array<{ weight: number }>;
      lowCoverageWarningThreshold: number;
      coverageCalculationVersion: string;
    };
    assert.equal(config.writesEnabled, true);
    assert.equal(config.taxonomyVersion, "rgi-story-topics-v1");
    assert.ok(
      config.taxonomyTerms.some(
        (term) =>
          term.slug === "corporate-governance" &&
          term.aliases.includes("governance"),
      ),
    );
    assert.equal(config.matchDimensions.length, 6);
    assert.equal(
      config.matchDimensions.reduce(
        (sum, dimension) => sum + dimension.weight,
        0,
      ),
      100,
    );
    assert.equal(config.lowCoverageWarningThreshold, 50);
    assert.equal(
      config.coverageCalculationVersion,
      "weighted-dimension-presence-v1",
    );

    response = await fetch(`${base}/professors`, {
      method: "POST",
      headers: authorizedHeaders,
      body: JSON.stringify(validBody),
    });
    assert.equal(response.status, 201);
    const created = (await response.json()) as {
      profile: {
        id: string;
        fullName: string;
        profileRevision: number;
        profileCoverage: number;
        coveredDimensions: string[];
        missingDimensions: string[];
        coverageCalculationVersion: string;
      };
    };
    assert.equal(created.profile.fullName, "Dr. Example Professor");
    assert.equal(created.profile.profileRevision, 1);
    assert.ok(created.profile.profileCoverage > 0);
    assert.ok(created.profile.coveredDimensions.includes("core_expertise"));
    assert.equal(
      created.profile.coveredDimensions.length +
        created.profile.missingDimensions.length,
      6,
    );
    assert.equal(
      created.profile.coverageCalculationVersion,
      "weighted-dimension-presence-v1",
    );

    response = await fetch(`${base}/professors`, {
      headers: authorizedHeaders,
    });
    assert.equal(response.status, 200);
    const list = (await response.json()) as {
      items: Array<{ id: string; profileCoverage: number }>;
    };
    assert.equal(list.items.length, 1);
    assert.equal(list.items[0]?.id, created.profile.id);
    assert.equal(
      list.items[0]?.profileCoverage,
      created.profile.profileCoverage,
    );

    response = await fetch(`${base}/professors/${created.profile.id}`, {
      method: "PATCH",
      headers: authorizedHeaders,
      body: JSON.stringify({ status: "inactive" }),
    });
    assert.equal(response.status, 400);
    assert.equal(
      ((await response.json()) as { code?: string }).code,
      "VALIDATION_FAILED",
    );

    response = await fetch(`${base}/professors/${created.profile.id}`, {
      method: "PATCH",
      headers: authorizedHeaders,
      body: JSON.stringify({ expectedRevision: 1, status: "inactive" }),
    });
    assert.equal(response.status, 200);
    const updated = (await response.json()) as {
      profile: { fullName: string; status: string; profileRevision: number };
    };
    assert.equal(updated.profile.status, "inactive");
    assert.equal(updated.profile.profileRevision, 2);
    assert.equal(store.get(created.profile.id)?.expectedRevision, undefined);

    const writesBeforeConflict = writes.length;
    response = await fetch(`${base}/professors/${created.profile.id}`, {
      method: "PATCH",
      headers: authorizedHeaders,
      body: JSON.stringify({
        expectedRevision: 1,
        fullName: "Stale overwrite",
      }),
    });
    assert.equal(response.status, 409);
    const conflict = (await response.json()) as {
      code: string;
      retryable: boolean;
      userMessage: string;
    };
    assert.equal(conflict.code, "PROFESSOR_PROFILE_REVISION_CONFLICT");
    assert.equal(conflict.retryable, false);
    assert.match(conflict.userMessage, /Refresh and review/);
    assert.equal(writes.length, writesBeforeConflict);
    const persisted = await getProfessorProfileFromDb(db, created.profile.id);
    assert.equal(persisted?.fullName, "Dr. Example Professor");
    assert.equal(persisted?.status, "inactive");
    assert.equal(persisted?.profileRevision, 2);
  } finally {
    await new Promise<void>((resolveClose) =>
      server.close(() => resolveClose()),
    );
    if (previousAdminKey === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = previousAdminKey;
    if (previousWritesEnabled === undefined)
      delete process.env.PROFESSOR_LIBRARY_WRITES_ENABLED;
    else process.env.PROFESSOR_LIBRARY_WRITES_ENABLED = previousWritesEnabled;
    if (previousReadOnly === undefined)
      delete process.env.RGI_READ_ONLY_STARTUP;
    else process.env.RGI_READ_ONLY_STARTUP = previousReadOnly;
  }
});

test("professor routes do not expose a hard-delete endpoint", () => {
  const routeSource = readFileSync(
    resolve(process.cwd(), "src/routes/professors.ts"),
    "utf8",
  );
  assert.equal(routeSource.includes("router.delete"), false);
  assert.equal(routeSource.includes("deleteProfessor"), false);
});

test("professor profile reads fail closed behind internal-editor authorization", async () => {
  const previousAdminKey = process.env.ADMIN_API_KEY;
  const previousEditorUids = process.env.RGI_EDITOR_UIDS;
  const previousNodeEnv = process.env.NODE_ENV;
  const app = express();
  app.use("/api", professorRouter);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolveListening, reject) => {
    server.once("listening", resolveListening);
    server.once("error", reject);
  });
  const port = (server.address() as AddressInfo).port;

  try {
    delete process.env.ADMIN_API_KEY;
    delete process.env.RGI_EDITOR_UIDS;
    process.env.NODE_ENV = "development";
    let response = await fetch(`http://127.0.0.1:${port}/api/professors`);
    assert.equal(response.status, 401);
    const unconfigured = (await response.json()) as { code?: unknown };
    assert.equal(unconfigured.code, "AUTHORIZATION_REQUIRED");

    response = await fetch(`http://127.0.0.1:${port}/api/professors`, {
      headers: { authorization: "Bearer token-without-allowlist" },
    });
    assert.equal(response.status, 503);
    assert.equal(
      ((await response.json()) as { code?: unknown }).code,
      "INTERNAL_EDITOR_AUTH_UNCONFIGURED",
    );

    process.env.ADMIN_API_KEY = "professor-integration-secret";
    response = await fetch(`http://127.0.0.1:${port}/api/professors`, {
      headers: { "x-admin-api-key": "wrong" },
    });
    assert.equal(response.status, 401);
  } finally {
    await new Promise<void>((resolveClose) =>
      server.close(() => resolveClose()),
    );
    if (previousAdminKey === undefined) delete process.env.ADMIN_API_KEY;
    else process.env.ADMIN_API_KEY = previousAdminKey;
    if (previousEditorUids === undefined) delete process.env.RGI_EDITOR_UIDS;
    else process.env.RGI_EDITOR_UIDS = previousEditorUids;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});
