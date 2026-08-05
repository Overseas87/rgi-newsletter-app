import type { Article } from "@workspace/db";
import type { ProfessorProfile } from "@workspace/api-zod";
import { listProfessorProfiles } from "./professor-profiles";
import {
  assertExpectedRevision,
  buildFrozenOpportunityWindow,
  calculateOpportunityWindowBounds,
  clearProfessorSelection,
  closeOpportunity,
  OpportunityCommandError,
  professorHardExclusionsForOpportunity,
  reopenOpportunity,
  selectProfessorForOpportunity,
  STORY_OPPORTUNITY_CONFIGURATION_VERSION,
  updateOpportunityAngle,
  type StoryOpportunity,
  type StoryOpportunityWindow,
} from "./story-opportunities";
import {
  FirestoreStoryOpportunityRepository,
  listOpportunityCandidateArticles,
  type FrozenSnapshotResult,
  type StoryOpportunityRepository,
} from "./story-opportunity-repository";
import { runScrape } from "./scraper";

type StoryIngestionResult = Awaited<ReturnType<typeof runScrape>>;

export type ManualStoryDiscoveryResult = FrozenSnapshotResult & {
  ingestion: {
    status: "completed" | "partial";
    message: string;
    configuredSourceCount: number;
    successfulSourceCount: number;
    failedSourceCount: number;
    articlesCollected: number;
    articlesSaved: number;
    duplicatesSkipped: number;
  };
  professorProfileCount: number;
  professorMatchingAvailable: boolean;
};

export type StoryOpportunityServiceDependencies = {
  repository: StoryOpportunityRepository;
  loadArticles: (windowStart: Date, windowEnd: Date) => Promise<Article[]>;
  loadProfessorProfiles: () => Promise<ProfessorProfile[]>;
  runStoryIngestion?: () => Promise<StoryIngestionResult>;
  now: () => Date;
};

export class StoryOpportunityService {
  private discoveryInProgress = false;

  constructor(
    private readonly dependencies: StoryOpportunityServiceDependencies,
  ) {}

  private async calculateWindowWithMetadata(
    asOf: Date,
    snapshotRevision: number,
  ): Promise<{
    snapshot: FrozenSnapshotResult;
    professorProfileCount: number;
  }> {
    const bounds = calculateOpportunityWindowBounds(asOf);
    const [articles, professorProfiles] = await Promise.all([
      this.dependencies.loadArticles(bounds.windowStart, bounds.windowEnd),
      this.dependencies.loadProfessorProfiles(),
    ]);
    const snapshot = buildFrozenOpportunityWindow({
      articles,
      professorProfiles,
      asOf,
      calculatedAt: this.dependencies.now(),
      snapshotRevision,
    });
    return {
      snapshot: await this.dependencies.repository.createFrozenSnapshot(
        snapshot.window,
        snapshot.opportunities,
      ),
      professorProfileCount: professorProfiles.length,
    };
  }

  async calculateWindow(
    asOf: Date,
    snapshotRevision = 1,
  ): Promise<FrozenSnapshotResult> {
    return (
      await this.calculateWindowWithMetadata(asOf, snapshotRevision)
    ).snapshot;
  }

  private async nextSnapshotRevision(asOf: Date): Promise<number> {
    const bounds = calculateOpportunityWindowBounds(asOf);
    const windows = await this.dependencies.repository.listWindows();
    return (
      windows.reduce(
        (maximum, window) =>
          window.configurationVersion ===
            STORY_OPPORTUNITY_CONFIGURATION_VERSION &&
          window.windowStart === bounds.windowStart.toISOString() &&
          window.windowEnd === bounds.windowEnd.toISOString()
            ? Math.max(maximum, window.snapshotRevision)
            : maximum,
        0,
      ) + 1
    );
  }

