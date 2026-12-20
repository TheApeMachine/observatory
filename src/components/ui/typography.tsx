import type { JSX } from "solid-js";

export const Typography = () => null;

interface TextProps {
	children?: JSX.Element;
	class?: string;
}

Typography.Title = (props: TextProps) => {
	return (
		<h1 class={props.class ? `ui-title ${props.class}` : "ui-title"}>
			{props.children}
		</h1>
	);
};

Typography.Heading = (props: TextProps) => {
	return (
		<h2 class={props.class ? `ui-heading ${props.class}` : "ui-heading"}>
			{props.children}
		</h2>
	);
};

Typography.Eyebrow = (props: TextProps) => {
	return (
		<p class={props.class ? `ui-eyebrow ${props.class}` : "ui-eyebrow"}>
			{props.children}
		</p>
	);
};

Typography.Paragraph = (props: TextProps) => {
	return (
		<p class={props.class ? `ui-paragraph ${props.class}` : "ui-paragraph"}>
			{props.children}
		</p>
	);
};

Typography.Span = (props: TextProps) => {
	return (
		<span class={props.class ? `ui-span ${props.class}` : "ui-span"}>
			{props.children}
		</span>
	);
};

Typography.Mono = (props: TextProps) => {
	return (
		<span class={props.class ? `ui-mono ${props.class}` : "ui-mono"}>
			{props.children}
		</span>
	);
};
