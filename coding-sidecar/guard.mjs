import { spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import net from "node:net";
import path from "node:path";

/**
 * Immutable Kernel Guard: files & directories that Tier 3 self-evolution
 * agents are HARD-BLOCKED from modifying or deleting.
 */
const IMMUTABLE_PATTERNS = [
	/^coding-sidecar(\/|$)/,
	/^tests\/survival-invariants\./,
	/^src\/services\/codingBridge\.ts$/,
	/^src\/server\/warden-policy\.ts$/,
	/^src\/server\/secrets-vault\.ts$/,
	/^vite\.config\.ts$/,
	/^\.git(\/|$)/,
	/(^|\/)\.env($|\.)/,
	/(^|\/)secrets?(\/|\.|$)/i,
	/^\.observatory-coding-state\.json$/,
	/^\.observatory-worktrees(\/|$)/,
	/^\.observatory-evolution(\/|$)/,
];

export function normalizeRel(relPath) {
	return relPath.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

/**
 * Strictly resolves `relPath` inside `rootDir` and throws if it escapes via
 * `..`, absolute paths, or symlinks.
 */
export function resolveContainedPath(rootDir, relPath) {
	if (typeof relPath !== "string" || relPath.includes("\0")) {
		throw new Error(`Invalid path: ${String(relPath)}`);
	}
	const root = path.resolve(rootDir);
	const resolved = path.resolve(root, relPath || ".");
	const rel = path.relative(root, resolved);
	if (rel.startsWith("..") || path.isAbsolute(rel)) {
		throw new Error(`Path escapes mission root: ${relPath}`);
	}
	// If target or parent exists, verify realpath stays contained as well.
	const checkReal = (p) => {
		try {
			const rr = realpathSync(root);
			const rp = realpathSync(p);
			const rrel = path.relative(rr, rp);
			if (rrel.startsWith("..") || path.isAbsolute(rrel)) {
				throw new Error(`Symlink escapes mission root: ${relPath}`);
			}
		} catch (err) {
			if (err && String(err.message).includes("escapes")) throw err;
		}
	};
	if (existsSync(resolved)) {
		checkReal(resolved);
	} else {
		let cur = path.dirname(resolved);
		while (cur !== root && cur.length > root.length && !existsSync(cur)) {
			cur = path.dirname(cur);
		}
		if (existsSync(cur)) checkReal(cur);
	}
	return { resolved, rel: normalizeRel(rel) };
}

const BLOCKED_SCRIPT_HOOKS = new Set([
	"preinstall",
	"postinstall",
	"install",
	"prepare",
	"preprepare",
	"postprepare",
	"prepublish",
	"prepack",
]);

const PROTECTED_EXEC_SCRIPTS = new Set(["build", "dev", "test"]);

const STRIPPED_ENV_KEYS = new Set([
	"OPENAI_API_KEY",
	"OPENROUTER_API_KEY",
	"OBSERVATORY_LLM_API_KEY",
	"ANTHROPIC_API_KEY",
	"OBSERVATORY_SIDECAR_TOKEN",
]);

export function sanitizeSpawnEnv(extraEnv = {}) {
	const clean = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v === undefined) continue;
		if (STRIPPED_ENV_KEYS.has(k) || k.startsWith("OBSERVATORY_SECRET_")) {
			continue;
		}
		clean[k] = v;
	}
	for (const [k, v] of Object.entries(extraEnv ?? {})) {
		if (v === undefined) continue;
		clean[k] = String(v);
	}
	return clean;
}

