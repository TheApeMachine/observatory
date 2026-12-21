import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { FEATURED_AGENT_PRESETS } from "../../lib/agent-builder";
import {
	type AgentChatMessage,
	type ApiSchemaKind,
	type CodingMissionSummary,
	type GeoEntity,
	type GraphEdge,
	type GraphNode,
	type HttpSinkDeliveryRecord,
	type NodeConfig,
	type OsIncident,
	type ProviderKind,
	REGION_PRESETS,
	RUNTIME_STATUS_LABELS,
	runtimeStatusToLevel,
	shortModelName,
} from "../../lib/graph-ir";
import { getComponent, protocols } from "../../lib/mockup-catalog";
import {
	type AgentDirectiveResult,
	getNodePorts,
	resolveConnectedMcpNodes,
	resolveConnectedProvider,
} from "../../lib/os-runtime";
import {
	type DiscoveredProvider,
	deleteVaultSecretFn,
	discoverLocalProviders,
	getWardenPolicyFn,
	listVaultSecretsFn,
	type ProviderTestResult,
	probeMcpServer,
	setVaultSecretFn,
	testLlmProviderConnection,
	updateWardenPolicyFn,
} from "../../server/runtime-bridge";
import { Control } from "./control";
import { Status } from "./status";
import { Typography } from "./typography";

interface SpatialPopoverProps {
	node: GraphNode;
	mode: "config" | "prompt";
	anchor: { x: number; y: number };
	edges: GraphEdge[];
	allNodes: GraphNode[];
	chatHistory: AgentChatMessage[];
	discoveredProviders: DiscoveredProvider[];
	allowDemoFallback: boolean;
	onToggleDemoFallback: () => void;
	onProvidersDiscovered: (list: DiscoveredProvider[]) => void;
	onModelVerified: (ok: boolean) => void;
	onClearChat: (nodeId: string) => void;
	liveEntities: GeoEntity[];
	onModeChange: (mode: "config" | "prompt") => void;
	onUpdateConfig: (nodeId: string, patch: Partial<NodeConfig>) => void;
	onUpdateNode: (nodeId: string, patch: Partial<GraphNode>) => void;
	onSendPrompt: (
		nodeId: string,
		prompt: string,
	) => Promise<AgentDirectiveResult>;
	onTriggerAction: (nodeId: string, name: string, fx: string) => void;
	onDisconnect: (edgeId: string) => void;
	onExpandGlobe?: (nodeId: string) => void;
	onPollHttpNode?: (nodeId: string) => void;
	onTestAudioNode?: (nodeId: string) => void;
	onTestHttpSink?: (nodeId: string) => void;
	onFireCronNode?: (nodeId: string) => void;
	sinkDeliveries?: HttpSinkDeliveryRecord[];
	edgeCountsById?: Record<string, number>;
	pipelineSnapshot?: {
		itemCount: number;
		upstreamItemCount?: number;
		rawPreview?: string;
		error?: string;
	} | null;
	activeIncident?: OsIncident | null;
	onRepairIncident?: (inc: OsIncident) => void;
	codingMissions?: CodingMissionSummary[];
	onCancelCodingMission?: (id: string) => void;
	pendingGateItems?: Array<{ id: string; title: string; summary: string }>;
	onApproveGateItem?: (gateNodeId: string, itemId?: string) => void;
	onRejectGateItem?: (gateNodeId: string, itemId?: string) => void;
	onOpenAppPortal?: (nodeId: string) => void;
	onOpenModule?: (nodeId: string) => void;
	onUnpackModule?: (nodeId: string) => void;
	onClose: () => void;
}

const PROVIDER_PRESETS: Array<{
	kind: ProviderKind;
	label: string;
	baseUrl: string;
	defaultModel: string;
}> = [
	{
		kind: "ollama",
		label: "Ollama",
		baseUrl: "http://localhost:11434/v1",
		defaultModel: "qwen2.5:7b",
	},
	{
		kind: "lmstudio",
		label: "LM Studio",
		baseUrl: "http://localhost:1234/v1",
		defaultModel: "local-model",
	},
	{
		kind: "openai",
		label: "OpenAI",
		baseUrl: "https://api.openai.com/v1",
		defaultModel: "gpt-4.1-mini",
	},
	{
		kind: "vllm",
		label: "vLLM",
		baseUrl: "http://localhost:8000/v1",
		defaultModel: "Qwen/Qwen2.5-7B-Instruct",
	},
	{
		kind: "llama-cpp",
		label: "llama.cpp",
		baseUrl: "http://localhost:8080/v1",
		defaultModel: "local-model",
	},
	{
		kind: "openai-compat",
		label: "Custom",
		baseUrl: "http://localhost:11434/v1",
		defaultModel: "gpt-4.1-mini",
	},
];

