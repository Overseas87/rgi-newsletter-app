import { Link } from "wouter";
import {
  useGetCurrentStoryOpportunityWindow,
  type ProfessorMatch,
  type StoryOpportunity,
} from "@workspace/api-client-react";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  Lightbulb,
  LockKeyhole,
  RefreshCw,
  UsersRound,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { userSafeErrorMessage } from "@/lib/api-error";
import { formatOpportunityScore } from "@/lib/opportunity-display";

function eastern(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function errorStatus(error: unknown): number | null {
  const value =
    typeof error === "object" && error !== null
      ? Number((error as { status?: unknown }).status)
      : Number.NaN;
  return Number.isInteger(value) ? value : null;
}

function errorCode(error: unknown): string | null {
  const value =
    typeof error === "object" && error !== null
      ? (error as { data?: { code?: unknown } }).data?.code
      : null;
  return typeof value === "string" ? value : null;
}

function stateLabel(state: StoryOpportunity["workflowState"]): string {
  if (state === "professor_selected") return "Professor selected";
  if (state === "closed") return "Closed";
  return "Awaiting selection";
}

function leadingMatch(opportunity: StoryOpportunity): ProfessorMatch | null {
  if (opportunity.selectedProfessor) {
    return (
      opportunity.professorMatches.find(
        (match) =>
          match.professorId === opportunity.selectedProfessor?.professorId,
      ) ?? null
    );
  }
  return opportunity.professorMatches.find((match) => match.rank === 1) ?? null;
}

function hasMaterialMatchWarning(opportunity: StoryOpportunity): boolean {
  const match = leadingMatch(opportunity);
  return !match || match.label === "weak" || match.warnings.length > 0;
}

function OpportunityPreview({
  opportunity,
}: {
  opportunity: StoryOpportunity;
}) {
  const match = leadingMatch(opportunity);
  const professorName =
    opportunity.selectedProfessor?.professorName ?? match?.professorName;
  const warning = hasMaterialMatchWarning(opportunity);

  return (
    <Link
      href={`/opportunities/${opportunity.id}`}
      className="group grid gap-3 rounded-lg border bg-white p-4 transition-colors hover:border-slate-300 hover:bg-slate-50/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:grid-cols-[minmax(0,1fr)_auto] md:items-center"
      data-testid={`overview-opportunity-${opportunity.id}`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="font-semibold text-slate-600">
            #{opportunity.shortlistPosition}
          </span>
          <span>{opportunity.sourceName}</span>
          <Badge variant="outline">
            {stateLabel(opportunity.workflowState)}
          </Badge>
          {warning ? (
            <Badge
              variant="outline"
              className="border-amber-300 bg-amber-50 text-amber-800"
            >
              Match attention
            </Badge>
          ) : null}
        </div>
        <h3 className="mt-2 font-serif text-lg leading-snug text-foreground group-hover:text-slate-700">
          {opportunity.primaryEvidence.headline}
        </h3>
        <p className="mt-2 text-sm text-muted-foreground">
          {professorName
            ? `${opportunity.selectedProfessor ? "Selected" : "Leading match"}: ${professorName}`
            : "No ranked professor match"}
          {match
            ? ` · ${formatOpportunityScore(match.totalFitScore)} professor fit`
            : ""}
        </p>
      </div>
      <div className="flex items-center justify-between gap-4 md:justify-end">
        <div className="text-left md:text-right">
          <p className="text-2xl font-semibold tabular-nums text-slate-900">
            {formatOpportunityScore(opportunity.normalizedRgiRelevanceScore)}
          </p>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            RGI relevance
          </p>
        </div>
        <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}

export default function Overview() {
  const current = useGetCurrentStoryOpportunityWindow();

  if (current.isLoading) {
    return (
      <div className="space-y-6" data-testid="overview-loading">
        <div className="space-y-2">
          <Skeleton className="h-10 w-52" />
          <Skeleton className="h-5 w-full max-w-2xl" />
        </div>
        <Skeleton className="h-40 w-full" />
        <div className="grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <Skeleton key={item} className="h-28 w-full" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (current.isError) {
    const status = errorStatus(current.error);
    const code = errorCode(current.error);
    const readsDisabled = code === "STORY_OPPORTUNITIES_READS_DISABLED";
    const authUnconfigured =
      status === 503 && code === "INTERNAL_EDITOR_AUTH_UNCONFIGURED";
    const retryable =
      status === null ||
      status === 408 ||
      status === 429 ||
      (status >= 500 && !authUnconfigured);
    const title =
      status === 401
        ? "Editor sign-in required"
        : readsDisabled
          ? "Story Opportunity reads are disabled"
          : status === 403
            ? "Editor access is required"
            : authUnconfigured
              ? "Editor authorization is not configured"
              : "Overview is temporarily unavailable";
    const explanation =
      status === 401
        ? "Sign in with a provisioned RGI editor account to view the current opportunity window."
        : readsDisabled
          ? "An operator must explicitly enable protected Story Opportunity reads for this environment."
          : status === 403
            ? "Your authenticated account is not approved for this internal workflow."
            : authUnconfigured
              ? "This environment is missing required server-side editor authorization configuration."
              : "The current Story Opportunity window could not be loaded.";

    return (
      <div className="space-y-4 py-16 text-center" data-testid="overview-error">
        <LockKeyhole className="mx-auto h-10 w-10 text-destructive/70" />
        <div>
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="mx-auto mt-1 max-w-xl text-sm text-muted-foreground">
            {explanation}
          </p>
        </div>
        <p className="mx-auto max-w-xl text-xs text-muted-foreground">
          {userSafeErrorMessage(
            current.error,
            "The Professor Insight Engine Overview could not be loaded.",
          )}
        </p>
        {retryable ? (
          <Button variant="outline" onClick={() => void current.refetch()}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        ) : null}
      </div>
    );
  }

  const window = current.data?.window ?? null;
  const opportunities = current.data?.items ?? [];
  const awaitingSelection = opportunities.filter(
    (opportunity) => opportunity.workflowState === "shortlisted",
  ).length;
  const completedSelections = opportunities.filter(
    (opportunity) => opportunity.selectedProfessor !== null,
  ).length;
  const matchAttention = opportunities.filter(hasMaterialMatchWarning).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700">
            RGI Professor Insight Engine
          </p>
          <h1 className="mt-2 text-3xl font-serif tracking-tight">Overview</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Turn timely news signals into transparent Story Opportunities and
            connect each one with the right RGI professor.
          </p>
        </div>
        <Button asChild data-testid="overview-review-opportunities">
          <Link href="/opportunities">
            <Lightbulb className="mr-2 h-4 w-4" />
            Review opportunities
          </Link>
        </Button>
      </div>

      {!window ? (
        <Card className="border-dashed" data-testid="overview-no-window">
          <CardContent className="py-14 text-center">
            <CalendarClock className="mx-auto h-10 w-10 text-muted-foreground/60" />
            <h2 className="mt-3 font-semibold">
              No current opportunity window
            </h2>
            <p className="mx-auto mt-1 max-w-xl text-sm text-muted-foreground">
              No frozen Story Opportunity window is available. This read-only
              Overview does not calculate or modify windows.
            </p>
            <Button asChild variant="outline" className="mt-4">
              <Link href="/opportunities">Open Opportunities</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card
            className="border-blue-200 bg-blue-50/40"
            data-testid="overview-window-summary"
          >
            <CardContent className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))]">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Current frozen window
                </p>
                <p className="mt-1 font-medium">
                  {eastern(window.windowStart)} – {eastern(window.windowEnd)} ET
                </p>
                <p className="mt-1 break-all text-xs text-muted-foreground">
                  {window.id}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Window state
                </p>
                <p className="mt-1 font-medium capitalize">{window.status}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Calculated {eastern(window.calculatedAt)} ET
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Story Opportunities
                </p>
                <p
                  className="mt-1 text-2xl font-semibold tabular-nums"
                  data-testid="overview-opportunity-count"
                >
                  {window.opportunityCount}
                </p>
                <p className="text-xs text-muted-foreground">
                  Up to {window.maximumOpportunities}; never padded
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Shortlist
                </p>
                <p className="mt-1 font-medium">
                  {window.opportunityCount < window.maximumOpportunities
                    ? "Partial qualifying list"
                    : "Maximum list reached"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Existing deterministic order
                </p>
              </div>
            </CardContent>
          </Card>

          <section aria-labelledby="attention-heading">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 id="attention-heading" className="text-lg font-semibold">
                  Attention summary
                </h2>
                <p className="text-sm text-muted-foreground">
                  Directly derived from the current frozen opportunities.
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <Card>
                <CardContent className="flex items-center gap-3 p-5">
                  <UsersRound className="h-5 w-5 text-blue-700" />
                  <div>
                    <p className="text-2xl font-semibold tabular-nums">
                      {awaitingSelection}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Awaiting professor selection
                    </p>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 p-5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                  <div>
                    <p className="text-2xl font-semibold tabular-nums">
                      {completedSelections}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Completed selections
                    </p>
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="flex items-center gap-3 p-5">
                  <CircleAlert className="h-5 w-5 text-amber-700" />
                  <div>
                    <p className="text-2xl font-semibold tabular-nums">
                      {matchAttention}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Match warnings or weak/no match
                    </p>
                  </div>
                </CardContent>
              </Card>
            </div>
          </section>

          <Card data-testid="overview-opportunity-preview">
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div>
                <CardTitle>Prioritized opportunities</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  First five items in the frozen shortlist order.
                </p>
              </div>
              {opportunities.length > 0 ? (
                <Button asChild variant="outline" size="sm">
                  <Link href="/opportunities">Review all</Link>
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {opportunities.length === 0 ? (
                <div
                  className="rounded-lg border border-dashed py-12 text-center"
                  data-testid="overview-empty-window"
                >
                  <h3 className="font-semibold">
                    This window has no qualifying Story Opportunities
                  </h3>
                  <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
                    The frozen window exists, but no stories met its configured
                    shortlist rules. Weak stories were not added to fill it.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {opportunities.slice(0, 5).map((opportunity) => (
                    <OpportunityPreview
                      key={opportunity.id}
                      opportunity={opportunity}
                    />
                  ))}
                  {opportunities.length < window.maximumOpportunities ? (
                    <p
                      className="pt-1 text-xs text-muted-foreground"
                      data-testid="overview-partial-shortlist"
                    >
                      {opportunities.length} qualifying{" "}
                      {opportunities.length === 1
                        ? "Story Opportunity"
                        : "Story Opportunities"}
                      ; this window was not padded to{" "}
                      {window.maximumOpportunities}.
                    </p>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <Card className="bg-slate-950 text-white">
        <CardContent className="grid gap-5 p-5 md:grid-cols-3">
          {[
            ["1", "Review Story Opportunities"],
            ["2", "Inspect transparent professor matches"],
            ["3", "Manually select the appropriate professor"],
          ].map(([number, label]) => (
            <div key={number} className="flex items-start gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-xs font-semibold">
                {number}
              </span>
              <p className="pt-1 text-sm text-slate-200">{label}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
