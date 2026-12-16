import { versions } from "./history.ts";
import { publicationIds } from "./publication-ids.ts";
import {
  buildSite,
  type SiteManifest,
  type SiteNote,
  type SiteSettings,
} from "./renderer/publish/site.ts";
import { setPublished } from "./renderer/publish/address.ts";
import { fingerprint, type Service } from "./remote.ts";
import { canonical, type Head } from "./sync.ts";
import type { vault } from "./core.ts";
type State = { id: string | null; manifest: SiteManifest | null };
type Client = Awaited<ReturnType<typeof vault>>;
export type Session = {
  id?: string;
  canPublish: boolean;
  publicOrigin?: string;
  owner: boolean;
};
export async function siteState(service: Service): Promise<State> {
  return (await service.request("site/state")).json();
}
export async function prepareSite(
  service: Service,
  client: Client,
  session: Session,
  previous: State,
  heads: Head[],
  choices: Map<string, "publish" | "remove">,
  title: string,
  refreshFiles = new Set<string>(),
  options?: Omit<SiteSettings, "title"> & { redirects: Record<string, string> },
) {
  const origin = session.publicOrigin;
  if (!session.canPublish || !origin || !title.trim())
    throw Error("Site unavailable or missing title");
  const notes: SiteNote[] = [];
  const now = Date.now(),
    old = previous.manifest;
  const used = new Set<string>();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  async function asset(hash: string) {
    const data = new Uint8Array(
      await (await service.request("site/asset/" + hash)).arrayBuffer(),
    );
    if ((await fingerprint(data)) !== hash)
      throw Error("Published snapshot changed");
    return data;
  }
  for (const page of Object.values(old?.pages ?? {})) {
    if (!page.fileId || choices.has(page.fileId)) continue;
    if (!page.sourceHash) throw Error("Missing published snapshot");
    notes.push({
      path: page.path,
      text: decoder.decode(await asset(page.sourceHash)),
      fileId: page.fileId,
      modifiedAt: page.tended,
    });
  }
  const { byFile } = await publicationIds(old);
  const review: string[] = [];
  for (const [fileId, action] of choices) {
    const live = Object.values(old?.pages ?? {}).find(
      (p) => p.fileId === fileId,
    );
    if (action === "remove") {
      if (!live) throw Error("Note is not on the site");
      review.push("Remove " + live.path);
      continue;
    }
    const matches = heads.filter(
      (h) => (byFile.get(h.row.file) ?? h.row.file) === fileId,
    );
    const h = matches[0];
    if (
      !h ||
      matches.length !== 1 ||
      h.deleted ||
      !h.path.toLowerCase().endsWith(".md")
    )
      throw Error("Select a current, conflict-free note");
    const data = await client.read(service, h.row);
    if (!data) throw Error("Missing note");
    notes.push({
      path: h.path,
      text: setPublished(decoder.decode(data), true),
      fileId,
      modifiedAt: now,
    });
    review.push((live ? "Update " : "Publish ") + h.path);
  }
  for (const n of notes) {
    const k = canonical(n.path);
    if (used.has(k)) throw Error("Two notes share a path");
    used.add(k);
  }
  const priorFiles = new Map(
    Object.values(old?.files ?? {}).map((f) => [f.path, f.hash]),
  );
  const attachments = heads.filter(
    (h) => !h.deleted && !h.path.toLowerCase().endsWith(".md"),
  );
  const files = [
    ...new Set([...priorFiles.keys(), ...attachments.map((h) => h.path)]),
  ];
  const { redirects = old?.redirects ?? {}, ...changes } = options ?? {};
  const settings = {
    ...old?.settings,
    title: title.trim(),
    intro: old?.settings.intro ?? "",
    about: old?.settings.about ?? "",
    links: old?.settings.links ?? [],
    ...changes,
  };
  if (settings.title !== old?.settings.title)
    review.push("Site title · " + settings.title);
  if (options)
    for (const [key, value] of Object.entries(changes)) {
      const last =
        old?.settings?.[key as keyof SiteSettings] ??
        (Array.isArray(value) ? [] : key === "theme" ? "system" : "");
      if (JSON.stringify(last) !== JSON.stringify(value))
        review.push(key + " · " + JSON.stringify(value));
    }
  const removeRedirects = Object.keys(old?.redirects ?? {}).filter(
    (path) => !Object.hasOwn(redirects, path),
  );
  for (const from of removeRedirects) review.push("Remove redirect · " + from);
  const build = await buildSite({
    legacyRedirects: redirects,
    removeRedirects,
    notes,
    files,
    previous: old,
    settings,
    baseUrl: origin,
    now,
    chosen: notes.map((n) => n.path),
  });
  if (build.pages.length !== notes.length)
    throw Error("An address could not be built");
  for (const [from, to] of Object.entries(redirects)) {
    if (old?.redirects[from] === to) continue;
    if (build.manifest.redirects[from] !== to)
      throw Error("Check redirect destination · " + from);
    review.push("Redirect " + from + " → " + to);
  }
  const buffers = new Map<string, Uint8Array>();
  let total = 0;
  for (const f of build.files) {
    const item = build.manifest.files[f.address]!;
    const prior = priorFiles.get(f.path);
    if (prior && !refreshFiles.has(f.path)) {
      item.hash = prior;
      continue;
    }
    const matches = attachments.filter((h) => h.path === f.path);
    const h = matches[0];
    if (
      !h ||
      matches.length !== 1 ||
      heads.filter((v) => v.row.file === h.row.file).length !== 1
    )
      throw Error("Review attachment conflict: " + f.path);
    const data = await client.read(service, h.row);
    if (!data) throw Error("Missing attachment");
    total += data.length;
    if (total > 64 * 1024 * 1024)
      throw Error("Publish fewer attachments at once");
    item.hash = await fingerprint(data);
    if (item.hash === prior) continue;
    buffers.set(item.hash, data);
    review.push(
      (prior ? "Replace public attachment · " : "Make attachment public · ") +
        f.path,
    );
  }
  for (const oldPath of priorFiles.keys())
    if (!build.files.some((f) => f.path === oldPath))
      review.push("Remove attachment · " + oldPath);
  for (const p of build.pages)
    if (choices.has(p.fileId)) review.push("Address · " + p.address);
  if (!review.length) throw Error("Select a change first");
  return {
    review,
    async commit() {
      // The reviewed manifest is fixed. A concurrent publication must be reviewed again.
      const blobs = new Map([...build.blobs, ...buffers]);
      const hashes = [...blobs.keys()];
      for (let i = 0; i < hashes.length; i += 500) {
        const { missing } = await (
          await service.request("site/missing", hashes.slice(i, i + 500))
        ).json();
        for (const hash of missing) {
          const data = blobs.get(hash);
          if (!data) throw Error("Unknown asset");
          await service.request("site/asset/" + hash, data);
        }
      }
      await service.request("site/commit", {
        expected: previous.id,
        manifest: build.manifest,
      });
    },
  };
}

