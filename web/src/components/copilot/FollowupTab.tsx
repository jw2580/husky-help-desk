import { useState, type FormEvent } from "react";
import { ArrowUp, ArrowUpRight, CaretRight, LockKey } from "@phosphor-icons/react";
import type { FollowupMessage } from "../../hooks/useCopilot";
import { safeExternalUrl } from "../../lib/utils";
import type { AnalyzeEmailResponse, Office } from "../../types/domain";
import { HuskyAvatar } from "../brand/HuskyMark";
import { PolicyIndexGlyph } from "./AssistantIcons";

interface FollowupTabProps {
  record: AnalyzeEmailResponse;
  effectiveOffice: Office;
  messages: FollowupMessage[];
  asking: boolean;
  onSend: (question: string) => Promise<unknown>;
}

function suggestedQuestions(office: Office): string[] {
  switch (office) {
    case "registrar":
      return [
        "When does the $20 drop fee begin?",
        "What if the student is graduating?",
        "What about F-1 OPT travel signatures?",
      ];
    case "financial_aid":
      return [
        "What is the UW priority FAFSA date?",
        "When is Winter 2027 tuition due?",
        "When is the late payment fee added?",
      ];
    case "housing":
      return [
        "What is the cancellation fee schedule?",
        "Is there a no-charge cancellation window?",
      ];
    case "it":
      return [
        "What phone number issues Duo bypass codes?",
        "Where do students reset UW NetID passwords?",
      ];
    default:
      return [
        "What is the official transcript cost?",
        "What if the student is F-1 on OPT?",
      ];
  }
}

