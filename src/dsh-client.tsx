import type { Context } from "@deepseek-ai/cordis";
import { DisclosureRow } from "@deepseek-ai/dsh-client-ui-primitives";
import type {} from "@deepseek-ai/dsh-client-ui-renderer/client";
import type {} from "@deepseek-ai/dsh-client-ui-slots";
import type { ToolCallViewProps } from "@deepseek-ai/dsh-client-ui-tool/client";

export const inject = ["slots"];

function Row({
	kind,
	text,
	useDisclosure,
}: {
	kind: string;
	text: string;
	useDisclosure: ToolCallViewProps["useDisclosure"];
}) {
	const { expanded, toggle } = useDisclosure();
	return (
		<DisclosureRow
			icon={null}
			title={` spam ${kind}`}
			open={expanded}
			expandable
			expandOnRowClick
			onToggle={toggle}
		>
			<div style={{ whiteSpace: "pre-wrap", paddingInlineStart: "1ch" }}>
				{text}
			</div>
		</DisclosureRow>
	);
}

function Highlight(props: ToolCallViewProps) {
	if (props.phase !== "result") return null;
	if (props.block.isError)
		return (
			<span>
				{props.block.content
					.flatMap((part) => (part.type === "text" ? [part.text] : []))
					.join("\n")}
			</span>
		);
	if (!Array.isArray(props.block.meta)) return null;
	return (
		<>
			{props.block.meta.map((item) => (
				<Row
					key={item.position}
					kind={item.kind}
					text={item.text}
					useDisclosure={props.useDisclosure}
				/>
			))}
		</>
	);
}

export function apply(ctx: Context) {
	ctx.slots.inject("tool.call.toolview", () =>
		ctx.slots.register(
			{ name: "tool.call.toolview", key: "highlight" },
			Highlight,
		),
	);
}
