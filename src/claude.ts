import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { json } from "node:stream/consumers";
import { readConfig } from "./config.ts";
import { markdown } from "./markdown.ts";
import { References } from "./references.ts";

type Call = {
	tool_name: string;
	tool_input: { items?: { text: string }[] };
	tool_response: string | { type: string; text?: string }[];
};
type Hook = { session_id: string } & (
	| {
			hook_event_name: "MessageDisplay";
			delta: string;
			index: number;
			final: boolean;
	  }
	| {
			hook_event_name: "PreToolUse";
			tool_name: string;
			tool_input: Record<string, unknown>;
	  }
	| { hook_event_name: "PostToolBatch"; tool_calls: Call[] }
);

const ours = (name: string) =>
	name === "mcp__plugin_placebo_placebo__highlight" ||
	name === "mcp__placebo__highlight";

function folded(call: Call): string[] {
	const content =
		typeof call.tool_response === "string"
			? call.tool_response
			: call.tool_response.find((p) => p.type === "text")?.text;
	if (!content?.startsWith("[")) return [];
	const results: unknown = JSON.parse(content);
	if (!Array.isArray(results)) return [];
	return results.flatMap((r, i) =>
		typeof r?.ref === "string" &&
		/^\[\[hl:[\w-]{8}\]\]$/.test(r.ref) &&
		r.ref !== call.tool_input.items?.[i]?.text
			? [r.ref]
			: [],
	);
}

function handle(event: Hook) {
	const root = process.env.CLAUDE_PLUGIN_DATA;
	if (!root) throw new Error("Missing CLAUDE_PLUGIN_DATA");
	const path = join(root, `${encodeURIComponent(event.session_id)}.refs`);
	const hookEventName = event.hook_event_name;
	if (event.hook_event_name === "PostToolBatch") {
		const calls = event.tool_calls.filter((call) => ours(call.tool_name));
		if (calls.length) {
			// Only the issued tokens are shared across hook processes; the passages stay in the tool calls.
			const refs = calls.flatMap(folded);
			if (refs.length) {
				mkdirSync(root, { recursive: true });
				appendFileSync(path, `${refs.join("\n")}\n`);
			}
		} else {
			const { categories, injectHighlightAfterTools } = readConfig();
			if (
				Object.keys(categories).length &&
				event.tool_calls.some((call) =>
					injectHighlightAfterTools?.includes(call.tool_name),
				)
			)
				return {
					hookEventName,
					additionalContext:
						'Before the next reader-facing text, call highlight with the intended fragments, or with {"items":[]} when there are none.',
				};
		}
		return;
	}
	if (event.hook_event_name === "PreToolUse" && ours(event.tool_name)) return;
	const source =
		event.hook_event_name === "MessageDisplay"
			? event.delta
			: JSON.stringify(event.tool_input);
	if (!source.includes("[[hl:")) return;
	const refs = new References();
	try {
		for (const ref of readFileSync(path, "utf8").trimEnd().split("\n"))
			refs.set(ref, "");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
		throw error;
	}
	if (event.hook_event_name === "MessageDisplay") {
		const displayContent =
			event.final && event.index === 0
				? markdown(event.delta, refs)
				: refs.text(event.delta);
		if (displayContent !== event.delta)
			return { hookEventName, displayContent };
	} else if (refs.arguments(event.tool_input)) {
		return { hookEventName, updatedInput: event.tool_input };
	}
}
const hookSpecificOutput = handle((await json(process.stdin)) as Hook);
if (hookSpecificOutput) console.log(JSON.stringify({ hookSpecificOutput }));
