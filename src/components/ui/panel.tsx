import type { JSX } from "solid-js";

interface PanelProps {
	children?: JSX.Element;
	class?: string;
}

export const Panel = (props: PanelProps) => {
	return (
		<section class={props.class ? `ui-panel ${props.class}` : "ui-panel"}>
			{props.children}
		</section>
	);
};

Panel.Header = (props: PanelProps) => {
	return (
		<div
			class={props.class ? `ui-panel__head ${props.class}` : "ui-panel__head"}
		>
			{props.children}
		</div>
	);
};

Panel.Body = (props: PanelProps) => {
	return (
		<div
			class={props.class ? `ui-panel__body ${props.class}` : "ui-panel__body"}
		>
			{props.children}
		</div>
	);
};

Panel.Section = (props: PanelProps) => {
	return (
		<section class={props.class ? `ui-section ${props.class}` : "ui-section"}>
			{props.children}
		</section>
	);
};

Panel.SectionHeader = (props: PanelProps) => {
	return (
		<div
			class={
				props.class ? `ui-section__head ${props.class}` : "ui-section__head"
			}
		>
			{props.children}
		</div>
	);
};

Panel.Specs = (props: PanelProps) => {
	return (
		<dl class={props.class ? `spec-grid ${props.class}` : "spec-grid"}>
			{props.children}
		</dl>
	);
};

interface SpecRowProps {
	label: string;
	value: JSX.Element;
}

Panel.SpecRow = (props: SpecRowProps) => {
	return (
		<>
			<dt>{props.label}</dt>
			<dd>{props.value}</dd>
		</>
	);
};
