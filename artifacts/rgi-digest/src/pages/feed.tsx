import { useState, useMemo, useEffect, useCallback } from "react";
import { useGenerateDigestArticle, Article } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ArticleCard } from "@/components/article-card";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Wand2,
  Newspaper,
  Twitter,
  Linkedin,
  BookOpen,
  Building2,
  TrendingUp,
  Globe,
  BarChart2,
  Clock,
  AlignLeft,
  Zap,
  RefreshCw,
  AlertCircle,
  Archive,
  RotateCcw,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { asArray, asStringArray } from "@/lib/arrays";
import { responseErrorMessage } from "@/lib/api-error";

type SourceFilter = "all" | "news" | "twitter" | "linkedin" | "institutional" | "corporate" | "market";
type SortMode = "relevance" | "time" | "source";
type ModerationFilter = "active" | "dismissed" | "all";

const SOURCE_TABS: { value: SourceFilter; label: string; icon: React.ElementType }[] = [
  { value: "all", label: "All Sources", icon: Globe },
  { value: "news", label: "News", icon: Newspaper },
  { value: "twitter", label: "X / Twitter", icon: Twitter },
  { value: "linkedin", label: "LinkedIn", icon: Linkedin },
  { value: "institutional", label: "Institutional", icon: BookOpen },
  { value: "corporate", label: "Corporate", icon: Building2 },
  { value: "market", label: "Market", icon: TrendingUp },
];

const SORT_LABELS: Record<SortMode, { label: string; icon: React.ElementType }> = {
  relevance: { label: "By Relevance", icon: BarChart2 },
  time: { label: "By Time", icon: Clock },
  source: { label: "By Source", icon: AlignLeft },
};

