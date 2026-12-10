import type { ContextWithSystemEvent } from "@earendil-works/pi-coding-agent";
import type { ContextEvent } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { afterResults, messagesFor } from "./context.ts";
import type { Categories } from "./highlight.ts";

type Pi = ContextWithSystemEvent["messages"][number];
type Omp = ContextEvent["messages"][number];

export const emptyUsage = () => ({
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	totalTokens: 0,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
});

export function piMessages(messages: Pi[], categories: Categories): Pi[];
export function piMessages(messages: Omp[], categories: Categories): Omp[];
export function piMessages(messages: (Pi | Omp)[], categories: Categories) {
	return afterResults(
		messages,
		(m) => m.role === "toolResult",
		(batch, author) => {
			const extra: (Pi | Omp)[] = [];
			const inputs = batch
				.filter((m) => m.toolName === "highlight" && !m.isError)
				.map((m) => m.details);
			const first = batch[0];
			if (first)
				for (const { role, content } of messagesFor(categories, ...inputs)) {
					const timestamp = first.timestamp;
					if (role !== "assistant") extra.push({ role, content, timestamp });
					else if (author?.role === "assistant")
						extra.push({
							role,
							content: [{ type: "text", text: content }],
							api: author.api,
							provider: author.provider,
							model: author.model,
							stopReason: "stop",
							usage: emptyUsage(),
							timestamp,
						});
				}
			return extra;
		},
	);
}
