import { fingerprint, hex, keyBytes, type Transport } from "./remote.ts";
export async function begin(origin: string, kind: "plugin" | "web") {
  const url = new URL(origin);
  if (
    origin !== url.origin ||
    !(url.protocol === "https:" || url.hostname === "127.0.0.1")
  )
    throw Error("Use the HTTPS origin without a path");
  const verifier = hex(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await fingerprint(new TextEncoder().encode(verifier));
  return {
    origin,
    verifier,
    expires: Date.now() + 600000,
    url: origin + "/api/auth/start?kind=" + kind + "&challenge=" + challenge,
  };
}
export async function redeem(
  origin: string,
  verifier: string,
  grant: string,
  send: Transport = fetch,
) {
  keyBytes(verifier);
  keyBytes(grant);
  const response = await send(origin + "/api/auth/redeem", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "error",
    credentials: "same-origin",
    body: JSON.stringify({ verifier, grant }),
  });
  if (!response.ok) throw Error("Sign-in expired. Start again.");
  const result = (await response.json()) as {
    token: string;

    id: string;
  };
  keyBytes(result.token);

  return result;
}
