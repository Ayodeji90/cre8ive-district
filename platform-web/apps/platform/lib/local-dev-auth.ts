export function isLocalDevAuthEnabled(nodeEnv = process.env.NODE_ENV): boolean {
  return nodeEnv === "development";
}

export function isLoopbackHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}
