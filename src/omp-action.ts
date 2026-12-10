import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent/extensibility/extensions";
import { sessionAction } from "./action.ts";
import type { Categories, Input } from "./highlight.ts";

export function installActions(omp: ExtensionAPI, categories: Categories) {
	let detach: (() => void) | undefined;
	omp.on("session_start", (_, ctx) => {
		const session = omp.pi.AgentRegistry.global().get(ctx.agent.id)?.session;
		if (
			!(session instanceof omp.pi.AgentSession) ||
			session.sessionManager !== ctx.sessionManager
		)
			throw new Error("Could not locate the active OMP session");
		detach?.();
		let retried: string | undefined;
		detach = session.agent.addBeforeModelCallHook(async (signal, live) => {
			const i = live.messages.findLastIndex((m) => m.role !== "toolResult");
			const author = live.messages[i];
			if (author?.role !== "assistant" || i === live.messages.length - 1)
				return;
			const completed = new Map(
				live.messages
					.slice(i + 1)
					.flatMap((m) =>
						m.role === "toolResult" && m.toolName === "highlight" && !m.isError
							? [[m.toolCallId, m.details as Input] as const]
							: [],
					),
			);
			if (!completed.size) return;
			const items = author.content.flatMap((p) =>
				p.type === "toolCall" && p.name === "highlight"
					? (completed.get(p.id)?.items ?? [])
					: [],
			);
			const action = sessionAction(
				categories,
				items,
				`${session.model?.provider}/${session.model?.id}`,
			);
			if (!action) return;
			const target = action.model
				? ctx.models.resolve(action.model)
				: undefined;
			if (action.model && !target)
				throw new Error(`Unknown model: ${action.model}`);
			const sm = session.sessionManager;
			await session.settleInFlightMessagePersistence();
			if (signal?.aborted) return;
			const entry = sm
				.getBranch()
				.findLast(
					(e) => e.type === "message" && e.message.role === "assistant",
				);
			if (
				entry?.type !== "message" ||
				entry.message.role !== "assistant" ||
				!entry.message.content.some(
					(p) => p.type === "toolCall" && completed.has(p.id),
				)
			)
				return;
			const leaf = sm.getLeafId();
			if (action.rewind) {
				if (!entry.parentId || !leaf) throw new Error("Missing rewind point");
				if (!target && entry.parentId === retried) return;
				sm.branch(entry.parentId);
			}
			try {
				if (target && !(await omp.setModel(target)))
					throw new Error(`No credentials for ${action.model}`);
			} catch (error) {
				if (action.rewind && leaf) sm.branch(leaf);
				throw error;
			}
			if (action.rewind) {
				// Both arrays are live: the loop owns this run; the session owns subsequent prompts.
				const history = session.buildDisplaySessionContext().messages;
				session.replaceMessagesFromSessionContext(history);
				live.messages = history.slice();
				for (const state of session.providerSessionState.values())
					state.close();
				session.providerSessionState.clear();
				retried = sm.getLeafId() ?? undefined;
			}
		});
	});
	omp.on("session_shutdown", () => {
		detach?.();
		detach = undefined;
	});
}
