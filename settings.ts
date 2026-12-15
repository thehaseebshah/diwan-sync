import type { DataAdapter } from "obsidian";
import {
  isDiwanPortablePath,
  portablePluginList,
  recordDiwanPortablePlugins,
  restoreDiwanPortablePlugins,
  validateInventory,
  type Inventory,
} from "./portable.ts";
import { fingerprint, type Service } from "./remote.ts";

type Adapter = Pick<
  DataAdapter,
  "exists" | "read" | "write" | "list" | "mkdir" | "stat"
>;
type Baseline = { local: Inventory; cloud: Inventory };
const encode = (text: string) => new TextEncoder().encode(text);
const digest = (text: string) => fingerprint(encode(text));
const limit = 8 * 1024 * 1024;
const decode = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const check = (p: string, text: string) => {
  if (encode(text).length > limit) throw Error("Setting exceeds 8 MiB: " + p);
  if (p.endsWith(".json")) {
    const value = JSON.parse(text);
    if (
      !value ||
      typeof value !== "object" ||
      (p === portablePluginList && !Array.isArray(value))
    )
      throw Error("Invalid settings file: " + p);
  }
};
async function ensureDir(a: Adapter, file: string) {
  let current = "";
  for (const part of file.split("/").slice(0, -1)) {
    current = current ? current + "/" + part : part;
    if (!(await a.exists(current))) await a.mkdir(current);
  }
}
export async function syncSettings(
  a: Adapter,
  dir: string,
  api: Service,
  base: Baseline | undefined,
  mobile: boolean,
  compatible: (v: string) => boolean,
  guard: () => void = () => {},
) {
  const { files, version } = (await (await api.request("settings")).json()) as {
    files: Inventory;
    version: string | null;
  };
  validateInventory(files);
  if (base && Object.keys(base.cloud).some((p) => !files[p]))
    throw Error("The saved settings profile is incomplete.");
  const local: Inventory = {};
  const read = async (p: string) =>
    p === portablePluginList
      ? await recordDiwanPortablePlugins(a, dir, undefined, false)
      : (await a.exists(dir + "/" + p))
        ? await a.read(dir + "/" + p)
        : undefined;
  async function scan(folder: string) {
    const list = await a.list(folder);
    for (const child of list.folders)
      if (isDiwanPortablePath(child, dir, true)) await scan(child);
    for (const file of list.files) {
      if (!isDiwanPortablePath(file, dir)) continue;
      const p = file.slice(dir.length + 1);
      if (p === portablePluginList) continue;
      if (((await a.stat(file))?.size ?? 0) > limit)
        throw Error("Setting exceeds 8 MiB: " + p);
      const text = await read(p);
      if (text === undefined) throw Error("Settings changed while scanning");
      check(p, text);
      local[p] = await digest(text);
    }
  }
  await scan(dir);
  const selected = await read(portablePluginList);
  if (selected !== undefined)
    local[portablePluginList] = await digest(selected);
  validateInventory({ ...files, ...local });
  const uploads: string[] = [],
    downloads: string[] = [];
  for (const p of new Set([...Object.keys(files), ...Object.keys(local)])) {
    if (files[p] === local[p]) continue;
    if (!base) {
      (files[p] ? downloads : uploads).push(p);
      continue;
    }
    const changedHere = local[p] !== base.local[p],
      changedThere = files[p] !== base.cloud[p];
    if (changedHere && changedThere)
      throw Error(
        "Both devices changed " +
          p +
          ". Resolve the difference before syncing settings.",
      );
    if (changedThere) downloads.push(p);
    else if (changedHere && local[p]) uploads.push(p);
  }
  const staged = new Map<string, string>();
  let bytes = 0;
  for (const p of downloads) {
    guard();
    const data = new Uint8Array(
      await (await api.request("settings/" + files[p])).arrayBuffer(),
    );
    if (
      (bytes += data.length) > 64 * 1024 * 1024 ||
      (await fingerprint(data)) !== files[p]
    )
      throw Error("Settings download size or checksum failed");
    const text = decode.decode(data);
    check(p, text);
    staged.set(p, text);
  }
  // Finish file uploads before advertising a new plugin list.
  for (const p of uploads) {
    guard();
    const value = await read(p);
    if (value === undefined || (await digest(value)) !== local[p])
      throw Error("Settings changed while uploading");
    await api.request("settings/" + local[p], encode(value), "PUT");
  }
  const cloud = { ...files };
  let current = version;
  uploads.sort(
    (a, b) =>
      Number(a === portablePluginList) - Number(b === portablePluginList),
  );
  for (let start = 0; start < uploads.length; start += 40) {
    guard();
    for (const p of uploads.slice(start, start + 40)) cloud[p] = local[p]!;
    const result = (await (
      await api.request("settings", { files: cloud, version: current })
    ).json()) as { version: string };
    current = result.version;
  }
  const backup =
    dir + "/plugins/diwan-independent/backups/" + crypto.randomUUID() + "/";
  async function save(p: string, value: string) {
    guard();
    const dest = dir + "/" + p;
    if (await a.exists(dest)) {
      const old = await a.read(dest);
      if (value === old) return;
      if (
        p !== portablePluginList &&
        p !== "community-plugins.json" &&
        (await digest(old)) !== local[p]
      )
        throw Error("Settings changed during restore");
      await ensureDir(a, backup + p);
      await a.write(backup + p, old);
      if ((await a.read(backup + p)) !== old || (await a.read(dest)) !== old)
        throw Error("Settings backup failed");
    } else {
      if (local[p] && p !== portablePluginList)
        throw Error("Settings changed during restore");
      await ensureDir(a, dest);
      if (await a.exists(dest)) throw Error("Settings changed during restore");
    }
    guard();
    await a.write(dest, value);
    if ((await a.read(dest)) !== value)
      throw Error("Settings write could not be verified");
  }
  for (const [p, value] of staged) {
    const now = await read(p);
    if ((now === undefined ? undefined : await digest(now)) !== local[p])
      throw Error("Settings changed during restore");
    await save(p, value);
    local[p] = files[p]!;
  }
  let enabled = 0;
  if (
    staged.has(portablePluginList) ||
    downloads.some((p) => p.startsWith("plugins/"))
  ) {
    // Capture writes to the actual list so the same backup checks apply.
    enabled = await restoreDiwanPortablePlugins(
      {
        read: (p) => a.read(p),
        exists: (p) => a.exists(p),
        write: async (_, text) => save("community-plugins.json", text),
      },
      dir,
      mobile,
      compatible,
    );
    const actual = await read(portablePluginList);
    if (actual !== undefined) local[portablePluginList] = await digest(actual);
  }
  return {
    base: { local, cloud },
    sent: uploads.length,
    received: downloads.length,
    enabled,
  };
}
