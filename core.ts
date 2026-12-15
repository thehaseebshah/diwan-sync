import { fingerprint } from "./codec.ts";
// One vault per relay. A Device retains the exact prepared write until acknowledged.
export const maxFile = 96 * 1024 * 1024;
export const readBatchSize = 3;
export type Revision = {
  file: string;
  id: string;
  parents: string[];
  box: Uint8Array;
};
export type Write = { revision: Revision; blocks: Map<string, Uint8Array> };
export type Metadata = { path: string; blocks: string[] | null };
export type Relay = {
  missing(ids: string[]): Promise<string[]>;
  putBlock(id: string, box: Uint8Array): Promise<void>;
  batch?(ids: string[]): Promise<Uint8Array[]>;
  block(id: string): Promise<Uint8Array>;
  commit(rev: Revision, blocks: string[]): Promise<number>;
};
const utf8 = new TextEncoder();
const encode = (v: unknown) => utf8.encode(JSON.stringify(v));
const bytes = (a: Uint8Array) => new Uint8Array(a);
const checksum = (r: Omit<Revision, "box">, m: Metadata) =>
  fingerprint(encode(["diwan-v2", r.file, r.id, r.parents, m.path, m.blocks]));
const decode = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function checkPath(path: string) {
  if (
    typeof path !== "string" ||
    !path ||
    path.length > 1024 ||
    /[\\\x00-\x1f:*"<>|]/.test(path) ||
    path
      .split("/")
      .some(
        (part) =>
          !part ||
          part.startsWith(".") ||
          /[. ]$/.test(part) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part),
      )
  )
    throw Error("Unsafe or hidden path");
}

// Reset the rolling state at each boundary. Small Notes require a single block.
export function boundaries(data: Uint8Array) {
  // Keep old boundaries stable and cap new large files at 1024 entries.
  const minimum = Math.max(32768, Math.ceil(data.length / 1024));
  const ends: number[] = [];
  let start = 0,
    h = 0;
  for (let i = 0; i < data.length; i++) {
    h = ((h << 1) + Math.imul(data[i]! + 1, 0x9e3779b1)) >>> 0;
    const length = i + 1 - start;
    if (length >= 262144 || (length >= minimum && (h & 65535) === 0)) {
      ends.push(i + 1);
      start = i + 1;
      h = 0;
    }
  }
  if (start < data.length) ends.push(data.length);
  return ends;
}

// Checksums detect corruption. The authenticated relay is trusted with plaintext.
export async function metadata(r: Revision): Promise<Metadata> {
  const json = decode.decode(r.box);
  const m = JSON.parse(json);
  if (
    !m ||
    (m.blocks !== null &&
      (!Array.isArray(m.blocks) ||
        m.blocks.length > 1024 ||
        !m.blocks.every(
          (id: unknown) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id),
        )))
  )
    throw Error("Invalid block list");
  checkPath(m.path);
  const expected = await checksum(r, m);
  if (
    m.checksum !== expected ||
    JSON.stringify({ path: m.path, blocks: m.blocks, checksum: expected }) !==
      json
  )
    throw Error("Revision checksum mismatch");
  return { path: m.path, blocks: m.blocks };
}
export async function vault(split = boundaries) {
  if (typeof split !== "function")
    throw Error("Use an empty managed preview vault");
  const address = fingerprint;
  async function prepare(
    file: string,
    parents: string[],
    path: string,
    content: Uint8Array | null,
    automaticMerge = false,
  ): Promise<Write> {
    checkPath(path);
    const header: Omit<Revision,"box"> = {
      file,
      id: crypto.randomUUID(),
      parents: [...parents].sort(),
    };
    const blocks = new Map<string, Uint8Array>();
    const ids: string[] = [];
    if (content && content.byteLength > maxFile)
      throw Error("File exceeds 96 MiB");
    if (content) {
      const snapshot = bytes(content);
      let start = 0;
      for (const end of split(snapshot)) {
        if (!Number.isInteger(end) || end <= start || end > snapshot.length)
          throw Error("Invalid block boundary");
        const plain = snapshot.subarray(start, end);
        const id = await address(plain);
        ids.push(id);
        if (!blocks.has(id)) blocks.set(id, plain.slice());
        start = end;
      }
      if (start !== snapshot.length) throw Error("Incomplete split");
    }
    const m = { path, blocks: content === null ? null : ids };
    if (automaticMerge) {
      // Two devices resolving the same parents and bytes must submit one revision.
      const digest = await fingerprint(
        encode(["merge-v1", file, header.parents, path, ids]),
      );
      header.id = [
        digest.slice(0, 8),
        digest.slice(8, 12),
        "4" + digest.slice(13, 16),
        "8" + digest.slice(17, 20),
        digest.slice(20, 32),
      ].join("-");
    }
    const box = encode({ ...m, checksum: await checksum(header, m) });
    return { revision: { ...header, box }, blocks };
  }
  async function push(remote: Relay, write: Write) {
    const { revision, blocks } = write;
    const ids = new Set((await metadata(revision)).blocks ?? []);
    if (!ids.size) return remote.commit(revision, []);

    for (const id of await remote.missing([...ids])) {
      const box = blocks.get(id);
      if (!box) throw Error("Missing pending block");
      if ((await address(box)) !== id) throw Error("Damaged pending block");
      await remote.putBlock(id, box);
    }
    return remote.commit(revision, [...ids]);
  }
  async function read(remote: Pick<Relay, "block" | "batch">, rev: Revision) {
    const { blocks } = await metadata(rev);
    if (blocks === null) return null;
    let total = 0;
    const pieces: Uint8Array[] = [];
    // Keep at most three direct reads in flight per file.
    for (let start = 0; start < blocks.length; start += readBatchSize) {
      const ids = blocks.slice(start, start + readBatchSize);
      const batch =
        remote.batch && ids.length > 1 ? await remote.batch(ids) : undefined;
      if (batch && batch.length !== ids.length)
        throw Error("Incomplete block response");
      for (const [index, id] of ids.entries()) {
        const data = batch ? batch[index]! : await remote.block(id);
        if (!data.length || data.length > 262144)
          throw Error("Invalid block size");
        if ((await address(data)) !== id) throw Error("Block address mismatch");
        total += data.byteLength;
        if (total > maxFile) throw Error("File exceeds 96 MiB");
        pieces.push(data);
      }
    }
    const out = new Uint8Array(pieces.reduce((sum, p) => sum + p.length, 0));
    let pos = 0;
    for (const p of pieces) {
      out.set(p, pos);
      pos += p.length;
    }
    return out;
  }
  async function matches(row: Revision, data: Uint8Array) {
    const { blocks } = await metadata(row);
    if (!blocks || data.length > maxFile) return false;
    let index = 0,
      start = 0;
    for (const end of split(data)) {
      if (
        !Number.isInteger(end) ||
        end <= start ||
        end > data.length ||
        (await address(data.subarray(start, end))) !== blocks[index++]
      )
        return false;
      start = end;
    }
    return start === data.length && index === blocks.length;
  }
  return { metadata, prepare, push, read, matches };
}
