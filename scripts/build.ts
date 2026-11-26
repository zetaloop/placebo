import { build } from "esbuild";

await build({
	entryPoints: ["src/dsh.ts"],
	outdir: "dist",
	bundle: true,
	format: "esm",
	platform: "node",
	target: "node26",
	external: ["@deepseek-ai/*"],
});

await build({
	entryPoints: ["src/mcp.ts", "src/claude.ts"],
	outdir: "dist",
	bundle: true,
	format: "esm",
	platform: "node",
	target: "node26",
	banner: {
		js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
	},
});
