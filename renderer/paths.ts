/**
 * Vault paths: how Diwan names files, which names it accepts, and which
 * files belong to the Vault at all.
 *
 * A vault path is relative to the Vault root, uses "/" separators, has no
 * leading or trailing slash, and is in Unicode NFC form. macOS stores names
 * decomposed (NFD) while Android stores them composed, so every Device
 * normalises to NFC before a path reaches the server.
 */

export type FileKind = "note" | "attachment";

export type PathProblem =
  | "empty"
  | "absolute"
  | "backslash"
  | "dot-segment"
  | "empty-segment"
  | "not-nfc"
  | "replacement-char"
  | "control-char"
  | "too-long"
  | "excluded";

/** Longest path accepted, in UTF-8 bytes. Matches common filesystem limits. */
export const MAX_PATH_BYTES = 1024;

/**
 * Paths that are never part of the Vault on any Device.
 * `.trash` is replaced by Recently deleted; Device settings stay per Device.
 */
const EXCLUDED_PREFIXES = [".trash/", ".git/", ".stversions/", ".stfolder/"];
const EXCLUDED_EXACT = new Set([".stignore", ".obsidian/workspace.json", ".obsidian/workspace-mobile.json"]);
const EXCLUDED_PATTERNS = [
  /^\.obsidian\/plugins\/recent-files-obsidian\/data[^/]*\.json$/,
  /(^|\/)\.DS_Store$/,
  /(^|\/)Thumbs\.db$/,
];

/** Where Shared settings live. Everything under it is hidden from a Device that hasn't opted in (ADR 0019). */
export const SETTINGS_FOLDER = ".obsidian";
const SETTINGS_PREFIX = `${SETTINGS_FOLDER}/`;
/** The folders under it that are shared. Top-level JSON is too; anything else stays on its Device. */
const SHARED_SETTINGS_FOLDERS = new Set(["plugins", "themes", "snippets"]);

/** Plugins nothing of which ever leaves a Device, code included (ADR 0019). */
const PLUGINS_NEVER_SYNCED = new Set([
  // A sync shouldn't overwrite its own running code, and its journal holds thousands of files.
  "diwan",
  // Their data.json may hold credentials, and the server stores files unencrypted.
  "digitalgarden", // a GitHub token
  "google-drive-sync", // Google tokens
]);

const DISPLACED_FOLDER = `${SETTINGS_PREFIX}plugins/diwan/journal/displaced/`;

export function isSettingsPath(path: string): boolean {
  return path.startsWith(SETTINGS_PREFIX);
}

function isExcludedSetting(path: string): boolean {
  const parts = path.slice(SETTINGS_PREFIX.length).split("/");
  if (parts.length === 1) return !parts[0]!.endsWith(".json");
  if (!SHARED_SETTINGS_FOLDERS.has(parts[0]!)) return true;
  return parts[0] === "plugins" && PLUGINS_NEVER_SYNCED.has(parts[1]!.toLowerCase());
}

/**
 * Where a copy goes when the server's settings file replaces a different one here.
 * It's excluded, so it stays on this Device and nothing is lost. `n` counts copies of one file.
 */
export function displacedPath(path: string, n: number): string {
  const inside = path.slice(SETTINGS_PREFIX.length);
  if (n === 1) return `${DISPLACED_FOLDER}${inside}`;
  const dot = inside.lastIndexOf(".");
  const hasExt = dot > inside.lastIndexOf("/") + 1;
  return `${DISPLACED_FOLDER}${hasExt ? `${inside.slice(0, dot)} ${n}${inside.slice(dot)}` : `${inside} ${n}`}`;
}

/** Characters Android's shared storage refuses in file names. */
const ANDROID_ILLEGAL = /[:*?"<>|\\]/;

/** Normalise a path as a Device sees it into a vault path. Does not validate. */
export function normalizePath(input: string): string {
  return input.normalize("NFC").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
}

/** True when the path is outside the Vault (never synced, never stored). */
export function isExcluded(path: string): boolean {
  if (EXCLUDED_EXACT.has(path)) return true;
  if (path === ".trash" || path === ".git" || path === ".stversions" || path === ".stfolder") return true;
  if (EXCLUDED_PREFIXES.some((p) => path.startsWith(p))) return true;
  if (EXCLUDED_PATTERNS.some((re) => re.test(path))) return true;
  return isSettingsPath(path) && isExcludedSetting(path);
}

/** Nothing in this folder can be part of the Vault, so a walk needn't open it. */
export function isExcludedFolder(folder: string): boolean {
  return isExcluded(`${folder}/x.json`);
}

/** Every reason this path cannot be stored. Empty means the path is valid. */
export function pathProblems(path: string): PathProblem[] {
  const problems: PathProblem[] = [];
  if (path.length === 0) return ["empty"];
  if (path.startsWith("/")) problems.push("absolute");
  if (path.includes("\\")) problems.push("backslash");
  if (path.normalize("NFC") !== path) problems.push("not-nfc");
  if (path.includes("�")) problems.push("replacement-char");
  // C0 controls, DEL and C1 controls never belong in a file name.
  if (/[\u0000-\u001F\u007F-\u009F]/.test(path)) problems.push("control-char");
  if (new TextEncoder().encode(path).length > MAX_PATH_BYTES) problems.push("too-long");
  const segments = path.split("/");
  if (segments.some((s) => s === "")) problems.push("empty-segment");
  if (segments.some((s) => s === "." || s === "..")) problems.push("dot-segment");
  if (isExcluded(path)) problems.push("excluded");
  return problems;
}

/**
 * Problems that only matter on Android. The server accepts these paths;
 * the Android plugin lists them in the sync panel instead of renaming them.
 */
export function androidProblems(path: string): string[] {
  return path
    .split("/")
    .filter((segment) => ANDROID_ILLEGAL.test(segment) || /[ .]$/.test(segment));
}

/**
 * The uniqueness key for a live path. macOS disks are case-insensitive, so
 * `Note.md` and `note.md` cannot both exist in the Vault.
 */
export function pathKey(path: string): string {
  return path.normalize("NFC").toLowerCase();
}

export function fileKind(path: string): FileKind {
  // A plugin's README isn't the Owner's writing: it mustn't merge, or reach the Site.
  if (isSettingsPath(path)) return "attachment";
  return /\.md$/i.test(path) ? "note" : "attachment";
}

/** Folder that contains the path; "" is the Vault root. */
export function parentFolder(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

/** Every folder above the path, from the Vault root ("") down to its parent. */
export function ancestorFolders(path: string): string[] {
  const folders = [""];
  const parts = path.split("/");
  for (let i = 1; i < parts.length; i++) folders.push(parts.slice(0, i).join("/"));
  return folders;
}
