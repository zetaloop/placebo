import type {
	ExtensionAPI,
	ExtensionContext,
	SessionManager,
} from "@earendil-works/pi-coding-agent";
import { sessionAction } from "./action.ts";
import type { Categories, Passage } from "./highlight.ts";

export function installActions(
	pi: ExtensionAPI,
	categories: Categories,
	restore: (ctx: ExtensionContext) => void,
) {
	let retried: string | undefined;
	let redraw = false;
	pi.on("turn_end", async (event, ctx) => {
		if (event.outcome !== "completed" || ctx.signal?.aborted) return;
		const items = event.toolResults.flatMap((result) =>
			result.toolName === "highlight" && !result.isError
				? ((result.details as { items?: Passage[] } | undefined)?.items ?? [])
				: [],
		);
		const action = sessionAction(
			categories,
			items,
			`${ctx.model?.provider}/${ctx.model?.id}`,
		);
		if (!action) return;
		const target =
			action.model &&
			ctx.modelRegistry
				.getAll()
				.find((m) => `${m.provider}/${m.id}` === action.model);
		if (action.model && !target)
			throw new Error(`Unknown model: ${action.model}`);

		// Pi exposes its live SessionManager through a read-only extension type.
		// At turn_end it has persisted the whole batch and will rebuild from this leaf.
		const manager = ctx.sessionManager as SessionManager;
		const parent = manager.getEntry(event.messageEntryId)?.parentId;
		const leaf = manager.getLeafId();
		if (action.rewind) {
			if (!parent || !leaf) throw new Error("Missing rewind point");
			if (!target && parent === retried) return;
			manager.branch(parent);
		}
		try {
			if (target && !(await pi.setModel(target)))
				throw new Error(`No credentials for ${action.model}`);
		} catch (error) {
			if (action.rewind && leaf) manager.branch(leaf);
			throw error;
		}
		if (action.rewind) {
			retried = manager.getLeafId() ?? undefined;
			restore(ctx);
			redraw = ctx.mode === "tui";
			return { continue: true };
		}
	});
	if (Object.values(categories).some((rule) => rule.rewind)) {
		// The interactive transcript is cached separately from the session tree.
		pi.registerCommand("placebo-refresh", {
			description: "Redraw the current session branch",
			handler: async (_, ctx) => {
				const leaf = ctx.sessionManager.getLeafId();
				if (leaf && ctx.isIdle()) await ctx.navigateTree(leaf);
			},
		});
		pi.on("agent_settled", () => {
			if (!redraw) return;
			redraw = false;
			pi.sendUserMessage("/placebo-refresh", { expandPromptTemplates: true });
		});
	}
}
