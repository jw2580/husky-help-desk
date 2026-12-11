import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import {
  BookOpenText,
  IconContext,
  MagnifyingGlass,
  Lightning,
  CheckCircle,
  Flag,
  ShieldCheck,
  ArrowsLeftRight,
  Moon,
  Sun,
  Tray,
} from "@phosphor-icons/react";
import { DemoFixtureClient } from "../../adapters/api/demo";
import { DEFAULT_API_BASE_URL, HttpCopilotClient } from "../../adapters/api/http";
import type { CopilotApiClient } from "../../adapters/api/types";
import { readLocalStorage, writeLocalStorage } from "../../lib/utils";
import { HuskyAppIcon } from "../brand/HuskyMark";
import { CommandPalette, type PaletteCommand } from "./CommandPalette";
import { OutlookInboxView, type QueueTab } from "./OutlookInboxView";
import { PoliciesView } from "./PoliciesView";

export type ConsoleView = "inbox" | "policies" | "sandbox";

interface AppShellProps {
  clientOverride?: CopilotApiClient;
  initialView?: ConsoleView;
}

function resolveInitialApiMode(): "http" | "demo" {
  const params = new URLSearchParams(window.location.search);
  if (params.get("demo") === "1" || params.get("mode") === "demo") return "demo";
  if (params.get("mode") === "live") return "http";
  return readLocalStorage("hhd_api_mode", "demo") === "http" ? "http" : "demo";
}

function createMailSession(client: CopilotApiClient, revision: number) {
  return { client, revision, manual: new Map<string, string>(), assistant: new Map<string, string>() };
}

