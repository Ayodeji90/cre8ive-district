"use client";

import type { ExtractedBrandContext } from "../../hooks/use-abija-chat";

interface ChatStageStepperProps {
  context: ExtractedBrandContext;
}

const STAGES = [
  { id: "business_description", label: "Idea" },
  { id: "target_audience", label: "Audience" },
  { id: "style_preferences", label: "Brand Vibe" },
  { id: "launch", label: "Launch" },
];

function getStageIndex(stageName?: string, readyToGenerate?: boolean): number {
  if (readyToGenerate || stageName === "complete" || stageName === "summary_confirm") {
    return 3;
  }
  switch (stageName) {
    case "greeting":
    case "business_description":
      return 0;
    case "industry_refine":
    case "target_audience":
      return 1;
    case "style_preferences":
      return 2;
    default:
      return 0;
  }
}

export function ChatStageStepper({ context }: ChatStageStepperProps) {
  const currentStageIndex = getStageIndex(context.conversation_stage, context.ready_to_generate);
  const hasFacts = Boolean(
    context.business_name || context.industry || context.target_audience || context.mood
  );

  return (
    <div className="w-full shrink-0 border-b border-grey-200 bg-white/85 backdrop-blur-xs px-4 py-3 sm:px-6">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
        {STAGES.map((stage, idx) => {
          const isDone = idx < currentStageIndex;
          const isCurrent = idx === currentStageIndex;

          return (
            <div key={stage.id} className="flex flex-1 items-center gap-2 last:flex-none">
              <div className="flex items-center gap-2 min-w-0">
                <div
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition-all ${
                    isDone
                      ? "bg-success text-white"
                      : isCurrent
                      ? "bg-orange text-white ring-4 ring-orange/15"
                      : "bg-grey-100 text-grey-600"
                  }`}
                >
                  {isDone ? (
                    <svg className="size-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                      <path
                        fillRule="evenodd"
                        d="M16.704 5.29a1 1 0 010 1.42l-7.5 7.5a1 1 0 01-1.414 0l-3.5-3.5a1 1 0 111.414-1.42L8.5 12.086l6.793-6.796a1 1 0 011.411 0z"
                        clipRule="evenodd"
                      />
                    </svg>
                  ) : (
                    idx + 1
                  )}
                </div>
                <span
                  className={`hidden sm:inline truncate text-xs font-semibold ${
                    isCurrent ? "text-charcoal" : isDone ? "text-charcoal/80" : "text-grey-400"
                  }`}
                >
                  {stage.label}
                </span>
              </div>

              {idx < STAGES.length - 1 && (
                <div className="h-[2px] flex-1 rounded-full bg-grey-200 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      idx < currentStageIndex ? "w-full bg-success" : "w-0 bg-orange"
                    }`}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {hasFacts && (
        <div className="mx-auto mt-2.5 flex max-w-2xl flex-wrap items-center gap-1.5 border-t border-grey-100 pt-2.5">
          <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.12em] text-grey-400">
            Brief
          </span>
          {context.business_name && (
            <span className="inline-flex items-center rounded-full border border-orange/20 bg-orange-light px-2.5 py-0.5 text-[11px] font-semibold text-orange-hover">
              {context.business_name}
            </span>
          )}
          {context.industry && (
            <span className="inline-flex items-center rounded-full border border-grey-200 bg-cream px-2.5 py-0.5 text-[11px] font-medium text-charcoal">
              {context.industry}
            </span>
          )}
          {context.target_audience && (
            <span className="inline-flex items-center rounded-full border border-grey-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-grey-600">
              {context.target_audience}
            </span>
          )}
          {context.mood && (
            <span className="inline-flex items-center rounded-full border border-grey-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-grey-600">
              {context.mood}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
