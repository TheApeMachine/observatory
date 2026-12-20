import type { JSX } from "solid-js";

interface PageProps {
	children?: JSX.Element;
	class?: string;
}

export const Page = (props: PageProps) => {
	return (
		<div class={props.class ? `os-shell ${props.class}` : "os-shell"}>
			{props.children}
		</div>
	);
};

interface RegionProps {
	children?: JSX.Element;
	class?: string;
	"aria-label"?: string;
}

Page.Header = (props: RegionProps) => {
	return <header class={props.class}>{props.children}</header>;
};

Page.Nav = (props: RegionProps) => {
	return (
		<nav class={props.class} aria-label={props["aria-label"]}>
			{props.children}
		</nav>
	);
};

Page.Main = (props: RegionProps) => {
	return (
		<main class={props.class} aria-label={props["aria-label"]}>
			{props.children}
		</main>
	);
};

Page.Aside = (props: RegionProps) => {
	return (
		<aside class={props.class} aria-label={props["aria-label"]}>
			{props.children}
		</aside>
	);
};

Page.Footer = (props: RegionProps) => {
	return <footer class={props.class}>{props.children}</footer>;
};
