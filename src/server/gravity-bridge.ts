/**
 * Real-World "Gravity" Server Bridge (Read-Only Local Connectors).
 *
 * Mounts your actual life into Observatory safely:
 *  - scanLocalGitReposFn : discovers real local git repos + branch/dirty status for Project Plates
 *  - mountMarkdownVaultFn: indexes local Obsidian / Markdown notes into Memory Sky stars
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServerFn } from "@tanstack/solid-start";

function execFileAsync(
	file: string,
	args: string[],
	opts?: { timeout?: number },
): Promise<{ stdout: string; stderr: string }> {
	return new Promise((resolve, reject) => {
		execFile(file, args, opts ?? {}, (err, stdout, stderr) => {
			if (err) reject(err);
			else resolve({ stdout: String(stdout), stderr: String(stderr) });
		});
	});
}

function getAllowedGravityRoots(): string[] {
	const raw = (process.env.OBSERVATORY_GRAVITY_ROOTS ?? "").trim();
	const roots = raw
		? raw
				.split(",")
				.map((p) => p.trim())
				.filter(Boolean)
				.map((p) =>
					p.startsWith("~/") ? path.join(os.homedir(), p.slice(2)) : path.resolve(p),
				)
		: [path.resolve(process.cwd())];
	return roots.map((r) => {
		try {
			return fs.realpathSync(r);
		} catch {
			return path.resolve(r);
		}
	});
}

function resolveSafeLocalDir(rawPath?: string): { ok: true; dir: string } | { ok: false; dir: string; error: string } {
	const cleaned = (rawPath ?? "").trim();
	const candidate = !cleaned
		? path.resolve(process.cwd())
		: cleaned.startsWith("~/")
			? path.join(os.homedir(), cleaned.slice(2))
			: path.resolve(cleaned);
	let realCandidate = candidate;
	try {
		realCandidate = fs.realpathSync(candidate);
	} catch {
		// keep resolved path for containment check
	}
	const allowedRoots = getAllowedGravityRoots();
	const permitted = allowedRoots.some((root) => {
		const rel = path.relative(root, realCandidate);
		return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
	});
	if (!permitted) {
		return {
			ok: false,
			dir: candidate,
			error: `Path '${candidate}' is outside allowed Gravity roots. Set OBSERVATORY_GRAVITY_ROOTS to opt in external directories.`,
		};
	}
	return { ok: true, dir: realCandidate };
}

export interface LocalGitRepoInfo {
	name: string;
	path: string;
	branch: string;
	dirtyCount: number;
	lastCommit: string;
}

export const scanLocalGitReposFn = createServerFn({ method: "POST" })
	.validator((d: { rootDir?: string; limit?: number }) => d)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			rootDir: string;
			repos: LocalGitRepoInfo[];
			error?: string;
		}> => {
			const resolved = resolveSafeLocalDir(data.rootDir);
			if (!resolved.ok) {
				return {
					ok: false,
					rootDir: resolved.dir,
					repos: [],
					error: resolved.error,
				};
			}
			const rootDir = resolved.dir;
			const limit = Math.max(1, Math.min(20, data.limit ?? 10));
			try {
				if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
					return {
						ok: false,
						rootDir,
						repos: [],
						error: `Directory not found: ${rootDir}`,
					};
				}
				const candidates: string[] = [];
				if (fs.existsSync(path.join(rootDir, ".git"))) {
					candidates.push(rootDir);
				}
				for (const ent of fs.readdirSync(rootDir, { withFileTypes: true })) {
					if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
					const full = path.join(rootDir, ent.name);
					if (fs.existsSync(path.join(full, ".git"))) {
						candidates.push(full);
					}
					if (candidates.length >= limit) break;
				}

				const repos: LocalGitRepoInfo[] = [];
				for (const repoPath of candidates.slice(0, limit)) {
					try {
						const [
							{ stdout: branchOut },
							{ stdout: statusOut },
							{ stdout: logOut },
						] = await Promise.all([
							execFileAsync(
								"git",
								["-C", repoPath, "rev-parse", "--abbrev-ref", "HEAD"],
								{ timeout: 3000 },
							),
							execFileAsync("git", ["-C", repoPath, "status", "--porcelain"], {
								timeout: 3000,
							}),
							execFileAsync(
								"git",
								["-C", repoPath, "log", "-1", "--pretty=%s"],
								{ timeout: 3000 },
							),
						]);
						const dirtyLines = statusOut.trim()
							? statusOut.trim().split("\n").length
							: 0;
						repos.push({
							name: path.basename(repoPath),
							path: repoPath,
							branch: branchOut.trim() || "main",
							dirtyCount: dirtyLines,
							lastCommit: logOut.trim().slice(0, 90),
						});
					} catch {
						// Skip unreadable repo
					}
				}
				return { ok: true, rootDir, repos };
			} catch (err) {
				return {
					ok: false,
					rootDir,
					repos: [],
					error:
						err instanceof Error ? err.message : "Failed scanning git repos.",
				};
			}
		},
	);

export interface VaultNoteEntry {
	id: string;
	key: string;
	value: string;
	category: "fact";
	sourceAgent: string;
	tags: string[];
	updatedAt: number;
}

export const mountMarkdownVaultFn = createServerFn({ method: "POST" })
	.validator((d: { vaultDir?: string; limit?: number }) => d)
	.handler(
		async ({
			data,
		}): Promise<{
			ok: boolean;
			vaultDir: string;
			notes: VaultNoteEntry[];
			error?: string;
		}> => {
			const resolved = resolveSafeLocalDir(
				data.vaultDir || path.join(process.cwd(), "docs"),
			);
			if (!resolved.ok) {
				return {
					ok: false,
					vaultDir: resolved.dir,
					notes: [],
					error: resolved.error,
				};
			}
			const vaultDir = resolved.dir;
			const limit = Math.max(1, Math.min(32, data.limit ?? 16));
			try {
				if (!fs.existsSync(vaultDir) || !fs.statSync(vaultDir).isDirectory()) {
					return {
						ok: false,
						vaultDir,
						notes: [],
						error: `Vault directory not found: ${vaultDir}`,
					};
				}
				const mdFiles: Array<{ file: string; mtimeMs: number }> = [];
				const walk = (dir: string, depth: number) => {
					if (depth > 3 || mdFiles.length > 120) return;
					for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
						if (ent.name.startsWith(".") || ent.name === "node_modules")
							continue;
						const full = path.join(dir, ent.name);
						if (ent.isDirectory()) {
							walk(full, depth + 1);
						} else if (ent.isFile() && ent.name.toLowerCase().endsWith(".md")) {
							try {
								mdFiles.push({
									file: full,
									mtimeMs: fs.statSync(full).mtimeMs,
								});
							} catch {
								// ignore
							}
						}
					}
				};
				walk(vaultDir, 0);
				mdFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);

				const notes: VaultNoteEntry[] = [];
				for (const item of mdFiles.slice(0, limit)) {
					try {
						const raw = fs.readFileSync(item.file, "utf8");
						const titleMatch = raw.match(/^#\s+(.+)$/m);
						const base = path.basename(item.file, ".md");
						const title = (titleMatch?.[1] ?? base).trim().slice(0, 48);
						const body = raw
							.replace(/^---[\s\S]*?---/, "")
							.replace(/```[\s\S]*?```/g, "")
							.replace(/[#*_`>[\]]/g, " ")
							.replace(/\s+/g, " ")
							.trim()
							.slice(0, 220);
						const key = `vault_${base
							.toLowerCase()
							.replace(/[^a-z0-9]+/g, "_")
							.slice(0, 32)}`;
						notes.push({
							id: `mem-vault-${key}`,
							key,
							value: `${title}: ${body || "(empty note)"}`,
							category: "fact",
							sourceAgent: "Vault Gravity",
							tags: ["vault", "notes", base.toLowerCase().slice(0, 18)],
							updatedAt: Math.round(item.mtimeMs),
						});
					} catch {
						// skip unreadable file
					}
				}
				return { ok: true, vaultDir, notes };
			} catch (err) {
				return {
					ok: false,
					vaultDir,
					notes: [],
					error:
						err instanceof Error
							? err.message
							: "Failed mounting markdown vault.",
				};
			}
		},
	);
