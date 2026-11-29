import type { Categories } from "./highlight.ts";

export function visibleItems<T>(items: T[], categories: Categories) {
	return items.filter(
		(item) =>
			!(
				item &&
				typeof item === "object" &&
				"kind" in item &&
				typeof item.kind === "string" &&
				categories[item.kind]?.mask
			),
	);
}

export function messagesFor(categories: Categories, input: unknown) {
	if (
		!input ||
		typeof input !== "object" ||
		!("items" in input) ||
		!Array.isArray(input.items)
	)
		return [];
	return input.items.flatMap((item) =>
		typeof item?.kind === "string"
			? (categories[item.kind]?.message ?? [])
			: [],
	);
}

// A tool result with no additions still belongs to the batch; undefined marks the next conversation entry.
export function afterTools<T>(
	messages: T[],
	additions: (message: T) => T[] | undefined,
) {
	const output: T[] = [];
	let pending: T[] = [];
	for (const message of messages) {
		const extra = additions(message);
		if (!extra && pending.length) {
			output.push(...pending);
			pending = [];
		}
		output.push(message);
		if (extra) pending.push(...extra);
	}
	output.push(...pending);
	return output.length === messages.length ? messages : output;
}
