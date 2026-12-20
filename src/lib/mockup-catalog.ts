import {
	applyState,
	type BuiltModel,
	type BuiltPort,
	buildModel,
	disposeModel,
	highlightPort,
	type ModelPalette,
	runEffect,
	sendPacket,
	setRenderHook,
	swapIn,
	turnTo,
} from "../../mockup/components.js";
import { config } from "../../mockup/config.js";
import {
	categories,
	components,
	type LevelKey,
	levels,
	type MockupComponent,
	type MockupPortDef,
	protocols,
} from "../../mockup/data.js";

const categoryById = new Map(categories.map((c) => [c.id, c]));
const componentById = new Map(components.map((c) => [c.id, c]));

const COMPONENT_ALIASES: Record<string, string> = {
	"event-bus": "stream-processor",
	kafka: "event-stream",
	postgres: "relational-db",
	postgresql: "relational-db",
	"redis-cache": "cache",
	redis: "cache",
	prometheus: "metrics-store",
	"data-transform": "stream-processor",
	"http-source": "api-gateway",
	"data-store": "vector-db",
};

/**
 * Resolves any component ID (including legacy or LLM-suggested aliases) to a
 * guaranteed-valid ID present in `mockup/data.js`. Never throws.
 */
export function resolveComponentId(id: string | undefined): string {
	if (id && componentById.has(id)) return id;
	const normalized = (id ?? "").trim().toLowerCase();
	if (normalized && componentById.has(normalized)) return normalized;
	const aliased = COMPONENT_ALIASES[normalized];
	if (aliased && componentById.has(aliased)) return aliased;
	return componentById.has("stream-processor")
		? "stream-processor"
		: components[0].id;
}

export function getComponent(id: string): MockupComponent {
	const resolved = resolveComponentId(id);
	return componentById.get(resolved) ?? components[0];
}

export function getCategoryName(catId: string): string {
	return categoryById.get(catId)?.name ?? catId;
}

export function paletteOf(catId: string): ModelPalette {
	const cat = categoryById.get(catId) ?? categories[0];
	const fam = config.palette.families[cat.family] ?? config.palette.families.ai;
	return {
		body: fam.body,
		deep: fam.deep,
		accent: fam.accents[cat.accent] ?? fam.accents[0],
	};
}

export function sharedProtocols(
	outPort: MockupPortDef,
	inPort: MockupPortDef,
): string[] {
	return outPort.via.filter((p) => inPort.via.includes(p));
}

export {
	applyState,
	buildModel,
	categories,
	components,
	config,
	disposeModel,
	highlightPort,
	levels,
	protocols,
	runEffect,
	sendPacket,
	setRenderHook,
	swapIn,
	turnTo,
};
export type { BuiltModel, BuiltPort, LevelKey, MockupComponent, ModelPalette };
