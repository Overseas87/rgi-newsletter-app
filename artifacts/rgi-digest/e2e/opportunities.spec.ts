import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";

const calculatedAt = "2026-07-20T12:00:00.000Z";
const windowSnapshot = {
  id: "window_20260720T100000000Z_story-opportunities-v1_r1",
  snapshotRevision: 1,
  asOf: "2026-07-20T15:00:00.000Z",
  windowStart: "2026-07-19T10:00:00.000Z",
  windowEnd: "2026-07-20T10:00:00.000Z",
  operationalTimezone: "America/New_York",
  localCutoff: "06:00",
  calculatedAt,
  status: "completed",
  configurationVersion: "story-opportunities-v1",
  windowAlgorithmVersion: "eastern-cutoff-24h-v1",
  selectionAlgorithmVersion: "rgi-shortlist-diversity-v1",
  scoringVersion: "stored-canonical-rgi-relevance",
  normalizationVersion: "stored-relevancy-1-to-10-x10-v1",
  taxonomyVersion: "rgi-story-topics-v1",
  matchingAlgorithmVersion: "deterministic-six-dimension-v1",
  coverageCalculationVersion: "weighted-dimension-presence-v1",
  minimumNormalizedRelevance: 60,
  maximumOpportunities: 15,
  maximumPerSource: 2,
  maximumPerPrimaryTopic: 3,
  lowCoverageWarningThreshold: 50,
  totalArticlesConsidered: 42,
  eligibleArticleCount: 30,
  qualifyingArticleCount: 12,
  opportunityCount: 2,
  fallbackTimestampCount: 1,
};

const dimensionNames = [
  ["core_expertise", "Core expertise", 30],
  ["research_and_teaching", "Research interests and teaching", 15],
  [
    "experience_and_industries",
    "Professional/academic experience and industries",
    15,
  ],
  ["topic_interests", "Topic interests and contactable topics", 15],
  [
    "publications_and_themes",
    "Past-publication topics and recurring themes",
    15,
  ],
  ["regions_and_affiliations", "Regions and affiliations", 10],
] as const;

function professorMatch(
  id: string,
  name: string,
  score: number,
  rank: number | null,
  label: "strong" | "plausible" | "weak",
  excluded = false,
) {
  const dimensionScore = score >= 70 ? 80 : score >= 50 ? 50 : 0;
  return {
    professorId: id,
    professorName: name,
    profileRevision: 2,
    rank,
    totalFitScore: score,
    label,
    dimensions: dimensionNames.map(
      ([dimension, dimensionLabel, weight], index) => ({
        dimension,
        label: dimensionLabel,
        weight,
        dimensionScore:
          index === 0
            ? score >= 70
              ? 100
              : score >= 50
                ? 80
                : score > 0
                  ? 100
                  : 0
            : dimensionScore,
        weightedContribution: index === 0 ? Math.min(30, score) : 0,
        matchType: index === 0 ? "exact" : dimensionScore ? "alias" : "none",
        opportunityConcept:
          dimensionScore || index === 0 ? "leadership-organizations" : null,
        opportunityLabel:
          dimensionScore || index === 0 ? "Leadership & Organizations" : null,
        professorField:
          dimensionScore || index === 0
            ? index === 0
              ? "expertiseTags"
              : dimension
            : null,
        professorValue:
          dimensionScore || index === 0 ? "Leadership & Organizations" : null,
      }),
    ),
    profileCoverage: score >= 50 ? 85 : 30,
    coveredDimensions:
      score >= 50
        ? dimensionNames.slice(0, 5).map(([key]) => key)
        : ["core_expertise"],
    missingDimensions:
      score >= 50
        ? ["regions_and_affiliations"]
        : dimensionNames.slice(1).map(([key]) => key),
    taxonomyVersion: "rgi-story-topics-v1",
    matchingAlgorithmVersion: "deterministic-six-dimension-v1",
    coverageCalculationVersion: "weighted-dimension-presence-v1",
    exclusions: excluded ? ["Hard restricted topic: leadership."] : [],
    warnings:
      label === "weak"
        ? [
            "Weak professor fit: selection requires an editor override reason.",
            "Low profile coverage: 30% is below the 50% review threshold.",
          ]
        : [],
    rationale: `${label[0].toUpperCase()}${label.slice(1)} match (${score}/100). Core expertise matched approved leadership evidence.`,
  };
}

