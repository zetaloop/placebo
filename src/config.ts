import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type Static, type TSchema, Type } from "typebox";
import { Value } from "typebox/value";

const text = Type.String({ pattern: "\\S" });
const formatting = {
	display: Type.Enum(["inline", "spam"]),
	response: text,
	reject: Type.Boolean(),
};
const masking = { mask: Type.Boolean() };
const messages = {
	message: Type.Object({
		role: Type.Enum(["system", "developer", "user", "assistant"]),
		content: text,
	}),
};
const routing = {
	model: Type.String({ pattern: "^[^/\\s]+/\\S+$" }),
	rewind: Type.Boolean(),
};
const actions = { ...formatting, ...masking, ...messages, ...routing };
const hosts = {
	pi: actions,
	omp: { ...formatting, ...masking, ...messages },
	opencode: { ...formatting, ...masking, ...routing },
	dsh: formatting,
	claude: formatting,
	codex: formatting,
	chatgpt: formatting,
};
type Host = keyof typeof hosts;

const Category = Type.Object(
	{
		description: text,
		...Type.Partial(Type.Object(actions)).properties,
	},
	{ additionalProperties: false },
);
const triggers = Type.Array(Type.String({ minLength: 1 }));
const Config = Type.Partial(
	Type.Object({
		categories: Type.Record(Type.String(), Category),
		injectHighlightAfterTools: triggers,
		...Object.fromEntries(
			Object.keys(hosts).map((host) => [host, Type.Unknown()]),
		),
	}),
	{ additionalProperties: false },
);
const Overrides = Type.Partial(
	Type.Object({
		categories: Type.Record(
			Type.String(),
			Type.Record(Type.String(), Type.Unknown()),
		),
		injectHighlightAfterTools: triggers,
	}),
	{ additionalProperties: false },
);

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
		Overrides,
		host && Object.hasOwn(config, host) ? Reflect.get(config, host) : {},
		localPath,
	);
	const fields: Record<string, TSchema> = host ? hosts[host] : formatting;
	const categories = Object.fromEntries<Static<typeof Category>>(
		Object.entries(config.categories ?? {}).map(([kind, rule]) => [
			kind,
			{ ...rule },
		]),
	);
	for (const [kind, changes] of Object.entries(local.categories ?? {})) {
		const at = `${localPath}/categories/${kind}`;
		const rule = Object.hasOwn(categories, kind) && categories[kind];
		if (!rule) throw new Error(`${at}: unknown category`);
		for (const [key, value] of Object.entries(changes)) {
			const schema = Object.hasOwn(fields, key) && fields[key];
			if (!schema)
				throw new Error(`${at}/${key}: unsupported setting for ${host}`);
			if (value === null) Reflect.deleteProperty(rule, key);
			else Reflect.set(rule, key, checked(schema, value, `${at}/${key}`));
		}
	}
	for (const [kind, rule] of Object.entries(categories)) {
		for (const key of Object.keys(rule))
			if (key !== "description" && !Object.hasOwn(fields, key))
				Reflect.deleteProperty(rule, key);
		if (rule.reject && !rule.response)
			throw new Error(
				`${local.categories && Object.hasOwn(local.categories, kind) ? localPath : `${path}#`}/categories/${kind}: rejected citations need a response`,
			);
	}
	const canTrigger = host !== undefined && host !== "chatgpt";
	if (!canTrigger && local.injectHighlightAfterTools !== undefined)
		throw new Error(
			`${localPath}/injectHighlightAfterTools: unsupported setting for ${host}`,
		);
	return {
		categories,
		injectHighlightAfterTools: canTrigger
			? (local.injectHighlightAfterTools ?? config.injectHighlightAfterTools)
			: undefined,
	};
}
