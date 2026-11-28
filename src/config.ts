import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Type } from "typebox";
import { Value } from "typebox/value";

const Settings = Type.Object({
	categories: Type.Record(
		Type.String(),
		Type.Object({
			description: Type.String({ pattern: "\\S" }),
			display: Type.Optional(Type.Enum(["inline", "spam"])),
			response: Type.Optional(Type.String({ pattern: "\\S" })),
			reject: Type.Optional(Type.Boolean()),
			mask: Type.Optional(Type.Boolean()),
			model: Type.Optional(Type.String({ pattern: "^[^/\\s]+/\\S+$" })),
			rewind: Type.Optional(Type.Boolean()),
			message: Type.Optional(
				Type.Object({
					role: Type.Enum(["system", "developer", "user", "assistant"]),
					content: Type.String({ pattern: "\\S" }),
				}),
			),
		}),
	),
	injectHighlightAfterTools: Type.Optional(
		Type.Array(Type.String({ minLength: 1 })),
	),
});

export function readConfig() {
	const path = join(homedir(), ".placebo", "config.json");
	let settings: unknown = { categories: {} };
	try {
		settings = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	if (!Value.Check(Settings, settings)) {
		throw new Error(
			Value.Errors(Settings, settings)
				.map((error) => `${path}${error.instancePath}: ${error.message}`)
				.join("\n"),
		);
	}
	for (const [kind, rule] of Object.entries(settings.categories))
		if (rule.reject && !rule.response)
			throw new Error(
				`${path}: ${kind} needs a response for rejected citations`,
			);
	return settings;
}
