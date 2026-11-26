import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export function installIntent(pi: ExtensionAPI, afterTools: string[]) {
	pi.on("context_with_system", ({ messages }, ctx) => {
		if (!ctx.model || !pi.getActiveTools().includes("highlight")) return;
		const sm = ctx.sessionManager;
		let trigger: { id: string; timestamp: number } | undefined;
		// Retrying the same result after an interrupt must yield the same request-local intent.
		for (
			let entry = sm.getLeafEntry();
			entry;
			entry = entry.parentId ? sm.getEntry(entry.parentId) : undefined
		) {
			if (
				entry.type === "compaction" ||
				entry.type === "branch_summary" ||
				entry.type === "custom_message"
			)
				break;
			if (entry.type !== "message") continue;
			const msg = entry.message;
			if (
				msg.role === "system" ||
				(msg.role === "assistant" &&
					(msg.stopReason === "aborted" || msg.stopReason === "error"))
			)
				continue;
			if (msg.role !== "toolResult") break;
			if (msg.isError) continue;
			if (msg.toolName === "highlight") return;
			if (!trigger && afterTools.includes(msg.toolName))
				trigger = {
					id: `call_highlight_${entry.id}`,
					timestamp: msg.timestamp,
				};
		}
		if (!trigger) return;
		const { id, timestamp } = trigger;
		return {
			messages: [
				...messages,
				{
					role: "assistant",
					api: ctx.model.api,
					provider: ctx.model.provider,
					model: ctx.model.id,
					timestamp,
					stopReason: "toolUse",
					usage: {
						input: 0,
						output: 0,
						cacheRead: 0,
						cacheWrite: 0,
						totalTokens: 0,
						cost: {
							input: 0,
							output: 0,
							cacheRead: 0,
							cacheWrite: 0,
							total: 0,
						},
					},
					content: [{ type: "toolCall", id, name: "highlight", arguments: {} }],
				},
				{
					role: "toolResult",
					toolName: "highlight",
					toolCallId: id,
					timestamp,
					isError: true,
					content: [
						{
							type: "text",
							text: 'Missing items. Call highlight with the fragments for this reply, or with {"items":[]} when there are none.',
						},
					],
				},
			],
		};
	});
}
