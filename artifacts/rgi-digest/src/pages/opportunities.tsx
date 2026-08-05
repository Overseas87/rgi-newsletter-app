import { useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import {
  getGetCurrentStoryOpportunityWindowQueryKey,
  useCalculateStoryOpportunityWindow,
  useDiscoverStoryOpportunities,
  useGetCurrentStoryOpportunityWindow,
  useGetStoryOpportunityConfig,
  type StoryOpportunity,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Filter,
  Loader2,
  LockKeyhole,
  RefreshCw,
  Search,
  Snowflake,
} from "lucide-react";
import { OpportunityCard } from "@/components/opportunity-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { userSafeErrorMessage } from "@/lib/api-error";

type StateFilter = "all" | StoryOpportunity["workflowState"];

type DiscoveryFeedback = {
  kind: "success" | "empty" | "error";
  title: string;
  description: string;
  professorLibraryEmpty?: boolean;
};

function eastern(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function defaultAsOf(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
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

export default function Opportunities() {
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState<StateFilter>("all");
  const [asOf, setAsOf] = useState(defaultAsOf);
  const [discoveryFeedback, setDiscoveryFeedback] =
    useState<DiscoveryFeedback | null>(null);
  const discoveryRequestInFlight = useRef(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const current = useGetCurrentStoryOpportunityWindow();
  const config = useGetStoryOpportunityConfig();
  const discover = useDiscoverStoryOpportunities({
    mutation: { retry: false },
  });
  const calculate = useCalculateStoryOpportunityWindow({
    mutation: { retry: false },
  });
  const items = current.data?.items ?? [];
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((opportunity) => {
      if (stateFilter !== "all" && opportunity.workflowState !== stateFilter)
        return false;
      if (!query) return true;
      return [
        opportunity.primaryEvidence.headline,
        opportunity.sourceName,
        opportunity.primaryTopicLabel,
        opportunity.recommendedAngle,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
  }, [items, search, stateFilter]);

  const findTodaysStories = () => {
    if (discoveryRequestInFlight.current || discover.isPending) return;
    discoveryRequestInFlight.current = true;
    setDiscoveryFeedback(null);
    discover.mutate(undefined, {
      onSuccess: async (result) => {
        const count = result.opportunities.length;
        const configuredSources = result.ingestion.configuredSourceCount;
        const sourceSummary =
          configuredSources === 0
            ? "No active Sources were configured."
            : `${result.ingestion.successfulSourceCount} of ${configuredSources} configured Sources completed successfully.`;
        const partialSummary =
          result.ingestion.failedSourceCount > 0
            ? ` ${result.ingestion.failedSourceCount} Source${result.ingestion.failedSourceCount === 1 ? "" : "s"} reported an error; valid results were still ranked.`
            : "";
        const professorSummary = result.professorMatchingAvailable
          ? " Professor suggestions were calculated separately and remain unapproved until an editor selects one."
          : " Story discovery succeeded, but Professor Library profiles must be added before matching.";
        const feedback: DiscoveryFeedback = {
          kind: count === 0 ? "empty" : "success",
          title:
            count === 0
              ? "Discovery completed — no stories qualified"
              : "Today’s shortlist is ready",
          description:
            count === 0
              ? `${sourceSummary}${partialSummary} No article met the frozen-window relevance and diversity rules, so no filler was added.${professorSummary}`
              : `${count} valid opportunit${count === 1 ? "y was" : "ies were"} saved. ${sourceSummary}${partialSummary}${professorSummary}`,
          professorLibraryEmpty: !result.professorMatchingAvailable,
        };
        setDiscoveryFeedback(feedback);
        await queryClient.invalidateQueries({
          queryKey: getGetCurrentStoryOpportunityWindowQueryKey(),
        });
        toast({
          title: feedback.title,
          description: `${count} ${count === 1 ? "opportunity" : "opportunities"} in the refreshed shortlist.`,
        });
      },
      onError: (error) => {
        const description = userSafeErrorMessage(
          error,
          "Today’s configured Sources could not be collected. No shortlist was changed.",
        );
        setDiscoveryFeedback({
          kind: "error",
          title: "Story discovery failed",
          description,
        });
        toast({
          title: "Story discovery failed",
          description,
          variant: "destructive",
        });
      },
      onSettled: () => {
        discoveryRequestInFlight.current = false;
      },
    });
  };

  const calculateWindow = () => {
    const date = new Date(asOf);
    if (!Number.isFinite(date.getTime())) {
      toast({
        title: "Invalid calculation time",
        description: "Choose a valid as-of date and time.",
        variant: "destructive",
      });
      return;
    }
    calculate.mutate(
      { data: { asOf: date.toISOString() } },
      {
        onSuccess: async (result) => {
          await queryClient.invalidateQueries({
            queryKey: getGetCurrentStoryOpportunityWindowQueryKey(),
          });
          toast({
            title: result.created
              ? "Frozen opportunity window created"
              : "Existing frozen window loaded",
            description: `${result.opportunities.length} opportunities in the snapshot.`,
          });
        },
        onError: (error) =>
          toast({
            title: "Window calculation failed",
            description: userSafeErrorMessage(
              error,
              "The frozen window could not be calculated.",
            ),
            variant: "destructive",
          }),
      },
    );
  };

  if (current.isLoading || config.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-80" />
        <Skeleton className="h-28 w-full" />
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className="h-72 w-full" />
        ))}
      </div>
    );
  }

  if (current.isError || config.isError) {
    const loadError = current.error ?? config.error;
    const status = errorStatus(loadError);
    const code = errorCode(loadError);
    const title =
      status === 401
        ? "Internal editor authorization required"
        : code === "STORY_OPPORTUNITIES_READS_DISABLED"
          ? "Daily Opportunities reads are disabled"
          : status === 503 && code === "INTERNAL_EDITOR_AUTH_UNCONFIGURED"
            ? "Internal editor authorization is not configured"
            : "Daily Opportunities are unavailable";
    const explanation =
      status === 401
        ? "Provide a valid internal-editor credential before opening this protected workflow."
        : code === "STORY_OPPORTUNITIES_READS_DISABLED"
          ? "An operator must explicitly enable protected Story Opportunity reads for this environment."
          : "Authorization, feature configuration, or the API connection may need attention.";
    return (
      <div className="space-y-4 py-16 text-center">
        <LockKeyhole className="mx-auto h-10 w-10 text-destructive/70" />
        <div>
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{explanation}</p>
        </div>
        <p className="mx-auto max-w-xl text-xs text-muted-foreground">
          {userSafeErrorMessage(
            loadError,
            "The internal opportunity workflow could not be loaded.",
          )}
        </p>
        <Button
          variant="outline"
          onClick={() => {
            void current.refetch();
            void config.refetch();
          }}
        >
          <RefreshCw className="mr-2 h-4 w-4" />
          Retry
        </Button>
      </div>
    );
  }

  const window = current.data?.window;
  const writesEnabled =
    config.data?.writesEnabled === true && current.data?.writesEnabled === true;
  const professorLibraryEmpty =
    items.length > 0 &&
    items.every((opportunity) => opportunity.professorMatches.length === 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Snowflake className="h-5 w-5 text-blue-700" />
            <span className="text-xs font-semibold uppercase tracking-widest text-blue-700">
              Frozen editorial snapshot
            </span>
          </div>
          <h1 className="mt-2 text-3xl font-serif tracking-tight">
            Daily Story Opportunities
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Up to 15 high-relevance stories, ranked independently from
            transparent Professor Fit.
          </p>
        </div>
        <Card className="w-full xl:max-w-xl" data-testid="story-discovery-card">
          <CardContent className="space-y-4 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold">Refresh today’s shortlist</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Collect configured Sources, deduplicate and score articles,
                  then calculate Professor Fit.
                </p>
              </div>
              <Button
                onClick={findTodaysStories}
                disabled={
                  !writesEnabled || discover.isPending || calculate.isPending
                }
                className="shrink-0 sm:self-start"
                data-testid="find-todays-stories"
              >
                {discover.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Search className="mr-2 h-4 w-4" />
                )}
                {discover.isPending
                  ? "Finding today’s stories…"
                  : "Find today’s stories"}
              </Button>
            </div>

            {discover.isPending ? (
              <div
                className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950"
                role="status"
                aria-live="polite"
                data-testid="story-discovery-loading"
              >
                <p className="font-medium">Finding today’s stories…</p>
                <p className="mt-1 text-xs text-blue-900/80">
                  Collecting configured Sources, removing duplicates, ranking
                  by RGI relevance, and calculating separate Professor Fit.
                </p>
              </div>
            ) : discoveryFeedback ? (
              <div
                className={
                  discoveryFeedback.kind === "error"
                    ? "rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm"
                    : "rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-950"
                }
                role={discoveryFeedback.kind === "error" ? "alert" : "status"}
                aria-live="polite"
                data-testid={`story-discovery-${discoveryFeedback.kind}`}
              >
                <div className="flex items-start gap-2">
                  {discoveryFeedback.kind === "error" ? (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  ) : (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  )}
                  <div>
                    <p className="font-medium">{discoveryFeedback.title}</p>
                    <p className="mt-1 text-xs opacity-80">
                      {discoveryFeedback.description}
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="border-t pt-3">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Advanced snapshot
              </p>
              <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label
                    htmlFor="opportunity-as-of"
                    className="text-xs font-medium"
                  >
                    Calculate selected as-of time
                  </label>
                  <Input
                    id="opportunity-as-of"
                    type="datetime-local"
                    value={asOf}
                    onChange={(event) => setAsOf(event.target.value)}
                    disabled={
                      !writesEnabled || calculate.isPending || discover.isPending
                    }
                  />
                </div>
                <Button
                  variant="outline"
                  onClick={calculateWindow}
                  disabled={
                    !writesEnabled || calculate.isPending || discover.isPending
                  }
                  data-testid="calculate-opportunity-window"
                >
                  <CalendarClock className="mr-2 h-4 w-4" />
                  {calculate.isPending ? "Calculating…" : "Calculate window"}
                </Button>
              </div>
            </div>
          </CardContent>
          {!writesEnabled ? (
            <p className="px-4 pb-4 text-xs text-muted-foreground">
              Discovery, calculation, and selection writes are disabled in this
              environment. Existing frozen snapshots remain read-only.
            </p>
          ) : null}
        </Card>
      </div>

      {professorLibraryEmpty ||
      discoveryFeedback?.professorLibraryEmpty === true ? (
        <Card
          className="border-amber-200 bg-amber-50/60"
          data-testid="professor-library-empty-notice"
        >
          <CardContent className="p-4 text-sm text-amber-950">
            <p className="font-medium">Professor matching needs profiles</p>
            <p className="mt-1 text-xs text-amber-900/80">
              Story discovery succeeded. Add Professor Library profiles before
              matching; a future suggestion will still require explicit editor
              selection and will never count as approval.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {!window ? (
        <Card className="border-dashed">
          <CardContent className="py-16 text-center">
            <CalendarClock className="mx-auto h-10 w-10 text-muted-foreground/60" />
            <h2 className="mt-3 font-semibold">
              No calculated opportunity window
            </h2>
            <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
              An authorized editor can find today’s stories from the configured
              Sources. The shortlist is ranked by RGI relevance, capped at 15,
              and never padded with filler.
            </p>
            <Button asChild variant="outline" className="mt-4">
              <Link href="/feed">Review the live Intelligence Feed</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card
            className="border-blue-200 bg-blue-50/40"
            data-testid="frozen-window-summary"
          >
            <CardContent className="grid gap-4 p-4 md:grid-cols-4">
              <div>
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Window · {window.status}
                </p>
                <p className="mt-1 text-sm font-medium">
                  {eastern(window.windowStart)} – {eastern(window.windowEnd)} ET
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Policy
                </p>
                <p className="mt-1 text-sm font-medium">
                  ≥ {window.minimumNormalizedRelevance}/100 · max{" "}
                  {window.maximumOpportunities}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Shortlist
                </p>
                <p className="mt-1 text-sm font-medium">
                  {window.opportunityCount}{" "}
                  {window.opportunityCount < 15
                    ? `qualifying ${window.opportunityCount === 1 ? "story" : "stories"} (not padded)`
                    : "opportunities"}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-muted-foreground">
                  Versions
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {window.selectionAlgorithmVersion}
                  <br />
                  {window.taxonomyVersion}
                </p>
              </div>
            </CardContent>
          </Card>

          {items.length > 0 ? (
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Filter className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder="Filter headline, source, topic, or angle"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <Select
                value={stateFilter}
                onValueChange={(value) => setStateFilter(value as StateFilter)}
              >
                <SelectTrigger className="sm:w-52">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All workflow states</SelectItem>
                  <SelectItem value="shortlisted">Shortlisted</SelectItem>
                  <SelectItem value="professor_selected">
                    Professor selected
                  </SelectItem>
                  <SelectItem value="closed">Closed</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {items.length === 0 ? (
            <Card className="border-dashed">
              <CardContent className="py-16 text-center">
                <AlertCircle className="mx-auto h-9 w-9 text-muted-foreground/60" />
                <h2 className="mt-3 font-semibold">No stories qualified</h2>
                <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
                  This is a valid frozen window. No article met the 60/100
                  relevance threshold after source and primary-topic diversity
                  rules; the list was not padded.
                </p>
              </CardContent>
            </Card>
          ) : filtered.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                No opportunities match the current search or workflow-state
                filter.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {filtered.map((opportunity) => (
                <OpportunityCard
                  key={opportunity.id}
                  opportunity={opportunity}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
