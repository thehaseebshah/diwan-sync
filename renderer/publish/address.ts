/**
 * Where a Note lives on the Site, and whether it's marked to go there. Addresses
 * use the same slug library as Digital Garden, so a Published Note keeps the
 * address it has today.
 */
import slugify from "@sindresorhus/slugify";
import type { CommentsFlag } from "../comments.ts";

interface Frontmatter {
  start: number;
  close: number;
  end: number;
  eol: string;
}

function findFrontmatter(text: string): Frontmatter | null {
  const open = /^---[ \t]*(\r?\n)/.exec(text);
  if (!open) return null;
  const start = open[0].length;
  const match = /^---[ \t]*(\r?\n|$)/m.exec(text.slice(start));
  if (!match) return null;
  return { start, close: start + match.index, end: start + match.index + match[0].length, eol: open[1]! };
}

/** The Note without its frontmatter. */
export const noteBody = (text: string): string => {
  const fm = findFrontmatter(text);
  return fm ? text.slice(fm.end) : text;
};

export const frontmatterLines = (text: string): string[] => {
  const fm = findFrontmatter(text);
  return fm ? text.slice(fm.start, fm.close).split(/\r?\n/) : [];
};

/** The value of a simple `key: value` line. */
export function frontmatterValue(text: string, ...keys: string[]): string | null {
  for (const line of frontmatterLines(text)) {
    const match = /^([A-Za-z0-9_-]+):\s*(.*?)\s*$/.exec(line);
    if (match && keys.includes(match[1]!)) return match[2]!.replace(/^["']|["']$/g, "");
  }
  return null;
}

const isTrue = (value: string | null) => value?.toLowerCase() === "true";

/** Marked to publish. Saving never publishes: this only makes a Note eligible for the next Publish. */
export function isPublished(text: string): boolean {
  return isTrue(frontmatterValue(text, "publish")) || isTrue(frontmatterValue(text, "dg-publish"));
}

/** Changes the one line that says so, and nothing else in the Note. */
export function setPublished(text: string, on: boolean): string {
  if (isPublished(text) === on) return text;
  const fm = findFrontmatter(text);
  if (!fm) return `---\npublish: true\n---\n${text}`;
  const head = text.slice(0, fm.start);
  const block = text.slice(fm.start, fm.close);
  const rest = text.slice(fm.close);
  if (on) {
    const line = /^publish:.*$/m;
    if (line.test(block)) return head + block.replace(line, (m) => (m.endsWith("\r") ? "publish: true\r" : "publish: true")) + rest;
    return `${head}${block}publish: true${fm.eol}${rest}`;
  }
  const off = block.replace(/^(publish|dg-publish):[ \t]*true[ \t]*(\r?)$/gim, "$1: false$2");
  return head + off + rest;
}

const LEGACY_KEYS = [["dg-publish", "publish"], ["dg-home", "home"], ["dg-permalink", "permalink"]] as const;
const keyOf = (line: string) => /^([A-Za-z0-9_-]+):/.exec(line)?.[1] ?? null;

export const hasLegacyFrontmatter = (text: string): boolean => frontmatterLines(text).some((line) => LEGACY_KEYS.some(([old]) => keyOf(line) === old));

/**
 * Digital Garden's key names become Diwan's, and only those lines change. A Note means the
 * same afterwards: it stays marked if either key marked it, and otherwise the line that
 * decided its address until now is the value that's kept.
 */
export function convertLegacyFrontmatter(text: string): string {
  const fm = findFrontmatter(text);
  if (!fm) return text;
  const lines = text.slice(fm.start, fm.close).split(/(?<=\n)/);
  for (const [old, name] of LEGACY_KEYS) {
    const held = lines.flatMap((line, at) => (keyOf(line) === old || keyOf(line) === name ? [at] : []));
    if (!held.some((at) => keyOf(lines[at]!) === old)) continue;
    const marked = old === "dg-publish" ? held.find((at) => /:\s*["']?true["']?\s*$/i.test(lines[at]!)) : undefined;
    const first = held[0]!;
    const value = lines[marked ?? first]!.replace(/\r?\n$/, "").replace(/^[^:]*/, "");
    const eol = /\r?\n$/.exec(lines[first]!)?.[0] ?? "";
    lines[first] = `${name}${value}${eol}`;
    for (const at of held.slice(1)) lines[at] = "";
  }
  return text.slice(0, fm.start) + lines.join("") + text.slice(fm.close);
}

/** `comments: false` turns them off for this Note. Without the line it follows the Owner's default. */
export function commentsFlag(text: string): CommentsFlag {
  const value = frontmatterValue(text, "comments")?.toLowerCase();
  return value === "false" ? "off" : value === "true" ? "on" : "default";
}

const slugPath = (path: string) => path.split("/").map((segment) => slugify(segment)).join("/");

export function noteAddress(path: string, text: string): string {
  if (isTrue(frontmatterValue(text, "home", "dg-home"))) return "/";
  const permalink = frontmatterValue(text, "permalink", "dg-permalink");
  if (permalink) return `/${permalink.replace(/^\/+|\/+$/g, "")}/`;
  return `/${slugPath(path.replace(/\.md$/i, ""))}/`;
}

/** Keeps the type in the address, so the file opens as what it is. */
export function assetAddress(path: string): string {
  const dot = path.lastIndexOf(".");
  const stem = dot > 0 ? path.slice(0, dot) : path;
  const extension = dot > 0 ? path.slice(dot).toLowerCase() : "";
  return `/files/${slugPath(stem)}${extension}`;
}
