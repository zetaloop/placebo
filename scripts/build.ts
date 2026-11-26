import { build } from "esbuild";

await build({
	entryPoints: ["src/mcp.ts"],
	outfile: "dist/mcp.js",
	bundle: true,
	format: "esm",
	platform: "node",
	target: "node26",
	banner: {
		js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
	},
});
