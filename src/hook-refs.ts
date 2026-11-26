import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { citation, References } from "./references.ts";

export function issued(
	content: string | undefined,
	input: { items?: { text: string }[] },
	pattern = citation,
): string[] {
	if (!content?.startsWith("[")) return [];
	const results: unknown = JSON.parse(content);
	if (!Array.isArray(results)) return [];
	return results.flatMap((r, i) =>
		typeof r?.ref === "string" &&
		r.ref !== input.items?.[i]?.text &&
		r.ref.match(pattern)?.[0] === r.ref
			? [r.ref]
			: [],
	);
}

// Hook processes share only the tokens, not the reader's passages.
export function remember(path: string, refs: string[]) {
	if (!refs.length) return;
	mkdirSync(dirname(path), { recursive: true });
	appendFileSync(path, `${refs.join("\n")}\n`);
}

export function readRefs(path: string, pattern = citation) {
	const refs = new References(pattern);
	try {
		for (const ref of readFileSync(path, "utf8").trimEnd().split("\n"))
			refs.set(ref, "");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	return refs;
}
