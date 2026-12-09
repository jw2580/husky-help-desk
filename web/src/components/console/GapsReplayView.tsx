import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowRight,
  ArrowsClockwise,
  CaretDown,
  CheckCircle,
  CircleNotch,
  EnvelopeSimple,
  Files,
  WarningOctagon,
} from "@phosphor-icons/react";
import type { CopilotApiClient } from "../../adapters/api/types";
import { isAbortError, safeExternalUrl } from "../../lib/utils";
import {
  OFFICE_LABELS,
  type Office,
  type PolicyGapCluster,
  type PolicyGapsResponse,
  type PolicyRecord,
  type ShadowReplayResponse,
} from "../../types/domain";
import { HuskyScenePolicyDiff } from "../brand/HuskyIllustrations";
import {
  OfficeGlyph,
  PolicyDiffGlyph,
  PolicyIndexGlyph,
} from "../copilot/AssistantIcons";

interface GapsReplayViewProps {
  apiClient: CopilotApiClient;
  searchQuery?: string;
  draftSeed?: { policy: PolicyRecord; recordIds?: number[]; seq: number } | null;
  onPolicyPublished?: (policy: PolicyRecord) => void;
}

const OFFICES = Object.keys(OFFICE_LABELS) as Office[];
type ReplayScope = "human" | "all" | "cluster";
type MobilePane = "gaps" | "studio";

const DEFAULT_DRAFT: PolicyRecord = {
  id: "",
  office: "it",
  title: "",
  url: "https://www.washington.edu/",
  text: "",
};