export default function Feed() {
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [sort, setSort] = useState<SortMode>("relevance");
  const [search, setSearch] = useState("");
  const [minScore, setMinScore] = useState("0");
  const [topicFilter, setTopicFilter] = useState("all");
  const [moderationFilter, setModerationFilter] = useState<ModerationFilter>("active");
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [generating, setGenerating] = useState(false);
  const [editorNotes, setEditorNotes] = useState("");
  const [articles, setArticles] = useState<Article[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [isError, setIsError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadArticles = useCallback(async (mode: "reset" | "append" = "reset") => {
    const nextCursor = mode === "append" ? cursor : null;
    if (mode === "reset") setIsLoading(true);
    setIsFetching(true);
    setIsError(false);
    setErrorMessage(null);
    try {
      const params = new URLSearchParams({
        limit: "60",
        sortBy: sort,
      });
      const minS = parseFloat(minScore) || 0;
      if (minS > 0) params.set("minScore", String(minS));
      if (sourceFilter !== "all") {
        params.set("platform", sourceFilter);
      }
      if (topicFilter !== "all") params.set("topicTag", topicFilter);
      if (moderationFilter === "dismissed") params.set("status", "dismissed");
      if (search.trim()) params.set("search", search.trim());
      if (nextCursor) params.set("cursor", nextCursor);
      const base = import.meta.env.BASE_URL.replace(/\/$/, "");
      const res = await fetch(`${base}/api/articles/page?${params.toString()}`, { headers: { accept: "application/json" } });
      if (!res.ok) throw new Error(await responseErrorMessage(res, "News articles failed to load"));
      const data = await res.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      setArticles((prev) => mode === "append" ? [...prev, ...items] : items);
      setCursor(typeof data?.nextCursor === "string" ? data.nextCursor : null);
      setHasMore(Boolean(data?.hasMore && data?.nextCursor));
    } catch (error) {
      console.error("[feed] Failed to load articles", error);
      setIsError(true);
      setErrorMessage(error instanceof Error ? error.message : "News articles failed to load.");
      if (mode === "reset") setArticles([]);
    } finally {
      setIsLoading(false);
      setIsFetching(false);
    }
  }, [cursor, minScore, moderationFilter, search, sort, sourceFilter, topicFilter]);

  useEffect(() => {
    void loadArticles("reset");
    // Cursor is intentionally excluded so appending a page does not trigger a reset.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minScore, moderationFilter, search, sort, sourceFilter, topicFilter]);

  const refetch = () => loadArticles("reset");

  const generateDigest = useGenerateDigestArticle();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const safeArticles = useMemo(() => asArray<Article>(articles), [articles]);
  const topicOptions = useMemo(() => {
    const topics = new Set<string>();
    safeArticles.forEach((article) => asStringArray(article.topicTags).forEach((topic) => topics.add(topic)));
    return [...topics].sort((a, b) => a.localeCompare(b));
  }, [safeArticles]);

  // Per-tab counts
  const counts = useMemo(() => {
    const a = Array.isArray(safeArticles) ? safeArticles : [];
    const result: Record<SourceFilter, number> = {
      all: a.length,
      news: a.filter((x) => !x.platform || x.platform === "news").length,
      twitter: a.filter((x) => x.platform === "twitter").length,
      linkedin: a.filter((x) => x.platform === "linkedin").length,
      institutional: a.filter((x) => x.platform === "institutional").length,
      corporate: a.filter((x) => x.platform === "corporate").length,
      market: a.filter((x) => x.platform === "market").length,
    };
    return result;
  }, [safeArticles]);

  // Filter + sort
  const filtered = useMemo(() => {
    let result = Array.isArray(safeArticles) ? safeArticles : [];
    const minS = parseFloat(minScore) || 0;

    if (sourceFilter !== "all") {
      if (sourceFilter === "news") {
        result = result.filter((a) => !a.platform || a.platform === "news");
      } else {
        result = result.filter((a) => a.platform === sourceFilter);
      }
    }

    if (moderationFilter === "active") {
      result = result.filter((a) => a.status !== "dismissed");
    } else if (moderationFilter === "dismissed") {
      result = result.filter((a) => a.status === "dismissed");
    }

    if (topicFilter !== "all") {
      result = result.filter((a) => asStringArray(a.topicTags).includes(topicFilter));
    }

    if (minS > 0) {
      result = result.filter((a) => a.relevancyScore >= minS);
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(
        (a) =>
          a.headline.toLowerCase().includes(q) ||
          a.sourceName.toLowerCase().includes(q) ||
          (a.author ?? "").toLowerCase().includes(q) ||
          asStringArray(a.topicTags).some((t) => t.toLowerCase().includes(q))
      );
    }

    if (sort === "time") {
      result = [...result].sort((a, b) => {
        const ta = new Date(a.publishedAt ?? a.scrapedAt).getTime();
        const tb = new Date(b.publishedAt ?? b.scrapedAt).getTime();
        return tb - ta;
      });
    } else if (sort === "source") {
      result = [...result].sort(
        (a, b) => a.sourceName.localeCompare(b.sourceName) || b.relevancyScore - a.relevancyScore
      );
    } else {
      result = [...result].sort((a, b) => b.relevancyScore - a.relevancyScore);
    }

    return result;
  }, [safeArticles, sourceFilter, moderationFilter, topicFilter, sort, search, minScore]);

  const emergingSignals = safeArticles.filter((a) => a.isEmergingSignal);

  const toggleSelect = (id: number, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(id);
    else next.delete(id);
    setSelected(next);
  };

  const toggleSelectAll = () => {
    if (selected.size === filtered.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map((a) => a.id)));
    }
  };

  const moderateArticle = async (id: number, status: "pending" | "selected" | "dismissed") => {
    try {
      const base = import.meta.env.BASE_URL.replace(/\/$/, "");
      const res = await fetch(`${base}/api/articles/${id}/moderation`, {
        method: "PATCH",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(`Moderation failed (${res.status})`);
      const updated = await res.json();
      setArticles((prev) => prev.map((article) => article.id === id ? updated : article));
      setSelected((prev) => {
        const next = new Set(prev);
        if (status === "dismissed") next.delete(id);
        return next;
      });
      toast({
        title: status === "dismissed" ? "Article dismissed" : "Article restored",
        description: status === "dismissed" ? "The item has been removed from the active feed." : "The item is back in the active feed.",
      });
    } catch (error) {
      toast({ title: "Moderation failed", description: String(error), variant: "destructive" });
    }
  };

  const handleGenerate = async () => {
    const ids = Array.from(selected);
    if (ids.length < 2) {
      toast({ title: "Select at least 2 articles", description: "A brief requires multiple sources for synthesis.", variant: "destructive" });
      return;
    }
    setGenerating(true);
    try {
      await new Promise<void>((resolve, reject) => {
        generateDigest.mutate(
          { data: { articleIds: ids, editorNotes: editorNotes || null } },
          {
            onSuccess: () => {
              toast({ title: "Strategic Brief generated", description: "The brief is now in Pending Review." });
              setSelected(new Set());
              setEditorNotes("");
              queryClient.invalidateQueries();
              void loadArticles("reset");
              resolve();
            },
            onError: (e) => {
              toast({ title: "Generation failed", description: String(e), variant: "destructive" });
              reject(e);
            },
          }
        );
      });
    } finally {
      setGenerating(false);
    }
  };

  const SortIcon = SORT_LABELS[sort].icon;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-serif tracking-tight text-foreground">Intelligence Feed</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {safeArticles.length} signals across all sources
            {emergingSignals.length > 0 && (
              <> · <span className="text-amber-700 font-medium">{emergingSignals.length} emerging signal{emergingSignals.length !== 1 ? "s" : ""}</span></>

            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {selected.size > 0 && (
            <Button onClick={handleGenerate} disabled={generating} className="gap-2" data-testid="btn-generate-brief">
              <Wand2 className="h-4 w-4" />
              {generating ? "Generating..." : `Generate Brief (${selected.size})`}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            className="gap-2"
            data-testid="btn-refresh-feed"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Source type tabs */}
      <div className="flex flex-wrap gap-1 p-1 rounded-xl border border-border bg-card w-fit">
        {SOURCE_TABS.filter((tab) => tab.value === "all" || counts[tab.value] > 0).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.value}
              onClick={() => setSourceFilter(tab.value)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap ${
                sourceFilter === tab.value
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
              data-testid={`filter-source-${tab.value}`}
            >
              <Icon className="h-3 w-3" />
              {tab.label}
              <span className={`tabular-nums text-[10px] ${sourceFilter === tab.value ? "opacity-70" : "opacity-50"}`}>
                {counts[tab.value]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Controls row */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Sort */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="gap-2 h-9" data-testid="btn-sort">
              <SortIcon className="h-3.5 w-3.5" />
              {SORT_LABELS[sort].label}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {(Object.entries(SORT_LABELS) as [SortMode, typeof SORT_LABELS[SortMode]][]).map(([key, val]) => (
              <DropdownMenuItem key={key} onClick={() => setSort(key)} data-testid={`sort-${key}`}>
                <val.icon className="h-3.5 w-3.5 mr-2" />
                {val.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Min score filter */}
        <Select value={minScore} onValueChange={setMinScore}>
          <SelectTrigger className="w-[150px] h-9 text-xs" data-testid="select-min-score">
            <SelectValue placeholder="Min score" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="0">All scores</SelectItem>
            <SelectItem value="5">Score 5+</SelectItem>
            <SelectItem value="6">Score 6+</SelectItem>
            <SelectItem value="7">Score 7+</SelectItem>
            <SelectItem value="8">Score 8+</SelectItem>
          </SelectContent>
        </Select>

        <Select value={topicFilter} onValueChange={setTopicFilter}>
          <SelectTrigger className="w-[210px] h-9 text-xs" data-testid="select-topic-filter">
            <SelectValue placeholder="Topic" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All topics</SelectItem>
            {topicOptions.map((topic) => (
              <SelectItem key={topic} value={topic}>{topic}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={moderationFilter} onValueChange={(value) => setModerationFilter(value as ModerationFilter)}>
          <SelectTrigger className="w-[150px] h-9 text-xs" data-testid="select-moderation-filter">
            <SelectValue placeholder="Moderation" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Active only</SelectItem>
            <SelectItem value="dismissed">Dismissed</SelectItem>
            <SelectItem value="all">All items</SelectItem>
          </SelectContent>
        </Select>

        {/* Search */}
        <Input
          placeholder="Filter by keyword, source, author..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-56 h-9 text-sm"
          data-testid="input-feed-search"
        />

        <div className="ml-auto flex items-center gap-2">
          {filtered.length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleSelectAll}
              className="text-xs h-9"
              data-testid="btn-select-all"
            >
              {selected.size === filtered.length ? "Deselect All" : `Select All (${filtered.length})`}
            </Button>
          )}
        </div>
      </div>

      {/* Editor Notes (shown when items selected) */}
      {selected.size >= 2 && (
        <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-primary uppercase tracking-wide">
              {selected.size} article{selected.size !== 1 ? "s" : ""} selected
            </p>
            <button
              onClick={() => setSelected(new Set())}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Clear
            </button>
          </div>
          <Input
            placeholder="Optional editor direction for Claude (angle, focus, tone)..."
            value={editorNotes}
            onChange={(e) => setEditorNotes(e.target.value)}
            className="text-sm bg-background"
            data-testid="input-editor-notes"
          />
          <Button
            onClick={handleGenerate}
            disabled={generating || generateDigest.isPending}
            className="w-full gap-2"
            size="sm"
            data-testid="btn-synthesize"
          >
            <Wand2 className="h-3.5 w-3.5" />
            {generating || generateDigest.isPending ? "Generating..." : "Synthesize Strategic Brief"}
          </Button>
        </div>
      )}

      {/* Emerging Signals Banner */}
      {emergingSignals.length > 0 && sourceFilter === "all" && !search && (
        <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 flex items-start gap-3">
          <Zap className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-amber-700 mb-0.5">
              {emergingSignals.length} Emerging Signal{emergingSignals.length !== 1 ? "s" : ""} Detected
            </p>
            <p className="text-xs text-muted-foreground">
              High-relevance items flagged as potential weak signals worth monitoring for strategic implications.
            </p>
          </div>
        </div>
      )}

      {/* Feed content */}
      {isLoading ? (
        <div className="space-y-3">
          {[...Array(8)].map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
        </div>
      ) : isError ? (
        <div className="py-16 text-center text-muted-foreground space-y-3">
          <AlertCircle className="h-8 w-8 mx-auto text-destructive/60" />
          <p className="font-medium">News articles failed to load</p>
          <p className="text-sm">{errorMessage ?? "Check that the API server is running, then try refreshing."}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className="h-3.5 w-3.5 mr-2" />
            Retry
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 text-center text-muted-foreground space-y-2">
          {safeArticles.length === 0 ? (
            <>
              <p className="text-base font-medium">No intelligence in the feed yet</p>
              <p className="text-sm">Use Scrape Now in Sources to populate the Intelligence Feed across all configured sources.</p>
            </>
          ) : (
            <>
              <p className="text-base font-medium">No articles match your filters</p>
              <p className="text-sm">Try adjusting the source filter, minimum score, or search query.</p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Showing {filtered.length} of {safeArticles.length} articles
            {sourceFilter !== "all" && <> in <span className="font-medium text-foreground">{SOURCE_TABS.find((t) => t.value === sourceFilter)?.label}</span></>}
          </p>
          {filtered.map((article) => (
            <ArticleCard
              key={article.id}
              article={article}
              selectable
              selected={selected.has(article.id)}
              onSelect={(checked) => toggleSelect(article.id, checked)}
              moderationActions={
                article.status === "dismissed"
                  ? [{ label: "Restore", icon: RotateCcw, onClick: () => moderateArticle(article.id, "pending") }]
                  : [{ label: "Dismiss", icon: Archive, onClick: () => moderateArticle(article.id, "dismissed") }]
              }
            />
          ))}
          {hasMore && (
            <div className="pt-2 flex justify-center">
              <Button variant="outline" size="sm" onClick={() => loadArticles("append")} disabled={isFetching} className="gap-2">
                <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
                {isFetching ? "Loading..." : "Load more articles"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