export function buildSeatbeltProfile(rootDir) {
	const absRoot = path.resolve(rootDir || process.cwd());
	let realRoot = absRoot;
	try {
		realRoot = realpathSync(absRoot);
	} catch {
		// keep absRoot
	}
	const esc = (p) => String(p).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
	return [
		"(version 1)",
		"(allow default)",
		"(deny file-write*)",
		"(allow file-write*",
		`  (subpath "${esc(absRoot)}")`,
		`  (subpath "${esc(realRoot)}")`,
		'  (subpath "/tmp")',
		'  (subpath "/private/tmp")',
		'  (subpath "/var/folders")',
		'  (subpath "/private/var/folders")',
		'  (subpath "/dev"))',
		"(deny file-read-data",
		'  (regex #"/.observatory/\\.vault\\.key$")',
		'  (regex #"/\\.env(\\..+)?$")',
		'  (regex #"/\\.ssh(/|$)")',
		'  (regex #"/\\.aws(/|$)")',
		'  (regex #"/\\.kube(/|$)")',
		'  (regex #"/\\.gnupg(/|$)"))',
	].join("\n");
}

/**
 * Hard-enforces Immutable Kernel Guard for Tier 3 self-evolution writes and
 * blocks `package.json` lifecycle hooks & `scripts` tampering (`build`/`dev`/`test`).
 */
export function assertWritablePath(
	rootDir,
	relPath,
	tier,
	nextContent,
	prevContent,
) {
	const { resolved, rel } = resolveContainedPath(rootDir, relPath);
	if (!rel) {
		throw new Error("Refusing to overwrite mission root directory");
	}
	if (tier === "self_evolution") {
		for (const rx of IMMUTABLE_PATTERNS) {
			if (rx.test(rel)) {
				throw new Error(
					`Immutable Kernel Guard blocked write to '${rel}'`,
				);
			}
		}
	}
	// Block dangerous package.json lifecycle hooks and scripts tampering in Tier 3
	if (
		tier === "self_evolution" &&
		path.basename(rel) === "package.json" &&
		typeof nextContent === "string"
	) {
		let pkg;
		try {
			pkg = JSON.parse(nextContent);
		} catch {
			throw new Error(
				"Immutable Kernel Guard blocked invalid JSON in package.json",
			);
		}
		const scripts =
			pkg?.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
		for (const hook of BLOCKED_SCRIPT_HOOKS) {
			if (hook in scripts && scripts[hook]) {
				throw new Error(
					`Immutable Kernel Guard blocked lifecycle hook (${hook}) in package.json`,
				);
			}
		}

		let baselineScripts = {};
		const rawPrev =
			typeof prevContent === "string"
				? prevContent
				: existsSync(resolved)
					? (() => {
							try {
								return readFileSync(resolved, "utf8");
							} catch {
								return null;
							}
						})()
					: null;
		if (rawPrev) {
			try {
				const prevPkg = JSON.parse(rawPrev);
				if (prevPkg?.scripts && typeof prevPkg.scripts === "object") {
					baselineScripts = prevPkg.scripts;
				}
			} catch {
				// ignore corrupt baseline
			}
		}

		for (const key of PROTECTED_EXEC_SCRIPTS) {
			if (
				key in scripts &&
				scripts[key] !== baselineScripts[key]
			) {
				throw new Error(
					`Immutable Kernel Guard blocked lifecycle hook / scripts.${key} tampering in package.json`,
				);
			}
		}
		if (
			rawPrev !== null &&
			JSON.stringify(scripts) !== JSON.stringify(baselineScripts)
		) {
			throw new Error(
				"Immutable Kernel Guard blocked lifecycle hook / scripts modification in package.json",
			);
		}
	}
	return { resolved, rel };
}

export class PortAllocator {
	constructor() {
		this.used = new Set();
	}

	async allocate(startPort, endPort) {
		for (let p = startPort; p <= endPort; p++) {
			if (this.used.has(p)) continue;
			const free = await isPortFree(p);
			if (free) {
				this.used.add(p);
				return p;
			}
		}
		throw new Error(`No free ports available in range ${startPort}-${endPort}`);
	}

	release(port) {
		if (typeof port === "number") this.used.delete(port);
	}
}

