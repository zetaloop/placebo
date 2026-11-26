import { json } from "node:stream/consumers";
import { readConfig } from "./config.ts";
import { intent } from "./highlight.ts";

const { hook_event_name, tool_name } = (await json(process.stdin)) as {
	hook_event_name: string;
	tool_name: string;
};
const { categories, injectHighlightAfterTools } = readConfig();
if (
	hook_event_name === "PostToolUse" &&
	Object.keys(categories).length &&
	injectHighlightAfterTools?.includes(tool_name)
)
	console.log(
		JSON.stringify({
			hookSpecificOutput: {
				hookEventName: hook_event_name,
				additionalContext: intent,
			},
		}),
	);
