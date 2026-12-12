"use client"

import { useState } from "react"
import type { ExtractedBrandContext } from "../../hooks/use-abija-chat"
import type { WorkspaceState } from "@cre8ive/api-client"

interface BrandDeckProps {
  context: ExtractedBrandContext
  state?: WorkspaceState | null
  /** Launch (generate brand + website) — the Foundable “Hire Me” moment. */
  onLaunch?: () => void
  isLaunching?: boolean
  websiteStatus?: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * The brand as an object on the Build board: identity card (mark, palette,
 * type, vibe) + launch-readiness checklist + the one big launch action.
 * Extracted from the old BrandPreviewPane so Build can own a single board.
 */
export function BrandDeck({
  context,
  state,
  onLaunch,
  isLaunching = false,
  websiteStatus,
}: BrandDeckProps) {
  const [copiedHex, setCopiedHex] = useState<string | null>(null)

  const brandName = context.business_name || state?.business?.name || "Your Brand"
  const industry = context.industry || state?.business?.industry || "Industry not specified"
  const mood = context.mood || context.style_keywords?.join(", ") || "Style direction not set"
  const isReady = Boolean(context.ready_to_generate)
  const contextPalette = isRecord(context.palette) ? context.palette : null
  const rawPalette = contextPalette || state?.latest_brand_kit?.palette_json || {}
  const swatches = Object.entries(rawPalette)
    .filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" && /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(entry[1]),
    )
    .slice(0, 4)
    .map(([label, hex]) => ({ label, hex }))
  const primaryColor = swatches.find(({ label }) => label.toLowerCase() === "primary")?.hex
  const typography = Object.entries(state?.latest_brand_kit?.typography_json ?? {})
    .filter((entry): entry is [string, string] => typeof entry[1] === "string")
    .slice(0, 2)

  const handleCopyHex = (hex: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(hex).catch(() => {})
    }
    setCopiedHex(hex)
    window.setTimeout(() => setCopiedHex(null), 1500)
  }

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
      done: Boolean(
        state?.website?.deployment_url || state?.latest_site_build?.build_status === "published",
      ),
    },
  ]

  return (
    <div className="space-y-4">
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

        <h3 className="mt-4 text-2xl font-extrabold tracking-tight text-charcoal">{brandName}</h3>
        <p className="mt-1.5 text-xs leading-relaxed text-grey-600">
          {context.description ||
            state?.business?.description ||
            "No business description is available yet. Share your story with Abija to shape this brand."}
        </p>

        <div className="mt-5 border-t border-grey-200/70 pt-4">
          <div className="mb-2.5 flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-grey-600">Color System</p>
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
                  <span className="mt-1 block text-[10px] font-semibold text-grey-600">{swatch.label}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-grey-200 bg-cream/40 p-3 text-xs text-grey-500">
              Palette not added yet.
            </p>
          )}
        </div>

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

      <div className="rounded-2xl border border-grey-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-grey-600">Launch Readiness</p>
          <span className="text-[11px] font-semibold text-grey-600">
            {deliverables.filter((d) => d.done).length} / {deliverables.length} ready
          </span>
        </div>
        <ul className="mt-3 space-y-2">
          {deliverables.map((item) => (
            <li key={item.label} className="flex items-center gap-2.5 text-xs">
              <span
                className={`flex size-5 shrink-0 items-center justify-center rounded-full ${
                  item.done ? "bg-success/15 text-success" : "bg-grey-100 text-grey-400"
                }`}
              >
                {item.done ? (
                  <svg className="size-3" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                    <path
                      fillRule="evenodd"
                      d="M16.704 5.29a1 1 0 010 1.42l-3.5-3.5a1 1 0 111.414-1.42L8.5 12.086l6.793-6.796a1 1 0 011.411 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                ) : (
                  <span className="size-1.5 rounded-full bg-current" />
                )}
              </span>
              <span className={item.done ? "font-semibold text-charcoal" : "text-grey-600"}>{item.label}</span>
            </li>
          ))}
        </ul>
      </div>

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
      <p className="text-center text-[11px] text-grey-500">
        Crafted by Abija · You approve every step before going live
      </p>
    </div>
  )
}
