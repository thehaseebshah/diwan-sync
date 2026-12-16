/**
 * Content hashes and the folder hash tree.
 *
 * Every file and chunk is addressed by the SHA-256 of its bytes. Folder
 * hashes let a Device find drift with one request: each live file has a
 * 64-bit fingerprint, and a folder's hash is the XOR of the fingerprints of
 * every live file beneath it. XOR is order-independent and can be updated
 * in O(1) per change, which keeps the Worker inside its CPU budget.
 */

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));

export function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += HEX[b];
  return out;
}

export async function sha256(data: Uint8Array | ArrayBuffer | string): Promise<Uint8Array> {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}

export async function sha256Hex(data: Uint8Array | ArrayBuffer | string): Promise<string> {
  return toHex(await sha256(data));
}

export function isSha256Hex(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

/**
 * The fingerprint of one live file, as a signed 64-bit integer (SQLite's
 * INTEGER range). It changes when the file's identity, path or content does.
 */
export async function fileFingerprint(fileId: string, path: string, contentHash: string): Promise<bigint> {
  const digest = await sha256(`${fileId}\n${path}\n${contentHash}`);
  return new DataView(digest.buffer).getBigInt64(0);
}

/** Combine fingerprints. XOR is its own inverse: adding and removing are the same step. */
export function xorAll(values: Iterable<bigint>): bigint {
  let acc = 0n;
  for (const v of values) acc ^= v;
  return BigInt.asIntN(64, acc);
}
