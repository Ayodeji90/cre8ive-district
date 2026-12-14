"use client"

import { useEffect, useRef, useState } from "react"
import type { ExtractedBrandContext } from "../../hooks/use-abija-chat"
import type { WorkspaceState } from "@cre8ive/api-client"

export type BuildTool = "select" | "edit-text" | "swap-photo" | null

interface BuildViewProps {
  context: ExtractedBrandContext
  state?: WorkspaceState | null
  deployedUrl?: string | null
  previewUrl?: string | null
  websiteStatus?: string | null
  websiteError?: string | null
  websiteAttempts?: number
  websiteLastAttempt?: string | null
  publishEnabled?: boolean
  isLaunching?: boolean
  isPublishing?: boolean
  onLaunch?: () => void
  onPublish?: () => void
  /** Pin an instruction for Abija (prepended to the next chat message). */
  onPinInstruction?: (instruction: string) => void
  /** Open Abija chat after pinning (Build chat column / mobile sheet). */
  onOpenChat?: () => void
}

function safeHttpUrl(value: string | null | undefined): string | null {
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

/**
 * Foundable's Build: the website preview fills the screen, with in-place
 * tools — Select (point at a part → "What should change here?"), Edit text
 * (type in the preview, count changes, Send), and a working Publish gate.
 *
 * Honest adaptation: the generated site renders in a sandboxed iframe, so
 * pointer picks inside the frame can't be captured directly. Instead,
 * Select lets you describe the part ("the headline", "the hero photo") and
 * that instruction is pinned to Abija's chat — same outcome, truthful means.
 */
export function BuildView({
  context,
  state,
  deployedUrl = null,
  previewUrl = null,
  websiteStatus,
  websiteError,
  websiteAttempts = 0,
  websiteLastAttempt = null,
  publishEnabled = false,
  isLaunching = false,
  isPublishing = false,
  onLaunch,
  onPublish,
  onPinInstruction,
  onOpenChat,
}: BuildViewProps) {
  const [activeTool, setActiveTool] = useState<BuildTool>(null)
  const [toolbarsOpen, setToolbarsOpen] = useState(true)
  const [partDescription, setPartDescription] = useState("")
  const [photoDescription, setPhotoDescription] = useState("")
  const [textChanges, setTextChanges] = useState<Array<{ from: string; to: string }>>([])
  const [editDraft, setEditDraft] = useState<{ from: string; to: string } | null>(null)
  const [sentNote, setSentNote] = useState<string | null>(null)
  const [previewReloadKey, setPreviewReloadKey] = useState(0)
  const selectInputRef = useRef<HTMLInputElement>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)

  const brandName = context.business_name || state?.business?.name || "Your Brand"
  const liveSiteUrl = publishEnabled ? safeHttpUrl(deployedUrl) : null
  const sitePreviewUrl = safeHttpUrl(previewUrl)
  // Keep the newest private preview in view when a prior live version exists,
  // so the user reviews the exact build they are about to publish.
  const frameUrl = sitePreviewUrl || liveSiteUrl
  const palette = isRecord(context.palette) ? context.palette : state?.latest_brand_kit?.palette_json ?? {}
  const primaryColor =
    typeof palette.primary === "string" && /^#/.test(palette.primary) ? palette.primary : undefined

  useEffect(() => {
    if (activeTool === "select") selectInputRef.current?.focus()
    if (activeTool === "swap-photo") photoInputRef.current?.focus()
  }, [activeTool])

  useEffect(() => {
    if (!liveSiteUrl && !sitePreviewUrl) return
    setPreviewReloadKey((key) => key + 1)
  }, [liveSiteUrl, sitePreviewUrl])

  const pinAndOpenChat = (instruction: string) => {
    onPinInstruction?.(instruction)
    setSentNote("Sent to Abija — it’s pinned above your message box in chat.")
    setActiveTool(null)
    onOpenChat?.()
  }

  const sendSelect = () => {
    const part = partDescription.trim()
    if (!part) return
    pinAndOpenChat(`On my website preview, change ${part}.`)
    setPartDescription("")
  }

  const sendPhotoSwap = () => {
    const description = photoDescription.trim()
    if (!description) return
    pinAndOpenChat(`On my website preview, replace the hero photo with: ${description}.`)
    setPhotoDescription("")
  }

  const sendTextChanges = () => {
    if (textChanges.length === 0) return
    const summary = textChanges.map((change) => `Change “${change.from}” to “${change.to}”`).join("; ")
    pinAndOpenChat(`On my website preview: ${summary}.`)
    setTextChanges([])
    setEditDraft(null)
  }

  const addTextChange = () => {
    if (!editDraft || !editDraft.from.trim() || !editDraft.to.trim()) return
    setTextChanges((changes) => [...changes, { from: editDraft.from.trim(), to: editDraft.to.trim() }])
    setEditDraft(null)
  }

  const toolButtonClass = (tool: Exclude<BuildTool, null>) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
      activeTool === tool
        ? "bg-orange text-white shadow-xs"
        : "border border-grey-200 bg-white text-charcoal hover:border-orange hover:text-orange-hover"
    }`

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Build header: website identity + live state */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-grey-200 bg-cream/40 px-4 py-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-grey-400">Build</p>
          <p className="truncate text-sm font-bold text-charcoal">
            {brandName} <span className="font-normal text-grey-500">website</span>
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
            liveSiteUrl
              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20"
              : sitePreviewUrl
                ? "bg-blue-50 text-blue-700 ring-1 ring-blue-600/20"
                : websiteStatus?.toLowerCase().includes("queued")
                  ? "bg-amber-50 text-amber-700 ring-1 ring-amber-600/20"
                  : "bg-grey-100 text-grey-600"
          }`}
          aria-live="polite"
        >
          {liveSiteUrl
            ? "Live"
            : sitePreviewUrl
              ? publishEnabled
                ? "Preview — not live yet"
                : "Private preview"
              : websiteStatus ?? "Not built yet"}
        </span>
        {frameUrl && (
          <button
            type="button"
            onClick={() => setPreviewReloadKey((key) => key + 1)}
            className="ml-auto rounded-lg border border-grey-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-charcoal transition hover:bg-grey-100 cursor-pointer"
          >
            ↻ Refresh preview
          </button>
        )}
        {liveSiteUrl && (
          <a
            href={liveSiteUrl}
            target="_blank"
            rel="noreferrer"
            className={`inline-flex items-center gap-1.5 rounded-lg bg-charcoal px-3 py-1.5 text-xs font-bold text-white transition hover:bg-charcoal/90 ${frameUrl ? "" : "ml-auto"}`}
          >
            Visit site <span aria-hidden="true">↗</span>
          </a>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* Preview frame */}
        <div className="overflow-hidden rounded-2xl border border-grey-200 bg-white shadow-[0_6px_24px_rgba(38,31,20,0.05)] m-4 mb-0">
          <div className="flex items-center gap-2 border-b border-grey-200 bg-cream/70 px-3.5 py-2.5">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="size-2.5 rounded-full bg-grey-200" />
              <span className="size-2.5 rounded-full bg-grey-200" />
              <span className="size-2.5 rounded-full bg-grey-200" />
            </div>
            <div className="flex-1 truncate rounded-md border border-grey-200 bg-white px-2.5 py-1 font-mono text-[11px] text-grey-600">
            {liveSiteUrl || sitePreviewUrl || "No website preview yet"}
            </div>
          </div>

          {frameUrl ? (
            <iframe
              key={`${frameUrl}-${previewReloadKey}`}
              title={`${brandName} website preview`}
              src={frameUrl}
              loading="lazy"
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-forms"
              className="h-[min(58vh,620px)] min-h-[340px] w-full bg-white"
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
                    ? publishEnabled
                      ? "Abija is generating and deploying your brand-matched pages…"
                      : "Abija is generating your private website preview…"
                    : websiteStatus || "Waiting for your brand brief to finish in chat."}
                </p>
                {websiteError && (
                  <p role="alert" className="mt-3 rounded-xl border border-error/25 bg-error/5 px-3 py-2 text-xs font-medium text-error">
                    {websiteError}
                  </p>
                )}
                {websiteAttempts > 0 && !liveSiteUrl && (
                  <p className="mt-3 text-[11px] text-grey-500" title={websiteLastAttempt || undefined}>
                    Build attempt {websiteAttempts}
                    {websiteLastAttempt ? ` · ${new Date(websiteLastAttempt).toLocaleString()}` : ""}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Website tools (desktop/tablet pattern; hidden on small phones — use chat) */}
        <section aria-label="Website tools" className="m-4 mt-3 hidden sm:block">
          {toolbarsOpen ? (
            <div className="rounded-2xl border border-grey-200 bg-cream/40 p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-grey-400">Website tools</p>
                <button type="button" onClick={() => setActiveTool(activeTool === "select" ? null : "select")} className={toolButtonClass("select")} aria-pressed={activeTool === "select"}>
                  ◎ Select
                </button>
                <button type="button" onClick={() => setActiveTool(activeTool === "edit-text" ? null : "edit-text")} className={toolButtonClass("edit-text")} aria-pressed={activeTool === "edit-text"}>
                  ✎ Edit text
                </button>
                <button type="button" onClick={() => setActiveTool(activeTool === "swap-photo" ? null : "swap-photo")} className={toolButtonClass("swap-photo")} aria-pressed={activeTool === "swap-photo"}>
                  ▦ Swap photo
                </button>
                <button
                  type="button"
                  onClick={() => setToolbarsOpen(false)}
                  className="ml-auto text-[11px] font-semibold text-grey-500 transition hover:text-charcoal cursor-pointer"
                >
                  Minimize tools
                </button>
              </div>

              {activeTool === "select" && (
                <div className="mt-3 flex flex-col gap-2 rounded-xl border border-orange/25 bg-white p-3 sm:flex-row sm:items-center">
                  <label className="shrink-0 text-xs font-bold text-charcoal" htmlFor="build-select-input">
                    What should change here?
                  </label>
                  <input
                    id="build-select-input"
                    ref={selectInputRef}
                    value={partDescription}
                    onChange={(event) => setPartDescription(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        sendSelect()
                      }
                      if (event.key === "Escape") setActiveTool(null)
                    }}
                    placeholder="e.g. the headline, the hero photo, the footer"
                    className="h-10 flex-1 rounded-lg border border-grey-200 bg-cream/40 px-3 text-sm text-charcoal placeholder:text-grey-400 outline-none focus:border-orange focus:ring-2 focus:ring-orange/20"
                  />
                  <button
                    type="button"
                    disabled={!partDescription.trim()}
                    onClick={sendSelect}
                    className="rounded-lg bg-orange px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-orange-hover disabled:opacity-50 cursor-pointer"
                  >
                    Send to Abija →
                  </button>
                </div>
              )}

              {activeTool === "edit-text" && (
                <div className="mt-3 rounded-xl border border-orange/25 bg-white p-3">
                  <p className="text-xs text-grey-600">
                    Type the words you see now and what they should become. Abija applies them to the next build.
                  </p>
                  <div className="mt-2.5 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <input
                      aria-label="Current words on the page"
                      value={editDraft?.from ?? ""}
                      onChange={(event) => setEditDraft((draft) => ({ from: event.target.value, to: draft?.to ?? "" }))}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") setActiveTool(null)
                      }}
                      placeholder="Current words, e.g. Welcome to Lagos Coffee"
                      className="h-10 rounded-lg border border-grey-200 bg-cream/40 px-3 text-sm text-charcoal placeholder:text-grey-400 outline-none focus:border-orange focus:ring-2 focus:ring-orange/20"
                    />
                    <input
                      aria-label="New words"
                      value={editDraft?.to ?? ""}
                      onChange={(event) => setEditDraft((draft) => ({ from: draft?.from ?? "", to: event.target.value }))}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault()
                          addTextChange()
                        }
                        if (event.key === "Escape") setActiveTool(null)
                      }}
                      placeholder="New words, e.g. Roasted here in Lagos"
                      className="h-10 rounded-lg border border-grey-200 bg-cream/40 px-3 text-sm text-charcoal placeholder:text-grey-400 outline-none focus:border-orange focus:ring-2 focus:ring-orange/20"
                    />
                    <button
                      type="button"
                      disabled={!editDraft?.from.trim() || !editDraft?.to.trim()}
                      onClick={addTextChange}
                      className="rounded-lg border border-grey-200 bg-white px-3.5 py-2.5 text-xs font-bold text-charcoal transition hover:bg-grey-100 disabled:opacity-50 cursor-pointer"
                    >
                      Add change
                    </button>
                  </div>
                  {textChanges.length > 0 && (
                    <ul className="mt-2.5 space-y-1.5">
                      {textChanges.map((change, index) => (
                        <li key={`${change.from}-${index}`} className="flex items-center gap-2 rounded-lg border border-dashed border-orange/40 bg-orange-light/40 px-2.5 py-1.5 text-xs text-charcoal">
                          <span className="min-w-0 flex-1 truncate">
                            <span className="line-through opacity-60">{change.from}</span> → <strong>{change.to}</strong>
                          </span>
                          <button
                            type="button"
                            aria-label={`Remove change: ${change.from}`}
                            onClick={() => setTextChanges((changes) => changes.filter((_, i) => i !== index))}
                            className="shrink-0 font-bold text-orange-hover cursor-pointer"
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-grey-100 pt-3">
                    <span className="text-xs font-semibold text-charcoal">
                      {textChanges.length} text change{textChanges.length === 1 ? "" : "s"}
                    </span>
                    <button
                      type="button"
                      disabled={textChanges.length === 0}
                      onClick={() => {
                        setTextChanges([])
                        setEditDraft(null)
                      }}
                      className="rounded-lg border border-grey-200 bg-white px-3 py-1.5 text-xs font-semibold text-charcoal transition hover:bg-grey-100 disabled:opacity-50 cursor-pointer"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      disabled={textChanges.length === 0}
                      onClick={sendTextChanges}
                      className="ml-auto rounded-lg bg-orange px-4 py-2 text-xs font-bold text-white transition hover:bg-orange-hover disabled:opacity-50 cursor-pointer"
                    >
                      Send to Abija
                    </button>
                  </div>
                </div>
              )}

              {activeTool === "swap-photo" && (
                <div className="mt-3 flex flex-col gap-2 rounded-xl border border-orange/25 bg-white p-3 sm:flex-row sm:items-center">
                  <label className="shrink-0 text-xs font-bold text-charcoal" htmlFor="build-photo-input">
                    Describe the new photo
                  </label>
                  <input
                    id="build-photo-input"
                    ref={photoInputRef}
                    value={photoDescription}
                    onChange={(event) => setPhotoDescription(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        sendPhotoSwap()
                      }
                      if (event.key === "Escape") setActiveTool(null)
                    }}
                    placeholder="e.g. a barista pouring latte art, warm morning light"
                    className="h-10 flex-1 rounded-lg border border-grey-200 bg-cream/40 px-3 text-sm text-charcoal placeholder:text-grey-400 outline-none focus:border-orange focus:ring-2 focus:ring-orange/20"
                  />
                  <button
                    type="button"
                    disabled={!photoDescription.trim()}
                    onClick={sendPhotoSwap}
                    className="rounded-lg bg-orange px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-orange-hover disabled:opacity-50 cursor-pointer"
                  >
                    Generate with Abija →
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setToolbarsOpen(true)}
              className="rounded-xl border border-grey-200 bg-white px-3.5 py-2 text-xs font-bold text-charcoal transition hover:border-orange hover:text-orange-hover cursor-pointer"
            >
              Edit website tools
            </button>
          )}

          {sentNote && (
            <p role="status" className="mt-2.5 rounded-lg border border-success/25 bg-success/5 px-3 py-2 text-[11px] font-medium text-success">
              {sentNote}
            </p>
          )}
        </section>

        {/* Latest build facts */}
        <div className="mx-4 mb-4 rounded-2xl border border-grey-200 bg-cream/40 p-4">
          <p className="text-xs font-bold text-charcoal">Latest website build</p>
          <p className="mt-1 text-[11px] text-grey-600">
            {state?.latest_site_build
              ? `Version ${state.latest_site_build.version} · ${(!publishEnabled && state.latest_site_build.build_status === "published") ? "Private preview" : state.latest_site_build.build_status}${liveSiteUrl ? " · Live" : sitePreviewUrl ? (publishEnabled ? " · Preview" : " · Private preview") : ""}`
              : "No website build is available yet."}
          </p>
          <p className="mt-1 text-[11px] text-grey-500">
            {publishEnabled
              ? "Nothing reaches visitors until you publish."
              : "This website is a private preview and cannot be published in this version."}
          </p>
        </div>
      </div>

      {publishEnabled ? <div className="shrink-0 border-t border-grey-200 bg-cream/40 px-4 py-4">
        <button
          type="button"
          disabled={
            isLaunching || isPublishing ||
            (!sitePreviewUrl && !liveSiteUrl && !websiteStatus?.toLowerCase().includes("fail"))
          }
          onClick={sitePreviewUrl ? onPublish : onLaunch}
          className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition-all ${
            !isLaunching && !isPublishing &&
            (sitePreviewUrl || liveSiteUrl || websiteStatus?.toLowerCase().includes("fail"))
              ? "bg-orange text-white shadow-sm hover:bg-orange-hover active:scale-[0.99] cursor-pointer"
              : "bg-grey-200/80 text-grey-600 cursor-not-allowed"
          }`}
        >
          {isPublishing || isLaunching ? (
            <>
              <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
              <span>{isPublishing ? "Publishing your website…" : "Preparing your website…"}</span>
            </>
          ) : sitePreviewUrl ? (
            <span>Publish website</span>
          ) : liveSiteUrl ? (
            <span>Build a new version</span>
          ) : websiteStatus?.toLowerCase().includes("fail") ? (
            <span>Retry website build</span>
          ) : (
            <span>Publish when your preview is ready</span>
          )}
        </button>
        <p className="mt-2 text-center text-[11px] text-grey-500">
          {liveSiteUrl
            ? "Your website is live — republishing updates it for visitors."
            : sitePreviewUrl
              ? "Preview is private. Publish to put it on your address."
              : "Crafted by Abija · You approve every step before going live"}
        </p>
      </div> : <div className="shrink-0 border-t border-grey-200 bg-cream/40 px-4 py-4">
        <button
          type="button"
          disabled={isLaunching || (!sitePreviewUrl && !websiteStatus?.toLowerCase().includes("fail"))}
          onClick={onLaunch}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange px-4 text-sm font-bold text-white transition hover:bg-orange-hover disabled:bg-grey-200 disabled:text-grey-600"
        >
          {isLaunching ? "Preparing your preview…" : sitePreviewUrl ? "Build another preview" : "Create website preview"}
        </button>
        <p className="mt-2 text-center text-[11px] text-grey-500">
          Private preview only · Nothing is published to a public address.
        </p>
      </div>}
    </div>
  )
}
