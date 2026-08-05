import { expect, test, type Page, type Route } from "@playwright/test";

const timestamp = "2026-08-05T09:00:00.000Z";

const matchDimensions = [
  {
    key: "core_expertise",
    label: "Core expertise",
    weight: 30,
    fields: ["expertiseTags"],
  },
  {
    key: "research_and_teaching",
    label: "Research interests and teaching",
    weight: 15,
    fields: ["researchInterests", "coursesTaught"],
  },
  {
    key: "experience_and_industries",
    label: "Professional/academic experience and industries",
    weight: 15,
    fields: [
      "professionalExperienceTags",
      "academicExperienceTags",
      "industries",
    ],
  },
  {
    key: "topic_interests",
    label: "Topic interests and contactable topics",
    weight: 15,
    fields: ["topicInterests", "contactableTopics"],
  },
  {
    key: "publications_and_themes",
    label: "Past-publication topics and recurring themes",
    weight: 15,
    fields: ["publicationTopicTags", "recurringThemes"],
  },
  {
    key: "regions_and_affiliations",
    label: "Regions and affiliations",
    weight: 10,
    fields: ["regions", "affiliations"],
  },
] as const;

const config = {
  writesEnabled: true,
  taxonomyVersion: "rgi-story-topics-v1",
  taxonomyTerms: [
    {
      slug: "corporate-governance",
      label: "Corporate Governance",
      aliases: ["governance"],
    },
    {
      slug: "leadership-and-organizations",
      label: "Leadership & Organizations",
      aliases: ["leadership"],
    },
    { slug: "education", label: "Education", aliases: [] },
    { slug: "europe", label: "Europe", aliases: [] },
    { slug: "global", label: "Global", aliases: [] },
  ],
  matchDimensions,
  lowCoverageWarningThreshold: 50,
  coverageCalculationVersion: "weighted-dimension-presence-v1",
};

function profile(
  id: string,
  fullName: string,
  status: "active" | "inactive",
  expertiseTags: string[],
  revision = 1,
) {
  const primaryTopic = expertiseTags[0] ?? "Education";
  return {
    id,
    fullName,
    academicTitle: "Professor of Management",
    department: "Management and Executive Leadership",
    coursesTaught: ["Boards and Institutions"],
    expertiseTags,
    researchInterests: [primaryTopic],
    professionalExperienceTags: [primaryTopic],
    academicExperienceTags: [primaryTopic],
    industries: [primaryTopic],
    topicInterests: [primaryTopic],
    regions: ["Europe"],
    affiliations: ["Rollins College"],
    professionalBackground: "Advises institutional leaders and boards.",
    approvedBio: "Approved internal biography.",
    publications: ["Judgment in the Boardroom"],
    publicationTopicTags: [primaryTopic],
    recurringThemes: [primaryTopic],
    contactableTopics: [primaryTopic],
    restrictedTopics: [],
    doNotContactTopics: [],
    institutionalConflicts: [],
    affiliationConcerns: [],
    status,
    schemaVersion: 2,
    profileRevision: revision,
    createdAt: timestamp,
    updatedAt: timestamp,
    profileCoverage: 100,
    coveredDimensions: matchDimensions.map((dimension) => dimension.key),
    missingDimensions: [],
    coverageCalculationVersion: "weighted-dimension-presence-v1",
  };
}

type ProfessorView = ReturnType<typeof profile>;

