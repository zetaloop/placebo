import type { Message } from "./config.ts";
import type { Categories } from "./highlight.ts";

export function hasItems(input: unknown): input is { items: unknown[] } {
	return (
		!!input &&
		typeof input === "object" &&
		"items" in input &&
		Array.isArray(input.items)
	);
}

export function maskFor(input: unknown, categories: Categories) {
	if (!hasItems(input)) return;
	const visible = input.items.map(
		(item) =>
			!(
				item &&
				typeof item === "object" &&
				"kind" in item &&
				typeof item.kind === "string" &&
				categories[item.kind]?.mask
			),
	);
	if (!visible.includes(false)) return;
	const keep = (_: unknown, i: number) => visible[i];
	return {
		input: { ...input, items: input.items.filter(keep) },
		receipt(text: string) {
			const rows: unknown = JSON.parse(text);
			if (!Array.isArray(rows) || rows.length !== visible.length)
				throw new Error("Highlight receipt does not match its items");
			return JSON.stringify(rows.filter(keep));
		},
	};
}

export function messagesFor(categories: Categories, ...inputs: unknown[]) {
	const notes: Message[] = [];
	for (const input of inputs) {
		if (
			!input ||
			typeof input !== "object" ||
			!("items" in input) ||
			!Array.isArray(input.items)
		)
			continue;
		for (const item of input.items) {
			const note =
				typeof item?.kind === "string"
					? categories[item.kind]?.message
					: undefined;
			if (
				note &&
				!notes.some((n) => n.role === note.role && n.content === note.content)
			)
				notes.push(note);
		}
	}
	return notes;
}

export function afterResults<T, R extends T>(
	messages: T[],
	isResult: (message: T) => message is R,
	additions: (batch: R[], previous: T | undefined) => T[],
) {
	const output: T[] = [];
	let batch: R[] = [];
	let previous: T | undefined;
	for (const message of messages) {
		if (isResult(message)) batch.push(message);
		else {
			if (batch.length) output.push(...additions(batch, previous));
			batch = [];
			previous = message;
		}
		output.push(message);
	}
	if (batch.length) output.push(...additions(batch, previous));
	return output.length === messages.length ? messages : output;
}
