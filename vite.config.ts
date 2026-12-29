import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/solid-start/plugin/vite";
import { nitro } from "nitro/vite";
import { defineConfig, type Plugin } from "vite";
import solidPlugin from "vite-plugin-solid";

const AGENT_CONFIG_SHIM = new URL(
	"./src/lib/agent-config-shim.ts",
	import.meta.url,
).pathname;

const NO_DAILY_SHIM = new URL(
	"./src/services/voice-no-daily.ts",
	import.meta.url,
).pathname;

function shimCatalogAgentConfig(): Plugin {
	return {
		name: "shim-catalog-agent-config",
		enforce: "pre",
		resolveId(source, importer) {
			if (
				importer?.includes("/catalog/agent/") &&
				(source === "./config.js" || source.endsWith("/catalog/agent/config.js"))
			) {
				return AGENT_CONFIG_SHIM;
			}
			if (source.endsWith("/catalog/agent/config.js")) {
				return AGENT_CONFIG_SHIM;
			}
			return null;
		},
	};
}

export default defineConfig({
	resolve: {
		tsconfigPaths: true,
		alias: {
			"@daily-co/daily-js": NO_DAILY_SHIM,
		},
	},
	server: {
		watch: {
			ignored: ["**/voice-sidecar/.venv/**", "**/glasses/**"],
		},
	},
	plugins: [
		shimCatalogAgentConfig(),
		devtools(),
		nitro(),
		tanstackStart(),
		solidPlugin({ ssr: true }),
	],
});
