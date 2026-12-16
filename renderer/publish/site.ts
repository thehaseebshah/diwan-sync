import { outline, section } from "./discovery.ts";
import { searchScript } from "./search.ts";
import { siteShell } from "./shell.ts";
/**
 * Everything the public can see, built on a Device from the Vault. A Publish is one
 * manifest: the server serves exactly what it lists and nothing else, so an Attachment
 * or Note that isn't listed cannot be reached, whatever else is stored.
 */
import { isReservedAddress, type CommentsFlag } from "../comments.ts";
import slugify from "@sindresorhus/slugify";
import { sha256Hex } from "../hash.ts";
import { pathKey } from "../paths.ts";
import { assetAddress, commentsFlag, frontmatterValue, isPublished, noteAddress } from "./address.ts";
import { COMMENTS_CSS, COMMENTS_JS, COMMENTS_SECTION } from "./comments-page.ts";
import { HOME_CSS, HOME_JS, gardenJson, homeHtml, gardenHtml } from "./home.ts";
import { LIVE_DATES, MOVED_ADDRESSES } from "./legacy.ts";
import { renderNote, urduClass as urduKind, type Resolved } from "./render.ts";
import { SITE_CSS } from "./theme.ts";

export interface SiteNote {
  fileId: string;
  path: string;
  text: string;
  modifiedAt: number;
}

export type SiteTheme = "system" | "light" | "dark";

export interface SiteSettings {
  title: string;
  intro: string;
  about: string;
  links: { label: string; url: string }[];
  /** How a page starts until the Visitor picks. Not set: it follows their device. */
  theme?: SiteTheme;
  /** More links in the header, beside the fixed ones. */
  nav?: { label: string; url: string }[];
  /** A line or two of verse for the Home page's garden, written on its water. None is shown until the Owner gives one: ADR 0025. */
  verse?: string;
  portrait?: string;
  searchLabel?: string;
  backlinksLabel?: string;
}

export interface SiteInput {
  notes: SiteNote[];
  /** Every Attachment's path in the Vault. Only those a page uses are published. */
  files: string[];
  settings: SiteSettings;
  baseUrl: string;
  previous: SiteManifest | null;
  now: number;
  /**
   * The Notes the Owner ticked. Without it, every marked Note except those he left
   * unticked before: being marked is not enough to go public after a first Publish.
   */
  chosen?: string[];
  /** Old addresses from before Diwan, and where the Owner chose to send them. */
  legacyRedirects?: Record<string, string>;
  /** Old addresses from before Diwan that the Owner chose to answer as removed. */
  legacyGone?: string[];
  /** Redirects the Owner no longer wants. */
  removeRedirects?: string[];
}

export interface ManifestPage {
  hash: string;
  type: string;
  /** Empty for pages not from a Note, such as Home. */
  fileId: string;
  path: string;
  title: string;
  /** When this page's words last changed: its Published Version's date. */
  tended: number;
  /** The words alone, so a design change isn't a changed Note. */
  bodyHash: string;
  /**
   * The Note as published, stored but served at no address. Publishing one Note rebuilds
   * the rest from these, so another Note's unpublished edits can't slip out.
   */
  sourceHash?: string;
  /**
   * When this Note first came to the Site, if a Publish since this was kept has seen it arrive.
   * The Home page's garden shows a newly arrived Note as a bud: ADR 0025.
   */
  planted?: number;
  /** What the Note's frontmatter says about Comments. A page without this takes none: ADR 0021. */
  comments?: CommentsFlag;
}

export interface SiteManifest {
  version: 1;
  publishedAt: number;
  pages: Record<string, ManifestPage>;
  files: Record<string, { hash: string; type: string; path: string }>;
  redirects: Record<string, string>;
  gone: string[];
  /** Marked Notes the Owner left unticked, by file. They wait until he ticks them. */
  withheld: string[];
  settings: SiteSettings;
}

export interface SiteBuild {
  manifest: SiteManifest;
  pages: { address: string; title: string; path: string; fileId: string }[];
  /** Attachments to read and upload: Vault path, address, and type. */
  files: { path: string; address: string; type: string }[];
  /** Built contents by hash. An Attachment's bytes are added by the caller. */
  blobs: Map<string, Uint8Array>;
}

const utf8 = new TextEncoder();

const SAFE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  bmp: "image/bmp",
  pdf: "application/pdf",
  opus: "audio/ogg",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
};

