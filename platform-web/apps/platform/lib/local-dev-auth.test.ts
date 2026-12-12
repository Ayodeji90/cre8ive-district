import { describe, expect, it } from "vitest";
import { isLocalDevAuthEnabled, isLoopbackHostname } from "./local-dev-auth";

describe("local development authentication guards", () => {
  it("is enabled only in development", () => {
    expect(isLocalDevAuthEnabled("development")).toBe(true);
    expect(isLocalDevAuthEnabled("production")).toBe(false);
    expect(isLocalDevAuthEnabled("test")).toBe(false);
  });

  it("accepts only loopback hostnames", () => {
    expect(isLoopbackHostname("localhost")).toBe(true);
    expect(isLoopbackHostname("127.0.0.1")).toBe(true);
    expect(isLoopbackHostname("[::1]")).toBe(true);
    expect(isLoopbackHostname("192.168.1.10")).toBe(false);
    expect(isLoopbackHostname("cre8ivedistrict.app")).toBe(false);
  });
});
