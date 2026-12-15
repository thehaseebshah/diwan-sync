import { createDateResolver } from "./vendor/rozgo-editor/editor.cjs";
import {
    EditorSuggest,
    type App,
    type Editor,
    type EditorPosition,
    type EditorSuggestContext,
    type EditorSuggestTriggerInfo,
    type TFile,
} from "obsidian";


interface DateSuggestion {
    query: string;
    dates: string[];
}

const dateShortcuts = ["today", "yesterday", "tomorrow", "two days later", "three days later", "aaj", "aglay mahine ka teesra jumma"];

export class RozgoSuggest extends EditorSuggest<DateSuggestion> {
    private resolveDates?: ReturnType<typeof createDateResolver>;

    constructor(private readonly host: App) {
        super(host);
    }

    private standaloneEnabled(): boolean {
        try {
            return ["nldates-revived","nldates","natural-language-dates","rozgo"].some(id=>Reflect.get(this.host,"plugins")?.enabledPlugins?.has(id));
        } catch {
            return false;
        }
    }

    override onTrigger(cursor: EditorPosition, editor: Editor, _file: TFile | null): EditorSuggestTriggerInfo | null {
        const line = editor.getLine(cursor.line).slice(0, cursor.ch);
        const at = line.lastIndexOf("@");
        if (at < 0 || line.length - at > 201 || /[\p{L}\p{N}_@`]/u.test(line.charAt(at - 1))) return null;
        if (this.standaloneEnabled()) return null;
        return { start: { line: cursor.line, ch: at }, end: cursor, query: line.slice(at + 1) };
    }

    override getSuggestions(context: EditorSuggestContext): DateSuggestion[] {
        if (this.standaloneEnabled()) return [];
        const resolve = (this.resolveDates ??= createDateResolver());
        const properties = context.file ? this.host.metadataCache.getFileCache(context.file)?.frontmatter : undefined;
        const readProperty = (key: string): unknown => {
            const name = Object.keys(properties ?? {}).find((name) => name.toLowerCase() === key);
            return name === undefined ? undefined : properties?.[name];
        };
        const query = context.query.replace(/\p{Zs}+/gu, " ").trim();
        const dates = resolve(query, readProperty);
        if (dates.length) return [{ query: context.query, dates }];

        const prefix = query.toLowerCase();
        return dateShortcuts
            .filter((query) => query.startsWith(prefix))
            .map((query) => ({ query, dates: resolve(query) }))
            .filter((suggestion) => suggestion.dates.length > 0);
    }

    override renderSuggestion(suggestion: DateSuggestion, element: HTMLElement): void {
        const preview = suggestion.dates.slice(0, 3).join(", ");
        element.setText(suggestion.query + " · " + preview + (suggestion.dates.length > 3 ? "…" : ""));
    }

    override selectSuggestion(suggestion: DateSuggestion): void {
        const context = this.context;
        if (!context || this.standaloneEnabled()) return;
        const { editor, query, start, end } = context;
        if (editor.getRange(start, end) !== "@" + query) return;
        const getConfig: unknown = Reflect.get(this.host.vault, "getConfig");
        const markdown =
            typeof getConfig === "function" && Reflect.apply(getConfig, this.host.vault, ["useMarkdownLinks"]) === true;
        const links = suggestion.dates.map((date) =>
            markdown ? "[" + date + "](" + date + ".md)" : "[[" + date + "]]"
        );
        editor.replaceRange(links.join(", "), start, end);
    }
}
