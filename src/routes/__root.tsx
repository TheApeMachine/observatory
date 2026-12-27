import {
	createRootRouteWithContext,
	HeadContent,
	Link,
	Outlet,
	Scripts,
} from "@tanstack/solid-router";
import { TanStackRouterDevtools } from "@tanstack/solid-router-devtools";
import { createSignal, onMount, Show, Suspense } from "solid-js";
import { HydrationScript } from "solid-js/web";

import styleCss from "../styles/default/style.css?url";

const FOUC_SCRIPT = `(function(){try{var d=document.documentElement,t=localStorage.getItem("obs-theme"),m=localStorage.getItem("obs-mode"),c=localStorage.getItem("obs-contrast");if(t)d.dataset.theme=t;if(m){d.dataset.mode=m;var meta=document.querySelector('meta[name="color-scheme"]');if(meta)meta.content=m==="light"?"light":"dark";}if(c)d.dataset.contrast=c;}catch(e){}})();`;

const FAVICON_DATA_URI =
	"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23131720'/%3E%3Ccircle cx='16' cy='16' r='9' fill='none' stroke='%2338BDF8' stroke-width='2.5'/%3E%3Ccircle cx='16' cy='16' r='3.5' fill='%23FF7A45'/%3E%3C/svg%3E";

function NotFoundComponent() {
	return (
		<main
			style={{
				"min-height": "100vh",
				display: "grid",
				"place-items": "center",
				background: "var(--bg)",
				color: "var(--ink)",
				"font-family": "var(--font-sans)",
			}}
		>
			<div style={{ "text-align": "center", padding: "24px" }}>
				<h1 style={{ margin: "0 0 8px", "font-size": "20px" }}>
					Route Not Found
				</h1>
				<p style={{ margin: "0 0 16px", color: "var(--ink-2)" }}>
					Return to the Observatory 3D Spatial OS canvas.
				</p>
				<Link to="/" style={{ color: "var(--accent)" }}>
					← Back to Observatory
				</Link>
			</div>
		</main>
	);
}

export const Route = createRootRouteWithContext()({
	head: () => ({
		meta: [
			{ charSet: "utf-8" },
			{
				name: "viewport",
				content: "width=device-width, initial-scale=1, viewport-fit=cover",
			},
			{ name: "color-scheme", content: "light dark" },
			{ title: "Observatory — Agentic OS" },
		],
		links: [
			{ rel: "icon", type: "image/svg+xml", href: FAVICON_DATA_URI },
			{ rel: "stylesheet", href: styleCss },
		],
	}),
	notFoundComponent: NotFoundComponent,
	shellComponent: RootComponent,
});

function RootComponent() {
	const [showDevtools, setShowDevtools] = createSignal(false);
	onMount(() => {
		try {
			const sp = new URLSearchParams(window.location.search);
			if (
				sp.get("devtools") === "1" ||
				localStorage.getItem("obs-devtools") === "1"
			) {
				setShowDevtools(true);
			}
		} catch {
			// ignore
		}
	});
	return (
		<html lang="en">
			<head>
				<HydrationScript />
				<HeadContent />
				<script innerHTML={FOUC_SCRIPT} />
			</head>
			<body>
				<Suspense>
					<Outlet />
					<Show when={showDevtools()}>
						<TanStackRouterDevtools />
					</Show>
				</Suspense>
				<Scripts />
			</body>
		</html>
	);
}
