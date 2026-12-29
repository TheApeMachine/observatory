/**
 * OpenAI Responses / Function-Calling tool schemas for Observatory OS agents.
 * Extracted from runtime-bridge.ts to keep server modules small and Forge-friendly.
 */
import type { AgentTurnRequest, ResponsesFunctionTool } from "./runtime-bridge";

export function buildResponsesToolSet(
	req: AgentTurnRequest,
	mcpLookup: Map<
		string,
		{ serverUrl: string; serverLabel: string; toolName: string }
	>,
): ResponsesFunctionTool[] {
	const tools: ResponsesFunctionTool[] = [
		{
			type: "function",
			name: "os_inspect_graph",
			description:
				"Inspect the live Observatory 3D board topology: returns all active nodes (IDs, grid coordinates, models, statuses), current dynamic control-plane span and free cells (auto-expands as nodes reach edges — no limit), and routed 3D cables.",
			parameters: {
				type: "object",
				properties: {},
				additionalProperties: false,
			},
		},
		{
			type: "function",
			name: "os_export_blueprint",
			description:
				"Export the current pipeline subgraph (or a subgraph seeded from nodeIds) as a portable observatory-blueprint JSON object so you can inspect, summarize, or save it with os_remember.",
			parameters: {
				type: "object",
				properties: {
					name: {
						type: "string",
						description: "Human-readable name for the exported blueprint",
					},
					nodeIds: {
						type: "array",
						items: { type: "string" },
						description:
							"Optional seed node IDs; omits to export all pipeline nodes on the board",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_list_node_catalog",
			description:
				"List valid Observatory 3D node kinds (special OS nodes, 3D robot agent presets, and system infrastructure components) so you can spawn exact valid nodes.",
			parameters: {
				type: "object",
				properties: {
					query: {
						type: "string",
						description:
							"Optional filter keyword (e.g. 'globe', 'agent', 'mcp', 'alert', 'stream')",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_inspect_node_output",
			description:
				"Inspect the live runtime output, HTTP status, record count, upstream sample field paths, sample transformed records, config summary, wiring, and any active error/warning on any HTTP Poller, Data Wrangler, AI Wrangler, Condition Router, Dataset Store, Schedule Trigger, 3D Holo Display, Audio / Voice Sink, or HTTP Webhook Sink node.",
			parameters: {
				type: "object",
				properties: {
					nodeId: {
						type: "string",
						description:
							"Optional specific node ID to inspect (omit to list all pipeline nodes)",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_get_diagnostics",
			description:
				"Inspect the Observatory OS Kernel Health & Diagnostics Report: returns all active pipeline errors, topology/wiring warnings, recent runtime exceptions, prior self-heal attempts, and actionable repair hints so you can systematically diagnose and fix broken nodes.",
			parameters: {
				type: "object",
				properties: {
					nodeId: {
						type: "string",
						description:
							"Optional node ID to filter diagnostics for a specific node",
					},
					includeResolved: {
						type: "boolean",
						description:
							"Include recently auto-healed/resolved incidents for context",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_test_transform",
			description:
				"Dry-run debugger sandbox for Data Wrangler (data-transform) rules! Tests a candidate extractPath, filterExpr, fieldMapJson, and/or pure JS transformCode against a live URL (or an existing node's wired upstream http-source URL, or sampleJson) BEFORE updating the live 3D board. Returns exact outputCount, geoReadyCount, sampleRecords, upstreamSampleKeys, or exact syntax/runtime error & repair hint.",
			parameters: {
				type: "object",
				properties: {
					nodeId: {
						type: "string",
						description:
							"Optional data-transform or http-source node ID whose live/upstream URL should be fetched and tested",
					},
					url: {
						type: "string",
						description:
							"Optional direct http(s):// JSON, GeoJSON, or RSS/Atom URL to fetch and test against",
					},
					sampleJson: {
						type: "string",
						description:
							"Optional raw JSON string payload to test locally without fetching a URL",
					},
					parseAs: {
						type: "string",
						enum: ["auto", "json", "rss", "text"],
					},
					extractPath: {
						type: "string",
						description:
							"Dot-path to the items array (e.g. 'features', 'items', 'hits')",
					},
					filterExpr: {
						type: "string",
						description:
							"Optional filter expression (e.g. 'properties.mag>=4')",
					},
					fieldMapJson: {
						type: "string",
						description:
							"JSON object mapping canonical fields (title, summary, source, category, url, lat, lng, region) to dot-paths",
					},
					transformCode: {
						type: "string",
						description:
							"Optional pure JS expression/body receiving (items, raw) using .map/.filter/.slice (no while/do loops)",
					},
					matchExpr: {
						type: "string",
						description:
							"Optional condition-router branch rule to dry-run against transformed output (returns matchedCount/elseCount samples)",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_get_live_telemetry",
			description:
				"Read real-time geospatial entities (aircraft, ships, sensors) and active tactical alerts currently streaming through the Observatory 3D Globe.",
			parameters: {
				type: "object",
				properties: {
					category: {
						type: "string",
						description: "Optional filter such as 'aircraft' or 'vessel'",
					},
					limit: {
						type: "number",
						description: "Max entities to return (default 15)",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_emit_alert",
			description:
				"Project a live tactical/geospatial alert onto the 3D World Globe and Alert Manager.",
			parameters: {
				type: "object",
				properties: {
					title: { type: "string", description: "Short alert headline" },
					detail: {
						type: "string",
						description: "Concise tactical explanation",
					},
					severity: {
						type: "string",
						enum: ["info", "warn", "crit"],
					},
					lat: { type: "number", description: "Latitude (-90 to 90)" },
					lng: { type: "number", description: "Longitude (-180 to 180)" },
					entityId: {
						type: "string",
						description: "Optional associated entity ID",
					},
				},
				required: ["title", "detail", "severity", "lat", "lng"],
			},
		},
		{
			type: "function",
			name: "os_publish_intel",
			description:
				"Publish a synthesized real-world news brief, research finding, or situational intelligence card into the Observatory OS Live Intel Feed (and optionally geolocate it on the 3D World Globe).",
			parameters: {
				type: "object",
				properties: {
					title: {
						type: "string",
						description: "Concise intelligence headline",
					},
					summary: {
						type: "string",
						description: "1-2 sentence distilled insight",
					},
					source: {
						type: "string",
						description:
							"Origin feed or domain (e.g. 'BBC World', 'Hacker News', 'USGS')",
					},
					category: {
						type: "string",
						enum: [
							"news",
							"tech",
							"science",
							"seismic",
							"geo",
							"weather",
							"markets",
							"research",
						],
					},
					url: { type: "string", description: "Optional source link" },
					lat: { type: "number", description: "Optional latitude (-90 to 90)" },
					lng: {
						type: "number",
						description: "Optional longitude (-180 to 180)",
					},
					regionLabel: {
						type: "string",
						description: "Optional place name (e.g. 'Tokyo Bay')",
					},
				},
				required: ["title", "summary", "source", "category"],
			},
		},
		{
			type: "function",
			name: "os_schedule_task",
			description:
				"Enqueue a follow-up goal or investigation task into the Observatory OS Priority Task Scheduler (for yourself or another robot agent on the 3D board).",
			parameters: {
				type: "object",
				properties: {
					title: { type: "string", description: "Short task title" },
					goal: {
						type: "string",
						description: "Clear directive for the assigned agent to execute",
					},
					priority: {
						type: "string",
						enum: ["high", "normal", "background"],
					},
					assignedAgentId: {
						type: "string",
						description: "Optional target agent node ID on the board",
					},
					recurring: {
						type: "boolean",
						description:
							"Set true if the OS should periodically re-run this watch",
					},
				},
				required: ["title", "goal"],
			},
		},
		{
			type: "function",
			name: "os_delegate_task",
			description:
				"Directly delegate a sub-mission to a peer robot agent already on the 3D board (e.g., Warden for policy/security, Vesper for recon/anomalies, Pathfinder for research). Fires a visible golden delegation arc in 3D and queues the mission on that robot.",
			parameters: {
				type: "object",
				properties: {
					targetAgentId: {
						type: "string",
						description: "Node ID of the peer robot agent on the 3D board",
					},
					title: { type: "string", description: "Short mission title" },
					goal: {
						type: "string",
						description: "Detailed directive for the peer agent",
					},
				},
				required: ["targetAgentId", "title", "goal"],
			},
		},
		{
			type: "function",
			name: "os_remember",
			description:
				"Persist a key fact, operator preference, or ongoing watch finding into Observatory OS Long-Term Memory (survives reloads and is available to all agents).",
			parameters: {
				type: "object",
				properties: {
					key: {
						type: "string",
						description:
							"Short topic key (e.g. 'home_region', 'preferred_feeds')",
					},
					value: {
						type: "string",
						description: "Fact or preference to remember",
					},
					category: {
						type: "string",
						enum: ["fact", "preference", "watch", "finding"],
					},
				},
				required: ["key", "value"],
			},
		},
		{
			type: "function",
			name: "os_recall",
			description:
				"Search Observatory OS Long-Term Memory for previously stored facts, operator preferences, or findings.",
			parameters: {
				type: "object",
				properties: {
					query: { type: "string", description: "Optional search keyword" },
				},
			},
		},
		{
			type: "function",
			name: "os_list_forecasts",
			description:
				"Inspect all active and resolved falsifiable ForecastHypotheses, rolling Brier Score / Brier Skill Score vs base rates, due deadlines, and missing-signal blind spots.",
			parameters: {
				type: "object",
				properties: {
					status: {
						type: "string",
						enum: ["all", "active", "resolved", "due"],
						description: "Filter hypotheses by status (default: all)",
					},
				},
			},
		},
		{
			type: "function",
			name: "os_upsert_forecast",
			description:
				"Create a new falsifiable ForecastHypothesis or conservatively update an existing one's probability, Warden counter-case, falsification trigger, missing signals (hollow unknown pedestals), or prediction-market benchmark.",
			parameters: {
				type: "object",
				properties: {
					id: {
						type: "string",
						description: "Existing forecast ID to update, or omit to create new",
					},
					question: {
						type: "string",
						description:
							"Concrete, falsifiable binary/threshold question with scope & timeframe",
					},
					horizon: {
						type: "string",
						enum: ["24-72h", "1-2w", "30d"],
					},
					baseRate: {
						type: "number",
						description: "Explicit prior base rate in [0.01, 0.99]",
					},
					probability: {
						type: "number",
						description:
							"Proposed probability in [0.01, 0.99] (conservative log-odds step caps apply on updates)",
					},
					resolvesInHours: {
						type: "number",
						description: "Hours from now until resolution deadline (e.g. 48, 168, 720)",
					},
					resolvesAtIso: {
						type: "string",
						description: "Optional ISO-8601 resolution timestamp",
					},
					resolutionUrl: {
						type: "string",
						description: "Public URL/API used to objectively verify outcome (0 or 1)",
					},
					resolutionRule: {
						type: "string",
						description: "Objective rule determining outcome=1 vs outcome=0",
					},
					falsificationTrigger: {
						type: "string",
						description:
							"Observable signal in next 24-72h that would drop probability below 15%",
					},
					wardenCounterCase: {
						type: "string",
						description:
							"Warden's adversarial red-team critique (base-rate anchor + independence audit)",
					},
					missingSignals: {
						type: "array",
						items: { type: "string" },
						description:
							"Corroborating or disconfirming signals not yet wired (rendered as hollow unknown pedestals)",
					},
					reason: {
						type: "string",
						description: "Concise explanation for creating or shifting probability",
					},
					marketSource: {
						type: "string",
						enum: ["polymarket", "metaculus", "manifold", "other"],
					},
					marketId: { type: "string" },
					marketUrl: { type: "string" },
					marketP: {
						type: "number",
						description: "Public prediction-market probability snapshot (0.01..0.99)",
					},
					regionLabel: { type: "string" },
					regionLat: { type: "number" },
					regionLng: { type: "number" },
					blindEstimateP: {
						type: "number",
						description:
							"Independent blind probability estimate (0.01..0.99) from this agent for Spatial Council pooling",
					},
					agentRationale: {
						type: "string",
						description: "Brief rationale for this agent's blind estimate",
					},
					pilotEstimateP: {
						type: "number",
						description: "Human pilot's gut probability (0.01..0.99) for the Pilot Duel leaderboard",
					},
					indicators: {
						type: "array",
						description:
							"Pre-registered deterministic sensor tripwires bound to live 3D pipeline nodes",
						items: {
							type: "object",
							properties: {
								id: { type: "string" },
								sourceNodeId: { type: "string" },
								matchExpr: { type: "string" },
								logOddsShift: { type: "number" },
								label: { type: "string" },
							},
						},
					},
					resolutionSpec: {
						type: "object",
						description:
							"Optional deterministic auto-resolution oracle bound to a live pipeline node",
						properties: {
							sourceNodeId: { type: "string" },
							matchExpr: { type: "string" },
							invert: { type: "boolean" },
						},
					},
					linkedForecasts: {
						type: "array",
						description: "Cross-hypothesis causal web links",
						items: {
							type: "object",
							properties: {
								targetId: { type: "string" },
								direction: { type: "string", enum: ["amplifies", "inhibits"] },
								strength: { type: "number" },
							},
						},
					},
				},
			},
		},
		{
			type: "function",
			name: "os_queue_sensor_roadmap",
			description:
				"Queue a high-priority Tier 2 MCP sensor spec into .observatory-evolution/roadmap.json so Overnight Dream Mode / Forge builds and hot-mounts a real MCP tool for a blind spot that cannot be parsed cleanly with generic http-source + data-transform.",
			parameters: {
				type: "object",
				properties: {
					title: { type: "string" },
					signal: { type: "string" },
					forecastId: { type: "string" },
					sourceUrl: { type: "string" },
					spec: { type: "string" },
				},
				required: ["title", "signal", "spec"],
			},
		},
		{
			type: "function",
			name: "os_log_forecast_evidence",
			description:
				"Attach a supporting or contradicting signal to an active ForecastHypothesis. Syndicated copies sharing the same sourceClusterId count as 1 independent source.",
			parameters: {
				type: "object",
				properties: {
					forecastId: { type: "string" },
					summary: { type: "string" },
					direction: { type: "string", enum: ["supporting", "contradicting"] },
					domain: {
						type: "string",
						enum: [
							"geophysical",
							"space",
							"weather",
							"logistics",
							"cyber",
							"science",
							"economic",
							"regulatory",
							"geopolitical",
							"market",
							"osint",
						],
					},
					sourceName: { type: "string" },
					sourceUrl: { type: "string" },
					sourceClusterId: {
						type: "string",
						description:
							"Normalized cluster key so syndicated copies of the same wire report count once",
					},
					sourceNodeId: { type: "string" },
					proposedProbability: {
						type: "number",
						description:
							"Optional updated probability after logging this evidence (conservative log-odds cap applied)",
					},
					reason: { type: "string" },
				},
				required: ["forecastId", "summary", "direction", "domain", "sourceName"],
			},
		},
		{
			type: "function",
			name: "os_resolve_forecast",
			description:
				"Resolve a ForecastHypothesis once its deadline passes or outcome is objectively verified. Computes Brier Score = (p - outcome)^2 and promotes a Calibration Star post-mortem into Memory Sky.",
			parameters: {
				type: "object",
				properties: {
					forecastId: { type: "string" },
					outcome: {
						type: "number",
						enum: [0, 1],
						description: "Objective binary outcome: 1 if event occurred, 0 otherwise",
					},
					postMortem: {
						type: "string",
						description:
							"Brief calibration lesson (e.g., over-weighted single-source rumor; base rate held)",
					},
				},
				required: ["forecastId", "outcome", "postMortem"],
			},
		},
	];

	if (req.allowGraphTools) {
		tools.push(
			{
				type: "function",
				name: "os_list_blueprints",
				description:
					"List reusable generic workflow blueprint patterns (e.g. 'http-to-display', 'http-to-store-display', 'http-ai-display', 'cron-poll-branch-notify') that can be stamped onto the 3D board in a single call.",
				parameters: {
					type: "object",
					properties: {},
					additionalProperties: false,
				},
			},
			{
				type: "function",
				name: "os_apply_blueprint",
				description:
					"Stamp an entire wired multi-node workflow blueprint onto the 3D board in one atomic call. Pass either a built-in patternId ('http-to-display', 'http-to-store-display', 'http-ai-display', 'cron-poll-branch-notify') OR a custom blueprintJson string/object from os_export_blueprint / os_recall.",
				parameters: {
					type: "object",
					properties: {
						patternId: {
							type: "string",
							enum: [
								"http-to-display",
								"http-to-store-display",
								"http-ai-display",
								"cron-poll-branch-notify",
							],
						},
						blueprintJson: {
							type: "string",
							description:
								"Optional custom observatory-blueprint JSON string (e.g. returned by os_export_blueprint or recalled from os_recall) to clone onto the board",
						},
						prefix: {
							type: "string",
							description: "Short slug prefix for generated node IDs (e.g. 'hn', 'quake')",
						},
						labelPrefix: {
							type: "string",
							description: "Human-readable prefix for node labels (e.g. 'HN', 'USGS')",
						},
						url: {
							type: "string",
							description: "Verified public http(s):// JSON/GeoJSON/RSS URL",
						},
						extractPath: { type: "string" },
						fieldMapJson: { type: "string" },
						matchExpr: { type: "string" },
						webhookUrl: { type: "string" },
						speakTemplate: { type: "string" },
						promptTemplate: {
							type: "string",
							description:
								"Instruction prompt for llm-transform node (used by 'http-ai-display')",
						},
						maxBatchItems: {
							type: "number",
							description: "Max items per AI transform batch (1-10)",
						},
						intervalSec: { type: "number" },
						reuseExistingDisplay: {
							type: "boolean",
							description:
								"Reuse an existing intel-reader-display on the board instead of spawning a duplicate",
						},
						connectToGlobe: {
							type: "boolean",
							description:
								"Also wire data-transform output 1 (Geo Points) to an existing world-globe node",
						},
					},
				},
			},
			{
				type: "function",
				name: "os_spawn_node",
				description:
					"Spawn a new 3D node onto the Observatory dynamically expanding build plate (no node or grid limit — the control plane grows automatically when edges are reached). Use generic composable pipeline primitives for ANY domain: 'cron-trigger' (explicit periodic pulse trigger), 'http-source' (polls any JSON/GeoJSON/RSS/Atom/text URL), 'data-transform' (wrangles/filters/maps raw API payloads via extractPath/fieldMapJson/filterExpr/transformCode), 'llm-transform' (AI Wrangler that pipes records through the connected LLM using promptTemplate to summarize/classify/score/geolocate), 'condition-router' (branches records to port 0 Matched vs port 1 Else via matchExpr), 'data-store' (deduplicates & accumulates records), 'intel-reader-display' (3D Holo Display screen), 'audio-output' (Audio / Voice Sink), 'http-sink' (outbound POST/PUT/PATCH webhook/action sink), 'world-globe' (3D Earth plotting any lat/lng records), 'local-llm-provider', 'local-agent-bridge', 'adsb-aviation-stream', 'ais-marine-stream', or 'os-architect'.",
				parameters: {
					type: "object",
					properties: {
						id: {
							type: "string",
							description:
								"Unique slug ID for the new node (e.g. 'hn-api-poller', 'company-wrangler', 'ai-classifier', 'severity-branch', 'holo-display', 'voice-announcer', 'slack-webhook', 'morning-cron')",
						},
						label: { type: "string", description: "Human-readable node label" },
						componentId: { type: "string", description: "System component ID" },
						specialKind: {
							type: "string",
							enum: [
								"cron-trigger",
								"http-source",
								"stream-source",
								"data-transform",
								"diff-watcher",
								"merge-join",
								"llm-transform",
								"condition-router",
								"approval-gate",
								"file-watcher",
								"data-store",
								"app-portal",
								"module-group",
								"intel-reader-display",
								"audio-output",
								"http-sink",
								"world-globe",
								"local-llm-provider",
								"adsb-aviation-stream",
								"ais-marine-stream",
								"local-agent-bridge",
								"os-architect",
								"coding-agent",
							],
						},
						streamProtocol: { type: "string", enum: ["sse", "websocket"] },
						diffKeyField: { type: "string" },
						diffThreshold: { type: "number" },
						diffEmitRemoved: { type: "boolean" },
						joinMode: { type: "string", enum: ["union", "inner-join", "geo-proximity-join"] },
						joinKeyField: { type: "string" },
						joinRadiusKm: { type: "number" },
						watchPath: { type: "string" },
						watchGlob: { type: "string" },
						approvalPrompt: { type: "string" },
						portalTitle: { type: "string" },
						portalHtml: { type: "string" },
						portalMode: { type: "string", enum: ["artifact", "dashboard"] },
						url: {
							type: "string",
							description:
								"For http-source: full public https:// JSON, GeoJSON, RSS/Atom, or text URL to poll live",
						},
						httpMethod: {
							type: "string",
							enum: ["GET", "POST"],
						},
						httpHeadersJson: {
							type: "string",
							description:
								"Optional JSON object of HTTP headers for http-source",
						},
						httpBodyJson: {
							type: "string",
							description: "Optional JSON string body for POST http-source",
						},
						parseAs: {
							type: "string",
							enum: ["auto", "json", "rss", "text"],
						},
						pollIntervalMs: {
							type: "number",
							description:
								"Polling cadence in milliseconds (min 15000, default 45000)",
						},
						extractPath: {
							type: "string",
							description:
								"For data-transform: dot-path to the array of items in upstream JSON (e.g. 'items', 'features', 'hits', 'data.children', 'results')",
						},
						fieldMapJson: {
							type: "string",
							description:
								'For data-transform: JSON string mapping output fields to dot-paths in each item, e.g. \'{"title":"name","summary":"description","url":"html_url","category":"repo","source":"GitHub","lat":"geo.lat","lng":"geo.lng"}\'',
						},
						filterExpr: {
							type: "string",
							description:
								"For data-transform: optional keyword or 'field=value' filter applied to items",
						},
						matchExpr: {
							type: "string",
							description:
								"For condition-router: expression routing matching records to output 0 (Matched) and non-matches to output 1 (Else), e.g. 'category=seismic' or 'summary=critical'",
						},
						transformCode: {
							type: "string",
							description:
								"For data-transform: optional pure JS expression/body receiving (items, raw) and returning an array of { title, summary, source, category, url, lat, lng, regionLabel } objects",
						},
						promptTemplate: {
							type: "string",
							description:
								"For llm-transform (AI Wrangler): instruction telling the LLM how to summarize, classify, score, or enrich incoming records (must return a JSON array of records)",
						},
						maxBatchItems: {
							type: "number",
							description:
								"For llm-transform: max records sent per LLM batch (1..10, default 5)",
						},
						dedupeKey: {
							type: "string",
							description:
								"For data-store: field name to deduplicate on (default 'title')",
						},
						maxRecords: {
							type: "number",
							description:
								"For data-store: max accumulated records (default 60)",
						},
						speakTemplate: {
							type: "string",
							description:
								"For audio-output: speech template using {title}, {summary}, {source}, {category}, {region}",
						},
						announceMode: {
							type: "string",
							enum: ["new-only", "latest"],
							description:
								"For audio-output: announce only newly arriving records ('new-only') or re-read latest ('latest')",
						},
						cooldownMs: {
							type: "number",
							description:
								"For audio-output: minimum ms between spoken announcements (default 15000)",
						},
						maxSpokenItems: {
							type: "number",
							description:
								"For audio-output: max records spoken per poll cycle (default 1)",
						},
						playChime: {
							type: "boolean",
							description:
								"For audio-output: play a subtle spatial chime before speaking (default true)",
						},
						webhookUrl: {
							type: "string",
							description:
								"For http-sink: destination http(s):// webhook or API URL",
						},
						webhookMethod: {
							type: "string",
							enum: ["POST", "PUT", "PATCH"],
							description: "For http-sink: HTTP method (default POST)",
						},
						webhookHeadersJson: {
							type: "string",
							description:
								"For http-sink: optional JSON object of outbound HTTP headers",
						},
						bodyTemplate: {
							type: "string",
							description:
								"For http-sink: payload template with {title}, {summary}, {source}, {category}, {url}, {lat}, {lng}, {region}, or {json}",
						},
						sendMode: {
							type: "string",
							enum: ["new-only", "latest"],
							description:
								"For http-sink: send only newly arriving records ('new-only') or re-send latest ('latest')",
						},
						maxSentItems: {
							type: "number",
							description:
								"For http-sink: max records dispatched per poll cycle (default 1)",
						},
						intervalSec: {
							type: "number",
							description:
								"For cron-trigger: cadence in seconds (min 10, default 60)",
						},
						enabled: {
							type: "boolean",
							description: "For cron-trigger: enable/disable periodic pulse",
						},
						payloadText: {
							type: "string",
							description:
								"For cron-trigger: text/goal emitted downstream (queued as a goal if wired to an agent)",
						},
						triggerLabel: {
							type: "string",
							description: "For cron-trigger: short label for emitted pulse records",
						},
						agentPresetId: {
							type: "string",
							enum: [
								"biscuit",
								"vesper",
								"warden",
								"sparky",
								"pathfinder",
								"zeta",
								"kestrel",
								"paladin",
							],
						},
						regionPreset: {
							type: "string",
							enum: ["tokyo", "europe", "us-west", "singapore", "global"],
						},
						gridX: { type: "number", description: "Optional grid X (-2 to 2)" },
						gridZ: { type: "number", description: "Optional grid Z (-2 to 2)" },
						systemPrompt: {
							type: "string",
							description: "System instructions for spawned agent nodes",
						},
						streamSource: {
							type: "string",
							enum: ["simulated", "opensky", "custom-url"],
						},
						streamUrl: { type: "string" },
						mcpUrl: { type: "string" },
						canMutateGraph: { type: "boolean" },
					},
					required: ["label"],
				},
			},
			{
				type: "function",
				name: "os_connect_nodes",
				description:
					"Wire a live 3D routed cable from an output port on sourceNodeId to an input port on targetNodeId. Port indices start at 0 (e.g. http-source out 0 -> data-transform in 0; data-transform out 0 -> data-store in 0 or intel-reader-display in 0; data-transform out 1 (Geo Points) -> world-globe in 0; data-store out 0 -> intel-reader-display in 0; LLM out 0 -> Agent in 0).",
				parameters: {
					type: "object",
					properties: {
						sourceNodeId: { type: "string" },
						sourcePort: { type: "number" },
						targetNodeId: { type: "string" },
						targetPort: { type: "number" },
						protocol: {
							type: "string",
							description:
								"Protocol tag such as 'https', 'sse', 'websocket', 'openai', 'mcp', 'kafka'",
						},
					},
					required: ["sourceNodeId", "targetNodeId"],
				},
			},
			{
				type: "function",
				name: "os_update_node_config",
				description:
					"Update live runtime configuration on an existing node (http-source URL/headers/parseAs/pollIntervalMs, data-transform extractPath/fieldMapJson/filterExpr/transformCode, data-store dedupeKey/maxRecords, region focus, system prompt, model, base URL, MCP URL).",
				parameters: {
					type: "object",
					properties: {
						nodeId: { type: "string" },
						url: { type: "string" },
						httpMethod: { type: "string", enum: ["GET", "POST"] },
						httpHeadersJson: { type: "string" },
						httpBodyJson: { type: "string" },
						parseAs: { type: "string", enum: ["auto", "json", "rss", "text"] },
						pollIntervalMs: { type: "number" },
						extractPath: { type: "string" },
						fieldMapJson: { type: "string" },
						filterExpr: { type: "string" },
						matchExpr: { type: "string" },
						transformCode: { type: "string" },
						promptTemplate: { type: "string" },
						maxBatchItems: { type: "number" },
						dedupeKey: { type: "string" },
						maxRecords: { type: "number" },
						speakTemplate: { type: "string" },
						announceMode: { type: "string", enum: ["new-only", "latest"] },
						cooldownMs: { type: "number" },
						maxSpokenItems: { type: "number" },
						playChime: { type: "boolean" },
						webhookUrl: { type: "string" },
						webhookMethod: { type: "string", enum: ["POST", "PUT", "PATCH"] },
						webhookHeadersJson: { type: "string" },
						bodyTemplate: { type: "string" },
						sendMode: { type: "string", enum: ["new-only", "latest"] },
						maxSentItems: { type: "number" },
						intervalSec: { type: "number" },
						enabled: { type: "boolean" },
						payloadText: { type: "string" },
						triggerLabel: { type: "string" },
						regionPreset: {
							type: "string",
							enum: ["tokyo", "europe", "us-west", "singapore", "global"],
						},
						systemPrompt: { type: "string" },
						model: { type: "string" },
						baseUrl: { type: "string" },
						streamSource: {
							type: "string",
							enum: ["simulated", "opensky", "custom-url"],
						},
						streamUrl: { type: "string" },
						mcpUrl: { type: "string" },
						canMutateGraph: { type: "boolean" },
					},
					required: ["nodeId"],
				},
			},
			{
				type: "function",
				name: "os_remove_node",
				description:
					"Remove a node and all connected cables from the 3D board.",
				parameters: {
					type: "object",
					properties: { nodeId: { type: "string" } },
					required: ["nodeId"],
				},
			},
			{
				type: "function",
				name: "os_disconnect_edge",
				description:
					"Disconnect a 3D routed cable by edgeId or by sourceNodeId + targetNodeId.",
				parameters: {
					type: "object",
					properties: {
						edgeId: { type: "string" },
						sourceNodeId: { type: "string" },
						targetNodeId: { type: "string" },
					},
				},
			},
			{
				type: "function",
				name: "os_convene_council",
				description:
					"Convene a 2–3 robot Spatial Council (e.g. Biscuit as Architect, Warden as Critic, Pathfinder as Researcher) to deliberate aloud over a shared Mission Blackboard and synthesize a consensus plan.",
				parameters: {
					type: "object",
					properties: {
						topic: {
							type: "string",
							description: "The question, design decision, or mission for the council to debate.",
						},
						roles: {
							type: "array",
							items: { type: "string" },
							description: "Optional role assignments (e.g. ['Architect', 'Risk Critic', 'Researcher']).",
						},
					},
					required: ["topic"],
				},
			},
			{
				type: "function",
				name: "os_deploy_coding_agent",
				description:
					"Deploy Forge · Coding Agent (100% local MTPLX Qwen 4) on one of three tiers: 'artifact' (standalone scripts/dashboards/utilities), 'mcp_tool' (builds, tests, launches & hot-mounts a brand-new JSON-RPC 2.0 MCP tool server onto the 3D board), or 'self_evolution' (edits Observatory's own codebase inside an isolated git worktree with 4-stage verification, autonomous merge, and 15s canary auto-rollback). Use pipelines for data/feeds; use Forge for real software, new MCP tools, or Observatory code upgrades.",
				parameters: {
					type: "object",
					properties: {
						tier: {
							type: "string",
							enum: ["artifact", "mcp_tool", "self_evolution"],
						},
						title: { type: "string" },
						specification: { type: "string" },
						targetFiles: {
							type: "array",
							items: { type: "string" },
						},
						autoConnectToNodeId: { type: "string" },
					},
					required: ["tier", "title", "specification"],
				},
			},
			{
				type: "function",
				name: "os_inspect_coding_missions",
				description:
					"Inspect active/recent Forge coding missions, diff stats, verification gates, and running self-built Tier 2 MCP tool servers.",
				parameters: {
					type: "object",
					properties: {
						missionId: { type: "string" },
					},
				},
			},
			{
				type: "function",
				name: "os_rollback_self_evolution",
				description:
					"Roll back Observatory's codebase to a known-good git snapshot via coding-sidecar.",
				parameters: {
					type: "object",
					properties: {
						ref: { type: "string" },
					},
				},
			},
		);
	}

	if (req.allowExternalTools !== false) {
		tools.push(
			{
				type: "function",
				name: "ext_web_search",
				description:
					"Search the live web via DuckDuckGo (plus Wikipedia fallback) to discover public JSON/GeoJSON/RSS APIs, company data sources, documentation, news feeds, or real-world facts.",
				parameters: {
					type: "object",
					properties: {
						query: {
							type: "string",
							description:
								"Web search query (e.g. 'free public JSON API company filings', 'RSS feed AI research papers', 'public GeoJSON world events API')",
						},
					},
					required: ["query"],
				},
			},
			{
				type: "function",
				name: "ext_browse_page",
				description:
					"Open and read any web page (headless browser reader). Extracts page title, clean readable text, auto-discovered RSS/Atom/JSON feeds (<link rel='alternate'>), and API/documentation URLs so you can find exact endpoints to wire into http-source nodes.",
				parameters: {
					type: "object",
					properties: {
						url: {
							type: "string",
							description: "Full http:// or https:// web page URL to browse",
						},
					},
					required: ["url"],
				},
			},
			{
				type: "function",
				name: "ext_http_fetch",
				description:
					"Test/probe any live external HTTP GET or POST endpoint from the server before wiring it into an http-source 3D node. Returns HTTP status, detected format (json/rss/atom/html/text), top-level JSON keys, array paths, item count, and a sample item so you know the exact schema for your data-transform node.",
				parameters: {
					type: "object",
					properties: {
						url: {
							type: "string",
							description: "Full http:// or https:// API or feed URL",
						},
						method: { type: "string", enum: ["GET", "POST"] },
						headersJson: {
							type: "string",
							description: "Optional JSON object of request headers",
						},
						body: {
							type: "string",
							description: "Optional JSON string request body for POST",
						},
					},
					required: ["url"],
				},
			},
			{
				type: "function",
				name: "ext_vision_analyze",
				description:
					"Analyze an image data URL (screenshot, chart, diagram, or 3D canvas capture) using the connected local VLM (e.g. Qwen2.5-VL / LLaVA).",
				parameters: {
					type: "object",
					properties: {
						imageDataUrl: { type: "string", description: "Base64 data:image/* URL" },
						prompt: { type: "string", description: "Specific question or extraction instruction" },
					},
					required: ["imageDataUrl"],
				},
			},
		);
	}

	if (req.allowLocalShell) {
		tools.push({
			type: "function",
			name: "ext_shell_command",
			description:
				"Run a local host shell command (enabled explicitly by operator on this agent) with a 10s timeout. Use for inspecting local services, git status, files, or running local CLI tools.",
			parameters: {
				type: "object",
				properties: {
					command: { type: "string", description: "Shell command to execute" },
				},
				required: ["command"],
			},
		});
	}

	// Register every discovered tool from connected MCP Server / Local Agent Bridge nodes!
	const mcpServers = req.connectedMcpServers ?? [];
	mcpServers.forEach((srv, idx) => {
		for (const mt of srv.tools) {
			const safeToolName = mt.name.replace(/[^a-zA-Z0-9_-]/g, "_");
			const fnName = `mcp__s${idx}__${safeToolName}`.slice(0, 64);
			let params: Record<string, unknown> = {
				type: "object",
				properties: {},
			};
			if (mt.inputSchemaJson) {
				try {
					const parsed = JSON.parse(mt.inputSchemaJson);
					if (parsed && typeof parsed === "object") {
						params = parsed as Record<string, unknown>;
					}
				} catch {
					// keep default empty object schema
				}
			}
			mcpLookup.set(fnName, {
				serverUrl: srv.url,
				serverLabel: srv.label,
				toolName: mt.name,
			});
			tools.push({
				type: "function",
				name: fnName,
				description: `[MCP: ${srv.label}] ${mt.description || `Invoke MCP tool ${mt.name}`}`,
				parameters: params,
			});
		}
	});

	return tools;
}