const matches = [
  professorMatch("prof_alpha_01", "Professor Alpha", 82, 1, "strong"),
  professorMatch("prof_beta_001", "Professor Beta", 61, 2, "plausible"),
  professorMatch("prof_gamma_01", "Professor Gamma", 30, 3, "weak"),
  professorMatch("prof_delta_01", "Professor Delta", 75, null, "strong", true),
];

function opportunity(id: string, position: number, fallback = false) {
  return {
    id,
    revision: 1,
    windowId: windowSnapshot.id,
    windowStart: windowSnapshot.windowStart,
    windowEnd: windowSnapshot.windowEnd,
    operationalTimezone: "America/New_York",
    primaryArticleId: 100 + position,
    primaryEvidence: {
      articleId: 100 + position,
      headline:
        position === 1
          ? "Leadership systems face a new test"
          : "Universities rethink executive education",
      canonicalUrl: `https://example.com/story-${position}`,
      sourceName: position === 1 ? "Example News" : "Campus Journal",
      sourceUrl: "https://example.com",
      author: "Reporter",
      excerpt: "A bounded source-evidence excerpt for editor review.",
      publishedAt: fallback ? null : "2026-07-20T09:00:00.000Z",
      scrapedAt: "2026-07-20T09:05:00.000Z",
      effectivePublishedAt: "2026-07-20T09:00:00.000Z",
      timestampSource: fallback ? "scrapedAt" : "publishedAt",
      timestampFallback: fallback,
      capturedAt: calculatedAt,
      contentHash: "a".repeat(64),
    },
    supportingEvidence: [],
    sourceName: position === 1 ? "Example News" : "Campus Journal",
    canonicalUrl: `https://example.com/story-${position}`,
    effectivePublishedAt: "2026-07-20T09:00:00.000Z",
    timestampSource: fallback ? "scrapedAt" : "publishedAt",
    timestampFallback: fallback,
    originalRgiRelevanceScore: position === 1 ? 8.4 : 7.7,
    originalRgiRelevanceScale: "1-10",
    originalRgiRelevanceField: "relevancyScore",
    normalizedRgiRelevanceScore: position === 1 ? 84 : 77,
    relevanceExplanation:
      "The stored RGI score identifies a timely leadership implication.",
    relevanceComponents: { sourceAuthority: 8 },
    relevanceScoringVersion: "rgi-v1",
    relevanceNormalizationVersion: "stored-relevancy-1-to-10-x10-v1",
    sourceAuthorityScore: 8,
    primaryTopic: position === 1 ? "leadership-organizations" : "education",
    primaryTopicLabel:
      position === 1 ? "Leadership & Organizations" : "Education",
    normalizedTopics:
      position === 1 ? ["leadership-and-organizations"] : ["education"],
    unknownTaxonomyTerms: [],
    discipline: "System Vitality",
    industries: [],
    regions: [],
    entities: [],
    recommendedAngle: "What institutional leaders should understand now.",
    shortlistPosition: position,
    selectionConfiguration: {
      minimumNormalizedRelevance: 60,
      maximumOpportunities: 15,
      maximumPerSource: 2,
      maximumPerPrimaryTopic: 3,
      selectionAlgorithmVersion: "rgi-shortlist-diversity-v1",
    },
    professorMatches:
      position === 2
        ? [{ ...matches[1], rank: 1, totalFitScore: 69.999 }]
        : matches,
    selectedProfessor: null,
    selectionHistory: [],
    workflowState: "shortlisted",
    createdAt: calculatedAt,
    updatedAt: calculatedAt,
    configurationVersion: "story-opportunities-v1",
    taxonomyVersion: "rgi-story-topics-v1",
    matchingAlgorithmVersion: "deterministic-six-dimension-v1",
  };
}

const opportunities = [
  opportunity("opp_browser_01", 1),
  opportunity("opp_browser_02", 2, true),
];

async function fulfillJson(route: Route, value: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(value),
  });
}

async function focusWithTab(
  page: Page,
  target: Locator,
  maximumPresses = 30,
) {
  for (let press = 0; press < maximumPresses; press += 1) {
    if (await target.evaluate((element) => element === document.activeElement))
      return;
    await page.keyboard.press("Tab");
  }

  await expect(target).toBeFocused();
}