/** Only types a browser shows without running anything. SVG and HTML can hold script. */
const typeOf = (path: string) => SAFE_TYPES[path.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const noteTitle = (path: string) => path.slice(path.lastIndexOf("/") + 1).replace(/\.md$/i, "");
const dateText = (at: number) => new Date(at).toISOString().slice(0, 10);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** A date as a person writes it, the same wherever a Publish is built. */
const dateTag = (at: number) => {
  const d = new Date(at);
  return `<time datetime="${dateText(at)}">${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}</time>`;
};
const urduClass = (text: string) => {
  const kind = urduKind(text);
  return kind ? ` class="${kind}"` : "";
};
const safeLink = (url: string) => /^(https?:|mailto:)/i.test(url.trim());
/** On this Site, or a link that can't run script. `//` would be another site, wearing this one's scheme. */
const safeNavLink = (url: string) => safeLink(url) || /^\/(?!\/)/.test(url.trim());

/**
 * What a link means, the way Obsidian decides: the exact path, or else the same
 * name in any folder, nearest the top. Public or not is a separate question.
 */
export function resolveLink(target: string, paths: string[]): string | null {
  const wanted = pathKey(target.split("#")[0]!.trim());
  if (!wanted) return null;
  const candidates = [wanted, `${wanted}.md`];
  const matches = paths.filter((path) => {
    const key = pathKey(path);
    return candidates.some((c) => key === c || key.endsWith(`/${c}`));
  });
  if (matches.length === 0) return null;
  const exact = matches.find((path) => candidates.includes(pathKey(path)));
  if (exact) return exact;
  return matches.reduce((a, b) => {
    const depth = b.split("/").length - a.split("/").length;
    return depth < 0 || (depth === 0 && b.length < a.length) ? b : a;
  });
}

// Only a value we know reaches the page. "system" adds nothing, so an older Site's pages keep their hash.
const themeOf = (settings: SiteSettings) => (settings.theme === "light" || settings.theme === "dark" ? ` data-theme="${settings.theme}"` : "");
/** The way round the Site, the same on every page, Home too. */
const navLinks = (settings: SiteSettings, about: boolean, current = "") => [
  ...(about ? [`<a href="/about/"${current === "/about/" ? ' aria-current="page"' : ""}>About</a>`] : []),
  ...(settings.nav ?? []).filter((l) => safeNavLink(l.url) && !["/", "/notes", "/notes/", "/garden/", "/feed.xml"].includes(l.url.trim()))
    .map((l) => `<a href="${escapeHtml(l.url.trim())}" dir="auto">${escapeHtml(l.label)}</a>`),
];
const footLinks = (settings: SiteSettings) => [
  ...settings.links.filter((l) => safeLink(l.url)).map((l) => `<a href="${escapeHtml(l.url.trim())}" rel="me">${escapeHtml(l.label)}</a>`),
];

function pageHtml(settings: SiteSettings, title: string, body: string, options: { about: boolean; aside: string; current?: string }): string {
  return siteShell({
    theme: themeOf(settings), title: escapeHtml(`${title} · ${settings.title}`),
    siteTitle: escapeHtml(settings.title), searchLabel: settings.searchLabel?.trim(),
    nav: navLinks(settings, options.about, options.current === "/" ? "/" : options.current === "/about/" ? "/about/" : "/notes/"),
    foot: footLinks(settings), aside: options.aside, body,
  });
}

const EXCERPT_CHARS = 170;
const EXCERPT_LEAST = 40;
const RECENT = 12;
/** More than this and a plant is too small to be a Note: the rest are still a click away, on the list. */
const GARDEN_MOST = 400;

/** A Note's opening words, from what's already on its public page. Empty if nothing there reads well alone. */
export function excerptOf(html: string): string {
  for (const [, , inner] of html.matchAll(/<(p|li)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
    const words = inner!.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").replace(/ ([.,;:!?])/g, "$1").trim();
    // "Why:" or a line that only leads in to a list says nothing on its own.
    if (words.length < EXCERPT_LEAST || /[:：]$/.test(words)) continue;
    if (words.length <= EXCERPT_CHARS) return words;
    const cut = words.lastIndexOf(" ", EXCERPT_CHARS);
    return `${words.slice(0, cut > 0 ? cut : EXCERPT_CHARS).replace(/[\s,;:]+$/, "")}…`;
  }
  return "";
}

const noteLink = (address: string, title: string) => `<a href="${escapeHtml(address)}" dir="auto"${urduClass(title)}>${escapeHtml(title)}</a>`;
const rows = (items: { address: string; title: string; tended: number }[]) =>
  items.length === 0 ? "" : `<ul class="rows">\n${items.map((e) => `<li>${noteLink(e.address, e.title)} ${dateTag(e.tended)}</li>`).join("\n")}\n</ul>`;

/** A Note's opening words as a paragraph, so Home has the writing on it and not only its titles. */
const excerptTag = (html: string) => {
  const words = excerptOf(html);
  const kind = urduKind(words);
  return words ? `<p class="excerpt${kind ? ` ${kind}` : ""}" dir="auto">${words}</p>` : "";
};

/* ---------- Folders, the way through the Notes ---------- */

interface Folder<T> {
  name: string;
  id: string;
  notes: T[];
  folders: Folder<T>[];
}

/**
 * The folders a Note's address already shows. A permalink can move a Note away from its
 * folder, and then the folder stays unsaid: this is the one place its name could get out.
 */
function foldersOf(path: string, address: string): string[] {
  const folders = path.split("/").slice(0, -1);
  return address.startsWith(`/${folders.map((f) => `${slugify(f)}/`).join("")}`) ? folders : [];
}

const byName = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base" });

function folderTree<T extends { title: string; folders: string[] }>(items: T[]): Folder<T> {
  const root: Folder<T> = { name: "", id: "", notes: [], folders: [] };
  for (const item of items) {
    let at = root;
    for (const name of item.folders) {
      let next = at.folders.find((f) => f.name === name);
      if (!next) {
        next = { name, id: at.id ? `${at.id}-${slugify(name)}` : slugify(name), notes: [], folders: [] };
        at.folders.push(next);
      }
      at = next;
    }
    at.notes.push(item);
  }
  const tidy = (folder: Folder<T>) => {
    folder.notes.sort((a, b) => byName(a.title, b.title));
    folder.folders.sort((a, b) => byName(a.name, b.name));
    folder.folders.forEach(tidy);
  };
  tidy(root);
  return root;
}

const countNotes = <T,>(folder: Folder<T>): number => folder.folders.reduce((sum, f) => sum + countNotes(f), folder.notes.length);
const folderLink = <T,>(folder: Folder<T>, label = folder.name) => `<a href="/notes/#${escapeHtml(folder.id)}" dir="auto"${urduClass(label)}>${escapeHtml(label)}</a>`;

/** Turn the page-relative addresses in a Feed entry into full ones. */
const absolute = (html: string, baseUrl: string) => html.replace(/(href|src)="\/(?!\/)/g, `$1="${baseUrl}/`);
const xml = (text: string) => escapeHtml(text);

/**
 * Which language a line in Arabic script is in, going by its letters: Urdu if it has a letter only Urdu writes
 * (tte, ddal, rre, noon ghunna, do-chashmi he, he goal, bari ye), else Persian if it has one Persian and Urdu share
 * but Arabic lacks (pe, che, zhe, gaf, keheh, Farsi ye), else Arabic. A short Urdu line with none of Urdu's own
 * letters is taken for Persian; nothing here can tell those apart.
 */
export function arabicScriptLang(text: string): "ur" | "fa" | "ar" | null {
  if (!/\p{Script=Arabic}/u.test(text)) return null;
  if (/[\u0679\u0688\u0691\u06ba\u06be\u06c1\u06c3\u06d2\u06d3]/.test(text)) return "ur";
  return /[\u067e\u0686\u0698\u06a9\u06af\u06cc]/.test(text) ? "fa" : "ar";
}

/**
 * The Owner's verse as Home carries it: at most two lines, each kept whole, and under them whose they are if a line
 * of the setting starts with a dash. Nothing at all when he has given none.
 */
function verseOf(setting: string): string {
  const given = setting.split(/\n|\s\/\s/).map((line) => line.trim()).filter(Boolean);
  const by = given.map((line) => /^(?:\u2014|\u2013|--?)\s*(.+)$/.exec(line)?.[1]).find(Boolean);
  const lines = given.filter((line) => !/^(?:\u2014|\u2013|--?)/.test(line)).slice(0, 2);
  if (lines.length === 0) return "";
  const kind = urduKind(lines.join(" "));
  const lang = arabicScriptLang(lines.join(" "));
  const verse = `<p class="verse${kind ? ` ${kind}` : ""}"${lang ? ` lang="${lang}" dir="rtl"` : ' dir="auto"'}>${lines.map(escapeHtml).join("<br>")}</p>`;
  return by ? `${verse}\n<p class="verse-by" dir="auto">${escapeHtml(by)}</p>` : verse;
}

export async function buildSite(input: SiteInput): Promise<SiteBuild> {
  const { baseUrl, previous, now } = input;
  // Migrate the former personal-site name while preserving custom names.
  const settings = { ...input.settings };
  const allPaths = [...input.notes.map((n) => n.path), ...input.files];
  const allMarked = input.notes.filter((n) => isPublished(n.text));
  const waiting = new Set(previous?.withheld ?? []);
  const marked = allMarked.filter((n) => (input.chosen ? input.chosen.includes(n.path) : !waiting.has(n.fileId)));
  const withheld = allMarked.filter((n) => !marked.includes(n)).map((n) => n.fileId).sort();
  const addressOf = new Map(marked.map((n) => [n.path, noteAddress(n.path, n.text)]));
  const hasAbout = Boolean(settings.about.trim()) || [...addressOf.values()].includes("/about/");

  const claimed = new Map<string, string>();
  for (const [path, address] of addressOf) {
    if (isReservedAddress(address)) throw new Error(`${path} asks for the address ${address}, which is kept for Comments`);
    if (["/graph/", "/file-tree/", "/topics/"].includes(address) || address.startsWith("/_diwan/")) throw new Error(`${path} asks for the reserved site address ${address}`);
    const other = claimed.get(address);
    if (other) throw new Error(`${other} and ${path} would share the address ${address}`);
    claimed.set(address, path);
  }

  const meant = new Map<string, string | null>();
  const resolve = (target: string): Resolved | null => {
    if (!meant.has(target)) meant.set(target, resolveLink(target, allPaths));
    const path = meant.get(target);
    if (!path) return null;
    const note = addressOf.get(path);
    if (note) return { kind: "note", address: note };
    if (input.files.includes(path)) return { kind: "file", address: assetAddress(path), type: typeOf(path), path };
    return null;
  };

  const blobs = new Map<string, Uint8Array>();
  const store = async (content: string | Uint8Array) => {
    const bytes = typeof content === "string" ? utf8.encode(content) : content;
    const hash = await sha256Hex(bytes);
    blobs.set(hash, bytes);
    return hash;
  };

  const oldAddress = (address: string) => Object.entries(input.legacyRedirects ?? {}).find(([, to]) => to === address)?.[0] ?? address;
  const earlierByFile = new Map(Object.values(previous?.pages ?? {}).filter((p) => p.fileId).map((p) => [p.fileId, p]));
  const pages: SiteManifest["pages"] = {};
  const used = new Set<string>();
  const entries: { address: string; title: string; tended: number; planted: number; html: string; folders: string[]; links: string[] }[] = [];
  const list: SiteBuild["pages"] = [];

  // Build the folder index from the Notes selected for publication.
  const shelves = folderTree(marked.map((n) => {
    const address = addressOf.get(n.path)!;
    return { address, title: noteTitle(n.path), folders: foldersOf(n.path, address) };
  }));

  const sidebar = (localGraph = "") => `<aside aria-label="Note navigation">${localGraph}<section class="sidebar-section"><h2>Explore</h2><ul class="sidebar-links"><li><a href="/notes/">All notes</a></li><li><a href="/topics/">Topics</a></li><li><a href="/file-tree/">File tree</a></li><li><a href="/graph/">Note graph</a></li><li><a href="/garden/">Explore notes in 3D</a></li><li><a href="/feed.xml">Subscribe via RSS</a></li></ul></section></aside>`;

  const aside = sidebar();

  const folderAt = (names: string[]) => {
    const trail: Folder<{ address: string; title: string; folders: string[] }>[] = [];
    let at = shelves;
    for (const name of names) {
      at = at.folders.find((f) => f.name === name)!;
      trail.push(at);
    }
    return trail;
  };

  const published = new Map(marked.map((note) => [addressOf.get(note.path)!, note]));
  const renderedNotes = new Map([...published].map(([address, note]) => {
    const links = new Set<string>();
    let embedCount = 0;
    const render = (source: SiteNote, ancestors: string[], prefix?: string): ReturnType<typeof renderNote> => renderNote(source.text, (target) => {
      const found = resolve(target);
      if (found?.kind === "note" && found.address !== address && ancestors.length === 1) links.add(found.address);
      return found;
    }, { prefix, resolveDrawing: (target) => {
      if (!/\.excalidraw(?:\.md)?$/i.test(target)) return null;
      const stem = target.replace(/\.md$/i, "");
      return resolve(stem + ".png") ?? resolve(stem.replace(/\.excalidraw$/i, "") + ".png");
    }, embedNote: (target, fragment) => {
      const child = published.get(target);
      if (!child || ancestors.includes(target) || ancestors.length >= 5 || embedCount >= 24) return null;
      const idPrefix = `embed-${++embedCount}-`;
      const result = render(child, [...ancestors, target], idPrefix);
      if (!fragment) return result;
      const html = section(result.html, idPrefix + slugify(fragment));
      return html === null ? null : { ...result, html };
    } });
    return [address, { rendered: render(note, [address]), links }] as const;
  }));
  const incoming = new Map<string, string[]>();
  for (const [source, { links }] of renderedNotes) {
    for (const target of links) {
      const sources = incoming.get(target) ?? [];
      sources.push(source);
      incoming.set(target, sources);
    }
  }

  for (const [address, note] of published) {
    const title = noteTitle(note.path);
    const folders = foldersOf(note.path, address);
    const trail = folderAt(folders);
    const { rendered, links: linked } = renderedNotes.get(address)!;
    rendered.files.forEach((f) => used.add(f));
    const bodyHash = await sha256Hex(utf8.encode(`${title}\n${rendered.html}`));
    const earlier = earlierByFile.get(note.fileId);
    const sourceHash = await store(note.text);
    // A page can render differently because a link's target went live. That isn't new writing.
    const unchanged = earlier && (earlier.sourceHash === sourceHash || earlier.bodyHash === bodyHash);
    const tended = earlier ? (unchanged ? earlier.tended : now) : (LIVE_DATES[oldAddress(address)] ?? note.modifiedAt);
    // New to the Site in this Publish, or still carrying the day it was. A first Publish plants nothing: everything arrives at once.
    const planted = earlier ? earlier.planted : previous ? now : undefined;
    const comments = commentsFlag(note.text);
    // After bodyHash, like the rest of the page's design: adding this isn't a change to the Note.
    const where = trail.length === 0 ? "" : ` in ${trail.map((f) => folderLink(f)).join(" / ")}`;
    const beside = trail.at(-1)?.notes.filter((n) => n.address !== address) ?? [];
    const also = beside.length === 0 ? "" : `<p class="also">Also in ${folderLink(trail.at(-1)!)}: ${beside.map((n) => noteLink(n.address, n.title)).join(", ")}.</p>`;
    const createdValue = frontmatterValue(note.text, "created", "date-created", "dg-created");
    const created = createdValue && /^\d{4}-\d{2}-\d{2}/.test(createdValue) ? Date.parse(createdValue) : NaN;
    const createdLabel = Number.isFinite(created) ? `Created ${dateTag(created)} · ` : "";
    const backlinks = incoming.get(address) ?? [];
    const back = backlinks.length ? `<section class="backlinks"><h2>${escapeHtml(settings.backlinksLabel?.trim() || "Backlinks")}</h2><ul>${backlinks.map((from) =>
      `<li>${noteLink(from, noteTitle(published.get(from)!.path))}</li>`).join("")}</ul></section>` : "";
    const localGraph = linked.size || backlinks.length ? `<section class="sidebar-section note-graph local-graph" data-graph="${escapeHtml(address)}"><h2>Local graph</h2><canvas aria-hidden="true"></canvas><ul class="graph-links"></ul></section>` : "";
    const body = `<article><h1 dir="auto"${urduClass(title)}>${escapeHtml(title)}</h1><p class="meta">${createdLabel}Tended ${dateTag(tended)}${where}</p>${outline(rendered.html)}${rendered.html}</article>${also}${back}${comments === "off" ? "" : COMMENTS_SECTION}`;

    pages[address] = { hash: await store(pageHtml(settings, title, body, { about: hasAbout, aside: sidebar(localGraph), current: address })), type: "text/html; charset=utf-8", fileId: note.fileId, path: note.path, title, tended, bodyHash, sourceHash, comments, ...(planted ? { planted } : {}) };
    entries.push({ address, title, tended, planted: planted ?? 0, html: rendered.html, folders, links: [...linked] });
    list.push({ address, title, path: note.path, fileId: note.fileId });
  }
  entries.sort((a, b) => b.tended - a.tended);

  const sitePage = async (address: string, title: string, body: string) => {
    if (pages[address]) return;
    const bodyHash = await sha256Hex(utf8.encode(body));
    pages[address] = { hash: await store(pageHtml(settings, title, body, { about: hasAbout, aside, current: address })), type: "text/html; charset=utf-8", fileId: "", path: "", title, tended: now, bodyHash };
  };

  // Home is the Diwan; the complete interactive garden lives at its own address.
  const builtHome = !pages["/"];
  if (claimed.has("/garden/")) throw new Error("/garden/ is reserved for the interactive garden");
  {
    const introKind = urduKind(settings.intro);
    const planted = entries.slice(0, GARDEN_MOST);
    const placeOf = new Map(planted.map((e, i) => [e.address, i]));
    const verse = verseOf(settings.verse ?? "");
    const homepageCard = (e: (typeof entries)[number]) => {
      const image = /<img src="([^"]*)" alt="([^"]*)"/.exec(e.html);
      return { link: noteLink(e.address, e.title), date: dateTag(e.tended), excerpt: excerptTag(e.html),
        topic: escapeHtml(e.folders[0] ?? ""), image: image ? `<img src="${image[1]}" alt="${image[2]}" loading="lazy">` : "" };
    };
    const projectNotes = entries.filter((e) => e.folders.some((f) => /^projects?$/i.test(f)) || /^Q[1-4] \d{4} Projects$/i.test(e.title)).slice(0, 3);
    const featured = entries.filter((e) => !projectNotes.includes(e) && frontmatterValue(published.get(e.address)!.text, "featured") === "true").slice(0, 3);
    const featuredNotes = featured.length ? featured : entries.filter((e) => !projectNotes.includes(e)).slice(0, 3);
    const portrait = settings.portrait?.trim();
    const parts = {
      theme: themeOf(settings),
      title: escapeHtml(settings.title),
      titleKind: urduKind(settings.title) ?? "",
      searchLabel: settings.searchLabel?.trim(),
      portrait: portrait && /^https:\/\//i.test(portrait) ? `<img class="intro-portrait" src="${escapeHtml(portrait)}" alt="" referrerpolicy="no-referrer">` : "",
      featured: featuredNotes.map(homepageCard),
      projects: projectNotes.map(homepageCard),
      latest: entries.filter((e) => !featuredNotes.includes(e) && !projectNotes.includes(e)).slice(0, 8).map(homepageCard),
      description: escapeHtml(settings.intro.trim().replace(/\s+/g, " ")),
      intro: settings.intro.trim() ? `<p class="intro${introKind ? ` ${introKind}` : ""}" dir="auto">${escapeHtml(settings.intro)}</p>` : "",
      nav: navLinks(settings, hasAbout),
      foot: footLinks(settings),
      recent: entries.slice(0, RECENT).map((e) => ({ link: noteLink(e.address, e.title), date: dateTag(e.tended), excerpt: excerptTag(e.html) })),
      verse,
      all: `<a href="/notes/">All ${entries.length} notes</a>`,
      folders: shelves.folders.map((f) => `${folderLink(f)} (${countNotes(f)})`),
      aside,
      notes: gardenJson(planted.map((e) => [e.address, e.title, shelves.folders.findIndex((f) => f.name === e.folders[0]), Math.floor(e.tended / 86_400_000), e.html.length, Math.floor(e.planted / 86_400_000), e.links.flatMap((to) => placeOf.get(to) ?? []).sort((a, b) => a - b)])),
    };
    const garden = gardenHtml(parts);
    pages["/garden/"] = { hash: await store(garden), type: "text/html; charset=utf-8", fileId: "", path: "", title: `Garden · ${settings.title}`, tended: now, bodyHash: await sha256Hex(utf8.encode(garden)) };
    if (builtHome) {
      const home = homeHtml({ ...parts, nav: navLinks(settings, hasAbout, "/") });
      pages["/"] = { hash: await store(home), type: "text/html; charset=utf-8", fileId: "", path: "", title: settings.title, tended: now, bodyHash: await sha256Hex(utf8.encode(home)) };
    }
  }
  if (settings.about.trim()) await sitePage("/about/", "About", `<article><h1>About</h1><p dir="auto"${urduClass(settings.about)}>${escapeHtml(settings.about)}</p></article>`);
  const tended = folderTree(entries);
  const shelf = (folder: Folder<(typeof entries)[number]>, level: number): string =>
    `<h${level} id="${escapeHtml(folder.id)}" dir="auto"${urduClass(folder.name)}>${escapeHtml(folder.name)}</h${level}>\n${rows(folder.notes)}\n${folder.folders.map((f) => shelf(f, Math.min(level + 1, 6))).join("")}`;
  await sitePage(
    "/notes/",
    "Notes",
    `<h1>Notes</h1>\n${tended.folders.length > 1 ? `<p class="contents">${tended.folders.map((f) => folderLink(f)).join(" | ")}</p>\n` : ""}${rows(tended.notes)}\n${tended.folders.map((f) => shelf(f, 2)).join("")}`,
  );
  const topics = shelves.folders.map((folder) =>
    `<li>${folderLink(folder)}<span class="folder-count">${countNotes(folder)}</span></li>`);
  await sitePage("/topics/", "Topics", `<h1>Topics</h1>${topics.length
    ? `<ul class="topic-list">${topics.join("")}</ul>`
    : "<p>No topics yet.</p>"}`);
  const tree = (folder: typeof shelves): string => {
    const branches = folder.folders.map((child) =>
      `<li><span class="tree-folder" dir="auto"${urduClass(child.name)}>${escapeHtml(child.name)}</span>${tree(child)}</li>`);
    const notes = folder.notes.map((note) => `<li>${noteLink(note.address, note.title)}</li>`);
    return `<ul>${[...branches, ...notes].join("")}</ul>`;
  };
  await sitePage("/file-tree/", "File tree", `<h1>File tree</h1>${marked.length
    ? `<nav class="file-tree" aria-label="Published files">${tree(shelves)}</nav>`
    : "<p>No notes published yet.</p>"}`);
  await sitePage("/graph/", "Note graph", `<h1>Note graph</h1><div class="note-graph" data-graph=""><canvas aria-hidden="true"></canvas><ul class="graph-links"></ul></div>`);
  await sitePage("/404.html", "Not found",`<article><h1>Not found</h1><p>This page isn't here. <a href="/notes/">See all the notes</a>.</p></article>`);
  await sitePage("/410.html", "Removed", `<article><h1>Removed</h1><p>This page has been taken down. <a href="/notes/">See all the notes</a>.</p></article>`);

  const updated = new Date(entries[0]?.tended ?? now).toISOString();
  const feed = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>${xml(settings.title)}</title>
<link href="${baseUrl}/feed.xml" rel="self"/>
<link href="${baseUrl}/"/>
<updated>${updated}</updated>
<id>${baseUrl}/</id>
${entries
  .map(
    (e) => `<entry>
<title>${xml(e.title)}</title>
<link href="${baseUrl}${xml(e.address)}"/>
<id>${baseUrl}${xml(e.address)}</id>
<updated>${new Date(e.tended).toISOString()}</updated>
<content type="html">${xml(absolute(e.html, baseUrl))}</content>
</entry>`,
  )
  .join("\n")}
</feed>
`;
  const raw = async (address: string, content: string | Uint8Array, type: string) => {
    pages[address] = { hash: await store(content), type, fileId: "", path: "", title: "", tended: now, bodyHash: "" };
  };
  await raw("/feed.xml", feed, "application/atom+xml; charset=utf-8");
  await raw("/site.css", SITE_CSS + COMMENTS_CSS, "text/css; charset=utf-8");
  await raw("/site.js", COMMENTS_JS, "text/javascript; charset=utf-8");
  await raw("/search.js", searchScript(entries), "text/javascript; charset=utf-8");
  // Only the garden loads these assets; Home and Notes share the notebook palette.
  await raw("/home.css", HOME_CSS, "text/css; charset=utf-8");
  await raw("/home.js", HOME_JS, "text/javascript; charset=utf-8");

  const listed = Object.keys(pages).filter((address) => address.endsWith("/"));
  const sitemap = `<?xml version="1.0" encoding="utf-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${listed.map((address) => `<url><loc>${baseUrl}${xml(address)}</loc></url>`).join("\n")}
</urlset>
`;
  await raw("/sitemap.xml", sitemap, "application/xml; charset=utf-8");

  const files = [...used].sort().map((path) => ({ path, address: assetAddress(path), type: typeOf(path) }));

  /* Addresses over time. */
  const redirects: Record<string, string> = { ...(previous?.redirects ?? {}), ...(input.legacyRedirects ?? {}) };
  const gone = new Set([...(previous?.gone ?? []), ...(input.legacyGone ?? [])]);
  const nowByFile = new Map(list.map((p) => [p.fileId, p.address]));
  for (const [address, page] of Object.entries(previous?.pages ?? {})) {
    if (!page.fileId) continue;
    const moved = nowByFile.get(page.fileId);
    if (moved === undefined) gone.add(address);
    else if (moved !== address) {
      redirects[address] = moved;
      for (const [from, to] of Object.entries(redirects)) if (to === address) redirects[from] = moved;
    }
  }
  for (const from of input.removeRedirects ?? []) delete redirects[from];
  const fileAddresses = new Set(files.map((f) => f.address));
  for (const address of Object.keys(previous?.files ?? {})) if (!fileAddresses.has(address)) gone.add(address);
  // A redirect to something no longer here would only lead a reader to a dead end.
  for (const [from, to] of Object.entries(redirects)) {
    if (!pages[to]) {
      delete redirects[from];
      gone.add(from);
    }
  }
  for (const address of [...Object.keys(pages), ...fileAddresses]) {
    delete redirects[address];
    gone.delete(address);
  }

  return {
    manifest: {
      version: 1,
      publishedAt: now,
      pages,
      files: Object.fromEntries(files.map((f) => [f.address, { hash: "", type: f.type, path: f.path }])),
      redirects,
      gone: [...gone].sort(),
      withheld,
      settings,
    },
    pages: list,
    files,
    blobs,
  };
}

/* ---------- Publish review ---------- */

export interface PublishReview {
  firstPublish: boolean;
  added: { address: string; path: string; title: string }[];
  changed: { address: string; path: string; title: string }[];
  moved: { from: string; to: string; path: string; title: string }[];
  removed: { address: string; path: string; title: string }[];
  unchanged: number;
}

const notePages = (manifest: SiteManifest | null) => Object.entries(manifest?.pages ?? {}).filter(([, p]) => p.fileId);

/** What a Publish would do, in the Owner's terms. Only Notes count: design isn't a change to review. */
export function reviewPublish(previous: SiteManifest | null, next: SiteManifest): PublishReview {
  const before = new Map(notePages(previous).map(([address, page]) => [page.fileId, { address, page }]));
  const review: PublishReview = { firstPublish: previous === null, added: [], changed: [], moved: [], removed: [], unchanged: 0 };
  const seen = new Set<string>();
  for (const [address, page] of notePages(next)) {
    seen.add(page.fileId);
    const earlier = before.get(page.fileId);
    const item = { address, path: page.path, title: page.title };
    if (!earlier) review.added.push(item);
    else if (earlier.address !== address) review.moved.push({ from: earlier.address, to: address, path: page.path, title: page.title });
    else if (earlier.page.bodyHash !== page.bodyHash) review.changed.push(item);
    else review.unchanged++;
  }
  for (const [fileId, { address, page }] of before) {
    if (!seen.has(fileId)) review.removed.push({ address, path: page.path, title: page.title });
  }
  return review;
}

/* ---------- Old addresses from before Diwan ---------- */

const SAME_ADDRESS_SHARE = 0.75;
const lastWords = (address: string) => new Set(address.split("/").filter(Boolean).pop()?.split("-") ?? []);

/**
 * Live addresses a Publish would lose, and the likeliest new home for each. Only a
 * suggestion: the Owner decides, because a wrong redirect sends readers somewhere false.
 */
export function suggestRedirects(live: string[], next: string[], dropped: string[] = []): { from: string; to: string | null }[] {
  const taken = new Set(next);
  const out: { from: string; to: string | null }[] = [];
  for (const from of live) {
    if (from === "/" || taken.has(from) || dropped.some((prefix) => from.startsWith(prefix))) continue;
    const words = lastWords(from);
    let best: string | null = null;
    let bestShare = SAME_ADDRESS_SHARE;
    for (const to of next) {
      const theirs = lastWords(to);
      const shared = [...words].filter((w) => theirs.has(w)).length;
      const share = shared / Math.max(words.size, theirs.size);
      if (share >= bestShare) {
        best = to;
        bestShare = share + 0.0001;
      }
    }
    const known = MOVED_ADDRESSES[from];
    out.push({ from, to: known && taken.has(known) ? known : best });
  }
  return out;
}
