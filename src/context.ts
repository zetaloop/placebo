import type { Categories, Passage } from "./highlight.ts";

type Message = NonNullable<Categories[string]["message"]>;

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

export class Messages extends Map<string, Message[]> {
	remember(id: string, categories: Categories, passages: Passage[]) {
		const messages = passages.flatMap(
			({ kind }) => categories[kind]?.message ?? [],
		);
		if (messages.length) this.set(id.replace(/\|.*$/, ""), messages);
	}

	// Insert after the entire batch of tool results; OpenAI requires their call/result pairing.
	project(payload: unknown, api: string | undefined) {
		if (api !== "openai-completions" && !api?.includes("responses")) return;
		if (!this.size || !payload || typeof payload !== "object") return;
		const body = payload as Record<string, unknown>;
		const field = Array.isArray(body.input) ? "input" : "messages";
		const items = body[field];
		if (!Array.isArray(items)) return;
		const output: unknown[] = [];
		let pending: Message[] = [];
		for (const item of items) {
			const result =
				item?.type === "function_call_output" ||
				item?.type === "custom_tool_call_output" ||
				item?.role === "tool";
			if (!result && pending.length) {
				output.push(...pending);
				pending = [];
			}
			output.push(item);
			if (result)
				pending.push(...(this.get(item.call_id ?? item.tool_call_id) ?? []));
		}
		output.push(...pending);
		if (output.length !== items.length) return { ...body, [field]: output };
	}
}
