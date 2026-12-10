import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Categories, Input } from "./highlight.ts";
import { citation, References } from "./references.ts";

type Entry = [string, string];

export function issued(
	content: string | undefined,
	input: Partial<Input>,
	categories: Categories,
	pattern = citation,
): Entry[] {
	if (!content?.startsWith("[")) return [];
	const results: unknown = JSON.parse(content);
	if (!Array.isArray(results)) return [];
	return results.flatMap<Entry>((r, i) => {
		const item = input.items?.[i];
		if (
			!item ||
			typeof r?.ref !== "string" ||
			r.ref === item.text ||
			r.ref.match(pattern)?.[0] !== r.ref
		)
			return [];
		return [
			[r.ref, categories[item.kind]?.display === "inline" ? item.text : ""],
		];
	});
}

export function remember(path: string, refs: Entry[]) {
	if (!refs.length) return;
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(
		path,
		refs
			.map(
				([ref, text]) => `${ref}${text ? `\t${JSON.stringify(text)}` : ""}\n`,
			)
			.join(""),
	);
}

export function readRefs(path: string, pattern = citation) {
	const refs = new References(pattern);
	try {
		for (const line of readFileSync(path, "utf8").trimEnd().split("\n")) {
			const [ref, text] = line.split("\t");
			if (ref) refs.set(ref, text ? JSON.parse(text) : "");
		}
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	return refs;
}
