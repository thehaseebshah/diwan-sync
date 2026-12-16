import { readBatchSize } from "./core.ts";
import type { Revision, Relay } from "./core.ts";
export type Row = Revision & { seq: number; savedAt?: number | null };
export type Transport = (url: string, init: RequestInit) => Promise<Response>;
import { keyBytes } from "./codec.ts";
export * from "./codec.ts";
export type Service = Relay & {
  request(path: string, data?: unknown, method?: "PUT"): Promise<Response>;
  page: (
    kind: "heads" | "history" | "changes",
    after: number,
    file?: string,
  ) => Promise<Row[]>;
};
export function remote(
  origin: string,
  token: string,
  vaultId: string,
  send: Transport = fetch,
): Service {
  keyBytes(token);
  const endpoint = new URL(origin);
  if (
    endpoint.origin !== origin ||
    !(
      endpoint.protocol === "https:" ||
      ["localhost", "127.0.0.1"].includes(endpoint.hostname)
    )
  )
    throw Error("Enter the HTTPS origin without a path");
  async function call(path: string, data?: unknown, method?: "PUT") {
    const binary = data instanceof Uint8Array;
    const response = await send(origin + "/api/" + path, {
      method: method ?? (binary ? "PUT" : data === undefined ? "GET" : "POST"),
      redirect: "error",
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        Authorization: "Bearer " + token,
        "X-Diwan-Format": "managed-v2",
        ...(vaultId ? { "X-Vault": vaultId } : {}),
        ...(data === undefined
          ? {}
          : {
              "Content-Type": binary
                ? "application/octet-stream"
                : "application/json",
            }),
      },
      body: binary ? new Uint8Array(data) : JSON.stringify(data),
    });
    if (!response.ok) throw Error("Relay returned " + response.status);
    return response;
  }
  const block = async (id: string) =>
    new Uint8Array(await (await call("block/" + id)).arrayBuffer());
  return {
    request: call,
    missing: async (ids) => (await call("missing", { ids })).json(),
    putBlock: async (id, box) => {
      // Only replay immutable, content-addressed uploads on transient server failures.
      for (let attempt = 0; ; attempt++) {
        try {
          await call("block/" + id, box);
          return;
        } catch (error) {
          if (
            attempt >= 2 ||
            !(error instanceof Error) ||
            !/^Relay returned 50[234]$/.test(error.message)
          )
            throw error;
          await new Promise((resolve) =>
            setTimeout(resolve, 500 * 2 ** attempt),
          );
        }
      }
    },
    // Let R2 stream straight through the Worker. Limit concurrent reads even
    // if a caller asks for an older 16-block group.
    block,
    batch: async (ids) => {
      if (!ids.length || ids.length > 16) throw Error("Invalid block count");
      const parts: Uint8Array[] = [];
      for (let start = 0; start < ids.length; start += readBatchSize) {
        parts.push(
          ...(await Promise.all(
            ids.slice(start, start + readBatchSize).map(block),
          )),
        );
      }
      return parts;
    },
    commit: async (r, ids) => {
      const seq = await (
        await call("commit", {
          ...r,
          box: new TextDecoder("utf-8", { fatal: true }).decode(r.box),
          ids,
        })
      ).json();
      if (!Number.isSafeInteger(seq) || seq < 1)
        throw Error("Invalid acknowledgement");
      return seq;
    },
    page: async (kind, after, file = "") => {
      const rows = await (
        await call(
          kind + "?after=" + after + "&file=" + encodeURIComponent(file),
        )
      ).json();
      return rows.map((r: any) => ({
        ...r,
        parents: JSON.parse(r.parents),
        box: new TextEncoder().encode(r.box),
      }));
    },
  };
}
export async function* pages(
  service: Service,
  kind: "heads" | "history" | "changes",
  after = 0,
  file = "",
) {
  for (;;) {
    const rows = await service.page(kind, after, file);
    for (const row of rows) {
      if (!Number.isSafeInteger(row.seq) || row.seq <= after)
        throw Error("Invalid revision sequence");
      after = row.seq;
      yield row;
    }
    if (rows.length < 64) break;
  }
}

export async function openSession(
  origin: string,
  token: string,
  send: Transport = fetch,
) {
  const session = (await (
    await remote(origin, token, "", send).request("session")
  ).json()) as {
    scope: string;
    owner: boolean;
    canPublish: boolean;
    id?: string;
    publicOrigin?: string;
  };
  if (
    typeof session.scope !== "string" ||
    !/^managed-v2:[a-f0-9]{64}$/.test(session.scope)
  )
    throw Error("Incompatible sync server");
  return session;
}

export async function discover(
  origin: string,
  token: string,
  send: Transport = fetch,
) {
  return (await openSession(origin, token, send)).scope;
}
