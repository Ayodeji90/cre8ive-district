"use client"

import type { WorkspaceState } from "@cre8ive/api-client"
import type { WorkspaceHomeStatus } from "./workspace-home"

interface WorkspaceDetailsRailProps {
  state: WorkspaceState | null
  status: WorkspaceHomeStatus
  websiteStatus: string | null
  deployedUrl: string | null
  pendingApprovalCount: number
  activeRunCount: number
}

function colorEntries(value: Record<string, unknown> | undefined) {
  if (!value) return []

  return Object.entries(value)
    .filter(
      ([, color]) =>
        typeof color === "string" && /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(color),
    )
    .slice(0, 5)
    .map(([label, color]) => ({ label, color: color as string }))
}

function readableStatus(value: string) {
  return value
    .replace(/^Website\s+/i, "")
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

export function WorkspaceDetailsRail({
  state,
  status,
  websiteStatus,
  deployedUrl,
  pendingApprovalCount,
  activeRunCount,
}: WorkspaceDetailsRailProps) {
  const isReady = status === "ready" && state !== null
  const brandKit = isReady ? state.latest_brand_kit : null
  const palette = colorEntries(brandKit?.palette_json)
  const typography = brandKit?.typography_json
    ? Object.entries(brandKit.typography_json)
        .filter((entry): entry is [string, string] => typeof entry[1] === "string")
        .slice(0, 2)
    : []
  const logoCount = (brandKit?.logo_svg ? 1 : 0) + (brandKit?.logo_urls.length ?? 0)
  const isLive = isReady && Boolean(deployedUrl)
  const websiteFailed = Boolean(websiteStatus && /fail/i.test(websiteStatus))

  // What we show in place of a value we do not have. Never a negative claim:
  // "Nothing pending" while the state request is in flight or failed would tell
  // a user with a real approval that there is nothing to review.
  const unknown = "—"
  const pendingNote =
    status === "loading"
      ? "Loading workspace details…"
      : status === "error"
        ? "Workspace details didn’t load."
        : "No workspace selected yet."

  return (
    <aside
      aria-label="Brand vault and operations"
      aria-busy={status === "loading"}
      className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto border-l border-white/10 bg-[#151619] p-3 text-white sm:p-4"
    >
      <section className="rounded-2xl border border-white/10 bg-[#1B1C20] p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Brand Vault</h2>
            <p className="mt-1 text-[11px] text-zinc-400">Generated resources</p>
          </div>
          {brandKit && (
            <span className="rounded-full border border-white/10 px-2 py-1 text-[10px] text-zinc-300">
              v{brandKit.version}
            </span>
          )}
        </div>

        {brandKit && isReady ? (
          <>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="flex min-h-20 flex-col justify-between rounded-xl border border-white/10 bg-[#101114] p-3">
                <span className="text-lg font-semibold text-zinc-300" aria-hidden="true">
                  {state.business.name.slice(0, 1).toUpperCase() || "B"}
                </span>
                <span className="text-[10px] text-zinc-400">
                  {logoCount > 0 ? `${logoCount} logo asset${logoCount === 1 ? "" : "s"}` : "Logo not added"}
                </span>
              </div>
              <div className="flex min-h-20 flex-col justify-between rounded-xl border border-white/10 bg-[#101114] p-3">
                <span className="text-xl font-medium text-zinc-300">Aa</span>
                <span className="text-[10px] text-zinc-400">
                  {typography.length > 0 ? "Font pairs" : "Fonts not added"}
                </span>
              </div>
            </div>

            {palette.length > 0 ? (
              <div className="mt-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                  Color palette
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {palette.map(({ label, color }) => (
                    <span
                      key={label}
                      className="size-7 rounded-full border border-white/15"
                      style={{ backgroundColor: color }}
                      title={`${label}: ${color}`}
                      aria-label={`${label} color ${color}`}
                    />
                  ))}
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-zinc-400">Palette will appear when it is added to the brand kit.</p>
            )}

            {typography.length > 0 && (
              <div className="mt-4 border-t border-white/10 pt-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-400">
                  Typography
                </p>
                <div className="mt-2 space-y-1">
                  {typography.map(([role, font]) => (
                    <p key={role} className="flex justify-between gap-3 text-xs">
                      <span className="capitalize text-zinc-400">{role}</span>
                      <span className="truncate text-zinc-200">{font}</span>
                    </p>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-white/15 bg-[#101114] p-4">
            <p className="text-xs font-medium text-zinc-300">
              {isReady ? "Your brand resources will appear here" : pendingNote}
            </p>
            {isReady && (
              <p className="mt-1 text-[11px] leading-5 text-zinc-400">
                Abija will collect your brief before a brand kit is created.
              </p>
            )}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-white/10 bg-[#1B1C20] p-4">
        <div>
          <h2 className="text-sm font-semibold">Operations</h2>
          <p className="mt-1 text-[11px] text-zinc-400">
            {isReady ? "Status from this workspace" : "Waiting for workspace data"}
          </p>
        </div>

        <div className="mt-4 space-y-3">
          <StatusRow
            label="Website"
            value={isReady ? readableStatus(websiteStatus ?? "Not started") : unknown}
            tone={isLive ? "good" : websiteFailed ? "attention" : "neutral"}
          />
          <StatusRow
            label="Approvals"
            value={
              isReady
                ? pendingApprovalCount > 0
                  ? `${pendingApprovalCount} need your OK`
                  : "Nothing pending"
                : unknown
            }
            tone={isReady && pendingApprovalCount > 0 ? "attention" : "neutral"}
          />
          <StatusRow
            label="Active tasks"
            value={isReady ? (activeRunCount > 0 ? `${activeRunCount} running` : "No tasks running") : unknown}
            tone={isReady && activeRunCount > 0 ? "attention" : "neutral"}
          />
        </div>

        {!isReady && (
          <p role="status" className="mt-3 text-[11px] leading-5 text-zinc-400">
            {pendingNote}
          </p>
        )}
      </section>
    </aside>
  )
}

function StatusRow({
  label,
  value,
  tone = "neutral",
}: {
  label: string
  value: string
  tone?: "good" | "attention" | "neutral"
}) {
  const dotClass =
    tone === "good" ? "bg-emerald-400" : tone === "attention" ? "bg-amber-400" : "bg-zinc-500"

  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="text-zinc-400">{label}</span>
      <span className="inline-flex items-center gap-1.5 text-right text-zinc-200">
        <span className={`size-1.5 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
        {value}
      </span>
    </div>
  )
}
