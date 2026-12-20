import { createEffect, createSignal, onCleanup, onMount } from "solid-js";
import { Control, type SegmentedOption } from "./control";

export type ThemeName = "observatory" | "phosphor" | "atelier";
export type ColorMode = "light" | "dim" | "dark";
export type ContrastMode = "standard" | "high";

const THEME_OPTIONS: readonly SegmentedOption<ThemeName>[] = [
	{ value: "observatory", label: "Observatory" },
	{ value: "phosphor", label: "Phosphor" },
	{ value: "atelier", label: "Atelier" },
];

const MODE_OPTIONS: readonly SegmentedOption<ColorMode>[] = [
	{ value: "light", label: "Light" },
	{ value: "dim", label: "Dim" },
	{ value: "dark", label: "Dark" },
];

const [theme, setThemeSignal] = createSignal<ThemeName>("observatory");
const [mode, setModeSignal] = createSignal<ColorMode>("dark");
const [contrast, setContrastSignal] = createSignal<ContrastMode>("standard");

function applyDomTheme(t: ThemeName, m: ColorMode, c: ContrastMode) {
	if (typeof document === "undefined") return;
	const root = document.documentElement;
	root.dataset.theme = t;
	root.dataset.mode = m;
	root.dataset.contrast = c;

	const meta = document.querySelector<HTMLMetaElement>(
		'meta[name="color-scheme"]',
	);
	if (meta) {
		meta.content = m === "light" ? "light" : "dark";
	}
}

function persist(key: string, val: string) {
	try {
		localStorage.setItem(key, val);
	} catch {
		// Ignore storage access errors in restricted environments
	}
}

export function useTheme() {
	const setTheme = (next: ThemeName) => {
		setThemeSignal(next);
		persist("obs-theme", next);
	};

	const setMode = (next: ColorMode) => {
		setModeSignal(next);
		persist("obs-mode", next);
	};

	const toggleContrast = () => {
		const next: ContrastMode = contrast() === "high" ? "standard" : "high";
		setContrastSignal(next);
		persist("obs-contrast", next);
	};

	return { theme, mode, contrast, setTheme, setMode, toggleContrast };
}

export const Theme = () => null;

Theme.Switcher = () => {
	const {
		theme: activeTheme,
		mode: activeMode,
		contrast: activeContrast,
		setTheme,
		setMode,
		toggleContrast,
	} = useTheme();

	onMount(() => {
		try {
			const savedTheme = localStorage.getItem("obs-theme") as ThemeName | null;
			const savedMode = localStorage.getItem("obs-mode") as ColorMode | null;
			const savedContrast = localStorage.getItem(
				"obs-contrast",
			) as ContrastMode | null;

			if (
				savedTheme === "observatory" ||
				savedTheme === "phosphor" ||
				savedTheme === "atelier"
			) {
				setThemeSignal(savedTheme);
			}
			if (
				savedMode === "light" ||
				savedMode === "dim" ||
				savedMode === "dark"
			) {
				setModeSignal(savedMode);
			} else if (window.matchMedia("(prefers-color-scheme: light)").matches) {
				setModeSignal("light");
			}
			if (savedContrast === "standard" || savedContrast === "high") {
				setContrastSignal(savedContrast);
			} else if (window.matchMedia("(prefers-contrast: more)").matches) {
				setContrastSignal("high");
			}
		} catch {
			// Ignore storage errors
		}

		const onStorage = (e: StorageEvent) => {
			if (e.key === "obs-theme" && e.newValue) {
				setThemeSignal(e.newValue as ThemeName);
			}
			if (e.key === "obs-mode" && e.newValue) {
				setModeSignal(e.newValue as ColorMode);
			}
			if (e.key === "obs-contrast" && e.newValue) {
				setContrastSignal(e.newValue as ContrastMode);
			}
		};

		window.addEventListener("storage", onStorage);
		onCleanup(() => window.removeEventListener("storage", onStorage));
	});

	createEffect(() => {
		applyDomTheme(activeTheme(), activeMode(), activeContrast());
	});

	return (
		<div
			class="os-header-group"
			role="toolbar"
			aria-label="Appearance controls"
		>
			<Control.Segmented
				aria-label="Visual theme"
				options={THEME_OPTIONS}
				value={activeTheme()}
				onChange={setTheme}
			/>
			<Control.Segmented
				aria-label="Color mode"
				options={MODE_OPTIONS}
				value={activeMode()}
				onChange={setMode}
			/>
			<Control.Button
				pressed={activeContrast() === "high"}
				onClick={toggleContrast}
				title="Toggle High Contrast mode"
				aria-label="Toggle high contrast"
			>
				HC
			</Control.Button>
		</div>
	);
};
