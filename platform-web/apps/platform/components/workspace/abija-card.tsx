"use client"

import type { AgentRun } from "@cre8ive/api-client"
import { AbijaAvatar } from "../chat/abija-avatar"

interface AbijaCardProps {
  businessName?: string | null
  isConnected: boolean
  isThinking: boolean
  activeRuns: AgentRun[]
  credits?: number | null
  onMessageAbija: () => void
  onTopUp?: () => void
}

/**
 * Foundable puts Ted's card on Home: who he is, what he's doing or waiting
 * for, Pause**, and the weekly bar. Ours is Abija's card — goal, live
 * status, activity (active runs), and the credit bar with refill copy.
 * (**No pause control exists for Abija runs yet; status is read-only.)
 */
export function AbijaCard({
  businessName,
  isConnected,
  isThinking,
  activeRuns,
  credits,
  onMessageAbija,
  onTopUp,
}: AbijaCardProps) {
  const working = isThinking || activeRuns.length > 0
  const statusLine = !isConnected
    ? "Reconnecting…"
    : working
      ? activeRuns[0]
        ? `Working on: ${activeRuns[0].goal}`
        : "Working on your request…"
      : "Ready when you are"

  return (
    <section
      aria-label="Abija at work"
      className="overflow-hidden rounded-3xl border border-grey-200 bg-white shadow-[0_6px_24px_rgba(38,31,20,0.05)]"
    >
      <div className="flex items-start gap-3.5 p-5">
        <AbijaAvatar size="lg" isThinking={working} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-extrabold tracking-tight text-charcoal">Abija</h2>
            <span className="rounded-full bg-orange-light px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.12em] text-orange-hover">
              Your brand partner
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                !isConnected
                  ? "bg-warning/15 text-warning"
                  : working
                    ? "bg-orange-light text-orange-hover"
                    : "bg-success/10 text-success"
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${
                  !isConnected ? "bg-warning animate-pulse" : working ? "bg-orange animate-pulse" : "bg-success"
                }`}
                aria-hidden="true"
              />
              {!isConnected ? "Reconnecting" : working ? "Working" : "Ready"}
            </span>
          </div>
          <p className="mt-1 line-clamp-2 text-sm text-grey-600" aria-live="polite">
            {statusLine}
            {businessName ? (
              <>
                {" "}
                for <span className="font-semibold text-charcoal">{businessName}</span>
              </>
            ) : null}
          </p>
        </div>
      </div>

      {activeRuns.length > 0 && (
        <div className="border-t border-grey-100 px-5 py-3">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-grey-400">Activity</p>
          <ul className="mt-2 space-y-2">
            {activeRuns.slice(0, 3).map((run) => (
              <li key={run.id} className="flex items-start gap-2.5 text-xs">
                <span className="mt-1 size-2 shrink-0 animate-pulse rounded-full bg-orange" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-charcoal">{run.goal}</span>
                  <span className="text-[10px] capitalize text-grey-500">
                    {run.status.replaceAll("_", " ")}
                    {run.credits_used > 0 ? ` · ${run.credits_used} credits used` : ""}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-grey-100 bg-cream/40 px-5 py-3.5">
        <button
          type="button"
          onClick={onMessageAbija}
          className="rounded-xl bg-orange px-4 py-2.5 text-xs font-bold text-white transition hover:bg-orange-hover cursor-pointer"
        >
          Message Abija
        </button>
        {typeof credits === "number" && (
          <span className="inline-flex items-center gap-2 text-xs text-grey-600">
            <span>
              <strong className="text-charcoal">{credits.toLocaleString()}</strong> credits
            </span>
            {onTopUp && (
              <button
                type="button"
                onClick={onTopUp}
                className="font-bold text-orange-hover transition hover:underline cursor-pointer"
              >
                Top up +
              </button>
            )}
          </span>
        )}
        <span className="ml-auto hidden text-[11px] text-grey-400 sm:inline">
          Abija does the work — you approve what goes live.
        </span>
      </div>
    </section>
  )
}
