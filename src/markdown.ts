import { Marked, type Token } from "marked";
import { citation, type References } from "./references.ts";

function math(level: "block" | "inline", start: RegExp, body: RegExp) {
	return {
		name: "math",
		level,
		start: (source: string) => start.exec(source)?.index,
		tokenizer(source: string) {
			const raw = body.exec(source)?.[0];
			if (raw) return { type: "math", raw };
		},
	};
}
const parser = new Marked({
	extensions: [
		math(
			"block",
			/^ {0,3}(?:\$\$|\\\[)/m,
			/^ {0,3}(?:\$\$[\s\S]*?(?:\$\$[ \t]*(?:\n|$)|$)|\\\[[\s\S]*?(?:\\\][ \t]*(?:\n|$)|$))/,
		),
		math(
			"inline",
			/\$|\\[([]/,
			/^(?:(\$\$|\$(?![\s$])).+?(?<!\\)\1|\\\(.*?(?:\\\)|(?=\n|$))|\\\[.*?(?:\\\]|(?=\n|$)))/,
		),
	],
});

export function markdown(text: string, refs: References, streaming = false) {
	if (streaming) text = text.replace(/\[\[hl:[\w-]{0,8}\]?$/, "");
	if (!refs.size || !text.includes("[[hl:")) return text;
	// The lexer normalizes line endings and list indentation. Carry source positions in its copy.
	const shadow = text
		.replaceAll("\uFFFC", "x")
		.replace(citation, (ref, index) => {
			const value = refs.get(ref);
			return value === undefined ? ref : value ? "x" : `\uFFFC${index}\uFFFC`;
		});
	if (!shadow.includes("\uFFFC")) return refs.text(text);
	const prose = new Map<number, boolean>();
	function mark(tokens: Token[], label = "") {
		if (tokens.some((t) => t.type === "html")) return;
		for (const t of tokens) {
			if (t.type !== "text" || t.tokens) continue;
			for (const [anchor, index] of t.raw.matchAll(/\uFFFC(\d+)\uFFFC/g))
				prose.set(Number(index), label.startsWith(anchor));
		}
	}
	for (const block of parser.lexer(shadow)) {
		if (block.type === "paragraph" && block.tokens) mark(block.tokens);
		if (block.type === "list" && !block.ordered) {
			for (const item of block.items) {
				if (item.raw.trimEnd().includes("\n")) continue;
				for (const body of item.tokens)
					if (
						(body.type === "text" || body.type === "paragraph") &&
						body.tokens
					)
						mark(body.tokens, item.text.trimStart());
			}
		}
	}
	if (!prose.size) return refs.text(text);
	const breaks = (s: string) => s.split(/\r\n?|\n/).length - 1;
	let output = "",
		gap = "",
		before: string | undefined;
	for (const row of text.matchAll(/([^\r\n]*)(\r\n?|\n|$)/g)) {
		const [, line = "", eol = ""] = row;
		if (/^[ \t]*$/.test(line)) {
			gap += line + eol;
			continue;
		}
		const parts: string[] = [];
		let end = 0,
			margin = 0;
		for (const match of line.matchAll(citation)) {
			const labelStart = prose.get(row.index + match.index);
			if (labelStart === undefined) continue;
			if (labelStart) margin = match.index;
			parts.push(line.slice(parts.length ? end : margin, match.index));
			end = match.index + match[0].length;
		}
		let visible: string;
		if (parts.length) {
			parts.push(line.slice(end));
			if (parts.every((part) => /^[ \t]*$/.test(part))) {
				if (before === undefined || (output && breaks(gap) > breaks(before)))
					before = gap;
				gap = eol;
				continue;
			}
			visible = line.slice(0, margin);
			let left: string | undefined;
			for (const [i, part] of parts.entries()) {
				if (i && i < parts.length - 1 && /^ ?$/.test(part)) continue;
				let right = part;
				if (left !== undefined) {
					if (
						(!right || /^ (?![ \t])/.test(right)) &&
						/(?<![ \t]) $/.test(left)
					)
						left = left.slice(0, -1);
					else if (!left) right = right.replace(/^ (?![ \t])/, "");
					visible += refs.text(left);
				}
				left = right;
			}
			visible += refs.text(left ?? "");
		} else visible = refs.text(line);
		// When a whole passage disappears, keep the wider of the two paragraph gaps.
		if (before !== undefined && (!output || breaks(before) >= breaks(gap)))
			gap = before;
		output += gap + visible;
		gap = eol;
		before = undefined;
	}
	return output + gap;
}
