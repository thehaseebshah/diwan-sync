import { mergeSiblings } from "./merge.ts";
import { maxFile } from "./core.ts";
import { checkPath, type vault, type Write } from "./core.ts";
import { fingerprint, type Row, type Service } from "./remote.ts";
type Client = Awaited<ReturnType<typeof vault>>;
export type Head = { row: Row; path: string; deleted: boolean };
export type Base = { path: string; hash: string; revision: string };
export type Pending = { write: Write; base: Base | null };
export type State = {
  cursor: number;
  heads: Map<string, Head[]>;
  local: Map<string, Base>;
  pending?: Pending;
  applying?: { file: string; previous?: Base; next: Base | null };
};
export const empty = (): State => ({
  cursor: 0,
  heads: new Map(),
  local: new Map(),
});
export type Disk = {
  list(): string[];
  renameCase?(from: string, to: string, hash: string): Promise<void>;
  modified?(path: string): number;
  dirty?(path: string): boolean;
  unchanged?(path: string, hash: string): boolean;
  tooLarge?(path: string): boolean;
  read(path: string): Promise<Uint8Array | null>;
  replace(
    path: string,
    previous: string | null,
    data: Uint8Array | null,
  ): Promise<void>;
};
export const canonical = (s: string) => s.normalize("NFC").toLowerCase();
export { maxFile } from "./core.ts";

export async function pull(
  client: Client,
  remote: Service,
  state: State,
  checkpoint?: Checkpoint,
) {
  let saved = state.cursor;
  // Publish a page to the local index only after every revision checksum matches.
  for (;;) {
    const rows = await remote
      .page("changes", state.cursor)
      .catch(async (error) => {
        if (saved !== state.cursor) await checkpoint?.(state);
        throw error;
      });
    const changes: Head[] = [];
    let cursor = state.cursor;
    for (const row of rows) {
      if (row.seq !== cursor + 1) throw Error("Gap in revision history");
      const m = await client.metadata(row);
      changes.push({ row, path: m.path, deleted: m.blocks === null });
      cursor = row.seq;
    }
    for (const h of changes) {
      const { file, parents } = h.row;
      const previous = state.heads.get(file) ?? [];
      state.heads.set(file, [
        ...previous.filter((p) => !parents.includes(p.row.id)),
        h,
      ]);
    }
    state.cursor = cursor;
    if (rows.length < 64) break;
    if (state.cursor - saved >= 512) {
      await checkpoint?.(state);
      saved = state.cursor;
    }
  }
}

// Rebuild separately. Network failures leave the previous index and local
// edit baselines intact. No file writes, uploads or deletions run during repair.
export async function rebuildIndex(
  client: Client,
  remote: Service,
  state: State,
) {
  if (state.pending || state.applying)
    throw Error("Finish the interrupted sync before repairing.");
  const rebuilt = empty();
  await pull(client, remote, rebuilt);
  if (
    rebuilt.cursor < state.cursor ||
    [...state.local.keys()].some((file) => !rebuilt.heads.has(file))
  )
    throw Error("Incomplete remote history. The local index was kept.");
  return rebuilt;
}

// Keep intermediate names too: an in-flight upload can checkpoint one of them.
export function rememberMove(
  moves: Map<string, string>,
  from: string,
  to: string,
) {
  for (const [source, destination] of moves)
    if (destination === from) moves.set(source, to);
  // A previous occupant of the destination may itself have moved away.
  if (moves.get(to) === to) moves.delete(to);
  if (from !== to && !moves.has(from)) moves.set(from, to);
}

export const pendingDeletion = "Open the sync log to review ";

