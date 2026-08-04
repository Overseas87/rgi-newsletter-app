import { useListDigestArticles, useRejectDigestArticle, DigestArticle } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { format, formatDistanceToNow } from "date-fns";
import { useState } from "react";
import { ExternalLink, Globe, Tag, Download, FileDown, Loader2, Trash2, RefreshCw, AlertCircle } from "lucide-react";
import { usePdfDownload } from "@/hooks/use-pdf-download";
import { stripMarkdown } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { asArray, asNumber, asString, asStringArray, safeDate, safeLines, safeTextBlocks } from "@/lib/arrays";
import { userSafeErrorMessage } from "@/lib/api-error";

function ArticleTypeBadge({ articleType }: { articleType: string }) {
  if (articleType === "daily_brief") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 uppercase tracking-wide">
        <Globe className="h-2.5 w-2.5" />Daily Brief
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 uppercase tracking-wide">
      <Tag className="h-2.5 w-2.5" />Topic Article
    </span>
  );
}

// Full article reading dialog
function ArticleDialog({ article, open, onClose }: { article: DigestArticle | null; open: boolean; onClose: () => void }) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const slugified = article
    ? asString(article.headline, "brief").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60)
    : "";
  const { download: downloadPdf, openUrl: openPdfUrl, isDownloading } = usePdfDownload({
    url: article ? `${base}/api/digest/${article.id}/pdf` : "",
    filename: article ? `rgi-brief-${slugified}.pdf` : "rgi-brief.pdf",
  });

  if (!article) return null;
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2 flex-wrap mb-2">
            <ArticleTypeBadge articleType={article.articleType} />
            <Badge variant="outline" className="text-xs">{article.discipline}</Badge>
            <Badge variant="outline" className="text-xs bg-primary/10 text-primary border-primary/20">
              Score: {asNumber(article.relevancyScore).toFixed(1)}/10
            </Badge>
            <div className="ml-auto flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs h-7"
                onClick={downloadPdf}
                disabled={isDownloading}
              >
                {isDownloading
                  ? <Loader2 className="h-3 w-3 animate-spin" />
                  : <Download className="h-3 w-3" />}
                {isDownloading ? "Generating…" : "Download PDF"}
              </Button>
              <Button
                asChild
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs h-7"
              >
                <a href={openPdfUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3 w-3" />
                  Open PDF
                </a>
              </Button>
              <div className="flex flex-col items-end gap-0.5">
                <span className="text-[11px] text-muted-foreground">
                  <span className="font-medium">RGI generated:</span> {format(safeDate(article.createdAt, new Date()), "MMMM d, yyyy")} — {format(safeDate(article.createdAt, new Date()), "HH:mm")}
                  {" "}
                  <span className="text-muted-foreground/50">({formatDistanceToNow(safeDate(article.createdAt, new Date()), { addSuffix: true })})</span>
                </span>
                {article.publishedAt && (
                  <span className="text-[11px] text-muted-foreground/60">
                    <span className="font-medium">Approved:</span> {format(safeDate(article.publishedAt), "MMMM d, yyyy")} — {format(safeDate(article.publishedAt), "HH:mm")}
                  </span>
                )}
              </div>
            </div>
          </div>
          <DialogTitle className="text-2xl font-serif leading-tight text-left">{asString(article.headline, "Untitled brief")}</DialogTitle>
        </DialogHeader>
        {(() => {
          const executiveSummary = asStringArray(article.executiveSummary);
          const keyTakeaways = asStringArray(article.keyTakeaways);
          const implications = asStringArray(article.implificationsForLeaders);
          const topicTags = asStringArray(article.topicTags);
          const sourceArticles = asArray<{ id: number; url: string; headline: string; sourceName?: string | null }>(article.sourceArticles);
          const isStructured = asStringArray(article.whatToWatch).length > 0;
          const keyDevelopments = isStructured ? safeLines(article.body) : null;
          const essayParagraphs = [
            ...keyTakeaways,
            ...implications,
            ...(asString(article.rgiTake).length > 0 ? [asString(article.rgiTake)] : []),
            ...(keyTakeaways.length === 0 ? safeTextBlocks(article.body).map(stripMarkdown) : []),
          ].filter(Boolean);
          return (
            <div className="space-y-4 mt-2">
              {[...executiveSummary, ...(essayParagraphs.length > 0 ? essayParagraphs : keyDevelopments ?? [])].map((paragraph, i) => (
                <p key={i} className="text-sm text-foreground/90 leading-relaxed">
                  {paragraph}
                </p>
              ))}

              {/* Topic tags */}
              {topicTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {topicTags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="text-xs font-normal">{tag}</Badge>
                  ))}
                </div>
              )}

              {/* Sources */}
              {sourceArticles.length > 0 && (
                <div className="border-t pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                    Sources ({sourceArticles.length})
                  </p>
                  {sourceArticles.map((src) => (
                    <a
                      key={src.id}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 text-sm text-primary hover:underline mb-1"
                    >
                      {asString(src.sourceName, "Source")}: {asString(src.headline, "Untitled article")}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </DialogContent>
    </Dialog>
  );
}

export default function Published() {
  const queryClient = useQueryClient();
  const { data: articles = [], isLoading, isError, error, refetch } = useListDigestArticles({ status: "approved" });
  const safeArticles = asArray<DigestArticle>(articles);
  const [selectedRead, setSelectedRead] = useState<DigestArticle | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DigestArticle | null>(null);
  const refreshWorkflowData = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/digest"] });
    queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
    queryClient.invalidateQueries({ queryKey: ["/api/healthz"] });
  };
  const { mutate: rejectArticle, isPending: isDeleting } = useRejectDigestArticle({
    mutation: {
      onSuccess: () => {
        refreshWorkflowData();
        setDeleteTarget(null);
      },
    },
  });

  const dailyBriefs = safeArticles.filter((a) => a.articleType === "daily_brief");
  const topicArticles = safeArticles.filter((a) => a.articleType === "topic_article");

  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const today = new Date().toISOString().slice(0, 10);
  const combinedIds = safeArticles.map((a) => a.id).join(",");
  const { download: downloadAll, openUrl: openAllUrl, isDownloading: isDownloadingAll } = usePdfDownload({
    url: combinedIds ? `${base}/api/digest/pdf/combined?ids=${combinedIds}` : "",
    filename: `rgi-intelligence-${today}.pdf`,
  });

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-serif tracking-tight text-foreground">Approved Archive</h1>
          <p className="text-muted-foreground mt-1 text-sm">Approved Legacy Digests and topic briefs. Approval does not indicate external publication.</p>
        </div>
        {combinedIds && (
          <div className="flex gap-2 shrink-0">
            <Button
              variant="outline"
              className="gap-2"
              onClick={downloadAll}
              disabled={isDownloadingAll}
            >
              {isDownloadingAll
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <FileDown className="h-4 w-4" />}
              {isDownloadingAll ? "Generating…" : "Download All as PDF"}
            </Button>
            <Button
              asChild
              variant="outline"
              className="gap-2"
            >
              <a href={openAllUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink className="h-4 w-4" />
                Open PDF
              </a>
            </Button>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-48 w-full" />)}
        </div>
      ) : isError ? (
        <div className="py-24 text-center text-muted-foreground space-y-3">
          <AlertCircle className="h-8 w-8 mx-auto text-destructive/60" />
          <p className="text-lg font-medium">Approved Archive failed to load</p>
          <p className="text-sm mt-1">{userSafeErrorMessage(error, "The Approved Archive could not be loaded.")}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            <RefreshCw className="h-3.5 w-3.5 mr-2" />
            Retry
          </Button>
        </div>
      ) : safeArticles.length === 0 ? (
        <div className="py-24 text-center text-muted-foreground">
          <p className="text-lg font-medium">No approved Legacy Digests yet</p>
          <p className="text-sm mt-1">Approve items from Pending Review to populate the archive.</p>
        </div>
      ) : (
        <>
          {/* Section 1: Daily Intelligence Briefs */}
          {dailyBriefs.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center gap-3">
                <Globe className="h-4 w-4 text-blue-600" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  Daily Intelligence Briefs
                </h2>
                <Badge variant="outline" className="text-xs">{dailyBriefs.length}</Badge>
              </div>
              <div className="space-y-3">
                {dailyBriefs.map((article) => (
                    <Card
                      key={article.id}
                      className="border-blue-200/60 bg-blue-500/[0.02] hover:border-blue-300 hover:shadow-md transition-all cursor-pointer"
                      data-testid={`published-card-${article.id}`}
                      onClick={(e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest("a") || target.closest("button")) return;
                        setSelectedRead(article);
                      }}
                    >
                      <CardHeader className="pb-3">
                        <div className="flex items-start justify-between gap-4">
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <ArticleTypeBadge articleType="daily_brief" />
                              {article.discipline && (
                                <Badge variant="outline" className="text-xs">{article.discipline}</Badge>
                              )}
                              <div className="ml-auto flex items-center gap-3">
                                <div className="flex flex-col items-end gap-0.5">
                                  <span className="text-[11px] text-muted-foreground">
                                    <span className="font-medium">Generated:</span> {format(safeDate(article.createdAt, new Date()), "MMM d, yyyy")} — {format(safeDate(article.createdAt, new Date()), "HH:mm")}
                                    {" "}<span className="text-muted-foreground/50">({formatDistanceToNow(safeDate(article.createdAt, new Date()), { addSuffix: true })})</span>
                                  </span>
                                  {article.publishedAt && (
                                    <span className="text-[10px] text-muted-foreground/55">
                                      <span className="font-medium">Approved:</span> {format(safeDate(article.publishedAt), "MMM d, yyyy")} — {format(safeDate(article.publishedAt), "HH:mm")}
                                    </span>
                                  )}
                                </div>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-muted-foreground/50 hover:text-destructive hover:bg-destructive/10 shrink-0"
                                  onClick={(e) => { e.stopPropagation(); setDeleteTarget(article); }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                            <CardTitle className="text-xl font-serif leading-snug">{asString(article.headline, "Untitled brief")}</CardTitle>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        {asStringArray(article.executiveSummary).length > 0 ? (
                          <ul className="space-y-1">
                            {asStringArray(article.executiveSummary).slice(0, 3).map((bullet, i) => (
                              <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                                <span className="text-primary/60 font-bold mt-0.5 shrink-0">•</span>
                                {bullet}
                              </li>
                            ))}
                            {asStringArray(article.executiveSummary).length > 3 && (
                              <li className="text-xs text-primary/60 pl-4">
                                +{asStringArray(article.executiveSummary).length - 3} more points
                              </li>
                            )}
                          </ul>
                        ) : (
                          <p className="text-sm leading-relaxed text-foreground/80 line-clamp-3">{article.body}</p>
                        )}
                        <div className="pt-1">
                          <Button
                            variant="link"
                            size="sm"
                            className="p-0 h-auto text-xs text-primary/70"
                            onClick={() => setSelectedRead(article)}
                          >
                            Read full brief
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
              </div>
            </section>
          )}

          {/* Section 2: Topic Articles */}
          {topicArticles.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center gap-3">
                <Tag className="h-4 w-4 text-emerald-600" />
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  Topic Articles
                </h2>
                <Badge variant="outline" className="text-xs">{topicArticles.length}</Badge>
              </div>
              <div className="space-y-3">
                {topicArticles.map((article) => (
                    <Card
                      key={article.id}
                      className="hover:border-primary/40 hover:shadow-md transition-all cursor-pointer"
                      data-testid={`published-card-${article.id}`}
                      onClick={(e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest("a") || target.closest("button")) return;
                        setSelectedRead(article);
                      }}
                    >
                      <CardHeader className="pb-3">
                        <div className="flex items-start justify-between gap-4">
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <ArticleTypeBadge articleType="topic_article" />
                              {article.discipline && (
                                <Badge variant="outline" className="text-xs">{article.discipline}</Badge>
                              )}
                              <div className="ml-auto flex items-center gap-3">
                                <div className="flex flex-col items-end gap-0.5">
                                  <span className="text-[11px] text-muted-foreground">
                                    <span className="font-medium">Generated:</span> {format(safeDate(article.createdAt, new Date()), "MMM d, yyyy")} — {format(safeDate(article.createdAt, new Date()), "HH:mm")}
                                    {" "}<span className="text-muted-foreground/50">({formatDistanceToNow(safeDate(article.createdAt, new Date()), { addSuffix: true })})</span>
                                  </span>
                                  {article.publishedAt && (
                                    <span className="text-[10px] text-muted-foreground/55">
                                      <span className="font-medium">Approved:</span> {format(safeDate(article.publishedAt), "MMM d, yyyy")} — {format(safeDate(article.publishedAt), "HH:mm")}
                                    </span>
                                  )}
                                </div>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-muted-foreground/50 hover:text-destructive hover:bg-destructive/10 shrink-0"
                                  onClick={(e) => { e.stopPropagation(); setDeleteTarget(article); }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            </div>
                            <CardTitle className="text-xl font-serif leading-snug">{asString(article.headline, "Untitled brief")}</CardTitle>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="space-y-3">
                        <p className="text-sm leading-relaxed text-foreground/80 line-clamp-3">{article.body}</p>
                        {asStringArray(article.topicTags).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {asStringArray(article.topicTags).slice(0, 5).map((tag) => (
                              <Badge key={tag} variant="secondary" className="text-xs font-normal">{tag}</Badge>
                            ))}
                          </div>
                        )}
                        <div className="pt-1">
                          <Button
                            variant="link"
                            size="sm"
                            className="p-0 h-auto text-xs text-primary/70"
                            onClick={() => setSelectedRead(article)}
                          >
                            Read full topic article
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
              </div>
            </section>
          )}
        </>
      )}

      <ArticleDialog
        article={selectedRead}
        open={!!selectedRead}
        onClose={() => setSelectedRead(null)}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Move to Rejected?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">"{asString(deleteTarget?.headline, "this Legacy Digest")}"</span> will be moved to the Rejected section. You can permanently delete it from there.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={isDeleting}
              onClick={() => deleteTarget && rejectArticle({ id: deleteTarget.id, data: { reason: "Rejected from Published Archive" } })}
            >
              {isDeleting ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              Move to Rejected
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
