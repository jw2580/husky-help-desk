import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import {
  BookOpenText,
  Files,
  IconContext,
  MagnifyingGlass,
  Moon,
  Sun,
  Tray,
} from "@phosphor-icons/react";
import { DemoFixtureClient } from "../../adapters/api/demo";
import { DEFAULT_API_BASE_URL, HttpCopilotClient } from "../../adapters/api/http";
import type { CopilotApiClient } from "../../adapters/api/types";
import { readLocalStorage, writeLocalStorage } from "../../lib/utils";
import {
  OFFICE_LABELS,
  effectiveOffice,
  type EmailRecord,
  type PolicyGapCluster,
  type PolicyRecord,
} from "../../types/domain";
import { HuskyBgSketch } from "../brand/HuskyIllustrations";
import { HuskyAppIcon } from "../brand/HuskyMark";
import { CommandPalette, type PaletteCommand } from "./CommandPalette";
import { GapsReplayView } from "./GapsReplayView";
import { OutlookInboxView, type QueueTab } from "./OutlookInboxView";
import { PoliciesView } from "./PoliciesView";

export type ConsoleView = "inbox" | "gaps" | "policies" | "sandbox";

interface AppShellProps {
  clientOverride?: CopilotApiClient;
  initialView?: ConsoleView;
}

function normalizeView(view?: ConsoleView): "inbox" | "gaps" | "policies" {
  if (view === "gaps") return "gaps";
  if (view === "policies") return "policies";
  return "inbox";
}

function resolveInitialView(override?: ConsoleView): "inbox" | "gaps" | "policies" {
  if (override) return normalizeView(override);
  const param = new URLSearchParams(window.location.search).get("view");
  if (param === "gaps") return "gaps";
  if (param === "policies") return "policies";
  return "inbox";
}

function resolveInitialApiMode(): "http" | "demo" {
  const params = new URLSearchParams(window.location.search);
  if (params.get("demo") === "1" || params.get("mode") === "demo") return "demo";
  if (params.get("mode") === "live") return "http";
  return readLocalStorage("hhd_api_mode", "demo") === "http" ? "http" : "demo";
}

