import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ChatWindow } from "./chat-window";

describe("ChatWindow response presentation", () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: () => undefined,
    });
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  });

  it("uses readable, wrap-safe styling for completed and streaming responses", () => {
    render(
      <ChatWindow
        messages={[
          {
            id: "assistant-1",
            role: "assistant",
            content: "Completed response with a long URL: https://example.test/a-really-long-path\n\nSecond paragraph.",
            createdAt: "2026-12-04T00:00:00Z",
          },
        ]}
        streamingContent="Streaming response in progress."
        context={{}}
        isThinking
        isConnected
        error={null}
        onSendMessage={() => undefined}
      />,
    );

    const completedResponse = screen.getByText(
      (_, element) =>
        element?.textContent ===
        "Completed response with a long URL: https://example.test/a-really-long-path\n\nSecond paragraph.",
    );
    const streamingResponse = screen.getByText("Streaming response in progress.");

    for (const response of [completedResponse, streamingResponse]) {
      expect(response.className.split(/\s+/)).toEqual(
        expect.arrayContaining([
          "whitespace-pre-wrap",
          "break-words",
          "[overflow-wrap:anywhere]",
          "text-[15px]",
          "leading-7",
        ]),
      );
      expect(response.parentElement?.className.split(/\s+/)).toEqual(
        expect.arrayContaining(["min-w-0", "max-w-[92%]"]),
      );
    }

    expect(completedResponse.textContent).toContain("\n\nSecond paragraph.");
  });

  it("shows a connection issue instead of a connecting state after a failure", () => {
    render(
      <ChatWindow
        messages={[]}
        streamingContent=""
        context={{}}
        isThinking={false}
        isConnected={false}
        error="Abija could not connect. Check the API and try again."
        onSendMessage={() => undefined}
      />,
    );

    expect(
      screen.getByPlaceholderText("Connection issue — reload the workspace to retry"),
    ).toBeTruthy();
    // Header status and input-footer status both name the failure.
    expect(screen.getAllByText("Connection issue", { exact: true }).length).toBeGreaterThan(0);
    expect(screen.queryByPlaceholderText("Connecting to Abija...")).toBeNull();
    // The failure is announced to screen readers, not only painted.
    expect(screen.getByRole("alert").textContent).toContain("could not connect");
  });
});
