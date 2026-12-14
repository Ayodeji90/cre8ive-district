import { afterEach, describe, expect, it, vi } from "vitest"
import { ApiClient, ApiTimeoutError } from "@cre8ive/api-client"

/** A fetch that never answers: it only settles when its signal aborts. */
function stallingFetch(onSignal?: (signal: AbortSignal) => void) {
  return vi.fn((_url: string, init: RequestInit) => {
    const signal = init.signal as AbortSignal
    onSignal?.(signal)
    return new Promise<never>((_resolve, reject) => {
      const fail = () => reject(new DOMException("The operation was aborted.", "AbortError"))
      // A request started with an already-aborted signal fails immediately.
      if (signal.aborted) {
        fail()
        return
      }
      signal.addEventListener("abort", fail)
    })
  })
}

describe("ApiClient request timeout", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("aborts a request that never answers and reports a timeout", async () => {
    vi.useFakeTimers()
    let signal: AbortSignal | undefined
    vi.stubGlobal("fetch", stallingFetch((next) => { signal = next }))

    const client = new ApiClient({ baseUrl: "http://api.test", timeoutMs: 1000 })
    const settled = client.request("/state").catch((error: unknown) => error)

    await vi.advanceTimersByTimeAsync(1000)
    const error = await settled

    expect(error).toBeInstanceOf(ApiTimeoutError)
    expect((error as ApiTimeoutError).code).toBe("timeout")
    expect((error as ApiTimeoutError).timeoutMs).toBe(1000)
    expect(signal?.aborted).toBe(true)
  })

  it("leaves a request that answers within the timeout untouched", async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        ({
          ok: true,
          status: 200,
          json: async () => ({ business_id: "b-1" }),
        }) as unknown as Response,
      ),
    )

    const client = new ApiClient({ baseUrl: "http://api.test", timeoutMs: 1000 })
    await expect(client.request("/state")).resolves.toEqual({ business_id: "b-1" })

    // The armed timer is cleared, so nothing fires afterwards.
    await vi.advanceTimersByTimeAsync(5000)
  })

  it("reports a caller's abort as an abort, not as a timeout", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("fetch", stallingFetch())

    const controller = new AbortController()
    const client = new ApiClient({ baseUrl: "http://api.test", timeoutMs: 60_000 })
    const settled = client
      .request("/state", { signal: controller.signal })
      .catch((error: unknown) => error)

    controller.abort()
    const error = await settled

    expect(error).not.toBeInstanceOf(ApiTimeoutError)
    expect((error as Error).name).toBe("AbortError")
  })
})
