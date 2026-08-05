import { expect, request as requestFactory, test } from "@playwright/test";

const EDITOR_EMAIL = "editor@rgi-e2e.test";
const EDITOR_PASSWORD = "local-emulator-editor-password";
const OUTSIDER_EMAIL = "outsider@rgi-e2e.test";
const OUTSIDER_PASSWORD = "local-emulator-outsider-password";
const API_URL = "http://127.0.0.1:3013";
const DISABLED_API_URL = "http://127.0.0.1:3014";
const READ_ONLY_API_URL = "http://127.0.0.1:3015";

async function emulatorIdToken(email: string, password: string) {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim() ?? "";
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() ?? "";
  if (!/^(?:127\.0\.0\.1|localhost):\d+$/.test(host)) {
    throw new Error("FIREBASE_AUTH_EMULATOR_HOST must be loopback.");
  }
  if (!projectId.startsWith("demo-")) {
    throw new Error("FIREBASE_PROJECT_ID must identify a demo project.");
  }
  const response = await fetch(
    `http://${host}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const payload = (await response.json()) as {
    idToken?: unknown;
    error?: { message?: unknown };
  };
  if (!response.ok || typeof payload.idToken !== "string") {
    throw new Error(
      `Auth emulator sign-in failed: ${String(payload.error?.message ?? response.status)}.`,
    );
  }
  return payload.idToken;
}

type ProfessorView = {
  id: string;
  fullName: string;
  department: string;
  profileRevision: number;
  profileCoverage: number;
};

type CurrentWindow = {
  window: { asOf: string; snapshotRevision: number } | null;
  items: Array<{
    id: string;
    primaryArticleId: number;
    shortlistPosition: number;
    normalizedRgiRelevanceScore: number;
    selectedProfessor: unknown;
    professorMatches: Array<{
      professorId: string;
      profileRevision: number;
    }>;
  }>;
};

function shortlistIdentity(payload: CurrentWindow) {
  return payload.items.map((item) => ({
    primaryArticleId: item.primaryArticleId,
    shortlistPosition: item.shortlistPosition,
    normalizedRgiRelevanceScore: item.normalizedRgiRelevanceScore,
  }));
}

test("an authorized editor creates and revision-safely edits profiles without changing the frozen shortlist", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(error.message));

  const editorToken = await emulatorIdToken(EDITOR_EMAIL, EDITOR_PASSWORD);
  const outsiderToken = await emulatorIdToken(
    OUTSIDER_EMAIL,
    OUTSIDER_PASSWORD,
  );
  const editorApi = await requestFactory.newContext({
    baseURL: API_URL,
    extraHTTPHeaders: { authorization: `Bearer ${editorToken}` },
  });

  const anonymousApi = await requestFactory.newContext({ baseURL: API_URL });
  const anonymousCreate = await anonymousApi.post("/api/professors", {
    data: {
      fullName: "Unauthorized Professor",
      academicTitle: "Professor",
      department: "Management",
    },
  });
  expect(anonymousCreate.status()).toBe(401);
  expect(await anonymousCreate.json()).toMatchObject({
    code: "AUTHORIZATION_REQUIRED",
  });
  await anonymousApi.dispose();

  const outsiderApi = await requestFactory.newContext({
    baseURL: API_URL,
    extraHTTPHeaders: { authorization: `Bearer ${outsiderToken}` },
  });
  const outsiderEdit = await outsiderApi.patch(
    "/api/professors/prof_e2e_editor",
    { data: { expectedRevision: 1, department: "Forbidden change" } },
  );
  expect(outsiderEdit.status()).toBe(403);
  expect(await outsiderEdit.json()).toMatchObject({
    code: "INTERNAL_EDITOR_ACCESS_DENIED",
  });
  await outsiderApi.dispose();

  for (const [baseURL, expectedCode] of [
    [DISABLED_API_URL, "PROFESSOR_LIBRARY_WRITES_DISABLED"],
    [READ_ONLY_API_URL, "READ_ONLY_STARTUP"],
  ] as const) {
    const guardedApi = await requestFactory.newContext({
      baseURL,
      extraHTTPHeaders: { authorization: `Bearer ${editorToken}` },
    });
    const response = await guardedApi.post("/api/professors", {
      data: {
        fullName: "Guarded Professor",
        academicTitle: "Professor",
        department: "Management",
      },
    });
    expect(response.status()).toBe(403);
    expect(await response.json()).toMatchObject({ code: expectedCode });
    await guardedApi.dispose();
  }

  const beforeResponse = await editorApi.get(
    "/api/opportunity-windows/current",
  );
  expect(beforeResponse.status()).toBe(200);
  const before = (await beforeResponse.json()) as CurrentWindow;
  expect(before.window).not.toBeNull();
  expect(before.items.length).toBeGreaterThan(0);
  const frozenIds = before.items.map((item) => item.id);
  const frozenShortlist = shortlistIdentity(before);
  const frozenSelections = before.items.map((item) => item.selectedProfessor);

  await page.goto("/professors");
  await page.getByTestId("editor-auth-email").fill(EDITOR_EMAIL);
  await page.getByTestId("editor-auth-password").fill(EDITOR_PASSWORD);
  await page.getByTestId("editor-auth-sign-in").click();
  await expect(page.getByTestId("editor-auth-signed-in")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Professor Library" }),
  ).toBeVisible();
  await expect(page.locator('[data-testid^="professor-card-"]')).toHaveCount(4);

  await page.getByTestId("professor-search").fill("Corporate Governance");
  await expect(
    page.getByTestId("professor-card-prof_e2e_editor"),
  ).toBeVisible();
  await expect(page.locator('[data-testid^="professor-card-"]')).toHaveCount(1);
  await page.getByTestId("professor-search").fill("");
  await page.getByTestId("professor-status-filter").click();
  await page.getByRole("option", { name: /Inactive/ }).click();
  await expect(page.getByTestId("professor-filter-empty")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();

  await page.getByTestId("edit-professor-prof_e2e_editor").click();
  await expect(
    page.getByRole("heading", { name: "Edit Professor Editor Fixture" }),
  ).toBeVisible();
  await expect(page.getByTestId("professor-coverage")).toBeVisible();
  await page.getByLabel("Department").fill("Governance and Leadership");
  await page.getByTestId("taxonomy-expertiseTags").click();
  await page
    .getByRole("option", { name: "Leadership & Organizations" })
    .click();
  await page.keyboard.press("Escape");
  await page.getByTestId("btn-save-professor").click();
  await expect(page.getByTestId("professor-save-success")).toContainText(
    "Professor Editor Fixture was updated",
  );

  let profileResponse = await editorApi.get("/api/professors/prof_e2e_editor");
  expect(profileResponse.status()).toBe(200);
  let saved = (await profileResponse.json()) as { profile: ProfessorView };
  expect(saved.profile).toMatchObject({
    department: "Governance and Leadership",
    profileRevision: 2,
  });
  expect(saved.profile.profileCoverage).toBeGreaterThan(0);

  const stillFrozenResponse = await editorApi.get(
    "/api/opportunity-windows/current",
  );
  const stillFrozen = (await stillFrozenResponse.json()) as CurrentWindow;
  expect(stillFrozen.items.map((item) => item.id)).toEqual(frozenIds);
  expect(shortlistIdentity(stillFrozen)).toEqual(frozenShortlist);
  expect(stillFrozen.items.map((item) => item.selectedProfessor)).toEqual(
    frozenSelections,
  );

  const recalculatedResponse = await editorApi.post(
    "/api/opportunity-windows/calculate",
    {
      data: {
        asOf: before.window!.asOf,
        snapshotRevision: (before.window?.snapshotRevision ?? 1) + 1,
      },
    },
  );
  expect([200, 201]).toContain(recalculatedResponse.status());
  const recalculated = (await recalculatedResponse.json()) as CurrentWindow & {
    opportunities: CurrentWindow["items"];
  };
  expect(
    shortlistIdentity({ ...recalculated, items: recalculated.opportunities }),
  ).toEqual(frozenShortlist);
  expect(
    recalculated.opportunities.some((opportunity) =>
      opportunity.professorMatches.some(
        (match) =>
          match.professorId === "prof_e2e_editor" &&
          match.profileRevision === 2,
      ),
    ),
  ).toBe(true);

  await page.getByTestId("edit-professor-prof_e2e_editor").click();
  await page.getByLabel("Academic title").fill("My stale title");
  const externalEdit = await editorApi.patch(
    "/api/professors/prof_e2e_editor",
    {
      data: {
        expectedRevision: 2,
        department: "Externally reviewed department",
      },
    },
  );
  expect(externalEdit.status()).toBe(200);
  await page.getByTestId("btn-save-professor").click();
  await expect(page.getByTestId("professor-conflict")).toContainText(
    "Your edits were not saved or overwritten",
  );
  await expect(page.getByLabel("Academic title")).toHaveValue("My stale title");
  await page.getByTestId("professor-review-latest").click();
  await expect(page.getByLabel("Department")).toHaveValue(
    "Externally reviewed department",
  );
  await expect(page.getByLabel("Academic title")).toHaveValue("Professor");
  await page.getByTestId("btn-cancel-professor").click();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("btn-add-professor").click();
  await page.getByLabel("Full name").fill("Professor Mobile Fixture");
  await page.getByLabel("Academic title").fill("Professor of Strategy");
  await page.getByLabel("Department").fill("Executive Leadership");
  await page.getByTestId("taxonomy-expertiseTags").click();
  await page.getByRole("option", { name: "Corporate Governance" }).click();
  await page.keyboard.press("Escape");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByTestId("btn-save-professor").click();
  await expect(page.getByTestId("professor-save-success")).toContainText(
    "Professor Mobile Fixture was added",
  );
  await expect(
    page.getByText("Professor Mobile Fixture", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  const afterCreateResponse = await editorApi.get(
    "/api/opportunity-windows/current",
  );
  const afterCreate = (await afterCreateResponse.json()) as CurrentWindow;
  expect(shortlistIdentity(afterCreate)).toEqual(frozenShortlist);
  expect(afterCreate.items.map((item) => item.selectedProfessor)).toEqual(
    frozenSelections,
  );
  expect(
    consoleErrors.filter((message) => !message.includes("409 (Conflict)")),
  ).toEqual([]);
  expect(
    consoleErrors.filter((message) => message.includes("409 (Conflict)")),
  ).toHaveLength(1);

  await editorApi.dispose();
});
