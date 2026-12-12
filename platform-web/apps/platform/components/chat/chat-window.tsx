"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AbijaAvatar } from "./abija-avatar";
import { ChatStageStepper } from "./chat-stage-stepper";
import { QuickActions } from "./quick-actions";
import type { ChatMessageItem, ExtractedBrandContext } from "../../hooks/use-abija-chat";

interface ChatWindowProps {
  messages: ChatMessageItem[];
  streamingContent: string;
  context: ExtractedBrandContext;
  isThinking: boolean;
  isConnected: boolean;
  error: string | null;
  onSendMessage: (text: string) => void;
  onRestartChat?: () => void;
  onInputRef?: (input: HTMLTextAreaElement | null) => void;
  /** When provided, a close (×) button is shown — used by the overlay/sheet presentations. */
  onClose?: () => void;
  /**
   * Instructions pinned from the Build preview (Select / Edit text / Swap photo).
   * They wait above the message box and are prepended to the next sent message.
   */
  selectionChips?: string[];
  onRemoveChip?: (chip: string) => void;
}

const STARTER_IDEAS = [
  {
    title: "Fashion & Retail",
    prompt: "We're launching an Afrocentric ready-to-wear clothing brand in Lagos with WhatsApp ordering.",
  },
  {
    title: "Food & Hospitality",
    prompt: "We run a specialty coffee roastery and brunch café targeting young creatives in Abuja.",
  },
  {
    title: "Beauty & Skincare",
    prompt: "We formulate organic shea & baobab skincare products for customers across West Africa.",
  },
];

const ASSISTANT_RESPONSE_CLASS =
  "whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[15px] leading-7";

/** The reply Abija would suggest next, mirroring QuickActions' first option per stage. */
function suggestedReplyFor(context: ExtractedBrandContext): string | null {
  const stage = context.conversation_stage ?? "greeting";
  if (context.ready_to_generate || stage === "summary_confirm") {
    return "Yes, create my brand and website now";
  }
  if (stage === "style_preferences") return "Modern, clean and luxury";
  if (stage === "target_audience" || stage === "industry_refine") {
    return "Young urban professionals in Lagos & Abuja";
  }
  return null;
}

/** Elapsed seconds while Abija works, so \u201cworking\u201d never looks frozen. */
function useWorkingSeconds(isThinking: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!isThinking) {
      setSeconds(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isThinking]);
  return seconds;
}

