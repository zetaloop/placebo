import { join } from "node:path";
import { json } from "node:stream/consumers";
import { readConfig } from "./config.ts";
import { type Categories, type Input, intent } from "./highlight.ts";
import { issued, readRefs, remember } from "./hook-refs.ts";
import { markdown } from "./markdown.ts";

type Call = {
	tool_name: string;
	tool_input: Partial<Input>;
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

function references(call: Call, categories: Categories) {
	const content =
		typeof call.tool_response === "string"
			? call.tool_response
			: call.tool_response.find((p) => p.type === "text")?.text;
	return issued(content, call.tool_input, categories);
}

function handle(event: Hook) {
	const root = process.env.CLAUDE_PLUGIN_DATA;
	if (!root) throw new Error("Missing CLAUDE_PLUGIN_DATA");
	const path = join(root, `${encodeURIComponent(event.session_id)}.refs`);
	const hookEventName = event.hook_event_name;
	if (event.hook_event_name === "PostToolBatch") {
		const { categories, injectHighlightAfterTools } = readConfig("claude");
		const calls = event.tool_calls.filter((call) => ours(call.tool_name));
		if (calls.length) {
			remember(
				path,
				calls.flatMap((call) => references(call, categories)),
			);
		} else {
			if (
				Object.keys(categories).length &&
				event.tool_calls.some((call) =>
					injectHighlightAfterTools?.includes(call.tool_name),
				)
			)
				return {
					hookEventName,
					additionalContext: intent,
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
	const refs = readRefs(path);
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
