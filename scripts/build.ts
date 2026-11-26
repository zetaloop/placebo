import { build } from "esbuild";
import pkg from "../package.json" with { type: "json" };

await build({
	entryPoints: ["src/dsh-client.tsx"],
	outfile: "dist/dsh-client.js",
	bundle: true,
	platform: "browser",
	format: "cjs",
	jsx: "automatic",
	external: ["react", "@deepseek-ai/*"],
	banner: {
		js: `window.__ModuleLoader__.load({id:${JSON.stringify(pkg.name)},factory:(require)=>{var module={exports:{}};var exports=module.exports;`,
	},
	footer: { js: "return module.exports;}});" },
});

await build({
	entryPoints: ["src/dsh.ts", "src/omp.ts", "src/opencode.ts"],
	outdir: "dist",
	bundle: true,
	format: "esm",
	platform: "node",
	target: "node26",
	external: ["@deepseek-ai/*", "@oh-my-pi/*"],
});

await build({
	entryPoints: ["src/mcp.ts", "src/claude.ts", "src/codex.ts"],
	outdir: "dist",
	bundle: true,
	format: "esm",
	platform: "node",
	target: "node26",
	banner: {
		js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
	},
});