export function isPortFree(port, host = "127.0.0.1") {
	return new Promise((resolve) => {
		const srv = net.createServer();
		srv.once("error", () => resolve(false));
		srv.once("listening", () => {
			srv.close(() => resolve(true));
		});
		srv.listen(port, host);
	});
}

/**
 * Spawn a command in its own detached process group so timeout/cancel/shutdown
 * can cleanly terminate the entire subtree (`SIGTERM -> SIGKILL`).
 */
export function spawnManaged(command, args, opts = {}) {
	return spawn(command, args, {
		cwd: opts.cwd,
		env: sanitizeSpawnEnv(opts.env),
		stdio: opts.stdio ?? ["ignore", "pipe", "pipe"],
		detached: process.platform !== "win32",
		shell: opts.shell ?? false,
	});
}

export async function killProcessGroup(proc, graceMs = 1500) {
	if (!proc || proc.exitCode !== null || proc.killed) return;
	const pid = proc.pid;
	if (!pid) return;
	const signalGroup = (sig) => {
		try {
			if (process.platform !== "win32") {
				process.kill(-pid, sig);
			} else {
				proc.kill(sig);
			}
		} catch {
			try {
				proc.kill(sig);
			} catch {
				// already exited
			}
		}
	};
	signalGroup("SIGTERM");
	await new Promise((resolve) => {
		const timer = setTimeout(() => {
			signalGroup("SIGKILL");
			resolve();
		}, graceMs);
		proc.once("exit", () => {
			clearTimeout(timer);
			resolve();
		});
	});
}

export function runCommandBounded(command, opts = {}) {
	const cwd = opts.cwd;
	const timeoutMs = Math.min(120_000, Math.max(1000, opts.timeoutMs ?? 45_000));
	const env = opts.env ?? {};
	const signal = opts.signal;

	return new Promise((resolve) => {
		let stdout = "";
		let stderr = "";
		let settled = false;
		let timedOut = false;
		let aborted = false;

		const useSandbox =
			Boolean(opts.sandbox) &&
			process.platform === "darwin" &&
			process.env.OBSERVATORY_DISABLE_SANDBOX !== "1" &&
			existsSync("/usr/bin/sandbox-exec");

		const proc = useSandbox
			? spawnManaged(
					"/usr/bin/sandbox-exec",
					["-p", buildSeatbeltProfile(cwd), "bash", "-lc", command],
					{ cwd, env },
				)
			: spawnManaged("bash", ["-lc", command], { cwd, env });
		opts.onSpawn?.(proc);

		const appendCap = (cur, chunk, max = 32_000) => {
			const next = cur + chunk.toString("utf8");
			if (next.length <= max) return next;
			return `${next.slice(0, 12_000)}\n...[truncated ${next.length - 28_000} bytes]...\n${next.slice(-16_000)}`;
		};

		proc.stdout?.on("data", (d) => {
			stdout = appendCap(stdout, d);
		});
		proc.stderr?.on("data", (d) => {
			stderr = appendCap(stderr, d);
		});

		const finish = (code) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			if (signal) signal.removeEventListener("abort", onAbort);
			resolve({
				exitCode: code ?? (timedOut ? 124 : aborted ? 130 : 1),
				stdout: stdout.trim(),
				stderr: stderr.trim(),
				timedOut,
				aborted,
			});
		};

		const onAbort = () => {
			aborted = true;
			void killProcessGroup(proc, 800).finally(() => finish(130));
		};
		if (signal) {
			if (signal.aborted) {
				onAbort();
				return;
			}
			signal.addEventListener("abort", onAbort, { once: true });
		}

		const timer = setTimeout(() => {
			timedOut = true;
			void killProcessGroup(proc, 800).finally(() => finish(124));
		}, timeoutMs);

		proc.once("error", (err) => {
			stderr = `${stderr}\n${err.message}`.trim();
			finish(1);
		});
		proc.once("exit", (code) => finish(code));
	});
}
