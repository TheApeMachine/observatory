/**
 * Precision 1.5px-stroke monochrome vector FUI telemetry glyphs.
 * Replaces raw OS emojis across the Observatory header, comms dock, and HUD
 * so every indicator matches the Dieter Rams / Oblivion / Andor aesthetic.
 */
import type { JSX } from "solid-js";

interface GlyphProps {
	size?: number;
	class?: string;
}

const base = (size = 14): JSX.SvgSVGAttributes<SVGSVGElement> => ({
	width: size,
	height: size,
	viewBox: "0 0 16 16",
	fill: "none",
	stroke: "currentColor",
	"stroke-width": "1.5",
	"stroke-linecap": "round",
	"stroke-linejoin": "round",
	"aria-hidden": "true",
});

export function GlyphEye(props: GlyphProps) {
	return (
		<svg {...base(props.size)} aria-hidden="true" class={props.class}>
			<path d="M1.5 8s2.6-4.2 6.5-4.2S14.5 8 14.5 8s-2.6 4.2-6.5 4.2S1.5 8 1.5 8Z" />
			<circle cx="8" cy="8" r="2" />
		</svg>
	);
}

export function GlyphScreen(props: GlyphProps) {
	return (
		<svg {...base(props.size)} aria-hidden="true" class={props.class}>
			<rect x="2" y="2.5" width="12" height="8.5" rx="1.5" />
			<path d="M5.5 13.5h5M8 11v2.5" />
		</svg>
	);
}

export function GlyphHand(props: GlyphProps) {
	return (
		<svg {...base(props.size)} aria-hidden="true" class={props.class}>
			<path d="M4.5 8.5V4.2a.8.8 0 0 1 1.6 0v3.3m0-4.3a.8.8 0 0 1 1.6 0v4.3m0-3.8a.8.8 0 0 1 1.6 0v3.8m0-2.5a.8.8 0 0 1 1.6 0v4.3a4.2 4.2 0 0 1-4.2 4.2H6.5a3.5 3.5 0 0 1-3.1-1.9L2.2 9.4a.8.8 0 0 1 1.3-.9l1 1Z" />
		</svg>
	);
}

export function GlyphMic(props: GlyphProps) {
	return (
		<svg {...base(props.size)} aria-hidden="true" class={props.class}>
			<rect x="5.5" y="1.8" width="5" height="7.6" rx="2.5" />
			<path d="M3.2 7.5a4.8 4.8 0 0 0 9.6 0M8 12.3v2.2M5.5 14.5h5" />
		</svg>
	);
}

export function GlyphGlasses(props: GlyphProps) {
	return (
		<svg {...base(props.size)} aria-hidden="true" class={props.class}>
			<rect x="1.5" y="5.5" width="5" height="4.5" rx="1.4" />
			<rect x="9.5" y="5.5" width="5" height="4.5" rx="1.4" />
			<path d="M6.5 7.5h3" />
		</svg>
	);
}

export function GlyphWave(props: GlyphProps) {
	return (
		<svg {...base(props.size)} aria-hidden="true" class={props.class}>
			<path d="M2 8v0m2.5-2.5v5M7 3.5v9m2.5-7v5M12 6v4m2-2v0" />
		</svg>
	);
}

export function GlyphStar(props: GlyphProps) {
	return (
		<svg {...base(props.size)} aria-hidden="true" class={props.class}>
			<path d="M8 1.8 9.6 6.4 14.2 8 9.6 9.6 8 14.2 6.4 9.6 1.8 8 6.4 6.4 8 1.8Z" />
		</svg>
	);
}

export function GlyphGlobe(props: GlyphProps) {
	return (
		<svg {...base(props.size)} aria-hidden="true" class={props.class}>
			<circle cx="8" cy="8" r="6" />
			<ellipse cx="8" cy="8" rx="2.8" ry="6" />
			<path d="M2.4 8h11.2" />
		</svg>
	);
}
