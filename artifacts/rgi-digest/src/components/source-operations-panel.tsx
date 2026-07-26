import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getGetScrapeStatusQueryKey,
  useGetScrapeStatus,
  useTriggerScrape,
} from "@workspace/api-client-react";
import { format, formatDistanceToNow } from "date-fns";
import { Database, RefreshCw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { asArray, safeDate } from "@/lib/arrays";
import { userSafeErrorMessage } from "@/lib/api-error";

type RuntimeHealth = {
  status?: string;
  database?: string;
  errorCategory?: string;
  safeError?: { message?: string };
  runtime?: {
    firestoreProjectId?: string | null;
    firestoreEmulatorActive?: boolean;
    localStoreMode?: boolean;
    localFallbackEnabled?: boolean;
    mockDataMode?: boolean;
  };
};

type ScrapeSummaryLite = {
  finishedAt?: string | null;
  articlesSaved?: number;
  articlesAlreadyExisting?: number;
  lowScoreSkipped?: number;
  duplicatesSkipped?: number;
  failedFeeds?: number;
  firestoreWriteFailures?: number;
};

async function fetchRuntimeHealth(): Promise<RuntimeHealth> {
  const base = import.meta.env.VITE_API_BASE_URL || "";
  const response = await fetch(`${base}/api/health`, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Health check failed (${response.status})`);
  return response.json();
}

type SourceOperationsState = {
  runtimeModeLabel: string;
  runtimeModeVariant: "destructive" | "outline" | "secondary";
  runtimeProjectId: string | null;
  runtimeModeMessage: string | null;
  runtimeHealthError: boolean;
  databaseUnavailable: boolean;
  lastScrapeLabel: string;
  scrapeStatusError: boolean;
  isScrapeStale: boolean;
  latestScrapeFailure: string | undefined;
  scrapeRunning: boolean;
  triggerPending: boolean;
  actionLabel: string;
  actionDisabled: boolean;
  runAction: () => void;
};

const SourceOperationsContext = createContext<SourceOperationsState | null>(
  null,
);

export function SourceOperationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const {
    data: scrapeStatus,
    isError: scrapeStatusError,
    refetch: refetchScrapeStatus,
  } = useGetScrapeStatus({
    query: {
      queryKey: getGetScrapeStatusQueryKey(),
      refetchInterval: 4000,
      refetchIntervalInBackground: true,
    },
  });
  const { data: runtimeHealth, isError: runtimeHealthError } = useQuery({
    queryKey: ["/api/health"],
    queryFn: fetchRuntimeHealth,
    refetchInterval: 15000,
    retry: 1,
  });
  const triggerScrape = useTriggerScrape();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const activeScrapeStartedAtRef = useRef<string | null>(null);
  const notifiedScrapeFinishedAtRef = useRef<string | null>(null);

  const scrapeStatusRecord = scrapeStatus as
    | (typeof scrapeStatus & {
        state?: unknown;
        message?: unknown;
        startedAt?: unknown;
        staleAfterMs?: unknown;
        lastScrapeFailures?: unknown;
        lastScrapeSummary?: ScrapeSummaryLite;
      })
    | undefined;
  const scrapeState =
    typeof scrapeStatusRecord?.state === "string"
      ? scrapeStatusRecord.state
      : undefined;
  const scrapeMessage =
    typeof scrapeStatusRecord?.message === "string"
      ? scrapeStatusRecord.message
      : undefined;
  const scrapeSummary = scrapeStatusRecord?.lastScrapeSummary;
  const scrapeStartedAt =
    typeof scrapeStatusRecord?.startedAt === "string"
      ? scrapeStatusRecord.startedAt
      : null;
  const scrapeStartedMs = scrapeStartedAt
    ? safeDate(scrapeStartedAt).getTime()
    : 0;
  const scrapeStaleAfterMs = Number(
    scrapeStatusRecord?.staleAfterMs ?? 15 * 60 * 1000,
  );
  const isScrapeStale = Boolean(
    scrapeStatus?.isRunning &&
    scrapeStartedMs &&
    Date.now() - scrapeStartedMs > scrapeStaleAfterMs,
  );
  const scrapeRunning = Boolean(scrapeStatus?.isRunning && !isScrapeStale);
  const latestScrapeFailure =
    scrapeState === "failed" ||
    scrapeState === "partial" ||
    scrapeState === "stale"
      ? (scrapeMessage ??
        asArray<{ message?: string }>(scrapeStatusRecord?.lastScrapeFailures)[0]
          ?.message)
      : asArray<{ message?: string }>(scrapeStatusRecord?.lastScrapeFailures)[0]
          ?.message;
  const runtime = runtimeHealth?.runtime;
  const databaseUnavailable =
    runtimeHealth?.status === "degraded" ||
    runtimeHealth?.database === "unverified" ||
    runtimeHealth?.database === "unreachable";
  const runtimeModeLabel = runtime?.mockDataMode
    ? "Mock data"
    : runtime?.localStoreMode
      ? "Local JSON"
      : runtime?.firestoreEmulatorActive
        ? "Firestore emulator"
        : runtimeHealth?.database === "firestore"
          ? "Firestore"
          : (runtimeHealth?.database ?? "Database");
  const runtimeModeVariant = databaseUnavailable
    ? "destructive"
    : runtime?.localStoreMode ||
        runtime?.mockDataMode ||
        runtime?.localFallbackEnabled
      ? "outline"
      : "secondary";
  const runtimeModeMessage = runtimeHealthError
    ? "Runtime status unavailable."
    : runtimeHealth?.errorCategory === "firestore_quota_exceeded"
      ? "Firestore quota exceeded. Live data is unavailable."
      : databaseUnavailable
        ? (runtimeHealth?.safeError?.message ??
          "Database is temporarily unavailable.")
        : runtime?.localStoreMode || runtime?.mockDataMode
          ? "Development data is active. This is not the live Firestore dataset."
          : runtime?.localFallbackEnabled
            ? "Local fallback is enabled. Confirm whether data is live before reviewing counts."
            : null;
  const lastScrapeLabel = scrapeStatusError
    ? "Scrape status unavailable"
    : scrapeRunning && scrapeStartedAt
      ? `Running since ${format(safeDate(scrapeStartedAt), "h:mm a")}${
          scrapeMessage ? ` · ${scrapeMessage}` : ""
        }`
      : isScrapeStale
        ? "Previous scrape timed out"
        : scrapeStatus?.lastScrapeAt
          ? `${format(safeDate(scrapeStatus.lastScrapeAt), "MMM d 'at' h:mm a")} · ${formatDistanceToNow(safeDate(scrapeStatus.lastScrapeAt), { addSuffix: true })}`
          : "Never scraped";

  useEffect(() => {
    const activeStartedAt = activeScrapeStartedAtRef.current;
    const finishedAt = scrapeSummary?.finishedAt ?? null;
    if (!activeStartedAt || scrapeStatus?.isRunning || !finishedAt) return;
    if (scrapeStartedAt !== activeStartedAt) return;
    if (notifiedScrapeFinishedAtRef.current === finishedAt) return;

    notifiedScrapeFinishedAtRef.current = finishedAt;
    activeScrapeStartedAtRef.current = null;

    const saved = Number(scrapeSummary?.articlesSaved ?? 0);
    const existing = Number(scrapeSummary?.articlesAlreadyExisting ?? 0);
    const lowScore = Number(scrapeSummary?.lowScoreSkipped ?? 0);
    const duplicate = Number(scrapeSummary?.duplicatesSkipped ?? 0);
    const failedFeeds = Number(scrapeSummary?.failedFeeds ?? 0);
    const writeFailures = Number(scrapeSummary?.firestoreWriteFailures ?? 0);
    const failed = scrapeState === "failed";
    const partial =
      scrapeState === "partial" || failedFeeds > 0 || writeFailures > 0;

    toast({
      title: failed
        ? "Scrape failed"
        : partial
          ? "Scrape completed with partial failures"
          : saved > 0
            ? `Scrape saved ${saved} new article${saved === 1 ? "" : "s"}`
            : "Scrape completed: no new articles saved",
      description: failed
        ? (scrapeMessage ?? "The scrape did not complete. Check backend logs.")
        : [
            saved > 0 ? `${saved} saved` : null,
            existing > 0 ? `${existing} already existed` : null,
            duplicate > 0
              ? `${duplicate} duplicate${duplicate === 1 ? "" : "s"}`
              : null,
            lowScore > 0 ? `${lowScore} below RGI threshold` : null,
            failedFeeds > 0
              ? `${failedFeeds} feed${failedFeeds === 1 ? "" : "s"} failed`
              : null,
            writeFailures > 0
              ? `${writeFailures} write failure${writeFailures === 1 ? "" : "s"}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ") ||
          scrapeMessage ||
          "Scrape completed.",
      variant: failed ? "destructive" : undefined,
    });

    void queryClient.invalidateQueries({
      queryKey: ["/api/dashboard/summary"],
    });
    void queryClient.invalidateQueries({ queryKey: ["/api/articles"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/articles/page"] });
    void queryClient.invalidateQueries({
      queryKey: getGetScrapeStatusQueryKey(),
    });
  }, [
    queryClient,
    scrapeMessage,
    scrapeStartedAt,
    scrapeState,
    scrapeStatus?.isRunning,
    scrapeSummary?.articlesAlreadyExisting,
    scrapeSummary?.articlesSaved,
    scrapeSummary?.duplicatesSkipped,
    scrapeSummary?.failedFeeds,
    scrapeSummary?.finishedAt,
    scrapeSummary?.firestoreWriteFailures,
    scrapeSummary?.lowScoreSkipped,
    toast,
  ]);

  const handleScrape = () => {
    triggerScrape.mutate(undefined, {
      onSuccess: (result: unknown) => {
        const payload =
          result && typeof result === "object"
            ? (result as {
                status?: string;
                message?: string;
                articlesFound?: number;
                articlesAdded?: number;
                summary?: {
                  articlesSaved?: number;
                  articlesAlreadyExisting?: number;
                  lowScoreSkipped?: number;
                  duplicatesSkipped?: number;
                  failedFeeds?: number;
                };
                startedAt?: string;
              })
            : {};

        if (payload.status === "already_running") {
          activeScrapeStartedAtRef.current =
            typeof payload.startedAt === "string" ? payload.startedAt : null;
          toast({
            title: "Scrape already running",
            description:
              "The existing scrape is still active. This panel will update when it finishes.",
          });
          void queryClient.invalidateQueries({
            queryKey: getGetScrapeStatusQueryKey(),
          });
          return;
        }

        if (
          payload.status === "running" ||
          payload.message?.toLowerCase().includes("started")
        ) {
          activeScrapeStartedAtRef.current =
            typeof payload.startedAt === "string" ? payload.startedAt : null;
          notifiedScrapeFinishedAtRef.current = null;
          toast({
            title: "Scrape started",
            description:
              "The scraper is running in the background. This panel will update automatically.",
          });
          void queryClient.invalidateQueries({
            queryKey: getGetScrapeStatusQueryKey(),
          });
          return;
        }

        const summary = payload.summary ?? {};
        const saved = Number(
          summary.articlesSaved ?? payload.articlesAdded ?? 0,
        );
        const existing = Number(summary.articlesAlreadyExisting ?? 0);
        const lowScore = Number(summary.lowScoreSkipped ?? 0);
        const failedFeeds = Number(summary.failedFeeds ?? 0);
        toast({
          title:
            saved > 0
              ? `Scrape saved ${saved} new article${saved === 1 ? "" : "s"}`
              : "Scrape completed: no new articles saved",
          description:
            [
              existing > 0 ? `${existing} already existed` : null,
              lowScore > 0 ? `${lowScore} below RGI threshold` : null,
              failedFeeds > 0
                ? `${failedFeeds} feed${failedFeeds === 1 ? "" : "s"} failed`
                : null,
            ]
              .filter(Boolean)
              .join(" · ") || "No new qualifying articles were found.",
        });
        void queryClient.invalidateQueries({
          queryKey: getGetScrapeStatusQueryKey(),
        });
        void queryClient.invalidateQueries({
          queryKey: ["/api/dashboard/summary"],
        });
        void queryClient.invalidateQueries({ queryKey: ["/api/articles"] });
        void queryClient.invalidateQueries({
          queryKey: ["/api/articles/page"],
        });
        setTimeout(() => void queryClient.invalidateQueries(), 1500);
      },
      onError: (error) => {
        toast({
          title: "Scrape failed",
          description: userSafeErrorMessage(
            error,
            "The scraper could not complete. Check backend logs.",
          ),
          variant: "destructive",
        });
      },
      onSettled: () => {
        void queryClient.invalidateQueries({
          queryKey: getGetScrapeStatusQueryKey(),
        });
      },
    });
  };

  const actionLabel = databaseUnavailable
    ? "Scrape Unavailable"
    : scrapeStatusError
      ? "Retry Status"
      : scrapeRunning
        ? "Scraping…"
        : triggerScrape.isPending
          ? "Starting…"
          : isScrapeStale
            ? "Retry Scrape"
            : "Scrape Now";

  return (
    <SourceOperationsContext.Provider
      value={{
        runtimeModeLabel,
        runtimeModeVariant,
        runtimeProjectId: runtime?.firestoreProjectId ?? null,
        runtimeModeMessage,
        runtimeHealthError,
        databaseUnavailable,
        lastScrapeLabel,
        scrapeStatusError,
        isScrapeStale,
        latestScrapeFailure,
        scrapeRunning,
        triggerPending: triggerScrape.isPending,
        actionLabel,
        actionDisabled:
          triggerScrape.isPending || scrapeRunning || databaseUnavailable,
        runAction: () => {
          if (scrapeStatusError) {
            void refetchScrapeStatus();
            return;
          }
          handleScrape();
        },
      }}
    >
      {children}
    </SourceOperationsContext.Provider>
  );
}

export function SourceOperationsPanel() {
  const operations = useContext(SourceOperationsContext);
  if (!operations) {
    throw new Error(
      "SourceOperationsPanel must be used within SourceOperationsProvider",
    );
  }

  return (
    <Card data-testid="source-operations-panel">
      <CardContent className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Database className="h-4 w-4 text-muted-foreground" />
              <h2 className="font-semibold">Source operations</h2>
              <Badge variant={operations.runtimeModeVariant}>
                {operations.runtimeModeLabel}
              </Badge>
            </div>
            {operations.runtimeProjectId ? (
              <p className="mt-1 truncate text-xs text-muted-foreground">
                Firebase project: {operations.runtimeProjectId}
              </p>
            ) : null}
            <p className="mt-1 text-sm text-muted-foreground">
              Last scraped: {operations.lastScrapeLabel}
            </p>
            {operations.runtimeModeMessage ? (
              <p
                className={`mt-1 text-xs ${
                  operations.databaseUnavailable ||
                  operations.runtimeHealthError
                    ? "text-red-700"
                    : "text-amber-700"
                }`}
              >
                {operations.runtimeModeMessage}
              </p>
            ) : null}
            {operations.scrapeStatusError ||
            operations.isScrapeStale ||
            operations.latestScrapeFailure ? (
              <p className="mt-2 text-xs text-amber-800" role="status">
                {operations.scrapeStatusError
                  ? "Scrape status failed to load."
                  : operations.isScrapeStale
                    ? "Scrape lock looked stale and can be retried."
                    : (operations.latestScrapeFailure ??
                      "Last scrape had feed failures.")}
              </p>
            ) : null}
          </div>
          <Button
            variant="outline"
            onClick={operations.runAction}
            disabled={operations.actionDisabled}
            data-testid="btn-trigger-scrape"
          >
            <RefreshCw
              className={`mr-2 h-4 w-4 ${
                operations.scrapeRunning || operations.triggerPending
                  ? "animate-spin"
                  : ""
              }`}
            />
            {operations.actionLabel}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
