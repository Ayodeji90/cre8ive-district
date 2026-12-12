"use client";

import { useState } from "react";
import type { ExtractedBrandContext } from "../../hooks/use-abija-chat";
import type { WorkspaceState, ApprovalItem } from "@cre8ive/api-client";

export type StudioDeckTab = "brand" | "website" | "approvals";

interface BrandPreviewPaneProps {
  context: ExtractedBrandContext;
  onLaunch?: () => void;
  isLaunching?: boolean;
  deployedUrl?: string | null;
  previewUrl?: string | null;
  websiteStatus?: string | null;
  websiteError?: string | null;
  websiteAttempts?: number;
  websiteLastAttempt?: string | null;
  state?: WorkspaceState | null;
  pendingApprovals?: ApprovalItem[];
  recentApprovals?: ApprovalItem[];
  approvalLabel?: (item: ApprovalItem) => string;
  isActionable?: (item: ApprovalItem) => boolean;
  onApprove?: (item: ApprovalItem) => void;
  onReject?: (item: ApprovalItem) => void;
  /** The decision currently in flight, so its card can show progress. */
  approvalAction?: { id: string; decision: "approved" | "rejected" } | null;
  /** Per-approval failure copy, keyed by approval id. */
  approvalErrors?: Record<string, string>;
  onRetry?: (approvalId: string) => void;
  activeTab?: StudioDeckTab;
  onTabChange?: (tab: StudioDeckTab) => void;
}

