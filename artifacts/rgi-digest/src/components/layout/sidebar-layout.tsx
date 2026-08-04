import { useEffect, useState, type ComponentType } from "react";
import { Link, useLocation } from "wouter";
import {
  Archive,
  ChevronDown,
  Clock,
  Database,
  GraduationCap,
  House,
  LayoutDashboard,
  Lightbulb,
  Menu,
  Rss,
  Settings as SettingsIcon,
  Tag,
  Wand2,
  XCircle,
} from "lucide-react";
import { useListDigestArticles } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { GenerateModal } from "@/components/generate-modal";
import { SourceOperationsProvider } from "@/components/source-operations-panel";
import { asArray } from "@/lib/arrays";

const NAVY = "#0B1F3B";
const GOLD = "#C9A227";

type NavigationItem = {
  path: string;
  label: string;
  icon: ComponentType<{ className?: string; style?: React.CSSProperties }>;
  aliases?: string[];
  badge?: boolean;
};

const PRIMARY_ITEMS: NavigationItem[] = [
  { path: "/", label: "Overview", icon: House },
  { path: "/opportunities", label: "Opportunities", icon: Lightbulb },
  { path: "/professors", label: "Professor Library", icon: GraduationCap },
  { path: "/sources", label: "Sources", icon: Database },
];

const SETTINGS_ITEM: NavigationItem = {
  path: "/settings",
  label: "Settings",
  icon: SettingsIcon,
};

const LEGACY_ITEMS: NavigationItem[] = [
  {
    path: "/legacy/dashboard",
    label: "Live News Dashboard",
    icon: LayoutDashboard,
  },
  {
    path: "/feed",
    label: "Intelligence Feed",
    icon: Rss,
    aliases: ["/articles"],
  },
  { path: "/topics", label: "Topic Explorer", icon: Tag },
  { path: "/review", label: "Pending Review", icon: Clock, badge: true },
  { path: "/published", label: "Approved Archive", icon: Archive },
  { path: "/rejected", label: "Rejected", icon: XCircle },
];

function pathMatches(location: string, base: string): boolean {
  if (base === "/") return location === "/";
  return location === base || location.startsWith(`${base}/`);
}

function itemIsActive(location: string, item: NavigationItem): boolean {
  return [item.path, ...(item.aliases ?? [])].some((path) =>
    pathMatches(location, path),
  );
}

