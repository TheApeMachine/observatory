import type {
	BlueprintPatternExtension,
	HudWidgetExtension,
	ObservatoryPlugin,
	SceneExtensionContext,
	SceneExtensionHandle,
} from "./types";

interface MountedLayer {
	id: string;
	name: string;
	handle: SceneExtensionHandle;
	disabled: boolean;
}

export interface PluginRegistryOptions {
	onError?: (
		pluginId: string,
		phase: "mount" | "tick" | "dispose",
		err: unknown,
	) => void;
}

// Vite statically transforms `import.meta.glob(...)` into an eager module map at
// dev/build time. Wrap in try/catch (not `typeof import.meta.glob === "function"`,
// which Vite does NOT transform and evaluates to false at runtime!) so direct
// Node test imports outside Vite still succeed cleanly.
let pluginModules: Record<
	string,
	{ default?: ObservatoryPlugin; plugin?: ObservatoryPlugin }
> = {};
try {
	pluginModules = import.meta.glob<{
		default?: ObservatoryPlugin;
		plugin?: ObservatoryPlugin;
	}>(["./plugins/*.ts", "!./plugins/*.example.ts"], { eager: true });
} catch {
	pluginModules = {};
}

export function discoverPlugins(): ObservatoryPlugin[] {
	const out: ObservatoryPlugin[] = [];
	for (const [path, mod] of Object.entries(pluginModules)) {
		if (path.endsWith(".example.ts")) continue;
		const p = mod?.default ?? mod?.plugin;
		if (p && typeof p.id === "string" && p.id.trim()) {
			out.push(p);
		}
	}
	return out;
}

/**
 * Crash-isolated runtime container for `sceneLayer` plugins.
 * Any exception in `mount`, `tick`, or `dispose` auto-disables ONLY the
 * offending plugin so the 60fps Three.js loop never crashes.
 */
export function createExtensionRuntime(
	plugins: ObservatoryPlugin[] = discoverPlugins(),
	opts?: PluginRegistryOptions,
) {
	const mounted: MountedLayer[] = [];
	const disabledIds = new Set<string>();

	const report = (
		id: string,
		phase: "mount" | "tick" | "dispose",
		err: unknown,
	) => {
		disabledIds.add(id);
		if (opts?.onError) {
			opts.onError(id, phase, err);
		} else if (typeof console !== "undefined") {
			console.warn(
				`[Observatory Plugin:${id}] ${phase} failed (disabled):`,
				err,
			);
		}
	};

	return {
		get plugins(): ObservatoryPlugin[] {
			return plugins;
		},
		get disabled(): string[] {
			return [...disabledIds];
		},
		get blueprintPatterns(): BlueprintPatternExtension[] {
			return plugins
				.map((p) => p.blueprintPattern)
				.filter((b): b is BlueprintPatternExtension => Boolean(b));
		},
		get hudWidgets(): HudWidgetExtension[] {
			return plugins
				.filter((p) => !disabledIds.has(p.id))
				.map((p) => p.hudWidget)
				.filter((w): w is HudWidgetExtension => Boolean(w));
		},
		mountAll(ctx: SceneExtensionContext): number {
			let okCount = 0;
			for (const p of plugins) {
				if (!p.sceneLayer || disabledIds.has(p.id)) continue;
				try {
					const handle = p.sceneLayer.mount(ctx);
					mounted.push({
						id: p.id,
						name: p.sceneLayer.name,
						handle,
						disabled: false,
					});
					okCount++;
				} catch (err) {
					report(p.id, "mount", err);
				}
			}
			return okCount;
		},
		tickAll(
			time: number,
			dt: number,
			state: Record<string, unknown> = {},
		): void {
			for (const layer of mounted) {
				if (layer.disabled || !layer.handle.tick) continue;
				try {
					layer.handle.tick(time, dt, state);
				} catch (err) {
					layer.disabled = true;
					report(layer.id, "tick", err);
					try {
						layer.handle.dispose();
					} catch {
						// ignore secondary cleanup error
					}
				}
			}
		},
		disposeAll(): void {
			for (const layer of mounted) {
				try {
					layer.handle.dispose();
				} catch (err) {
					report(layer.id, "dispose", err);
				}
			}
			mounted.length = 0;
		},
	};
}