export function BrandPreviewPane({
  context,
  onLaunch,
  isLaunching = false,
  deployedUrl = null,
  previewUrl = null,
  websiteStatus,
  websiteError,
  websiteAttempts = 0,
  websiteLastAttempt = null,
  state,
  pendingApprovals = [],
  recentApprovals = [],
  approvalLabel,
  isActionable,
  onApprove,
  onReject,
  approvalAction = null,
  approvalErrors = {},
  onRetry,
  activeTab: controlledTab,
  onTabChange,
}: BrandPreviewPaneProps) {
  const [internalTab, setInternalTab] = useState<StudioDeckTab>("brand");
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  const activeTab = controlledTab ?? internalTab;
  const setTab = (tab: StudioDeckTab) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const brandName = context.business_name || state?.business?.name || "Your Brand";
  const industry = context.industry || state?.business?.industry || "Industry not specified";
  const mood =
    context.mood || context.style_keywords?.join(", ") || "Style direction not set";
  const isReady = Boolean(context.ready_to_generate);
  const liveSiteUrl = safeHttpUrl(deployedUrl);
  const sitePreviewUrl = safeHttpUrl(previewUrl);
  const websiteFrameUrl = liveSiteUrl || sitePreviewUrl;
  const contextPalette = isRecord(context.palette) ? context.palette : null;
  const rawPalette = contextPalette || state?.latest_brand_kit?.palette_json || {};
  const swatches = Object.entries(rawPalette)
    .filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" &&
        /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(entry[1]),
    )
    .slice(0, 4)
    .map(([label, hex]) => ({ label, hex }));
  const primaryColor = swatches.find(({ label }) => label.toLowerCase() === "primary")?.hex;
  const typography = Object.entries(state?.latest_brand_kit?.typography_json ?? {})
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .slice(0, 2);

  const handleCopyHex = (hex: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(hex).catch(() => {});
    }
    setCopiedHex(hex);
    window.setTimeout(() => setCopiedHex(null), 1500);
  };

  const deliverables = [
    {
      label: "Brand positioning & story",
      done: Boolean(context.business_name && (context.description || state?.business?.name)),
    },
    {
      label: "Target audience & tone",
      done: Boolean(
        context.target_audience ||
          context.mood ||
          context.style_keywords?.length ||
          state?.latest_brand_kit,
      ),
    },
    {
      label: "Color system & typography",
      done: Boolean(state?.latest_brand_kit || swatches.length > 0),
    },
    {
      label: "Responsive website layout",
      done: Boolean(liveSiteUrl || state?.latest_site_build?.build_status === "published"),
    },
  ];

  return (
    <div className="flex h-full flex-col border-l border-grey-200 bg-white">
      {/* Segmented Studio Tab Bar */}
      <div className="shrink-0 border-b border-grey-200 bg-cream/40 px-5 py-3">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-grey-500">
              Workspace
            </p>
            <h2 className="mt-0.5 text-sm font-bold text-charcoal">Project Canvas</h2>
          </div>
          <span className="rounded-lg border border-grey-200 bg-white px-2.5 py-1 text-[10px] font-medium text-grey-600">
            {activeTab === "website" ? "Website view" : activeTab === "brand" ? "Brand view" : "Review view"}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-grey-200 bg-white p-1 shadow-2xs" role="tablist" aria-label="Studio Deck">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "brand"}
            onClick={() => setTab("brand")}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "brand"
                ? "bg-charcoal text-white shadow-xs"
                : "text-grey-600 hover:text-charcoal"
            }`}
          >
            Brand Deck
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "website"}
            onClick={() => setTab("website")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "website"
                ? "bg-charcoal text-white shadow-xs"
                : "text-grey-600 hover:text-charcoal"
            }`}
          >
            Website
            {liveSiteUrl && (
              <span className="size-1.5 rounded-full bg-success" aria-label="Live" />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "approvals"}
            onClick={() => setTab("approvals")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "approvals"
                ? "bg-charcoal text-white shadow-xs"
                : "text-grey-600 hover:text-charcoal"
            }`}
          >
            Approvals
            {pendingApprovals.length > 0 && (
              <span
                className={`inline-flex min-w-4 items-center justify-center rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                  activeTab === "approvals"
                    ? "bg-orange text-white"
                    : "bg-orange-light text-orange-hover"
                }`}
              >
                {pendingApprovals.length}
              </span>
            )}
          </button>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            isReady
              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20"
              : "bg-orange-light text-orange-hover ring-1 ring-orange/20"
          }`}
        >
          <span
            className={`size-1.5 rounded-full ${
              isReady ? "bg-emerald-500 animate-pulse" : "bg-orange"
            }`}
          />
          {isReady ? "Ready to launch" : "Drafting"}
        </span>
        </div>
      </div>

      {/* Scrollable Tab Content */}
      <div className="flex-1 overflow-y-auto p-5 lg:p-6 space-y-5">
        {activeTab === "brand" && (
          <>
            {/* Brand Identity Card */}
            <div className="rounded-2xl border border-grey-200 bg-gradient-to-br from-cream/80 via-white to-white p-5 shadow-[0_6px_24px_rgba(38,31,20,0.05)]">
              <div className="flex items-start justify-between gap-3">
                <div
                  className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-orange text-2xl font-black text-white shadow-sm"
                  style={primaryColor ? { backgroundColor: primaryColor } : undefined}
                >
                  {brandName.charAt(0).toUpperCase()}
                </div>
                <span className="rounded-full border border-grey-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-grey-600">
                  {industry}
                </span>
              </div>

              <h3 className="mt-4 text-2xl font-extrabold tracking-tight text-charcoal">
                {brandName}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-grey-600">
                {context.description ||
                  state?.business?.description ||
                  "No business description is available yet. Share your story with Abija to shape this brand."}
              </p>

              {/* Color Palette Swatches */}
              <div className="mt-5 border-t border-grey-200/70 pt-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-grey-600">
                    Color System
                  </p>
                  {swatches.length > 0 && (
                    <span className="text-[11px] text-grey-400">
                      {copiedHex ? `Copied ${copiedHex}` : "Click swatch to copy"}
                    </span>
                  )}
                </div>
                {swatches.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {swatches.map((swatch) => (
                    <button
                      key={swatch.label}
                      type="button"
                      onClick={() => handleCopyHex(swatch.hex)}
                      className="group text-left cursor-pointer"
                      title={`Copy ${swatch.hex}`}
                    >
                      <div
                        className="flex h-11 items-end rounded-xl p-1.5 font-mono text-[10px] font-medium text-white transition-transform group-hover:scale-[1.03]"
                        style={{ backgroundColor: swatch.hex }}
                      >
                        <span className="opacity-85">{swatch.hex}</span>
                      </div>
                      <span className="mt-1 block text-[10px] font-semibold text-grey-600">
                        {swatch.label}
                      </span>
                    </button>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-grey-200 bg-cream/40 p-3 text-xs text-grey-500">
                    Palette not added yet.
                  </p>
                )}
              </div>

              {/* Typography & Vibe */}
              <div className="mt-4 grid grid-cols-2 gap-3 border-t border-grey-200/70 pt-4 text-xs">
                <div className="rounded-xl bg-cream/60 px-3 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-grey-400">
                    Typography
                  </span>
                  <span className="mt-0.5 block font-bold text-charcoal">
                    {typography.length > 0
                      ? typography.map(([role, font]) => `${role}: ${font}`).join(" · ")
                      : "Not set yet"}
                  </span>
                </div>
                <div className="rounded-xl bg-cream/60 px-3 py-2.5">
                  <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-grey-400">
                    Brand Vibe
                  </span>
                  <span className="mt-0.5 block truncate font-bold text-orange-hover" title={mood}>
                    {mood}
                  </span>
                </div>
              </div>
            </div>

            {/* Deliverables Checklist */}
            <div className="rounded-2xl border border-grey-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-grey-600">
                  Launch Readiness
                </p>
                <span className="text-[11px] font-semibold text-grey-600">
                  {deliverables.filter((d) => d.done).length} / {deliverables.length} ready
                </span>
              </div>
              <ul className="mt-3 space-y-2">
                {deliverables.map((item) => (
                  <li key={item.label} className="flex items-center gap-2.5 text-xs">
                    <span
                      className={`flex size-5 shrink-0 items-center justify-center rounded-full ${
                        item.done
                          ? "bg-success/15 text-success"
                          : "bg-grey-100 text-grey-400"
                      }`}
                    >
                      {item.done ? (
                        <svg className="size-3" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                          <path
                            fillRule="evenodd"
                            d="M16.704 5.29a1 1 0 010 1.42l-7.5 7.5a1 1 0 01-1.414 0l-3.5-3.5a1 1 0 111.414-1.42L8.5 12.086l6.793-6.796a1 1 0 011.411 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                      ) : (
                        <span className="size-1.5 rounded-full bg-current" />
                      )}
                    </span>
                    <span className={item.done ? "font-semibold text-charcoal" : "text-grey-600"}>
                      {item.label}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}

        {activeTab === "website" && (
          <div className="space-y-4">
            {/* Browser Preview Frame */}
            <div className="overflow-hidden rounded-2xl border border-grey-200 bg-white shadow-[0_6px_24px_rgba(38,31,20,0.05)]">
              <div className="flex items-center gap-2 border-b border-grey-200 bg-cream/70 px-3.5 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-full bg-grey-200" />
                  <span className="size-2.5 rounded-full bg-grey-200" />
                  <span className="size-2.5 rounded-full bg-grey-200" />
                </div>
                <div className="flex-1 truncate rounded-md border border-grey-200 bg-white px-2.5 py-1 font-mono text-[11px] text-grey-600">
                  {liveSiteUrl || sitePreviewUrl || "No website preview yet"}
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    liveSiteUrl
                      ? "bg-emerald-50 text-emerald-700"
                      : sitePreviewUrl
                        ? "bg-blue-50 text-blue-700"
                        : "bg-grey-100 text-grey-600"
                  }`}
                >
                  {liveSiteUrl
                    ? "Live"
                    : sitePreviewUrl
                      ? "Preview"
                      : websiteStatus?.toLowerCase().includes("queued")
                        ? "Queued"
                        : "Not generated"}
                </span>
              </div>

              {websiteFrameUrl ? (
                <iframe
                  title={`${brandName} website preview`}
                  src={websiteFrameUrl}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  sandbox="allow-scripts allow-forms"
                  className="h-[min(62vh,680px)] min-h-[360px] w-full bg-white"
                />
              ) : (
                <div className="p-5">
                  <div className="rounded-xl border border-grey-100 bg-cream/40 p-5 text-center">
                    <div
                      className="mx-auto flex size-11 items-center justify-center rounded-xl bg-orange font-black text-white shadow-xs"
                      style={primaryColor ? { backgroundColor: primaryColor } : undefined}
                    >
                      {brandName.charAt(0).toUpperCase()}
                    </div>
                    <h4 className="mt-3 text-base font-extrabold text-charcoal">{brandName}</h4>
                    <p className="mt-1 text-xs text-grey-600">
                      {isLaunching
                        ? "Generating and deploying your brand-matched pages..."
                        : websiteStatus || "Waiting for your brand brief to finish in chat."}
                    </p>

                    {websiteError && (
                      <p
                        role="alert"
                        className="mt-3 rounded-xl border border-error/25 bg-error/5 px-3 py-2 text-xs font-medium text-error"
                      >
                        {websiteError}
                      </p>
                    )}

                    {websiteAttempts > 0 && !liveSiteUrl && (
                      <p
                        className="mt-3 text-[11px] text-grey-500"
                        title={websiteLastAttempt || undefined}
                      >
                        Build attempt {websiteAttempts}
                        {websiteLastAttempt
                          ? ` · ${new Date(websiteLastAttempt).toLocaleString()}`
                          : ""}
                      </p>
                    )}
                  </div>
                </div>
              )}

              {liveSiteUrl && (
                <div className="border-t border-grey-200 px-4 py-3">
                  <a
                    href={liveSiteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-charcoal px-3 py-2 text-xs font-bold text-white transition hover:bg-charcoal/90"
                  >
                    Open live website <span aria-hidden="true">↗</span>
                  </a>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-grey-200 bg-cream/40 p-4">
              <p className="text-xs font-bold text-charcoal">Latest website build</p>
              <p className="mt-1 text-[11px] text-grey-600">
                {state?.latest_site_build
                  ? `Version ${state.latest_site_build.version} · ${state.latest_site_build.build_status}`
                  : "No website build is available yet."}
              </p>
            </div>
          </div>
        )}

        {activeTab === "approvals" && (
          <div className="space-y-5">
            {pendingApprovals.length === 0 && recentApprovals.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-grey-200 bg-cream/40 p-8 text-center">
                <div className="mx-auto flex size-10 items-center justify-center rounded-full bg-white text-grey-400 border border-grey-200">
                  <svg className="size-5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                    <path
                      fillRule="evenodd"
                      d="M16.704 5.29a1 1 0 010 1.42l-7.5 7.5a1 1 0 01-1.414 0l-3.5-3.5a1 1 0 111.414-1.42L8.5 12.086l6.793-6.796a1 1 0 011.411 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                </div>
                <p className="mt-3 text-sm font-bold text-charcoal">All caught up</p>
                <p className="mt-1 text-xs text-grey-600">
                  Whenever Abija needs your sign-off to publish assets or run an action, it will appear here.
                </p>
              </div>
            ) : (
              <>
                {pendingApprovals.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-orange-hover">
                      Needs Your OK ({pendingApprovals.length})
                    </p>
                    {pendingApprovals.map((item) => {
                      const isDeciding = approvalAction?.id === item.id
                      const isBusy = approvalAction !== null
                      const actionError = approvalErrors[item.id]
                      return (
                        <div
                          key={item.id}
                          className="rounded-2xl border border-orange/25 bg-orange-light/40 p-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-charcoal">{item.action_type}</p>
                              <p className="mt-1 text-xs leading-relaxed text-grey-600">{item.summary}</p>
                            </div>
                            <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-orange-hover border border-orange/20">
                              {approvalLabel ? approvalLabel(item) : "Needs Your OK"}
                            </span>
                          </div>
                          {isActionable && isActionable(item) && (
                            <div className="mt-3 flex items-center gap-2">
                              {item.decision === null && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onApprove?.(item)}
                                    disabled={isBusy}
                                    aria-busy={isDeciding}
                                    className="rounded-lg bg-success px-3 py-1.5 text-xs font-bold text-white transition hover:opacity-90 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    {isDeciding && approvalAction?.decision === "approved"
                                      ? "Approving…"
                                      : "Approve"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onReject?.(item)}
                                    disabled={isBusy}
                                    aria-busy={isDeciding}
                                    className="rounded-lg border border-grey-200 bg-white px-3 py-1.5 text-xs font-semibold text-charcoal transition hover:bg-grey-100 cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    {isDeciding && approvalAction?.decision === "rejected"
                                      ? "Rejecting…"
                                      : "Reject"}
                                  </button>
                                </>
                              )}
                              {item.decision === "approved" && item.execution_status === "failed" && (
                                <button
                                  type="button"
                                  onClick={() => onRetry?.(item.id)}
                                  className="rounded-lg bg-orange px-3 py-1.5 text-xs font-bold text-white transition hover:bg-orange-hover cursor-pointer"
                                >
                                  Retry
                                </button>
                              )}
                            </div>
                          )}
                          {actionError && (
                            <p
                              role="alert"
                              className="mt-2.5 rounded-lg border border-error/25 bg-error/5 px-2.5 py-1.5 text-[11px] font-medium text-error"
                            >
                              {actionError}
                            </p>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                {recentApprovals.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-grey-400">
                      Recent Decisions
                    </p>
                    {recentApprovals.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-start justify-between gap-3 rounded-2xl border border-grey-200 bg-cream/40 p-3.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-charcoal">{item.action_type}</p>
                          <p className="mt-0.5 text-[11px] text-grey-600">{item.summary}</p>
                        </div>
                        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-grey-600 border border-grey-200">
                          {approvalLabel ? approvalLabel(item) : "Done"}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Sticky Bottom Launch Bar */}
      <div className="shrink-0 border-t border-grey-200 bg-cream/40 px-5 py-4 lg:px-6">
        <button
          type="button"
          disabled={!isReady || isLaunching}
          onClick={onLaunch}
          className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition-all ${
            isReady
              ? "bg-orange text-white shadow-sm hover:bg-orange-hover active:scale-[0.99] cursor-pointer"
              : "bg-grey-200/80 text-grey-600 cursor-not-allowed"
          }`}
        >
          {isLaunching ? (
            <>
              <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
              <span>Generating Brand &amp; Website…</span>
            </>
          ) : isReady ? (
            <span>
              {websiteStatus === "Website generation failed"
                ? "Retry Website Generation"
                : "Launch Brand & Deploy Website"}
            </span>
          ) : (
            <span>Complete your brief in chat to unlock launch</span>
          )}
        </button>
        <p className="mt-2 text-center text-[11px] text-grey-500">
          Crafted by Abija · You approve every step before going live
        </p>
      </div>
    </div>
  );
}

function safeHttpUrl(value: string | null): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
