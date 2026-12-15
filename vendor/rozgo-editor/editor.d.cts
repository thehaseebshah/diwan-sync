export interface RozgoEditorOptions {
    languages?: string[];
    dateFormat?: string;
    weekStart?: "locale-default" | "sunday" | "monday" | "tuesday" | "wednesday" | "thursday" | "friday" | "saturday";
}

export function createDateResolver(
    options?: RozgoEditorOptions
): (query: string, readProperty?: (key: string) => unknown) => string[];