function titleCase(text: string): string {
  return text
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

export function AppShell({ clientOverride, initialView }: AppShellProps = {}) {
  const [view, setView] = useState<"inbox" | "gaps" | "policies">(() =>
    resolveInitialView(initialView),
  );
  const [queueTab, setQueueTab] = useState<QueueTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [copilotOpen, setCopilotOpen] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [importTrigger, setImportTrigger] = useState(0);
  const [newEmailTrigger, setNewEmailTrigger] = useState(0);

  const [replaySeed, setReplaySeed] = useState<{
    policy: PolicyRecord;
    recordIds?: number[];
    seq: number;
  } | null>(null);

  const [theme, setTheme] = useState<"light" | "dark">(() =>
    readLocalStorage("hhd_theme", "light") === "dark" ? "dark" : "light",
  );
  const [apiMode, setApiMode] = useState<"http" | "demo">(() =>
    clientOverride ? clientOverride.mode : resolveInitialApiMode(),
  );
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() =>
    readLocalStorage("hhd_api_url", DEFAULT_API_BASE_URL),
  );

  const modePopoverRef = useRef<HTMLDivElement | null>(null);

  const localClient = useMemo(
    () =>
      apiMode === "demo" ? new DemoFixtureClient(420) : new HttpCopilotClient(apiBaseUrl),
    [apiMode, apiBaseUrl],
  );
  const apiClient = clientOverride ?? localClient;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    writeLocalStorage("hhd_theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!clientOverride) writeLocalStorage("hhd_api_mode", apiMode);
  }, [apiMode, clientOverride]);

  useEffect(() => {
    writeLocalStorage("hhd_api_url", apiBaseUrl);
  }, [apiBaseUrl]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (modePopoverRef.current && !modePopoverRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [modeMenuOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const closePalette = useCallback(() => setPaletteOpen(false), []);
  const toggleTheme = useCallback(
    () => setTheme((t) => (t === "light" ? "dark" : "light")),
    [],
  );

  const switchView = (next: "inbox" | "gaps" | "policies") => {
    setView(next);
    setSearchQuery("");
  };

  const openReplayWithPolicy = useCallback((policy: PolicyRecord, recordIds?: number[]) => {
    setReplaySeed((prev) => ({ policy, recordIds, seq: (prev?.seq ?? 0) + 1 }));
    setView("gaps");
    setSearchQuery("");
  }, []);

  const handleOpenGapReplay = useCallback(
    (cluster: PolicyGapCluster) => {
      const clean = cluster.topic.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
      openReplayWithPolicy(
        {
          id: `${cluster.office}_${clean || "policy"}`,
          office: cluster.office,
          title: `${OFFICE_LABELS[cluster.office]} — ${titleCase(cluster.topic)} guidance`,
          url: "https://www.washington.edu/",
          text: `Official UW ${OFFICE_LABELS[cluster.office]} policy regarding ${cluster.topic}. `,
        },
        cluster.record_ids,
      );
    },
    [openReplayWithPolicy],
  );

  const handleDraftPolicyForRecord = useCallback(
    (record: EmailRecord) => {
      const office = effectiveOffice(record);
      const slug = record.subject
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_|_$/g, "")
        .slice(0, 28);
      openReplayWithPolicy(
        {
          id: `${office}_${slug || "policy"}`,
          office,
          title: record.subject,
          url: "https://www.washington.edu/",
          text: "",
        },
        [record.id],
      );
    },
    [openReplayWithPolicy],
  );

  const commands = useMemo<PaletteCommand[]>(
    () => [
      {
        id: "nav-inbox",
        group: "Navigate",
        label: "Go to Outlook Mail",
        keywords: "inbox queue email triage",
        onSelect: () => switchView("inbox"),
      },
      {
        id: "nav-gaps",
        group: "Navigate",
        label: "Go to Policy Impact & Gaps",
        keywords: "flywheel shadow replay kpi lift",
        onSelect: () => switchView("gaps"),
      },
      {
        id: "nav-policies",
        group: "Navigate",
        label: "Go to Policies Catalog",
        keywords: "knowledge base official sources",
        onSelect: () => switchView("policies"),
      },
      {
        id: "q-human",
        group: "Queue",
        label: "Filter: Needs Action",
        keywords: "human escalations",
        onSelect: () => {
          setQueueTab("needs_action");
          setView("inbox");
        },
      },
      {
        id: "q-refused",
        group: "Queue",
        label: "Filter: Security Refused",
        keywords: "privacy probe blocked",
        onSelect: () => {
          setQueueTab("refused");
          setView("inbox");
        },
      },
      {
        id: "q-answered",
        group: "Queue",
        label: "Filter: Auto-Handled",
        keywords: "answered policy",
        onSelect: () => {
          setQueueTab("answered");
          setView("inbox");
        },
      },
      {
        id: "q-cross",
        group: "Queue",
        label: "Filter: Cross-Office",
        keywords: "secondary offices iss registrar",
        onSelect: () => {
          setQueueTab("cross_office");
          setView("inbox");
        },
      },
      {
        id: "act-new",
        group: "Action",
        label: "Simulate incoming student email",
        keywords: "new mail test redaction",
        onSelect: () => {
          setView("inbox");
          setNewEmailTrigger((n) => n + 1);
        },
      },
      {
        id: "act-import",
        group: "Action",
        label: "Import batch JSON emails",
        keywords: "upload testing.json",
        onSelect: () => {
          setView("inbox");
          setImportTrigger((n) => n + 1);
        },
      },
      {
        id: "act-copilot",
        group: "Action",
        label: copilotOpen ? "Hide Assistant panel" : "Show Assistant panel",
        keywords: "side panel dock",
        onSelect: () => {
          setView("inbox");
          setCopilotOpen((o) => !o);
        },
      },
      {
        id: "act-theme",
        group: "Settings",
        label: `Switch to ${theme === "light" ? "dark" : "light"} theme`,
        keywords: "appearance color mode",
        onSelect: toggleTheme,
      },
      ...(!clientOverride
        ? [
            {
              id: "act-mode",
              group: "Settings",
              label: `Switch backend to ${apiMode === "demo" ? "Live FastAPI" : "Offline Demo"}`,
              keywords: "api local server",
              onSelect: () => setApiMode((m) => (m === "demo" ? "http" : "demo")),
            },
          ]
        : []),
    ],
    [copilotOpen, theme, apiMode, clientOverride, toggleTheme],
  );

  const searchPlaceholder =
    view === "inbox"
      ? "Search mail"
      : view === "gaps"
        ? "Filter policy gaps"
        : "Search official policies";

  const navItems: Array<{
    id: "inbox" | "gaps" | "policies";
    label: string;
    renderIcon: () => React.ReactNode;
  }> = [
    {
      id: "inbox",
      label: "Mail",
      renderIcon: () => <Tray weight="duotone" className="h-[18px] w-[18px] shrink-0" />,
    },
    {
      id: "gaps",
      label: "Policy Impact",
      renderIcon: () => <Files weight="duotone" className="h-[18px] w-[18px] shrink-0" />,
    },
    {
      id: "policies",
      label: "Policies",
      renderIcon: () => <BookOpenText weight="duotone" className="h-[18px] w-[18px] shrink-0" />,
    },
  ];

  return (
    <IconContext.Provider value={{ weight: "duotone", size: 20 }}>
      <MotionConfig reducedMotion="user">
        {/* Warm Archival Desk Canvas with Gray-Purple Husky Sketch Backdrop */}
        <div
          className="relative flex h-screen w-full flex-col overflow-hidden p-1.5 sm:p-2.5 lg:p-3.5"
          style={{ background: "var(--canvas-backdrop)", color: "var(--ink-primary)" }}
        >
          <HuskyBgSketch theme={theme} />

          {/* Unified Connected Application Frame (Missive + shadcn Mail discipline) */}
          <div
            className="relative z-10 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[12px] border sm:rounded-[14px]"
            style={{
              background: "var(--shell-surface)",
              borderColor: "var(--divider)",
              boxShadow: "var(--shadow-island)",
            }}
          >
            {/* Unified 52px Application Chrome Bar */}
            <header
              className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 lg:h-[52px] lg:flex-nowrap lg:gap-3.5 lg:px-4 lg:py-0"
              style={{
                background: "var(--pane-sidebar)",
                borderColor: "var(--divider)",
              }}
            >
              {/* Brand Mark (Order 1) */}
              <div className="order-1 flex shrink-0 items-center gap-2.5">
                <HuskyAppIcon className="h-8 w-8" />
                <div>
                  <div
                    className="font-display text-[14px] font-bold leading-tight"
                    style={{ color: "var(--ink-primary)" }}
                  >
                    Husky Mail
                  </div>
                  <div
                    className="hidden text-[10.5px] font-medium leading-tight sm:block"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    UW Policy Copilot
                  </div>
                </div>
              </div>

              {/* Navigation & Search (Order 2 on lg+, wraps cleanly on narrow screens) */}
              <div className="order-3 flex w-full min-w-0 flex-wrap items-center gap-2 lg:order-2 lg:flex-1 lg:flex-nowrap lg:justify-between lg:gap-3">
                <nav
                  aria-label="Primary navigation"
                  className="apple-recessed-well inline-flex max-w-full items-center overflow-x-auto rounded-[9px] p-[2.5px]"
                >
                  {navItems.map((item) => {
                    const active = view === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={item.label}
                        aria-current={active ? "page" : undefined}
                        onClick={() => switchView(item.id)}
                        className="inline-flex h-[28px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[7px] px-2.5 text-[12px] transition-colors sm:px-3 sm:text-[12.5px]"
                        style={{
                          background: active ? "var(--bg-selected)" : undefined,
                          color: active ? "var(--uw-purple)" : "var(--ink-secondary)",
                          fontWeight: active ? 600 : 500,
                          boxShadow: active ? "var(--shadow-segmented-pill)" : "none",
                        }}
                      >
                        {item.renderIcon()}
                        <span className="whitespace-nowrap">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>

                <div className="apple-recessed-well apple-intel-focus flex h-[32px] w-full min-w-0 basis-full items-center gap-2 rounded-[8px] px-3 text-[13px] sm:w-auto sm:basis-0 sm:flex-1 lg:max-w-[340px]">
                  <MagnifyingGlass
                    weight="duotone"
                    className="h-4 w-4 shrink-0"
                    style={{ color: "var(--ink-muted)" }}
                  />
                  <input
                    type="search"
                    aria-label="Search workspace"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={searchPlaceholder}
                    className="w-full min-w-0 border-0 bg-transparent text-[13px] outline-none placeholder:opacity-65"
                    style={{ color: "var(--ink-primary)" }}
                  />
                  <button
                    type="button"
                    onClick={() => setPaletteOpen(true)}
                    aria-label="Open command palette"
                    className="font-mono-meta hidden shrink-0 cursor-pointer rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium sm:inline-flex"
                    style={{
                      background: "var(--bg-surface)",
                      color: "var(--ink-muted)",
                      boxShadow: "var(--shadow-control)",
                    }}
                    title="Command palette (⌘K / Ctrl+K)"
                  >
                    ⌘K
                  </button>
                </div>
              </div>

              {/* Utilities (Order 2 on mobile, Order 3 on lg+) */}
              <div className="order-2 flex shrink-0 items-center gap-1.5 lg:order-3 lg:gap-2">
                {!clientOverride && (
                  <div ref={modePopoverRef} className="relative">
                    <button
                      type="button"
                      onClick={() => setModeMenuOpen((o) => !o)}
                      aria-expanded={modeMenuOpen}
                      aria-label="API connection mode"
                      className="apple-btn-secondary font-mono-meta inline-flex h-[32px] cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[11px] font-medium sm:px-3"
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          background: apiMode === "demo" ? "var(--uw-gold)" : "var(--answered-ink)",
                        }}
                      />
                      {apiMode === "demo" ? "Demo" : "Live"}
                    </button>

                    {modeMenuOpen && (
                      <div
                        role="dialog"
                        aria-label="Connection settings"
                        className="apple-glass-popover absolute top-10 right-0 z-40 w-64 rounded-[12px] p-3.5"
                        style={{ color: "var(--ink-primary)" }}
                      >
                        <div className="font-display mb-2.5 text-[12.5px] font-semibold">
                          Backend connection
                        </div>
                        <div className="apple-recessed-well grid grid-cols-2 rounded-[9px] p-[3px] text-[12px] font-medium">
                          <button
                            type="button"
                            onClick={() => setApiMode("demo")}
                            className="cursor-pointer rounded-[6.5px] py-1 transition-all"
                            style={{
                              background: apiMode === "demo" ? "var(--bg-selected)" : undefined,
                              color: apiMode === "demo" ? "var(--uw-purple)" : "var(--ink-muted)",
                              boxShadow: apiMode === "demo" ? "var(--shadow-segmented-pill)" : "none",
                            }}
                          >
                            Demo data
                          </button>
                          <button
                            type="button"
                            onClick={() => setApiMode("http")}
                            className="cursor-pointer rounded-[6.5px] py-1 transition-all"
                            style={{
                              background: apiMode === "http" ? "var(--bg-selected)" : undefined,
                              color: apiMode === "http" ? "var(--uw-purple)" : "var(--ink-muted)",
                              boxShadow: apiMode === "http" ? "var(--shadow-segmented-pill)" : "none",
                            }}
                          >
                            Live FastAPI
                          </button>
                        </div>
                        {apiMode === "http" && (
                          <label
                            className="mt-3 flex flex-col gap-1 text-[11px] font-medium"
                            style={{ color: "var(--ink-muted)" }}
                          >
                            API base URL
                            <input
                              type="url"
                              value={apiBaseUrl}
                              onChange={(e) => setApiBaseUrl(e.target.value)}
                              className="font-mono-meta apple-recessed-well h-8 rounded-[8px] px-2.5 text-[11px] outline-none"
                              style={{ color: "var(--ink-primary)" }}
                            />
                          </label>
                        )}
                        <p
                          className="mt-2.5 mb-0 text-[11px] leading-snug"
                          style={{ color: "var(--ink-muted)" }}
                        >
                          {apiMode === "demo"
                            ? "Offline demo mode — sample UW fixtures run in browser memory; connect local FastAPI for live Ollama evaluation."
                            : "Personal details are redacted locally before any downstream policy lookup."}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  aria-label={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
                  onClick={toggleTheme}
                  className="apple-btn-secondary inline-flex h-[32px] w-[32px] cursor-pointer items-center justify-center rounded-[8px]"
                  title={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
                >
                  {theme === "light" ? (
                    <Moon weight="duotone" className="h-[18px] w-[18px]" />
                  ) : (
                    <Sun weight="duotone" className="h-[18px] w-[18px]" />
                  )}
                </button>
              </div>
            </header>

            {/* Flush Connected Multi-Pane Body */}
            <main className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
              {view === "inbox" && (
                <OutlookInboxView
                  apiClient={apiClient}
                  theme={theme}
                  onToggleTheme={toggleTheme}
                  searchQuery={searchQuery}
                  queueTab={queueTab}
                  onChangeQueueTab={setQueueTab}
                  copilotOpen={copilotOpen}
                  onToggleCopilot={() => setCopilotOpen((o) => !o)}
                  importTrigger={importTrigger}
                  newEmailTrigger={newEmailTrigger}
                  shortcutsDisabled={paletteOpen}
                  onOpenGapReplay={handleOpenGapReplay}
                  onDraftPolicyForRecord={handleDraftPolicyForRecord}
                />
              )}
              {view === "gaps" && (
                <GapsReplayView
                  apiClient={apiClient}
                  searchQuery={searchQuery}
                  draftSeed={replaySeed}
                />
              )}
              {view === "policies" && (
                <PoliciesView
                  apiClient={apiClient}
                  searchQuery={searchQuery}
                  onTestInReplay={(policy) => openReplayWithPolicy(policy)}
                />
              )}
            </main>
          </div>

          <CommandPalette open={paletteOpen} commands={commands} onClose={closePalette} />
        </div>
      </MotionConfig>
    </IconContext.Provider>
  );
}
