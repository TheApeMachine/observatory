import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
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

/**
 * Hard-enforces Immutable Kernel Guard for Tier 3 self-evolution writes and
 * blocks `package.json` install lifecycle hooks (`preinstall`/`postinstall`).
 */
export function assertWritablePath(rootDir, relPath, tier, nextContent) {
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
	// Block dangerous package.json lifecycle hooks in Tier 3
	if (
		tier === "self_evolution" &&
		path.basename(rel) === "package.json" &&
		typeof nextContent === "string"
	) {
		try {
			const pkg = JSON.parse(nextContent);
			const scripts = pkg?.scripts ?? {};
			if (scripts.preinstall || scripts.postinstall || scripts.prepare) {
				throw new Error(
					"Immutable Kernel Guard blocked lifecycle hook (preinstall/postinstall/prepare) in package.json",
				);
			}
		} catch (err) {
			if (err && String(err.message).includes("Immutable Kernel Guard")) {
				throw err;
			}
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
		env: { ...process.env, ...(opts.env ?? {}) },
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

		const proc = spawnManaged("bash", ["-lc", command], { cwd, env });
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
