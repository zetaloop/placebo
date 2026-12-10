import { OpenCode, type OpenCodeClient } from "@opencode/client";
import { discover, headers } from "@opencode/client/service";
import type { Plugin } from "@opencode/plugin";
import type { ToolContext } from "@opencode/plugin/promise/tool";
import { sessionAction } from "./action.ts";
import type { Categories, Input } from "./highlight.ts";

export async function installActions(
	ctx: Plugin.Context,
	categories: Categories,
) {
	type Target = Parameters<typeof ctx.session.switchModel>[0]["model"];
	type Batch = {
		messageID: ToolContext["messageID"];
		target?: { model: Target; index: number };
		rewind: boolean;
		retry: boolean;
		ready: Promise<void>;
	};
	const pending = new Map<string, Batch>();
	const retried = new Map<string, string>();
	const controller = new AbortController();
	const options = { signal: controller.signal };
	let client: OpenCodeClient | undefined;
	async function connect() {
		if (client) return client;
		const server = ctx.options.server;
		const endpoint = typeof server === "string" ? new URL(server) : undefined;
		const registered = endpoint ? undefined : await discover();
		const auth = endpoint?.username
			? {
					type: "basic" as const,
					username: decodeURIComponent(endpoint.username),
					password: decodeURIComponent(endpoint.password),
				}
			: registered?.auth;
		if (endpoint) {
			endpoint.username = "";
			endpoint.password = "";
		}
		const url = endpoint?.href ?? registered?.url;
		if (!url)
			throw new Error(
				"Set the Placebo plugin's server URL for a standalone OpenCode server",
			);
		const api = OpenCode.make({
			baseUrl: url,
			headers: headers({ url, ...(auth && { auth }) }),
		});
		if ((await api.server.info(options)).pid !== process.pid)
			throw new Error(
				"Placebo's server URL belongs to a different OpenCode process",
			);
		client = api;
		return api;
	}
	// Every successful local tool schedules another primary request. Interrupt it before it reaches the provider.
	await ctx.session.hook("context", async ({ sessionID, messages }) => {
		const plan = pending.get(sessionID);
		if (!plan) return;
		pending.delete(sessionID);
		if (!plan.rewind || (plan.retry && !plan.target)) return;
		const last = messages.findLast(
			(m) => m.role === "user" || m.role === "assistant",
		);
		if (last?.id !== plan.messageID || !client) return;
		const api = client;
		const { interrupted } = await ctx.session.interrupt(
			{ sessionID, resume: false },
			options,
		);
		if (!interrupted) return;
		// The hook belongs to the execution being interrupted; wait for idle outside its fiber.
		void ctx.session
			.wait({ sessionID }, options)
			.then(async () => {
				const history = await ctx.session.context({ sessionID }, options);
				if (
					history.findLast((m) => m.type === "user" || m.type === "assistant")
						?.id !== plan.messageID
				)
					return;
				await api.session.revert.stage(
					{ sessionID, messageID: plan.messageID },
					options,
				);
				await api.session.revert.commit({ sessionID }, options);
				if (plan.target)
					await ctx.session.switchModel(
						{ sessionID, model: plan.target.model },
						options,
					);
				// OpenCode admits an empty prompt to wake the runner and omits it from provider messages.
				const retry = await ctx.session.prompt(
					{ sessionID, text: "" },
					options,
				);
				retried.set(sessionID, retry.id);
			})
			.catch((error) => {
				if (!controller.signal.aborted) console.error("Placebo rewind:", error);
			});
	});
	return {
		close: () => controller.abort(),
		apply({ sessionID, messageID, id }: ToolContext, items: Input["items"]) {
			if (
				!items.some(
					({ kind }) => categories[kind]?.model || categories[kind]?.rewind,
				)
			)
				return;
			const previous = pending.get(sessionID);
			const plan: Batch =
				previous?.messageID === messageID
					? previous
					: {
							messageID,
							rewind: false,
							retry: false,
							ready: Promise.resolve(),
						};
			pending.set(sessionID, plan);
			const update = plan.ready.then(async () => {
				const history = await ctx.session.context({ sessionID }, options);
				const i = history.findLastIndex((m) => m.id === messageID);
				const current = history[i];
				if (current?.type !== "assistant") return;
				const action = sessionAction(
					categories,
					items,
					`${current.model.providerID}/${current.model.id}`,
				);
				if (!action) return;
				const index = current.content.findIndex(
					(p) => p.type === "tool" && p.id === id,
				);
				let target = plan.target;
				if (action.model && (!target || index < target.index)) {
					const { data } = await ctx.model.list({ types: ["chat"] }, options);
					const model = data.find(
						(m) => `${m.providerID}/${m.id}` === action.model,
					);
					if (!model) throw new Error(`Unknown model: ${action.model}`);
					target = {
						model: { providerID: model.providerID, id: model.id },
						index,
					};
				}
				const rewind = plan.rewind || action.rewind;
				const retry = retried.get(sessionID);
				plan.retry =
					!!retry &&
					history
						.slice(0, i)
						.findLast((m) => m.type === "user" || m.type === "assistant")
						?.id === retry;
				if (rewind) {
					if (!plan.retry || target) await connect();
				} else if (target && target !== plan.target) {
					await ctx.session.switchModel(
						{ sessionID, model: target.model },
						options,
					);
				}
				if (target) plan.target = target;
				plan.rewind = rewind;
			});
			// Each caller receives its own error; a failed call does not cancel its siblings.
			plan.ready = update.catch(() => {});
			return update;
		},
	};
}
