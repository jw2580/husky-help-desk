import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowsClockwise,
  CaretLeft,
  FunnelSimple,
  Files,
  PencilSimpleLine,
  Plus,
  WarningOctagon,
  X,
} from "@phosphor-icons/react";
import type { CopilotApiClient } from "../../adapters/api/types";
import { isAbortError, safeExternalUrl } from "../../lib/utils";
import { OFFICE_LABELS, type Office, type PolicyRecord } from "../../types/domain";
import { OfficeGlyph } from "../copilot/AssistantIcons";
import { PolicySource } from "./PolicySource";
import "./policy-library.css";

interface PoliciesViewProps {
  apiClient: CopilotApiClient;
  searchQuery?: string;
  workspaceSearch?: ReactNode;
  overviewRequest?: number;
}

const OFFICES = Object.keys(OFFICE_LABELS) as Office[];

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
  workspaceSearch,
  overviewRequest = 0,
}: PoliciesViewProps) {
  const [policies, setPolicies] = useState<PolicyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [officeFilter, setOfficeFilter] = useState<Office | "all">("all");
  const panelRef = useRef<HTMLDivElement>(null);
  const galleryScroll = useRef(0);
  const origin = useRef<string | null>(null);
  const returnFocus = useRef(false);
  const previousSearch = useRef(searchQuery);
  const previousOverviewRequest = useRef(overviewRequest);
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
          return null;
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

  const activePolicy = policies.find((policy) => policy.id === selectedId);
  const inGallery = !activePolicy && mode === "read";

  const showGallery = () => {
    setMode("read");
    setSelectedId(null);
    setNotice(null);
    setFormError(null);
  };

  useEffect(() => {
    const searchChanged = searchQuery !== previousSearch.current;
    const overviewChanged = overviewRequest !== previousOverviewRequest.current;
    previousSearch.current = searchQuery;
    previousOverviewRequest.current = overviewRequest;
    if (overviewChanged || (searchChanged && mode === "read")) {
      returnFocus.current = false;
      galleryScroll.current = 0;
      showGallery();
      panelRef.current?.querySelector(".library-scroll")?.scrollTo?.(0, 0);
    }
  }, [searchQuery, overviewRequest, mode]);

  useEffect(() => {
    const panel = panelRef.current;
    if (inGallery) {
      const scroller = panel?.querySelector(".library-scroll");
      if (scroller) scroller.scrollTop = galleryScroll.current;
      if (returnFocus.current) {
        const cards = panel?.querySelectorAll<HTMLButtonElement>("[data-policy-id]");
        const trigger = Array.from(cards ?? []).find((card) => card.dataset.policyId === origin.current);
        (trigger ?? panel?.querySelector<HTMLButtonElement>(".library-new"))?.focus({ preventScroll: true });
        returnFocus.current = false;
      }
      return;
    }
    const scroller = panel?.querySelector(".library-scroll");
    if (scroller) scroller.scrollTop = 0;
    if (mode === "read") panel?.querySelector<HTMLElement>("article h2")?.focus({ preventScroll: true });
    else panel?.querySelector<HTMLInputElement>("form input:not(:disabled)")?.focus({ preventScroll: true });
  }, [inGallery, selectedId, mode]);

  const rememberGallery = (id: string | null) => {
    origin.current = id;
    galleryScroll.current = panelRef.current?.querySelector(".library-scroll")?.scrollTop ?? 0;
    setNotice(null);
  };

  const backToGallery = () => {
    returnFocus.current = true;
    showGallery();
  };

  const startCreate = () => {
    rememberGallery(null);
    setForm({
      ...EMPTY_FORM,
      office: officeFilter === "all" ? "registrar" : officeFilter,
    });
    setFormError(null);
    setNotice(null);
    setMode("create");
  };

  const startEdit = (policy: PolicyRecord) => {
    setForm({ ...policy });
    setFormError(null);
    setNotice(null);
    setMode("edit");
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
      await loadPolicies(undefined, saved.id);
      setMode("read");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Unable to save policy.");
    } finally {
      setSaving(false);
    }
  };

  const safeActiveHref = activePolicy ? safeExternalUrl(activePolicy.url) : null;

  return (
    <div className="proof-library" ref={panelRef}>
      <header className="library-toolbar">
        <div className="library-location">
          {inGallery ? (
            <h1>Policies</h1>
          ) : (
            <button className="library-back" type="button" onClick={backToGallery} disabled={saving}>
              <CaretLeft size={15} aria-hidden="true" /> Back to policies
            </button>
          )}
        </div>
        {workspaceSearch}
        {inGallery && (
          <button type="button" onClick={startCreate} className="library-new" disabled={loading}>
            <Plus size={15} aria-hidden="true" /> New Policy
          </button>
        )}
      </header>
      {error && (
        <div role="alert" className="library-error">
          <WarningOctagon size={16} aria-hidden="true" />
          <span>Couldn’t load policies. {error}</span>
          <button type="button" onClick={() => void loadPolicies()}><ArrowsClockwise size={14} /> Retry</button>
        </div>
      )}
      {inGallery ? (
        <section aria-label="Policy list" className="library-scroll hhd-scroll">
          <div className="library-gallery-inner">
            <div className="library-options">
              <label className="library-filter">
                <FunnelSimple size={15} aria-hidden="true" />
                <select
                  aria-label="Filter policies by office" value={officeFilter}
                  onChange={(event) => setOfficeFilter(event.target.value as Office | "all")}
                >
                  <option value="all">All offices</option>
                  {OFFICES.map((office) => <option key={office} value={office}>{OFFICE_LABELS[office]}</option>)}
                </select>
              </label>
              {!loading && !error && <span className="library-count">{filtered.length} {filtered.length === 1 ? "policy" : "policies"}</span>}
            </div>
            {loading ? (
              <div className="library-grid" aria-label="Loading policies" role="status">
                {[1, 2, 3].map((n) => <div key={n} className="hhd-skeleton library-placeholder" />)}
              </div>
            ) : error ? null : filtered.length === 0 ? (
              <div className="library-empty">
                <Files size={28} aria-hidden="true" />
                <p>{policies.length ? "No matching policies" : "No policies yet"}</p>
                <span>{policies.length ? "Try a different office or search term." : "Add the first official policy to this library."}</span>
                {officeFilter !== "all" && <button type="button" onClick={() => setOfficeFilter("all")}>Show all offices</button>}
              </div>
            ) : (
              <div className="library-grid">
                {filtered.map((policy) => (
                  <button key={policy.id} type="button" data-policy-id={policy.id} data-office={policy.office}
                    className="library-entry" aria-label={policy.title}
                    onClick={() => { rememberGallery(policy.id); setSelectedId(policy.id); }}>
                    <span className="library-card-office"><OfficeGlyph office={policy.office} />{OFFICE_LABELS[policy.office]}</span>
                    <span className="library-card-title">{policy.title}</span>
                    <span className="library-leaf"><span className="library-card-excerpt">{policy.text}</span></span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      ) : (
        <section aria-label="Policy details" className="library-scroll hhd-scroll">
          <div className="library-reader-inner">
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
                  className="library-form flex flex-col gap-4"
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
                      onClick={() => mode === "create" ? backToGallery() : setMode("read")}
                      disabled={saving}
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
                      type="submit"
                      disabled={saving}
                      className="apple-btn-primary h-8.5 cursor-pointer rounded-[9px] px-4 text-[12.5px] font-semibold disabled:opacity-50"
                    >
                      {saving ? "Saving…" : mode === "create" ? "Create Policy" : "Save Changes"}
                    </button>
                  </div>
                </form>
              ) : activePolicy ? (
                <article key={activePolicy.id} className="library-article" data-office={activePolicy.office}>
                  <div className="library-article-byline">
                    <span><OfficeGlyph office={activePolicy.office} className="h-4 w-4" />{OFFICE_LABELS[activePolicy.office]}</span>
                    <button type="button" className="library-edit" onClick={() => startEdit(activePolicy)}>
                      <PencilSimpleLine size={15} aria-hidden="true" /> Edit
                    </button>
                  </div>
                  <h2 tabIndex={-1}>{activePolicy.title}</h2>
                  <div className="library-policy-text">{activePolicy.text}</div>
                  {safeActiveHref && <PolicySource key={safeActiveHref} href={safeActiveHref} />}
                </article>
              ) : null}
          </div>
        </section>
      )}
    </div>
  );
}