export function AppShell({ clientOverride, initialView }: AppShellProps = {}) {
  const [view, setView] = useState<"inbox" | "policies">(() => {
    const entry = initialView ?? new URLSearchParams(window.location.search).get("view");
    return entry === "policies" ? "policies" : "inbox";
  });
  const [queueTab, setQueueTab] = useState<QueueTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const resetMailSearch = useCallback(() => setSearchQuery(""), []);
  const [overviewRequest, setOverviewRequest] = useState(0);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (view === "policies") url.searchParams.set("view", view);
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
  }, [view]);
  const [copilotOpen, setCopilotOpen] = useState(true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [importTrigger, setImportTrigger] = useState(0);
  const [newEmailTrigger, setNewEmailTrigger] = useState(0);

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
      apiMode === "demo" ? new DemoFixtureClient(420, true) : new HttpCopilotClient(apiBaseUrl),
    [apiMode, apiBaseUrl],
  );
  const apiClient = clientOverride ?? localClient;
  const [mailSession, setMailSession] = useState(() => createMailSession(apiClient, 0));
  if (mailSession.client !== apiClient) {
    setMailSession(createMailSession(apiClient, mailSession.revision + 1));
  }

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

  const showQueue = useCallback((queue: QueueTab) => {
    setView("inbox");
    setQueueTab(queue);
    setSearchQuery("");
    setOverviewRequest((n) => n + 1);
  }, []);

  const switchView = useCallback((next: "inbox" | "policies") => {
    if (next === "inbox") {
      showQueue("all");
      return;
    }
    setView(next);
    setSearchQuery("");
    setOverviewRequest((n) => n + 1);
  }, [showQueue]);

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
        onSelect: () => showQueue("needs_action"),
      },
      {
        id: "q-refused",
        group: "Queue",
        label: "Filter: Security Refused",
        keywords: "privacy probe blocked",
        onSelect: () => showQueue("refused"),
      },
      {
        id: "q-answered",
        group: "Queue",
        label: "Filter: Draft ready",
        keywords: "answered policy",
        onSelect: () => showQueue("answered"),
      },
      {
        id: "q-cross",
        group: "Queue",
        label: "Filter: Cross-Office",
        keywords: "secondary offices iss registrar",
        onSelect: () => showQueue("cross_office"),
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
    [copilotOpen, theme, apiMode, clientOverride, toggleTheme, showQueue, switchView],
  );

  const searchPlaceholder = view === "inbox" ? "Search mail" : "Search official policies";

  const queues = [
    { id: "needs_action", label: "Needs action", Icon: Flag },
    { id: "answered", label: "Draft ready", Icon: CheckCircle },
    { id: "refused", label: "Security refused", Icon: ShieldCheck },
    { id: "cross_office", label: "Cross-office", Icon: ArrowsLeftRight },
  ] as const;

  const search = (
    <div className="studio-search">
      <MagnifyingGlass aria-hidden="true" size={17} />
      <input type="search" aria-label="Search workspace" value={searchQuery}
        onChange={(event) => setSearchQuery(event.target.value)} placeholder={searchPlaceholder} />
    </div>
  );

  return (
    <IconContext.Provider value={{ weight: "regular", size: 20 }}>
      <MotionConfig reducedMotion="user">
        <div className="studio-shell">
          <aside className="studio-sidebar">
            <div className="studio-brand">
              <HuskyAppIcon className="studio-brand-icon" />
              <span className="max-[380px]:sr-only">Husky Mail</span>
            </div>
            <nav aria-label="Primary navigation" className="studio-nav">
              <button type="button" aria-label="Mail"
                aria-current={view === "inbox" && queueTab === "all" ? "page" : undefined}
                onClick={() => switchView("inbox")}>
                <Tray size={17} aria-hidden="true" /><span>Mail</span>
              </button>
              <button type="button" aria-label="Policies"
                aria-current={view === "policies" ? "page" : undefined}
                onClick={() => switchView("policies")}>
                <BookOpenText size={17} aria-hidden="true" /><span>Policies</span>
              </button>
            </nav>
            <div className="studio-queues">
              <h2 id="studio-queues-title">Queues</h2>
              <nav aria-labelledby="studio-queues-title">
                {queues.map(({ id, label, Icon }) => (
                  <button key={id} type="button"
                    aria-current={view === "inbox" && queueTab === id ? "page" : undefined}
                    onClick={() => showQueue(id)}>
                    <Icon size={16} aria-hidden="true" /><span>{label}</span>
                  </button>
                ))}
              </nav>
            </div>
            <div className="studio-utilities">
              <button type="button" className="studio-theme" title="Workspace commands"
                aria-label="Open command palette" aria-haspopup="dialog" onClick={() => setPaletteOpen(true)}>
                <Lightning size={17} aria-hidden="true" /><span>Commands</span>
              </button>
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
                        className="studio-connection apple-glass-popover absolute bottom-10 left-0 z-40 w-64 rounded-[12px] p-3.5"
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
                  className="studio-theme"
                  title={`Switch to ${theme === "light" ? "dark" : "light"} theme`}
                >
                  {theme === "light" ? <Moon size={17} /> : <Sun size={17} />}
                  <span>{theme === "light" ? "Dark mode" : "Light mode"}</span>
                </button>
              </div>
          </aside>

          <main className="studio-main">
              {view === "inbox" && (
                <OutlookInboxView
                  key={mailSession.revision}
                  drafts={mailSession}
                  onResetSearch={resetMailSearch}
                  apiClient={apiClient}
                  theme={theme}
                  onToggleTheme={toggleTheme}
                  searchQuery={searchQuery}
                  workspaceSearch={search}
                  overviewRequest={overviewRequest}
                  queueTab={queueTab}
                  onChangeQueueTab={setQueueTab}
                  copilotOpen={copilotOpen}
                  onToggleCopilot={() => setCopilotOpen((o) => !o)}
                  importTrigger={importTrigger}
                  newEmailTrigger={newEmailTrigger}
                  shortcutsDisabled={paletteOpen}
                />
              )}
              {view === "policies" && (
                <PoliciesView
                  workspaceSearch={search}
                  overviewRequest={overviewRequest}
                  apiClient={apiClient}
                  searchQuery={searchQuery}
                />
              )}
          </main>

          <CommandPalette open={paletteOpen} commands={commands} onClose={closePalette} />
        </div>
      </MotionConfig>
    </IconContext.Provider>
  );
}
