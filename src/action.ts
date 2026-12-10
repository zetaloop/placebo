import type { Categories } from "./highlight.ts";

export function sessionAction(
	categories: Categories,
	items: { kind: string }[],
	current: string,
) {
	let model: string | undefined;
	let rewind = false;
	for (const { kind } of items) {
		const rule = categories[kind];
		if (!rule) continue;
		if (rule.model !== current) model ??= rule.model;
		rewind ||= !!rule.rewind;
	}
	return model || rewind ? { model, rewind } : undefined;
}
