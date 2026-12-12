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

export function ChatWindow({
  messages,
  streamingContent,
  context,
  isThinking,
  isConnected,
  error,
  onSendMessage,
  onInputRef,
}: ChatWindowProps) {
  const [inputText, setInputText] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const connectionFailed = !isConnected && Boolean(error);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingContent, isThinking]);

  const handleSend = () => {
    if (!inputText.trim() || isThinking || !isConnected) return;
    onSendMessage(inputText.trim());
    setInputText("");
    if (inputRef.current) {
      inputRef.current.style.height = "auto";
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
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

  return (
    <div className="flex h-full w-full flex-col bg-[#FAF9F3]">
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
              disabled={!inputText.trim() || !isConnected || isThinking}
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