async function expectFocusInside(container: Locator) {
  await expect
    .poll(() =>
      container.evaluate((element) => element.contains(document.activeElement)),
    )
    .toBe(true);
}

async function mockApi(
  page: Page,
  mode:
    | "normal"
    | "no-window"
    | "empty"
    | "unauthorized"
    | "forbidden"
    | "reads-disabled"
    | "error-once"
    | "slow"
    | "profile-conflict"
    | "discovery-success"
    | "discovery-no-professors"
    | "discovery-empty"
    | "discovery-error" = "normal",
) {
  let currentOpportunity = structuredClone(opportunities[0]);
  let currentWindowRequests = 0;
  let discoveryRequests = 0;
  let discoveryCompleted = false;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/health")
      return fulfillJson(route, {
        status: "ok",
        database: "firestore",
        runtime: { firestoreProjectId: "demo-rgi-browser" },
      });
    if (path === "/api/scrape/status")
      return fulfillJson(route, { isRunning: false });
    if (path === "/api/digest") return fulfillJson(route, []);
    if (path === "/api/dashboard/summary") return fulfillJson(route, {});
    if (path === "/api/articles") return fulfillJson(route, []);
    if (path === "/api/sources") return fulfillJson(route, []);
    if (
      mode === "unauthorized" &&
      path.startsWith("/api/opportunity-windows")
    ) {
      return fulfillJson(
        route,
        { error: "Unauthorized", code: "UNAUTHORIZED" },
        401,
      );
    }
    if (path === "/api/opportunity-windows/config")
      return fulfillJson(route, { readsEnabled: true, writesEnabled: true });
    if (
      path === "/api/opportunity-windows/discover" &&
      request.method() === "POST"
    ) {
      discoveryRequests += 1;
      if (mode === "discovery-no-professors")
        await new Promise((resolve) => setTimeout(resolve, 500));
      if (mode === "discovery-error")
        return fulfillJson(
          route,
          {
            error: "Configured Sources could not be collected.",
            code: "STORY_DISCOVERY_INGESTION_FAILED",
            retryable: false,
            userMessage:
              "Configured Sources could not be collected. The existing shortlist was not changed.",
          },
          502,
        );
      discoveryCompleted = true;
      const discoveredItems =
        mode === "discovery-empty"
          ? []
          : mode === "discovery-no-professors"
            ? opportunities.map((item) => ({
                ...item,
                professorMatches: [],
              }))
            : opportunities;
      const discoveredWindow = {
        ...windowSnapshot,
        opportunityCount: discoveredItems.length,
      };
      return fulfillJson(route, {
        created: true,
        window: discoveredWindow,
        opportunities: discoveredItems,
        ingestion: {
          status: "completed",
          message: "Configured Sources collected.",
          configuredSourceCount: 5,
          successfulSourceCount: 5,
          failedSourceCount: 0,
          articlesCollected: 8,
          articlesSaved: discoveredItems.length,
          duplicatesSkipped: 2,
        },
        professorProfileCount:
          mode === "discovery-no-professors" ? 0 : 4,
        professorMatchingAvailable: mode !== "discovery-no-professors",
        readsEnabled: true,
        writesEnabled: true,
      });
    }
    if (path === "/api/opportunity-windows/current") {
      currentWindowRequests += 1;
      if (mode === "slow")
        await new Promise((resolve) => setTimeout(resolve, 700));
      if (mode === "error-once" && currentWindowRequests === 1)
        return fulfillJson(
          route,
          { error: "Temporary upstream failure", code: "UPSTREAM_ERROR" },
          500,
        );
      if (mode === "forbidden")
        return fulfillJson(
          route,
          {
            error: "Authenticated editor access is required",
            code: "INTERNAL_EDITOR_FORBIDDEN",
          },
          403,
        );
      if (mode === "reads-disabled")
        return fulfillJson(
          route,
          {
            error: "Story Opportunity reads are disabled",
            code: "STORY_OPPORTUNITIES_READS_DISABLED",
          },
          403,
        );
      if (mode === "no-window")
        return fulfillJson(route, {
          window: null,
          items: [],
          total: 0,
          readsEnabled: true,
          writesEnabled: true,
        });
      if (mode.startsWith("discovery-") && !discoveryCompleted)
        return fulfillJson(route, {
          window: null,
          items: [],
          total: 0,
          readsEnabled: true,
          writesEnabled: true,
        });
      if (mode.startsWith("discovery-") && discoveryCompleted) {
        const discoveredItems =
          mode === "discovery-empty"
            ? []
            : mode === "discovery-no-professors"
              ? opportunities.map((item) => ({
                  ...item,
                  professorMatches: [],
                }))
              : opportunities;
        return fulfillJson(route, {
          window: {
            ...windowSnapshot,
            opportunityCount: discoveredItems.length,
          },
          items: discoveredItems,
          total: discoveredItems.length,
          readsEnabled: true,
          writesEnabled: true,
        });
      }
      if (mode === "empty")
        return fulfillJson(route, {
          window: { ...windowSnapshot, opportunityCount: 0 },
          items: [],
          total: 0,
          readsEnabled: true,
          writesEnabled: true,
        });
      return fulfillJson(route, {
        window: windowSnapshot,
        items: opportunities,
        total: opportunities.length,
        readsEnabled: true,
        writesEnabled: true,
      });
    }
    if (
      path === `/api/story-opportunities/${currentOpportunity.id}` &&
      request.method() === "GET"
    ) {
      return fulfillJson(route, {
        opportunity: currentOpportunity,
        readsEnabled: true,
        writesEnabled: true,
      });
    }
    if (path.endsWith("/select-professor") && request.method() === "POST") {
      if (mode === "profile-conflict") {
        return fulfillJson(
          route,
          {
            error: "The Professor Profile changed after this match was calculated.",
            code: "PROFESSOR_PROFILE_REVISION_CONFLICT",
            retryable: false,
            userMessage:
              "The Professor Profile changed after this match was calculated. Recalculate an explicit snapshot revision before selecting.",
          },
          409,
        );
      }
      const body = request.postDataJSON() as {
        professorId: string;
        reason?: string;
        expectedRevision: number;
      };
      const match = matches.find(
        (candidate) => candidate.professorId === body.professorId,
      )!;
      currentOpportunity = {
        ...currentOpportunity,
        revision: currentOpportunity.revision + 1,
        workflowState: "professor_selected",
        selectedProfessor: {
          professorId: match.professorId,
          professorName: match.professorName,
          selectedProfileRevision: match.profileRevision,
          selectedMatchRank: match.rank!,
          selectedFitScore: match.totalFitScore,
          reason: body.reason ?? null,
          selectedBy: "browser-fixture-editor",
          selectedAt: calculatedAt,
        },
        selectionHistory: [
          {
            id: "history-browser-01",
            action: "selected",
            professorId: match.professorId,
            professorName: match.professorName,
            previousProfessorId: null,
            selectedProfileRevision: match.profileRevision,
            reason: body.reason ?? null,
            actorId: "browser-fixture-editor",
            occurredAt: calculatedAt,
          },
        ],
      };
      return fulfillJson(route, {
        opportunity: currentOpportunity,
        readsEnabled: true,
        writesEnabled: true,
      });
    }
    return fulfillJson(route, {});
  });
  return {
    discoveryRequestCount: () => discoveryRequests,
  };
}

