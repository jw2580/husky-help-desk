import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  ArrowSquareOut,
  ArrowsClockwise,
  PencilSimpleLine,
  Plus,
  WarningOctagon,
  X,
} from "@phosphor-icons/react";
import type { CopilotApiClient } from "../../adapters/api/types";
import { isAbortError, safeExternalUrl } from "../../lib/utils";
import { OFFICE_LABELS, type Office, type PolicyRecord } from "../../types/domain";
import { HuskySceneSelectEmail } from "../brand/HuskyIllustrations";
import { OfficeGlyph, PolicyIndexGlyph } from "../copilot/AssistantIcons";

interface PoliciesViewProps {
  apiClient: CopilotApiClient;
  searchQuery?: string;
  onTestInReplay: (policy: PolicyRecord) => void;
}

const OFFICES = Object.keys(OFFICE_LABELS) as Office[];
type MobilePane = "list" | "reader";

const EMPTY_FORM: PolicyRecord = {
  id: "",
  office: "registrar",
  title: "",
  url: "https://www.washington.edu/",
  text: "",
};

export function PoliciesView({
  apiClient,
  searchQuery = "",
  onTestInReplay,
}: PoliciesViewProps) {
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [officeFilter, setOfficeFilter] = useState<Office | "all">("all");
  const [mobilePane, setMobilePane] = useState<MobilePane>("reader");

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<"read" | "create" | "edit">("read");
  const [form, setForm] = useState<PolicyRecord>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadPolicies = useCallback(
    async (signal?: AbortSignal, preferId?: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const list = await apiClient.listPolicies(signal);
        if (signal?.aborted) return;
        setPolicies(list);
        setSelectedId((prev) => {
          const target = preferId !== undefined ? preferId : prev;
          if (target && list.some((p) => p.id === target)) return target;
          return list[0]?.id ?? null;
        });
      } catch (err) {
        if (isAbortError(err)) return;
        setError(err instanceof Error ? err.message : "Failed to load policies.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [apiClient],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadPolicies(controller.signal);
    return () => controller.abort();
  }, [loadPolicies]);

  const countsByOffice = useMemo(() => {
    const map: Record<string, number> = { all: policies.length };
    for (const p of policies) map[p.office] = (map[p.office] ?? 0) + 1;
    return map;
  }, [policies]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return policies.filter((p) => {
      if (officeFilter !== "all" && p.office !== officeFilter) return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        p.text.toLowerCase().includes(q) ||
        OFFICE_LABELS[p.office].toLowerCase().includes(q)
      );
    });
  }, [policies, searchQuery, officeFilter]);

  const activePolicy = useMemo(
    () => filtered.find((p) => p.id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId],
  );

  const startCreate = () => {
    setForm({
      ...EMPTY_FORM,
      office: officeFilter === "all" ? "registrar" : officeFilter,
    });
    setFormError(null);
    setNotice(null);
    setMode("create");
    setMobilePane("reader");
  };

  const startEdit = (policy: PolicyRecord) => {
    setForm({ ...policy });
    setFormError(null);
    setNotice(null);
    setMode("edit");
    setMobilePane("reader");
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setNotice(null);
    if (!form.id.trim() || !form.title.trim() || !form.text.trim()) {
      setFormError("ID, title, and official policy text are required.");
      return;
    }
    if (!safeExternalUrl(form.url)) {
      setFormError("URL must start with https:// or http://.");
      return;
    }
    setSaving(true);
    try {
      let saved: PolicyRecord;
      if (mode === "create") {
        saved = await apiClient.createPolicy({
          id: form.id.trim(),
          office: form.office,
          title: form.title.trim(),
          url: form.url.trim(),
          text: form.text.trim(),
        });
        setNotice(`Created policy “${saved.title}”.`);
      } else {
        saved = await apiClient.updatePolicy(form.id, {
          office: form.office,
          title: form.title.trim(),
          url: form.url.trim(),
          text: form.text.trim(),
        });
        setNotice(`Updated policy “${saved.title}”.`);
      }
      setMode("read");
      await loadPolicies(undefined, saved.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Unable to save policy.");
    } finally {
      setSaving(false);
    }
  };

  const safeActiveHref = activePolicy ? safeExternalUrl(activePolicy.url) : null;

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
      {/* Narrow-viewport switcher (< 1024px) */}
      <div
        role="group"
        aria-label="Policy catalog pane switcher"
        className="flex shrink-0 items-center border-b px-2.5 py-1.5 lg:hidden"
        style={{ background: "var(--pane-sidebar)", borderColor: "var(--divider)" }}
      >
        <div className="apple-recessed-well inline-flex w-full rounded-[8px] p-[2px]">
          <button
            type="button"
            aria-pressed={mobilePane === "list"}
            onClick={() => setMobilePane("list")}
            className="flex-1 cursor-pointer rounded-[6px] px-3 py-1 text-[12px] font-medium transition-colors"
            style={{
              background: mobilePane === "list" ? "var(--bg-selected)" : undefined,
              color: mobilePane === "list" ? "var(--uw-purple)" : "var(--ink-secondary)",
              fontWeight: mobilePane === "list" ? 600 : 500,
              boxShadow: mobilePane === "list" ? "var(--shadow-segmented-pill)" : "none",
            }}
          >
            Policy List ({filtered.length})
          </button>
          <button
            type="button"
            aria-pressed={mobilePane === "reader"}
            onClick={() => setMobilePane("reader")}
            className="flex-1 cursor-pointer rounded-[6px] px-3 py-1 text-[12px] font-medium transition-colors"
            style={{
              background: mobilePane === "reader" ? "var(--bg-selected)" : undefined,
              color: mobilePane === "reader" ? "var(--uw-purple)" : "var(--ink-secondary)",
              fontWeight: mobilePane === "reader" ? 600 : 500,
              boxShadow: mobilePane === "reader" ? "var(--shadow-segmented-pill)" : "none",
            }}
          >
            Policy Reader
          </button>
        </div>
      </div>

      {/* Connected 3-Column Policies Workbench */}
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Column 1: Desktop Office Filter Rail */}
        <nav
          aria-label="Policy offices"
          className="hhd-scroll hidden w-[204px] shrink-0 flex-col gap-0.5 overflow-y-auto px-2.5 py-3.5 xl:flex"
          style={{ background: "var(--pane-sidebar)" }}
        >
          <div
            className="mb-1.5 px-2.5 text-[10.5px] font-semibold tracking-wider uppercase"
            style={{ color: "var(--ink-muted)" }}
          >
            UW Offices
          </div>
          <button
            type="button"
            onClick={() => setOfficeFilter("all")}
            className="flex h-8.5 w-full cursor-pointer items-center justify-between rounded-[8px] px-2.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              background: officeFilter === "all" ? "var(--bg-selected)" : undefined,
              color: officeFilter === "all" ? "var(--uw-purple)" : "var(--ink-secondary)",
              fontWeight: officeFilter === "all" ? 600 : 500,
              boxShadow: officeFilter === "all" ? "var(--shadow-selected-row)" : "none",
            }}
          >
            <span className="inline-flex items-center gap-2">
              <PolicyIndexGlyph className="h-4 w-4" />
              All policies
            </span>
            <span
              className="font-mono-meta text-[11px]"
              style={{ color: officeFilter === "all" ? "var(--uw-purple)" : "var(--ink-muted)" }}
            >
              {countsByOffice.all ?? 0}
            </span>
          </button>

          {OFFICES.map((office) => {
            const count = countsByOffice[office] ?? 0;
            const active = officeFilter === office;
            return (
              <button
                key={office}
                type="button"
                onClick={() => setOfficeFilter(office)}
                className="flex h-8.5 w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] px-2.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  background: active ? "var(--bg-selected)" : undefined,
                  color: active ? "var(--uw-purple)" : "var(--ink-secondary)",
                  fontWeight: active ? 600 : 400,
                  boxShadow: active ? "var(--shadow-selected-row)" : "none",
                }}
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <OfficeGlyph office={office} className="h-4 w-4" />
                  <span className="truncate">{OFFICE_LABELS[office]}</span>
                </span>
                <span
                  className="font-mono-meta shrink-0 text-[11px]"
                  style={{ color: active ? "var(--uw-purple)" : "var(--ink-muted)" }}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="hidden w-[1px] shrink-0 xl:block" style={{ background: "var(--divider)" }} />

        {/* Column 2: Policy List */}
        <section
          aria-label="Policy list"
          className={`${
            mobilePane === "list" ? "flex w-full" : "hidden"
          } lg:flex lg:w-[278px] xl:w-[292px] shrink-0 flex-col overflow-hidden`}
          style={{ background: "var(--pane-sidebar)" }}
        >
          {/* Compact Office Filter Bar (< xl when rail is hidden) */}
          <div
            className="flex h-[52px] items-center justify-between gap-2 border-b px-3 xl:hidden"
            style={{ borderColor: "var(--divider)" }}
          >
            <select
              aria-label="Filter policies by office"
              value={officeFilter}
              onChange={(e) => setOfficeFilter(e.target.value as Office | "all")}
              className="w-full cursor-pointer rounded-md border-0 bg-transparent py-1 text-[12.5px] font-semibold outline-none"
              style={{ color: "var(--ink-primary)" }}
            >
              <option value="all">All UW offices ({countsByOffice.all ?? 0})</option>
              {OFFICES.map((office) => (
                <option key={office} value={office}>
                  {OFFICE_LABELS[office]} ({countsByOffice[office] ?? 0})
                </option>
              ))}
            </select>
          </div>

          <div className="hhd-scroll flex flex-1 flex-col gap-1.5 overflow-y-auto p-2.5">
            {error ? (
              <div
                role="alert"
                className="apple-card flex flex-col gap-2.5 border-l-[3px] p-3.5 text-[12px]"
                style={{ borderLeftColor: "var(--refused-ink)" }}
              >
                <div className="flex items-center gap-2 font-semibold" style={{ color: "var(--refused-ink)" }}>
                  <WarningOctagon weight="duotone" className="h-5 w-5 shrink-0" />
                  <span>Failed to load catalog</span>
                </div>
                <p className="m-0 leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                  {error}
                </p>
                <button
                  type="button"
                  onClick={() => void loadPolicies()}
                  className="apple-btn-secondary inline-flex h-8 w-fit cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium"
                >
                  <ArrowsClockwise weight="duotone" className="h-4 w-4" />
                  Retry
                </button>
              </div>
            ) : loading ? (
              <div className="flex flex-col gap-2">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className="hhd-skeleton h-14 rounded-[10px]" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-6 text-center text-[12.5px]">
                <p className="m-0 font-medium" style={{ color: "var(--ink-primary)" }}>
                  {policies.length === 0 ? "No policies yet" : "No policies match this filter"}
                </p>
                <p className="mt-1 mb-3 text-[12px]" style={{ color: "var(--ink-muted)" }}>
                  {policies.length === 0
                    ? "Create an official UW policy source to ground replies."
                    : "Clear the office or search filter to view all sources."}
                </p>
                {officeFilter !== "all" && (
                  <button
                    type="button"
                    onClick={() => setOfficeFilter("all")}
                    className="apple-btn-secondary inline-flex h-7.5 cursor-pointer items-center rounded-[8px] px-3 text-[11.5px] font-medium"
                  >
                    Show all offices
                  </button>
                )}
              </div>
            ) : (
              filtered.map((policy) => {
                const selected = activePolicy?.id === policy.id && mode !== "create";
                return (
                  <button
                    key={policy.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(policy.id);
                      setMode("read");
                      setNotice(null);
                      setMobilePane("reader");
                    }}
                    className="relative flex w-full cursor-pointer flex-col gap-1 rounded-[10px] border p-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    style={{
                      background: selected ? "var(--row-selected-bg)" : "var(--bg-control)",
                      borderColor: selected ? "var(--accent-border)" : "var(--border-hairline)",
                    }}
                  >
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-full"
                        style={{ background: "var(--uw-purple)" }}
                      />
                    )}
                    <div
                      className="truncate text-[13px] font-semibold"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      {policy.title}
                    </div>
                    <div
                      className="flex items-center justify-between gap-2 text-[11.5px]"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      <span className="inline-flex min-w-0 items-center gap-1">
                        <OfficeGlyph office={policy.office} className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{OFFICE_LABELS[policy.office]}</span>
                      </span>
                      <span className="font-mono-meta shrink-0 text-[10.5px]">{policy.id}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <div className="hidden w-[1px] shrink-0 lg:block" style={{ background: "var(--divider)" }} />

        {/* Column 3: Paper Policy Reader & Editor */}
        <section
          aria-label="Policy details"
          className={`${
            mobilePane === "reader" ? "flex" : "hidden"
          } lg:flex min-w-0 flex-1 flex-col overflow-hidden`}
          style={{ background: "var(--pane-paper)" }}
        >
          <div
            className="flex min-h-[52px] shrink-0 flex-wrap items-center justify-between gap-2 border-b px-5 py-2 sm:px-7"
            style={{ borderColor: "var(--divider)" }}
          >
            <div className="flex items-center gap-2.5">
              <span
                className="apple-icon-tile h-7 w-7"
                style={{ background: "var(--accent-soft)", color: "var(--uw-purple)" }}
              >
                <PolicyIndexGlyph className="h-4 w-4" />
              </span>
              <div className="flex items-baseline gap-2.5">
                <h1 className="font-display m-0 text-[15.5px] font-bold" style={{ color: "var(--ink-primary)" }}>
                  Policy Catalog
                </h1>
                <span className="font-mono-meta text-[11.5px]" style={{ color: "var(--ink-muted)" }}>
                  {policies.length} sources
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activePolicy && mode === "read" && (
                <>
                  <button
                    type="button"
                    onClick={() => startEdit(activePolicy)}
                    className="apple-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[12px] font-medium"
                  >
                    <PencilSimpleLine weight="duotone" className="h-4 w-4" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => onTestInReplay(activePolicy)}
                    className="apple-btn-secondary inline-flex h-8 cursor-pointer items-center rounded-[8px] px-3 text-[12px] font-medium"
                  >
                    Test in Shadow Replay
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={startCreate}
                className="apple-btn-primary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3.5 text-[12px] font-semibold"
              >
                <Plus weight="bold" className="h-3.5 w-3.5" />
                New Policy
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5 text-[12.5px] sm:px-7"
              style={{
                background: "var(--refused-bg)",
                borderColor: "var(--refused-border)",
                color: "var(--refused-ink)",
              }}
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadPolicies()}
                className="apple-btn-secondary inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] px-3 text-[11.5px] font-medium"
              >
                <ArrowsClockwise weight="duotone" className="h-3.5 w-3.5" />
                Retry
              </button>
            </div>
          )}

          <div className="hhd-scroll relative flex-1 overflow-y-auto">
            <div className="mx-auto flex w-full max-w-[680px] flex-col gap-5 px-5 py-6 sm:px-9 sm:py-8">
              {notice && (
                <div
                  className="flex items-center justify-between rounded-[10px] px-3.5 py-2 text-[12.5px] font-medium"
                  style={{
                    background: "var(--answered-bg)",
                    color: "var(--answered-ink)",
                    boxShadow: "inset 0 0 0 1px var(--answered-border)",
                  }}
                >
                  <span>{notice}</span>
                  <button
                    type="button"
                    onClick={() => setNotice(null)}
                    aria-label="Dismiss notice"
                    className="cursor-pointer opacity-70 hover:opacity-100"
                  >
                    <X weight="duotone" className="h-4 w-4" />
                  </button>
                </div>
              )}

              {mode !== "read" ? (
                <form
                  onSubmit={(e) => void handleSave(e)}
                  aria-label={mode === "create" ? "Create policy" : "Edit policy"}
                  className="apple-card flex flex-col gap-4 p-5"
                >
                  <div className="flex items-center justify-between">
                    <h2
                      className="font-display m-0 text-[17px] font-semibold"
                      style={{ color: "var(--ink-primary)" }}
                    >
                      {mode === "create" ? "Create official policy" : `Edit · ${form.id}`}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setMode("read")}
                      aria-label="Close policy editor"
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ color: "var(--ink-muted)" }}
                    >
                      <X weight="duotone" className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                      Policy ID
                      <input
                        type="text"
                        value={form.id}
                        disabled={mode === "edit"}
                        onChange={(e) => setForm((f) => ({ ...f, id: e.target.value }))}
                        placeholder="e.g. duo_new_phone"
                        className="font-mono-meta apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12px] outline-none disabled:opacity-60"
                        style={{ color: "var(--ink-primary)" }}
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                      Office
                      <select
                        value={form.office}
                        onChange={(e) => setForm((f) => ({ ...f, office: e.target.value as Office }))}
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
                        value={form.title}
                        onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                        placeholder="Official UW policy title"
                        className="apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12px] outline-none"
                        style={{ color: "var(--ink-primary)" }}
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                      Official URL
                      <input
                        type="url"
                        value={form.url}
                        onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
                        placeholder="https://..."
                        className="apple-recessed-well h-8.5 rounded-[8px] px-2.5 text-[12px] outline-none"
                        style={{ color: "var(--ink-primary)" }}
                      />
                    </label>
                  </div>

                  <label className="flex flex-col gap-1 text-[11.5px] font-medium" style={{ color: "var(--ink-muted)" }}>
                    Official policy text
                    <textarea
                      rows={8}
                      value={form.text}
                      onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))}
                      placeholder="Verbatim official UW policy guidance…"
                      className="apple-recessed-well rounded-[10px] p-3 text-[13.5px] leading-[1.68] outline-none"
                      style={{ color: "var(--ink-primary)" }}
                    />
                  </label>

                  {formError && (
                    <p className="m-0 text-[12.5px] font-medium" style={{ color: "var(--refused-ink)" }}>
                      {formError}
                    </p>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onTestInReplay(form)}
                      className="apple-btn-secondary h-8.5 cursor-pointer rounded-[9px] px-3.5 text-[12.5px] font-medium"
                    >
                      Preview impact
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="apple-btn-primary h-8.5 cursor-pointer rounded-[9px] px-4 text-[12.5px] font-semibold disabled:opacity-50"
                    >
                      {saving ? "Saving…" : mode === "create" ? "Create Policy" : "Save Changes"}
                    </button>
                  </div>
                </form>
              ) : activePolicy ? (
                <article className="flex min-w-0 flex-col gap-4 select-text">
                  {/* Real Policy Metadata Hierarchy */}
                  <div className="flex flex-wrap items-center gap-2 text-[12px]" style={{ color: "var(--ink-muted)" }}>
                    <span
                      className="inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-0.5 text-[11.5px] font-semibold"
                      style={{
                        background: "var(--accent-soft)",
                        color: "var(--uw-purple)",
                      }}
                    >
                      <OfficeGlyph office={activePolicy.office} className="h-4 w-4" />
                      {OFFICE_LABELS[activePolicy.office]}
                    </span>
                    <span
                      className="font-mono-meta rounded-[6px] px-2 py-0.5 text-[11px]"
                      style={{ background: "var(--bg-subtle)", color: "var(--ink-secondary)" }}
                    >
                      {activePolicy.id}
                    </span>
                  </div>

                  <h2
                    className="font-display m-0 break-words text-[20px] leading-[28px] font-semibold sm:text-[22px] sm:leading-[30px]"
                    style={{ color: "var(--ink-primary)" }}
                  >
                    {activePolicy.title}
                  </h2>

                  {safeActiveHref && (
                    <a
                      href={safeActiveHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-fit min-w-0 max-w-full items-center gap-1.5 text-[12.5px] font-medium hover:underline"
                      style={{ color: "var(--outlook-brand)" }}
                    >
                      <span className="min-w-0 truncate">{activePolicy.url}</span>
                      <ArrowSquareOut weight="duotone" className="h-4 w-4 shrink-0" />
                    </a>
                  )}

                  <div
                    className="border-t pt-5 text-[15px] leading-[1.75] tracking-[-0.008em] whitespace-pre-wrap"
                    style={{
                      borderColor: "var(--border-hairline)",
                      color: "var(--ink-primary)",
                    }}
                  >
                    {activePolicy.text}
                  </div>
                </article>
              ) : loading ? (
                <div className="flex flex-col gap-4">
                  <div className="hhd-skeleton h-6 w-40 rounded-[8px]" />
                  <div className="hhd-skeleton h-8 w-3/4 rounded-[8px]" />
                  <div className="hhd-skeleton h-40 w-full rounded-[12px]" />
                </div>
              ) : error ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <WarningOctagon weight="duotone" className="mb-3 h-8 w-8" style={{ color: "var(--refused-ink)" }} />
                  <p className="font-display m-0 text-[14.5px] font-semibold" style={{ color: "var(--ink-primary)" }}>
                    Unable to load policy catalog
                  </p>
                  <p className="mt-1 mb-4 text-[12.5px]" style={{ color: "var(--ink-muted)" }}>
                    {error}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadPolicies()}
                    className="apple-btn-secondary inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3.5 text-[12px] font-medium"
                  >
                    <ArrowsClockwise weight="duotone" className="h-4 w-4" />
                    Retry
                  </button>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <HuskySceneSelectEmail className="mb-3 h-48 w-auto" />
                  <p className="font-display m-0 text-[15px] font-semibold" style={{ color: "var(--ink-primary)" }}>
                    {policies.length === 0 ? "No official policies yet" : "Select a policy to read or edit"}
                  </p>
                  <p className="mt-1 mb-0 max-w-xs text-[12.5px]" style={{ color: "var(--ink-muted)" }}>
                    {policies.length === 0
                      ? "Add an official UW policy document to ground draft replies."
                      : "Choose a policy from the list, or add a new UW policy source."}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