export function ChatWindow({
  messages,
  streamingContent,
  context,
  isThinking,
  isConnected,
  error,
  onSendMessage,
  onInputRef,
  onClose,
  selectionChips = [],
  onRemoveChip,
}: ChatWindowProps) {
  const [localChips, setLocalChips] = useState<string[]>([]);
  // Chips come from the workspace (Build preview pins). Local state mirrors
  // them so the component also works standalone; the workspace list wins
  // when it passes its own.
  const chips = onRemoveChip ? selectionChips : localChips;
  const [inputText, setInputText] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const connectionFailed = !isConnected && Boolean(error);
  const workingSeconds = useWorkingSeconds(isThinking);
  const suggestion = suggestedReplyFor(context);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingContent, isThinking]);

  const handleSend = () => {
    const text = inputText.trim();
    if ((!text && chips.length === 0) || isThinking || !isConnected) return;
    const composed = [...chips, text].filter(Boolean).join("\n");
    onSendMessage(composed);
    setInputText("");
    if (!onRemoveChip) setLocalChips([]);
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Tab in an empty box takes Abija's gray suggestion, like Foundable.
    if (e.key === "Tab" && !inputText && suggestion && isConnected && !isThinking) {
      e.preventDefault();
      setInputText(suggestion);
      const el = inputRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(suggestion.length, suggestion.length);
      }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTextareaInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputText(e.target.value);
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
  };

  const statusLabel = isConnected
    ? "Connected"
    : connectionFailed
      ? "Connection issue"
      : "Connecting";

  return (
    <div className="flex h-full w-full flex-col bg-[#FAF9F3]">
      {/* Chat header: who you're talking to, and how to put this away */}
      <div className="flex shrink-0 items-center gap-2.5 border-b border-grey-200 bg-white/85 px-4 py-2.5 backdrop-blur-xs">
        <AbijaAvatar size="sm" isThinking={isThinking} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-charcoal">
            Abija <span className="font-normal text-grey-400">· your brand partner</span>
          </p>
          <p className="flex items-center gap-1.5 text-[11px] text-grey-500">
            <span
              className={`size-1.5 rounded-full ${
                isConnected
                  ? "bg-success"
                  : connectionFailed
                    ? "bg-error"
                    : "bg-warning animate-pulse"
              }`}
              aria-hidden="true"
            />
            {isThinking ? `Working… ${workingSeconds}s` : statusLabel}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-grey-600 transition hover:bg-grey-100 hover:text-charcoal cursor-pointer"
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
        )}
      </div>

      {/* Stage Stepper Banner */}
      <ChatStageStepper context={context} />

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-4xl space-y-5">
          {messages.length === 0 && !streamingContent && !isThinking && (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <AbijaAvatar size="lg" />
              <span className="mt-4 inline-flex items-center rounded-full bg-orange-light px-3 py-0.5 text-[11px] font-bold uppercase tracking-[0.14em] text-orange-hover">
                Abija · Brand Co-Founder
              </span>
              <h3 className="mt-2 text-xl font-extrabold tracking-tight text-charcoal">
                Shape your brand &amp; website together
              </h3>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-grey-600">
                Tell Abija what you’re building. As you chat, your live Brand Deck and website
                blueprint update in real time on the right.
              </p>

              <div className="mt-6 grid w-full gap-2.5 sm:grid-cols-3 text-left">
                {STARTER_IDEAS.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    disabled={!isConnected || isThinking}
                    onClick={() => onSendMessage(item.prompt)}
                    className="group rounded-2xl border border-grey-200 bg-white p-3.5 transition-all hover:border-orange hover:shadow-[0_8px_24px_rgba(38,31,20,0.06)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <p className="text-xs font-bold text-charcoal group-hover:text-orange-hover">
                      {item.title}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-grey-600 line-clamp-3">
                      {item.prompt}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const isAbija = msg.role === "assistant";
            return (
              <div
                key={msg.id}
                className={`flex min-w-0 items-start gap-3 ${isAbija ? "justify-start" : "justify-end"}`}
              >
                {isAbija && <AbijaAvatar size="sm" className="mt-0.5" />}
                <div
                  className={`min-w-0 rounded-2xl px-4 py-3 ${
                    isAbija
                      ? "max-w-[92%] rounded-tl-sm border border-grey-200 bg-white text-charcoal shadow-[0_2px_10px_rgba(38,31,20,0.04)]"
                      : "max-w-[85%] rounded-tr-sm bg-charcoal text-white shadow-xs sm:max-w-[78%]"
                  }`}
                >
                  <div className={isAbija ? ASSISTANT_RESPONSE_CLASS : "whitespace-pre-wrap break-words"}>
                    {msg.content}
                  </div>
                  <div
                    className={`mt-1.5 flex items-center gap-2 text-[10px] font-medium ${
                      isAbija ? "text-grey-400" : "text-white/60"
                    }`}
                  >
                    <span>{isAbija ? "Abija" : "You"}</span>
                    {!isAbija && isConnected && (
                      <span aria-hidden="true" title="Abija has read this">
                        ✓✓
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Live Streaming Assistant Message */}
          {(streamingContent || isThinking) && (
            <div className="flex min-w-0 items-start gap-3 justify-start">
              <AbijaAvatar isThinking={isThinking} size="sm" className="mt-0.5" />
              <div className="min-w-0 max-w-[92%] rounded-2xl rounded-tl-sm border border-grey-200 bg-white px-4 py-3 text-charcoal shadow-[0_2px_10px_rgba(38,31,20,0.04)]">
                {streamingContent ? (
                  <div className={ASSISTANT_RESPONSE_CLASS}>
                    {streamingContent}
                    <span className="ml-0.5 inline-block h-4 w-1.5 bg-orange animate-pulse" />
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 py-1">
                    <span className="size-2 rounded-full bg-orange animate-bounce [animation-delay:-0.3s]" />
                    <span className="size-2 rounded-full bg-orange animate-bounce [animation-delay:-0.15s]" />
                    <span className="size-2 rounded-full bg-orange animate-bounce" />
                  </div>
                )}
                {isThinking && (
                  <div className="mt-2 border-t border-grey-100 pt-2 text-[11px] text-grey-500">
                    <p className="font-semibold text-charcoal">
                      {streamingContent ? "Working on your request" : "Thinking"}
                      {workingSeconds > 0 ? ` · ${workingSeconds}s` : ""}
                    </p>
                    <p className="mt-0.5">
                      You can type below to steer Abija — your message joins the queue.
                    </p>
                  </div>
                )}
                <span className="mt-1.5 block text-[10px] font-medium text-grey-400">Abija</span>
              </div>
            </div>
          )}

          {/* Error notification */}
          {error && (
            <div
              role="alert"
              className="mx-auto max-w-md rounded-xl border border-error/25 bg-error/5 p-3 text-center text-xs font-medium text-error"
            >
              {error}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Input Tray & Quick Actions */}
      <div className="shrink-0 border-t border-grey-200 bg-white px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="mx-auto max-w-3xl">
          <QuickActions
            context={context}
            onSelect={(actionText) => onSendMessage(actionText)}
            disabled={!isConnected || isThinking}
          />

          {!inputText && suggestion && isConnected && !isThinking && (
            <button
              type="button"
              onClick={() => setInputText(suggestion)}
              className="mb-2 block w-full truncate rounded-lg px-2 py-1 text-left text-xs text-grey-400 transition hover:bg-cream/60 hover:text-grey-600 cursor-pointer"
              title="Press Tab to use this suggestion"
            >
              Abija suggests: <span className="italic">“{suggestion}”</span>{" "}
              <span className="text-[10px] font-semibold">— press Tab</span>
            </button>
          )}

          {chips.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-1.5" aria-label="Pinned website changes">
              {chips.map((chip) => (
                <span
                  key={chip}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-orange/25 bg-orange-light py-1 pl-3 pr-1.5 text-[11px] font-medium text-orange-hover"
                >
                  <span className="max-w-56 truncate sm:max-w-80">{chip}</span>
                  <button
                    type="button"
                    aria-label={`Remove pinned change: ${chip}`}
                    onClick={() =>
                      onRemoveChip ? onRemoveChip(chip) : setLocalChips((current) => current.filter((c) => c !== chip))
                    }
                    className="flex size-4 shrink-0 items-center justify-center rounded-full bg-white/70 text-orange-hover transition hover:bg-white cursor-pointer"
                  >
                    <svg className="size-2.5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
                      <path d="M6 6l8 8M14 6l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="relative flex items-end gap-2 rounded-2xl border border-grey-200 bg-cream/40 p-2 transition-all focus-within:border-orange focus-within:bg-white focus-within:ring-2 focus-within:ring-orange/15">
            <textarea
              ref={(input) => {
                inputRef.current = input;
                onInputRef?.(input);
              }}
              rows={1}
              value={inputText}
              onChange={handleTextareaInput}
              onKeyDown={handleKeyDown}
              placeholder={
                isConnected
                  ? "Reply to Abija or describe your business..."
                  : connectionFailed
                    ? "Connection issue — reload the workspace to retry"
                    : "Connecting to Abija..."
              }
              className="min-h-11 max-h-40 flex-1 resize-none bg-transparent px-2.5 py-2 text-base leading-6 text-charcoal placeholder:text-grey-400 focus:outline-none"
            />
            <button
              type="button"
              disabled={(!inputText.trim() && chips.length === 0) || !isConnected || isThinking}
              onClick={handleSend}
              className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-orange text-white shadow-xs transition-all hover:bg-orange-hover active:scale-95 disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
              aria-label="Send message to Abija"
            >
              <svg
                viewBox="0 0 20 20"
                fill="currentColor"
                className="size-4 rotate-90 translate-x-0.5"
                aria-hidden="true"
              >
                <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
              </svg>
            </button>
          </div>

          <div className="mt-1.5 flex items-center justify-between px-1 text-[11px] text-grey-400">
            <span>Enter to send · Shift+Enter for new line</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-grey-600">
              <span
                className={`size-1.5 rounded-full ${
                  isConnected
                    ? "bg-success"
                    : connectionFailed
                      ? "bg-error"
                      : "bg-warning animate-pulse"
                }`}
              />
              {isConnected ? "Connected" : connectionFailed ? "Connection issue" : "Connecting"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
