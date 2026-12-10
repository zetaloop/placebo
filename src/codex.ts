import { json } from "node:stream/consumers";
import { readConfig } from "./config.ts";
import { messagesFor } from "./context.ts";
import { type Input, intent } from "./highlight.ts";

type Hook = {
	hook_event_name: "PostToolUse";
	tool_name: string;
	tool_input: Record<string, unknown> & Partial<Input>;
	tool_response?: {
		isError?: boolean;
	};
};

function handle({
	hook_event_name: hookEventName,
	tool_name,
	tool_input,
	tool_response,
}: Hook) {
	const { categories, injectHighlightAfterTools } = readConfig("codex");
	const ours = tool_name === "mcp__placebo__highlight";
	if (!ours) {
		if (
			Object.keys(categories).length &&
			injectHighlightAfterTools?.includes(tool_name)
		)
			return { hookEventName, additionalContext: intent };
		return;
	}
	if (tool_response && !tool_response.isError) {
		const notes = messagesFor(categories, tool_input);
		if (notes.length)
			return {
				hookEventName,
				additionalContext: notes.map((n) => n.content).join("\n\n"),
			};
	}
}
const hookSpecificOutput = handle((await json(process.stdin)) as Hook);
if (hookSpecificOutput) console.log(JSON.stringify({ hookSpecificOutput }));