  async discoverToday(): Promise<ManualStoryDiscoveryResult> {
    if (this.discoveryInProgress) {
      throw new OpportunityCommandError(
        "STORY_DISCOVERY_ALREADY_RUNNING",
        "Story discovery is already running. Wait for the current run to finish.",
        409,
      );
    }

    this.discoveryInProgress = true;
    try {
      const asOf = this.dependencies.now();
      let ingestion: StoryIngestionResult;
      try {
        ingestion = await (
          this.dependencies.runStoryIngestion ??
          (() => runScrape({ ignoreSourceCache: true }))
        )();
      } catch (error) {
        throw new OpportunityCommandError(
          "STORY_DISCOVERY_INGESTION_FAILED",
          "Story discovery could not collect configured Sources. Check Source availability and retry.",
          502,
        );
      }

      if (ingestion.status === "running") {
        throw new OpportunityCommandError(
          "STORY_DISCOVERY_ALREADY_RUNNING",
          "Source collection is already running. Wait for the current run to finish.",
          409,
        );
      }
      if (
        ingestion.status !== "completed" &&
        ingestion.status !== "partial"
      ) {
        throw new OpportunityCommandError(
          "STORY_DISCOVERY_INGESTION_FAILED",
          "Story discovery could not collect configured Sources. Check Source availability and retry.",
          502,
        );
      }

      const snapshotRevision = await this.nextSnapshotRevision(asOf);
      const { snapshot, professorProfileCount } =
        await this.calculateWindowWithMetadata(asOf, snapshotRevision);
      const summary = ingestion.summary;
      return {
        ...snapshot,
        ingestion: {
          status: ingestion.status,
          message: ingestion.message,
          configuredSourceCount: summary?.totalFeeds ?? 0,
          successfulSourceCount: summary?.successfulFeeds ?? 0,
          failedSourceCount: summary?.failedFeeds ?? 0,
          articlesCollected:
            summary?.articlesCollected ?? ingestion.articlesFound,
          articlesSaved: ingestion.articlesAdded,
          duplicatesSkipped: summary?.duplicatesSkipped ?? 0,
        },
        professorProfileCount,
        professorMatchingAvailable: professorProfileCount > 0,
      };
    } finally {
      this.discoveryInProgress = false;
    }
  }

  listWindows(): Promise<StoryOpportunityWindow[]> {
    return this.dependencies.repository.listWindows();
  }

  async getCurrentWindow(): Promise<{
    window: StoryOpportunityWindow | null;
    opportunities: StoryOpportunity[];
  }> {
    const window = await this.dependencies.repository.getLatestWindow();
    return {
      window,
      opportunities: window
        ? await this.dependencies.repository.listOpportunities(window.id)
        : [],
    };
  }

  async getWindowWithOpportunities(
    windowId: string,
  ): Promise<{
    window: StoryOpportunityWindow | null;
    opportunities: StoryOpportunity[];
  }> {
    const window = await this.dependencies.repository.getWindow(windowId);
    return {
      window,
      opportunities: window
        ? await this.dependencies.repository.listOpportunities(windowId)
        : [],
    };
  }

  getOpportunity(id: string): Promise<StoryOpportunity | null> {
    return this.dependencies.repository.getOpportunity(id);
  }