function pct(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

function slugifyTopic(office: Office, topic: string): string {
  const clean = topic.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return `${office}_${clean || "policy"}`;
}

function titleCase(text: string): string {
  return text
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

export function GapsReplayView({
  apiClient,
  searchQuery = "",
  draftSeed,
  onPolicyPublished,
}: GapsReplayViewProps) {
  const [gapsData, setGapsData] = useState<PolicyGapsResponse | null>(null);
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mobilePane, setMobilePane] = useState<MobilePane>("studio");

  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);
  const [clusterRecordIds, setClusterRecordIds] = useState<number[]>([]);
  const [draft, setDraft] = useState<PolicyRecord>(DEFAULT_DRAFT);
  const [scope, setScope] = useState<ReplayScope>("human");
  const [maxEmails, setMaxEmails] = useState(20);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [replaying, setReplaying] = useState(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [report, setReport] = useState<ShadowReplayResponse | null>(null);
  const [changedOnly, setChangedOnly] = useState(true);
  const [expandedRowId, setExpandedRowId] = useState<number | null>(null);

  const [publishing, setPublishing] = useState(false);
  const [publishNotice, setPublishNotice] = useState<string | null>(null);

  const replayAbortRef = useRef<AbortController | null>(null);

  const loadInsights = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      try {
        const [gaps, policyList] = await Promise.all([
          apiClient.getPolicyGaps(signal),
          apiClient.listPolicies(signal),
        ]);
        if (signal?.aborted) return;
        setGapsData(gaps);
        setPolicies(policyList);
      } catch (err) {
        if (isAbortError(err)) return;
        setLoadError(err instanceof Error ? err.message : "Failed to load Policy Gap insights.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [apiClient],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadInsights(controller.signal);
    return () => {
      controller.abort();
      replayAbortRef.current?.abort();
    };
  }, [loadInsights]);

  useEffect(() => {
    if (!draftSeed) return;
    setDraft({ ...draftSeed.policy });
    setReport(null);
    setReplayError(null);
    setPublishNotice(null);
    setMobilePane("studio");
    if (draftSeed.recordIds && draftSeed.recordIds.length > 0) {
      setClusterRecordIds(draftSeed.recordIds);
      setScope("cluster");
    } else {
      setClusterRecordIds([]);
      setScope("all");
    }
    setSelectedClusterId(null);
  }, [draftSeed]);

  const existingIds = useMemo(() => new Set(policies.map((p) => p.id)), [policies]);
  const isUpdatingExisting = existingIds.has(draft.id.trim());

  const selectCluster = (cluster: PolicyGapCluster) => {
    setSelectedClusterId(cluster.cluster_id);
    setClusterRecordIds(cluster.record_ids);
    setScope("human");
    setReport(null);
    setReplayError(null);
    setPublishNotice(null);
    setMobilePane("studio");
    const topicTitle = titleCase(cluster.topic);
    setDraft({
      id: slugifyTopic(cluster.office, cluster.topic),
      office: cluster.office,
      title: `${OFFICE_LABELS[cluster.office]} — ${topicTitle} guidance`,
      url: "https://www.washington.edu/",
      text: `Official UW ${OFFICE_LABELS[cluster.office]} policy regarding ${cluster.topic}. `,
    });
  };

  const validateDraft = (): string | null => {
    if (!draft.id.trim() || !draft.title.trim() || !draft.text.trim()) {
      return "Policy ID, title, and policy text are required.";
    }
    if (!safeExternalUrl(draft.url)) {
      return "Official URL must start with https:// or http://.";
    }
    return null;
  };

  const handleRunReplay = async () => {
    const errMsg = validateDraft();
    if (errMsg) {
      setReplayError(errMsg);
      return;
    }
    replayAbortRef.current?.abort();
    const controller = new AbortController();
    replayAbortRef.current = controller;

    setReplaying(true);
    setReplayError(null);
    setPublishNotice(null);

    try {
      const payload = {
        proposed_policy: {
          id: draft.id.trim(),
          office: draft.office,
          title: draft.title.trim(),
          url: draft.url.trim(),
          text: draft.text.trim(),
        },
        max_emails: Math.max(1, Math.min(20, maxEmails)),
        ...(scope === "cluster" && clusterRecordIds.length > 0
          ? { email_record_ids: clusterRecordIds }
          : { decision_filter: scope === "all" ? null : ("human" as const) }),
      };
      const result = await apiClient.runShadowReplay(payload, controller.signal);
      if (!controller.signal.aborted) {
        setReport(result);
        const hasChanges = result.results.some((r) => r.change !== "unchanged");
        setChangedOnly(hasChanges);
        const firstChanged = result.results.find((r) => r.change !== "unchanged");
        setExpandedRowId(firstChanged?.id ?? result.results[0]?.id ?? null);
      }
    } catch (err) {
      if (isAbortError(err)) return;
      setReplayError(err instanceof Error ? err.message : "Policy impact preview failed.");
    } finally {
      if (replayAbortRef.current === controller) setReplaying(false);
    }
  };

  const handlePublish = async () => {
    const errMsg = validateDraft();
    if (errMsg) {
      setReplayError(errMsg);
      return;
    }
    setPublishing(true);
    setReplayError(null);
    setPublishNotice(null);

    try {
      const cleanId = draft.id.trim();
      const body = {
        office: draft.office,
        title: draft.title.trim(),
        url: draft.url.trim(),
        text: draft.text.trim(),
      };
      const saved = isUpdatingExisting
        ? await apiClient.updatePolicy(cleanId, body)
        : await apiClient.createPolicy({ id: cleanId, ...body });
      setPublishNotice(
        isUpdatingExisting
          ? `Updated live policy “${saved.title}”.`
          : `Published new live policy “${saved.title}”.`,
      );
      onPolicyPublished?.(saved);
      await loadInsights();
    } catch (err) {
      setReplayError(err instanceof Error ? err.message : "Failed to publish policy.");
    } finally {
      setPublishing(false);
    }
  };

  const kpis = gapsData?.kpis;
  const allGaps = gapsData?.gaps ?? [];
  const gaps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allGaps;
    return allGaps.filter(
      (g) =>
        g.topic.toLowerCase().includes(q) ||
        OFFICE_LABELS[g.office].toLowerCase().includes(q) ||
        g.sample_subjects.some((s) => s.toLowerCase().includes(q)),
    );
  }, [allGaps, searchQuery]);

  const maxClusterCount = Math.max(1, ...allGaps.map((g) => g.count));

  const visibleRows = useMemo(() => {
    if (!report) return [];
    const ordered = [...report.results].sort((a, b) => {
      const rank = (c: string) =>
        c === "regressed" ? 0 : c === "improved" ? 1 : c === "changed" ? 2 : 3;
      return rank(a.change) - rank(b.change);
    });
    return changedOnly ? ordered.filter((r) => r.change !== "unchanged") : ordered;
  }, [report, changedOnly]);

  const narrativeHeadline = report
    ? report.net_lift > 0
      ? `+${report.net_lift} newly auto-resolved`
      : report.net_lift < 0
        ? `${report.net_lift} net auto-resolution regression`
        : "No change in auto-resolution"
    : "";

  const activeStage = report ? 3 : draft.text.trim() ? 2 : 1;
  const scopeLabel =
    scope === "all"
      ? "All emails"
      : scope === "cluster"
        ? `Gap (${clusterRecordIds.length})`
        : "Needs Action";

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      {/* Narrow-viewport switcher (< 1024px) */}
      <div
        role="group"
        aria-label="Policy Impact pane switcher"
        className="flex shrink-0 items-center border-b px-2.5 py-1.5 lg:hidden"
        style={{ background: "var(--pane-sidebar)", borderColor: "var(--divider)" }}
      >
        <div className="apple-recessed-well inline-flex w-full rounded-[8px] p-[2px]">
          <button
            type="button"
            aria-pressed={mobilePane === "gaps"}
            onClick={() => setMobilePane("gaps")}
            className="flex-1 cursor-pointer rounded-[6px] px-3 py-1 text-[12px] font-medium transition-colors"
            style={{
              background: mobilePane === "gaps" ? "var(--bg-selected)" : undefined,
              color: mobilePane === "gaps" ? "var(--uw-purple)" : "var(--ink-secondary)",
              fontWeight: mobilePane === "gaps" ? 600 : 500,
              boxShadow: mobilePane === "gaps" ? "var(--shadow-segmented-pill)" : "none",
            }}
          >
            Recurring Gaps ({gaps.length})
          </button>
          <button
            type="button"
            aria-pressed={mobilePane === "studio"}
            onClick={() => setMobilePane("studio")}
            className="flex-1 cursor-pointer rounded-[6px] px-3 py-1 text-[12px] font-medium transition-colors"
            style={{
              background: mobilePane === "studio" ? "var(--bg-selected)" : undefined,
              color: mobilePane === "studio" ? "var(--uw-purple)" : "var(--ink-secondary)",
              fontWeight: mobilePane === "studio" ? 600 : 500,
              boxShadow: mobilePane === "studio" ? "var(--shadow-segmented-pill)" : "none",
            }}
          >
            Impact Preview
          </button>
        </div>
      </div>

      {/* Connected 2-Column Workbench */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Left Column: Recurring Policy Gaps */}
        <section
          aria-label="Recurring Policy Gaps"
          className={`${
            mobilePane === "gaps" ? "flex w-full" : "hidden"
          } lg:flex lg:w-[292px] shrink-0 flex-col overflow-hidden`}
          style={{ background: "var(--pane-sidebar)" }}
        >
          <div
            className="flex h-[52px] shrink-0 items-center justify-between border-b px-4"
            style={{ borderColor: "var(--divider)" }}
          >
            <div className="flex items-center gap-2">
              <span
                className="text-[11px] font-semibold tracking-wider uppercase"
                style={{ color: "var(--ink-muted)" }}
              >
                Recurring Gaps
              </span>
              <span
                className="font-mono-meta rounded-full px-1.5 py-0.5 text-[10.5px]"
                style={{ background: "var(--bg-subtle)", color: "var(--ink-secondary)" }}
              >
                {gaps.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void loadInsights()}
              aria-label="Refresh insights"
              className="apple-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] px-2.5 text-[11.5px] font-medium"
            >
              <ArrowsClockwise weight="duotone" className="h-4 w-4" />
              Refresh
            </button>
          </div>

          <div className="hhd-scroll flex flex-1 flex-col gap-1.5 overflow-y-auto p-2.5">
            {loadError ? (
              <div
                role="alert"
                className="apple-card flex flex-col gap-2.5 border-l-[3px] p-3.5 text-[12px]"
                style={{ borderLeftColor: "var(--refused-ink)" }}
              >
                <div className="flex items-center gap-2 font-semibold" style={{ color: "var(--refused-ink)" }}>
                  <WarningOctagon weight="duotone" className="h-5 w-5 shrink-0" />
                  <span>Failed to load policy gaps</span>
                </div>
                <p className="m-0 leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                  {loadError}
                </p>
                <button
                  type="button"
                  onClick={() => void loadInsights()}
                  className="apple-btn-secondary inline-flex h-8 w-fit cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium"
                >
                  <ArrowsClockwise weight="duotone" className="h-4 w-4" />
                  Retry
                </button>
              </div>
            ) : loading ? (
              <div className="flex flex-col gap-2">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="hhd-skeleton h-16 rounded-[10px]" />
                ))}
              </div>
            ) : gaps.length === 0 ? (
              <div className="p-8 text-center text-[12.5px]" style={{ color: "var(--ink-muted)" }}>
                <CheckCircle
                  weight="duotone"
                  className="mx-auto mb-2 h-6 w-6"
                  style={{ color: "var(--answered-ink)" }}
                />
                {allGaps.length === 0
                  ? "No open Policy Gaps."
                  : "No Policy Gaps match your filter."}
              </div>
            ) : (
              gaps.map((cluster) => {
                const active = selectedClusterId === cluster.cluster_id;
                const ratio = Math.max(14, Math.round((cluster.count / maxClusterCount) * 100));
                return (
                  <button
                    key={cluster.cluster_id}
                    type="button"
                    onClick={() => selectCluster(cluster)}
                    className="relative flex w-full cursor-pointer flex-col gap-1.5 rounded-[10px] border p-3 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      background: active ? "var(--row-selected-bg)" : "var(--bg-control)",
                      borderColor: active ? "var(--accent-border)" : "var(--border-hairline)",
                    }}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full"
                        style={{ background: "var(--uw-purple)" }}
                      />
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="truncate text-[13px] font-semibold"
                        style={{ color: "var(--ink-primary)" }}
                      >
                        {titleCase(cluster.topic)}
                      </span>
                      <span
                        className="font-mono-meta shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium"
                        style={{
                          background: active ? "var(--accent-soft)" : "var(--bg-subtle)",
                          color: active ? "var(--uw-purple)" : "var(--ink-secondary)",
                        }}
                      >
                        {cluster.count}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span
                        className="inline-flex min-w-0 items-center gap-1"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        <OfficeGlyph office={cluster.office} className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{OFFICE_LABELS[cluster.office]}</span>
                      </span>
                      <span
                        className="h-1 w-14 shrink-0 overflow-hidden rounded-full"
                        style={{ background: "var(--border-hairline)" }}
                      >
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${ratio}%`,
                            background: active ? "var(--uw-purple)" : "var(--ink-muted)",
                          }}
                        />
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Flush 1px Divider */}
        <div className="hidden w-[1px] shrink-0 lg:block" style={{ background: "var(--divider)" }} />

        {/* Right Column: Policy Impact Studio */}
        <section
          aria-label="Policy Impact Preview"
          className={`${
            mobilePane === "studio" ? "flex" : "hidden"
          } lg:flex min-w-0 flex-1 flex-col overflow-hidden`}
          style={{ background: "var(--pane-paper)" }}
        >
          {/* Aligned 52px Studio Header */}
          <header
            aria-label="Triage KPIs"
            className="flex min-h-[52px] shrink-0 flex-wrap items-center justify-between gap-3 border-b px-5 py-2 sm:px-7"
            style={{ borderColor: "var(--divider)" }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="apple-icon-tile h-7 w-7"
                style={{ background: "var(--accent-soft)", color: "var(--uw-purple)" }}
              >
                <PolicyDiffGlyph className="h-4 w-4" />
              </span>
              <h1
                className="font-display m-0 text-[15.5px] font-bold"
                style={{ color: "var(--ink-primary)" }}
              >
                Policy Gaps &amp; Shadow Replay
              </h1>
            </div>

            <div className="flex items-center gap-4 sm:gap-5">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: "var(--answered-ink)" }} />
                <span
                  className="font-mono-meta text-[15px] font-semibold"
                  style={{ color: "var(--ink-primary)" }}
                >
                  {kpis ? pct(kpis.auto_resolution_rate) : "—"}
                </span>
                <span className="text-[12px]" style={{ color: "var(--ink-muted)" }}>
                  auto-resolved
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: "var(--human-ink)" }} />
                <span
                  className="font-mono-meta text-[15px] font-semibold"
                  style={{ color: "var(--ink-primary)" }}
                >
                  {kpis ? kpis.human : "—"}
                </span>
                <span className="text-[12px]" style={{ color: "var(--ink-muted)" }}>
                  needs staff
                </span>
              </div>
            </div>
          </header>

          {loadError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5 text-[12.5px] sm:px-7"
              style={{
                background: "var(--refused-bg)",
                borderColor: "var(--refused-border)",
                color: "var(--refused-ink)",
              }}
            >
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void loadInsights()}
                className="apple-btn-secondary inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-3 text-[11.5px] font-medium"
              >
                <ArrowsClockwise weight="duotone" className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          )}

          <div className="hhd-scroll relative flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-5 py-5 sm:px-7">
              {/* Above-the-Fold Husky Policy Impact Guide Hero (visible at initial load without scrolling) */}
              {!report && !replayError && (
                <div
                  className="flex flex-col items-center gap-4 rounded-[12px] border p-4 sm:flex-row sm:items-center sm:justify-between"
                  style={{
                    background: "var(--bg-subtle-solid)",
                    borderColor: "var(--divider)",
                  }}
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                    <div>
                      <div
                        className="font-display text-[15px] font-semibold"
                        style={{ color: "var(--ink-primary)" }}
                      >
                        Compare policy changes before publishing
                      </div>
                      <p className="mt-0.5 mb-0 text-[12px]" style={{ color: "var(--ink-muted)" }}>
                        Simulate how revised official wording affects recent student inquiries before changing live UW policies.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="apple-icon-tile h-7 w-7 shrink-0"
                          style={{ background: "var(--accent-soft)", color: "var(--uw-purple)" }}
                        >
                          <PolicyIndexGlyph className="h-4 w-4" />
                        </span>
                        <span className="text-[11.5px] font-medium" style={{ color: "var(--ink-primary)" }}>
                          1. Draft Policy
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className="apple-icon-tile h-7 w-7 shrink-0"
                          style={{ background: "var(--bg-control)", color: "var(--slate-accent)" }}
                        >
                          <EnvelopeSimple weight="duotone" className="h-4 w-4" />
                        </span>
                        <span className="text-[11.5px] font-medium" style={{ color: "var(--ink-primary)" }}>
                          2. Affected Emails
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className="apple-icon-tile h-7 w-7 shrink-0"
                          style={{ background: "var(--answered-bg)", color: "var(--answered-ink)" }}
                        >
                          <Files weight="duotone" className="h-4 w-4" />
                        </span>
                        <span className="text-[11.5px] font-medium" style={{ color: "var(--ink-primary)" }}>
                          3. Preview Result
                        </span>
                      </div>
                    </div>
                  </div>
                  <HuskyScenePolicyDiff className="h-40 w-auto shrink-0 sm:h-44" />
                </div>
              )}

              {/* Compact 3-Step Flow Indicator once a report or error is active */}
              {(report || replayError) && (
                <nav
                  aria-label="Policy impact flow"
                  className="grid grid-cols-1 gap-2 rounded-[10px] p-2.5 sm:grid-cols-3"
                  style={{
                    background: "var(--bg-subtle-solid)",
                    boxShadow: "inset 0 0 0 1px var(--border-hairline)",
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="apple-icon-tile h-7 w-7 shrink-0"
                      style={{
                        background: activeStage >= 1 ? "var(--accent-soft)" : "var(--bg-control)",
                        color: activeStage >= 1 ? "var(--uw-purple)" : "var(--ink-muted)",
                      }}
                    >
                      <PolicyIndexGlyph className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold" style={{ color: "var(--ink-primary)" }}>
                        1. Old / Proposed Policy
                      </div>
                      <div className="truncate text-[11px]" style={{ color: "var(--ink-muted)" }}>
                        {draft.id.trim() || "Draft wording below"}
                      </div>
                    </div>
                    <ArrowRight weight="duotone" className="hidden h-3.5 w-3.5 shrink-0 opacity-45 sm:block" />
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className="apple-icon-tile h-7 w-7 shrink-0"
                      style={{
                        background: activeStage >= 2 ? "var(--accent-soft)" : "var(--bg-control)",
                        color: activeStage >= 2 ? "var(--uw-purple)" : "var(--ink-muted)",
                      }}
                    >
                      <EnvelopeSimple weight="duotone" className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold" style={{ color: "var(--ink-primary)" }}>
                        2. Affected Emails
                      </div>
                      <div className="truncate text-[11px]" style={{ color: "var(--ink-muted)" }}>
                        Scope: {scopeLabel}
                      </div>
                    </div>
                    <ArrowRight weight="duotone" className="hidden h-3.5 w-3.5 shrink-0 opacity-45 sm:block" />
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      className="apple-icon-tile h-7 w-7 shrink-0"
                      style={{
                        background: activeStage >= 3 ? "var(--answered-bg)" : "var(--bg-control)",
                        color: activeStage >= 3 ? "var(--answered-ink)" : "var(--ink-muted)",
                      }}
                    >
                      <PolicyDiffGlyph className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold" style={{ color: "var(--ink-primary)" }}>
                        3. Preview Result
                      </div>
                      <div className="truncate text-[11px]" style={{ color: "var(--ink-muted)" }}>
                        {report ? narrativeHeadline : "Compare before publishing"}
                      </div>
                    </div>
                  </div>
                </nav>
              )}

              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2
                  className="font-display m-0 text-[17px] font-semibold"
                  style={{ color: "var(--ink-primary)" }}
                >
                  Preview proposed policy
                </h2>
                <span className="text-[12px]" style={{ color: "var(--ink-muted)" }}>
                  Preview only — live policies unchanged until published
                </span>
              </div>

              <div className="apple-card flex flex-col gap-4 p-4 sm:p-5">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                    <span className="flex items-center justify-between">
                      <span>Policy ID</span>
                      {draft.id.trim() && (
                        <span
                          className="font-mono-meta text-[10.5px]"
                          style={{ color: "var(--uw-purple)" }}
                        >
                          {isUpdatingExisting ? "editing" : "new"}
                        </span>
                      )}
                    </span>
                    <input
                      type="text"
                      aria-label="Policy ID"
                      value={draft.id}
                      onChange={(e) => setDraft((d) => ({ ...d, id: e.target.value }))}
                      placeholder="e.g. it_duo"
                      className="font-mono-meta apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12px] outline-none"
                      style={{ color: "var(--ink-primary)" }}
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                    Office
                    <select
                      aria-label="Policy office"
                      value={draft.office}
                      onChange={(e) => setDraft((d) => ({ ...d, office: e.target.value as Office }))}
                      className="apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12.5px] outline-none"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      {OFFICES.map((office) => (
                        <option key={office} value={office}>
                          {OFFICE_LABELS[office]}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                    Title
                    <input
                      type="text"
                      aria-label="Policy title"
                      value={draft.title}
                      onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                      placeholder="Policy title"
                      className="apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12px] outline-none"
                      style={{ color: "var(--ink-primary)" }}
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                  Policy text
                  <textarea
                    rows={4}
                    aria-label="Policy text"
                    value={draft.text}
                    onChange={(e) => setDraft((d) => ({ ...d, text: e.target.value }))}
                    placeholder="Write candidate official UW policy text to test against recent emails…"
                    className="apple-recessed-well hhd-scroll rounded-[10px] p-3 text-[13.5px] leading-[1.65] outline-none"
                    style={{ color: "var(--ink-primary)" }}
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => setAdvancedOpen((v) => !v)}
                    aria-expanded={advancedOpen}
                    className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium hover:underline"
                    style={{ color: "var(--ink-muted)" }}
                  >
                    <span>Options ({scopeLabel})</span>
                    <CaretDown
                      weight="bold"
                      className="h-3.5 w-3.5 transition-transform"
                      style={{ transform: advancedOpen ? "rotate(180deg)" : "none" }}
                    />
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={replaying}
                      onClick={() => void handleRunReplay()}
                      className="apple-btn-primary inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-[9px] px-4 text-[12.5px] font-semibold disabled:opacity-50"
                    >
                      {replaying && <CircleNotch weight="duotone" className="h-4 w-4 animate-spin" />}
                      {replaying ? "Previewing…" : "Run Shadow Replay"}
                    </button>

                    <button
                      type="button"
                      disabled={publishing || !draft.id.trim()}
                      onClick={() => void handlePublish()}
                      className="apple-btn-secondary inline-flex h-8.5 cursor-pointer items-center rounded-[9px] px-3.5 text-[12.5px] font-medium disabled:opacity-45"
                      style={{ color: "var(--answered-ink)" }}
                    >
                      {publishing
                        ? "Saving…"
                        : isUpdatingExisting
                          ? "Update Policy"
                          : "Publish Policy"}
                    </button>
                  </div>
                </div>

                {advancedOpen && (
                  <div
                    className="grid grid-cols-1 gap-3 border-t pt-3.5 sm:grid-cols-3"
                    style={{ borderColor: "var(--border-hairline)" }}
                  >
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                      Replay scope
                      <select
                        aria-label="Replay scope"
                        value={scope}
                        onChange={(e) => setScope(e.target.value as ReplayScope)}
                        className="apple-recessed-well h-8.5 rounded-[8px] px-2 text-[12px] outline-none"
                        style={{ color: "var(--ink-primary)" }}
                      >
                        <option value="human">Needs Action (human)</option>
                        <option value="all">All historical emails</option>
                        {clusterRecordIds.length > 0 && (
                          <option value="cluster">Selected gap ({clusterRecordIds.length})</option>
                        )}
                      </select>
                    </label>

                    <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                      Official URL
                      <input
                        type="url"
                        aria-label="Official URL"
                        value={draft.url}
                        onChange={(e) => setDraft((d) => ({ ...d, url: e.target.value }))}
                        className="apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12px] outline-none"
                        style={{ color: "var(--ink-primary)" }}
                      />
                    </label>

                    <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                      Max emails (1–20)
                      <input
                        type="number"
                        min={1}
                        max={20}
                        aria-label="Max emails"
                        value={maxEmails}
                        onChange={(e) => setMaxEmails(Number(e.target.value) || 20)}
                        className="font-mono-meta apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12px] outline-none"
                        style={{ color: "var(--ink-primary)" }}
                      />
                    </label>
                  </div>
                )}
              </div>

              {replayError && (
                <div
                  role="alert"
                  className="apple-card flex flex-wrap items-center justify-between gap-3 border-l-[3px] p-4 text-[12.5px]"
                  style={{
                    borderLeftColor: "var(--refused-ink)",
                    color: "var(--refused-ink)",
                  }}
                >
                  <div className="flex items-center gap-2 font-medium">
                    <WarningOctagon weight="duotone" className="h-5 w-5 shrink-0" />
                    <span>{replayError}</span>
                  </div>
                  {Boolean(draft.id.trim() && draft.title.trim() && draft.text.trim()) && (
                    <button
                      type="button"
                      onClick={() => void handleRunReplay()}
                      className="apple-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1 rounded-[8px] px-3 text-[11.5px] font-medium"
                    >
                      <ArrowsClockwise weight="duotone" className="h-4 w-4" />
                      Retry preview
                    </button>
                  )}
                </div>
              )}

              {publishNotice && (
                <p className="m-0 text-[12.5px] font-medium" style={{ color: "var(--answered-ink)" }}>
                  {publishNotice}
                </p>
              )}

              {report && (
                <div
                  aria-label="Shadow Replay results"
                  aria-live="polite"
                  className="flex flex-col gap-4 pt-1"
                >
                  <div className="apple-card p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div
                        className="font-display text-[19px] font-semibold"
                        style={{
                          color:
                            report.net_lift > 0
                              ? "var(--answered-ink)"
                              : report.net_lift < 0
                                ? "var(--refused-ink)"
                                : "var(--ink-primary)",
                        }}
                      >
                        {narrativeHeadline}
                      </div>
                      <div
                        className="font-mono-meta text-[12px]"
                        style={{ color: "var(--ink-muted)" }}
                      >
                        Before → After: {report.before_answered} → {report.after_answered} of{" "}
                        {report.replayed_count} ({pct(report.before_rate)} → {pct(report.after_rate)})
                      </div>
                    </div>

                    <div
                      className="relative mt-3 h-2 w-full overflow-hidden rounded-full"
                      style={{ background: "var(--bg-subtle)" }}
                    >
                      <div
                        className="absolute top-0 bottom-0 left-0 rounded-full"
                        style={{
                          width: `${Math.min(report.before_rate, report.after_rate) * 100}%`,
                          background: "var(--uw-purple)",
                        }}
                      />
                      {report.after_rate > report.before_rate && (
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{
                            width: `${(report.after_rate - report.before_rate) * 100}%`,
                          }}
                          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                          className="absolute top-0 bottom-0"
                          style={{
                            left: `${report.before_rate * 100}%`,
                            background: "var(--answered-ink)",
                          }}
                        />
                      )}
                      {report.after_rate < report.before_rate && (
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{
                            width: `${(report.before_rate - report.after_rate) * 100}%`,
                          }}
                          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                          className="absolute top-0 bottom-0"
                          style={{
                            left: `${report.after_rate * 100}%`,
                            background: "var(--refused-ink)",
                          }}
                        />
                      )}
                    </div>
                  </div>

                  {report.regression_ids.length > 0 && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 rounded-[10px] px-3.5 py-2.5 text-[12.5px] font-medium"
                      style={{
                        background: "var(--refused-bg)",
                        color: "var(--refused-ink)",
                        boxShadow: "inset 0 0 0 1px var(--refused-border)",
                      }}
                    >
                      <WarningOctagon weight="duotone" className="h-5 w-5 shrink-0" />
                      <span>
                        {report.regression_ids.length} regression
                        {report.regression_ids.length === 1 ? "" : "s"} detected (IDs:{" "}
                        {report.regression_ids.join(", ")}).
                      </span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[12px]">
                    <span style={{ color: "var(--ink-muted)" }}>
                      {visibleRows.length} of {report.results.length} email
                      {report.results.length === 1 ? "" : "s"}
                    </span>
                    <div className="apple-recessed-well inline-flex rounded-[8px] p-[2px] text-[11.5px]">
                      <button
                        type="button"
                        onClick={() => setChangedOnly(true)}
                        className="cursor-pointer rounded-[6px] px-2.5 py-0.5 transition-colors"
                        style={{
                          background: changedOnly ? "var(--bg-selected)" : undefined,
                          color: changedOnly ? "var(--uw-purple)" : "var(--ink-muted)",
                          fontWeight: changedOnly ? 600 : 500,
                          boxShadow: changedOnly ? "var(--shadow-segmented-pill)" : "none",
                        }}
                      >
                        Changed only
                      </button>
                      <button
                        type="button"
                        onClick={() => setChangedOnly(false)}
                        className="cursor-pointer rounded-[6px] px-2.5 py-0.5 transition-colors"
                        style={{
                          background: !changedOnly ? "var(--bg-selected)" : undefined,
                          color: !changedOnly ? "var(--uw-purple)" : "var(--ink-muted)",
                          fontWeight: !changedOnly ? 600 : 500,
                          boxShadow: !changedOnly ? "var(--shadow-segmented-pill)" : "none",
                        }}
                      >
                        All
                      </button>
                    </div>
                  </div>

                  {visibleRows.length === 0 ? (
                    <p
                      className="m-0 rounded-[12px] p-4 text-[12.5px]"
                      style={{
                        background: "var(--bg-subtle)",
                        color: "var(--ink-muted)",
                      }}
                    >
                      No emails changed status under this proposed policy — switch to All to inspect every replayed email.
                    </p>
                  ) : (
                    <div className="apple-card divide-y divide-[var(--border-hairline)] overflow-hidden">
                      {visibleRows.map((row) => {
                        const isOpen = expandedRowId === row.id;
                        const changeColor =
                          row.change === "improved"
                            ? "var(--answered-ink)"
                            : row.change === "regressed"
                              ? "var(--refused-ink)"
                              : row.change === "changed"
                                ? "var(--human-ink)"
                                : "var(--ink-muted)";
                        return (
                          <div key={row.id}>
                            <button
                              type="button"
                              onClick={() => setExpandedRowId(isOpen ? null : row.id)}
                              className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left text-[13px] transition-colors hover:bg-[var(--bg-hover)]"
                            >
                              <span className="min-w-0 flex-1 truncate font-medium" style={{ color: "var(--ink-primary)" }}>
                                {row.subject}
                              </span>
                              <span
                                className="font-mono-meta shrink-0 text-[11.5px]"
                                style={{ color: "var(--ink-muted)" }}
                              >
                                {row.before_decision} → {row.after_decision}
                              </span>
                              <span
                                className="shrink-0 text-[11.5px] font-semibold capitalize"
                                style={{ color: changeColor }}
                              >
                                {row.change}
                              </span>
                            </button>
                            {isOpen && (
                              <div
                                className="grid grid-cols-1 gap-4 border-t px-4 py-3.5 text-[12.5px] sm:grid-cols-2"
                                style={{
                                  background: "var(--bg-subtle-solid)",
                                  borderColor: "var(--border-hairline)",
                                }}
                              >
                                <div className="border-l-2 pl-3" style={{ borderColor: "var(--border-strong)" }}>
                                  <div className="mb-1 text-[11px] font-medium" style={{ color: "var(--ink-muted)" }}>
                                    Before ({OFFICE_LABELS[row.before_office]})
                                  </div>
                                  <p className="m-0 leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                                    {row.before_reply}
                                  </p>
                                </div>
                                <div className="border-l-2 pl-3" style={{ borderColor: changeColor }}>
                                  <div className="mb-1 text-[11px] font-medium" style={{ color: "var(--ink-muted)" }}>
                                    After ({OFFICE_LABELS[row.after_office]})
                                  </div>
                                  <p className="m-0 leading-relaxed" style={{ color: "var(--ink-primary)" }}>
                                    {row.after_reply}
                                  </p>
                                  {row.error && (
                                    <p className="mt-1 mb-0 text-[11.5px]" style={{ color: "var(--human-ink)" }}>
                                      Degraded after error: {row.error}
                                    </p>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