test("Overview presents the frozen shortlist without changing its order", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByTestId("overview-opportunity-count")).toHaveText(
    "2",
  );
  await expect(page.getByTestId("overview-window-summary")).toContainText(
    "Partial qualifying list",
  );
  await expect(page.getByTestId("overview-partial-shortlist")).toContainText(
    "not padded to 15",
  );
  await expect(
    page.locator('[data-testid^="overview-opportunity-"] h3'),
  ).toHaveText([
    "Leadership systems face a new test",
    "Universities rethink executive education",
  ]);
  await expect(
    page.getByTestId("overview-opportunity-opp_browser_01"),
  ).toContainText("84");
  await expect(
    page.getByTestId("overview-opportunity-opp_browser_01"),
  ).toContainText("Leading match: Professor Alpha");
  await expect(
    page.getByTestId("overview-opportunity-opp_browser_02"),
  ).toContainText("69.99 professor fit");
  await expect(
    page.getByTestId("overview-opportunity-opp_browser_02"),
  ).not.toContainText("70 professor fit");
  await expect(
    page.getByText("Awaiting professor selection").first(),
  ).toBeVisible();
  await expect(page.getByText("Completed selections").first()).toBeVisible();
  await expect(page.getByText("Draft queue", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Publication queue", { exact: true })).toHaveCount(
    0,
  );

  await page.getByTestId("overview-review-opportunities").click();
  await expect(page).toHaveURL(/\/opportunities$/);
  await expect(
    page.getByRole("heading", { name: "Daily Story Opportunities" }),
  ).toBeVisible();
});

