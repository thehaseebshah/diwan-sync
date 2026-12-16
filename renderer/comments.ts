/**
 * Comments: the rules that are the same on the Worker, in the notebook and in the plugin.
 * Nothing here touches a database or a screen. ADR 0021.
 */
/** Under this path the Site answers from the Comments API, so no Note may live there. */
export const COMMENTS_PATH = "/_comments/";

export const COMMENT_LIMITS = {
  /** Comments accepted from Visitors in a UTC day, the same day D1's free allowance runs on. */
  dayCap: 200,
  /** Comments one Visitor can post within `visitorWindowMs`. Changing it means changing the slots in `comment_visitors`. */
  perVisitor: 3,
  visitorWindowMs: 60 * 60 * 1000,
  deleteWindowMs: 15 * 60 * 1000,
  bodyMax: 2000,
  nameMax: 80,
  emailMax: 254,
  quoteMax: 500,
  /** More would make a single post's check slow enough to matter on the Worker's 10 ms. */
  blockedWordsMax: 500,
  blockedWordMax: 100,
} as const;

export type CommentState = "visible" | "held" | "hidden" | "deleted";

/** What a Note's frontmatter asks for. "default" follows the Owner's setting. */
export type CommentsFlag = "on" | "off" | "default";

/** One Comment as anyone can read it. No state, no email: only Visible ones get this far. */
export interface PublicComment {
  id: string;
  parent: string | null;
  name: string;
  body: string;
  quote: string | null;
  at: number;
  owner?: true;
  /** Stands in for a Comment no longer shown, because its thread still has Replies. */
  gone?: true;
}

export interface ThreadResponse {
  open: boolean;
  /** Null when the form is closed, because Turnstile isn't set up. The thread still shows. */
  siteKey: string | null;
  comments: PublicComment[];
}

export interface OwnerComment {
  id: string;
  fileId: string;
  parent: string | null;
  state: CommentState;
  owner: boolean;
  name: string;
  email: string | null;
  body: string;
  quote: string | null;
  at: number;
  /** Address is null when the Note isn't on the Site. Title is then the last one it had. */
  note: { title: string; address: string | null; open: boolean };
}

export interface CommentSettings {
  defaultOn: boolean;
  blockedWords: string[];
}

/* ---------- States ---------- */

/** Hidden can come back and Deleted is final. Held waits for the Owner to decide. */
export function canChangeState(from: CommentState, to: CommentState): boolean {
  if (from === "deleted") return false;
  if (to === "deleted") return true;
  if (to === "visible") return from === "held" || from === "hidden";
  if (to === "hidden") return from === "visible" || from === "held";
  return false;
}

/* ---------- Which Notes take Comments ---------- */

export function isReservedAddress(address: string): boolean {
  const lower = address.toLowerCase();
  return lower === COMMENTS_PATH.slice(0, -1) || lower.startsWith(COMMENTS_PATH);
}

/** A manifest from before Comments has no flag, and that means shut until it's rebuilt. */
export function isOpen(flag: CommentsFlag | undefined, defaultOn: boolean): boolean {
  if (flag === "on") return true;
  return flag === "default" && defaultOn;
}

/* ---------- Cleaning what a Visitor sends ---------- */

/** Bidi overrides can make text read as something else; zero-width marks can hide a link. Joiners stay: Urdu needs them. */
const UNWANTED = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​⁠‪-‮⁦-⁩﻿]/g;