// The URL and the plugin both identify a specific saved version, never a title.
export async function reviewNote(
  service: Service,
  client: Client,
  session: Session,
  heads: Head[],
  focus: string,
  remove = false,
) {
  const head = heads.find((h) => h.row.file + "." + h.row.id === focus);
  if (
    !head ||
    head.deleted ||
    heads.filter((h) => h.row.file === head.row.file).length !== 1
  )
    throw Error(
      "This note changed or has a conflict. Sync and review it again.",
    );
  const { file: vaultFile, id: reviewedId } = head.row;
  const previous = await siteState(service);
  const { byFile } = await publicationIds(previous.manifest);
  const file = byFile.get(head.row.file) ?? head.row.file;
  const title = previous.manifest?.settings.title || "Diwan";
  const plan = await prepareSite(
    service,
    client,
    session,
    previous,
    heads,
    new Map([[file, remove ? "remove" : "publish"]]),
    title,
  );
  const data = await client.read(service, head.row);
  if (!data) throw Error("Note unavailable.");
  return {
    review: plan.review,
    source: new TextDecoder("utf-8", { fatal: true }).decode(data),
    async commit() {
      const { heads: latest } = await versions(client, service, vaultFile);
      if (latest.length !== 1 || latest[0] !== reviewedId)
        throw Error(
          "The note changed. Review the latest version before publishing.",
        );
      await plan.commit();
    },
  };
}
