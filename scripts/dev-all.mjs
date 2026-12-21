import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const children = [];
let shuttingDown = false;

function startProc(name, cmd, args, env = {}) {
	const proc = spawn(cmd, args, {
		cwd: ROOT,
		stdio: "inherit",
		env: { ...process.env, ...env },
	});
	proc.on("exit", (code, signal) => {
		if (!shuttingDown && name === "vite") {
			console.log(`[dev] ${name} exited (${signal ?? code ?? 0}); stopping siblings…`);
			shutdown(code ?? 0);
		} else if (!shuttingDown) {
			console.log(`[dev] ${name} exited (${signal ?? code ?? 0}).`);
		}
	});
	proc.on("error", (err) => {
		console.warn(`[dev] could not start ${name}: ${err.message}`);
	});
	children.push({ name, proc });
	return proc;
}

function shutdown(exitCode = 0) {
	if (shuttingDown) return;
	shuttingDown = true;
	for (const { proc } of children) {
		try {
			proc.kill("SIGTERM");
		} catch {
			// ignore
		}
	}
	setTimeout(() => process.exit(exitCode), 300).unref();
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

const startVoice = process.env.OBSERVATORY_NO_VOICE !== "1";
const startCoding = process.env.OBSERVATORY_NO_CODING !== "1";
const startRelay = process.env.OBSERVATORY_NO_RELAY !== "1";

if (startVoice) {
	const sidecar = join(ROOT, "voice-sidecar", "start.sh");
	if (existsSync(sidecar)) {
		startProc("voice-sidecar", "bash", [sidecar], {
			VOICE_PORT: process.env.VOICE_PORT ?? "8765",
		});
	}
}

if (startCoding) {
	const codingSidecar = join(ROOT, "coding-sidecar", "start.sh");
	if (existsSync(codingSidecar)) {
		startProc("coding-sidecar", "bash", [codingSidecar], {
			CODING_PORT: process.env.CODING_PORT ?? "8766",
		});
	}
}

if (startRelay) {
	const relay = join(ROOT, "glasses", "relay", "server.mjs");
	if (existsSync(relay)) {
		startProc("g2-relay", "node", [relay]);
	}
}

startProc("vite", "npx", ["vite", "dev", "--port", "3000"]);
