import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Static, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";

const text = Type.String({ pattern: "\\S" });
const Message = Type.Object(
	{
		role: Type.Enum(["system", "developer", "user", "assistant"]),
		content: text,
	},
	{ additionalProperties: false },
);
export type Message = Static<typeof Message>;
const Category = Type.Object(
	{
		description: text,
		display: Type.Union([
			Type.Enum(["cite", "aside", "echo", "reject"]),
			Type.Object({ text: Type.String() }, { additionalProperties: false }),
		]),
		response: Type.Optional(Type.String()),
		mask: Type.Optional(Type.Boolean()),
		message: Type.Optional(Type.Union([text, Message])),
		model: Type.Optional(Type.String({ pattern: "^[^/\\s]+/\\S+$" })),
		rewind: Type.Optional(Type.Boolean()),
	},
	{ additionalProperties: false },
);
const hosts = [
	"pi",
	"omp",
	"opencode",
	"dsh",
	"claude",
	"codex",
	"chatgpt",
] as const;
type Host = (typeof hosts)[number];
const triggers = Type.Array(Type.String({ minLength: 1 }));
const fields = {
	categories: Type.Optional(
		Type.Record(
			Type.String(),
			Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Null()]),
		),
	),
	afterTools: Type.Optional(Type.Unknown()),
};
const Section = Type.Object(fields, { additionalProperties: false });
const Config = Type.Object(
	{
		...fields,
		...Object.fromEntries(
			hosts.map((host) => [host, Type.Optional(Type.Unknown())]),
		),
	},
	{ additionalProperties: false },
);

function hostMessage(
	host: Host | undefined,
	message: Static<typeof Category>["message"],
): Message | undefined {
	if (!message || !host || host === "chatgpt") return;
	const role = typeof message === "string" ? undefined : message.role;
	const content = typeof message === "string" ? message : message.content;
	if (host === "dsh")
		return !role || role === "user" ? { role: "user", content } : undefined;
	if (!role || role === "system" || role === "developer")
		return {
			role: host === "omp" || host === "codex" ? "developer" : "system",
			content,
		};
	if (host !== "claude" && host !== "codex") return { role, content };
}

function checked<S extends TSchema>(
	schema: S,
	value: unknown,
	path: string,
): Static<S> {
	if (Value.Check(schema, value)) return value;
	throw new Error(
		Value.Errors(schema, value)
			.map((error) => `${path}${error.instancePath}: ${error.message}`)
			.join("\n"),
	);
}

export function readConfig(host: Host | undefined) {
	const path = join(
		process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
		"placebo",
		"config.json",
	);
	let input: unknown = {};
	try {
		input = JSON.parse(readFileSync(path, "utf8"));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
	}
	const config = checked(Config, input, path);
	const localPath = `${path}#/${host}`;
	const local = checked(
		Section,
		host && Object.hasOwn(config, host) ? Reflect.get(config, host) : {},
		localPath,
	);
	const rules = new Map(Object.entries(config.categories ?? {}));
	for (const [kind, changes] of Object.entries(local.categories ?? {})) {
		if (changes === null) rules.delete(kind);
		else rules.set(kind, { ...rules.get(kind), ...changes });
	}
	const categories = Object.fromEntries(
		[...rules].flatMap(([kind, fields]) => {
			if (!fields) return [];
			const from = Object.hasOwn(local.categories ?? {}, kind)
				? localPath
				: `${path}#`;
			const { message, ...rule } = checked(
				Category,
				Object.fromEntries(
					Object.entries(fields).filter(([, v]) => v !== null),
				),
				`${from}/categories/${kind}`,
			);
			return [
				[kind, { ...rule, message: hostMessage(host, message) }] as const,
			];
		}),
	);
	const localTools = Object.hasOwn(local, "afterTools");
	const afterTools = checked(
		triggers,
		(localTools ? local.afterTools : config.afterTools) ?? [],
		`${localTools ? localPath : `${path}#`}/afterTools`,
	);
	return { categories, afterTools };
}
