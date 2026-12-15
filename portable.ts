import type { DataAdapter } from "obsidian";

const coreSettings = new Set([
  "app.json",
  "appearance.json",
  "hotkeys.json",
  "core-plugins.json",
  "bookmarks.json",
  "daily-notes.json",
  "templates.json",
  "graph.json",
  "types.json",
  "command-palette.json",
  "page-preview.json",
  "backlink.json",
  "outgoing-link.json",
  "outline.json",
  "switcher.json",
  "note-composer.json",
  "canvas.json",
  "bases.json",
  "slides.json",
  "file-explorer.json",
  "word-count.json",
  "properties.json",
  "random-note.json",
  "slash-command.json",
  "editor-status.json",
  "footnotes.json",
  "tags.json",
]);
const pluginFiles = new Set(["main.js", "manifest.json", "styles.css"]);
const localPlugins = new Set([
  "diwan",
  "diwan-independent",
  "diwan-livesync-r2",
  "obsidian-livesync",
  "obsidian42-brat",
  "nldates-revived",
  "nldates",
  "natural-language-dates",
  "rozgo",
  "recent-files-obsidian",
  "digitalgarden",
  "google-drive-sync",
]);
const pluginId = /^[a-z0-9][a-z0-9_-]*$/;
const validSegment = (segment: string) =>
  !!segment &&
  !segment.startsWith(".") &&
  !/[. ]$|[\\\x00-\x1f:*?"<>|]/.test(segment);
export const portablePluginList = "diwan-portable-plugins.json";

/** Only files that belong to the portable Obsidian profile can be sent or reflected. */
export function isDiwanPortablePath(
  path: string,
  configDir: string,
  directory = false,
): boolean {
  if (!configDir) return false;
  if (path === configDir) return directory;
  if (!path.startsWith(configDir + "/")) return false;
  const parts = path.slice(configDir.length + 1).split("/");
  if (!parts.every(validSegment)) return false;
  const [category = "", name = "", file = ""] = parts;
  if (directory && parts.length === 1)
    return ["themes", "snippets", "plugins"].includes(category);
  if (!directory && parts.length === 1)
    return coreSettings.has(category) || category === portablePluginList;
  if (
    category === "plugins" &&
    pluginId.test(name) &&
    !localPlugins.has(name)
  ) {
    return directory
      ? parts.length === 2
      : parts.length === 3 && pluginFiles.has(file);
  }
  if (category === "themes") {
    return directory
      ? parts.length === 2
      : parts.length === 3 &&
          (file === "theme.css" || file === "manifest.json");
  }
  return (
    !directory &&
    category === "snippets" &&
    parts.length === 2 &&
    name.endsWith(".css")
  );
}

type ProfileAdapter = Pick<DataAdapter, "exists" | "read" | "write">;

function validIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value.filter(
        (id): id is string => typeof id === "string" && pluginId.test(id),
      ),
    ),
  ];
}

async function readIds(
  adapter: ProfileAdapter,
  path: string,
): Promise<string[] | undefined> {
  if (!(await adapter.exists(path))) return undefined;
  return validIds(JSON.parse(await adapter.read(path)));
}

export async function recordDiwanPortablePlugins(
  adapter: ProfileAdapter,
  configDir: string,
  previous?: string,
  write = true,
): Promise<string | undefined> {
  const selected = await readIds(
    adapter,
    `${configDir}/community-plugins.json`,
  );
  if (!selected) return;
  const path = `${configDir}/${portablePluginList}`;
  const content = JSON.stringify(
    selected.filter((id) => !localPlugins.has(id)).sort(),
  );
  if (
    write &&
    content !== previous &&
    (!(await adapter.exists(path)) || (await adapter.read(path)) !== content)
  ) {
    await adapter.write(path, content);
  }
  return content;
}

export async function restoreDiwanPortablePlugins(
  adapter: ProfileAdapter,
  configDir: string,
  mobile: boolean,
  compatible: (version: string) => boolean,
): Promise<number> {
  const selected = await readIds(adapter, `${configDir}/${portablePluginList}`);
  if (!selected?.length) return 0;
  const path = `${configDir}/community-plugins.json`;
  const existing = (await readIds(adapter, path)) ?? [];
  const restored = new Set(existing);
  for (const id of selected) {
    if (localPlugins.has(id) || restored.has(id)) continue;
    const folder = `${configDir}/plugins/${id}`;
    if (
      !(await adapter.exists(folder + "/manifest.json")) ||
      !(await adapter.exists(folder + "/main.js"))
    )
      continue;
    try {
      const manifest = JSON.parse(
        await adapter.read(folder + "/manifest.json"),
      ) as Record<string, unknown>;
      if (
        manifest.id !== id ||
        typeof manifest.minAppVersion !== "string" ||
        !compatible(manifest.minAppVersion) ||
        (mobile && manifest.isDesktopOnly === true)
      )
        continue;
      restored.add(id);
    } catch {
      // A malformed plug-in manifest must not prevent the rest of the profile from restoring.
    }
  }
  const added = restored.size - existing.length;
  if (added > 0)
    await adapter.write(path, JSON.stringify([...restored], null, 2));
  return added;
}

export type Inventory = Record<string, string>;
export function validateInventory(value: unknown): asserts value is Inventory {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid settings list");
  const names = new Set<string>();
  for (const [path, id] of Object.entries(value)) {
    const name = path.normalize("NFC").toLowerCase();
    if (
      path.length > 512 ||
      names.has(name) ||
      names.size >= 512 ||
      !isDiwanPortablePath("vault/" + path, "vault") ||
      typeof id !== "string" ||
      !/^[a-f0-9]{64}$/.test(id)
    )
      throw Error("Invalid settings entry");
    names.add(name);
  }
}
