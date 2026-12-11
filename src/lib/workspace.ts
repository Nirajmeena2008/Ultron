import { execFile } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export function resolveWorkspacePath(targetPath: string, workspaceRoot?: string): string {
  const raw = (targetPath || ".").trim();
  const base = workspaceRoot?.trim()
    ? workspaceRoot.startsWith("~/")
      ? path.join(os.homedir(), workspaceRoot.slice(2))
      : path.resolve(workspaceRoot)
    : os.homedir();
  if (raw.startsWith("~/")) return path.join(os.homedir(), raw.slice(2));
  if (path.isAbsolute(raw)) return path.resolve(raw);
  return path.resolve(base, raw);
}

export async function listWorkspaceDir(dirPath: string, workspaceRoot?: string): Promise<string> {
  const resolved = resolveWorkspacePath(dirPath, workspaceRoot);
  const entries = await fs.readdir(resolved, { withFileTypes: true });
  const visible = entries
    .filter((e) => e.name !== "node_modules" && e.name !== ".git" && e.name !== ".next")
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .slice(0, 50);
  if (visible.length === 0) return `${resolved} is empty.`;
  return `${resolved}:\n` + visible.map((e) => `${e.isDirectory() ? "[dir]" : "[file]"} ${e.name}`).join("\n");
}

export async function readWorkspaceFile(
  filePath: string,
  startLine = 1,
  endLine?: number,
  workspaceRoot?: string
): Promise<string> {
  const resolved = resolveWorkspacePath(filePath, workspaceRoot);
  const raw = await fs.readFile(resolved, "utf8");
  const lines = raw.split(/\r?\n/);
  const start = Math.max(1, startLine);
  const end = Math.min(lines.length, endLine ?? start + 149, start + 149);
  const slice = lines.slice(start - 1, end).map((line, i) => `${start + i}: ${line}`);
  const suffix = end < lines.length ? `\n... (${lines.length - end} more lines)` : "";
  return `${resolved} (lines ${start}-${end} of ${lines.length}):\n${slice.join("\n")}${suffix}`;
}

export async function editWorkspaceFile(
  filePath: string,
  target: string,
  replacement: string,
  workspaceRoot?: string
): Promise<string> {
  const resolved = resolveWorkspacePath(filePath, workspaceRoot);
  const raw = await fs.readFile(resolved, "utf8");
  const count = target ? raw.split(target).length - 1 : 0;
  if (count === 0) {
    throw new Error(`Target snippet not found in ${resolved}`);
  }
  if (count > 1) {
    throw new Error(`Target snippet matched ${count} times in ${resolved}; provide more surrounding context.`);
  }
  const updated = raw.replace(target, () => replacement);
  await fs.writeFile(resolved, updated, "utf8");
  return `Updated ${resolved}`;
}

export async function grepWorkspace(
  query: string,
  dirPath = ".",
  workspaceRoot?: string
): Promise<string> {
  const resolved = resolveWorkspacePath(dirPath, workspaceRoot);
  const clean = query.trim();
  if (!clean) throw new Error("Search query is required");
  try {
    const { stdout } = await execFileAsync(
      "rg",
      ["-n", "--no-heading", "--max-count", "25", "-g", "!node_modules", "-g", "!.git", "-g", "!.next", clean, resolved],
      { timeout: 8000, maxBuffer: 256 * 1024 }
    );
    return stdout.trim().slice(0, 2000) || "No matches found.";
  } catch (err) {
    const e = err as { code?: number | string; stdout?: string };
    if (e.code === 1) return "No matches found.";
    const { stdout } = await execFileAsync(
      "grep",
      ["-rn", "--exclude-dir=node_modules", "--exclude-dir=.git", "--exclude-dir=.next", clean, resolved],
      { timeout: 8000, maxBuffer: 256 * 1024 }
    ).catch((ge: { code?: number; stdout?: string }) => ({ stdout: ge.stdout || "" }));
    return stdout.trim().slice(0, 2000) || "No matches found.";
  }
}
