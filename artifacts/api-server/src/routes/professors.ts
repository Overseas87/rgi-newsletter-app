import { Router, type IRouter, type Response } from "express";
import {
  CreateProfessorProfileBodySchema,
  ListProfessorProfilesQuerySchema,
  ProfessorLibraryConfigResponseSchema,
  ProfessorProfileDetailResponseSchema,
  ProfessorProfileIdSchema,
  ProfessorProfileViewSchema,
  type ProfessorProfile,
  type ProfessorProfileView,
  UpdateProfessorProfileBodySchema,
} from "@workspace/api-zod";
import { sendApiError } from "../lib/api-errors";
import { requireInternalEditor } from "../lib/internal-editor-auth";
import {
  ProfessorProfileRevisionConflictError,
  createProfessorProfile,
  getProfessorProfile,
  listProfessorProfiles,
  professorLibraryWritesEnabled,
  professorWritesDisabledPayload,
  updateProfessorProfile,
} from "../lib/professor-profiles";
import {
  LOW_PROFILE_COVERAGE_THRESHOLD,
  MATCH_DIMENSIONS,
  PROFILE_COVERAGE_VERSION,
  calculateProfileCoverage,
} from "../lib/story-opportunities";
import {
  STORY_MATCHING_TAXONOMY,
  STORY_MATCHING_TAXONOMY_VERSION,
} from "../lib/story-opportunity-taxonomy";

type ProfessorRouterDependencies = {
  listProfiles: typeof listProfessorProfiles;
  getProfile: typeof getProfessorProfile;
  createProfile: typeof createProfessorProfile;
  updateProfile: typeof updateProfessorProfile;
};

const defaultDependencies: ProfessorRouterDependencies = {
  listProfiles: listProfessorProfiles,
  getProfile: getProfessorProfile,
  createProfile: createProfessorProfile,
  updateProfile: updateProfessorProfile,
};

function validationError(error: {
  issues: Array<{ path: Array<string | number>; message: string }>;
}) {
  return {
    error: "Invalid professor profile request",
    code: "VALIDATION_FAILED",
    retryable: false,
    userMessage:
      error.issues[0]?.message ?? "Professor profile request is invalid.",
    issues: error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  };
}

function professorProfileView(profile: ProfessorProfile): ProfessorProfileView {
  const coverage = calculateProfileCoverage(profile);
  return ProfessorProfileViewSchema.parse({
    ...profile,
    profileCoverage: coverage.coverage,
    coveredDimensions: coverage.coveredDimensions,
    missingDimensions: coverage.missingDimensions,
    coverageCalculationVersion: PROFILE_COVERAGE_VERSION,
  });
}

function professorLibraryConfigResponse() {
  return ProfessorLibraryConfigResponseSchema.parse({
    writesEnabled: professorLibraryWritesEnabled(),
    taxonomyVersion: STORY_MATCHING_TAXONOMY_VERSION,
    taxonomyTerms: STORY_MATCHING_TAXONOMY.map((term) => ({
      slug: term.slug,
      label: term.label,
      aliases: [...term.aliases],
    })),
    matchDimensions: MATCH_DIMENSIONS.map((dimension) => ({
      key: dimension.key,
      label: dimension.label,
      weight: dimension.weight,
      fields: dimension.fields.map(String),
    })),
    lowCoverageWarningThreshold: LOW_PROFILE_COVERAGE_THRESHOLD,
    coverageCalculationVersion: PROFILE_COVERAGE_VERSION,
  });
}

function revisionConflict(res: Response): void {
  res.status(409).json({
    error: "Professor profile revision conflict",
    code: "PROFESSOR_PROFILE_REVISION_CONFLICT",
    retryable: false,
    userMessage:
      "This professor profile changed after you opened it. Refresh and review the latest profile before saving again.",
  });
}

export function writesDisabled(res: Response): void {
  res.status(403).json(professorWritesDisabledPayload());
}

export function createProfessorRouter(
  overrides: Partial<ProfessorRouterDependencies> = {},
): IRouter {
  const dependencies = { ...defaultDependencies, ...overrides };
  const router: IRouter = Router();
  router.use(requireInternalEditor);

  router.get("/professors/config", (_req, res) => {
    res.json(professorLibraryConfigResponse());
  });

  router.get("/professors", async (req, res): Promise<void> => {
    const query = ListProfessorProfilesQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json(validationError(query.error));
      return;
    }

    try {
      const profiles = await dependencies.listProfiles(query.data);
      const items = profiles.map(professorProfileView);
      res.json({
        items,
        total: items.length,
        writesEnabled: professorLibraryWritesEnabled(),
      });
    } catch (error) {
      req.log.error({ err: error }, "Failed to list professor profiles");
      sendApiError(
        res,
        error,
        "Professor profiles failed to load. Retry after the database is available.",
      );
    }
  });

  router.get("/professors/:id", async (req, res): Promise<void> => {
    const id = ProfessorProfileIdSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json(validationError(id.error));
      return;
    }

    try {
      const profile = await dependencies.getProfile(id.data);
      if (!profile) {
        res
          .status(404)
          .json({
            error: "Professor profile not found",
            code: "PROFESSOR_PROFILE_NOT_FOUND",
            retryable: false,
          });
        return;
      }
      res.json(
        ProfessorProfileDetailResponseSchema.parse({
          profile: professorProfileView(profile),
          writesEnabled: professorLibraryWritesEnabled(),
        }),
      );
    } catch (error) {
      req.log.error(
        { err: error, professorProfileId: id.data },
        "Failed to read professor profile",
      );
      sendApiError(
        res,
        error,
        "Professor profile failed to load. Retry after the database is available.",
      );
    }
  });

  router.post("/professors", async (req, res): Promise<void> => {
    if (!professorLibraryWritesEnabled()) {
      writesDisabled(res);
      return;
    }

    const body = CreateProfessorProfileBodySchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json(validationError(body.error));
      return;
    }

    try {
      const profile = await dependencies.createProfile(body.data);
      res.status(201).json(
        ProfessorProfileDetailResponseSchema.parse({
          profile: professorProfileView(profile),
          writesEnabled: professorLibraryWritesEnabled(),
        }),
      );
    } catch (error) {
      req.log.error({ err: error }, "Failed to create professor profile");
      sendApiError(
        res,
        error,
        "Professor profile failed to save. Retry after the database is available.",
      );
    }
  });

  router.patch("/professors/:id", async (req, res): Promise<void> => {
    if (!professorLibraryWritesEnabled()) {
      writesDisabled(res);
      return;
    }

    const id = ProfessorProfileIdSchema.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json(validationError(id.error));
      return;
    }

    const body = UpdateProfessorProfileBodySchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json(validationError(body.error));
      return;
    }

    try {
      const profile = await dependencies.updateProfile(id.data, body.data);
      if (!profile) {
        res
          .status(404)
          .json({
            error: "Professor profile not found",
            code: "PROFESSOR_PROFILE_NOT_FOUND",
            retryable: false,
          });
        return;
      }
      res.json(
        ProfessorProfileDetailResponseSchema.parse({
          profile: professorProfileView(profile),
          writesEnabled: professorLibraryWritesEnabled(),
        }),
      );
    } catch (error) {
      if (error instanceof ProfessorProfileRevisionConflictError) {
        revisionConflict(res);
        return;
      }
      req.log.error(
        { err: error, professorProfileId: id.data },
        "Failed to update professor profile",
      );
      sendApiError(
        res,
        error,
        "Professor profile failed to save. Retry after the database is available.",
      );
    }
  });

  return router;
}

export default createProfessorRouter();