export const SpatialPopover = (props: SpatialPopoverProps) => {
	const [promptInput, setPromptInput] = createSignal("");
	const [busy, setBusy] = createSignal(false);
	const [scanning, setScanning] = createSignal(false);
	const [testing, setTesting] = createSignal(false);
	const [testResult, setTestResult] = createSignal<ProviderTestResult | null>(
		null,
	);
	const [mcpStatus, setMcpStatus] = createSignal<string | null>(null);

	onMount(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") {
				e.preventDefault();
				props.onClose();
			}
		};
		window.addEventListener("keydown", onKey, true);
		onCleanup(() => window.removeEventListener("keydown", onKey, true));
	});

	const clampedPos = () => {
		const w = typeof window !== "undefined" ? window.innerWidth : 1280;
		const h = typeof window !== "undefined" ? window.innerHeight : 800;
		const cardW = 412;
		const cardH = 520;
		const left = Math.max(16, Math.min(props.anchor.x + 24, w - cardW - 16));
		const top = Math.max(64, Math.min(props.anchor.y - 80, h - cardH - 48));
		return { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` };
	};

	const comp = () => getComponent(props.node.componentId);
	const nodeEdges = () =>
		props.edges.filter(
			(e) => e.fromNode === props.node.id || e.toNode === props.node.id,
		);
	const [vaultList, setVaultList] = createSignal<Array<{ name: string; source: "vault" | "env" }>>([]);
	const [newSecretName, setNewSecretName] = createSignal("");
	const [newSecretVal, setNewSecretVal] = createSignal("");
	const [wardenPol, setWardenPol] = createSignal<{
		allowPrivateIps: boolean;
		requireWebhookApproval: boolean;
		allowedDomains: string[];
		blockedDomains: string[];
		sessionTokenBudget: number;
		used: number;
	} | null>(null);
	const isWardenNode = () =>
		props.node.id === "warden-guard" || props.node.agentPresetId === "warden";
	onMount(() => {
		if (isWardenNode()) {
			void listVaultSecretsFn().then(setVaultList).catch(() => {});
			void getWardenPolicyFn()
				.then((r) =>
					setWardenPol({
						allowPrivateIps: r.policy.allowPrivateIps,
						requireWebhookApproval: r.policy.requireWebhookApproval,
						allowedDomains: r.policy.allowedDomains,
						blockedDomains: r.policy.blockedDomains,
						sessionTokenBudget: r.policy.sessionTokenBudget,
						used: r.usage.used,
					}),
				)
				.catch(() => {});
		}
	});
	const ports = () => getNodePorts(props.node);
	const isProviderNode = () =>
		props.node.specialKind === "local-llm-provider" ||
		props.node.componentId === "llm-inference-server";
	const isAgentNode = () =>
		Boolean(props.node.agentPresetId) ||
		props.node.specialKind === "os-architect";

	const wiredProvider = () =>
		resolveConnectedProvider(props.node.id, props.allNodes, props.edges);
	const wiredMcpNodes = () =>
		resolveConnectedMcpNodes(props.node.id, props.allNodes, props.edges);

	const submitPrompt = async () => {
		const text = promptInput().trim();
		if (!text || busy()) return;
		setBusy(true);
		setPromptInput("");
		try {
			await props.onSendPrompt(props.node.id, text);
		} finally {
			setBusy(false);
		}
	};

	const scanLocal = async () => {
		setScanning(true);
		try {
			const res = await discoverLocalProviders();
			props.onProvidersDiscovered(res);
			const online = res.find((p) => p.online && p.models.length > 0);
			if (online) {
				props.onUpdateConfig(props.node.id, {
					providerKind: online.kind,
					apiSchema: online.apiSchema,
					baseUrl: online.baseUrl,
					model: online.models[0],
					apiKeyEnvVar: online.envKeyConfigured,
				});
				props.onModelVerified(true);
			}
		} finally {
			setScanning(false);
		}
	};

	const runConnectionTest = async () => {
		setTesting(true);
		setTestResult(null);
		try {
			const res = await testLlmProviderConnection({
				data: {
					providerKind: props.node.config.providerKind ?? "ollama",
					apiSchema: props.node.config.apiSchema ?? "openai-responses",
					baseUrl: props.node.config.baseUrl ?? "http://localhost:11434/v1",
					model: props.node.config.model ?? "qwen2.5:7b",
					apiKey: props.node.config.apiKey,
					apiKeyEnvVar: props.node.config.apiKeyEnvVar,
				},
			});
			setTestResult(res);
			props.onModelVerified(res.ok);
			if (res.ok && res.models.length > 0 && !props.node.config.model) {
				props.onUpdateConfig(props.node.id, { model: res.models[0] });
			}
		} finally {
			setTesting(false);
		}
	};

	const scanMcp = async () => {
		const url = props.node.config.mcpUrl ?? "http://localhost:3100/mcp";
		setMcpStatus("Probing JSON-RPC tools/list…");
		const res = await probeMcpServer({ data: { url } });
		if (res.online) {
			props.onUpdateConfig(props.node.id, {
				discoveredTools: res.tools,
				discoveredToolSchemas: res.toolSchemas,
			});
			setMcpStatus(
				`ONLINE · ${res.toolSchemas.length} MCP tools injected into wired agents`,
			);
		} else {
			setMcpStatus(`Offline (${res.error ?? "unreachable"})`);
		}
	};

	return (
		<div
			class="spatial-popover spatial-popover--wide"
			role="dialog"
			aria-label={`${props.node.label} spatial controls`}
			style={clampedPos()}
		>
			<div class="spatial-popover__head">
				<div class="spatial-popover__title">
					<Typography.Eyebrow>{props.node.category}</Typography.Eyebrow>
					<Typography.Heading>{props.node.label}</Typography.Heading>
				</div>
				<div class="os-header-group">
					<Status.Badge
						level={runtimeStatusToLevel(props.node.runtimeState.status)}
					>
						{RUNTIME_STATUS_LABELS[props.node.runtimeState.status]}
					</Status.Badge>
					<Control.Button
						variant="ghost"
						onClick={() => props.onClose()}
						aria-label="Close popover"
					>
						✕
					</Control.Button>
				</div>
			</div>

			<div class="spatial-popover__tabs">
				<Control.Segmented
					aria-label="Popover section"
					options={[
						{ value: "prompt", label: "Interact / Trace" },
						{ value: "config", label: "Configure" },
					]}
					value={props.mode}
					onChange={props.onModeChange}
				/>
				<Show when={props.node.specialKind === "world-globe"}>
					<Control.Button
						variant="primary"
						onClick={() => props.onExpandGlobe?.(props.node.id)}
					>
						🌍 Expand 3D Globe
					</Control.Button>
				</Show>
			</div>

			<div class="spatial-popover__body">
				<Show when={props.activeIncident}>
					{(inc) => (
						<div
							class="os-incident-row"
							data-severity={inc().severity}
							data-status={inc().status}
						>
							<div class="os-task-row__head">
								<Status.Dot
									level={
										inc().status === "healing"
											? "busy"
											: inc().severity === "error"
												? "crit"
												: "warn"
									}
								/>
								<span class="os-task-row__title">{inc().title}</span>
								<span class="os-task-row__tag">
									{inc().status === "healing"
										? "HEALING"
										: inc().severity.toUpperCase()}
								</span>
							</div>
							<p class="os-task-row__summary">{inc().message}</p>
							<p class="os-incident-row__hint">{inc().hint}</p>
							<Show when={props.onRepairIncident}>
								<div class="os-intel-card__actions">
									<Control.Button
										variant="primary"
										onClick={() => props.onRepairIncident?.(inc())}
									>
										🔧 Diagnose & Auto-Fix
									</Control.Button>
								</div>
							</Show>
						</div>
					)}
				</Show>
				<Show
					when={props.mode === "prompt"}
					fallback={
						<>
							{/* OpenAI Responses API & Local Model Provider Config */}
							<Show when={isProviderNode()}>
								<div class="spatial-field">
									<div class="spatial-field__row">
										<Typography.Eyebrow>
											Model Provider (OpenAI Responses API)
										</Typography.Eyebrow>
										<Control.Button onClick={scanLocal} disabled={scanning()}>
											{scanning() ? "Scanning…" : "Scan Local & Env"}
										</Control.Button>
									</div>

									<div class="choice-row">
										<For each={PROVIDER_PRESETS}>
											{(preset) => (
												<Control.Button
													pressed={
														(props.node.config.providerKind ?? "ollama") ===
														preset.kind
													}
													onClick={() => {
														props.onUpdateConfig(props.node.id, {
															providerKind: preset.kind,
															apiSchema: "openai-responses",
															baseUrl: preset.baseUrl,
															model:
																preset.kind === "openai-compat"
																	? (props.node.config.model ??
																		preset.defaultModel)
																	: preset.defaultModel,
														});
													}}
												>
													{preset.label}
												</Control.Button>
											)}
										</For>
									</div>

									<Typography.Eyebrow>Wire Schema</Typography.Eyebrow>
									<div class="choice-row">
										{(
											[
												{
													id: "openai-responses" as ApiSchemaKind,
													label: "OpenAI Responses (/v1/responses)",
												},
												{
													id: "chat-completions" as ApiSchemaKind,
													label: "Chat Completions (/v1/chat/completions)",
												},
											] as const
										).map((opt) => (
											<Control.Button
												pressed={
													(props.node.config.apiSchema ??
														"openai-responses") === opt.id
												}
												onClick={() =>
													props.onUpdateConfig(props.node.id, {
														apiSchema: opt.id,
													})
												}
											>
												{opt.label}
											</Control.Button>
										))}
									</div>

									<Typography.Eyebrow>Base URL</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.baseUrl ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, { baseUrl: v })
										}
										placeholder="http://localhost:11434/v1 or https://api.openai.com/v1"
										aria-label="Provider base URL"
									/>

									<Typography.Eyebrow>Model ID</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.model ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, { model: v })
										}
										placeholder="qwen2.5:7b · gpt-4.1-mini · llama3.3"
										aria-label="Model identifier"
									/>

									<Typography.Eyebrow>
										API Key (optional for local; or set OPENAI_API_KEY in server
										env)
									</Typography.Eyebrow>
									<Control.Input
										type="password"
										value={props.node.config.apiKey ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												apiKey: v,
											})
										}
										placeholder={
											props.node.config.apiKeyEnvVar
												? `Using server env: ${props.node.config.apiKeyEnvVar}`
												: "sk-... (optional for Ollama / LM Studio)"
										}
										aria-label="Provider API Key"
									/>

									<div class="spatial-field__row">
										<Control.Button
											variant="primary"
											onClick={runConnectionTest}
											disabled={testing()}
										>
											{testing() ? "Testing…" : "⚡ Test /v1/responses"}
										</Control.Button>
										<Control.Button
											pressed={props.allowDemoFallback}
											onClick={() => props.onToggleDemoFallback()}
											title="Allow offline demo planner when no real model is reachable"
										>
											{props.allowDemoFallback
												? "Demo Fallback: ON"
												: "Strict Live Only"}
										</Control.Button>
									</div>

									<Show when={testResult()}>
										{(tr) => (
											<div class="spatial-test-box">
												<div class="spatial-field__row">
													<Status.Badge level={tr().ok ? "ok" : "crit"}>
														{tr().ok
															? `LIVE · ${tr().wireProtocol} · ${tr().latencyMs}ms`
															: "UNREACHABLE"}
													</Status.Badge>
													<Typography.Mono>
														{tr().endpointTested}
													</Typography.Mono>
												</div>
												<Show when={tr().ok && tr().replyPreview}>
													<Typography.Mono>
														Reply: {tr().replyPreview}
													</Typography.Mono>
												</Show>
												<Show when={!tr().ok && tr().error}>
													<Typography.Mono>{tr().error}</Typography.Mono>
												</Show>
												<Show when={tr().models.length > 0}>
													<div class="choice-row">
														<For each={tr().models.slice(0, 8)}>
															{(m) => (
																<Control.Button
																	pressed={props.node.config.model === m}
																	onClick={() =>
																		props.onUpdateConfig(props.node.id, {
																			model: m,
																		})
																	}
																>
																	{m}
																</Control.Button>
															)}
														</For>
													</div>
												</Show>
											</div>
										)}
									</Show>

									<Show when={props.discoveredProviders.length > 0}>
										<div class="spatial-discovery">
											<Typography.Eyebrow>
												Discovered Local & Server Endpoints
											</Typography.Eyebrow>
											<For each={props.discoveredProviders}>
												{(d) => (
													<div class="spatial-discovery__item">
														<Status.Badge level={d.online ? "ok" : "off"}>
															{d.label}:{" "}
															{d.online
																? d.envKeyConfigured
																	? `${d.envKeyConfigured} detected`
																	: `${d.models.length} models`
																: "offline"}
														</Status.Badge>
														<Show when={d.online && d.models.length > 0}>
															<div class="choice-row">
																<For each={d.models.slice(0, 6)}>
																	{(m) => (
																		<Control.Button
																			pressed={
																				props.node.config.model === m &&
																				props.node.config.baseUrl === d.baseUrl
																			}
																			onClick={() => {
																				props.onUpdateConfig(props.node.id, {
																					providerKind: d.kind,
																					apiSchema: d.apiSchema,
																					baseUrl: d.baseUrl,
																					model: m,
																					apiKeyEnvVar: d.envKeyConfigured,
																				});
																				props.onUpdateNode(props.node.id, {
																					label: `${d.label.split(" ")[0]} · ${shortModelName(m, 18)}`,
																				});
																			}}
																			title={m}
																		>
																			{shortModelName(m, 22)}
																		</Control.Button>
																	)}
																</For>
															</div>
														</Show>
													</div>
												)}
											</For>
										</div>
									</Show>
								</div>
							</Show>

							{/* Forge Coding Agent Live Mission Panel */}
							<Show when={props.node.specialKind === "coding-agent"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Forge · Active Missions</Typography.Eyebrow>
									<Show
										when={(props.codingMissions ?? []).length > 0}
										fallback={
											<Typography.Paragraph>
												Idle and ready. Delegate Tier 1 artifacts, Tier 2 MCP
												tools, or Tier 3 self-evolution upgrades via voice or
												Biscuit.
											</Typography.Paragraph>
										}
									>
										<For each={(props.codingMissions ?? []).slice(0, 3)}>
											{(m) => (
												<div class="os-deck-card">
													<div class="spatial-field__row">
														<Status.Badge
															level={
																m.phase === "completed"
																	? "ok"
																	: m.phase === "failed" ||
																		  m.phase === "rolled_back"
																		? "crit"
																		: "busy"
															}
														>
															{m.tier} · {m.phase.replaceAll("_", " ").toUpperCase()}
														</Status.Badge>
														<Show
															when={
																m.phase === "coding" ||
																m.phase === "verifying" ||
																m.phase === "queued"
															}
														>
															<Control.Button
																variant="ghost"
																onClick={() =>
																	props.onCancelCodingMission?.(m.id)
																}
															>
																Cancel
															</Control.Button>
														</Show>
													</div>
													<div class="os-task-row__title">{m.title}</div>
													<div class="os-task-row__sub">
														<span>
															+{m.diffStats?.added ?? 0} / -
															{m.diffStats?.removed ?? 0}
														</span>
														<span>{m.files.length} file(s)</span>
													</div>
													<Show when={m.stages && Object.keys(m.stages).length > 0}>
														<div class="choice-row">
															{(["static", "tests", "shadow", "canary"] as const).map(
																(st) => (
																	<Status.Badge
																		level={
																			m.stages?.[st] === "passed"
																				? "ok"
																				: m.stages?.[st] === "failed" ||
																					  m.stages?.[st] === "rolled_back"
																					? "crit"
																					: m.stages?.[st] === "running"
																						? "busy"
																						: "off"
																		}
																	>
																		{st}
																	</Status.Badge>
																),
															)}
														</div>
													</Show>
													<Show when={m.logs.length > 0}>
														<pre class="spatial-code-preview">
															{m.logs.slice(-5).join("\n")}
														</pre>
													</Show>
												</div>
											)}
										</For>
									</Show>
								</div>
							</Show>

							{/* Generic HTTP / Feed Poller Configuration */}
							<Show when={props.node.specialKind === "http-source"}>
								<div class="spatial-field">
									<div class="spatial-field__row">
										<Typography.Eyebrow>HTTP / Feed URL</Typography.Eyebrow>
										<Show when={props.onPollHttpNode}>
											<Control.Button
												variant="primary"
												onClick={() => props.onPollHttpNode?.(props.node.id)}
											>
												⚡ Poll Now
											</Control.Button>
										</Show>
									</div>
									<Control.Input
										value={props.node.config.url ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, { url: v.trim() })
										}
										placeholder="https://api.example.com/v1/items.json or RSS/Atom URL"
										aria-label="HTTP endpoint URL"
									/>
								</div>

								<div class="spatial-field">
									<Typography.Eyebrow>Method &amp; Format</Typography.Eyebrow>
									<div class="choice-row">
										{(["GET", "POST"] as const).map((m) => (
											<Control.Button
												pressed={(props.node.config.httpMethod ?? "GET") === m}
												onClick={() =>
													props.onUpdateConfig(props.node.id, {
														httpMethod: m,
													})
												}
											>
												{m}
											</Control.Button>
										))}
										{(["auto", "json", "rss", "text"] as const).map((fmt) => (
											<Control.Button
												variant="ghost"
												pressed={(props.node.config.parseAs ?? "auto") === fmt}
												onClick={() =>
													props.onUpdateConfig(props.node.id, { parseAs: fmt })
												}
											>
												{fmt.toUpperCase()}
											</Control.Button>
										))}
									</div>
								</div>

								<div class="spatial-field">
									<Typography.Eyebrow>Poll Interval</Typography.Eyebrow>
									<div class="choice-row">
										{[15000, 45000, 120000].map((ms) => (
											<Control.Button
												variant="ghost"
												pressed={
													(props.node.config.pollIntervalMs ?? 45000) === ms
												}
												onClick={() =>
													props.onUpdateConfig(props.node.id, {
														pollIntervalMs: ms,
													})
												}
											>
												{Math.round(ms / 1000)}s
											</Control.Button>
										))}
									</div>
								</div>

								<Show when={props.pipelineSnapshot}>
									{(snap) => (
										<div class="spatial-field">
											<Typography.Eyebrow>
												Live Output · {snap().itemCount} items
											</Typography.Eyebrow>
											<Show when={snap().error}>
												<Typography.Mono>{snap().error}</Typography.Mono>
											</Show>
											<Show when={snap().rawPreview}>
												<Typography.Mono>
													{snap().rawPreview?.slice(0, 220)}
												</Typography.Mono>
											</Show>
										</div>
									)}
								</Show>
							</Show>

							{/* Generic Data Wrangler (Transform / Filter / Map) Configuration */}
							<Show when={props.node.specialKind === "data-transform"}>
								<div class="spatial-field">
									<Typography.Eyebrow>
										Extract Array Path (dot-path)
									</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.extractPath ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												extractPath: v.trim(),
											})
										}
										placeholder="auto (or e.g. items, features, hits, data.children)"
										aria-label="Extract array dot path"
									/>
								</div>

								<div class="spatial-field">
									<Typography.Eyebrow>Filter Expression</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.filterExpr ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												filterExpr: v,
											})
										}
										placeholder="Optional keyword or field>value (e.g. properties.mag>=4)"
										aria-label="Filter expression"
									/>
								</div>

								<div class="spatial-field">
									<Typography.Eyebrow>Field Map JSON</Typography.Eyebrow>
									<textarea
										class="spatial-textarea"
										rows={3}
										value={props.node.config.fieldMapJson ?? ""}
										onInput={(e) =>
											props.onUpdateConfig(props.node.id, {
												fieldMapJson: e.currentTarget.value,
											})
										}
										placeholder='{"title":"name","summary":"description","url":"html_url","category":"company","source":"API","lat":"lat","lng":"lng"}'
										aria-label="Field map JSON"
									/>
								</div>

								<div class="spatial-field">
									<Typography.Eyebrow>
										Pure JS Transform (items, raw) =&gt; ...
									</Typography.Eyebrow>
									<textarea
										class="spatial-textarea"
										rows={3}
										value={props.node.config.transformCode ?? ""}
										onInput={(e) =>
											props.onUpdateConfig(props.node.id, {
												transformCode: e.currentTarget.value,
											})
										}
										placeholder="Optional JS expression, e.g. items.map(x => ({ title: x.name, summary: x.tagline, category: 'company' }))"
										aria-label="JavaScript transform code"
									/>
								</div>

								<Show when={props.pipelineSnapshot}>
									{(snap) => (
										<div class="spatial-field">
											<Typography.Eyebrow>
												Output · {snap().itemCount} structured records
											</Typography.Eyebrow>
											<Show when={snap().error}>
												<Typography.Mono>{snap().error}</Typography.Mono>
											</Show>
										</div>
									)}
								</Show>
							</Show>

							{/* Generic AI Wrangler (LLM Transform) Configuration */}
							<Show when={props.node.specialKind === "llm-transform"}>
								<div class="spatial-field">
									<Typography.Eyebrow>AI Transform Prompt</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.promptTemplate ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												promptTemplate: v,
											})
										}
										placeholder="Summarize and classify as JSON array…"
										aria-label="AI transform prompt"
									/>
								</div>
								<div class="spatial-field">
									<Typography.Eyebrow>Max Batch Items (1-10)</Typography.Eyebrow>
									<Control.Input
										value={String(props.node.config.maxBatchItems ?? 5)}
										onInput={(v) => {
											const n = Number(v);
											if (Number.isFinite(n)) {
												props.onUpdateConfig(props.node.id, {
													maxBatchItems: Math.max(1, Math.min(10, Math.round(n))),
												});
											}
										}}
										placeholder="5"
										aria-label="Max batch items"
									/>
								</div>
								<div class="spatial-field">
									<Control.Button
										variant="ghost"
										onClick={() => props.onPollHttpNode?.(props.node.id)}
									>
										Run AI Now
									</Control.Button>
								</div>
								<Show when={props.pipelineSnapshot}>
									{(snap) => (
										<Typography.Mono>
											Output: {snap().itemCount} AI-transformed records
											{typeof snap().upstreamItemCount === "number"
												? ` (from ${snap().upstreamItemCount} in)`
												: ""}
										</Typography.Mono>
									)}
								</Show>
							</Show>

							{/* Generic Condition Router (Branching) Configuration */}
							<Show when={props.node.specialKind === "condition-router"}>
								<div class="spatial-field">
									<Typography.Eyebrow>
										Match Expression (Port 0 Matched · Port 1 Else)
									</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.matchExpr ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												matchExpr: v,
											})
										}
										placeholder="category=seismic  or  critical"
										aria-label="Condition match expression"
									/>
								</div>
								<Show when={props.pipelineSnapshot}>
									{(snap) => (
										<Typography.Mono>
											Matched (Port 0): {snap().itemCount} · Else (Port 1):{" "}
											{Math.max(
												0,
												(snap().upstreamItemCount ?? snap().itemCount) -
													snap().itemCount,
											)}
										</Typography.Mono>
									)}
								</Show>
							</Show>

							{/* Generic Dataset Store Configuration */}
							<Show when={props.node.specialKind === "data-store"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Deduplicate Field Key</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.dedupeKey ?? "title"}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												dedupeKey: v.trim() || "title",
											})
										}
										placeholder="title"
										aria-label="Dedupe key"
									/>
								</div>
								<Show when={props.pipelineSnapshot}>
									{(snap) => (
										<Typography.Mono>
											Stored dataset: {snap().itemCount} deduplicated records
										</Typography.Mono>
									)}
								</Show>
							</Show>

							{/* Generic Audio / Voice Output Sink Configuration */}
							<Show when={props.node.specialKind === "audio-output"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Speech Template</Typography.Eyebrow>
									<Control.Input
										value={
											props.node.config.speakTemplate ?? "{title}. {summary}"
										}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												speakTemplate: v,
											})
										}
										placeholder="{title}. {summary}"
										aria-label="Speech template"
									/>
								</div>
								<div class="spatial-field">
									<Typography.Eyebrow>Announce Mode</Typography.Eyebrow>
									<div class="choice-row">
										<For each={["new-only", "latest"] as const}>
											{(mode) => (
												<Control.Button
													variant={
														(props.node.config.announceMode ?? "new-only") ===
														mode
															? "primary"
															: "ghost"
													}
													onClick={() =>
														props.onUpdateConfig(props.node.id, {
															announceMode: mode,
														})
													}
												>
													{mode === "new-only" ? "New Only" : "Latest"}
												</Control.Button>
											)}
										</For>
										<Control.Button
											variant={
												props.node.config.playChime !== false
													? "primary"
													: "ghost"
											}
											onClick={() =>
												props.onUpdateConfig(props.node.id, {
													playChime: props.node.config.playChime === false,
												})
											}
										>
											Chime {props.node.config.playChime !== false ? "On" : "Off"}
										</Control.Button>
									</div>
								</div>
								<div class="spatial-field">
									<Control.Button
										variant="ghost"
										disabled={!props.pipelineSnapshot?.itemCount}
										onClick={() => props.onTestAudioNode?.(props.node.id)}
									>
										Speak Latest
									</Control.Button>
								</div>
								<Show when={props.pipelineSnapshot}>
									{(snap) => (
										<Typography.Mono>
											Wired feed: {snap().itemCount} records available
										</Typography.Mono>
									)}
								</Show>
							</Show>

							{/* Generic HTTP Webhook / Action Sink Configuration */}
							<Show when={props.node.specialKind === "http-sink"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Destination Webhook URL</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.webhookUrl ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												webhookUrl: v.trim(),
											})
										}
										placeholder="https://hooks.example.com/..."
										aria-label="Webhook URL"
									/>
								</div>
								<div class="spatial-field">
									<Typography.Eyebrow>Method &amp; Mode</Typography.Eyebrow>
									<div class="choice-row">
										<For each={["POST", "PUT", "PATCH"] as const}>
											{(m) => (
												<Control.Button
													variant={
														(props.node.config.webhookMethod ?? "POST") === m
															? "primary"
															: "ghost"
													}
													onClick={() =>
														props.onUpdateConfig(props.node.id, {
															webhookMethod: m,
														})
													}
												>
													{m}
												</Control.Button>
											)}
										</For>
										<For each={["new-only", "latest"] as const}>
											{(sm) => (
												<Control.Button
													variant={
														(props.node.config.sendMode ?? "new-only") === sm
															? "primary"
															: "ghost"
													}
													onClick={() =>
														props.onUpdateConfig(props.node.id, {
															sendMode: sm,
														})
													}
												>
													{sm === "new-only" ? "New Only" : "Latest"}
												</Control.Button>
											)}
										</For>
									</div>
								</div>
								<div class="spatial-field">
									<Typography.Eyebrow>
										Body Template ({"{title}"}, {"{summary}"}, {"{url}"}, {"{json}"})
									</Typography.Eyebrow>
									<Control.Input
										value={
											props.node.config.bodyTemplate ??
											'{"title":"{title}","summary":"{summary}","source":"{source}","url":"{url}"}'
										}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												bodyTemplate: v,
											})
										}
										placeholder='{"title":"{title}","url":"{url}"}'
										aria-label="Webhook body template"
									/>
								</div>
								<div class="spatial-field">
									<Control.Button
										variant="ghost"
										disabled={
											!props.node.config.webhookUrl?.trim() ||
											!props.pipelineSnapshot?.itemCount
										}
										onClick={() => props.onTestHttpSink?.(props.node.id)}
									>
										Send Latest
									</Control.Button>
								</div>
								<Show when={props.pipelineSnapshot}>
									{(snap) => {
										const sent = () =>
											Number(
												(props.node.runtimeState.metrics as Record<string, unknown>)
													?.sentCount ?? 0,
											);
										const errs = () =>
											Number(
												(props.node.runtimeState.metrics as Record<string, unknown>)
													?.deliveryErrors ?? 0,
											);
										return (
											<Typography.Mono>
												Wired feed: {snap().itemCount} recs · Sent {sent()} · Err{" "}
												{errs()}
											</Typography.Mono>
										);
									}}
								</Show>
								<Show when={(props.sinkDeliveries?.length ?? 0) > 0}>
									<div class="spatial-field">
										<Typography.Eyebrow>Recent Deliveries</Typography.Eyebrow>
										<For each={props.sinkDeliveries ?? []}>
											{(d) => (
												<Typography.Mono>
													{d.ok ? `✓ ${d.status}` : `✕ ${d.status || "ERR"}`} ·{" "}
													{d.latencyMs}ms · {d.title.slice(0, 28)}
												</Typography.Mono>
											)}
										</For>
									</div>
								</Show>
							</Show>

							{/* Generic Schedule / Cron Trigger Configuration */}
							<Show when={props.node.specialKind === "cron-trigger"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Interval (seconds, min 10)</Typography.Eyebrow>
									<Control.Input
										value={String(props.node.config.intervalSec ?? 60)}
										onInput={(v) => {
											const n = Number(v);
											if (Number.isFinite(n)) {
												props.onUpdateConfig(props.node.id, {
													intervalSec: Math.max(10, Math.round(n)),
												});
											}
										}}
										placeholder="60"
										aria-label="Schedule interval seconds"
									/>
								</div>
								<div class="spatial-field">
									<Typography.Eyebrow>Trigger Label</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.triggerLabel ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												triggerLabel: v,
											})
										}
										placeholder="Scheduled Pulse"
										aria-label="Trigger label"
									/>
								</div>
								<div class="spatial-field">
									<Typography.Eyebrow>
										Payload / Agent Goal (if wired to Agent)
									</Typography.Eyebrow>
									<Control.Input
										value={props.node.config.payloadText ?? ""}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, {
												payloadText: v,
											})
										}
										placeholder="Optional pulse payload or recurring goal…"
										aria-label="Trigger payload text"
									/>
								</div>
								<div class="spatial-field">
									<div class="choice-row">
										<Control.Button
											variant={
												props.node.config.enabled !== false
													? "primary"
													: "ghost"
											}
											onClick={() =>
												props.onUpdateConfig(props.node.id, {
													enabled: props.node.config.enabled === false,
												})
											}
										>
											{props.node.config.enabled !== false
												? "Enabled"
												: "Paused"}
										</Control.Button>
										<Control.Button
											variant="ghost"
											onClick={() => props.onFireCronNode?.(props.node.id)}
										>
											Fire Now
										</Control.Button>
									</div>
								</div>
							</Show>

							{/* Geo Stream / Globe Region Settings */}
							<Show
								when={
									props.node.specialKind === "world-globe" ||
									props.node.specialKind === "adsb-aviation-stream" ||
									props.node.specialKind === "ais-marine-stream"
								}
							>
								<div class="spatial-field">
									<Typography.Eyebrow>Region Focus</Typography.Eyebrow>
									<div class="choice-row">
										{(
											[
												"tokyo",
												"europe",
												"us-west",
												"singapore",
												"global",
											] as const
										).map((rp) => (
											<Control.Button
												pressed={props.node.config.regionPreset === rp}
												onClick={() => {
													const reg = REGION_PRESETS[rp];
													props.onUpdateConfig(props.node.id, {
														regionPreset: rp,
														focusLat: reg.lat,
														focusLng: reg.lng,
														focusLabel: reg.label,
													});
												}}
											>
												{rp}
											</Control.Button>
										))}
									</div>
								</div>

								<Show
									when={
										props.node.specialKind === "adsb-aviation-stream" ||
										props.node.specialKind === "ais-marine-stream"
									}
								>
									<div class="spatial-field">
										<Typography.Eyebrow>Feed Source</Typography.Eyebrow>
										<div class="choice-row">
											{(["simulated", "opensky", "custom-url"] as const).map(
												(src) => (
													<Control.Button
														pressed={
															(props.node.config.streamSource ??
																"simulated") === src
														}
														onClick={() =>
															props.onUpdateConfig(props.node.id, {
																streamSource: src,
															})
														}
													>
														{src}
													</Control.Button>
												),
											)}
										</div>
										<Show
											when={props.node.config.streamSource === "custom-url"}
										>
											<Control.Input
												value={props.node.config.streamUrl ?? ""}
												onInput={(v) =>
													props.onUpdateConfig(props.node.id, { streamUrl: v })
												}
												placeholder="https://example.com/geo.json"
												aria-label="Custom geospatial JSON URL"
											/>
										</Show>
									</div>
								</Show>
							</Show>

							{/* MCP / Local Agent Bridge */}
							<Show
								when={
									props.node.specialKind === "local-agent-bridge" ||
									props.node.componentId === "tool-server"
								}
							>
								<div class="spatial-field">
									<div class="spatial-field__row">
										<Typography.Eyebrow>
											MCP Server (JSON-RPC 2.0)
										</Typography.Eyebrow>
										<Control.Button onClick={scanMcp}>Probe MCP</Control.Button>
									</div>
									<Control.Input
										value={
											props.node.config.mcpUrl ?? "http://localhost:3100/mcp"
										}
										onInput={(v) =>
											props.onUpdateConfig(props.node.id, { mcpUrl: v })
										}
										placeholder="http://localhost:3100/mcp"
										aria-label="MCP server endpoint URL"
									/>
									<Show when={mcpStatus()}>
										<Typography.Mono>{mcpStatus()}</Typography.Mono>
									</Show>
									<Show
										when={
											(props.node.config.discoveredToolSchemas?.length ?? 0) > 0
										}
									>
										<div class="choice-row">
											<For each={props.node.config.discoveredToolSchemas ?? []}>
												{(t) => (
													<span class="ring3d-proto-tag">⚙ {t.name}</span>
												)}
											</For>
										</div>
									</Show>
								</div>
							</Show>

							{/* Agent Wiring + Tool Capabilities + Chassis + System Prompt */}
							<Show when={isAgentNode()}>
								<div class="spatial-field">
									<Typography.Eyebrow>
										Live Model & Tool Wiring
									</Typography.Eyebrow>
									<div class="spatial-wiring-card">
										<div class="spatial-wiring-card__row">
											<span>Model Node:</span>
											<Typography.Mono>
												{wiredProvider().providerNode
													? `${wiredProvider().providerNode?.label} (${wiredProvider().directlyWired ? "wired" : "board default"})`
													: "None — spawn AI Model node"}
											</Typography.Mono>
										</div>
										<div class="spatial-wiring-card__row">
											<span>Endpoint:</span>
											<Typography.Mono>
												{wiredProvider().providerNode?.config.baseUrl ??
													"http://localhost:11434/v1"}
												/responses
											</Typography.Mono>
										</div>
										<div class="spatial-wiring-card__row">
											<span>Wired MCP Servers:</span>
											<Typography.Mono>
												{wiredMcpNodes().length > 0
													? wiredMcpNodes()
															.map(
																(m) =>
																	`${m.node.label} (${m.node.config.discoveredToolSchemas?.length ?? 0} tools)`,
															)
															.join(", ")
													: "None (wire Tool Server / MCP Bridge)"}
											</Typography.Mono>
										</div>
									</div>

									<Typography.Eyebrow>
										Agent Tool Capabilities (Responses API)
									</Typography.Eyebrow>
									<div class="choice-row">
										<Control.Button
											pressed={Boolean(props.node.config.canMutateGraph)}
											onClick={() =>
												props.onUpdateConfig(props.node.id, {
													canMutateGraph: !props.node.config.canMutateGraph,
												})
											}
											title="Allow agent to spawn, wire, configure, and remove 3D nodes"
										>
											{props.node.config.canMutateGraph
												? "OS Graph Build: ON"
												: "OS Graph Build: OFF"}
										</Control.Button>
										<Control.Button
											pressed={props.node.config.allowExternalTools !== false}
											onClick={() =>
												props.onUpdateConfig(props.node.id, {
													allowExternalTools:
														props.node.config.allowExternalTools === false,
												})
											}
											title="Allow ext_http_fetch and ext_web_search external tools"
										>
											{props.node.config.allowExternalTools !== false
												? "External HTTP/Web: ON"
												: "External HTTP/Web: OFF"}
										</Control.Button>
										<Control.Button
											pressed={Boolean(props.node.config.allowLocalShell)}
											onClick={() =>
												props.onUpdateConfig(props.node.id, {
													allowLocalShell: !props.node.config.allowLocalShell,
												})
											}
											title="Opt-in: allow agent to run local host shell commands"
										>
											{props.node.config.allowLocalShell
												? "Local Shell: ON"
												: "Local Shell: OFF"}
										</Control.Button>
									</div>

									<Typography.Eyebrow>3D Robot Chassis</Typography.Eyebrow>
									<div class="choice-row">
										<For each={FEATURED_AGENT_PRESETS.slice(0, 8)}>
											{(preset) => (
												<Control.Button
													pressed={props.node.agentPresetId === preset.id}
													onClick={() =>
														props.onUpdateNode(props.node.id, {
															agentPresetId: preset.id,
														})
													}
												>
													{preset.name}
												</Control.Button>
											)}
										</For>
									</div>
									<Typography.Eyebrow>System Instructions</Typography.Eyebrow>
									<textarea
										class="spatial-textarea"
										value={props.node.config.systemPrompt ?? ""}
										onInput={(e) =>
											props.onUpdateConfig(props.node.id, {
												systemPrompt: e.currentTarget.value,
											})
										}
										placeholder="Define agent instructions…"
										rows={3}
									/>
								</div>
							</Show>

							{/* Reactive Pipelines 2.0 Configs (stream-source, diff-watcher, merge-join, approval-gate, file-watcher, app-portal, module-group) */}
							<Show when={props.node.specialKind === "stream-source"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Live SSE / WebSocket Stream</Typography.Eyebrow>
									<input
										class="spatial-input"
										value={props.node.config.streamUrl ?? ""}
										onInput={(e) => props.onUpdateConfig(props.node.id, { streamUrl: e.currentTarget.value })}
										placeholder="https://example.com/events"
									/>
									<div class="choice-row">
										{(["sse", "websocket"] as const).map((proto) => (
											<Control.Button
												variant="ghost"
												pressed={(props.node.config.streamProtocol ?? "sse") === proto}
												onClick={() => props.onUpdateConfig(props.node.id, { streamProtocol: proto })}
											>
												{proto.toUpperCase()}
											</Control.Button>
										))}
									</div>
								</div>
							</Show>
							<Show when={props.node.specialKind === "diff-watcher"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Delta & Change Detector</Typography.Eyebrow>
									<input
										class="spatial-input"
										value={props.node.config.diffKeyField ?? "id"}
										onInput={(e) => props.onUpdateConfig(props.node.id, { diffKeyField: e.currentTarget.value })}
										placeholder="Key field (e.g. id, title)"
									/>
									<input
										class="spatial-input"
										type="number"
										value={String(props.node.config.diffThreshold ?? 0)}
										onInput={(e) => props.onUpdateConfig(props.node.id, { diffThreshold: Number(e.currentTarget.value) || 0 })}
										placeholder="Numeric threshold"
									/>
									<Control.Button
										variant="ghost"
										pressed={Boolean(props.node.config.diffEmitRemoved)}
										onClick={() => props.onUpdateConfig(props.node.id, { diffEmitRemoved: !props.node.config.diffEmitRemoved })}
									>
										{props.node.config.diffEmitRemoved ? "✓ Emit Removed" : "○ Emit Removed"}
									</Control.Button>
								</div>
							</Show>
							<Show when={props.node.specialKind === "merge-join"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Multi-Stream Correlator</Typography.Eyebrow>
									<div class="choice-row">
										{(["union", "inner-join", "geo-proximity-join"] as const).map((jm) => (
											<Control.Button
												variant="ghost"
												pressed={(props.node.config.joinMode ?? "union") === jm}
												onClick={() => props.onUpdateConfig(props.node.id, { joinMode: jm })}
											>
												{jm}
											</Control.Button>
										))}
									</div>
									<input
										class="spatial-input"
										value={props.node.config.joinKeyField ?? "title"}
										onInput={(e) => props.onUpdateConfig(props.node.id, { joinKeyField: e.currentTarget.value })}
										placeholder="Join key field"
									/>
									<input
										class="spatial-input"
										type="number"
										value={String(props.node.config.joinRadiusKm ?? 150)}
										onInput={(e) => props.onUpdateConfig(props.node.id, { joinRadiusKm: Number(e.currentTarget.value) || 150 })}
										placeholder="Geo radius (km)"
									/>
								</div>
							</Show>
							<Show when={props.node.specialKind === "approval-gate"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Human-in-the-Loop Gate</Typography.Eyebrow>
									<input
										class="spatial-input"
										value={props.node.config.approvalPrompt ?? ""}
										onInput={(e) => props.onUpdateConfig(props.node.id, { approvalPrompt: e.currentTarget.value })}
										placeholder="Approval prompt"
									/>
									<Show when={(props.pendingGateItems?.length ?? 0) > 0}>
										<Control.Button
											variant="primary"
											onClick={() => props.onApproveGateItem?.(props.node.id)}
										>
											✓ Approve All ({props.pendingGateItems?.length})
										</Control.Button>
										<For each={props.pendingGateItems}>
											{(item) => (
												<div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", gap: "6px", "font-size": "11px" }}>
													<span style={{ overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" }}>
														{item.title}
													</span>
													<div style={{ display: "flex", gap: "4px" }}>
														<Control.Button variant="ghost" onClick={() => props.onApproveGateItem?.(props.node.id, item.id)}>✓</Control.Button>
														<Control.Button variant="ghost" onClick={() => props.onRejectGateItem?.(props.node.id, item.id)}>✕</Control.Button>
													</div>
												</div>
											)}
										</For>
									</Show>
								</div>
							</Show>
							<Show when={props.node.specialKind === "file-watcher"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Workspace Watcher (Opt-In)</Typography.Eyebrow>
									<input
										class="spatial-input"
										value={props.node.config.watchPath ?? "."}
										onInput={(e) => props.onUpdateConfig(props.node.id, { watchPath: e.currentTarget.value })}
										placeholder="Relative workspace path"
									/>
									<input
										class="spatial-input"
										value={props.node.config.watchGlob ?? "*"}
										onInput={(e) => props.onUpdateConfig(props.node.id, { watchGlob: e.currentTarget.value })}
										placeholder="Glob pattern"
									/>
								</div>
							</Show>
							<Show when={props.node.specialKind === "app-portal"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Data-Wired Spatial App Portal</Typography.Eyebrow>
									<input
										class="spatial-input"
										value={props.node.config.portalTitle ?? ""}
										onInput={(e) => props.onUpdateConfig(props.node.id, { portalTitle: e.currentTarget.value })}
										placeholder="Portal Title"
									/>
									<textarea
										class="spatial-textarea"
										rows={3}
										value={props.node.config.portalHtml ?? ""}
										onInput={(e) => props.onUpdateConfig(props.node.id, { portalHtml: e.currentTarget.value })}
										placeholder="Optional custom HTML/JS artifact (blank uses live dashboard)"
									/>
									<Control.Button variant="primary" onClick={() => props.onOpenAppPortal?.(props.node.id)}>
										⤢ Open Interactive Portal
									</Control.Button>
								</div>
							</Show>
							<Show when={props.node.specialKind === "module-group"}>
								<div class="spatial-field">
									<Typography.Eyebrow>Collapsed 3D Module Plinth</Typography.Eyebrow>
									<Typography.Mono>{props.node.config.moduleMemberIds?.length ?? 0} inner nodes</Typography.Mono>
									<div class="choice-row">
										<Control.Button variant="primary" onClick={() => props.onOpenModule?.(props.node.id)}>
											⊞ Dive In
										</Control.Button>
										<Control.Button variant="ghost" onClick={() => props.onUnpackModule?.(props.node.id)}>
											⊟ Unpack
										</Control.Button>
									</div>
								</div>
							</Show>

							{/* Warden Egress/Budget Policy & Server-Side Secrets Vault */}
							<Show when={isWardenNode()}>
								<div class="spatial-field">
									<Typography.Eyebrow>Warden Security Policy</Typography.Eyebrow>
									<Show when={wardenPol()}>
										{(pol) => (
											<>
												<Typography.Mono>
													Tokens: {pol().used.toLocaleString()} / {pol().sessionTokenBudget.toLocaleString()}
												</Typography.Mono>
												<div class="choice-row">
													<Control.Button
														variant="ghost"
														pressed={pol().allowPrivateIps}
														onClick={() => {
															void updateWardenPolicyFn({ data: { allowPrivateIps: !pol().allowPrivateIps } }).then((r) =>
																setWardenPol({ ...r.policy, used: r.usage.used }),
															);
														}}
													>
														{pol().allowPrivateIps ? "✓ Allow Private IPs" : "🛡 Block Private IPs"}
													</Control.Button>
													<Control.Button
														variant="ghost"
														pressed={pol().requireWebhookApproval}
														onClick={() => {
															void updateWardenPolicyFn({ data: { requireWebhookApproval: !pol().requireWebhookApproval } }).then((r) =>
																setWardenPol({ ...r.policy, used: r.usage.used }),
															);
														}}
													>
														{pol().requireWebhookApproval ? "✓ Gate Webhooks" : "○ Gate Webhooks"}
													</Control.Button>
												</div>
											</>
										)}
									</Show>
								</div>
								<div class="spatial-field">
									<Typography.Eyebrow>Server-Side Secrets Vault</Typography.Eyebrow>
									<div style={{ display: "flex", gap: "4px" }}>
										<input
											class="spatial-input"
											value={newSecretName()}
											onInput={(e) => setNewSecretName(e.currentTarget.value)}
											placeholder="NAME"
										/>
										<input
											class="spatial-input"
											type="password"
											value={newSecretVal()}
											onInput={(e) => setNewSecretVal(e.currentTarget.value)}
											placeholder="secret value"
										/>
										<Control.Button
											variant="primary"
											onClick={() => {
												if (!newSecretName().trim() || !newSecretVal()) return;
												void setVaultSecretFn({ data: { name: newSecretName(), value: newSecretVal() } }).then(() => {
													setNewSecretName("");
													setNewSecretVal("");
													void listVaultSecretsFn().then(setVaultList);
												});
											}}
										>
											+
										</Control.Button>
									</div>
									<For each={vaultList()}>
										{(sec) => (
											<div style={{ display: "flex", "justify-content": "space-between", "align-items": "center", "font-size": "11px" }}>
												<Typography.Mono>vault://{sec.name}</Typography.Mono>
												<Show when={sec.source === "vault"}>
													<Control.Button
														variant="ghost"
														onClick={() => {
															void deleteVaultSecretFn({ data: { name: sec.name } }).then(() => {
																void listVaultSecretsFn().then(setVaultList);
															});
														}}
													>
														✕
													</Control.Button>
												</Show>
											</div>
										)}
									</For>
								</div>
							</Show>

							{/* Standard Component Type Variant */}
							<Show
								when={
									!props.node.agentPresetId &&
									!props.node.specialKind &&
									comp().types.length > 1
								}
							>
								<div class="spatial-field">
									<Typography.Eyebrow>3D Model Variant</Typography.Eyebrow>
									<div class="choice-row">
										<For each={comp().types}>
											{(t, i) => (
												<Control.Button
													pressed={props.node.typeIndex === i()}
													onClick={() =>
														props.onUpdateNode(props.node.id, {
															typeIndex: i(),
														})
													}
												>
													{t.name}
												</Control.Button>
											)}
										</For>
									</div>
								</div>
							</Show>

							{/* Typed Ports & Active Cables */}
							<div class="spatial-field">
								<Typography.Eyebrow>
									Typed Ports ({ports().inputs.length} IN ·{" "}
									{ports().outputs.length} OUT)
								</Typography.Eyebrow>
								<div class="choice-row">
									<For each={ports().inputs}>
										{(p) => (
											<span class="ring3d-proto-tag">
												↘ {p.name} ({p.contract})
											</span>
										)}
									</For>
									<For each={ports().outputs}>
										{(p) => (
											<span class="ring3d-proto-tag">
												↗ {p.name} ({p.contract})
											</span>
										)}
									</For>
								</div>
							</div>

							<Show when={nodeEdges().length > 0}>
								<div class="spatial-field">
									<Typography.Eyebrow>Active Cables</Typography.Eyebrow>
									<ul class="conn-list">
										<For each={nodeEdges()}>
											{(e) => {
												const fromL = () =>
													props.allNodes.find((n) => n.id === e.fromNode)
														?.label ?? e.fromNode;
												const toL = () =>
													props.allNodes.find((n) => n.id === e.toNode)
														?.label ?? e.toNode;
												const flowCount = () => props.edgeCountsById?.[e.id] ?? 0;
												return (
													<li class="conn-row">
														<span>
															{fromL()} → {toL()} (
															{protocols[e.protocol]?.name ?? e.protocol}
															{flowCount() > 0 ? ` · ${flowCount()} recs` : ""})
														</span>
														<Control.Button
															variant="ghost"
															onClick={() => props.onDisconnect(e.id)}
															aria-label="Disconnect cable"
														>
															✕
														</Control.Button>
													</li>
												);
											}}
										</For>
									</ul>
								</div>
							</Show>
						</>
					}
				>
					{/* INTERACT / LIVE TRACE TAB */}
					<Show when={props.node.runtimeState.lastEvent}>
						<div class="spatial-last-event">
							<Typography.Mono>
								{props.node.runtimeState.lastEvent}
							</Typography.Mono>
						</div>
					</Show>

					{/* Direct Prompt / Multi-Turn Instruction Input */}
					<div class="spatial-field">
						<div class="spatial-field__row">
							<Typography.Eyebrow>
								{props.node.config.canMutateGraph
									? "Multi-Turn Responses API Prompt (OS + External Tools)"
									: "Send Live Directive / Prompt"}
							</Typography.Eyebrow>
							<Show when={props.chatHistory.length > 0}>
								<Control.Button
									variant="ghost"
									onClick={() => props.onClearChat(props.node.id)}
								>
									Clear
								</Control.Button>
							</Show>
						</div>
						<form
							class="spatial-prompt-row"
							onSubmit={(e) => {
								e.preventDefault();
								void submitPrompt();
							}}
						>
							<Control.Input
								value={promptInput()}
								onInput={setPromptInput}
								placeholder={
									props.node.config.canMutateGraph
										? "Fetch live external data or spawn & wire 3D nodes…"
										: "Ask this agent to reason or invoke tools…"
								}
								aria-label="Node prompt input"
							/>
							<Control.Button
								variant="primary"
								onClick={() => void submitPrompt()}
								disabled={busy() || !promptInput().trim()}
							>
								{busy() ? "Running…" : "Run"}
							</Control.Button>
						</form>
					</div>

					{/* Multi-Turn Conversation + Real Tool Execution Trace */}
					<Show when={props.chatHistory.length > 0}>
						<div class="spatial-transcript">
							<For each={props.chatHistory.slice(-6)}>
								{(msg) => (
									<div class={`spatial-msg spatial-msg--${msg.role}`}>
										<div class="spatial-msg__meta">
											<Typography.Eyebrow>
												{msg.role === "user"
													? "Operator"
													: `${msg.liveModel ? "LIVE" : "OFFLINE"} · ${shortModelName(msg.providerUsed, 24)}`}
											</Typography.Eyebrow>
											<Show when={msg.role === "assistant" && msg.wireProtocol}>
												<Status.Badge
													level={
														msg.liveModel
															? "ok"
															: msg.wireProtocol === "error"
																? "crit"
																: "warn"
													}
												>
													{msg.wireProtocol}
													{msg.turns ? ` · ${msg.turns}t` : ""}
													{msg.totalTokens ? ` · ${msg.totalTokens} tok` : ""}
												</Status.Badge>
											</Show>
										</div>
										<Typography.Paragraph>{msg.text}</Typography.Paragraph>

										<Show when={msg.connectionError}>
											<div class="spatial-err-note">
												<Typography.Mono>
													Connection diagnostic: {msg.connectionError}
												</Typography.Mono>
											</div>
										</Show>

										<Show when={(msg.toolTrace?.length ?? 0) > 0}>
											<details class="tool-trace" open>
												<summary class="tool-trace__summary">
													Tool Calls ({msg.toolTrace?.length ?? 0} executed)
												</summary>
												<ul class="tool-trace__list">
													<For each={msg.toolTrace ?? []}>
														{(step) => (
															<li class="tool-trace__item">
																<div class="tool-trace__head">
																	<span
																		class={`tool-trace__cat tool-trace__cat--${step.category}`}
																	>
																		{step.category === "os_graph"
																			? "OS"
																			: step.category === "mcp"
																				? "MCP"
																				: "EXT"}
																	</span>
																	<code>{step.name}</code>
																	<span class="tool-trace__dur">
																		T{step.turn} · {step.durationMs}ms ·{" "}
																		{step.ok ? "ok" : "err"}
																	</span>
																</div>
																<code class="tool-trace__payload">
																	args: {step.argsJson}
																</code>
																<code class="tool-trace__payload">
																	out: {step.outputPreview}
																</code>
															</li>
														)}
													</For>
												</ul>
											</details>
										</Show>
									</div>
								)}
							</For>
						</div>
					</Show>

					{/* Live Stream Payload Peek */}
					<Show when={props.liveEntities.length > 0}>
						<div class="spatial-field">
							<Typography.Eyebrow>
								Live Geo Stream Peek ({props.liveEntities.length} tracks)
							</Typography.Eyebrow>
							<ul class="telemetry-feed">
								<For each={props.liveEntities.slice(0, 4)}>
									{(e) => (
										<li class="telemetry-feed__item">
											<span class="telemetry-feed__time">
												{e.category === "aircraft" ? "✈" : "⛴"} {e.label}
											</span>
											<span>
												{e.lat.toFixed(2)}°N, {e.lng.toFixed(2)}°E ·{" "}
												{e.heading ?? 0}° · {e.speed ?? 0}
											</span>
										</li>
									)}
								</For>
							</ul>
						</div>
					</Show>

					{/* Original 3D GSAP Actions */}
					<div class="spatial-field">
						<Typography.Eyebrow>3D Telemetry Actions</Typography.Eyebrow>
						<div class="choice-row">
							<For each={comp().actions}>
								{(act) => (
									<Control.Button
										onClick={() =>
											props.onTriggerAction(props.node.id, act.name, act.fx)
										}
									>
										▶ {act.name}
									</Control.Button>
								)}
							</For>
						</div>
					</div>
				</Show>
			</div>
		</div>
	);
};
