"use client";

import type { ExtractedBrandContext } from "../../hooks/use-abija-chat";

interface QuickActionsProps {
  context: ExtractedBrandContext;
  onSelect: (actionText: string) => void;
  disabled?: boolean;
}

export function QuickActions({ context, onSelect, disabled = false }: QuickActionsProps) {
  const stage = context.conversation_stage ?? "greeting";

  let options: string[] = [];

  if (context.ready_to_generate || stage === "summary_confirm") {
    options = [
      "Yes, create my brand and website now",
      "Looks great — let's launch",
      "Can we adjust the colors first?",
    ];
  } else if (stage === "style_preferences") {
    options = [
      "Modern, clean and luxury",
      "Bold, vibrant and Afro-inspired",
      "Warm, friendly and approachable",
      "High-energy and digital-first",
    ];
  } else if (stage === "target_audience" || stage === "industry_refine") {
    options = [
      "Young urban professionals in Lagos & Abuja",
      "African diaspora looking for authentic products",
      "Everyday shoppers via WhatsApp & Instagram",
      "Corporate and B2B clients",
    ];
  } else {
    options = [
      "Afrocentric ready-to-wear fashion label in Lagos",
      "Tech-enabled logistics service for local vendors",
      "Artisanal specialty coffee & café in Nairobi",
      "Organic skincare line with African botanicals",
    ];
  }

  return (
    <div
      aria-label="Suggested replies"
      className="flex items-center gap-1.5 overflow-x-auto pb-2"
    >
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(opt)}
          className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-grey-200 bg-cream/60 px-3 py-1 text-xs font-medium text-charcoal transition-all hover:border-orange hover:bg-orange-light hover:text-orange-hover active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
        >
          {opt}
        </button>
      ))}
    </div>
  );
}
