import type { Message } from "./config.ts";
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