test("Overview distinguishes loading, no-window, empty, partial, forbidden, and recoverable error states", async ({
  page,
}) => {
  await mockApi(page, "slow");
  await page.goto("/");
  await expect(page.getByTestId("overview-loading")).toBeVisible();
  await expect(page.getByTestId("overview-window-summary")).toBeVisible();

  await page.unrouteAll();
  await mockApi(page, "no-window");
  await page.reload();
  await expect(page.getByTestId("overview-no-window")).toContainText(
    "No current opportunity window",
  );

  await page.unrouteAll();
  await mockApi(page, "empty");
  await page.reload();
  await expect(page.getByTestId("overview-window-summary")).toBeVisible();
  await expect(page.getByTestId("overview-empty-window")).toContainText(
    "no qualifying Story Opportunities",
  );

  await page.unrouteAll();
  await mockApi(page, "normal");
  await page.reload();
  await expect(page.getByTestId("overview-partial-shortlist")).toBeVisible();

  await page.unrouteAll();
  await mockApi(page, "unauthorized");
  await page.reload();
  await expect(page.getByTestId("overview-error")).toContainText(
    "Editor sign-in required",
  );

  await page.unrouteAll();
  await mockApi(page, "forbidden");
  await page.reload();
  await expect(page.getByTestId("overview-error")).toContainText(
    "Editor access is required",
  );
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);

  await page.unrouteAll();
  await mockApi(page, "error-once");
  await page.reload();
  await expect(page.getByTestId("overview-error")).toContainText(
    "Overview is temporarily unavailable",
  );
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByTestId("overview-window-summary")).toBeVisible();
});

