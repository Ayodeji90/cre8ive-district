"use client"

import { useState, type FormEvent } from "react"

interface WorkspaceOnboardingProps {
  initialIdea?: string
  isSubmitting: boolean
  error: string | null
  onSubmit: (idea: string) => void
}

type StartChoice = "idea" | "website" | "surprise"

/**
 * First-run welcome, Foundable pattern / Cre8ive copy:
 * three ways to start (I have an idea / I have a website / Surprise me),
 * then the idea in one sentence, then a look choice (Warm / Clean) that
 * seeds the brand vibe, then Home opens and Abija starts working.
 */
export function WorkspaceOnboarding({
  initialIdea = "",
  isSubmitting,
  error,
  onSubmit,
}: WorkspaceOnboardingProps) {
  const carriedIdea = initialIdea.trim()
  const [stage, setStage] = useState<"choice" | "idea" | "look">(
    carriedIdea ? "idea" : "choice",
  )
  const [choice, setChoice] = useState<StartChoice>("idea")
  const [businessIdea, setBusinessIdea] = useState(carriedIdea)
  const [look, setLook] = useState<"warm" | "clean">("warm")
  const [step, setStep] = useState<1 | 2>(carriedIdea ? 2 : 1)

  const isWebsiteChoice = choice === "website"
  const lookLabel = look === "warm" ? "Warm & bold" : "Clean & minimal"

  const submit = () => {
    const idea = businessIdea.trim()
    const context = [
      isWebsiteChoice
        ? `Existing website to build on: ${idea}`
        : `Business idea: ${idea}`,
      isWebsiteChoice
        ? "Build on this existing website; do not replace it unless I ask."
        : "Help me turn this idea into a brand and website I can launch.",
      `Preferred look: ${lookLabel}`,
    ]
      .filter(Boolean)
      .join("\n\n")

    onSubmit(context)
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    submit()
  }

  const chooseSurprise = () => {
    setChoice("surprise")
    setBusinessIdea(
      "Surprise me — pick a simple, profitable small business I can start and shape a brand and website for it.",
    )
    setStage("look")
    setStep(2)
  }

  const stepLabel = stage === "choice" ? "Step 1 of 3" : stage === "idea" ? "Step 2 of 3" : "Step 3 of 3"

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-charcoal/45 px-4 py-8 backdrop-blur-xs">
      <section
        aria-labelledby="workspace-onboarding-title"
        aria-modal="true"
        className="w-full max-w-xl overflow-hidden rounded-3xl border border-grey-200 bg-white text-charcoal shadow-[0_24px_70px_rgba(38,31,20,0.18)]"
        role="dialog"
      >
        <div className="border-b border-grey-200 bg-cream/60 px-6 py-5">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-orange-light px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.14em] text-orange-hover">
              Let’s get started
            </span>
            <span className="text-xs font-medium text-grey-600" aria-label={stepLabel}>
              {stepLabel}
            </span>
          </div>
          <h2
            id="workspace-onboarding-title"
            className="mt-2 text-xl font-extrabold tracking-tight text-charcoal"
          >
            {stage === "choice"
              ? "How would you like to start?"
              : stage === "idea"
                ? isWebsiteChoice
                  ? "What’s your website address?"
                  : "Tell Abija your idea"
                : "Choose your look"}
          </h2>
          {stage === "idea" && !isWebsiteChoice && (
            <p className="mt-1 text-xs leading-5 text-grey-600">
              One sentence is plenty — what you’ll sell and who it’s for.
            </p>
          )}
          {stage === "look" && (
            <p className="mt-1 text-xs leading-5 text-grey-600">
              This seeds your brand direction. Abija will refine it with you in chat.
            </p>
          )}
        </div>

        <div className="h-1 w-full bg-grey-100">
          <div
            className="h-full bg-orange transition-all duration-300"
            style={{ width: stage === "choice" ? "33%" : stage === "idea" ? "66%" : "100%" }}
          />
        </div>

        {stage === "choice" && (
          <div className="grid gap-3 p-6 sm:grid-cols-3">
            <button
              type="button"
              autoFocus
              onClick={() => {
                setChoice("idea")
                setStage("idea")
              }}
              className="rounded-2xl border-2 border-orange bg-orange-light/50 p-4 text-left transition hover:border-orange-hover cursor-pointer"
            >
              <span className="block text-sm font-extrabold text-charcoal">I have an idea</span>
              <span className="mt-1 block text-xs leading-5 text-grey-600">
                Describe what you’ll sell and who it’s for.
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                setChoice("website")
                setStage("idea")
              }}
              className="rounded-2xl border border-grey-200 bg-white p-4 text-left transition hover:border-orange cursor-pointer"
            >
              <span className="block text-sm font-extrabold text-charcoal">I have a website</span>
              <span className="mt-1 block text-xs leading-5 text-grey-600">
                Build your brand around the site you already have.
              </span>
            </button>
            <button
              type="button"
              onClick={chooseSurprise}
              className="rounded-2xl border border-grey-200 bg-white p-4 text-left transition hover:border-orange cursor-pointer"
            >
              <span className="block text-sm font-extrabold text-charcoal">Surprise me</span>
              <span className="mt-1 block text-xs leading-5 text-grey-600">
                Let Abija pick a business and plan it for you.
              </span>
            </button>
          </div>
        )}

        {stage !== "choice" && (
          <form onSubmit={handleSubmit} className="p-6">
            <div className="rounded-2xl border border-grey-200 bg-cream/50 p-5 sm:p-6">
              {stage === "idea" ? (
                isWebsiteChoice ? (
                  <label className="block text-sm font-bold text-charcoal">
                    Your website address
                    <span className="mt-1 block text-xs font-normal text-grey-600">
                      Abija will read it to learn your business and build your brand around it.
                    </span>
                    <input
                      autoFocus
                      required
                      maxLength={500}
                      value={businessIdea}
                      onChange={(event) => setBusinessIdea(event.target.value)}
                      placeholder="e.g. lagoscoffee.ng"
                      className="mt-3 w-full rounded-xl border border-grey-200 bg-white px-4 py-3 text-sm text-charcoal placeholder:text-grey-400 outline-none transition focus:border-orange focus:ring-2 focus:ring-orange/20"
                    />
                  </label>
                ) : (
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
                      placeholder="Describe your business, what you offer, and who you serve. e.g. Help me launch Sunrise Coffee. We roast our own beans and sell fresh bags to coffee lovers in our town."
                      className="mt-3 w-full resize-y rounded-xl border border-grey-200 bg-white px-4 py-3 text-sm text-charcoal placeholder:text-grey-400 outline-none transition focus:border-orange focus:ring-2 focus:ring-orange/20"
                    />
                  </label>
                )
              ) : (
                <div>
                  <p className="text-sm font-bold text-charcoal">Warm or clean?</p>
                  <p className="mt-1 text-xs leading-5 text-grey-600">
                    Pick the feel you want Abija to start from. You can change it in chat.
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      aria-pressed={look === "warm"}
                      onClick={() => setLook("warm")}
                      className={`rounded-2xl border-2 p-4 text-left transition cursor-pointer ${
                        look === "warm"
                          ? "border-orange bg-orange-light/50"
                          : "border-grey-200 bg-white hover:border-orange"
                      }`}
                    >
                      <span className="flex gap-1.5" aria-hidden="true">
                        <span className="size-5 rounded-full bg-orange" />
                        <span className="size-5 rounded-full bg-[#2d2d2d]" />
                        <span className="size-5 rounded-full bg-[#c9752e]" />
                      </span>
                      <span className="mt-2 block text-sm font-extrabold">Warm &amp; bold</span>
                      <span className="text-xs text-grey-600">Rich, confident, unmistakably yours.</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={look === "clean"}
                      onClick={() => setLook("clean")}
                      className={`rounded-2xl border-2 p-4 text-left transition cursor-pointer ${
                        look === "clean"
                          ? "border-orange bg-orange-light/50"
                          : "border-grey-200 bg-white hover:border-orange"
                      }`}
                    >
                      <span className="flex gap-1.5" aria-hidden="true">
                        <span className="size-5 rounded-full bg-white ring-1 ring-grey-200" />
                        <span className="size-5 rounded-full bg-[#e8e4d8]" />
                        <span className="size-5 rounded-full bg-[#7a8b6f]" />
                      </span>
                      <span className="mt-2 block text-sm font-extrabold">Clean &amp; minimal</span>
                      <span className="text-xs text-grey-600">Calm, light and understated.</span>
                    </button>
                  </div>
                </div>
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
              <div className="flex items-center gap-2 text-xs font-semibold text-grey-600">
                <button
                  type="button"
                  disabled={stage === "look" ? false : isSubmitting}
                  onClick={() => {
                    if (stage === "look") {
                      setStage("idea")
                      setStep(1)
                    } else {
                      setStage("choice")
                      setStep(1)
                    }
                  }}
                  aria-label="Previous step"
                  className="rounded-lg border border-grey-200 bg-white px-3 py-1.5 text-charcoal transition hover:bg-grey-100 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                >
                  Back
                </button>
                <span className="px-1 text-grey-400">
                  {stage === "idea" ? "2 / 3" : "3 / 3"}
                </span>
              </div>

              {stage === "idea" ? (
                <button
                  type="button"
                  onClick={() => {
                    setStage("look")
                    setStep(2)
                  }}
                  disabled={!businessIdea.trim() || isSubmitting}
                  className="rounded-xl bg-orange px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  Continue
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isSubmitting || !businessIdea.trim()}
                  className="rounded-xl bg-orange px-5 py-2.5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-hover disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? "Starting workspace…" : "Start with Abija"}
                </button>
              )}
            </div>
            <p className="mt-3 text-center text-[11px] text-grey-400" aria-label={`Step ${step} of 2`}>
              Abija saves your idea as your first message — the briefing stays with your business.
            </p>
          </form>
        )}
      </section>
    </div>
  )
}
