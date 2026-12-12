"use client"

import { useState, type FormEvent } from "react"

interface WorkspaceOnboardingProps {
  initialIdea?: string
  isSubmitting: boolean
  error: string | null
  onSubmit: (idea: string) => void
}

export function WorkspaceOnboarding({
  initialIdea = "",
  isSubmitting,
  error,
  onSubmit,
}: WorkspaceOnboardingProps) {
  const [businessIdea, setBusinessIdea] = useState(initialIdea)
  const [optionalDetails, setOptionalDetails] = useState("")
  const [step, setStep] = useState<1 | 2>(initialIdea.trim() ? 2 : 1)
  const [isCollapsed, setIsCollapsed] = useState(false)

  const submit = (includeOptionalDetails: boolean) => {
    const idea = businessIdea.trim()
    const details = includeOptionalDetails ? optionalDetails.trim() : ""
    const context = [
      idea ? `Business idea: ${idea}` : "",
      details ? `Additional details: ${details}` : "",
    ]
      .filter(Boolean)
      .join("\n\n")

    onSubmit(context)
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    submit(true)
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-charcoal/45 px-4 py-8 backdrop-blur-xs">
      <section
        aria-labelledby="workspace-onboarding-title"
        aria-modal="true"
        className="w-full max-w-xl overflow-hidden rounded-3xl border border-grey-200 bg-white text-charcoal shadow-[0_24px_70px_rgba(38,31,20,0.18)]"
        role="dialog"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-grey-200 bg-cream/60 px-6 py-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-orange-light px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.14em] text-orange-hover">
                Workspace Setup
              </span>
              <span className="text-xs font-medium text-grey-600">
                Step {step} of 2
              </span>
            </div>
            <h2
              id="workspace-onboarding-title"
              className="mt-2 text-xl font-extrabold tracking-tight text-charcoal"
            >
              Tell Abija about your business
            </h2>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setIsCollapsed((collapsed) => !collapsed)}
              className="rounded-lg p-2 text-grey-600 transition hover:bg-grey-100 hover:text-charcoal"
              aria-label={isCollapsed ? "Expand onboarding" : "Collapse onboarding"}
              aria-expanded={!isCollapsed}
            >
              <svg
                className={`size-4 transition-transform ${isCollapsed ? "" : "rotate-180"}`}
                viewBox="0 0 20 20"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="m5 7.5 5 5 5-5"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={() => submit(false)}
              disabled={isSubmitting}
              className="rounded-lg p-2 text-grey-600 transition hover:bg-grey-100 hover:text-charcoal disabled:opacity-50"
              aria-label="Skip onboarding details"
              title="Skip for now"
            >
              <svg className="size-4" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path
                  d="M6 6l8 8M14 6l-8 8"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="h-1 w-full bg-grey-100">
          <div
            className="h-full bg-orange transition-all duration-300"
            style={{ width: step === 1 ? "50%" : "100%" }}
          />
        </div>

        {!isCollapsed && (
          <form onSubmit={handleSubmit} className="p-6">
            <div className="rounded-2xl border border-grey-200 bg-cream/50 p-5 sm:p-6">
              {step === 1 ? (
                <label className="block text-sm font-bold text-charcoal">
                  What does your business do?
                  <span className="mt-1 block text-xs font-normal text-grey-600">
                    Share your product or service, who it’s for, and where you operate.
                  </span>
                  <textarea
                    autoFocus
                    required
                    maxLength={2000}
                    rows={4}
                    value={businessIdea}
                    onChange={(event) => setBusinessIdea(event.target.value)}
                    placeholder="Describe your business, what you offer, and who you serve."
                    className="mt-3 w-full resize-y rounded-xl border border-grey-200 bg-white px-4 py-3 text-sm text-charcoal placeholder:text-grey-400 outline-none transition focus:border-orange focus:ring-2 focus:ring-orange/20"
                  />
                </label>
              ) : (
                <label className="block text-sm font-bold leading-6 text-charcoal">
                  Target customers, channels, or brand preferences
                  <span className="mt-1 block text-xs font-normal text-grey-600">
                    Optional — mention your preferred colors, WhatsApp/social channels, or anything else Abija should know.
                  </span>
                  <input
                    autoFocus
                    maxLength={2000}
                    value={optionalDetails}
                    onChange={(event) => setOptionalDetails(event.target.value)}
                    placeholder="e.g. Lagos young professionals, WhatsApp & Instagram, warm earthy tones"
                    className="mt-3 w-full rounded-xl border border-grey-200 bg-white px-4 py-3 text-sm text-charcoal placeholder:text-grey-400 outline-none transition focus:border-orange focus:ring-2 focus:ring-orange/20"
                  />
                </label>
              )}

              {error && (
                <p
                  role="alert"
                  className="mt-4 rounded-xl border border-error/25 bg-error/5 px-3.5 py-2.5 text-xs font-medium text-error"
                >
                  {error}
                </p>
              )}
            </div>

            <div className="mt-5 flex items-center justify-between gap-4">
              <div
                className="flex items-center gap-2 text-xs font-semibold text-grey-600"
                aria-label={`Step ${step} of 2`}
              >
                <button
                  type="button"
                  disabled={step === 1 || isSubmitting}
                  onClick={() => setStep(1)}
                  aria-label="Previous step"
                  className="rounded-lg border border-grey-200 bg-white px-3 py-1.5 text-charcoal transition hover:bg-grey-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Back
                </button>
                <span className="px-1 text-grey-400">{step} / 2</span>
                <button
                  type="button"
                  disabled={step === 2 || !businessIdea.trim() || isSubmitting}
                  onClick={() => setStep(2)}
                  aria-label="Next step"
                  className="rounded-lg border border-grey-200 bg-white px-3 py-1.5 text-charcoal transition hover:bg-grey-100 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>

              {step === 1 ? (
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  disabled={!businessIdea.trim() || isSubmitting}
                  className="rounded-xl bg-orange px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  Continue
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-xl bg-orange px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? "Starting workspace…" : "Start with Abija"}
                </button>
              )}
            </div>
          </form>
        )}
      </section>
    </div>
  )
}
