import type { Categories, Passage } from "./highlight.ts";

export const citation = /\[\[hl:[\w-]{8}\]\]/g;

export class References extends Map<string, string> {
	constructor(private readonly pattern = citation) {
		super();
	}
	remember(categories: Categories, passages: Passage[]) {
		for (const { kind, text, ref } of passages)
			if (ref && ref !== text)
				this.set(ref, categories[kind]?.display === "inline" ? text : "");
	}

	text(source: string) {
		return source.replace(this.pattern, (ref) => this.get(ref) ?? ref);
	}

	arguments(input: Record<string, unknown> | unknown[]): boolean {
		let changed = false;
		for (const [key, value] of Object.entries(input)) {
			if (typeof value === "string") {
				const text = this.text(value);
				if (text !== value) {
					Reflect.set(input, key, text);
					changed = true;
				}
			} else if (
				value &&
				typeof value === "object" &&
				this.arguments(value as Record<string, unknown>)
			) {
				changed = true;
			}
		}
		return changed;
	}
}
