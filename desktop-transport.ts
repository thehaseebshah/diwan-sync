/// <reference types="node" />
import type { Transport } from "./remote.ts";

// Electron may repeatedly reset the same connection. Only replay reads,
// immutable blocks and commits with a persisted revision ID. A commit replay
// uses the original bytes, including the same ID checked by the server.
export function retryable(url: string, init: RequestInit, error: unknown) {
  if (
    !/\b(?:ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_HTTP2_PROTOCOL_ERROR|ECONNRESET)\b/.test(
      String(error),
    )
  )
    return false;
  const { protocol, pathname } = new URL(url);
  if (protocol !== "https:") return false;
  if (init.method === "GET") return true;
  if (init.method === "PUT")
    return /^\/api\/block\/[a-f0-9]{64}$/.test(pathname);
  return (
    init.method === "POST" &&
    (pathname === "/api/missing" || pathname === "/api/commit")
  );
}

// Loaded only by the desktop client on a reset. No redirects or shared sockets.
export const freshRequest: Transport = async (url, init) => {
  const { request } = require("node:https") as typeof import("node:https");
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        agent: false,
        method: init.method,
        headers: init.headers as Record<string, string>,
      },
      (res) => {
        const chunks: Uint8Array[] = [];
        let size = 0;
        res.on("error", reject);
        res.on("data", (chunk: Uint8Array) => {
          size += chunk.length;
          if (size > 32 * 1024 * 1024)
            return res.destroy(Error("Response too large"));
          chunks.push(chunk);
        });
        res.on("end", () => {
          try {
            const status = res.statusCode ?? 502;
            resolve(
              new Response(
                [204, 205, 304].includes(status) ? null : Buffer.concat(chunks),
                { status },
              ),
            );
          } catch (e) {
            reject(e);
          }
        });
      },
    );
    req.on("error", reject);
    req.setTimeout(30000, () => req.destroy(Error("Request timed out")));
    req.end(init.body);
  });
};