export function FollowupTab({ effectiveOffice, messages, asking, onSend }: FollowupTabProps) {
  const [input, setInput] = useState("");
  const suggestions = suggestedQuestions(effectiveOffice);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || asking) return;
    setInput("");
    await onSend(trimmed);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="hhd-scroll flex-1 overflow-y-auto px-3.5 py-3.5">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center px-1 pt-4 pb-2 text-center">
            <HuskyAvatar size="lg" mood={asking ? "working" : "calm"} className="mb-3" />
            <p
              className="font-display m-0 text-[15px] font-semibold"
              style={{ color: "var(--ink-primary)" }}
            >
              Ask about official UW policies
            </p>
            <p
              className="mt-1 mb-4 max-w-[260px] text-[12px] leading-relaxed"
              style={{ color: "var(--ink-muted)" }}
            >
              Answers cite official UW policy text using redacted email context only.
            </p>

            <div className="flex w-full flex-col gap-2 text-left">
              {suggestions.map((question) => (
                <button
                  key={question}
                  type="button"
                  disabled={asking}
                  onClick={() => void onSend(question)}
                  className="apple-card group flex w-full cursor-pointer items-center justify-between gap-2.5 px-3 py-2.5 text-left text-[12.5px] transition-colors hover:bg-[var(--bg-control-hover)] disabled:opacity-50"
                  style={{ color: "var(--ink-primary)" }}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="apple-icon-tile h-6 w-6 shrink-0"
                      style={{
                        background: "var(--accent-soft)",
                        color: "var(--uw-purple)",
                      }}
                    >
                      <PolicyIndexGlyph className="h-3.5 w-3.5" />
                    </span>
                    <span className="leading-snug font-medium">{question}</span>
                  </span>
                  <CaretRight
                    weight="bold"
                    className="h-3.5 w-3.5 shrink-0 opacity-50 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:opacity-90"
                    style={{ color: "var(--ink-muted)" }}
                  />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3.5">
            <p
              className="m-0 inline-flex items-center gap-1.5 text-[11px] font-medium"
              style={{ color: "var(--ink-muted)" }}
            >
              <LockKey weight="duotone" className="h-3.5 w-3.5 shrink-0" />
              Uses redacted email context only
            </p>

            {messages.map((msg) => {
              const isStaff = msg.role === "staff";
              const isRefused = msg.decision === "refused";
              if (isStaff) {
                return (
                  <div
                    key={msg.id}
                    className="max-w-[85%] self-end rounded-[14px] rounded-br-[4px] px-3.5 py-2 text-[12.5px] font-medium text-white"
                    style={{
                      background: "var(--btn-primary-bg)",
                      boxShadow: "var(--btn-primary-shadow)",
                    }}
                  >
                    {msg.text}
                  </div>
                );
              }
              return (
                <div key={msg.id} className="flex items-start gap-2">
                  <HuskyAvatar size="xs" className="mt-1" />
                  <div
                    className="apple-card min-w-0 flex-1 rounded-[14px] rounded-tl-[4px] px-3.5 py-3 text-[13px] leading-[1.6] select-text"
                    style={{
                      color: isRefused ? "var(--refused-ink)" : "var(--ink-primary)",
                      background: isRefused ? "var(--refused-bg)" : "var(--bg-surface)",
                    }}
                  >
                    {isRefused && (
                      <div className="mb-1 text-[10.5px] font-semibold tracking-wide uppercase">
                        Private-data request blocked
                      </div>
                    )}
                    <p className="m-0 break-words whitespace-pre-wrap">{msg.text}</p>
                    {msg.policies && msg.policies.length > 0 && (
                      <div
                        className="mt-2.5 flex flex-wrap gap-1.5 border-t pt-2 text-[11.5px]"
                        style={{ borderColor: "var(--border-hairline)" }}
                      >
                        {msg.policies.map((pol) => {
                          const safeHref = safeExternalUrl(pol.url);
                          return safeHref ? (
                            <a
                              key={pol.id || pol.title}
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-medium no-underline transition-colors hover:bg-[var(--bg-selected-tint)]"
                              style={{ color: "var(--outlook-brand)" }}
                            >
                              <span>{pol.title}</span>
                              <ArrowUpRight weight="duotone" className="h-3.5 w-3.5 opacity-75" />
                            </a>
                          ) : (
                            <span
                              key={pol.id || pol.title}
                              className="rounded-full px-2.5 py-0.5"
                              style={{
                                background: "var(--bg-subtle)",
                                color: "var(--ink-secondary)",
                              }}
                            >
                              {pol.title}
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {msg.left_out && msg.left_out.length > 0 && (
                      <div className="mt-1.5 text-[11.5px]" style={{ color: "var(--human-ink)" }}>
                        {msg.left_out.length} unsupported claim withheld.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {asking && (
              <div className="flex items-center gap-2.5 px-1">
                <HuskyAvatar size="xs" mood="working" />
                <div
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px]"
                  style={{
                    background: "var(--bg-control)",
                    color: "var(--ink-muted)",
                    boxShadow: "var(--shadow-control)",
                  }}
                >
                  <span className="inline-flex items-center gap-1" aria-hidden="true">
                    <span
                      className="ai-thinking-dot"
                      style={{ background: "var(--uw-purple)", animationDelay: "0ms" }}
                    />
                    <span
                      className="ai-thinking-dot"
                      style={{ background: "var(--uw-gold)", animationDelay: "160ms" }}
                    />
                    <span
                      className="ai-thinking-dot"
                      style={{ background: "var(--slate-accent)", animationDelay: "320ms" }}
                    />
                  </span>
                  <span>Checking UW policies…</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="border-t px-3.5 py-3"
        style={{ borderColor: "var(--border-hairline)" }}
      >
        <div className="apple-recessed-well apple-intel-focus flex items-center gap-2 rounded-full py-1.5 pr-1.5 pl-3.5 transition-shadow">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about UW policy for this email..."
            disabled={asking}
            className="min-w-0 flex-1 border-0 bg-transparent text-[12.5px] outline-none"
            style={{ color: "var(--ink-primary)" }}
          />
          <button
            type="submit"
            disabled={!input.trim() || asking}
            aria-label="Send follow-up"
            className="apple-btn-primary inline-flex h-6.5 w-6.5 shrink-0 cursor-pointer items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowUp weight="bold" className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>
    </div>
  );
}