  async selectProfessor(input: {
    id: string;
    professorId: string;
    reason?: string | null;
    expectedRevision: number;
    actorId: string;
  }): Promise<StoryOpportunity | null> {
    const reason = input.reason?.trim() || null;
    const occurredAt = this.dependencies.now().toISOString();
    return this.dependencies.repository.mutateOpportunityWithProfessor(
      input.id,
      input.professorId,
      (opportunity, currentProfile) => {
        const frozenMatch = opportunity.professorMatches.find(
          (match) => match.professorId === input.professorId,
        );
        if (!frozenMatch) {
          throw new OpportunityCommandError(
            "PROFESSOR_MATCH_NOT_FOUND",
            "Professor was not evaluated for this frozen opportunity.",
            404,
          );
        }
        if (!currentProfile) {
          throw new OpportunityCommandError(
            "PROFESSOR_PROFILE_UNAVAILABLE",
            "The Professor Profile is no longer available. Recalculate an explicit snapshot revision before selecting.",
            409,
          );
        }
        if (currentProfile.profileRevision !== frozenMatch.profileRevision) {
          throw new OpportunityCommandError(
            "PROFESSOR_PROFILE_REVISION_CONFLICT",
            `Professor Profile revision ${frozenMatch.profileRevision} is stale; current revision is ${currentProfile.profileRevision}. Recalculate an explicit snapshot revision before selecting.`,
            409,
          );
        }
        if (currentProfile.status !== "active") {
          throw new OpportunityCommandError(
            "PROFESSOR_PROFILE_INACTIVE",
            "The Professor Profile is currently inactive and cannot be selected.",
            409,
          );
        }
        const currentHardExclusions = professorHardExclusionsForOpportunity(
          opportunity,
          currentProfile,
        );
        if (currentHardExclusions.length) {
          throw new OpportunityCommandError(
            "PROFESSOR_HARD_EXCLUDED",
            currentHardExclusions.join(" "),
            409,
          );
        }
        const identicalSelection =
          opportunity.selectedProfessor?.professorId === input.professorId &&
          opportunity.selectedProfessor.reason === reason;
        if (!identicalSelection) {
          assertExpectedRevision(opportunity, input.expectedRevision);
        }
        return selectProfessorForOpportunity({
          opportunity,
          professorId: input.professorId,
          reason,
          actorId: input.actorId,
          occurredAt,
        });
      },
    );
  }

  clearProfessor(input: {
    id: string;
    reason?: string | null;
    expectedRevision: number;
    actorId: string;
  }): Promise<StoryOpportunity | null> {
    return this.dependencies.repository.mutateOpportunity(
      input.id,
      (opportunity) => {
        if (!opportunity.selectedProfessor) return opportunity;
        assertExpectedRevision(opportunity, input.expectedRevision);
        return clearProfessorSelection({
          opportunity,
          reason: input.reason,
          actorId: input.actorId,
          occurredAt: this.dependencies.now().toISOString(),
        });
      },
    );
  }

  updateAngle(input: {
    id: string;
    angle: string;
    expectedRevision: number;
  }): Promise<StoryOpportunity | null> {
    return this.dependencies.repository.mutateOpportunity(
      input.id,
      (opportunity) => {
        const normalized = input.angle.trim().replace(/\s+/g, " ");
        if (opportunity.recommendedAngle === normalized) return opportunity;
        assertExpectedRevision(opportunity, input.expectedRevision);
        return updateOpportunityAngle(
          opportunity,
          input.angle,
          this.dependencies.now().toISOString(),
        );
      },
    );
  }

  close(input: {
    id: string;
    expectedRevision: number;
  }): Promise<StoryOpportunity | null> {
    return this.dependencies.repository.mutateOpportunity(
      input.id,
      (opportunity) => {
        if (opportunity.workflowState === "closed") return opportunity;
        assertExpectedRevision(opportunity, input.expectedRevision);
        return closeOpportunity(
          opportunity,
          this.dependencies.now().toISOString(),
        );
      },
    );
  }

  reopen(input: {
    id: string;
    expectedRevision: number;
  }): Promise<StoryOpportunity | null> {
    return this.dependencies.repository.mutateOpportunity(
      input.id,
      (opportunity) => {
        if (opportunity.workflowState !== "closed") return opportunity;
        assertExpectedRevision(opportunity, input.expectedRevision);
        return reopenOpportunity(
          opportunity,
          this.dependencies.now().toISOString(),
        );
      },
    );
  }
}

export const defaultStoryOpportunityService = new StoryOpportunityService({
  repository: new FirestoreStoryOpportunityRepository(),
  loadArticles: listOpportunityCandidateArticles,
  loadProfessorProfiles: () => listProfessorProfiles(),
  now: () => new Date(),
});