test("primary navigation contains Milestone 1 and preserves legacy routes", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/");

  const primary = page.getByTestId("primary-navigation-desktop");
  await expect(primary.getByRole("link")).toHaveText([
    "Overview",
    "Opportunities",
    "Professor Library",
    "Sources",
    "Settings",
  ]);
  await expect(page.getByTestId("nav-overview")).toHaveAttribute(
    "aria-current",
    "page",
  );
  const desktopLegacyToggle = page.getByTestId(
    "legacy-newsletter-toggle-desktop",
  );
  await expect(desktopLegacyToggle).toHaveAttribute("aria-expanded", "false");
  await focusWithTab(page, desktopLegacyToggle);
  await page.keyboard.press("Enter");
  await expect(desktopLegacyToggle).toBeFocused();
  await expect(desktopLegacyToggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Enter");
  await expect(desktopLegacyToggle).toBeFocused();
  await expect(desktopLegacyToggle).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Space");
  await expect(desktopLegacyToggle).toBeFocused();
  await expect(desktopLegacyToggle).toHaveAttribute("aria-expanded", "true");
  await expect(primary.getByText("About RGI", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("btn-trigger-scrape")).toHaveCount(0);

  await page.goto("/opportunities/opp_browser_01");
  await expect(page.getByTestId("nav-opportunities")).toHaveAttribute(
    "aria-current",
    "page",
  );

  await page.goto("/legacy/dashboard");
  await expect(
    page.getByRole("heading", { name: "Live News Dashboard" }),
  ).toBeVisible();
  await expect(
    page.getByTestId("legacy-newsletter-toggle-desktop"),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByTestId("nav-live-news-dashboard")).toHaveAttribute(
    "aria-current",
    "page",
  );

  await page.goto("/published");
  await expect(
    page.getByRole("heading", { name: "Approved Archive" }),
  ).toBeVisible();
  await expect(page.getByTestId("nav-approved-archive")).toHaveAttribute(
    "aria-current",
    "page",
  );

  await page.goto("/about");
  await expect(
    page.getByRole("heading", { name: "About This System" }),
  ).toBeVisible();
  await expect(primary.getByText("About RGI", { exact: true })).toHaveCount(0);

  await page.goto("/sources");
  await expect(page.getByTestId("btn-trigger-scrape")).toHaveCount(1);
  await expect(page.getByTestId("source-operations-panel")).toContainText(
    "Firebase project: demo-rgi-browser",
  );
  await expect(primary.getByText("Scrape Now", { exact: true })).toHaveCount(0);
});

test("legacy dashboard stacks mobile sections without changing the desktop columns", async ({
  page,
}) => {
  await mockApi(page);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/legacy/dashboard");

  const topStories = page.getByTestId("dashboard-top-stories");
  const whatMatters = page.getByTestId("dashboard-what-matters");
  const topStoriesHeading = page.getByRole("heading", {
    name: "Top Stories Today",
  });
  const fullFeed = page.getByTestId("btn-go-to-feed-2");

  await expect(topStories).toBeVisible();
  await expect(whatMatters).toBeVisible();
  await expect(fullFeed).toBeVisible();

  const mobileTopStories = await topStories.boundingBox();
  const mobileWhatMatters = await whatMatters.boundingBox();
  const mobileHeading = await topStoriesHeading.boundingBox();
  const mobileFullFeed = await fullFeed.boundingBox();

  expect(mobileTopStories).not.toBeNull();
  expect(mobileWhatMatters).not.toBeNull();
  expect(mobileHeading).not.toBeNull();
  expect(mobileFullFeed).not.toBeNull();
  expect(mobileWhatMatters!.y).toBeGreaterThanOrEqual(
    mobileTopStories!.y + mobileTopStories!.height,
  );
  expect(
    mobileHeading!.x + mobileHeading!.width > mobileFullFeed!.x &&
      mobileFullFeed!.x + mobileFullFeed!.width > mobileHeading!.x &&
      mobileHeading!.y + mobileHeading!.height > mobileFullFeed!.y &&
      mobileFullFeed!.y + mobileFullFeed!.height > mobileHeading!.y,
  ).toBe(false);
  expect(mobileFullFeed!.x + mobileFullFeed!.width).toBeLessThanOrEqual(390);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  await page.setViewportSize({ width: 1440, height: 1000 });

  const desktopTopStories = await topStories.boundingBox();
  const desktopWhatMatters = await whatMatters.boundingBox();

  expect(desktopTopStories).not.toBeNull();
  expect(desktopWhatMatters).not.toBeNull();
  expect(Math.abs(desktopTopStories!.y - desktopWhatMatters!.y)).toBeLessThan(
    2,
  );
  expect(desktopTopStories!.x + desktopTopStories!.width).toBeLessThan(
    desktopWhatMatters!.x,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("mobile drawer uses the same navigation, expands legacy routes, and closes after navigation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApi(page);
  await page.goto("/");

  await page.getByRole("button", { name: "Open navigation" }).click();
  const drawer = page.getByTestId("mobile-navigation-drawer");
  await expect(drawer).toBeVisible();
  await expect(
    page.getByTestId("legacy-newsletter-toggle-mobile"),
  ).toHaveAttribute("aria-expanded", "false");
  await page.getByTestId("legacy-newsletter-toggle-mobile").press("Enter");
  await expect(
    page.getByTestId("legacy-newsletter-navigation-mobile"),
  ).toContainText("Approved Archive");
  await expect(
    page.getByTestId("legacy-newsletter-navigation-mobile"),
  ).toContainText("Generate Brief");
  await expect(drawer.getByText("About RGI", { exact: true })).toHaveCount(0);
  await expect(drawer.getByText("Scrape Now", { exact: true })).toHaveCount(0);

  await page.getByTestId("review-opportunities-mobile").click();
  await expect(page).toHaveURL(/\/opportunities$/);
  await expect(drawer).not.toBeVisible();

  await page.goto("/feed");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(
    page.getByTestId("legacy-newsletter-toggle-mobile"),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(drawer.getByTestId("nav-intelligence-feed")).toHaveAttribute(
    "aria-current",
    "page",
  );
});

test("mobile drawer supports keyboard navigation, traps focus, and preserves legacy active state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const consoleMessages: string[] = [];
  page.on("console", (message) => consoleMessages.push(message.text()));
  await mockApi(page);
  await page.goto("/");

  const trigger = page.getByRole("button", { name: "Open navigation" });
  await focusWithTab(page, trigger);
  await page.keyboard.press("Enter");

  const drawer = page.getByRole("dialog", { name: "RGI navigation" });
  await expect(drawer).toBeVisible();
  await expect(drawer).toHaveAccessibleName("RGI navigation");
  await expect(drawer).toHaveAccessibleDescription(
    "Choose a destination to navigate the Professor Insight Engine.",
  );
  await expectFocusInside(drawer);

  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press("Tab");
    await expectFocusInside(drawer);
  }
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press("Shift+Tab");
    await expectFocusInside(drawer);
  }

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Space");
  await expect(drawer).toBeVisible();
  await expectFocusInside(drawer);

  const legacyToggle = drawer.getByTestId(
    "legacy-newsletter-toggle-mobile",
  );
  await expect(legacyToggle).toHaveAttribute("aria-expanded", "false");
  await focusWithTab(page, legacyToggle);
  await page.keyboard.press("Enter");
  await expect(legacyToggle).toBeFocused();
  await expect(legacyToggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Enter");
  await expect(legacyToggle).toBeFocused();
  await expect(legacyToggle).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Space");
  await expect(legacyToggle).toBeFocused();
  await expect(legacyToggle).toHaveAttribute("aria-expanded", "true");

  const legacyNavigation = drawer.getByTestId(
    "legacy-newsletter-navigation-mobile",
  );
  await expect(legacyNavigation).toContainText("Approved Archive");
  await expect(legacyNavigation).toContainText("Generate Brief");

  const legacyDashboard = drawer.getByTestId("nav-live-news-dashboard");
  await page.keyboard.press("Tab");
  await expect(legacyDashboard).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/legacy\/dashboard$/);
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();

  await page.keyboard.press("Space");
  await expect(drawer).toBeVisible();
  await expectFocusInside(drawer);
  await expect(
    drawer.getByTestId("legacy-newsletter-toggle-mobile"),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(drawer.getByTestId("nav-live-news-dashboard")).toHaveAttribute(
    "aria-current",
    "page",
  );

  expect(
    consoleMessages.filter(
      (message) =>
        message.includes("Missing") &&
        message.includes("Description") &&
        message.includes("aria-describedby") &&
        message.includes("DialogContent"),
    ),
  ).toEqual([]);
});

test("editor reviews a frozen shortlist and completes a manual professor selection", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/opportunities");
  await expect(
    page.getByText("Frozen editorial snapshot", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("rgi-relevance-opp_browser_01")).toContainText(
    "84",
  );
  await expect(
    page.getByTestId("opportunity-card-opp_browser_02"),
  ).toContainText("Scraped-time fallback");
  await expect(
    page.getByTestId("opportunity-card-opp_browser_01"),
  ).toContainText("Top professor fit");

  await page.getByTestId("open-opportunity-opp_browser_01").click();
  await expect(page).toHaveURL(/\/opportunities\/opp_browser_01$/);
  await expect(page.getByText("Evidence", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Professor Matches" }),
  ).toBeVisible();
  await expect(
    page.getByText("Selection History", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("RGI relevance", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Professor fit", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByTestId("professor-match-prof_alpha_01")).toContainText(
    "Weight 30% · contribution 30 points",
  );
  await expect(page.getByTestId("professor-match-prof_alpha_01")).toContainText(
    "matched “Leadership & Organizations”",
  );
  await expect(page.getByTestId("professor-match-prof_alpha_01")).toContainText(
    "Strong match (82/100)",
  );
  await expect(
    page.getByTestId("select-professor-prof_delta_01"),
  ).toBeDisabled();
  await expect(page.getByText("No professor has been selected")).toBeVisible();

  await page.getByTestId("select-professor-prof_alpha_01").click();
  await expect(
    page.getByTestId("professor-selection-confirmation"),
  ).toContainText("No override reason is required");
  await page.getByTestId("confirm-professor-selection").click();
  await expect(
    page.getByText("Selected: Professor Alpha", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/Actor: browser-fixture-editor/)).toBeVisible();
  await expect(page.getByText("Intake", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Draft", { exact: true })).toHaveCount(0);
});

test("manual story discovery exposes one guarded run, refreshes the shortlist, and explains an empty Professor Library", async ({
  page,
}) => {
  const api = await mockApi(page, "discovery-no-professors");
  await page.goto("/opportunities");

  await expect(
    page.getByText("No calculated opportunity window"),
  ).toBeVisible();
  const action = page.getByTestId("find-todays-stories");
  await expect(action).toHaveText("Find today’s stories");
  await action.click();
  await expect(action).toBeDisabled();
  await expect(page.getByTestId("story-discovery-loading")).toContainText(
    "removing duplicates",
  );
  await action.evaluate((button: HTMLButtonElement) => button.click());

  await expect(page.getByTestId("story-discovery-success")).toContainText(
    "Today’s shortlist is ready",
  );
  await expect(page.getByTestId("frozen-window-summary")).toContainText(
    "2 qualifying stories",
  );
  await expect(
    page.getByText("Leadership systems face a new test", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("professor-library-empty-notice")).toContainText(
    "profiles before matching",
  );
  expect(api.discoveryRequestCount()).toBe(1);
});

test("manual story discovery distinguishes valid empty and recoverable error states", async ({
  page,
}) => {
  await mockApi(page, "discovery-empty");
  await page.goto("/opportunities");
  await page.getByTestId("find-todays-stories").click();
  await expect(page.getByTestId("story-discovery-empty")).toContainText(
    "no stories qualified",
  );
  await expect(
    page.getByRole("heading", { name: "No stories qualified", exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("story-discovery-empty")).toContainText(
    "no filler was added",
  );

  await page.unrouteAll();
  await mockApi(page, "discovery-error");
  await page.reload();
  await page.getByTestId("find-todays-stories").click();
  await expect(page.getByTestId("story-discovery-error")).toContainText(
    "existing shortlist was not changed",
  );
  await expect(page.getByTestId("find-todays-stories")).toBeEnabled();
});

test("weak selection requires a substantive editor reason", async ({
  page,
}) => {
  await mockApi(page);
  await page.goto("/opportunities/opp_browser_01");
  await page.getByTestId("select-professor-prof_gamma_01").click();
  await expect(
    page.getByTestId("professor-selection-confirmation"),
  ).toContainText("requires an override reason");
  await expect(page.getByTestId("confirm-professor-selection")).toBeDisabled();
  await page
    .getByTestId("selection-override-reason")
    .fill("Distinct practitioner experience relevant to the angle");
  await expect(page.getByTestId("confirm-professor-selection")).toBeEnabled();
  await page.getByTestId("confirm-professor-selection").click();
  await expect(
    page.getByText("Selected: Professor Gamma", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Reason: Distinct practitioner experience relevant to the angle",
      { exact: true },
    ),
  ).toBeVisible();
});

test("a Professor Profile revision conflict preserves selection state and explains the required recalculation", async ({
  page,
}) => {
  await mockApi(page, "profile-conflict");
  await page.goto("/opportunities/opp_browser_01");
  await page.getByTestId("select-professor-prof_alpha_01").click();
  await page.getByTestId("confirm-professor-selection").click();

  await expect(
    page.getByText("Professor Profile changed", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByLabel("Notifications (F8)")
      .getByText(/Recalculate an explicit snapshot revision before selecting/),
  ).toBeVisible();
  await expect(
    page.getByTestId("professor-selection-confirmation"),
  ).toHaveCount(0);
  await expect(page.getByText("No professor has been selected")).toBeVisible();
  await expect(page.getByText(/Actor: browser-fixture-editor/)).toHaveCount(0);
});

test("no-window, empty-window, and authorization states remain distinguishable", async ({
  page,
}) => {
  await mockApi(page, "no-window");
  await page.goto("/opportunities");
  await expect(
    page.getByText("No calculated opportunity window"),
  ).toBeVisible();

  await page.unrouteAll();
  await mockApi(page, "empty");
  await page.reload();
  await expect(page.getByText("No stories qualified")).toBeVisible();

  await page.unrouteAll();
  await mockApi(page, "unauthorized");
  await page.reload();
  await expect(
    page.getByText("Internal editor authorization required"),
  ).toBeVisible();

  await page.unrouteAll();
  await mockApi(page, "reads-disabled");
  await page.reload();
  await expect(
    page.getByText("Daily Opportunities reads are disabled"),
  ).toBeVisible();
});
