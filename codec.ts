export function hex(a: Uint8Array) {
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
export function keyBytes(s: string) {
  if (!/^[a-f0-9]{64}$/.test(s))
    throw Error("Expected a 64-character lowercase hexadecimal key");
  return Uint8Array.from(s.match(/../g)!, (v) => parseInt(v, 16));
}
export async function fingerprint(data: Uint8Array) {
  return hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(data))),
  );
}
export function base64(box: Uint8Array) {
  let s = "";
  for (let i = 0; i < box.length; i += 8192)
    s += String.fromCharCode(...box.subarray(i, i + 8192));
  return btoa(s);
}
export function unbase(s: string) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