function testId(label: string): string {
  return `nav-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
}

type NavigationLinkProps = {
  item: NavigationItem;
  location: string;
  pendingCount: number;
  onClose?: () => void;
};

function NavigationLink({
  item,
  location,
  pendingCount,
  onClose,
}: NavigationLinkProps) {
  const active = itemIsActive(location, item);
  const Icon = item.icon;
  return (
    <Link
      href={item.path}
      onClick={onClose}
      aria-current={active ? "page" : undefined}
      data-testid={testId(item.label)}
      className={`mb-0.5 flex min-w-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active
          ? "text-foreground"
          : "text-gray-500 hover:bg-gray-100 hover:text-gray-800"
      }`}
      style={active ? { backgroundColor: `${NAVY}0D`, color: NAVY } : {}}
    >
      <Icon
        className="h-4 w-4 shrink-0"
        style={{ color: active ? NAVY : "#9CA3AF" }}
      />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {item.badge && pendingCount > 0 ? (
        <span
          className="min-w-[18px] rounded-full px-1.5 py-0.5 text-center text-[10px] font-bold leading-none"
          style={{ backgroundColor: GOLD, color: NAVY }}
        >
          {pendingCount}
        </span>
      ) : null}
    </Link>
  );
}

type SidebarNavProps = {
  instance: "desktop" | "mobile";
  location: string;
  pendingCount: number;
  legacyOpen: boolean;
  onLegacyOpenChange: (open: boolean) => void;
  onGenerateBrief: () => void;
  onClose?: () => void;
};

function SidebarNav({
  instance,
  location,
  pendingCount,
  legacyOpen,
  onLegacyOpenChange,
  onGenerateBrief,
  onClose,
}: SidebarNavProps) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="p-3">
        <Button
          asChild
          className="w-full shadow-sm"
          style={{ backgroundColor: NAVY, color: "white" }}
        >
          <Link
            href="/opportunities"
            onClick={onClose}
            data-testid={`review-opportunities-${instance}`}
          >
            <Lightbulb className="mr-2 h-4 w-4" />
            Review opportunities
          </Link>
        </Button>
      </div>

      <nav
        aria-label="Primary navigation"
        data-testid={`primary-navigation-${instance}`}
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pb-3"
      >
        <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.12em] text-gray-400">
          Professor Insight Engine
        </p>
        {PRIMARY_ITEMS.map((item) => (
          <NavigationLink
            key={item.path}
            item={item}
            location={location}
            pendingCount={pendingCount}
            onClose={onClose}
          />
        ))}

        <Collapsible
          open={legacyOpen}
          onOpenChange={onLegacyOpenChange}
          className="mt-3 border-t border-gray-100 pt-2"
        >
          <CollapsibleTrigger asChild>
            <button
              type="button"
              aria-controls={`legacy-newsletter-${instance}`}
              data-testid={`legacy-newsletter-toggle-${instance}`}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
            >
              <span className="flex-1">Legacy Newsletter</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  legacyOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent
            id={`legacy-newsletter-${instance}`}
            data-testid={`legacy-newsletter-navigation-${instance}`}
            className="mt-1 border-l border-gray-200 pl-1"
          >
            {LEGACY_ITEMS.slice(0, 3).map((item) => (
              <NavigationLink
                key={item.path}
                item={item}
                location={location}
                pendingCount={pendingCount}
                onClose={onClose}
              />
            ))}
            <button
              type="button"
              onClick={() => {
                onGenerateBrief();
                onClose?.();
              }}
              className="mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
              data-testid={`nav-generate-brief-${instance}`}
            >
              <Wand2 className="h-4 w-4 shrink-0 text-gray-400" />
              <span>Generate Brief</span>
            </button>
            {LEGACY_ITEMS.slice(3).map((item) => (
              <NavigationLink
                key={item.path}
                item={item}
                location={location}
                pendingCount={pendingCount}
                onClose={onClose}
              />
            ))}
          </CollapsibleContent>
        </Collapsible>

        <div className="mt-auto border-t border-gray-100 pt-3">
          <NavigationLink
            item={SETTINGS_ITEM}
            location={location}
            pendingCount={pendingCount}
            onClose={onClose}
          />
        </div>
      </nav>
    </div>
  );
}

export function SidebarLayout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const legacyRouteActive = LEGACY_ITEMS.some((item) =>
    itemIsActive(location, item),
  );
  const [legacyManuallyOpen, setLegacyManuallyOpen] =
    useState(legacyRouteActive);
  const { data: pendingArticles = [] } = useListDigestArticles({
    status: "pending_review",
  });
  const pendingCount = asArray<{ id: number }>(pendingArticles).length;
  const legacyOpen = legacyRouteActive || legacyManuallyOpen;

  useEffect(() => {
    setLegacyManuallyOpen(legacyRouteActive);
  }, [legacyRouteActive, location]);

  return (
    <SourceOperationsProvider>
      <div className="min-h-[100dvh] bg-gray-50">
        <GenerateModal open={generateOpen} onOpenChange={setGenerateOpen} />

        <header className="fixed inset-x-0 top-0 z-50 flex h-14 items-center border-b border-gray-200 bg-white">
          <Link
            href="/"
            aria-label="RGI Professor Insight Engine Overview"
            className="flex h-14 min-w-0 flex-1 items-center gap-2.5 px-4 transition-colors hover:bg-gray-50 md:w-56 md:flex-none md:border-r md:border-gray-200"
          >
            <img
              src="/rgi-logo-mark.png"
              alt="RGI"
              className="h-8 w-8 shrink-0 object-contain"
              style={{
                filter:
                  "brightness(0) saturate(100%) invert(11%) sepia(46%) saturate(900%) hue-rotate(183deg) brightness(97%) contrast(105%)",
              }}
            />
            <div className="min-w-0">
              <p
                className="truncate text-[12px] font-bold leading-snug"
                style={{ color: NAVY }}
              >
                Rick Goings Institute
              </p>
              <p
                className="truncate whitespace-nowrap text-[9px] font-semibold uppercase leading-tight tracking-[0.08em]"
                style={{ color: GOLD }}
              >
                Professor Insight Engine
              </p>
            </div>
          </Link>

          <div className="flex items-center px-3 md:hidden">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Open navigation"
                  data-testid="btn-mobile-menu"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="w-[min(20rem,88vw)] overflow-hidden border-r border-gray-100 bg-white p-0"
                data-testid="mobile-navigation-drawer"
              >
                <SheetTitle className="sr-only">RGI navigation</SheetTitle>
                <SheetDescription className="sr-only">
                  Choose a destination to navigate the Professor Insight Engine.
                </SheetDescription>
                <div className="flex h-14 items-center gap-2.5 border-b border-gray-200 px-4 pr-12">
                  <img
                    src="/rgi-logo-mark.png"
                    alt="RGI"
                    className="h-8 w-8 shrink-0 object-contain"
                    style={{
                      filter:
                        "brightness(0) saturate(100%) invert(11%) sepia(46%) saturate(900%) hue-rotate(183deg) brightness(97%) contrast(105%)",
                    }}
                  />
                  <div className="min-w-0">
                    <p
                      className="truncate text-[12px] font-bold leading-snug"
                      style={{ color: NAVY }}
                    >
                      Rick Goings Institute
                    </p>
                    <p
                      className="truncate text-[9px] font-semibold uppercase leading-tight tracking-[0.08em]"
                      style={{ color: GOLD }}
                    >
                      Professor Insight Engine
                    </p>
                  </div>
                </div>
                <div className="h-[calc(100dvh-3.5rem)]">
                  <SidebarNav
                    instance="mobile"
                    location={location}
                    pendingCount={pendingCount}
                    legacyOpen={legacyOpen}
                    onLegacyOpenChange={setLegacyManuallyOpen}
                    onGenerateBrief={() => setGenerateOpen(true)}
                    onClose={() => setMobileOpen(false)}
                  />
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </header>

        <div className="flex min-h-[100dvh] pt-14">
          <aside className="fixed bottom-0 left-0 top-14 hidden w-56 flex-col overflow-hidden border-r border-gray-200 bg-white md:flex">
            <SidebarNav
              instance="desktop"
              location={location}
              pendingCount={pendingCount}
              legacyOpen={legacyOpen}
              onLegacyOpenChange={setLegacyManuallyOpen}
              onGenerateBrief={() => setGenerateOpen(true)}
            />
          </aside>

          <main className="min-h-full min-w-0 flex-1 md:ml-56">
            <div className="mx-auto max-w-[1400px] p-4 sm:p-6 md:p-8">
              {children}
            </div>
          </main>
        </div>
      </div>
    </SourceOperationsProvider>
  );
}
