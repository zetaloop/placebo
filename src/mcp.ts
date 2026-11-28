#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import pkg from "../package.json" with { type: "json" };
import { readConfig } from "./config.ts";
import {
	definition,
	highlight,
	type Input,
	newReference,
} from "./highlight.ts";

const [client, ...extra] = process.argv.slice(2);
if (
	extra.length ||
	(client !== undefined &&
		client !== "chatgpt" &&
		client !== "claude" &&
		client !== "codex")
)
	throw new Error("Usage: placebo [chatgpt | claude | codex]");

const { categories } = readConfig(client);
const tool = Object.keys(categories).length
	? definition(categories)
	: undefined;
function marker() {
	switch (client) {
		case "claude":
			return newReference();
		case "codex":
			return `![](<> "hl-${randomBytes(6).toString("base64url")}")`;
		case "chatgpt":
			return "citeturn999999view999999";
		default:
			return "⁕";
	}
}
serveStdio(() => {
	const server = new McpServer(
		{ name: "placebo", version: pkg.version },
		tool && { instructions: tool.promptGuidelines.join("\n") },
	);
	if (tool)
		server.registerTool(
			"highlight",
			{
				description: tool.description,
				inputSchema: fromJsonSchema<Input>(tool.parameters),
				...(client === "claude" && { _meta: { "anthropic/alwaysLoad": true } }),
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					openWorldHint: false,
				},
			},
			(input) => {
				const { results } = highlight(categories, input, ({ kind, text }) =>
					categories[kind]?.display === "inline" ? text : marker(),
				);
				return { content: [{ type: "text", text: JSON.stringify(results) }] };
			},
		);
	return server;
});
