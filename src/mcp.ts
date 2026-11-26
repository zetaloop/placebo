#!/usr/bin/env node
import { fromJsonSchema, McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import pkg from "../package.json" with { type: "json" };
import { readConfig } from "./config.ts";
import { definition, highlight, type Input } from "./highlight.ts";

const [client, ...extra] = process.argv.slice(2);
if (extra.length || (client !== undefined && client !== "chatgpt"))
	throw new Error("Usage: placebo [chatgpt]");

const { categories } = readConfig();
const tool = Object.keys(categories).length
	? definition(categories)
	: undefined;
const marker = client === "chatgpt" ? "citeturn999999view999999" : "⁕";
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
				annotations: {
					readOnlyHint: true,
					destructiveHint: false,
					openWorldHint: false,
				},
			},
			(input) => {
				const { results } = highlight(categories, input, ({ kind, text }) =>
					categories[kind]?.display === "inline" ? text : marker,
				);
				return { content: [{ type: "text", text: JSON.stringify(results) }] };
			},
		);
	return server;
});
