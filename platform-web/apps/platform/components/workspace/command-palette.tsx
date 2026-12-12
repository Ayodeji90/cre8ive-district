"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import type { Business } from "@cre8ive/api-client"

export interface PaletteCommand {
  id: string
  label: string
  hint?: string
  group: string
  keywords?: string
  run: () => void
}

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  commands: PaletteCommand[]
  businesses?: Business[]
  currentBusinessId?: string | null
  onSelectBusiness?: (businessId: string) => void
  onCreateBusiness?: () => void
  deployedUrl?: string | null
}

/**
 * ⌘K search over workspace commands, businesses and destinations — the
 * Foundable pattern of one search box that reaches the whole product
 * (chats, files, pages) from anywhere.
 */
export function CommandPalette({
  open,
  onOpenChange,
  commands,
  businesses = [],
  currentBusinessId = null,
  onSelectBusiness,
  onCreateBusiness,
  deployedUrl = null,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("")
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery("")
    setActiveIndex(0)
    // Focus after paint so the dialog is interactive immediately.
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  const entries = useMemo(() => {
    const list: Array<{
      key: string
      label: string
      hint?: string
      group: string
      run: () => void
    }> = commands.map((c) => ({
      key: `cmd-${c.id}`,
      label: c.label,
      hint: c.hint,
      group: c.group,
      run: c.run,
    }))
    for (const business of businesses) {
      list.push({
        key: `biz-${business.id}`,
        label: business.name,
        hint: business.id === currentBusinessId ? "Current business" : business.industry || undefined,
        group: "Businesses",
        run: () => onSelectBusiness?.(business.id),
      })
    }
    if (onCreateBusiness) {
      list.push({
        key: "biz-new",
        label: "New business workspace",
        group: "Businesses",
        run: onCreateBusiness,
      })
    }
    if (deployedUrl) {
      list.push({
        key: "nav-live-site",
        label: "Open your live website",
        hint: deployedUrl,
        group: "Go to",
        run: () => window.open(deployedUrl, "_blank", "noopener,noreferrer"),
      })
    }
    const q = query.trim().toLowerCase()
    if (!q) return list
    return list.filter((entry) =>
      `${entry.label} ${entry.hint ?? ""} ${entry.group}`.toLowerCase().includes(q),
    )
  }, [commands, businesses, currentBusinessId, onSelectBusiness, onCreateBusiness, deployedUrl, query])

  useEffect(() => {
    setActiveIndex(0)
  }, [query, open])

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" })
  }, [activeIndex])

  if (!open) return null

  const close = () => onOpenChange(false)

  const runEntry = (index: number) => {
    const entry = entries[index]
    if (!entry) return
    close()
    entry.run()
  }

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault()
      close()
    } else if (event.key === "ArrowDown") {
      event.preventDefault()
      setActiveIndex((current) => Math.min(current + 1, Math.max(entries.length - 1, 0)))
    } else if (event.key === "ArrowUp") {
      event.preventDefault()
      setActiveIndex((current) => Math.max(current - 1, 0))
    } else if (event.key === "Enter") {
      event.preventDefault()
      runEntry(activeIndex)
    }
  }

  const groups: string[] = []
  for (const entry of entries) {
    if (!groups.includes(entry.group)) groups.push(entry.group)
  }

  return (
    <div
      className="fixed inset-0 z-[120] flex items-start justify-center bg-charcoal/45 px-4 pt-[12vh] backdrop-blur-xs"
      role="presentation"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search Cre8ive District"
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-grey-200 bg-white shadow-[0_24px_70px_rgba(38,31,20,0.22)]"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 border-b border-grey-200 px-4">
          <svg
            className="size-4 shrink-0 text-grey-400"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search actions, businesses, pages…"
            aria-label="Search actions, businesses and pages"
            className="h-12 flex-1 bg-transparent text-sm text-charcoal placeholder:text-grey-400 focus:outline-none"
          />
          <kbd className="hidden shrink-0 rounded-md border border-grey-200 bg-cream/60 px-1.5 py-0.5 text-[10px] font-bold text-grey-600 sm:inline">
            ESC
          </kbd>
        </div>

        <ul ref={listRef} role="listbox" aria-label="Search results" className="max-h-[50vh] overflow-y-auto p-2">
          {entries.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs text-grey-600">
              Nothing matches “{query}”. Try “brand”, “website” or a business name.
            </li>
          ) : (
            groups.map((group) => (
              <li key={group}>
                <p className="px-2.5 pb-1 pt-2.5 text-[10px] font-bold uppercase tracking-[0.14em] text-grey-400">
                  {group}
                </p>
                <ul>
                  {entries
                    .map((entry, index) => ({ entry, index }))
                    .filter(({ entry }) => entry.group === group)
                    .map(({ entry, index }) => (
                      <li key={entry.key}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={index === activeIndex}
                          data-index={index}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => runEntry(index)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition cursor-pointer ${
                            index === activeIndex
                              ? "bg-orange-light font-semibold text-charcoal"
                              : "text-charcoal hover:bg-cream/60"
                          }`}
                        >
                          <span className="min-w-0 truncate">{entry.label}</span>
                          {entry.hint && (
                            <span className="shrink-0 truncate text-[11px] font-normal text-grey-500">
                              {entry.hint}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                </ul>
              </li>
            )))}
        </ul>

        <div className="flex items-center justify-between border-t border-grey-100 bg-cream/40 px-4 py-2 text-[11px] text-grey-500">
          <span>
            <kbd className="font-bold">↑↓</kbd> to move · <kbd className="font-bold">↵</kbd> to open
          </span>
          <Link href="/" className="font-semibold text-orange-hover hover:underline" onClick={close}>
            Cre8ive District home
          </Link>
        </div>
      </div>
    </div>
  )
}