/** Not normalised to one Unicode form, or a quote might stop matching the article it came from. */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(UNWANTED, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Two letters are a domain only if they're a real country: otherwise main.js or a.m would be one.
const COUNTRIES = new Set(
  "ac ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bm bn bo br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg er es et eu fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st su sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug uk us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw".split(" "),
);
// The ones spam actually uses, and none that's also a file extension.
const NAMES = new Set(
  "com net org info biz edu gov mil int mobi name pro asia cat jobs travel aero coop museum tel xyz top site online club shop store app dev live link click blog tech fun icu vip work buzz win loan cam monster rest bar cfd sbs lol today world space website page news media agency solutions digital email cloud zone one wiki guru life bond quest autos beauty hair makeup skin boats homes yachts motorcycles lat best sale".split(" "),
);

const DOT = String.raw`(?:[.．。｡]|\[\.\]|\(\.\)|\[dot\]|\(dot\))`;
const LABEL = String.raw`[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,62}[\p{L}\p{N}])?`;
const TAIL = String.raw`(?::\d{1,5})?(?:[/?#][^\s<>]*)?`;
// Repeats are bounded so the worst text costs a request little of its 10 ms.
const DOMAIN = new RegExp(String.raw`(?<![\p{L}\p{N}-])((?:[\p{L}\p{N}._%+-]{1,64}@)?(?:${LABEL}${DOT}){1,8})(xn--[a-z0-9-]{1,59}|\p{Script=Arabic}{2,24}|\p{L}{2,24})(?![\p{L}\p{N}])${TAIL}`, "giu");
const SCHEME = /(?<![\p{L}\p{N}])(?:[a-z][a-z0-9+.-]{1,30}:\/\/|(?:https?|ftp):\/?|(?:mailto|javascript|vbscript|file|tel|sms|data):)[^\s<>]+/giu;
const WWW = /(?<![\p{L}\p{N}])www\.[^\s<>]+/giu;
const IP = /(?<![\p{L}\p{N}.])\d{1,3}(?:\.\d{1,3}){3}(?![\p{L}\p{N}])(?::\d{1,5})?(?:[/?#][^\s<>]*)?/gu;

const MD_LINK = /!?\[([^[\]\n]{0,1000})\]\(\s*[^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g;
const MD_REFERENCE = /!?\[([^[\]\n]{0,1000})\]\[[^[\]\n]{0,200}\]/g;
const MD_DEFINITION = /^[ \t]*\[[^[\]\n]{1,200}\]:[ \t]*\S+.*$/gm;
const AUTOLINK = /<[^<>\s]{1,2000}[:@.][^<>\s]{0,2000}>/g;
const A_TAG = /<\/?a(?:\s[^<>]{0,2000})?>/gi;

function isDomain(name: string, ending: string): boolean {
  const lower = ending.toLowerCase();
  if (/xn--/i.test(name) || lower.startsWith("xn--") || /\p{Script=Arabic}/u.test(ending)) return true;
  if (lower.length === 2) return COUNTRIES.has(lower) && (ending === lower || ending === ending.toUpperCase());
  return NAMES.has(lower);
}

function stripOnce(text: string): string {
  return text
    .replace(MD_DEFINITION, "")
    .replace(MD_LINK, "$1")
    .replace(MD_REFERENCE, "$1")
    .replace(AUTOLINK, "")
    .replace(A_TAG, "")
    .replace(SCHEME, "")
    .replace(WWW, "")
    .replace(IP, "")
    .replace(DOMAIN, (whole: string, name: string, ending: string) => (isDomain(name, ending) ? "" : whole));
}

const MOST_PASSES = 8;

/**
 * Links go, the words around them stay. Removing one can make another, as in `evil[x](y).com`,
 * so it runs until nothing changes. The Site shows Comments as text whatever happens here:
 * this is to keep them from being worth spamming, not to keep them safe.
 */
export function stripLinks(text: string): string {
  let now = text;
  for (let pass = 0; pass < MOST_PASSES; pass++) {
    const next = stripOnce(now);
    if (next === now) break;
    now = next;
  }
  return now === text
    ? text
    : now
        .replace(/[ \t]{2,}/g, " ")
        .replace(/[ \t]*\n[ \t]*/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

/** A quote is matched against the article later, so a removed link leaves a mark it can step over. */
export function stripQuoteLinks(text: string): string {
  let now = text;
  for (let pass = 0; pass < MOST_PASSES; pass++) {
    const next = now.replace(SCHEME, "…").replace(WWW, "…").replace(IP, "…").replace(DOMAIN, (whole: string, name: string, ending: string) => (isDomain(name, ending) ? "…" : whole));
    if (next === now) break;
    now = next;
  }
  return now;
}

/* ---------- Blocked words ---------- */

const forComparing = (text: string) => text.normalize("NFKC").replace(/\p{Cf}/gu, "").toLowerCase();
const WORD_CHARACTER = /[\p{L}\p{M}\p{N}]/u;

/** A whole word or phrase, by hand: \b knows nothing about Urdu, and this can't backtrack. */
export function hasBlockedWord(text: string, words: string[]): boolean {
  const haystack = forComparing(text);
  for (const word of words) {
    const needle = forComparing(word);
    if (!needle) continue;
    for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
      const before = at > 0 ? haystack.slice(Math.max(0, at - 2), at) : "";
      const after = haystack.slice(at + needle.length, at + needle.length + 2);
      const lastBefore = [...before].pop() ?? "";
      const firstAfter = [...after][0] ?? "";
      if (!WORD_CHARACTER.test(lastBefore) && !WORD_CHARACTER.test(firstAfter)) return true;
    }
  }
  return false;
}

export function parseBlockedWords(text: string): string[] {
  const seen = new Set<string>();
  for (const part of text.split(/[\n,،]/)) {
    const word = part.trim().toLowerCase();
    if (word && word.length <= COMMENT_LIMITS.blockedWordMax) seen.add(word);
  }
  return [...seen].slice(0, COMMENT_LIMITS.blockedWordsMax);
}

export const showBlockedWords = (words: string[]) => words.join("\n");

/* ---------- What the notebook and the plugin show ---------- */

export interface Thread {
  comment: OwnerComment;
  replies: OwnerComment[];
}

export function threadsOf(comments: OwnerComment[]): Thread[] {
  const sorted = [...comments].sort((a, b) => a.at - b.at);
  const ids = new Set(sorted.map((c) => c.id));
  const threads = new Map<string, Thread>();
  for (const comment of sorted) if (!comment.parent || !ids.has(comment.parent)) threads.set(comment.id, { comment, replies: [] });
  for (const comment of sorted) if (comment.parent && ids.has(comment.parent)) threads.get(comment.parent)?.replies.push(comment);
  return [...threads.values()];
}

export type CommentAction = "show" | "hide" | "delete";

export function actionsFor(comment: Pick<OwnerComment, "state">): CommentAction[] {
  const out: CommentAction[] = [];
  if (canChangeState(comment.state, "visible")) out.push("show");
  if (canChangeState(comment.state, "hidden")) out.push("hide");
  if (canChangeState(comment.state, "deleted")) out.push("delete");
  return out;
}

export function stateLabel(comment: Pick<OwnerComment, "state" | "note">): string {
  if (comment.state === "deleted") return "Deleted";
  if (comment.state === "held") return "Held";
  if (comment.state === "hidden") return "Hidden";
  if (comment.note.address === null) return "Hidden: its Note isn't on the Site";
  if (!comment.note.open) return "Hidden: Comments are off for its Note";
  return "Visible";
}

export const badgeText = (count: number) => (count <= 0 ? "" : count > 99 ? "99+" : String(count));

const LOOK_EVERY_MS = 5 * 60 * 1000;
const LOOK_HIDDEN_MS = 30 * 60 * 1000;

/** How often a Device asks. Sync already spends these same free requests, so not every tick. */
export class CountWatch {
  count = 0;
  private lastAsked: number | null = null;
  private looked = false;

  due(now: number, hidden: boolean): boolean {
    return this.lastAsked === null || now - this.lastAsked >= (hidden ? LOOK_HIDDEN_MS : LOOK_EVERY_MS);
  }

  asked(now: number): void {
    this.lastAsked = now;
  }

  /** True when the count just rose, which is worth telling. What was waiting at the first look isn't news. */
  update(count: number): boolean {
    const rose = this.looked && count > this.count;
    this.count = count;
    this.looked = true;
    return rose;
  }
}
