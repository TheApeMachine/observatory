import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Server-Side Secrets Vault (Pillar 9).
 *
 * Encrypts user/API secrets at rest using AES-256-GCM under `.observatory/vault.enc`
 * with a locally generated 256-bit key in `.observatory/.vault.key` (chmod 0600).
 * Raw secret values NEVER leave the server: browser UI and LLM contexts only see
 * secret names and `vault://NAME` references.
 */

function getVaultDir(): string {
	return path.resolve(process.cwd(), ".observatory");
}
function getKeyPath(): string {
	return path.join(getVaultDir(), ".vault.key");
}
function getStorePath(): string {
	return path.join(getVaultDir(), "vault.enc");
}

interface EncryptedBlob {
	iv: string;
	tag: string;
	data: string;
}

const VAULT_REF_RE = /vault:\/\/([A-Za-z0-9_.-]+)/g;

function ensureDir() {
	const dir = getVaultDir();
	if (!fs.existsSync(dir)) {
		fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
	}
}

function getOrCreateKey(): Buffer {
	ensureDir();
	const keyPath = getKeyPath();
	if (fs.existsSync(keyPath)) {
		const hex = fs.readFileSync(keyPath, "utf8").trim();
		if (hex.length === 64) {
			return Buffer.from(hex, "hex");
		}
	}
	const key = crypto.randomBytes(32);
	fs.writeFileSync(keyPath, key.toString("hex"), { mode: 0o600 });
	return key;
}

function readVaultMap(): Record<string, string> {
	try {
		const storePath = getStorePath();
		if (!fs.existsSync(storePath)) return {};
		const raw = JSON.parse(fs.readFileSync(storePath, "utf8")) as EncryptedBlob;
		const key = getOrCreateKey();
		const decipher = crypto.createDecipheriv(
			"aes-256-gcm",
			key,
			Buffer.from(raw.iv, "base64"),
		);
		decipher.setAuthTag(Buffer.from(raw.tag, "base64"));
		const dec = Buffer.concat([
			decipher.update(Buffer.from(raw.data, "base64")),
			decipher.final(),
		]);
		return JSON.parse(dec.toString("utf8")) as Record<string, string>;
	} catch {
		return {};
	}
}

function writeVaultMap(map: Record<string, string>): void {
	ensureDir();
	const key = getOrCreateKey();
	const iv = crypto.randomBytes(12);
	const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
	const enc = Buffer.concat([
		cipher.update(JSON.stringify(map), "utf8"),
		cipher.final(),
	]);
	const blob: EncryptedBlob = {
		iv: iv.toString("base64"),
		tag: cipher.getAuthTag().toString("base64"),
		data: enc.toString("base64"),
	};
	fs.writeFileSync(getStorePath(), JSON.stringify(blob, null, 2), { mode: 0o600 });
}

export function normalizeSecretName(name: string): string {
	return name
		.trim()
		.replace(/^vault:\/\//i, "")
		.replace(/[^A-Za-z0-9_.-]/g, "_")
		.slice(0, 64);
}

export function listVaultSecretNames(): Array<{
	name: string;
	source: "vault" | "env";
}> {
	const out: Array<{ name: string; source: "vault" | "env" }> = [];
	const stored = readVaultMap();
	for (const k of Object.keys(stored).sort()) {
		out.push({ name: k, source: "vault" });
	}
	// Expose env keys prefixed with OBSERVATORY_SECRET_ as vault:// refs (names only!)
	for (const k of Object.keys(process.env).sort()) {
		if (k.startsWith("OBSERVATORY_SECRET_") && process.env[k]) {
			const clean = k.slice("OBSERVATORY_SECRET_".length);
			if (!stored[clean]) {
				out.push({ name: clean, source: "env" });
			}
		}
	}
	return out;
}

export function setVaultSecret(rawName: string, value: string): string {
	const name = normalizeSecretName(rawName);
	if (!name) throw new Error("Secret name must not be empty.");
	const map = readVaultMap();
	map[name] = value;
	writeVaultMap(map);
	return name;
}

export function deleteVaultSecret(rawName: string): boolean {
	const name = normalizeSecretName(rawName);
	if (!name) return false;
	const map = readVaultMap();
	if (!(name in map)) return false;
	delete map[name];
	writeVaultMap(map);
	return true;
}

export function getVaultSecretValue(rawName: string): string | undefined {
	const name = normalizeSecretName(rawName);
	if (!name) return undefined;
	const map = readVaultMap();
	if (name in map) return map[name];
	// Only resolve explicit OBSERVATORY_SECRET_* env vars — never arbitrary host env vars!
	const envKey = `OBSERVATORY_SECRET_${name}`;
	if (process.env[envKey]) return process.env[envKey];
	return undefined;
}

/** Resolve any `vault://NAME` tokens inside a string (headers, API keys, URLs). */
export function resolveVaultRefs(input: string | undefined): string {
	if (!input) return "";
	return input.replace(VAULT_REF_RE, (full, name: string) => {
		const val = getVaultSecretValue(name);
		return val !== undefined ? val : full;
	});
}

/** Check whether a string contains any `vault://NAME` reference. */
export function hasVaultRef(input: string | undefined): boolean {
	return Boolean(input && /vault:\/\/[A-Za-z0-9_.-]+/.test(input));
}