export type MissingNote = {
  path: string;
  revision: string;
  candidate?: string;
  hash?: string;
};
export type Decision = MissingNote & {
  action: "rename" | "separate" | "restore" | "delete";
};
export type ReviewOptions = {
  beforeScan?: () => void;
  removed?: ReadonlySet<string>;
  pending?: MissingNote[];
  decision?: Decision;
  queue?: (uploads: number, downloads: number) => void;
};
export type Checkpoint = (state: State, file?: string) => Promise<void>;
export async function sync(
  client: Client,
  remote: Service,
  disk: Disk,
  state: State,
  save: Checkpoint,
  approve: (
    direction: "upload" | "download",
    paths: string[],
  ) => Promise<boolean> = async () => false,
  progress?: (done: number, total: number) => void,
  activity?: (action: string, path: string) => void,
  moves?: ReadonlyMap<string, string>,
  review: ReviewOptions = {},
) {
  const issues = new Set<string>();
  const uploads = new Set<string>(),
    downloadsWaiting = new Set<string>();
  function reportQueue() {
    review.queue?.(uploads.size, downloadsWaiting.size);
  }
  const conflicts = new Set<string>();
  async function finish() {
    const pending = state.pending;
    if (!pending) return;
    const file = pending.write.revision.file;
    const previous = state.local.get(file)?.path;
    await client.push(remote, pending.write);
    if (pending.base) state.local.set(file, pending.base);
    else state.local.delete(file);
    state.pending = undefined;
    await save(state, file);
    if (pending.base) uploads.delete(pending.base.path);
    if (previous) uploads.delete(previous);
    reportQueue();
    const path = pending.base?.path;
    if (!path && previous) activity?.("Sent deletion", previous);
    else if (path && pending.write.revision.parents.length < 2) {
      if (previous && previous !== path)
        activity?.("Sent move", previous + " → " + path);
      else activity?.("Uploaded", path);
    }
  }
  if (state.applying) {
    const { file, previous, next } = state.applying;
    const oldGone =
      !previous ||
      previous.path === next?.path ||
      (await disk.read(previous.path)) === null;
    const after = next ? await disk.read(next.path) : null;
    if (
      oldGone &&
      (!next || (after && (await fingerprint(after)) === next.hash))
    ) {
      if (next) state.local.set(file, next);
      else state.local.delete(file);
    } else if (
      previous &&
      next &&
      previous.path !== next.path &&
      canonical(previous.path) === canonical(next.path) &&
      after &&
      disk.list().includes(next.path) &&
      (await fingerprint(after)) === previous.hash
    ) {
      // Interruption between the native rename and the checked content write.
      state.local.set(file, { ...previous, path: next.path });
    }
    state.applying = undefined;
    await save(state, file);
  }
  await finish();
  await pull(client, remote, state, save);
  await save(state);
  review.beforeScan?.();
  const files = new Map<string, string>();
  for (const path of disk.list()) {
    checkPath(path);
    if (files.has(canonical(path)))
      throw Error("Case or Unicode collision: " + path);
    files.set(canonical(path), path);
  }
  const owners = new Map<string, string>();
  const collisions = new Set<string>();
  function claim(file: string, path: string) {
    const k = canonical(path),
      other = owners.get(k);
    if (other && other !== file) {
      collisions.add(file);
      collisions.add(other);
      issues.add("Path collision: " + path);
    }
    owners.set(k, file);
  }
  for (const [file, heads] of state.heads)
    for (const h of heads) if (!h.deleted) claim(file, h.path);
  // Free an occupied name before reusing it. Commit the outgoing move
  // first so a suspended device can resume from a valid intermediate state.
  if (moves?.size) {
    const incoming = new Set<string>();
    for (const b of state.local.values()) {
      const target = moves.get(b.path);
      if (target && !files.has(canonical(b.path))) incoming.add(target);
    }
    for (const [file, b] of state.local) {
      const target = moves.get(b.path);
      if (!target || !incoming.has(b.path) || !files.has(canonical(b.path)))
        continue;
      const key = canonical(target);
      const heads = state.heads.get(file);
      if (
        files.get(key) !== target ||
        owners.has(key) ||
        collisions.has(file) ||
        heads?.length !== 1 ||
        heads[0]!.row.id !== b.revision ||
        disk.tooLarge?.(target)
      ) {
        // While a dependency is blocked, never send its destination as new.
        if (files.has(key)) claim(file, target);
        collisions.add(file);
        issues.add("Rename blocked: " + target);
        continue;
      }
      await publish(file, b, target, await load(target));
      owners.delete(canonical(b.path));
      claim(file, target);
      await pull(client, remote, state, save);
      await save(state);
      if (state.heads.get(file)?.length !== 1)
        return ["Review competing revisions: " + target];
      // Another device may have written while the first move was in flight.
      for (const [id, heads] of state.heads)
        for (const h of heads) if (!h.deleted) claim(id, h.path);
    }
  }
  // The same sequence may arrive in one pull. Only move an unchanged
  // local copy to an empty target before assigning the vacated path.
  for (const [file, b] of state.local) {
    const key = canonical(b.path),
      owner = owners.get(key);
    if (
      !owner ||
      owner === file ||
      collisions.has(owner) ||
      collisions.has(file)
    )
      continue;
    const heads = state.heads.get(file),
      head = heads?.[0];
    if (
      heads?.length !== 1 ||
      !head ||
      head.deleted ||
      files.get(key) !== b.path ||
      disk.tooLarge?.(head.path) ||
      disk.tooLarge?.(b.path) ||
      moves?.has(b.path)
    )
      continue;
    const data = await disk.read(b.path);
    if (!data || (await fingerprint(data)) !== b.hash) continue;
    const incoming = await client.read(remote, head.row);
    if (!incoming) throw Error("Expected file");
    const next = await fingerprint(incoming);
    const occupied = files.get(canonical(head.path));
    if (
      occupied &&
      (occupied !== head.path ||
        (await fingerprint(await load(occupied))) !== next)
    )
      continue;
    await receive(file, head, b, b.hash, incoming, next);
    files.delete(key);
    files.set(canonical(head.path), head.path);
  }
  const removals = [...state.local].filter(([file, base]) => {
    const heads = state.heads.get(file);
    return (
      heads?.length === 1 &&
      heads[0]!.deleted &&
      files.has(canonical(base.path))
    );
  });
  const allowTrash =
    removals.length > 0 &&
    (await approve(
      "download",
      removals.map(([, b]) => b.path),
    ));
  async function retire(file: string, base: Base, present: boolean) {
    if (present) {
      state.applying = { file, previous: base, next: null };
      await save(state, file);
      await disk.replace(base.path, base.hash, null);
      state.applying = undefined;
    }
    state.local.delete(file);
    downloadsWaiting.delete(file);
    reportQueue();
    await save(state, file);
    if (present) activity?.("Moved to trash", base.path);
  }
  // A peer can delete a note and reuse its name while this device is offline.
  // Retire the old identity only when the local copy is still exactly its base.
  for (const [file, b] of state.local) {
    const key = canonical(b.path),
      owner = owners.get(key);
    const old = state.heads.get(file),
      replacement = owner && state.heads.get(owner);
    if (
      owner &&
      !collisions.has(owner) &&
      !state.local.has(owner) &&
      old?.length === 1 &&
      old[0]!.deleted &&
      replacement &&
      replacement.length === 1 &&
      replacement[0]!.path === b.path &&
      (!files.has(key) || (allowTrash && files.get(key) === b.path)) &&
      !disk.tooLarge?.(b.path)
    ) {
      const data = await disk.read(b.path);
      if (
        (!data && !files.has(key)) ||
        (data && allowTrash && (await fingerprint(data)) === b.hash)
      ) {
        await retire(file, b, !!data);
        files.delete(key);
        continue;
      }
    }
    claim(file, b.path);
  }
  const missing = new Map<string, string[]>();
  const renamed = new Map<string, string>();
  // Match Obsidian's explicit moves before comparing bytes. A user may
  // rename and edit between checks, even when other notes have identical text.
  for (const [file, b] of state.local) {
    if (files.has(canonical(b.path))) continue;
    const target = moves?.get(b.path);
    if (target && files.get(canonical(target)) === target) {
      renamed.set(file, target);
      claim(file, target); // conflicting owners go to review, never overwrite
    } else {
      missing.set(b.hash, [...(missing.get(b.hash) ?? []), file]);
    }
  }
  const extras = new Map<string, string[]>();
  async function load(path: string) {
    const data = await disk.read(path);
    if (!data) throw Error("Vault changed during scan. Retry sync.");
    if (data.length > maxFile) throw Error("File exceeds 96 MiB: " + path);
    return data;
  }
  const skipped = new Set<string>();
  for (const [k, path] of files)
    if (disk.tooLarge?.(path)) {
      skipped.add(k);
      issues.add("Over 96 MiB, skipped: " + path);
    }
  for (const [k, path] of files)
    if (missing.size && !owners.has(k) && !skipped.has(k)) {
      const hash = await fingerprint(await load(path));
      extras.set(hash, [...(extras.get(hash) ?? []), path]);
    }
  for (const [hash, paths] of extras) {
    const ids = missing.get(hash);
    if (ids?.length === 1 && paths.length === 1) {
      renamed.set(ids[0]!, paths[0]!);
      claim(ids[0]!, paths[0]!);
    }
  }
  const deletions = [...state.local].filter(
    ([file, b]) =>
      !files.has(canonical(b.path)) &&
      !renamed.has(file) &&
      !state.heads.get(file)?.some((h) => h.deleted),
  );
  // One vanished note and one new note are a possible move, never proof.
  // Hold the new upload until the user chooses how to treat this pair.
  const unknown = deletions.filter(
    ([id, b]) =>
      !review.removed?.has(b.path) &&
      /\.md$/i.test(b.path) &&
      state.heads.get(id)?.length === 1 &&
      !collisions.has(id),
  );
  const candidates = [...extras].flatMap(([hash, paths]) =>
    paths
      .filter((p) => /\.md$/i.test(p) && !owners.has(canonical(p)))
      .map((candidate) => ({ candidate, hash })),
  );
  const held = new Set<string>();
  // Without a rename event, a missing conflicted note and one new draft
  // are ambiguous. Never create a second history behind the user's back.
  if (
    deletions.length === 1 &&
    candidates.length === 1 &&
    (state.heads.get(deletions[0]![0])?.length ?? 0) > 1 &&
    !review.removed?.has(deletions[0]![1].path)
  )
    held.add(candidates[0]!.candidate);
  const restore = new Set<string>();
  const approved = new Set<string>();
  const decision = review.decision;
  const requests: string[] = [];
  for (const [file, base] of deletions) {
    if (collisions.has(file) || state.heads.get(file)?.length !== 1) continue;
    const pair =
      unknown.length === 1 && unknown[0]![0] === file && candidates.length === 1
        ? candidates[0]
        : undefined;
    const item = {
      path: base.path,
      revision: state.heads.get(file)![0]!.row.id,
      ...pair,
    };
    const choice =
      decision &&
      decision.path === item.path &&
      decision.revision === item.revision &&
      decision.candidate === item.candidate &&
      decision.hash === item.hash
        ? decision.action
        : undefined;
    if (pair && review.pending && choice !== "separate") {
      if (
        choice === "rename" &&
        (await disk.read(base.path)) === null &&
        (await fingerprint(await load(pair.candidate))) === pair.hash
      ) {
        renamed.set(file, pair.candidate);
        claim(file, pair.candidate);
      } else {
        held.add(pair.candidate);
        review.pending.push(item);
      }
      continue;
    }
    if (choice === "restore") restore.add(file);
    else if (choice === "delete" && item.revision === base.revision)
      approved.add(base.path);
    else requests.push(base.path);
  }
  // An unrelated missing file
  // must never grant or block permission for the rest.
  const witnessedPaths = new Set(
    requests.filter((path) => review.removed?.has(path)),
  );
  for (const witnessed of [true, false]) {
    const group = requests.filter(
      (path) => witnessedPaths.has(path) === witnessed,
    );
    if (group.length && (await approve("upload", group)))
      for (const path of group) approved.add(path);
  }
  async function publish(
    file: string,
    base: Base | undefined,
    path: string,
    data: Uint8Array | null,
  ) {
    uploads.add(path);
    reportQueue();
    const write = await client.prepare(
      file,
      base ? [base.revision] : [],
      path,
      data,
    );
    state.pending = {
      write,
      base: data
        ? { path, revision: write.revision.id, hash: await fingerprint(data) }
        : null,
    };
    await save(state, file);
    await finish();
  }
  const fresh = [...files].filter(
    ([k, p]) => !held.has(p) && !owners.has(k) && !skipped.has(k),
  );
  for (const [, path] of fresh) uploads.add(path);
  for (const path of held) uploads.add(path);
  for (const path of approved) uploads.add(path);
  const total = state.heads.size + fresh.length;
  let processed = 0;
  function tick() {
    if (processed % 20 === 0) progress?.(processed, total);
    processed++;
  }
  // A mobile app may be suspended partway through a scan. Prioritize
  // new or changed heads before rechecking unchanged local revisions.
  const downloads = [],
    incomingFirst = [],
    settled = [];
  for (const entry of state.heads) {
    const [file, heads] = entry;
    const base = state.local.get(file);
    if (heads.length === 1 && base?.revision === heads[0]!.row.id) {
      settled.push(entry);
      const path = renamed.get(file) ?? files.get(canonical(base.path));
      if (restore.has(file)) downloadsWaiting.add(file);
      else if (path && (path !== base.path || disk.dirty?.(path)))
        uploads.add(path);
    } else if (
      !base &&
      heads.length === 1 &&
      !heads[0]!.deleted &&
      !files.has(canonical(heads[0]!.path))
    )
      downloads.push(entry);
    else incomingFirst.push(entry);
  }
  for (const [file, heads] of [...downloads, ...incomingFirst])
    if (heads.length === 1 && (!heads[0]!.deleted || state.local.has(file)))
      downloadsWaiting.add(file);
  reportQueue();
  // Timestamps affect scheduling only. A timestamp never proves file equality.
  const modified = disk.modified;
  if (modified) {
    const times = new Map(
      settled.map(([key, heads]) => [key, modified(heads[0]!.path)]),
    );
    settled.sort(([a], [b]) => times.get(b)! - times.get(a)!);
  }
  for (const [file, heads] of [...downloads, ...incomingFirst, ...settled]) {
    tick();
    if (collisions.has(file)) continue;
    const base = state.local.get(file);
    const head = heads[0]!;
    const path = base
      ? (renamed.get(file) ?? files.get(canonical(base.path)))
      : files.get(canonical(head.path));
    if (path && skipped.has(canonical(path))) continue;
    if (
      base &&
      heads.length === 1 &&
      head.row.id === base.revision &&
      path === base.path &&
      disk.unchanged?.(path, base.hash)
    )
      continue;
    if (!base && head.deleted && heads.length === 1) continue;
    const data = path ? await load(path) : null;
    const hash = data ? await fingerprint(data) : null;
    if (heads.length > 1) {
      // A move made during conflict still belongs to the same document.
      // Advance just its known branch, keeping every other branch intact.
      if (
        base &&
        path &&
        data &&
        renamed.get(file) === path &&
        heads.some((h) => h.row.id === base.revision && !h.deleted)
      )
        await publish(file, base, path, data);
      conflicts.add(file);
      continue;
    }
    if (
      base &&
      !data &&
      !head.deleted &&
      !approved.has(base.path) &&
      !restore.has(file)
    ) {
      if (!review.pending?.some((item) => item.path === base.path))
        review.pending?.push({ path: base.path, revision: head.row.id });
      issues.add(
        pendingDeletion + "a file missing from this device: " + base.path,
      );
      continue;
    }
    if (
      base &&
      !restore.has(file) &&
      (hash !== base.hash || path !== base.path) &&
      !(head.deleted && !data)
    ) {
      // Never claim an unseen remote edit as a parent of an offline write.
      if (!data && (await disk.read(base.path)) !== null)
        throw Error("File reappeared during sync");
      await publish(file, base, path ?? base.path, data);
      if (base.revision !== head.row.id) conflicts.add(file);
      continue;
    }
    if (head.deleted) {
      if (!base) continue;
      if (data && !allowTrash) {
        issues.add(pendingDeletion + "a file deleted elsewhere: " + base.path);
        continue;
      }
      await retire(file, base, !!data);
      continue;
    }
    if (base?.revision === head.row.id && !restore.has(file)) {
      if (path) uploads.delete(path);
      // Staggered stamp expiry already caused this read. Check the actual
      // bytes against the saved revision without requesting any bodies.
      if (data && !(await client.matches(head.row, data)))
        issues.add("Local index mismatch. Run Repair sync: " + base.path);
      continue;
    }
    // Adopt an existing copy only after verifying every ordered block locally.
    if (
      !base &&
      path === head.path &&
      data &&
      hash &&
      (await client.matches(head.row, data))
    ) {
      downloadsWaiting.delete(file);
      state.local.set(file, { path, hash, revision: head.row.id });
      await save(state, file);
      continue;
    }
    const incoming = await client.read(remote, head.row);
    if (!incoming) throw Error("Expected file");
    const next = await fingerprint(incoming);
    if (!base && data && (hash !== next || path !== head.path)) {
      issues.add("Different local copy: " + path);
      continue;
    }
    await receive(file, head, base, hash, incoming, next);
  }
  async function receive(
    file: string,
    head: Head,
    base: Base | undefined,
    hash: string | null,
    incoming: Uint8Array,
    next: string,
    merged = false,
  ) {
    const nextBase = { path: head.path, hash: next, revision: head.row.id };
    async function intend() {
      state.applying = { file, previous: base, next: nextBase };
      await save(state, file);
    }
    if (base && hash && base.path !== head.path) {
      if (canonical(base.path) === canonical(head.path)) {
        if (!disk.renameCase) {
          issues.add("Case-only rename: " + head.path);
          return;
        }
        await intend();
        await disk.renameCase(base.path, head.path, hash);
        if (next !== hash) await disk.replace(head.path, hash, incoming);
      } else {
        const existing = await disk.read(head.path);
        if (existing && (await fingerprint(existing)) !== next) {
          issues.add("Rename blocked: " + head.path);
          return;
        }
        await intend();
        if (!existing) await disk.replace(head.path, null, incoming);
        await disk.replace(base.path, base.hash, null);
      }
    } else if (next !== hash) {
      await intend();
      await disk.replace(head.path, hash, incoming);
    }
    state.applying = undefined;
    state.local.set(file, {
      path: head.path,
      hash: next,
      revision: head.row.id,
    });
    await save(state, file);
    downloadsWaiting.delete(file);
    reportQueue();
    if (merged) activity?.("Merged edits", head.path);
    else if (base && hash && base.path !== head.path)
      activity?.("Received move", base.path + " → " + head.path);
    else if (next !== hash) activity?.("Downloaded", head.path);
  }
  for (const [, path] of fresh) {
    tick();
    await publish(crypto.randomUUID(), undefined, path, await load(path));
  }
  progress?.(total, total);
  const cursorBeforeRefresh = state.cursor;
  await pull(client, remote, state, save);
  await save(state);
  // Resolve only after both source revisions are safely in history. Another
  // device racing this merge cannot overwrite an unseen revision.
  for (const file of conflicts) {
    const pair = state.heads.get(file) ?? [],
      [a, b] = pair;
    const base = state.local.get(file);
    if (
      !a ||
      !b ||
      pair.length > 128 ||
      pair.some((h) => h.deleted) ||
      collisions.has(file) ||
      !base ||
      !pair.some((h) => h.row.id === base.revision)
    )
      continue;
    const local = await disk.read(base.path);
    if (!local || (await fingerprint(local)) !== base.hash) continue;
    // Identical heads need no ancestry search, including after an earlier merge.
    let identical = pair.every((h) => h.path === a.path);
    for (const h of pair)
      if (!(await client.matches(h.row, local))) {
        identical = false;
        break;
      }
    const merged = identical
      ? { path: a.path, data: local }
      : pair.length === 2
        ? await mergeSiblings(client, remote, a.path, a.row, b.row)
        : undefined;
    if (!merged) continue;
    const write = await client.prepare(
      file,
      pair.map((h) => h.row.id),
      merged.path,
      merged.data,
      true,
    );
    // Keep the old local base until the checked disk replacement succeeds.
    state.pending = { write, base };
    await save(state, file);
    await finish();
    await pull(client, remote, state, save);
    await save(state);
    const latest = state.heads.get(file);
    if (latest?.length !== 1 || latest[0]!.row.id !== write.revision.id)
      continue;
    await receive(
      file,
      latest[0]!,
      base,
      base.hash,
      merged.data,
      await fingerprint(merged.data),
      true,
    );
  }
  if (state.cursor !== cursorBeforeRefresh) {
    for (const [file, heads] of state.heads) {
      const h = heads[0]!;
      if (
        heads.length === 1 &&
        h.row.seq > cursorBeforeRefresh &&
        (h.deleted
          ? state.local.has(file)
          : state.local.get(file)?.revision !== h.row.id)
      ) {
        downloadsWaiting.add(file);
        issues.add("Incoming changes waiting for the next sync");
      }
    }
  }
  for (const heads of state.heads.values())
    if (heads.length > 1)
      issues.add("Review competing revisions: " + heads[0]!.path);
  reportQueue();
  return [...issues];
}