async function fulfillJson(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

async function mockProfessorApi(
  page: Page,
  options: {
    initial?: ProfessorView[];
    delayMs?: number;
    listErrorCount?: number;
    conflictOnFirstUpdate?: boolean;
  } = {},
) {
  let profiles = structuredClone(
    options.initial ?? [
      profile("prof_alpha_01", "Professor Alpha", "active", [
        "Corporate Governance",
      ]),
      profile("prof_beta_001", "Professor Beta", "inactive", ["Education"]),
    ],
  );
  let listErrorsRemaining = options.listErrorCount ?? 0;
  let shouldConflict = options.conflictOnFirstUpdate ?? false;
  const createBodies: unknown[] = [];
  const updateBodies: unknown[] = [];

  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    if (options.delayMs) {
      await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    }
    if (path === "/api/professors/config") {
      return fulfillJson(route, config);
    }
    if (path === "/api/professors" && request.method() === "GET") {
      if (listErrorsRemaining > 0) {
        listErrorsRemaining -= 1;
        return fulfillJson(
          route,
          {
            error: "Professor profiles are temporarily unavailable.",
            code: "FIRESTORE_TEMPORARILY_DEGRADED",
            retryable: true,
          },
          503,
        );
      }
      const status = url.searchParams.get("status");
      const items = status
        ? profiles.filter((item) => item.status === status)
        : profiles;
      return fulfillJson(route, {
        items,
        total: items.length,
        writesEnabled: true,
      });
    }
    if (path === "/api/professors" && request.method() === "POST") {
      const body = request.postDataJSON() as Record<string, unknown>;
      createBodies.push(body);
      const created = {
        ...profile(
          "prof_created_01",
          String(body.fullName),
          body.status === "inactive" ? "inactive" : "active",
          (body.expertiseTags as string[]) ?? [],
        ),
        ...body,
      } as ProfessorView;
      profiles = [...profiles, created];
      return fulfillJson(route, { profile: created, writesEnabled: true }, 201);
    }
    const detailMatch = path.match(/^\/api\/professors\/([^/]+)$/);
    if (detailMatch && request.method() === "GET") {
      const found = profiles.find((item) => item.id === detailMatch[1]);
      return found
        ? fulfillJson(route, { profile: found, writesEnabled: true })
        : fulfillJson(
            route,
            {
              error: "Professor profile not found",
              code: "PROFESSOR_PROFILE_NOT_FOUND",
              retryable: false,
            },
            404,
          );
    }
    if (detailMatch && request.method() === "PATCH") {
      const body = request.postDataJSON() as Record<string, unknown>;
      updateBodies.push(body);
      const index = profiles.findIndex((item) => item.id === detailMatch[1]);
      if (shouldConflict) {
        shouldConflict = false;
        profiles[index] = {
          ...profiles[index],
          department: "Institutional Leadership",
          profileRevision: profiles[index].profileRevision + 1,
          updatedAt: "2026-08-05T10:00:00.000Z",
        };
        return fulfillJson(
          route,
          {
            error: "Professor profile revision conflict",
            code: "PROFESSOR_PROFILE_REVISION_CONFLICT",
            retryable: false,
            userMessage:
              "This professor profile changed after you opened it. Refresh and review the latest profile before saving again.",
          },
          409,
        );
      }
      const { expectedRevision: _expectedRevision, ...writable } = body;
      profiles[index] = {
        ...profiles[index],
        ...writable,
        profileRevision: profiles[index].profileRevision + 1,
        updatedAt: "2026-08-05T11:00:00.000Z",
      };
      return fulfillJson(route, {
        profile: profiles[index],
        writesEnabled: true,
      });
    }
    return fulfillJson(route, {});
  });

  return {
    profiles: () => profiles,
    createBodies,
    updateBodies,
  };
}

function trackBrowserErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test("Professor Library lists, searches, filters, and remains responsive", async ({
  page,
}) => {
  const errors = trackBrowserErrors(page);
  await mockProfessorApi(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/professors");

  await expect(
    page.getByRole("heading", { name: "Professor Library" }),
  ).toBeVisible();
  await expect(page.getByTestId("professor-profile-list")).toBeVisible();
  await expect(page.locator('[data-testid^="professor-card-"]')).toHaveCount(2);
  await expect(
    page.getByTestId("professor-coverage-prof_alpha_01"),
  ).toContainText("100%");

  await page.getByTestId("professor-search").fill("governance");
  await expect(page.getByTestId("professor-card-prof_alpha_01")).toBeVisible();
  await expect(page.getByTestId("professor-card-prof_beta_001")).toHaveCount(0);
  await page.getByTestId("professor-search").fill("");

  await page.getByTestId("professor-status-filter").click();
  await page.getByRole("option", { name: /Inactive/ }).click();
  await expect(page.getByTestId("professor-card-prof_beta_001")).toBeVisible();
  await expect(page.getByTestId("professor-card-prof_alpha_01")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("professor-card-prof_beta_001")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("an editor validates, cancels, and creates a controlled profile", async ({
  page,
}) => {
  const errors = trackBrowserErrors(page);
  const api = await mockProfessorApi(page);
  await page.goto("/professors");

  await page.getByTestId("btn-add-professor").click();
  await expect(page.getByTestId("professor-form")).toBeVisible();
  await page.getByTestId("btn-save-professor").click();
  await expect(page.getByText("Full name is required.")).toBeVisible();
  await expect(page.getByText("Academic title is required.")).toBeVisible();
  await expect(page.getByText("Department is required.")).toBeVisible();

  await page.getByLabel("Full name").fill("Professor New Draft");
  await page.getByTestId("btn-cancel-professor").click();
  await expect(page.getByTestId("professor-unsaved-dialog")).toBeVisible();
  await page.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByLabel("Full name")).toHaveValue("Professor New Draft");
  await page.getByTestId("btn-cancel-professor").click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await expect(page.getByTestId("professor-profile-list")).toBeVisible();

  await page.getByTestId("btn-add-professor").click();
  await page.getByLabel("Full name").fill("Professor New");
  await page.getByLabel("Academic title").fill("Professor of Strategy");
  await page.getByLabel("Department").fill("Executive Leadership");
  await page.getByTestId("taxonomy-expertiseTags").click();
  await page.getByRole("option", { name: "Corporate Governance" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("professor-coverage")).toContainText("30%");
  await page.getByTestId("btn-save-professor").click();

  await expect(page.getByTestId("professor-save-success")).toContainText(
    "Professor New was added",
  );
  await expect(
    page.getByTestId("professor-card-prof_created_01"),
  ).toBeVisible();
  expect(api.createBodies).toHaveLength(1);
  expect(api.createBodies[0]).toMatchObject({
    fullName: "Professor New",
    academicTitle: "Professor of Strategy",
    department: "Executive Leadership",
    expertiseTags: ["Corporate Governance"],
    status: "active",
  });
  expect(errors).toEqual([]);
});

test("editing requires revision review after a stale-write conflict", async ({
  page,
}) => {
  const errors = trackBrowserErrors(page);
  const api = await mockProfessorApi(page, { conflictOnFirstUpdate: true });
  await page.goto("/professors");
  await page.getByTestId("edit-professor-prof_alpha_01").click();
  await expect(
    page.getByRole("heading", { name: "Edit Professor Alpha" }),
  ).toBeVisible();

  await page.getByLabel("Department").fill("My stale department");
  await page.getByTestId("btn-save-professor").click();
  await expect(page.getByTestId("professor-conflict")).toContainText(
    "Your edits were not saved or overwritten",
  );
  await expect(page.getByTestId("professor-conflict")).toContainText(
    "Latest revision 2 changed: Department",
  );
  await expect(page.getByLabel("Department")).toHaveValue(
    "My stale department",
  );

  await page.getByTestId("professor-review-latest").click();
  await expect(page.getByLabel("Department")).toHaveValue(
    "Institutional Leadership",
  );
  await page.getByLabel("Department").fill("Reviewed Institutional Leadership");
  await page.getByTestId("btn-save-professor").click();
  await expect(page.getByTestId("professor-save-success")).toContainText(
    "Professor Alpha was updated",
  );
  expect(api.updateBodies).toHaveLength(2);
  expect(api.updateBodies[0]).toMatchObject({ expectedRevision: 1 });
  expect(api.updateBodies[1]).toMatchObject({
    expectedRevision: 2,
    department: "Reviewed Institutional Leadership",
  });
  expect(
    api.profiles().find((item) => item.id === "prof_alpha_01"),
  ).toMatchObject({
    profileRevision: 3,
    department: "Reviewed Institutional Leadership",
  });
  expect(
    errors.filter((message) => !message.includes("409 (Conflict)")),
  ).toEqual([]);
  expect(
    errors.filter((message) => message.includes("409 (Conflict)")),
  ).toHaveLength(1);
});

test("Professor Library distinguishes loading, empty, and recoverable failure states", async ({
  page,
}) => {
  await mockProfessorApi(page, { delayMs: 500 });
  await page.goto("/professors");
  await expect(page.getByTestId("professor-list-loading")).toBeVisible();
  await expect(page.getByTestId("professor-profile-list")).toBeVisible();

  await page.unrouteAll();
  await mockProfessorApi(page, { initial: [] });
  await page.reload();
  await expect(page.getByTestId("professor-library-empty")).toContainText(
    "No professor profiles yet",
  );

  await page.unrouteAll();
  await mockProfessorApi(page, { listErrorCount: 1 });
  await page.reload();
  await expect(page.getByTestId("professor-list-error")).toContainText(
    "Professor profiles failed to load",
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("professor-profile-list")).toBeVisible();
});
