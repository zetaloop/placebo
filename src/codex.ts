import { join } from "node:path";
import { json } from "node:stream/consumers";
import { readConfig } from "./config.ts";
import { messagesFor } from "./context.ts";
import { type Input, intent } from "./highlight.ts";
import { issued, readRefs, remember } from "./hook-refs.ts";

type Hook = {
	hook_event_name: "PreToolUse" | "PostToolUse";
	tool_name: string;
	session_id: string;
	tool_input: Record<string, unknown> & Partial<Input>;
	tool_response?: {
		content?: { type: string; text?: string }[];
		isError?: boolean;
	};
};
const pattern = /!\[\]\(<> "hl-[\w-]{8}"\)/g;

function handle({
	hook_event_name: hookEventName,
	tool_name,
	tool_input,
	tool_response,
	session_id,
}: Hook) {
	const ours = tool_name === "mcp__placebo__highlight";
	if (hookEventName === "PostToolUse" && !ours) {
		const { categories, injectHighlightAfterTools } = readConfig("codex");
		if (
			Object.keys(categories).length &&
			injectHighlightAfterTools?.includes(tool_name)
		)
			return { hookEventName, additionalContext: intent };
		return;
	}
	if (
		hookEventName === "PreToolUse" &&
		(ours ||
			!tool_input ||
			typeof tool_input !== "object" ||
			!JSON.stringify(tool_input).includes("![](<> "))
	)
		return;
	const root = process.env.PLUGIN_DATA;
	if (!root) throw new Error("Missing PLUGIN_DATA");
	const path = join(root, `${encodeURIComponent(session_id)}.refs`);
	if (hookEventName === "PostToolUse") {
		if (tool_response && !tool_response.isError) {
			const { categories } = readConfig("codex");
			remember(
				path,
				issued(
					tool_response.content?.find((p) => p.type === "text")?.text,
					tool_input,
					categories,
					pattern,
				),
			);
			const notes = messagesFor(categories, tool_input);
			if (notes.length)
				return {
					hookEventName,
					additionalContext: notes.map((n) => n.content).join("\n\n"),
				};
		}
	} else if (readRefs(path, pattern).arguments(tool_input)) {
		return {
			hookEventName,
			permissionDecision: "allow",
			updatedInput: tool_input,
		};
	}
}
const hookSpecificOutput = handle((await json(process.stdin)) as Hook);
if (hookSpecificOutput) console.log(JSON.stringify({ hookSpecificOutput }));
